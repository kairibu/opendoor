// @vitest-environment happy-dom
//
// Integration-factory unit tests (integration chain F): the glue
// doorstop-contributions.ts introduced — the contribution shape of the
// actions/panel/label, the panel render wiring that mirrors every
// DoorstopPanelBodyElement property from the workspace controller, and the
// DoorstopLabelCache async choreography (miss → load → requestRender, the
// in-flight-entry guard against stale landings, LRU eviction at insert AND
// landing, and failed-load retry). The label's load boundary
// (loadDoorstopWorkspace) is mocked to a vi.fn whose DEFAULT implementation
// delegates to the real pipeline over the shared in-memory files fake, so
// plain flows stay end-to-end and the failure/deferred/LRU cases get
// deterministic control. Structural wiring for the host-facing entry itself
// lives in pi-web-plugin.test.ts; the controller/element internals are
// covered by doorstop-panel.test.ts / doorstop-panel-element.test.ts.

import { html, svg, type TemplateResult } from "lit";
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import type {
  PluginActionV5,
  PluginContributionsV5,
  Workspace,
  WorkspaceLabelContextV5,
  WorkspaceLabelItem,
  WorkspacePanelContextV5,
} from "@jmfederico/pi-web/plugin-api";
import type { DoorstopCounts } from "../doorstop-contract.js";
import { DOORSTOP_RUN_OPERATION } from "../doorstop-backend-contract.js";
import { buildDoorstopIndex } from "../doorstop-model.js";
import type { DoorstopWorkspaceResult } from "./doorstop-panel.js";
import { DEFAULT_OPENDOOR_SETTINGS } from "../doorstop-settings.js";
import { loadDoorstopWorkspace } from "./doorstop-panel.js";
import type { DoorstopWorkspaceController } from "./doorstop-panel-controller.js";
import { createOpendoorBrowserContributions } from "./doorstop-contributions.js";
import { makeRunResponse, opendoorProvider } from "./doorstop-panel-element-test-support.js";
import { createDoorstopMarkdownHolder, type DoorstopMarkdownHolder } from "./doorstop-markdown.js";
import { createDoorstopStylesheetHolder, type DoorstopStylesheetHolder } from "./doorstop-styles.js";
import { createFakeFiles, dirEntry, fileEntry, text, tree, type FakeWorkspaceFiles } from "../test-support.js";
import {
  doorstopWorkspace,
  fakeCatalog,
  flushAll,
  makeDocument,
  makeWorkspace,
  navigationHarness,
  panelContext,
  runtimeContext,
} from "../test-fixtures.js";

// The label cache's LRU bound (DOORSTOP_LABEL_STATE_LIMIT in
// doorstop-contributions.ts, deliberately module-private); tests pin the
// eviction behavior against the same constant the production code uses.
const LABEL_LIMIT = 8;

vi.mock("./doorstop-panel.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./doorstop-panel.js")>();
  return {
    ...actual,
    loadDoorstopWorkspace: vi.fn(),
  };
});

const loadMock = vi.mocked(loadDoorstopWorkspace);

/** The REAL load job, captured for the default mock implementation so plain
 *  label flows run the genuine discovery → model pipeline over the fake. */
let realLoad: typeof loadDoorstopWorkspace;

beforeAll(async () => {
  const actual = await vi.importActual<typeof import("./doorstop-panel.js")>("./doorstop-panel.js");
  realLoad = actual.loadDoorstopWorkspace;
});

beforeEach(() => {
  loadMock.mockReset();
  loadMock.mockImplementation((files) => realLoad(files));
});

// --- small real-shape fixtures -------------------------------------------------

/** A real in-memory workspace with one REQ document and one item
 *  (REQ0001) — enough for the genuine discovery → load pipeline to land a
 *  non-empty result. */
function docFiles(): FakeWorkspaceFiles {
  return createFakeFiles({
    trees: {
      "": tree([dirEntry("reqs", "reqs")]),
      "reqs": tree([
        fileEntry(".doorstop.yml", "reqs/.doorstop.yml"),
        fileEntry("REQ0001.yml", "reqs/REQ0001.yml"),
      ]),
    },
    reads: {
      "reqs/.doorstop.yml": text("settings:\n  prefix: REQ\n  digits: 4\n  sep: ''\n  parent: ''"),
      "reqs/REQ0001.yml": text("text: The system shall do X."),
    },
  });
}

/** A workspace with no Doorstop documents at all. */
function emptyFiles(): FakeWorkspaceFiles {
  return createFakeFiles({ trees: { "": tree([]) } });
}

/** A structurally complete DoorstopWorkspaceResult whose counts are
 *  overridden to the given values — the label only reads
 *  `documents.length` + the three count fields, so this pins the label
 *  formatting deterministically without depending on state-chain details
 *  (those are covered by doorstop-state.test.ts). */
function makeResult(counts: Partial<DoorstopCounts> = {}): DoorstopWorkspaceResult {
  const index = buildDoorstopIndex([makeDocument()], [], [], new Set());
  return { index: { ...index, counts: { ...index.counts, ...counts } }, settings: DEFAULT_OPENDOOR_SETTINGS };
}

// --- helpers -----------------------------------------------------------------

function createContributions(
  runtimePluginId = "opendoor",
  markdown: DoorstopMarkdownHolder = createDoorstopMarkdownHolder(),
  styles: DoorstopStylesheetHolder = createDoorstopStylesheetHolder(),
) {
  return createOpendoorBrowserContributions(runtimePluginId, html, svg, markdown, styles);
}

/** The label contribution's two synchronous callbacks, guarded to be
 *  present (the factory always sets both). */
function requireLabel(contributions: PluginContributionsV5): {
  items: (context: WorkspaceLabelContextV5) => WorkspaceLabelItem[];
  visible: (context: WorkspaceLabelContextV5) => boolean;
} {
  const label = contributions.workspaceLabels?.[0];
  if (label === undefined) throw new Error("Expected opendoor label contribution");
  const { items, visible } = label;
  if (visible === undefined) throw new Error("Expected the label contribution to provide visible()");
  return { items, visible };
}

/** One label context wrapping the fake files adapter plus a requestRender
 *  spy — the cache's landing path fires this (via the context host). */
function labelContext(
  fake: FakeWorkspaceFiles,
  workspace: Workspace = doorstopWorkspace,
): { context: WorkspaceLabelContextV5; requestRender: Mock } {
  const requestRender = vi.fn();
  const context: WorkspaceLabelContextV5 = {
    machine: { id: "local", name: "local", kind: "local" },
    // v5 context surface: the fake catalog is inert — the label never
    // consults it (see fakeCatalog in test-fixtures).
    catalog: fakeCatalog(),
    workspace,
    files: fake.files,
    host: { requestRender },
  };
  return { context, requestRender };
}

// `flushAll()` (from test-fixtures) waits one macrotask, which runs after all
// microtasks, so it deterministically lets any number of landed loads run.

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** The property names of the host template's `.prop=${value}` bindings, in
 *  binding order. */
function bindingNames(template: TemplateResult): string[] {
  const names: string[] = [];
  for (const part of template.strings) {
    const match = /\.([A-Za-z][A-Za-z0-9]*)=$/.exec(part);
    if (match !== null) names.push(match[1] ?? "");
  }
  return names;
}

// --- contribution shape --------------------------------------------------------

describe("createOpendoorBrowserContributions (contribution shape)", () => {
  it("contributes the panel, the three actions, and the status label with the reviewed ids/order", () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");
    requireLabel(contributions);

    // The action ids (unqualified local ids; qualification happens through
    // the panel target, asserted in pi-web-plugin.test.ts). The third one is
    // plan-view-tabs D7's host validate action — the only run action that
    // needs no rendered panel.
    expect(contributions.actions?.map(({ id }) => id)).toEqual([
      "view.doorstop",
      "workspace.refresh-doorstop",
      "workspace.doorstop-validate",
    ]);
    // Exactly one panel, one workspace label, one session-row label —
    // nothing extra leaked into the host.
    expect(contributions.workspacePanels).toHaveLength(1);
    expect(contributions.workspaceLabels).toHaveLength(1);
    // F4b: a missing/regressed session-label registration must fail here (and
    // typecheck), not silently drop the flagship row indicators.
    expect(contributions.sessionLabels).toHaveLength(1);
    const sessionLabel = contributions.sessionLabels?.[0];
    if (sessionLabel === undefined) throw new Error("Expected opendoor session label contribution");
    expect(sessionLabel.id).toBe("doorstop.review");
    expect(sessionLabel.order).toBe(10);
    expect(typeof sessionLabel.items).toBe("function");

    expect(panel.id).toBe("workspace.doorstop");
    expect(panel.title).toBe("Requirements");
    // Plan Phase C step C3 follow-up — the order must stay BELOW the bundled
    // Files panel's order 10: the host's first-accepting-panel dispatch would
    // otherwise let Files (which answers every path unconditionally) claim
    // doorstop item files first, silently disabling the C3 fileOpenQuery
    // claim. No host-side test catches this regression — the guard is here.
    expect(panel.order).toBe(5);
    expect(panel.order).toBeLessThan(10);
    expect(panel.icon).toBeDefined();
    expect(panel.visible?.({} as WorkspacePanelContextV5)).toBe(true);
    // Plan Phase C step C1 — typed invalidation: the panel subscribes to the
    // `workspace.files` resource so the host invalidates it on file
    // mutations and finished agent activity, not only on manual refresh.
    expect(panel.invalidationResources).toEqual(["workspace.files"]);
    expect(typeof panel.onInvalidate).toBe("function");
    expect(typeof panel.render).toBe("function");

    const label = contributions.workspaceLabels?.[0];
    if (label === undefined) throw new Error("Expected opendoor label contribution");
    expect(label.id).toBe("doorstop-status");
    expect(label.order).toBe(10);
    expect(typeof label.visible).toBe("function");
    expect(typeof label.items).toBe("function");
  });
});

// --- panel render wiring ---------------------------------------------------------

describe("panel render wiring", () => {
  it("mirrors every DoorstopPanelBodyElement property from the workspace controller", async () => {
    // Plan §2.1: the render also mirrors the host markdown renderer resolved
    // from the capability holder; give the holder one so the binding is
    // asserted by identity (a renderer-less holder binds `undefined`, the
    // detail pane's escaped-text fallback). The stylesheet holder is filled
    // the same way (plan plan-panel-chrome-alignment §1).
    const markdown = createDoorstopMarkdownHolder();
    markdown.renderer = { render: () => html`<p class="markdown-stub"></p>` };
    const styles = createDoorstopStylesheetHolder();
    styles.integration = { registerRoot: () => () => undefined };
    const contributions = createContributions("opendoor", markdown, styles);
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");

    const { context, requestRender } = panelContext({ fake: docFiles() });
    const rendered = panel.render(context);

    // The render function hands the body element the per-workspace
    // controller instance (property 0); drive that instance through its real
    // connect path so the load lands against the fake files.
    const controller = rendered.values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    expect(rendered.values[1]).toBe(context);
    controller.hostConnected();
    await flushAll();
    expect(requestRender).toHaveBeenCalled();
    if (controller.result === undefined) throw new Error("Expected the controller load to land");
    expect(controller.result.index.byUid.has("REQ0001")).toBe(true);

    // Mutate every controller field the body element reads.
    controller.selectUid("REQ0001");
    controller.selectDocument("REQ");
    controller.setStateFilter(undefined);
    controller.setSearch("allocated");
    // plan-view-tabs D1: the view area is controller state now.
    controller.setView("git");
    // The run-state fields (Phase D): a run in flight and a committed view.
    controller.beginRun("Doorstop: validate");
    controller.commitRun({
      op: "validate",
      title: "Doorstop: validate",
      status: "ok",
      exitCode: 0,
      signal: null,
      stdout: "Validated 1 item.",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
      durationMs: 12,
      at: 7,
    });

    const updated = panel.render(context);
    const expectedNames = [
      "controller",
      "context",
      // Plan §2.1: the host markdown renderer for the item body, mirrored from
      // the capability holder that `start()` fills in.
      "markdownRenderer",
      // Plan plan-panel-chrome-alignment §1: the host shared-UI stylesheet
      // integration, mirrored from its own holder (the body element registers
      // its shadow root with it on connect).
      "stylesheetIntegration",
      "result",
      "loading",
      "stale",
      "error",
      "selectedUid",
      "selectedDocumentPrefix",
      "stateFilter",
      "search",
      // plan-view-tabs D1: the view area mirrors like every render input.
      "view",
      "lastRun",
      "runInProgress",
      // Phase D step 15: the baseline-cache state the render wiring mirrors.
      "baselineVersion",
      "baselineInFlight",
      // Phase D step 16: the git-status strip state the render wiring mirrors.
      "gitStatusView",
      "gitStatusInFlight",
    ];
    expect(bindingNames(updated)).toEqual(expectedNames);
    expect(updated.values).toHaveLength(expectedNames.length);

    // Each binding mirrors the controller's current value — identity for
    // object fields, value equality for the primitives.
    expect(updated.values[0]).toBe(controller);
    expect(updated.values[1]).toBe(context);
    expect(updated.values[2]).toBe(markdown.renderer);
    expect(updated.values[3]).toBe(styles.integration);
    expect(updated.values[4]).toBe(controller.result);
    expect(updated.values[5]).toBe(controller.loading);
    expect(updated.values[6]).toBe(controller.stale);
    expect(updated.values[7]).toBe(controller.error);
    expect(updated.values[8]).toBe(controller.selectedUid);
    expect(updated.values[9]).toBe(controller.selectedDocumentPrefix);
    expect(updated.values[10]).toBe(controller.stateFilter);
    expect(updated.values[11]).toBe(controller.search);
    expect(updated.values[11]).toBe("allocated");
    // plan-view-tabs D1: the view mirror.
    expect(updated.values[12]).toBe(controller.view);
    expect(updated.values[12]).toBe("git");
    // The Phase D additions mirror by identity too.
    expect(updated.values[13]).toBe(controller.lastRun);
    expect(updated.values[14]).toBe(controller.runInProgress);
    expect(updated.values[14]).toBe("Doorstop: validate");
    // The baseline cache state mirrors as counters/flag (plain values).
    expect(updated.values[15]).toBe(controller.baselineVersion);
    expect(updated.values[15]).toBe(0);
    expect(updated.values[16]).toBe(controller.baselineInFlight);
    expect(updated.values[16]).toBeUndefined();
    // The Phase D step 16 git-status strip state mirrors by identity / flag.
    expect(updated.values[17]).toBe(controller.gitStatusView);
    expect(updated.values[17]).toBeUndefined();
    expect(updated.values[18]).toBe(controller.gitStatusInFlight);
    expect(updated.values[18]).toBe(false);
  });

  // V5 plugwire guard: the panel never consults the host's read-only catalog
  // (bootstrap discovery, render, a selection interaction, and a re-render
  // over a real load cycle). The plugin deliberately does NOT declare the
  // catalog capability (see test-fixtures); this pins the render path too.
  it("never consults the host catalog during a representative panel cycle", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");

    const { context } = panelContext({ fake: docFiles() });
    const projectsList = vi.spyOn(context.catalog.projects, "list");

    // Render + connect so the load lands against the fake files.
    const rendered = panel.render(context);
    const controller = rendered.values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    controller.hostConnected();
    await flushAll();
    if (controller.result === undefined) throw new Error("Expected the controller load to land");

    // A representative selection interaction, then a re-render.
    controller.selectUid("REQ0001");
    panel.render(context);

    expect(projectsList).not.toHaveBeenCalled();
  });
});

// --- panel deep-link render wiring (Plan Phase C step C2) ----------------------------

describe("panel deep-link render wiring", () => {
  it("applies the URL query on render, so back/forward restores a linked selection", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");

    // A deep-linked URL (bookmark / pasted review link / back button).
    const navigation = navigationHarness({ uid: "REQ0001", filter: "unreviewed", search: "shall", view: "git" });
    const { context, requestRender } = panelContext({ fake: docFiles(), navigation });

    // First render: the query applies BEFORE the property mirror, so the
    // same render already binds the linked selection — and (plan-view-tabs
    // D1) the linked view area.
    const rendered = panel.render(context);
    const controller = rendered.values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    expect(controller.selectedUid).toBe("REQ0001");
    expect(controller.stateFilter).toBe("unreviewed");
    expect(controller.search).toBe("shall");
    expect(controller.view).toBe("git");

    // The load lands and the deep-linked item exists → the selection stays.
    controller.hostConnected();
    await flushAll();
    expect(controller.result?.index.byUid.has("REQ0001")).toBe(true);
    expect(controller.selectedUid).toBe("REQ0001");

    // The user's own click writes the deep-link keys (one history entry per
    // deliberate selection), and the next render — the query the setter just
    // wrote — applies NOTHING (idempotent).
    requestRender.mockClear();
    controller.selectUid("REQ0001");
    controller.selectDocument("REQ");
    expect(navigation.setCalls).toEqual([
      { key: "uid", value: "REQ0001", replace: undefined },
      { key: "file", value: undefined, replace: true },
      { key: "doc", value: "REQ", replace: undefined },
      { key: "file", value: undefined, replace: true },
    ]);
    panel.render(context);
    expect(controller.selectedUid).toBe("REQ0001");
    expect(controller.selectedDocumentPrefix).toBe("REQ");
    // No navigation write came from the render/apply side — the 4 recorded
    // writes are the two setters' own key writes plus their C3 file-key
    // clears (a deliberate selection supersedes a chat link).
    expect(navigation.setCalls).toEqual([
      { key: "uid", value: "REQ0001", replace: undefined },
      { key: "file", value: undefined, replace: true },
      { key: "doc", value: "REQ", replace: undefined },
      { key: "file", value: undefined, replace: true },
    ]);

    // Back/forward simulation: mutate the harness query (an older URL) and
    // re-render — the query wins and restores the older selection, including
    // a CLEARED uid (back to the no-selection URL).
    navigation.backingQuery["uid"] = "REQ0002";
    panel.render(context);
    // No result for REQ0002 in the fake — the loaded result reconciles the
    // dangling deep-link target away (same selectionIn semantics as a load).
    expect(controller.selectedUid).toBeUndefined();
    delete navigation.backingQuery["filter"];
    panel.render(context);
    expect(controller.stateFilter).toBeUndefined();

    // Back/forward restores the VIEW too (plan-view-tabs D1): an older URL
    // without the view key re-renders the panel back on the items view.
    delete navigation.backingQuery["view"];
    panel.render(context);
    expect(controller.view).toBe("items");
  });

  it("renders and applies nothing without a navigation (older hosts)", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");
    const { context } = panelContext({ fake: docFiles() });
    const controller = panel.render(context).values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    expect(controller.selectedUid).toBeUndefined();
    controller.hostConnected();
    await flushAll();
    expect(controller.result?.index.byUid.has("REQ0001")).toBe(true);
  });

  it("fileOpenQuery answers from the landed discovery only (plan C3)", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");
    if (panel.fileOpenQuery === undefined) throw new Error("Expected a fileOpenQuery hook on the panel contribution");
    const fake = docFiles();
    const { context, requestRender } = panelContext({ fake });

    // BEFORE the first load lands there is no recorded index — the hook
    // answers undefined (the host asks the next panel / serves the Files
    // fallback; the hook must NOT trigger a load or a render to find out).
    expect(panel.fileOpenQuery(context, "reqs/REQ0001.yml")).toBeUndefined();
    expect(requestRender).not.toHaveBeenCalled();
    expect(fake.listCalls).toEqual([]); // no discovery read was started either

    // Render + connect + settle: the load lands, and the render the landing
    // triggers records the file-open index from the landed result.
    const controller = panel.render(context).values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    controller.hostConnected();
    await flushAll();
    panel.render(context); // the post-landing render records the index
    requestRender.mockClear();

    // A known item-file path yields the panel's navigation query — the chat
    // link opens the item IN this panel (host dispatch sets `file`, which
    // applyNavigationQuery resolves to the item's uid + document).
    expect(panel.fileOpenQuery(context, "reqs/REQ0001.yml")).toEqual({ file: "reqs/REQ0001.yml" });
    // Paths the panel does not own stay undefined: a vanished file, a
    // directory, a non-item file.
    expect(panel.fileOpenQuery(context, "reqs/GONE.yml")).toBeUndefined();
    expect(panel.fileOpenQuery(context, "reqs")).toBeUndefined();
    expect(panel.fileOpenQuery(context, "reqs/.doorstop.yml")).toBeUndefined();
    // Answering stays side-effect-free: no render, no discovery read.
    expect(requestRender).not.toHaveBeenCalled();
    const readsAfter = fake.listCalls.length;
    panel.fileOpenQuery(context, "reqs/REQ0001.yml");
    expect(fake.listCalls.length).toBe(readsAfter);
  });
});

// --- host validate action (plan-view-tabs D7) ----------------------------------------
//
// The palette action that runs validation WITHOUT focusing the panel: the run
// dispatch lives on the workspace controller now, so the action reaches the
// same choke point the Run view's button uses. These pin the declaration
// (no shortcut, Workspace group), the enabled gate, and both dispatch paths
// through the controller the PANEL RENDER registered.
describe("workspace.doorstop-validate action (plan-view-tabs D7)", () => {
  /** The action under test, guarded to be present. */
  function requireValidateAction(contributions: PluginContributionsV5): PluginActionV5 {
    const action = contributions.actions?.find(({ id }) => id === "workspace.doorstop-validate");
    if (action === undefined) throw new Error("Expected the workspace.doorstop-validate action");
    return action;
  }

  it("declares no shortcut, groups under Workspace, and needs a controller to be enabled", () => {
    const action = requireValidateAction(createContributions());
    // Plan-view-tabs D7 / resolved open question 3: palette-only.
    expect(action.shortcut).toBeUndefined();
    expect(action.title).toBe("Validate Requirements");
    expect(action.group).toBe("Workspace");
    if (action.enabled === undefined) throw new Error("Expected an enabled gate");

    // No workspace selected, and a selected workspace whose panel never
    // rendered (no controller) — both unavailable, and both a no-op run.
    expect(action.enabled(runtimeContext({ state: {} }))).toBe(false);
    expect(action.enabled(runtimeContext())).toBe(false);
    expect(() => action.run(runtimeContext())).not.toThrow();
  });

  it("dispatches through the selected workspace's controller (terminal path, unpaired)", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");
    const { context, runCommand } = panelContext({ fake: docFiles() });
    const controller = panel.render(context).values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");

    const action = requireValidateAction(contributions);
    if (action.enabled === undefined) throw new Error("Expected an enabled gate");
    const runtime = runtimeContext();
    expect(action.enabled(runtime)).toBe(true);

    await action.run(runtime);
    // The terminal command is DERIVED from the request inside the controller
    // (the action passes no command of its own) — byte-identical to the Run
    // view button's.
    expect(runCommand).toHaveBeenCalledWith({
      title: "Doorstop: validate",
      command: "doorstop",
      metadata: { "opendoor.op": "validate" },
      open: true,
    });
    // The dispatch landed on the SAME controller the panel render mirrors, so
    // the run's outcome reaches the panel's status bar without any navigation.
    expect(controller.runInProgress).toBeUndefined();
    expect(panel.render(context).values[0]).toBe(controller);
  });

  it("dispatches through the controller's peer path and honors the run-in-flight invariant", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined) throw new Error("Expected opendoor panel contribution");
    const peer = vi.fn(() => Promise.resolve(makeRunResponse()));
    const { context, runCommand } = panelContext({ fake: docFiles(), peer, provider: opendoorProvider });
    const controller = panel.render(context).values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    const action = requireValidateAction(contributions);

    // NOT awaited: the in-flight window is what these assertions observe.
    const dispatched = action.run(runtimeContext());
    expect(peer).toHaveBeenCalledWith(DOORSTOP_RUN_OPERATION, { op: "validate" });
    // The paired path never touches the terminal.
    expect(runCommand).not.toHaveBeenCalled();
    // The dispatched run is the CONTROLLER's run: the in-flight marker is
    // set synchronously, before the request resolves.
    expect(controller.runInProgress).toBe("Doorstop: validate");

    // A second palette dispatch while the first is in flight reaches the same
    // choke point and is refused — no overlapping run, from any entry point.
    void action.run(runtimeContext());
    expect(peer).toHaveBeenCalledTimes(1);
    await dispatched;

    await flushAll();
    expect(controller.runInProgress).toBeUndefined();
    expect(controller.lastRun?.op).toBe("validate");
    expect(controller.lastRun?.status).toBe("ok");
    expect(controller.lastRun?.title).toBe("Doorstop: validate");
  });
});

// --- panel invalidation (Plan Phase C step C1) --------------------------------------

describe("panel invalidation", () => {
  it("rescans for an agent-activity invalidation of workspace.files, coalescing while a load runs", async () => {
    const contributions = createContributions();
    const panel = contributions.workspacePanels?.[0];
    if (panel === undefined || panel.onInvalidate === undefined) {
      throw new Error("Expected opendoor panel contribution with onInvalidate");
    }

    const fake = docFiles();
    const { context } = panelContext({ fake });
    const controller = panel.render(context).values[0] as DoorstopWorkspaceController | undefined;
    if (controller === undefined) throw new Error("Expected the render to bind the controller");
    controller.hostConnected();
    await flushAll();
    if (controller.result === undefined) throw new Error("Expected the first load to land");
    const firstWalk = fake.listCalls.length;
    expect(firstWalk).toBeGreaterThan(0);

    // The host's automatic invalidation (plan C1: agent work finished in the
    // workspace) routes through the SAME unconditional rescan as the manual
    // Refresh action — observable as a fresh discovery walk over the fake.
    await panel.onInvalidate(context, { reason: "agent-activity", resources: ["workspace.files"] });
    await flushAll();
    const walkSize = fake.listCalls.length - firstWalk;
    expect(walkSize).toBeGreaterThan(0);
    expect(controller.stale).toBe(false);
    expect(controller.loading).toBe(false);
    if (controller.result === undefined) throw new Error("Expected the rescan load to land");
    expect(controller.result.index.byUid.has("REQ0001")).toBe(true);

    // An invalidation storm (two mutations landing in the same tick, before
    // the first rescan's load can land) coalesces into ONE walk: the second
    // invalidation JOINS the running load (the controller's re-entrant
    // guard), so exactly one walk's worth of list calls is added.
    const beforeStorm = fake.listCalls.length;
    const stormA = panel.onInvalidate(context, { reason: "mutation", resources: ["workspace.files"] });
    const stormB = panel.onInvalidate(context, { reason: "mutation", resources: ["workspace.files"] });
    await Promise.all([stormA, stormB]);
    await flushAll();
    expect(fake.listCalls.length).toBe(beforeStorm + walkSize);
  });
});

// --- workspace label cache choreography ---------------------------------------------

describe("workspace status label cache", () => {
  it("shows nothing while the first load is in flight and does not stack a second load", async () => {
    const { visible, items } = requireLabel(createContributions());
    const { context, requestRender } = labelContext(docFiles());
    const first = deferred<DoorstopWorkspaceResult>();
    loadMock.mockImplementationOnce(() => first.promise);

    // Miss → kick off the load; synchronous cycle renders nothing.
    expect(visible(context)).toBe(false);
    expect(items(context)).toEqual([]);
    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(loadMock.mock.calls[0]?.[0]).toBe(context.files);

    // The host may re-invoke items()/visible() while the load runs (its own
    // render schedule): still no items, and no second load is stacked.
    expect(visible(context)).toBe(false);
    expect(items(context)).toEqual([]);
    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(requestRender).not.toHaveBeenCalled();

    // Landing caches the result, bumps the LRU, and asks the host to
    // re-render — after which the label appears.
    first.resolve(makeResult({ items: 42, suspectLinks: 3, unreviewedChanges: 5 }));
    await flushAll();
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(visible(context)).toBe(true);
    expect(items(context)).toEqual([
      {
        type: "text",
        text: "REQ 42 · 3 suspect · 5 unreviewed",
        title: "Doorstop requirements — informational",
      },
    ]);
    // Landed entry is cached: no further load on the next read.
    expect(loadMock).toHaveBeenCalledTimes(1);
  });

  it("formats the counts, omitting the zero parts", async () => {
    const { visible, items } = requireLabel(createContributions());

    // All-zero extras → just the total.
    loadMock.mockImplementationOnce(() => Promise.resolve(makeResult({ items: 3 })));
    const { context } = labelContext(docFiles());
    items(context);
    await flushAll();
    expect(visible(context)).toBe(true);
    expect(items(context)).toEqual([
      { type: "text", text: "REQ 3", title: "Doorstop requirements — informational" },
    ]);

    // Only the unreviewed part present.
    loadMock.mockImplementationOnce(() => Promise.resolve(makeResult({ items: 7, unreviewedChanges: 2 })));
    const { context: context2 } = labelContext(docFiles(), makeWorkspace("workspace-2"));
    items(context2);
    await flushAll();
    expect(items(context2)).toEqual([
      { type: "text", text: "REQ 7 · 2 unreviewed", title: "Doorstop requirements — informational" },
    ]);

    // Only the suspect part present.
    loadMock.mockImplementationOnce(() => Promise.resolve(makeResult({ items: 9, suspectLinks: 4 })));
    const { context: context3 } = labelContext(docFiles(), makeWorkspace("workspace-3"));
    items(context3);
    await flushAll();
    expect(items(context3)).toEqual([
      { type: "text", text: "REQ 9 · 4 suspect", title: "Doorstop requirements — informational" },
    ]);
  });

  it("renders no label for a workspace with no Doorstop documents (real discovery run)", async () => {
    const { visible, items } = requireLabel(createContributions());

    // Default mock implementation = the real discovery pipeline over the
    // empty workspace.
    const { context, requestRender } = labelContext(emptyFiles());
    expect(visible(context)).toBe(false);
    expect(items(context)).toEqual([]);
    await flushAll();
    expect(loadMock).toHaveBeenCalledTimes(1);
    // The landing re-renders, but the empty workspace still has nothing to say.
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(visible(context)).toBe(false);
    expect(items(context)).toEqual([]);
    // Cached (empty) result: repeated reads never re-run discovery.
    expect(items(context)).toEqual([]);
    expect(loadMock).toHaveBeenCalledTimes(1);
  });

  it("drops a failed load so the next items() retries (no permanent hidden label)", async () => {
    const { visible, items } = requireLabel(createContributions());

    const { context, requestRender } = labelContext(docFiles());
    loadMock.mockRejectedValueOnce(new Error("federated reconnect dropped the files call"));

    // The transient failure hides the label for this cycle but never throws.
    expect(items(context)).toEqual([]);
    await flushAll();
    expect(loadMock).toHaveBeenCalledTimes(1);
    expect(visible(context)).toBe(false);
    // Nothing new to render on a failure — and no re-render → no retry loop.
    expect(requestRender).not.toHaveBeenCalled();

    // The NEXT items() (a cache miss — the failed entry was dropped) retries
    // the load; when it lands the label appears.
    expect(items(context)).toEqual([]);
    expect(loadMock).toHaveBeenCalledTimes(2);
    await flushAll();
    expect(requestRender).toHaveBeenCalledTimes(1);
    expect(visible(context)).toBe(true);
    expect(items(context)).toEqual([
      { type: "text", text: "REQ 1 · 1 unreviewed", title: "Doorstop requirements — informational" },
    ]);
  });

  it("keeps the LRU bounded at insert (not only at landing) and bumps entries on access", async () => {
    const { visible, items } = requireLabel(createContributions());

    // Real loads over the one-document workspace: every workspace gets a
    // visible label once its load lands.
    const contexts = Array.from({ length: LABEL_LIMIT + 1 }, (_, index) =>
      labelContext(docFiles(), makeWorkspace(`workspace-${String(index)}`)),
    );
    for (let index = 0; index < LABEL_LIMIT; index += 1) {
      items(contexts[index]!.context);
      await flushAll();
    }
    expect(loadMock).toHaveBeenCalledTimes(LABEL_LIMIT);
    for (let index = 0; index < LABEL_LIMIT; index += 1) {
      expect(visible(contexts[index]!.context)).toBe(true);
    }

    // Accessing workspace 0 moves it to the LRU tail (access-time ordering,
    // like the panel registry's for() bump).
    expect(items(contexts[0]!.context)).toHaveLength(1);

    // Inserting one more past the limit evicts the least-recently-used —
    // workspace 1 — synchronously at INSERT time: workspace 0 (bumped) and
    // workspace 8 (still in flight) must still be present right now, before
    // workspace 8's load has landed.
    const workspace8 = contexts[LABEL_LIMIT]!;
    items(workspace8.context);
    expect(visible(contexts[0]!.context)).toBe(true); // bumped tail survives
    expect(visible(contexts[1]!.context)).toBe(false); // evicted (oldest)
    expect(loadMock).toHaveBeenCalledTimes(LABEL_LIMIT + 1);

    // The evicted workspace's next read is a fresh cache miss → re-load.
    expect(items(contexts[1]!.context)).toEqual([]);
    expect(loadMock).toHaveBeenCalledTimes(LABEL_LIMIT + 2);

    // The ninth load lands and shows its label like any other.
    await flushAll();
    expect(visible(workspace8.context)).toBe(true);
  });

  it("drops a stale landing for an evicted-and-recreated entry (in-flight guard)", async () => {
    const { visible, items } = requireLabel(createContributions());

    const { context: contextA, requestRender: renderA } = labelContext(docFiles(), makeWorkspace("workspace-A"));
    const firstLoad = deferred<DoorstopWorkspaceResult>();
    loadMock.mockImplementationOnce(() => firstLoad.promise);

    // Workspace A starts a load that never lands yet.
    items(contextA);
    expect(loadMock).toHaveBeenCalledTimes(1);

    // Eight more workspaces land, pushing A out of the LRU while its load is
    // still in flight (the 9th insert evicts A — the oldest entry).
    const fillers = Array.from({ length: LABEL_LIMIT }, (_, index) =>
      labelContext(docFiles(), makeWorkspace(`filler-${String(index)}`)),
    );
    for (const { context } of fillers) {
      items(context);
      await flushAll();
    }
    expect(loadMock).toHaveBeenCalledTimes(LABEL_LIMIT + 1);
    expect(renderA).not.toHaveBeenCalled(); // A's load never landed

    // A fresh read of A is a cache miss again: a new entry + new load land
    // (default = the real pipeline).
    items(contextA);
    expect(loadMock).toHaveBeenCalledTimes(LABEL_LIMIT + 2);
    await flushAll();
    expect(renderA).toHaveBeenCalledTimes(1);
    const freshText = items(contextA);
    expect(freshText).toEqual([
      { type: "text", text: "REQ 1 · 1 unreviewed", title: "Doorstop requirements — informational" },
    ]);

    // The ORIGINAL load finally lands — but it belongs to the evicted entry,
    // so the landing is dropped: no re-render, no clobbering of the fresh
    // result.
    renderA.mockClear();
    firstLoad.resolve(makeResult({ items: 999, suspectLinks: 1, unreviewedChanges: 1 }));
    await flushAll();
    expect(renderA).not.toHaveBeenCalled();
    expect(items(contextA)).toEqual(freshText);
    expect(visible(contextA)).toBe(true);
  });
});
