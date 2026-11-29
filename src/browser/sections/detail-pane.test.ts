// @vitest-environment happy-dom
//
// Element-level tests for the detail-pane section (src/browser/sections/detail-pane.ts):
// the item action row (review/clear/link/stage/unstage + the Ask-agent menu),
// links, references, attributes, findings and changes since review. Describe
// blocks moved verbatim from doorstop-panel-element.test.ts and — plan-view-tabs
// B3/D5, when the item-action palette merged into the detail pane — from the
// deleted sections/item-action-palette.test.ts; shared scaffolding lives in
// ../doorstop-panel-element-test-support.ts.

import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { html } from "lit";
import type {
  MarkdownRenderRequest,
  TerminalCommandRun,
  TerminalCommandRunHandle,
} from "@jmfederico/pi-web/plugin-api";
import { type DoorstopIndex } from "../../doorstop-contract.js";
import {
  DOORSTOP_GIT_STAGE_OPERATION,
  DOORSTOP_GIT_STATUS_OPERATION,
  DOORSTOP_GIT_STATUS_FILES_MAX,
  DOORSTOP_GIT_UNSTAGE_OPERATION,
  type DoorstopGitStatusFile,
  type DoorstopGitStatusResponse,
} from "../../doorstop-backend-contract.js";
import { parseDoorstopItem } from "../../doorstop-model.js";
import { computeItemStamp } from "../../doorstop-state.js";
import {
  composeReviewCommand,
  draftChildRequirementPrompt,
  explainItemPrompt,
  fixSuspectLinksPrompt,
  reviewReadinessPrompt,
} from "../doorstop-prompts.js";
import { shortFingerprint, type DoorstopPanelBodyElement } from "../doorstop-panel-elements.js";
import type { DoorstopMarkdownRenderer } from "../doorstop-markdown.js";
import { text } from "../../test-support.js";
import {
  flushMicro,
  makeDocument,
  makeItem,
  makeResult,
  makeTreeResult,
  settle,
} from "../../test-fixtures.js";
import {
  opendoorProvider,
  reviewedBlob,
  makeEditedItemResult,
  makeBaselineResponse,
  withGitStatusBackend,
  mountBody,
  mountGitBody,
  bindBody,
  makeRunResponse,
  makeRun,
  selectItemRow,
  stubConfirm,
  makeGitStatusResponse,
  gitStatusFile,
  clickRunAction,
  type WindowWithConfirm,
  resetElementTestEnvironment,
} from "../doorstop-panel-element-test-support.js";

// Shared DOM/confirm reset between tests.
afterEach(resetElementTestEnvironment);

/** The element-local state members the narrow `DoorstopPanelBodyElement`
 *  section interface does not expose (`targetError` and a writable
 *  `context`). Tests reach the class fields directly, exactly as the
 *  element's own handlers do. */
interface BodyShell {
  targetError: string | undefined;
  context: { prompt: { insertText: Mock } } | undefined;
}
function bodyShell(body: DoorstopPanelBodyElement): BodyShell {
  return body as unknown as BodyShell;
}

/** A stand-in for the host `markdown-rendering@1` capability: it records the
 *  request and returns a recognizable template result, so the tests can assert
 *  (a) the exact request the detail pane built and (b) that the host template
 *  is embedded structurally instead of being flattened to a string. */
function fakeMarkdownRenderer(): { renderer: DoorstopMarkdownRenderer; render: Mock } {
  const render = vi.fn((request: MarkdownRenderRequest) => html`<div class="markdown-stub">${request.text}</div>`);
  return { renderer: { render }, render };
}

describe("DoorstopPanelBodyElement (detail pane: item text is host-rendered Markdown, plan §2.1)", () => {
  it("renders the item body through the host renderer with the workspace machine id and the raw item text", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      markdownRenderer: renderer,
    });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context, renderer);
    await flushMicro(body);

    const bodyCell = root.querySelector(".doorstop-detail .doorstop-text.doorstop-text-markdown");
    if (bodyCell === null) throw new Error("markdown item body");
    // The host template result renders inside THIS shadow tree.
    expect(bodyCell.querySelector(".markdown-stub")?.textContent).toBe("The system shall do X.");
    // One render for the item body — the pane never feeds flags, chips, link
    // rows, references, findings or the header through the renderer.
    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith({
      machineId: "local",
      text: "The system shall do X.",
      allowManualPreview: true,
    });
    // `truncated` is never sent: a truncated read never reaches the index.
    expect(render.mock.calls[0]?.[0]).not.toHaveProperty("truncated");
    // No escaped-text fallback node next to it.
    expect(root.querySelector(".doorstop-detail p.doorstop-text")).toBeNull();
  });

  it("keeps the escaped-text rendering when no host renderer is wired (fallback)", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const plain = root.querySelector(".doorstop-detail p.doorstop-text");
    expect(plain?.textContent).toBe("The system shall do X.");
    expect(plain?.classList.contains("doorstop-text-markdown")).toBe(false);
    expect(root.querySelector(".doorstop-text-markdown")).toBeNull();
  });

  it("renders the empty marker without calling the renderer", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { body, controller, context } = await mountBody(
      () => Promise.resolve(makeResult([makeItem({ uid: "REQ0001", documentPrefix: "REQ", text: "" })], [makeDocument()])),
      { markdownRenderer: renderer },
    );
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context, renderer);
    await flushMicro(body);

    const empty = root.querySelector(".doorstop-detail .doorstop-text.doorstop-text-empty");
    expect(empty?.textContent).toBe("empty");
    expect(root.querySelector(".doorstop-text-markdown")).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it("does not duplicate a markdown item's header inside the rendered body", async () => {
    // The item flows through the REAL model chain: `parseDoorstopItem` lifts the
    // leading `# Heading` into `item.header` and hands the detail pane a body
    // WITHOUT it (doorstop-model.ts deriveMarkdownBody), which is exactly the
    // condition under test — a hand-built ItemRecord could not prove that.
    const { renderer, render } = fakeMarkdownRenderer();
    const document = makeDocument({ itemformat: "markdown" });
    const { item, diagnostics } = parseDoorstopItem(
      "reqs/REQ0001.md",
      "# Identifiers\n\nDoorstop **shall** provide unique identifiers.",
      document,
    );
    expect(diagnostics).toEqual([]);
    expect(item.header).toBe("Identifiers");
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeResult([item], [document])), {
      markdownRenderer: renderer,
    });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context, renderer);
    await flushMicro(body);

    expect(render).toHaveBeenCalledWith({
      machineId: "local",
      text: "Doorstop **shall** provide unique identifiers.",
      allowManualPreview: true,
    });
    // The header renders as the pane's own plain <h3> — once, never as part of
    // the markdown source.
    const head = root.querySelector(".doorstop-detail-head h3");
    expect(head?.textContent).toBe("Identifiers");
    expect(root.querySelector(".doorstop-detail h3 .markdown-stub")).toBeNull();
  });

  it("takes the machine id from the CURRENT context on re-render (federated path)", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      markdownRenderer: renderer,
    });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context, renderer);
    await flushMicro(body);
    expect(render.mock.calls[0]?.[0]).toMatchObject({ machineId: "local" });

    // The host re-binds the same body element against another machine (remote
    // workspace). The request must follow the NEW context, not the one captured
    // at mount time — the host selects its markdown engine per machineId.
    bindBody(body, controller, { ...context, machine: { id: "remote-1", name: "remote-1", kind: "remote" } }, renderer);
    await flushMicro(body);

    expect(render.mock.calls[1]?.[0]).toMatchObject({
      machineId: "remote-1",
      text: "The system shall do X.",
      allowManualPreview: true,
    });
  });
});

describe("DoorstopPanelBodyElement (detail pane: allowlisted prose attributes render Markdown, plan plan-attribute-markdown)", () => {
  /** Mount ONE item whose body is empty (so the only possible renderer call
   *  comes from an attribute) with the given extended attributes, select it and
   *  settle. `text: ""` is deliberate: it keeps "how many times did the pane
   *  call the renderer" a clean assertion about ATTRIBUTES only. */
  async function mountAttributes(
    attributes: Record<string, unknown>,
    options: { markdownRenderer?: DoorstopMarkdownRenderer } = {},
  ) {
    const item = makeItem({ uid: "REQ0001", documentPrefix: "REQ", text: "", attributes });
    const mounted = await mountBody(() => Promise.resolve(makeResult([item], [makeDocument()])), {
      ...(options.markdownRenderer === undefined ? {} : { markdownRenderer: options.markdownRenderer }),
    });
    const root = mounted.body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(mounted.body, mounted.controller, mounted.context, options.markdownRenderer);
    await flushMicro(mounted.body);
    return { ...mounted, root };
  }

  it("renders an allowlisted string attribute through the renderer with the workspace machine id and the exact text", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { root } = await mountAttributes(
      { rationale: "Safety goal SG01 derives this requirement." },
      { markdownRenderer: renderer },
    );

    const row = root.querySelector(".doorstop-attribute.doorstop-attribute-markdown");
    if (row === null) throw new Error("markdown attribute row");
    expect(row.querySelector("dt")?.textContent).toBe("rationale");
    // The host template result renders inside THIS shadow tree.
    expect(row.querySelector("dd .doorstop-text-markdown .markdown-stub")?.textContent).toBe(
      "Safety goal SG01 derives this requirement.",
    );
    // No JSON-quoted <code> next to it.
    expect(row.querySelector("code")).toBeNull();
    // One request, exactly the §2.1 discipline: current machine id, manual
    // preview allowed, never `truncated`.
    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith({
      machineId: "local",
      text: "Safety goal SG01 derives this requirement.",
      allowManualPreview: true,
    });
    expect(render.mock.calls[0]?.[0]).not.toHaveProperty("truncated");
  });

  it("matches the allowlist case-insensitively", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { root } = await mountAttributes({ Rationale: "Capitalised key prose." }, { markdownRenderer: renderer });

    const row = root.querySelector(".doorstop-attribute.doorstop-attribute-markdown");
    expect(row).not.toBeNull();
    expect(row?.querySelector("dt")?.textContent).toBe("Rationale");
    expect(render).toHaveBeenCalledWith({
      machineId: "local",
      text: "Capitalised key prose.",
      allowManualPreview: true,
    });
  });

  it("keeps a non-allowlisted string attribute as quoted code", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { root } = await mountAttributes({ comment: "free-form prose" }, { markdownRenderer: renderer });

    const row = root.querySelector(".doorstop-attribute");
    if (row === null) throw new Error("attribute row");
    expect(row.classList.contains("doorstop-attribute-markdown")).toBe(false);
    expect(row.querySelector("dd code")?.textContent).toBe('"free-form prose"');
    expect(root.querySelector(".doorstop-attribute-markdown")).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it("keeps a non-string value of an allowlisted key as jsonishText", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { root } = await mountAttributes({ rationale: ["first", "second"] }, { markdownRenderer: renderer });

    const row = root.querySelector(".doorstop-attribute");
    if (row === null) throw new Error("attribute row");
    expect(row.classList.contains("doorstop-attribute-markdown")).toBe(false);
    expect(row.querySelector("dd code")?.textContent).toBe('["first","second"]');
    expect(render).not.toHaveBeenCalled();
  });

  it("renders the muted empty marker for a whitespace-only attribute without calling the renderer", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const { root } = await mountAttributes({ rationale: "  \n  " }, { markdownRenderer: renderer });

    const row = root.querySelector(".doorstop-attribute.doorstop-attribute-markdown");
    if (row === null) throw new Error("markdown attribute row");
    expect(row.querySelector("dd .doorstop-text-empty")?.textContent).toBe("empty");
    expect(row.querySelector(".doorstop-text-markdown")).toBeNull();
    expect(row.querySelector(".markdown-stub")).toBeNull();
    expect(render).not.toHaveBeenCalled();
  });

  it("falls back to escaped trimmed text when no host renderer is wired", async () => {
    const { root } = await mountAttributes({ rationale: "# Raw source\n\n*Not* rendered.\n" });

    const row = root.querySelector(".doorstop-attribute.doorstop-attribute-markdown");
    if (row === null) throw new Error("markdown attribute row");
    // Trimmed (the YAML block-scalar trailing newline is dropped), escaped
    // literal source — no <code>, no markup node, no crash.
    expect(row.querySelector("dd")?.textContent).toBe("# Raw source\n\n*Not* rendered.");
    expect(row.querySelector("code")).toBeNull();
    expect(row.querySelector(".doorstop-text-markdown")).toBeNull();
  });

  it("keeps the diff view plain for a rationale change (decision D4)", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const config = makeDocument({ extra: { attributes: { reviewed: ["rationale"] } } });
    const oldVersion = makeItem({
      uid: "REQ0003",
      documentPrefix: "REQ",
      path: "reqs/REQ0003.yml",
      text: "The system shall do Z.",
      attributes: { rationale: "Old rationale." },
    });
    const current = makeItem({
      uid: "REQ0003",
      documentPrefix: "REQ",
      path: "reqs/REQ0003.yml",
      text: "The system shall do Z.",
      attributes: { rationale: "New **rationale**." },
    });
    // The reviewed fingerprint is the PRE-edit stamp → unreviewed + baseline.
    current.reviewed = computeItemStamp(oldVersion, config, true);
    const result = makeResult([current], [config], [], new Set(["reqs/REQ0003.yml"]));
    const backend = withGitStatusBackend((operation: string) =>
      operation === "doorstop.item-baseline"
        ? Promise.resolve(
            makeBaselineResponse({
              source: "review-commit",
              candidates: [{ sha: "abc1234", blob: reviewedBlob(oldVersion) }],
            }),
          )
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountBody(() => Promise.resolve(result), {
      peer: backend,
      provider: opendoorProvider,
      markdownRenderer: renderer,
    });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(body, controller, context, renderer);
    await flushMicro(body);
    const details = root.querySelector<HTMLDetailsElement>(".doorstop-changes");
    if (details === null) throw new Error("no changes section");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    bindBody(body, controller, context, renderer);
    await flushMicro(body);

    const field = [...root.querySelectorAll(".doorstop-changes .doorstop-field-change")].find(
      (change) => change.querySelector(".doorstop-field-name")?.textContent === "rationale",
    );
    if (field === undefined) throw new Error("rationale field change");
    // Exact before/after BYTES, JSON-quoted in <code> — never rendered.
    expect(field.querySelector(".doorstop-field-chip-before")?.textContent).toBe('"Old rationale."');
    expect(field.querySelector(".doorstop-field-chip-after")?.textContent).toBe('"New **rationale**."');
    expect(field.querySelector(".markdown-stub")).toBeNull();
    // The current-value view above IS rich (the extended-attributes row).
    expect(root.querySelector('.doorstop-attribute-markdown .markdown-stub')?.textContent).toBe("New **rationale**.");
    // No render request ever carried the baseline text.
    expect(render.mock.calls.map((call) => (call[0] as MarkdownRenderRequest).text)).not.toContain("Old rationale.");
  });

  it("leaves the item-list rows plain (excerpt + configured attribute pairs)", async () => {
    const { renderer, render } = fakeMarkdownRenderer();
    const item = makeItem({
      uid: "REQ0001",
      documentPrefix: "REQ",
      text: "The system shall do X.",
      attributes: { rationale: "# Rationale\n\nProse *text*." },
    });
    const result = makeResult([item], [makeDocument()]);
    // Show the attribute AND the body in the list row, so the guard is real:
    // the configured rationale pair stays jsonish-quoted in the row button.
    result.settings = { ...result.settings, showAdditionalAttribute: ["rationale", "text"] };
    const { body } = await mountBody(() => Promise.resolve(result), { markdownRenderer: renderer });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    const row = root.querySelector('.doorstop-item-row[data-uid="REQ0001"]');
    if (row === null) throw new Error("item row");
    expect(row.textContent).toContain('rationale: "# Rationale\\n\\nProse *text*."');
    expect(row.querySelector(".doorstop-item-text")?.textContent).toBe("The system shall do X.");
    expect(row.querySelector(".markdown-stub")).toBeNull();
    // No selection yet → the detail pane never asked the renderer either.
    expect(render).not.toHaveBeenCalled();
  });
});

describe("DoorstopPanelBodyElement (detail pane: links, references, attributes, findings)", () => {
  it("shows suspect links with recorded vs current fingerprint shorts and navigates on click", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    const row = root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]');
    row?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const linksOut = root.querySelector('.doorstop-detail [aria-label="Parent links"]');
    expect(linksOut?.textContent).toContain("REQ0001");
    expect(linksOut?.textContent).toContain("suspect");
    expect(linksOut?.textContent).toContain("recorded STALE-st…");
    // The current fingerprint short form is the real stamp's prefix.
    const req0001 = controller.result?.index.byUid.get("REQ0001");
    const currentShort = shortFingerprint(req0001 === undefined ? null : computeItemStamp(req0001, makeDocument({ prefix: "REQ" }), false));
    expect(linksOut?.textContent).toContain(`current ${currentShort}`);

    // Clicking the link row navigates to the parent.
    const linkRow = root.querySelector<HTMLElement>('.doorstop-link-row[data-uid="REQ0001"]');
    linkRow?.click();
    expect(controller.selectedUid).toBe("REQ0001");
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelector(".doorstop-detail")?.textContent).toContain("REQ0001");
    expect(root.querySelector(".doorstop-detail")?.textContent).toContain("The system shall do X.");
  });

  it("shows a clean child link (ok verdict, matching shorts) and the links-in list", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // Select TST002 (its link to REQ0001 is recorded with the current stamp).
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="TST002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelector('[aria-label="Parent links"]')?.textContent).toContain("ok");

    // Select REQ0001: TST002 shows up as a child link, clickable.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const linksIn = root.querySelector('[aria-label="Child links"]');
    expect(linksIn?.textContent).toContain("TST002");
    root.querySelector<HTMLElement>('[aria-label="Child links"] .doorstop-link-row[data-uid="TST002"]')?.click();
    expect(controller.selectedUid).toBe("TST002");
  });

  it("renders references with a not-found chip and extended attributes as JSON-ish text", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const references = root.querySelector('[aria-label="File references"]');
    expect(references?.textContent).toContain("docs/spec.md");
    expect(references?.textContent).toContain("docs/gone.md");
    expect(references?.textContent).toContain("not found");
    // The found reference renders no "not found" chip.
    const foundRef = [...(references?.querySelectorAll(".doorstop-link-row") ?? [])].find((entry) =>
      entry.textContent?.includes("docs/spec.md"),
    );
    expect(foundRef?.querySelector(".doorstop-chip")).toBeNull();
    const missingRef = [...(references?.querySelectorAll(".doorstop-link-row") ?? [])].find((entry) =>
      entry.textContent?.includes("docs/gone.md"),
    );
    expect(missingRef?.querySelector(".doorstop-chip")?.textContent).toBe("not found");

    // Extended attributes render as JSON-ish text (quoted strings, numbers).
    const attributeRows = [...(root.querySelectorAll(".doorstop-attribute") ?? [])];
    expect(attributeRows.map((row) => row.textContent)).toEqual(['owner"team-a"', 'priority2']);
    // The raw value never appears as markup (see also the injection test).
    for (const row of attributeRows) expect(row.querySelector("img")).toBeNull();
  });

  it("renders the item's local findings with severities", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const findings = root.querySelector('[aria-label="Findings for this item"]');
    expect(findings?.textContent).toContain("suspect link: REQ0001");
    expect(findings?.textContent).toContain("no links from child document: TST");
    // reviewed is null → the state chain's info finding, not the warning.
    expect(findings?.textContent).toContain("needs initial review");
    expect(findings?.textContent).toContain("external reference not found: docs/gone.md");
    expect(findings?.querySelector(".doorstop-finding.doorstop-error")).not.toBeNull();
    expect(findings?.querySelector(".doorstop-finding.doorstop-warning")).not.toBeNull();
    expect(findings?.querySelector(".doorstop-finding.doorstop-info")).not.toBeNull();
    // The reviewed REQ0001 has no findings at all → the muted no-findings copy.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelector(".doorstop-detail")?.textContent).toContain("No local findings for this item.");
  });

  it("never injects raw HTML from text, header, attributes, uid, link UIDs, or diagnostics", async () => {
    const evil = makeItem({
      uid: "REQ0001",
      documentPrefix: "REQ",
      text: "<script>alert(1)</script>",
      header: "<b>bold</b>",
      attributes: { payload: "<img src=x onerror=alert(2)>" },
      links: [{ uid: "<img src=x onerror=alert(3)>", fingerprint: "STALE" }],
    });
    // A hostile uid must render as escaped text in both the list row and the
    // detail head (it is a distinct, non-colliding item).
    const evilUid = makeItem({ uid: "<svg onload=alert(4)>", documentPrefix: "REQ", text: "has a hostile uid" });
    const diagnostics: DoorstopIndex["diagnostics"] = [
      { severity: "warning", path: "reqs/<b>diag</b>.yml", message: "truncated <img src=x onerror=alert(5)>" },
    ];
    const { body, controller, context } = await mountBody(() =>
      Promise.resolve(makeResult([evil, evilUid], [makeDocument()], diagnostics)),
    );
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    // Diagnostic path + message render as escaped literal text, never markup.
    const diag = root.querySelector(".doorstop-diagnostic");
    expect(diag?.textContent).toContain("reqs/<b>diag</b>.yml");
    expect(diag?.textContent).toContain("truncated <img src=x onerror=alert(5)>");
    expect(root.querySelector(".doorstop-diagnostic img")).toBeNull();

    // The hostile uid renders escaped in the item-list row's uid cell.
    const evilUidRow = root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="<svg onload=alert(4)>"]');
    expect(evilUidRow?.querySelector(".doorstop-item-uid")?.textContent).toBe("<svg onload=alert(4)>");
    // Scoped to the uid cell: the row now carries the insert-into-prompt
    // <svg> icon, so the hostile uid is asserted to have parsed into no
    // element of its own.
    expect(evilUidRow?.querySelector(".doorstop-item-uid svg")).toBeNull();
    // The row's insert-into-prompt title is the one place the hostile uid
    // legitimately appears in an attribute; assert it landed in
    // `getAttribute` as literal text rather than as parsed markup.
    expect(evilUidRow?.querySelector(".doorstop-item-insert")?.getAttribute("title")).toBe(
      "Insert <svg onload=alert(4)> into the prompt",
    );

    // Selecting the hostile-uid item pins the detail-head uid as escaped text.
    evilUidRow?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const detail = root.querySelector(".doorstop-detail");
    if (detail === null) throw new Error("detail");
    expect(detail.querySelector(".doorstop-detail-uid")?.textContent).toBe("<svg onload=alert(4)>");
    expect(detail.querySelector("svg")).toBeNull();

    // Selecting the evil item: text/header/attribute + the link's hostile uid
    // all escape to literal text.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const detail2 = root.querySelector(".doorstop-detail");
    if (detail2 === null) throw new Error("detail2");
    expect(detail2.textContent).toContain("<script>alert(1)</script>");
    expect(detail2.textContent).toContain("<b>bold</b>");
    expect(detail2.textContent).toContain("<img src=x onerror=alert(2)>");
    const linksOut = root.querySelector('[aria-label="Parent links"]');
    expect(linksOut?.textContent).toContain("<img src=x onerror=alert(3)>");
    expect(root.querySelector("script")).toBeNull();
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("b")).toBeNull();
    // The trash can's `title` is the one place a hostile UID legitimately
    // appears verbatim: it is an attribute value, and the HTML serializer does
    // not entity-escape `<`/`>` inside attribute values. Assert it landed in
    // `getAttribute` (not as parsed markup) and then drop exactly that one
    // affordance's title before the substring scan, so every OTHER attribute,
    // text node, and tag name is still checked. A blanket `title="..."`
    // strip would mask a future injection into any title attribute.
    const trash = linksOut?.querySelector<HTMLElement>(".doorstop-link-remove");
    expect(trash?.getAttribute("title")).toBe("doorstop unlink REQ0001 <img src=x onerror=alert(3)>");
    trash?.removeAttribute("title");
    const markup = body.shadowRoot?.innerHTML ?? "";
    expect(markup).not.toContain("<script>");
    expect(markup).not.toContain("<img");
    // Lit escapes the text into entity form instead.
    expect(detail2.innerHTML).toContain("&lt;script&gt;");
    expect(detail2.innerHTML).toContain("&lt;b&gt;bold&lt;/b&gt;");
    expect(detail2.innerHTML).toContain("&lt;img");
  });

  it("renders a per-row trash can that unlinks the clicked parent without navigating", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const rows = [...root.querySelectorAll<HTMLElement>('[aria-label="Parent links"] .doorstop-link-row')];
    expect(rows).toHaveLength(1);
    const remove = rows[0]?.querySelector<HTMLElement>(".doorstop-link-remove");
    expect(remove).not.toBeNull();
    // Pointer-only, aria-hidden affordance: the row IS a <button>, so a nested
    // button would be hoisted by the HTML parser (see renderLinkOut).
    expect(remove?.getAttribute("aria-hidden")).toBe("true");
    expect(remove?.getAttribute("title")).toBe("doorstop unlink REQ0002 REQ0001");

    remove?.click();
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: unlink REQ0002",
      command: "doorstop unlink REQ0002 REQ0001",
      metadata: { "opendoor.op": "unlink" },
      open: false,
    });
    // stopPropagation: the trash click must not also select the parent link.
    expect(controller.selectedUid).toBe("REQ0002");
  });

  it("renders the trash can on an unknown-target link row and dispatches the same unlink", async () => {
    const item = makeItem({
      uid: "REQ0002",
      documentPrefix: "REQ",
      path: "reqs/REQ0002.yml",
      links: [{ uid: "REQ0009", fingerprint: null }],
    });
    const { body, controller, context } = await mountBody(() =>
      Promise.resolve(makeResult([item], [makeDocument()])),
    );
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const row = root.querySelector<HTMLElement>('[aria-label="Parent links"] .doorstop-link-row');
    // The unknown target renders a <div> (not a clickable <button>).
    expect(row?.tagName).toBe("DIV");
    const remove = row?.querySelector<HTMLElement>(".doorstop-link-remove");
    expect(remove).not.toBeNull();
    remove?.click();
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: unlink REQ0002",
      command: "doorstop unlink REQ0002 REQ0009",
      metadata: { "opendoor.op": "unlink" },
      open: false,
    });
  });

  it("does not dispatch the unlink while a run is already in flight", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    controller.runInProgress = "Doorstop: validate";
    bindBody(body, controller, context);
    await flushMicro(body);
    const remove = root.querySelector<HTMLElement>('[aria-label="Parent links"] .doorstop-link-remove');
    expect(remove).not.toBeNull();
    remove?.click();
    await settle();
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
  });

  it("renders no trash can when the item has no parent links", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // TST001 has no outgoing links.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="TST001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelector(".doorstop-detail")?.textContent).toContain("No parent links.");
    expect(root.querySelector(".doorstop-link-remove")).toBeNull();
  });
});

describe("DoorstopPanelBodyElement (changes since review, Phase D)", () => {
  it("is gated on unreviewed + stored reviewed fingerprint + active peer", async () => {
    // A REVIEWED item (stamp matches): no section, even with a backend.
    const reviewedCase = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: withGitStatusBackend(() => undefined),
      provider: opendoorProvider,
    });
    reviewedCase.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(reviewedCase.body, reviewedCase.controller, reviewedCase.context);
    await flushMicro(reviewedCase.body);
    expect(reviewedCase.body.shadowRoot?.querySelector(".doorstop-changes")).toBeNull();

    // Unreviewed WITH a stored fingerprint and an active peer: present.
    const unpaired = await mountBody(() => Promise.resolve(makeEditedItemResult()));
    unpaired.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(unpaired.body, unpaired.controller, unpaired.context);
    await flushMicro(unpaired.body);
    // No backend (unpaired install): the section is hidden entirely.
    expect(unpaired.body.shadowRoot?.querySelector(".doorstop-changes")).toBeNull();

    // Same item with the backend active: the section renders (collapsed).
    const paired = await mountBody(() => Promise.resolve(makeEditedItemResult()), {
      peer: withGitStatusBackend(() => undefined),
      provider: opendoorProvider,
    });
    paired.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(paired.body, paired.controller, paired.context);
    await flushMicro(paired.body);
    const section = paired.body.shadowRoot?.querySelector<HTMLDetailsElement>(".doorstop-changes");
    expect(section).not.toBeNull();
    expect(section?.open).toBe(false); // collapsed by default
    expect(section?.querySelector("summary")?.textContent).toBe("Changes since review");
  });

  it("sends the baseline request on expand; a later expand is a cache hit (exactly one fetch)", async () => {
    const backend = withGitStatusBackend((operation: string) => {
      if (operation === "doorstop.item-baseline") {
        return Promise.resolve(makeBaselineResponse({ source: "none", candidates: [] }));
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeEditedItemResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const details = body.shadowRoot?.querySelector<HTMLDetailsElement>(".doorstop-changes");
    if (details === undefined || details === null) throw new Error("no changes section");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    // One fetch with the exact request (uid + workspace-relative path).
    const baselineCalls = backend.mock.calls.filter(([op]) => op === "doorstop.item-baseline");
    expect(baselineCalls).toHaveLength(1);
    expect(baselineCalls[0]).toEqual(["doorstop.item-baseline", { uid: "REQ0003", path: "reqs/REQ0003.yml" }]);

    // A second expand (collapse then reopen): the cached ready view matches
    // the current key → no second fetch.
    details.open = false;
    details.dispatchEvent(new Event("toggle"));
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    expect(backend.mock.calls.filter(([op]) => op === "doorstop.item-baseline")).toHaveLength(1);
  });

  it("stamp-walks the candidates newest-first and renders the semantic diff (text rows + field chips)", async () => {
    const oldVersion = makeItem({
      uid: "REQ0003",
      documentPrefix: "REQ",
      path: "reqs/REQ0003.yml",
      level: "1.2",
      text: "The system shall do Z.\nAnd approve.",
      links: [{ uid: "REQ0001", fingerprint: null }],
      attributes: { owner: "team-a" },
    });
    const backend = withGitStatusBackend((operation: string) => {
      if (operation === "doorstop.item-baseline") {
        return Promise.resolve(
          makeBaselineResponse({
            source: "review-commit",
            candidates: [
              // Newest first: this NEWER blob does NOT match `reviewed` (a
              // different revision), so the walk must skip it and land on
              // the matching candidate below.
              { sha: "beef0000", blob: "active: true\nnormative: true\ntext: Different.\n" },
              { sha: "abc1234", blob: reviewedBlob(oldVersion) },
            ],
          }),
        );
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeEditedItemResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const details = body.shadowRoot?.querySelector<HTMLDetailsElement>(".doorstop-changes");
    if (details === undefined || details === null) throw new Error("no changes section");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);

    const root = body.shadowRoot;
    const sectionText = root?.querySelector(".doorstop-changes")?.textContent ?? "";
    expect(root?.querySelector(".doorstop-changes-source")?.textContent).toBe("matched via review commit");
    // Text rows: the one added line (+ Async.), unchanged lines rendered same.
    const added = root?.querySelectorAll(".doorstop-diff-line.is-added");
    expect(added?.length).toBe(1);
    expect(added?.[0]?.textContent).toContain("Async.");
    const same = root?.querySelectorAll(".doorstop-diff-line.is-same");
    expect(same?.length).toBe(2);
    expect(same?.[0]?.textContent).toContain("The system shall do Z.");
    expect(root?.querySelectorAll(".doorstop-diff-line.is-removed").length).toBe(0);
    // Field chips: the added link, the removed link (none), the owner change.
    expect(sectionText).toContain("+ REQ0002");
    expect(sectionText).toContain("team-a");
    expect(sectionText).toContain("team-b");
    expect(root?.querySelectorAll(".doorstop-field-chip-before").length).toBe(1); // owner before
    expect(root?.querySelectorAll(".doorstop-field-chip-after").length).toBe(2); // owner after + link
    // No ref/references rows (those fields did not change).
    expect(sectionText).not.toContain("ref");
  });

  it("renders the no-match notice when no candidate stamps to the reviewed fingerprint", async () => {
    const backend = withGitStatusBackend((operation: string) => {
      if (operation === "doorstop.item-baseline") {
        return Promise.resolve(makeBaselineResponse({ source: "history", candidates: [] }));
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeEditedItemResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const details = body.shadowRoot?.querySelector<HTMLDetailsElement>(".doorstop-changes");
    if (details === undefined || details === null) throw new Error("no changes section");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-changes-notice")?.textContent).toBe(
      "Could not locate the reviewed version (history may have been rewritten)",
    );
  });

  it("renders the no-git notice when the backend reports git: false", async () => {
    const backend = withGitStatusBackend((operation: string) => {
      if (operation === "doorstop.item-baseline") {
        return Promise.resolve(makeBaselineResponse({ git: false, source: "none", candidates: [] }));
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeEditedItemResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const details = body.shadowRoot?.querySelector<HTMLDetailsElement>(".doorstop-changes");
    if (details === undefined || details === null) throw new Error("no changes section");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-changes-notice")?.textContent).toBe(
      "No git history — previous version unavailable",
    );
  });

  it("self-heals an open section after an edit invalidates the cache key (reused <details> fires no toggle)", async () => {
    const backend = withGitStatusBackend((operation: string) => {
      if (operation === "doorstop.item-baseline") {
        return Promise.resolve(makeBaselineResponse({ source: "history", candidates: [] }));
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeEditedItemResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const details = body.shadowRoot?.querySelector<HTMLDetailsElement>(".doorstop-changes");
    if (details === undefined || details === null) throw new Error("no changes section");
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    // The no-match view is cached under REQ0003's current key.
    expect(backend.mock.calls.filter(([op]) => op === "doorstop.item-baseline")).toHaveLength(1);
    expect(body.shadowRoot?.querySelector(".doorstop-changes-notice")?.textContent).toContain(
      "Could not locate",
    );

    // An edit lands: the item's stamp changes, so the cached view's key no
    // longer matches. The host re-renders the pane with the fresh result
    // (simulated by mirroring then rebinding a new result object) — the
    // reused <details> stays OPEN and no `toggle` event fires, so only the
    // post-render self-heal can kick the fetch.
    const item = controller.result?.index.byUid.get("REQ0003");
    if (item === undefined) throw new Error("REQ0003 missing");
    item.text += "\nEdited after review.";
    bindBody(body, controller, context);
    body.result = { ...controller.result! };
    await flushMicro(body);
    // Still open (node reused, not recreated) — and the fetch happened with
    // no user action at all.
    expect(details.open).toBe(true);
    expect(backend.mock.calls.filter(([op]) => op === "doorstop.item-baseline")).toHaveLength(2);
    // Mirror the landing (the refetch bumped `baselineVersion`) so the
    // element re-renders the terminal notice instead of the loading view.
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-changes-notice")?.textContent).toContain(
      "Could not locate",
    );
  });
});

describe("DoorstopPanelBodyElement (terminal actions: exact command lines + metadata)", () => {
  it("runs validation with the exact command and open:true", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    await clickRunAction(body, controller, context, "validate");
    await settle();
    expect(context.terminal.runCommand).toHaveBeenCalledWith({
      title: "Doorstop: validate",
      command: "doorstop",
      metadata: { "opendoor.op": "validate" },
      open: true,
    });
  });

  it("confirms before publishing and runs the exact publish command with open:false", async () => {
    const confirmSpy = stubConfirm(true);
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    await clickRunAction(body, controller, context, "publish");
    await settle();
    expect(confirmSpy).toHaveBeenCalled();
    expect(context.terminal.runCommand).toHaveBeenCalledWith({
      title: "Doorstop: publish",
      command: "doorstop publish all ./public",
      metadata: { "opendoor.op": "publish" },
      open: false,
    });

    // Declining the confirmation runs nothing.
    vi.mocked(context.terminal.runCommand).mockClear();
    stubConfirm(false);
    await clickRunAction(body, controller, context, "publish");
    await settle();
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
  });

  it("publishes without confirm when window.confirm is unavailable, surfacing a skipped-confirmation notice", async () => {
    // Sandboxed hosts may not expose window.confirm at all (happy-dom's
    // Window has none by default) — delete any stub and feature-detect: the
    // publish still runs, but the skipped confirmation is made visible.
    delete (window as unknown as WindowWithConfirm).confirm;
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    await clickRunAction(body, controller, context, "publish");
    await settle();
    expect(context.terminal.runCommand).toHaveBeenCalledWith({
      title: "Doorstop: publish",
      command: "doorstop publish all ./public",
      metadata: { "opendoor.op": "publish" },
      open: false,
    });
    // The skipped confirmation surfaces as a muted notice.
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-confirm-skipped")?.textContent).toContain("confirmation skipped");
  });

  it("runs review with the exact command; review is disabled for a reviewed-current item", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    root.querySelector<HTMLElement>(".doorstop-review")?.click();
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: review REQ0002",
      command: "doorstop review REQ0002",
      metadata: { "opendoor.op": "review" },
      open: false,
    });

    // REQ0001 is reviewed against its current fingerprint: Review is
    // disabled with an explaining tooltip and clicks run nothing.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const review = root.querySelector<HTMLButtonElement>(".doorstop-review");
    expect(review?.disabled).toBe(true);
    expect(review?.title).toContain("already reviewed");
    vi.mocked(context.terminal.runCommand).mockClear();
    review?.click();
    await settle();
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
  });

  it("clears suspect links with the exact command including suspect parents; disabled without suspects", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    root.querySelector<HTMLElement>(".doorstop-clear")?.click();
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: clear suspect links",
      command: "doorstop clear REQ0002 REQ0001",
      metadata: { "opendoor.op": "clear" },
      open: false,
    });

    // TST001 has no suspect links: Clear is disabled with a tooltip.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="TST001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    const clear = root.querySelector<HTMLButtonElement>(".doorstop-clear");
    expect(clear?.disabled).toBe(true);
    expect(clear?.title).toContain("No suspect links");
  });

  it("runs link from the inline target input and clears the input after the run", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const linkInput = root.querySelector<HTMLInputElement>('.doorstop-target-input[data-op="link"]');
    if (linkInput === null) throw new Error("input");

    // The Link button runs the op and clears the input afterwards.
    linkInput.value = "REQ0001";
    root.querySelector<HTMLElement>(".doorstop-link")?.click();
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: link REQ0002",
      command: "doorstop link REQ0002 REQ0001",
      metadata: { "opendoor.op": "link" },
      open: false,
    });
    // The input is cleared after the run, ready for the next target.
    expect(linkInput.value).toBe("");

    // Enter submits the link op; Escape clears without running.
    linkInput.value = "TST001";
    linkInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: link REQ0002",
      command: "doorstop link REQ0002 TST001",
      metadata: { "opendoor.op": "link" },
      open: false,
    });
    expect(linkInput.value).toBe("");

    vi.mocked(context.terminal.runCommand).mockClear();
    linkInput.value = "REQ0001";
    linkInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(linkInput.value).toBe("");
    expect(context.terminal.runCommand).not.toHaveBeenCalled();

    // An empty input runs nothing.
    root.querySelector<HTMLElement>(".doorstop-link")?.click();
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
  });

  it("rejects empty and unsafe link targets with a visible inline error and runs nothing", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const linkInput = root.querySelector<HTMLInputElement>('.doorstop-target-input[data-op="link"]');
    if (linkInput === null) throw new Error("input");

    // Empty input: a visible inline error, never a silent return, nothing runs.
    root.querySelector<HTMLElement>(".doorstop-link")?.click();
    await flushMicro(body);
    expect(root.querySelector(".doorstop-op-error")?.textContent).toContain("Enter a link target UID");
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
    expect(linkInput.value).toBe(""); // kept (empty) for the user to fill in

    // Whitespace, quotes, and shell metacharacters are all rejected with an
    // error and never reach the command string (no shell injection).
    const badTargets = [
      "REQ0001; echo pwn",
      "REQ0001 && rm -rf /",
      'REQ0001"|cat',
      "REQ0001$(id)",
      "REQ0 001", // internal whitespace
    ];
    for (const bad of badTargets) {
      vi.mocked(context.terminal.runCommand).mockClear();
      linkInput.value = bad;
      root.querySelector<HTMLElement>(".doorstop-link")?.click();
      await flushMicro(body);
      expect(context.terminal.runCommand).not.toHaveBeenCalled();
      expect(root.querySelector(".doorstop-op-error")?.textContent).toContain("Invalid link target");
    }
    // The input is preserved for correction after an invalid run.
    expect(linkInput.value).toBe("REQ0 001");

    // A valid target clears the error and runs the exact command.
    vi.mocked(context.terminal.runCommand).mockClear();
    linkInput.value = "REQ0001";
    root.querySelector<HTMLElement>(".doorstop-link")?.click();
    await settle();
    expect(root.querySelector(".doorstop-op-error")).toBeNull();
    expect(context.terminal.runCommand).toHaveBeenLastCalledWith({
      title: "Doorstop: link REQ0002",
      command: "doorstop link REQ0002 REQ0001",
      metadata: { "opendoor.op": "link" },
      open: false,
    });
    expect(linkInput.value).toBe(""); // cleared after a successful run
  });

  it("rescans (invalidate) when the TerminalCommandRunHandle.completed promise resolves", async () => {
    let resolveCompleted: ((run: TerminalCommandRun) => void) | undefined;
    const completed = new Promise<TerminalCommandRun>((resolve) => {
      resolveCompleted = resolve;
    });
    const runCommand = vi.fn(() => {
      const run = makeRun({
        title: "Doorstop: review REQ0002",
        command: "doorstop review REQ0002",
        status: "running",
        metadata: { "opendoor.op": "review" },
      });
      const handle: TerminalCommandRunHandle = { run, completed };
      return Promise.resolve(handle);
    });
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), { runCommand });
    const invalidate = vi.spyOn(controller, "invalidate").mockImplementation(() => Promise.resolve());

    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-review")?.click();
    await settle();
    expect(invalidate).not.toHaveBeenCalled(); // still running

    resolveCompleted?.(
      makeRun({
        title: "Doorstop: review REQ0002",
        command: "doorstop review REQ0002",
        status: "succeeded",
        metadata: { "opendoor.op": "review" },
        completedAt: new Date().toISOString(),
      }),
    );
    await settle();
    await settle();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("invalidates from the Refresh toolbar button", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const invalidate = vi.spyOn(controller, "invalidate").mockImplementation(() => Promise.resolve());
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-refresh")?.click();
    await settle();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});

describe("DoorstopPanelBodyElement (Ask-agent menu)", () => {
  it("inserts the exact builder output for each prompt and focuses the editor", async () => {
    const insertText = vi.fn();
    const focusPrompt = vi.fn();
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      insertText,
      focusPrompt,
    });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const result = controller.result;
    if (result === undefined) throw new Error("result");
    const req0002 = result.index.byUid.get("REQ0002");
    const req0001 = result.index.byUid.get("REQ0001");
    if (req0002 === undefined || req0001 === undefined) throw new Error("fixture");

    // The menu is closed by default; the toggle opens it.
    expect(root.querySelector(".doorstop-menu-items")).toBeNull();
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    const items = root.querySelector(".doorstop-menu-items");
    if (items === null) throw new Error("menu");

    items.querySelector<HTMLElement>(".doorstop-explain")?.click();
    expect(insertText).toHaveBeenLastCalledWith(explainItemPrompt(req0002));
    expect(focusPrompt).toHaveBeenCalled();
    // Selecting a prompt closes the menu after the insert commits.
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).toBeNull(); // closes after insert

    // Fix suspect links names the changed parents.
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    root.querySelector<HTMLElement>(".doorstop-fix-suspects")?.click();
    expect(insertText).toHaveBeenLastCalledWith(fixSuspectLinksPrompt(req0002, [req0001]));
    // Draft child targets the item's first child document prefix (TST).
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    root.querySelector<HTMLElement>(".doorstop-draft-child")?.click();
    expect(insertText).toHaveBeenLastCalledWith(draftChildRequirementPrompt(req0002, "TST"));
    // Review readiness names the children resolved from the reverse map.
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    root.querySelector<HTMLElement>(".doorstop-review-readiness")?.click();
    const children = result.index.childrenByUid.get(req0002.uid) ?? [];
    expect(insertText).toHaveBeenLastCalledWith(reviewReadinessPrompt(req0002, children));
  });

  it("disables Fix suspect links and Draft child requirement when they have nothing actionable", async () => {
    const insertText = vi.fn();
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), { insertText });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // TST001: no links → no suspects; TST document has no children → no child prefix.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="TST001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    const fix = root.querySelector<HTMLButtonElement>(".doorstop-fix-suspects");
    const draft = root.querySelector<HTMLButtonElement>(".doorstop-draft-child");
    expect(fix?.disabled).toBe(true);
    expect(fix?.title).toContain("No suspect links");
    expect(draft?.disabled).toBe(true);
    expect(draft?.title).toContain("No child document");
    // Disabled items run nothing on click.
    fix?.click();
    draft?.click();
    expect(insertText).not.toHaveBeenCalled();
  });

  it("review readiness embeds the selected item's child UID list (REQ0001 → TST002)", async () => {
    const insertText = vi.fn();
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), { insertText });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    // REQ0001 has a child (TST002 links up to it) — the readiness prompt must
    // name that child UID, not an empty list.
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    const result = controller.result;
    if (result === undefined) throw new Error("result");
    const req0001 = result.index.byUid.get("REQ0001");
    if (req0001 === undefined) throw new Error("fixture");
    const children = result.index.childrenByUid.get(req0001.uid) ?? [];
    expect(children.map((child) => child.uid)).toContain("TST002");

    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    root.querySelector<HTMLElement>(".doorstop-review-readiness")?.click();
    const prompt = reviewReadinessPrompt(req0001, children);
    expect(insertText).toHaveBeenLastCalledWith(prompt);
    expect(prompt).toContain("TST002");
  });

  it("closes the Ask-agent menu on Escape, on an outside click, and when the selection changes", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    // Open, then Escape closes it.
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).toBeNull();

    // Open, then an outside click closes it.
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).toBeNull();

    // Open, then selecting a different item closes it.
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).not.toBeNull();
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="TST001"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(root.querySelector(".doorstop-menu-items")).toBeNull();
  });

  it("skips a missing prompt editor without throwing", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    // A context-less menu toggle still opens; inserting with context cleared
    // is a no-op (the element guards `context === undefined`).
    (body as DoorstopPanelBodyElement).context = undefined;
    root.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    root.querySelector<HTMLElement>(".doorstop-explain")?.click();
    expect(controller.selectedUid).toBe("REQ0002");
  });
});

describe("DoorstopPanelBodyElement (Start review session)", () => {
  /** A paired backend answering the mount-time git-status fetch; every other
   *  operation answers a run response. The review-dispatch path must never
   *  reach this backend — the peer `doorstop.ask-agent` operation is retired. */
  function pairedBackend(): Mock {
    return vi.fn((operation: string) => {
      if (operation === DOORSTOP_GIT_STATUS_OPERATION) return Promise.resolve(makeGitStatusResponse());
      return Promise.resolve(makeRunResponse());
    });
  }

  it("shows the composer-insert entry with AND without the paired backend", async () => {
    const unpaired = await mountBody(() => Promise.resolve(makeTreeResult()));
    await selectItemRow(unpaired.body, unpaired.controller, unpaired.context, "REQ0002");
    unpaired.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(unpaired.body);
    expect(unpaired.body.shadowRoot?.querySelector(".doorstop-start-review-session")).not.toBeNull();

    const paired = await mountGitBody(pairedBackend());
    await selectItemRow(paired.body, paired.controller, paired.context, "REQ0002");
    paired.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(paired.body);
    expect(paired.body.shadowRoot?.querySelector(".doorstop-start-review-session")).not.toBeNull();
  });

  it("inserts the exact /opendoor-review command and commits the ask-review status record", async () => {
    const backend = pairedBackend();
    const { body, controller, context } = await mountGitBody(backend);
    await selectItemRow(body, controller, context, "REQ0002");
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-start-review-session")?.click();
    await flushMicro(body);

    const result = controller.result;
    const req0002 = result?.index.byUid.get("REQ0002");
    if (req0002 === undefined) throw new Error("fixture");
    expect(context.prompt.insertText).toHaveBeenCalledWith(composeReviewCommand(req0002));
    // The command line is line 1 and the safe-token UID cannot leak
    // whitespace into the extension's argument parse.
    expect(context.prompt.insertText).toHaveBeenCalledWith(
      expect.stringMatching(/^\/opendoor-review REQ0002\nReview REQ0002 /u),
    );
    // `focusPrompt` is on the runtime context; the panel context type omits
    // it, so the test reaches it the same way the element does.
    expect((context as unknown as { focusPrompt: Mock }).focusPrompt).toHaveBeenCalled();
    // NO peer request on this path (the operation is retired) and NO
    // targetError write — the status bar is the outcome surface.
    expect(backend).not.toHaveBeenCalledWith(expect.stringContaining("ask-agent"), expect.anything());
    expect(bodyShell(body).targetError).toBeUndefined();

    const lastRun = controller.lastRun;
    expect(lastRun?.op).toBe("ask-review");
    expect(lastRun?.title).toBe("Opendoor: review dispatch REQ0002");
    expect(lastRun?.status).toBe("ok");
    expect(lastRun?.exitCode).toBeNull();
    expect(lastRun?.commit).toBeUndefined();
    expect(typeof lastRun?.at).toBe("number");
  });

  it("renders the quiet ok badge with no commit narration and no detail link", async () => {
    const { body, controller, context } = await mountGitBody(pairedBackend());
    await selectItemRow(body, controller, context, "REQ0002");
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-start-review-session")?.click();
    await flushMicro(body);
    // Mirror the host render wiring (the controller's commit lands asynchronously).
    bindBody(body, controller, context);
    await flushMicro(body);

    const root = body.shadowRoot;
    // Summary row only: the quiet record has nothing to open, so the bar grows
    // no detail link (and no view renders a commit narration).
    expect(root?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(root?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(root?.querySelector(".doorstop-last-run-detail-link")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-commit")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run")).toBeNull();
  });

  it("does not claim a run without a panel context (the insert is a no-op)", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    await selectItemRow(body, controller, context, "REQ0002");
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-menu-toggle")?.click();
    await flushMicro(body);
    bodyShell(body).context = undefined;
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-start-review-session")?.click();
    await flushMicro(body);
    expect(controller.lastRun).toBeUndefined();
  });
});

describe("DoorstopPanelBodyElement (per-item git staging: chips + row add + detail-pane action-row Stage)", () => {
  it("renders git chips for non-clean rows and the row add/remove where staged or stageable", async () => {
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? Promise.resolve(
            makeGitStatusResponse({
              staged: 1,
              dirty: 2,
              files: [
                gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified"),
                gitStatusFile("tests/TST001.yml", "modified", "unmodified"),
                gitStatusFile("tests/TST002.yml", "untracked", "untracked"),
              ],
            }),
          )
        : Promise.resolve(makeRunResponse()),
    );
    const { body } = await mountGitBody(backend);
    const row = (uid: string) =>
      body.shadowRoot?.querySelector<HTMLElement>(`.doorstop-item-row[data-uid="${uid}"]`);
    const chips = (uid: string) => row(uid)?.querySelector(".doorstop-item-chips")?.textContent ?? "";

    expect(chips("REQ0002")).toContain("changed");
    expect(chips("TST001")).toContain("staged");
    expect(chips("TST002")).toContain("untracked");
    // REQ0001 is absent from `files` (porcelain omits unmodified paths) →
    // clean → only its state chips, no git chip.
    expect(chips("REQ0001")).not.toMatch(/changed|staged|untracked|conflict/);

    // The row span is direction-aware: the plus (`git add`) for stageable
    // rows (unstaged modification / untracked), the minus (`git reset`) for
    // rows with staged (X-column) changes, and nothing for a clean row.
    expect(row("REQ0002")?.querySelector(".doorstop-item-add")?.getAttribute("title")).toBe(
      "git add reqs/REQ0002.yml",
    );
    expect(row("TST002")?.querySelector(".doorstop-item-add")?.getAttribute("title")).toBe(
      "git add tests/TST002.yml",
    );
    expect(row("TST001")?.querySelector(".doorstop-item-add")?.getAttribute("title")).toBe(
      "git reset tests/TST001.yml",
    );
    expect(row("REQ0001")?.querySelector(".doorstop-item-add")).toBeNull();
  });

  it("the row git-add stages exactly that item and does not change the selection", async () => {
    const backend = vi.fn((operation: string) => {
      if (operation === DOORSTOP_GIT_STATUS_OPERATION) {
        return Promise.resolve(
          makeGitStatusResponse({
            dirty: 1,
            files: [gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified")],
          }),
        );
      }
      if (operation === DOORSTOP_GIT_STAGE_OPERATION) return Promise.resolve({ status: "staged", staged: 1 });
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller } = await mountGitBody(backend);
    expect(controller.selectedUid).toBeUndefined();

    body.shadowRoot
      ?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-add')
      ?.click();
    await flushMicro(body);

    expect(backend).toHaveBeenCalledWith(DOORSTOP_GIT_STAGE_OPERATION, { paths: ["reqs/REQ0002.yml"] });
    expect(controller.lastRun).toMatchObject({ op: "git-stage", status: "ok", title: "Git: stage REQ0002" });
    // stopPropagation: clicking the nested add never selected the row.
    expect(controller.selectedUid).toBeUndefined();
  });

  it("hides git chips, the row add, and the action-row Stage when the status is not ready", async () => {
    const noGitBackend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? // The git:false degradation shape carries no branch/ahead/behind.
          Promise.resolve({ git: false, staged: 0, dirty: 0, files: [] } as DoorstopGitStatusResponse)
        : Promise.resolve(makeRunResponse()),
    );
    const noGit = await mountGitBody(noGitBackend);
    await selectItemRow(noGit.body, noGit.controller, noGit.context, "REQ0002");
    expect(noGit.body.shadowRoot?.querySelector(".doorstop-item-add")).toBeNull();
    expect(noGit.body.shadowRoot?.querySelector(".doorstop-item-stage")).toBeNull();
    expect(noGit.body.shadowRoot?.querySelector(".doorstop-item-unstage")).toBeNull();

    const errorBackend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? Promise.reject(new Error("status boom"))
        : Promise.resolve(makeRunResponse()),
    );
    const errored = await mountGitBody(errorBackend);
    await selectItemRow(errored.body, errored.controller, errored.context, "REQ0002");
    expect(errored.body.shadowRoot?.querySelector(".doorstop-item-add")).toBeNull();
    expect(errored.body.shadowRoot?.querySelector(".doorstop-item-stage")).toBeNull();
    expect(errored.body.shadowRoot?.querySelector(".doorstop-item-unstage")).toBeNull();

    // Unpaired install: zero per-item git affordances on any row.
    const unpaired = await mountBody(() => Promise.resolve(makeTreeResult()));
    expect(unpaired.body.shadowRoot?.querySelector(".doorstop-item-add")).toBeNull();
    // No stray parsed <svg> anywhere in a row: the ONLY svg a row carries is
    // the insert-into-prompt arrow. Scoped per row so the arrow svg does not
    // mask a parsed git-affordance icon (a bare `.doorstop-item-add svg` check
    // is vacuous once `.doorstop-item-add` is already null).
    const unpairedRows = [
      ...(unpaired.body.shadowRoot?.querySelectorAll<HTMLElement>(".doorstop-item-row") ?? []),
    ];
    expect(unpairedRows.length).toBeGreaterThan(0);
    expect(
      unpairedRows.every(
        (row) => row.querySelectorAll("svg").length === 1 && row.querySelector(".doorstop-item-insert svg") !== null,
      ),
    ).toBe(true);
    // The action row's gate is the SAME `readyGitStatus()` check for both git
    // buttons (there is no per-button readiness): the Unstage button is
    // absent for exactly the same reason the Stage button is.
    await selectItemRow(unpaired.body, unpaired.controller, unpaired.context, "REQ0002");
    // Positive control: the action row DID render (Review is backend-independent),
    // so the two null assertions below are about the git gate, not a failed select.
    expect(unpaired.body.shadowRoot?.querySelector(".doorstop-review")).not.toBeNull();
    expect(unpaired.body.shadowRoot?.querySelector(".doorstop-item-stage")).toBeNull();
    expect(unpaired.body.shadowRoot?.querySelector(".doorstop-item-unstage")).toBeNull();
  });

  it("renders the action-row Stage only when ready, disabled for staged items and in-flight runs", async () => {
    const backend = vi.fn((operation: string) => {
      if (operation === DOORSTOP_GIT_STATUS_OPERATION) {
        return Promise.resolve(
          makeGitStatusResponse({
            staged: 1,
            dirty: 2,
            files: [
              gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified"),
              gitStatusFile("reqs/REQ0001.yml", "modified", "unmodified"),
            ],
          }),
        );
      }
      if (operation === DOORSTOP_GIT_STAGE_OPERATION) return Promise.resolve({ status: "staged", staged: 1 });
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountGitBody(backend);
    const stage = () => body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-item-stage");

    await selectItemRow(body, controller, context, "REQ0002");
    expect(stage()).not.toBeNull();
    expect(stage()?.disabled).toBe(false);

    // A fully-staged item has nothing left to add: present but disabled.
    await selectItemRow(body, controller, context, "REQ0001");
    expect(stage()?.disabled).toBe(true);
    expect(stage()?.getAttribute("title")).toContain("no unstaged changes");

    // An in-flight run disables the button (the shared runInProgress gate)
    // AND removes the row-level add affordance (the same gate).
    await selectItemRow(body, controller, context, "REQ0002");
    body.runInProgress = "Doorstop: validate";
    await flushMicro(body);
    expect(stage()?.disabled).toBe(true);
    expect(
      body.shadowRoot?.querySelector('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-add'),
    ).toBeNull();
    body.runInProgress = undefined;
    await flushMicro(body);

    stage()?.click();
    await flushMicro(body);
    expect(backend).toHaveBeenCalledWith(DOORSTOP_GIT_STAGE_OPERATION, { paths: ["reqs/REQ0002.yml"] });
    expect(controller.lastRun).toMatchObject({ op: "git-stage", status: "ok", title: "Git: stage REQ0002" });
  });

  it("suppresses per-item git UI when the status files list is truncated at the server cap", async () => {
    // The matching item sits INSIDE the first 200 entries; the extra dirty
    // count proves paths past the cap exist. Without truncation handling this
    // row would show a "changed" chip and an add affordance.
    const files: DoorstopGitStatusFile[] = [
      gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified"),
      ...Array.from({ length: DOORSTOP_GIT_STATUS_FILES_MAX - 1 }, (_, index) =>
        gitStatusFile(`other/file${String(index)}.yml`, "unmodified", "modified"),
      ),
    ];
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? Promise.resolve(makeGitStatusResponse({ dirty: DOORSTOP_GIT_STATUS_FILES_MAX + 1, files }))
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    // The strip's counts stay honest...
    expect(body.shadowRoot?.querySelector(".doorstop-git-status-text")?.textContent).toContain(
      `${String(DOORSTOP_GIT_STATUS_FILES_MAX + 1)} dirty`,
    );
    // ...but no row claims a state while unreported paths exist.
    const chips = body.shadowRoot?.querySelector('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-chips')?.textContent ?? "";
    expect(chips).not.toContain("changed");
    expect(body.shadowRoot?.querySelector(".doorstop-item-add")).toBeNull();

    // The action-row Stage is suppressed too (not merely disabled). NB: this
    // is the GATE removing the button (`readyGitStatus()` → undefined when
    // truncated); the in-flight test below is the GUARD disabling it in
    // place (`runInProgress !== undefined`) while the status stays ready.
    // The two look contradictory out of context but are independent.
    await selectItemRow(body, controller, context, "REQ0002");
    // Positive control: the action row rendered (Review is backend-independent);
    // both git buttons are absent, not merely disabled.
    expect(body.shadowRoot?.querySelector(".doorstop-review")).not.toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-item-stage")).toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-item-unstage")).toBeNull();
  });

  it("re-fetches and re-renders the chips after a successful per-item stage", async () => {
    let staged = false;
    const backend = vi.fn((operation: string) => {
      if (operation === DOORSTOP_GIT_STATUS_OPERATION) {
        return Promise.resolve(
          makeGitStatusResponse({
            staged: staged ? 1 : 0,
            dirty: 1,
            files: [
              staged
                ? gitStatusFile("reqs/REQ0002.yml", "modified", "unmodified")
                : gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified"),
            ],
          }),
        );
      }
      if (operation === DOORSTOP_GIT_STAGE_OPERATION) {
        staged = true;
        return Promise.resolve({ status: "staged", staged: 1 });
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountGitBody(backend);
    const chips = () =>
      body.shadowRoot?.querySelector('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-chips')?.textContent ?? "";
    expect(chips()).toContain("changed");

    body.shadowRoot
      ?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-add')
      ?.click();
    await flushMicro(body);
    // The success invalidated the cached view; mirroring the cleared view
    // lets the element's orphan guard refetch the updated status.
    bindBody(body, controller, context);
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);

    expect(chips()).toContain("staged");
    expect(chips()).not.toContain("changed");
  });
});

describe("DoorstopPanelBodyElement (per-item git unstaging: row minus + detail-pane action-row Unstage)", () => {
  const statusBackend = (
    response: () => DoorstopGitStatusResponse,
    onUnstage: () => unknown = () => ({ status: "unstaged", unstaged: 1 }),
  ): Mock =>
    vi.fn((operation: string) => {
      if (operation === DOORSTOP_GIT_STATUS_OPERATION) return Promise.resolve(response());
      if (operation === DOORSTOP_GIT_UNSTAGE_OPERATION) return Promise.resolve(onUnstage());
      return Promise.resolve(makeRunResponse());
    });

  it("prefers the minus icon when the index (X) column is dirty — minus wins on 'MM'", async () => {
    const backend = statusBackend(() =>
      makeGitStatusResponse({
        staged: 2,
        dirty: 1,
        files: [
          gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified"), // ' M' → plus
          gitStatusFile("tests/TST001.yml", "modified", "unmodified"), // 'M ' → minus
          gitStatusFile("tests/TST002.yml", "modified", "modified"), // 'MM' → minus
        ],
      }),
    );
    const { body } = await mountGitBody(backend);
    const span = (uid: string) =>
      body.shadowRoot?.querySelector<HTMLElement>(`.doorstop-item-row[data-uid="${uid}"] .doorstop-item-add`);

    expect(span("REQ0002")?.getAttribute("title")).toBe("git add reqs/REQ0002.yml");
    expect(span("TST001")?.getAttribute("title")).toBe("git reset tests/TST001.yml");
    // The requested UX: a staged-then-edited item shows the minus (the
    // action row's Stage button remains the keyboard-reachable stage path).
    expect(span("TST002")?.getAttribute("title")).toBe("git reset tests/TST002.yml");

    // The minus icon is the plus circle WITHOUT its vertical bar: the plus
    // svg carries two <path> children, the minus exactly one.
    expect(span("REQ0002")?.querySelectorAll("path")).toHaveLength(2);
    expect(span("TST001")?.querySelectorAll("path")).toHaveLength(1);
  });

  it("hides the row minus during an in-flight run and under a truncated status", async () => {
    const backend = statusBackend(() =>
      makeGitStatusResponse({
        staged: 1,
        dirty: 1,
        files: [gitStatusFile("tests/TST001.yml", "modified", "unmodified")],
      }),
    );
    const { body } = await mountGitBody(backend);
    const minus = () =>
      body.shadowRoot?.querySelector('.doorstop-item-row[data-uid="TST001"] .doorstop-item-add');
    expect(minus()).not.toBeNull();

    body.runInProgress = "Doorstop: validate";
    await flushMicro(body);
    expect(minus()).toBeNull();
    body.runInProgress = undefined;
    await flushMicro(body);

    // Truncation suppresses EVERY per-item git affordance, minus included
    // (an unstage against unreported paths would act on stale path data).
    const files: DoorstopGitStatusFile[] = [
      gitStatusFile("tests/TST001.yml", "modified", "unmodified"),
      ...Array.from({ length: DOORSTOP_GIT_STATUS_FILES_MAX - 1 }, (_, index) =>
        gitStatusFile(`other/file${String(index)}.yml`, "unmodified", "modified"),
      ),
    ];
    const truncated = await mountGitBody(
      statusBackend(() =>
        makeGitStatusResponse({ staged: 1, dirty: DOORSTOP_GIT_STATUS_FILES_MAX + 1, files }),
      ),
    );
    expect(truncated.body.shadowRoot?.querySelector(".doorstop-item-add")).toBeNull();
    await selectItemRow(truncated.body, truncated.controller, truncated.context, "TST001");
    expect(truncated.body.shadowRoot?.querySelector(".doorstop-item-unstage")).toBeNull();
  });

  it("renders the action-row Stage and Unstage independently, disabled per X/Y state and during a run", async () => {
    const backend = statusBackend(() =>
      makeGitStatusResponse({
        staged: 2,
        dirty: 2,
        files: [
          gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified"), // stageable only
          gitStatusFile("reqs/REQ0001.yml", "modified", "unmodified"), // unstageable only
          gitStatusFile("tests/TST001.yml", "modified", "modified"), // both
        ],
      }),
    );
    const { body, controller, context } = await mountGitBody(backend);
    const stage = () => body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-item-stage");
    const unstage = () => body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-item-unstage");

    // Y-column dirty only: Stage enabled, Unstage disabled.
    await selectItemRow(body, controller, context, "REQ0002");
    expect(stage()?.disabled).toBe(false);
    expect(unstage()?.disabled).toBe(true);
    expect(unstage()?.getAttribute("title")).toBe("REQ0002 has nothing staged");

    // X-column dirty only: Unstage enabled, Stage disabled.
    await selectItemRow(body, controller, context, "REQ0001");
    expect(stage()?.disabled).toBe(true);
    expect(unstage()?.disabled).toBe(false);
    expect(unstage()?.getAttribute("title")).toBe("Unstage reqs/REQ0001.yml (git reset)");

    // 'MM': BOTH enabled, independently.
    await selectItemRow(body, controller, context, "TST001");
    expect(stage()?.disabled).toBe(false);
    expect(unstage()?.disabled).toBe(false);

    // An in-flight run disables both (the shared runInProgress gate).
    body.runInProgress = "Doorstop: validate";
    await flushMicro(body);
    expect(stage()?.disabled).toBe(true);
    expect(unstage()?.disabled).toBe(true);
    body.runInProgress = undefined;
    await flushMicro(body);

    // Clicking the action row's Unstage sends the per-item request and title.
    unstage()?.click();
    await flushMicro(body);
    expect(backend).toHaveBeenCalledWith(DOORSTOP_GIT_UNSTAGE_OPERATION, {
      paths: ["tests/TST001.yml"],
    });
    expect(controller.lastRun).toMatchObject({
      op: "git-unstage",
      status: "ok",
      title: "Git: unstage TST001",
    });
  });

  it("clicking the row minus sends doorstop.git-unstage with the item path and does not change the selection", async () => {
    const backend = statusBackend(() =>
      makeGitStatusResponse({
        staged: 1,
        dirty: 0,
        files: [gitStatusFile("reqs/REQ0002.yml", "modified", "unmodified")],
      }),
    );
    const { body, controller } = await mountGitBody(backend);
    expect(controller.selectedUid).toBeUndefined();

    body.shadowRoot
      ?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-add')
      ?.click();
    await flushMicro(body);

    expect(backend).toHaveBeenCalledWith(DOORSTOP_GIT_UNSTAGE_OPERATION, {
      paths: ["reqs/REQ0002.yml"],
    });
    expect(controller.lastRun).toMatchObject({
      op: "git-unstage",
      status: "ok",
      title: "Git: unstage REQ0002",
    });
    // stopPropagation: clicking the nested minus never selected the row.
    expect(controller.selectedUid).toBeUndefined();
  });

  it("re-fetches and re-renders after a successful unstage (minus → plus)", async () => {
    let unstaged = false;
    const backend = vi.fn((operation: string) => {
      if (operation === DOORSTOP_GIT_STATUS_OPERATION) {
        return Promise.resolve(
          makeGitStatusResponse({
            staged: unstaged ? 0 : 1,
            dirty: 1,
            files: [
              unstaged
                ? gitStatusFile("reqs/REQ0002.yml", "unmodified", "modified")
                : gitStatusFile("reqs/REQ0002.yml", "modified", "unmodified"),
            ],
          }),
        );
      }
      if (operation === DOORSTOP_GIT_UNSTAGE_OPERATION) {
        unstaged = true;
        return Promise.resolve({ status: "unstaged", unstaged: 1 });
      }
      return Promise.resolve(makeRunResponse());
    });
    const { body, controller, context } = await mountGitBody(backend);
    const span = () =>
      body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"] .doorstop-item-add');
    expect(span()?.getAttribute("title")).toBe("git reset reqs/REQ0002.yml");

    span()?.click();
    await flushMicro(body);
    // The success invalidated the cached view; mirroring the cleared view
    // lets the element's orphan guard refetch the updated status.
    bindBody(body, controller, context);
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);

    expect(unstaged).toBe(true);
    expect(span()?.getAttribute("title")).toBe("git add reqs/REQ0002.yml");
  });
});

// Plan plan-panel-chrome-alignment §3: the action palette is the host's shared
// toolbar. The four primary actions are a single gapless `.ui-toolbar-group` of
// `ui-button` controls; the plugin-specific Link input and the Ask-agent menu
// stay outside it and keep the plugin's own (rounded) control styling.
describe("DoorstopPanelBodyElement (action palette: host shared-UI chrome)", () => {
  it("opts the palette into .ui-toolbar and groups the ui-button actions, leaving Link/Ask plugin-styled", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    await selectItemRow(body, controller, context, "REQ0002");
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    const palette = root.querySelector(".doorstop-action-palette");
    expect(palette).not.toBeNull();
    expect(palette?.classList.contains("ui-toolbar")).toBe(true);
    // The section keeps its ARIA grouping contract alongside the visual one.
    expect(palette?.getAttribute("role")).toBe("group");

    const group = palette?.querySelector(".ui-toolbar-group.doorstop-action-group");
    expect(group).not.toBeNull();
    for (const selector of [".doorstop-review", ".doorstop-clear"]) {
      const button = group?.querySelector(selector);
      expect(button).not.toBeNull();
      expect(button?.classList.contains("ui-button")).toBe(true);
    }

    // Deliberately NOT part of the shared control group: the Link group's
    // input/button and the Ask-agent menu toggle keep the plugin's styling.
    for (const selector of [".doorstop-link", ".doorstop-menu-toggle"]) {
      const button = palette?.querySelector(selector);
      expect(button).not.toBeNull();
      expect(button?.classList.contains("ui-button")).toBe(false);
      expect(group?.querySelector(selector)).toBeNull();
    }
  });
});
