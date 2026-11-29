// @vitest-environment happy-dom
//
// Coordinator/layout/render-root tests for the Doorstop panel body element
// (src/browser/doorstop-panel-element.ts). The section-specific describes now
// live in sections/*.test.ts; shared scaffolding lives in
// doorstop-panel-element-test-support.ts and is imported below.

import { afterEach, describe, expect, it, vi } from "vitest";
import { type Workspace } from "@jmfederico/pi-web/plugin-api";
import { type DoorstopWorkspaceJob } from "./doorstop-panel-controller.js";
import { type DoorstopWorkspaceResult } from "./doorstop-panel.js";
import {
  EMPTY_WORKSPACE_MESSAGE,
  type DoorstopPanelBodyElement,
} from "./doorstop-panel-elements.js";
import { composeSetupCommand } from "./doorstop-prompts.js";
import { text, tree } from "../test-support.js";
import {
  flushMicro,
  makeDocument,
  makeItem,
  makeResult,
  makeTreeResult,
  settle,
} from "../test-fixtures.js";
import {
  opendoorProvider,
  mountBody,
  bindBody,
  clickRunAction,
  openView,
  makeRunResponse,
  resetElementTestEnvironment,
} from "./doorstop-panel-element-test-support.js";

// Shared DOM/confirm reset between tests.
afterEach(resetElementTestEnvironment);

describe("DoorstopPanelBodyElement (toolbar + empty/loading/error/stale states)", () => {
  it("renders the empty state with the doorstop create hint when no documents exist", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeResult([], [])));
    expect(controller.result?.index.documents).toHaveLength(0);

    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    const empty = root.querySelector(".doorstop-empty");
    expect(empty?.textContent).toContain("doorstop create REQ ./reqs");
    expect(empty?.textContent).toContain(EMPTY_WORKSPACE_MESSAGE);
    // The empty state offers the agent-driven setup affordance when a panel
    // context is bound.
    expect(root.querySelector(".doorstop-setup")).not.toBeNull();
    // The toolbar still offers a lone "All" chip.
    expect(root.querySelectorAll(".doorstop-doc-chip")).toHaveLength(1);
    expect(root.querySelector(".doorstop-doc-prefix")?.textContent).toBe("All");
  });

  it("inserts the /opendoor-setup dispatch command and focuses the editor when the empty state's button is clicked", async () => {
    const insertText = vi.fn();
    const focusPrompt = vi.fn();
    const { body } = await mountBody(() => Promise.resolve(makeResult([], [])), { insertText, focusPrompt });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    const button = root.querySelector<HTMLButtonElement>(".doorstop-setup");
    expect(button?.type).toBe("button");
    button?.click();
    await flushMicro(body);

    expect(insertText).toHaveBeenLastCalledWith(composeSetupCommand());
    expect(focusPrompt).toHaveBeenCalled();
  });

  it("renders loading copy before a result lands and an error alert afterwards", async () => {
    let resolveJob: ((result: DoorstopWorkspaceResult) => void) | undefined;
    const job: DoorstopWorkspaceJob = () =>
      new Promise<DoorstopWorkspaceResult>((resolve) => {
        resolveJob = resolve;
      });
    const { body, controller, context } = await mountBody(job);
    // No result yet: the loading copy is visible.
    expect(body.shadowRoot?.textContent).toContain("Loading workspace…");

    // A rejected load surfaces as the attributed error alert.
    resolveJob?.(makeResult([], []));
    await settle();
    controller.error = "Workspace read failed: EACCES";
    bindBody(body, controller, context);
    await flushMicro(body);
    const alert = body.shadowRoot?.querySelector<HTMLElement>(".doorstop-error[role=alert]");
    expect(alert?.textContent).toBe("Workspace read failed: EACCES");
  });

  it("renders the stale notice as a button that rescans, and clears it", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    controller.stale = true;
    bindBody(body, controller, context);
    await flushMicro(body);
    const stale = body.shadowRoot?.querySelector<HTMLElement>(".doorstop-stale");
    expect(stale?.textContent).toBe("stale — refresh");
    // The stale notice is a button: clicking it rescans the workspace.
    const invalidate = vi.spyOn(controller, "invalidate").mockImplementation(() => Promise.resolve());
    stale?.click();
    await settle();
    expect(invalidate).toHaveBeenCalledTimes(1);

    controller.stale = false;
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-stale")).toBeNull();
  });

  it("renders the document tree chips with counts + dots; clicks filter the list; All clears it", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    // REQ has a reviewed item + an unreviewed suspect item; TST two unreviewed items.
    const chips = [...root.querySelectorAll<HTMLElement>(".doorstop-doc-chip")];
    expect(chips.map((chip) => chip.querySelector(".doorstop-doc-prefix")?.textContent)).toEqual(["All", "REQ", "TST"]);
    const reqChip = chips[1];
    const tstChip = chips[2];
    if (reqChip === undefined || tstChip === undefined) throw new Error("chips");
    expect(reqChip.textContent).toContain("REQ");
    expect(reqChip.textContent).toContain("2");
    expect(tstChip.textContent).toContain("← REQ"); // tree edge from config.parent
    expect(tstChip.textContent).toContain("TST");
    // Dots: REQ → unreviewed + suspect; TST → unreviewed.
    expect([...reqChip.querySelectorAll(".doorstop-dot")].map((dot) => dot.className)).toEqual([
      "doorstop-dot doorstop-dot-unreviewed",
      "doorstop-dot doorstop-dot-suspect",
    ]);
    expect([...tstChip.querySelectorAll(".doorstop-dot")].map((dot) => dot.className)).toEqual([
      "doorstop-dot doorstop-dot-unreviewed",
    ]);

    // All items are listed before any filter.
    expect(root.querySelectorAll(".doorstop-item-row")).toHaveLength(4);

    // Clicking the REQ chip filters the list to REQ items.
    reqChip.click();
    expect(controller.selectedDocumentPrefix).toBe("REQ");
    bindBody(body, controller, context);
    await flushMicro(body);
    const uidCells = [...root.querySelectorAll(".doorstop-item-uid")].map((cell) => cell.textContent);
    expect(uidCells).toEqual(["REQ0001", "REQ0002"]);

    // The "All" chip clears the document filter.
    const allChip = root.querySelector<HTMLElement>('.doorstop-doc-chip[data-prefix=""]');
    allChip?.click();
    expect(controller.selectedDocumentPrefix).toBe("");
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelectorAll(".doorstop-item-row")).toHaveLength(4);
  });

  it("surfaces diagnostics (truncated/binary/parse) as an inline warning strip", async () => {
    const { body } = await mountBody(() =>
      Promise.resolve(
        makeResult(
          [],
          [makeDocument()],
          [
            { severity: "error", path: "reqs/REQ0001.yml", message: "invalid contents: reqs/REQ0001.yml: YAML error" },
            { severity: "warning", path: "reqs/REQ0002.yml", message: "File content truncated by the workspace API and skipped" },
          ],
        ),
      ),
    );
    const root = body.shadowRoot;
    const strip = root?.querySelector(".doorstop-diagnostics");
    expect(strip?.textContent).toContain("invalid contents: reqs/REQ0001.yml: YAML error");
    expect(strip?.textContent).toContain("truncated by the workspace API");
    expect(strip?.textContent).toContain("reqs/REQ0001.yml");
    expect(strip?.querySelector(".doorstop-diagnostic.doorstop-error")).not.toBeNull();
    expect(strip?.querySelector(".doorstop-diagnostic.doorstop-warning")).not.toBeNull();
  });

  it("renders the diagnostics strip inside the stacked list, above the items, within the split", async () => {
    const reqConfig = makeDocument({ directoryPath: "reqs", configPath: "reqs/.doorstop.yml", prefix: "REQ", digits: 4 });
    const item = makeItem({ uid: "REQ0001", documentPrefix: "REQ", path: "reqs/REQ0001.yml", level: "1.0", text: "The system shall do X." });
    const { body } = await mountBody(() =>
      Promise.resolve(
        makeResult(
          [item],
          [reqConfig],
          [{ severity: "warning", path: "reqs/REQ0001.yml", message: "binary file skipped" }],
          new Set(["reqs/REQ0001.yml"]),
        ),
      ),
    );
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    // Stacked order (list above, detail below): the list pane precedes the
    // detail pane as direct children of the split.
    const split = root.querySelector(".doorstop-split");
    const list = split?.querySelector(".doorstop-list");
    const detailPane = split?.querySelector(".doorstop-detail-pane");
    expect(split).not.toBeNull();
    if (split == null || list == null || detailPane == null) throw new Error("panes");
    const splitChildren = [...split.children];
    expect(splitChildren.indexOf(list)).toBeLessThan(splitChildren.indexOf(detailPane));

    // The strip renders inside the scrolling list, above the items.
    const strip = list.querySelector(".doorstop-diagnostics");
    const items = list.querySelector(".doorstop-items");
    expect(strip).not.toBeNull();
    expect(items).not.toBeNull();
    if (strip == null || items == null) throw new Error("strip/items");
    const listChildren = [...list.children];
    expect(listChildren.indexOf(strip)).toBeGreaterThan(-1);
    expect(listChildren.indexOf(items)).toBeGreaterThan(-1);
    expect(listChildren.indexOf(strip)).toBeLessThan(listChildren.indexOf(items));
  });

  it("still renders the diagnostics strip when the workspace has diagnostics but zero documents", async () => {
    const { body } = await mountBody(() =>
      Promise.resolve(
        makeResult([], [], [
          { severity: "error", path: "reqs/REQ0001.yml", message: "invalid contents: reqs/REQ0001.yml: YAML error" },
        ]),
      ),
    );
    const root = body.shadowRoot;
    // The strip must not be silently dropped just because no document parsed
    // (the exact case the strip exists for): it renders above the empty state.
    const strip = root?.querySelector(".doorstop-diagnostics");
    expect(strip).not.toBeNull();
    expect(strip?.textContent).toContain("YAML error");
    expect(strip?.textContent).toContain("reqs/REQ0001.yml");
    expect(root?.querySelector(".doorstop-empty")?.textContent).toContain(EMPTY_WORKSPACE_MESSAGE);
  });
});

describe("DoorstopPanelBodyElement (layout sections: actions / filters / item action row / status bar)", () => {
  it("composes the panel sections in order", async () => {
    const { body } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // The panel body is: project-actions → (error alert) → viewer → status
    // bar. The error alert is a div, so the sections are the direct <section>
    // children. Before the first run the status bar renders nothing (no row),
    // and the item action row lives INSIDE the viewer's detail pane since
    // plan-view-tabs B3/D5 — there is no panel-level palette section.
    const sections = [...root.children].filter((child) => child.tagName === "SECTION");
    expect(sections.map((section) => section.className)).toEqual([
      // Plan plan-panel-chrome-alignment §2: the toolbar also carries the
      // host's shared-UI toolbar class.
      "doorstop-project-actions ui-toolbar",
      "doorstop-viewer",
    ]);
    expect(root.querySelector(".doorstop-status-bar")).toBeNull();
    expect(root.querySelector(".doorstop-action-palette")).toBeNull();
  });

  it("keeps the full section order (actions → viewer → status bar) after a run", async () => {
    const peer = vi.fn(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });

    // plan-view-tabs B2: the run controls live in the Run view, so the run is
    // triggered there and the panel returns to the items view before the
    // section order is read.
    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    await openView(body, controller, context, "items");
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // With a live run committed, the summary status bar is the LAST section:
    // project-actions → viewer → status-bar (the error alert is absent here,
    // and the item action row stays inside the detail pane until an item is
    // selected).
    const sections = [...root.children].filter((child) => child.tagName === "SECTION");
    expect(sections.map((section) => section.className)).toEqual([
      "doorstop-project-actions ui-toolbar",
      "doorstop-viewer",
      "doorstop-status-bar",
    ]);
    // Summary-only: badge + meta in the bar, no detail body anywhere else in
    // this view (the items view has no last-run body; the detail lives in the
    // Run / Git views).
    expect(root.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(root.querySelector(".doorstop-last-run-status")).not.toBeNull();
    expect(root.querySelector(".doorstop-last-run-meta")).not.toBeNull();
    expect(root.querySelector(".doorstop-last-run-dismiss")).toBeNull();
    expect(root.querySelector(".doorstop-last-run-detail-link")).not.toBeNull();
  });

  it("shows the project path as the project-actions heading", async () => {
    const { body } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // The heading is the workspace path's basename ("repo" for /repo); the
    // full path is the tooltip. Without a bound context the static
    // "Doorstop" label is the fallback.
    const title = root.querySelector(".doorstop-title");
    expect(title).not.toBeNull();
    expect(title?.textContent?.trim()).toBe("repo");
    expect(title?.getAttribute("title")).toBe("/repo");
  });

  it("renders the document/state/search filters in their own row above the split", async () => {
    const { body } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    const viewer = root.querySelector(".doorstop-viewer");
    const filters = viewer?.querySelector(".doorstop-list-filters");
    const split = viewer?.querySelector(".doorstop-split");
    expect(filters).not.toBeNull();
    expect(split).not.toBeNull();
    if (viewer === null || filters === null || filters === undefined || split === null || split === undefined) {
      throw new Error("viewer/filters/split");
    }
    const viewerChildren = [...viewer.children];
    expect(viewerChildren.indexOf(filters)).toBeLessThan(viewerChildren.indexOf(split));
    // The filter row owns the doc chips, the state filter, and the search.
    expect(filters.querySelector(".doorstop-doc-chip")).not.toBeNull();
    expect(filters.querySelector(".doorstop-state-filter")).not.toBeNull();
    expect(filters.querySelector(".doorstop-search")).not.toBeNull();
    // The project-actions row no longer carries any of them.
    const actions = root.querySelector(".doorstop-project-actions");
    expect(actions?.querySelector(".doorstop-doc-chip")).toBeNull();
    expect(actions?.querySelector(".doorstop-state-filter")).toBeNull();
    expect(actions?.querySelector(".doorstop-search")).toBeNull();
  });

  it("renders no action row without a selection; hides it in the findings view and with no documents", async () => {
    // Plan-view-tabs D5: the palette's "Select an item…" placeholder is GONE —
    // the detail pane's own empty state already says the same thing, so the
    // action row simply does not render.
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    expect(root.querySelector(".doorstop-action-palette")).toBeNull();
    expect(root.querySelector(".doorstop-detail-pane")?.textContent).toContain(
      "Select an item in the list to inspect its details.",
    );

    // The findings view has no detail pane, hence no action row (plan-view-tabs
    // D1: the view is controller state — re-bind mirrors it onto the body like
    // the host render would).
    root.querySelector<HTMLElement>(".doorstop-view-findings")?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelector(".doorstop-action-palette")).toBeNull();

    // A workspace with zero documents has no detail pane either.
    const noDocs = await mountBody(() => Promise.resolve(makeResult([], [])));
    expect(noDocs.body.shadowRoot?.querySelector(".doorstop-action-palette")).toBeNull();
  });

  it("renders the item action row inside the detail pane, under the item head (D5 merge)", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    // The full action set lives in the DETAIL PANE now.
    const detailPane = root.querySelector(".doorstop-detail-pane");
    const actionRow = detailPane?.querySelector(".doorstop-action-palette");
    expect(actionRow).not.toBeNull();
    for (const selector of [
      ".doorstop-review",
      ".doorstop-clear",
      ".doorstop-link",
      ".doorstop-target-input",
      ".doorstop-menu-toggle",
    ]) {
      expect(actionRow?.querySelector(selector)).not.toBeNull();
    }

    // It sits IN the uid/level/header row, right-bound: the palette is a
    // child of the detail head, and the head still precedes the item body.
    const detail = detailPane?.querySelector(".doorstop-detail");
    if (detail === null || detail === undefined) throw new Error("detail");
    const children = [...detail.children];
    const head = detail.querySelector(".doorstop-detail-head");
    const textTitle = [...detail.querySelectorAll(".doorstop-section-title")][0];
    if (head === null || textTitle === undefined) throw new Error("detail children");
    expect(head.contains(actionRow as Node)).toBe(true);
    expect(children.indexOf(head)).toBeLessThan(children.indexOf(textTitle));

    // There is no panel-level copy: the row is inside the viewer only, and the
    // legacy `.doorstop-actions` / per-item edit/unlink buttons never return.
    expect(root.querySelector(".doorstop-viewer .doorstop-action-palette")).not.toBeNull();
    expect(root.querySelector(".doorstop-actions")).toBeNull();
    for (const selector of [
      ".doorstop-edit",
      ".doorstop-unlink",
    ]) {
      expect(root.querySelector(selector)).toBeNull();
    }
  });

  it("keeps the summary status bar in the findings view", async () => {
    const peer = vi.fn(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });
    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    // Switch to the findings view: the palette must vanish, the summary
    // status bar must remain (with its link to the run's detail).
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-view-findings")?.click();
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-action-palette")).toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(body.shadowRoot?.querySelector(".doorstop-last-run-detail-link")).not.toBeNull();
  });
});

// Plan plan-panel-chrome-alignment §1: the panel's own shadow root opts into
// the host's shared UI bundle. The lifecycle mirrors pi-web's FilesPanel idiom
// (register on connect, release on disconnect, release + re-register when the
// property is swapped while connected) — a leaked registration would keep the
// host's shared sheet adopted for a detached root.
describe("DoorstopPanelBodyElement (host stylesheet integration)", () => {
  function makeIntegration() {
    const releases: Array<ReturnType<typeof vi.fn>> = [];
    const registerRoot = vi.fn(() => {
      const release = vi.fn();
      releases.push(release);
      return release;
    });
    return { integration: { registerRoot }, registerRoot, releases };
  }

  it("registers its shadow root with sharedUi on connect and releases on disconnect", async () => {
    const { body } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const { integration, registerRoot, releases } = makeIntegration();

    body.stylesheetIntegration = integration;
    // The element is already connected: the setter registers immediately.
    expect(registerRoot).toHaveBeenCalledTimes(1);
    expect(registerRoot).toHaveBeenCalledWith(body.shadowRoot, { sharedUi: true });

    body.remove();
    expect(releases[0]).toHaveBeenCalledTimes(1);

    // Reconnect registers again (the release is per connection).
    document.body.append(body);
    await flushMicro(body);
    expect(registerRoot).toHaveBeenCalledTimes(2);
  });

  it("stores a pre-connect binding and registers it in connectedCallback", async () => {
    // The real host (plugwire) binds properties BEFORE the element is
    // appended: the setter must then store only, and `connectedCallback`
    // must pick the registration up through its `releaseStyles ??= ...`.
    const { integration, registerRoot } = makeIntegration();
    const { body } = await mountBody(() => Promise.resolve(makeTreeResult()), { stylesheetIntegration: integration });

    expect(registerRoot).toHaveBeenCalledTimes(1);
    expect(registerRoot).toHaveBeenCalledWith(body.shadowRoot, { sharedUi: true });
  });

  it("releases the old root registration when the property is swapped", async () => {
    const { body } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const first = makeIntegration();
    const second = makeIntegration();

    body.stylesheetIntegration = first.integration;
    expect(first.registerRoot).toHaveBeenCalledTimes(1);

    body.stylesheetIntegration = second.integration;
    expect(first.releases[0]).toHaveBeenCalledTimes(1);
    expect(second.registerRoot).toHaveBeenCalledTimes(1);

    // Swapping to the SAME value is a no-op (no extra round-trip).
    body.stylesheetIntegration = second.integration;
    expect(second.registerRoot).toHaveBeenCalledTimes(1);

    // Clearing the property releases the current registration.
    body.stylesheetIntegration = undefined;
    expect(second.releases[0]).toHaveBeenCalledTimes(1);
  });
});
