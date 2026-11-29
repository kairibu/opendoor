// @vitest-environment happy-dom
//
// Element-level tests for the git-view section (src/browser/sections/git-view.ts,
// plan-view-tabs D3): the honest state table (unpaired / loading / no-git /
// error / ready / truncated), the per-file stage/unstage rows dispatched by
// PATH, and the truncated-response XSS structural gate. Shared scaffolding
// lives in ../doorstop-panel-element-test-support.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DOORSTOP_GIT_STAGE_OPERATION,
  DOORSTOP_GIT_STATUS_OPERATION,
  DOORSTOP_GIT_STATUS_FILES_MAX,
  DOORSTOP_GIT_UNSTAGE_OPERATION,
  type DoorstopGitStatusFile,
  type DoorstopGitStatusResponse,
} from "../../doorstop-backend-contract.js";
import type { DoorstopPanelBodyElement } from "../doorstop-panel-elements.js";
import type { WorkspacePanelContextV5 } from "@jmfederico/pi-web/plugin-api";
import type { DoorstopWorkspaceController } from "../doorstop-panel-controller.js";
import { flushMicro, makeTreeResult, settle } from "../../test-fixtures.js";
import {
  bindBody,
  gitStatusFile,
  makeGitStatusResponse,
  makeRunResponse,
  mountBody,
  mountGitBody,
  resetElementTestEnvironment,
} from "../doorstop-panel-element-test-support.js";

// Shared DOM/confirm reset between tests.
afterEach(resetElementTestEnvironment);

/** Switch the panel to the Git view and mirror the controller's view back
 *  onto the body (plan-view-tabs D1: the view is controller state; the bare
 *  mountBody wiring does not re-run the mirror after a click). */
async function openGitView(
  body: DoorstopPanelBodyElement,
  controller: DoorstopWorkspaceController,
  context: WorkspacePanelContextV5,
): Promise<void> {
  body.shadowRoot?.querySelector<HTMLElement>(".doorstop-view-git")?.click();
  bindBody(body, controller, context);
  await flushMicro(body);
}

describe("DoorstopPanelBodyElement (git view, plan-view-tabs D3)", () => {
  it("renders the unpaired guidance when the backend is inactive (no retry buttons)", async () => {
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()));
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    expect(view?.querySelector(".doorstop-standalone")?.textContent).toContain("paired opendoor backend");
    expect(view?.querySelector(".doorstop-git-retry")).toBeNull();
    expect(view?.querySelector(".doorstop-git-files")).toBeNull();
  });

  it("renders the loading state with a Retry button while the fetch is in flight", async () => {
    // A never-resolving git-status fetch: the loading view installs and never
    // lands, so the loading render is stable to assert.
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? new Promise(() => {})
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    expect(view?.querySelector(".doorstop-standalone")?.textContent).toContain("Refreshing git status");
    expect(view?.querySelector<HTMLButtonElement>(".doorstop-git-retry")).not.toBeNull();
    // In flight → the retry button is disabled (the controller joins calls).
    expect(view?.querySelector<HTMLButtonElement>(".doorstop-git-retry")?.disabled).toBe(true);
  });

  it("renders the no-git state with a Re-check button", async () => {
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? // A literal no-git payload: the contract couples branch/ahead/behind
          // to git:true, so the degradation shape carries none of them.
          Promise.resolve({ git: false, staged: 0, dirty: 0, files: [] } as DoorstopGitStatusResponse)
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    expect(view?.querySelector(".doorstop-standalone")?.textContent).toContain("Not a git repository");
    expect(view?.querySelector<HTMLButtonElement>(".doorstop-git-retry")?.textContent).toContain("Re-check");
  });

  it("renders the error state with the parsed message and a Retry that refetches", async () => {
    let fail = true;
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION && fail
        ? Promise.reject(new Error("bridge hiccup"))
        : Promise.resolve(makeGitStatusResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    expect(view?.querySelector("[role='alert']")?.textContent).toContain("bridge hiccup");
    expect(view?.querySelector(".doorstop-git-retry")).not.toBeNull();

    // Retry answers ready this time: settle the fetch, re-bind the mirror,
    // and the view re-renders with the head counts.
    fail = false;
    view?.querySelector<HTMLButtonElement>(".doorstop-git-retry")?.click();
    await settle();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-git-view-title")?.textContent).toContain("⎇ main");
  });

  it("ready: renders per-file rows with chips and gated Stage/Unstage; clicking sends the git ops by path", async () => {
    const files: DoorstopGitStatusFile[] = [
      gitStatusFile("reqs/REQ0001.yml", "unmodified", "modified"),
      gitStatusFile("reqs/REQ0002.yml", "modified", "unmodified"),
      gitStatusFile("reqs/REQ0003.yml", "untracked", "untracked"),
    ];
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? Promise.resolve(makeGitStatusResponse({ dirty: 2, staged: 1, files }))
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    if (view === undefined || view === null) throw new Error("no git view");

    // The head carries the honest strip counts; the list carries the rows.
    expect(view.querySelector(".doorstop-git-view-title")?.textContent).toBe("⎇ main · 1 staged · 2 dirty");
    const rows = [...view.querySelectorAll(".doorstop-git-file-row")];
    expect(rows.map((row) => row.querySelector(".doorstop-git-file-path")?.textContent)).toEqual([
      "reqs/REQ0001.yml",
      "reqs/REQ0002.yml",
      "reqs/REQ0003.yml",
    ]);
    // Chips: changed / staged / untracked, gated exactly like item rows.
    expect(rows[0]?.querySelector(".doorstop-chip-warning")?.textContent).toBe("changed");
    expect(rows[1]?.querySelector(".doorstop-chip-ok")?.textContent).toBe("staged");
    expect(rows[2]?.querySelector(".doorstop-chip-muted")?.textContent).toBe("untracked");

    // Stage on the working-tree-changed path, Unstage on the staged path —
    // the exact predicates: REQ0001 (Y-only) stages, REQ0002 (X-only)
    // unstages, REQ0003 (`??`) stages but never unstages.
    const stageButtons = rows.map((row) => row.querySelector<HTMLButtonElement>(".doorstop-git-file-stage"));
    const unstageButtons = rows.map((row) => row.querySelector<HTMLButtonElement>(".doorstop-git-file-unstage"));
    expect(stageButtons[0]).not.toBeNull();
    expect(stageButtons[1]).toBeNull();
    expect(stageButtons[2]).not.toBeNull();
    expect(unstageButtons[0]).toBeNull();
    expect(unstageButtons[1]).not.toBeNull();
    expect(unstageButtons[2]).toBeNull();

    const stagesBefore = backend.mock.calls.filter(([operation]) => operation === DOORSTOP_GIT_STAGE_OPERATION).length;
    stageButtons[0]?.click();
    await flushMicro(body);
    expect(backend.mock.calls.filter(([operation]) => operation === DOORSTOP_GIT_STAGE_OPERATION)).toHaveLength(
      stagesBefore + 1,
    );
    expect(backend).toHaveBeenLastCalledWith(DOORSTOP_GIT_STAGE_OPERATION, { paths: ["reqs/REQ0001.yml"] });

    const unstagesBefore = backend.mock.calls.filter(([operation]) => operation === DOORSTOP_GIT_UNSTAGE_OPERATION).length;
    unstageButtons[1]?.click();
    await flushMicro(body);
    expect(backend.mock.calls.filter(([operation]) => operation === DOORSTOP_GIT_UNSTAGE_OPERATION)).toHaveLength(
      unstagesBefore + 1,
    );
    expect(backend).toHaveBeenLastCalledWith(DOORSTOP_GIT_UNSTAGE_OPERATION, { paths: ["reqs/REQ0002.yml"] });
  });

  it("ready + clean: the clean note instead of a file list", async () => {
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? Promise.resolve(makeGitStatusResponse())
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    expect(view?.querySelector(".doorstop-git-view-note")?.textContent).toContain("No changed Doorstop-managed files");
    expect(view?.querySelector(".doorstop-git-files")).toBeNull();
  });

  it("ready + truncated: no paths rendered (the XSS structural gate) and the honest capped note", async () => {
    const files: DoorstopGitStatusFile[] = [
      gitStatusFile("reqs/REQ0001.yml", "unmodified", "modified"),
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
    await openGitView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-git-view");
    // The strip counts stay honest…
    expect(view?.querySelector(".doorstop-git-view-title")?.textContent).toContain(
      `${String(DOORSTOP_GIT_STATUS_FILES_MAX + 1)} dirty`,
    );
    // …but NO path from the truncated response renders, and no per-file
    // actions claim knowledge of unreported paths.
    expect(view?.querySelectorAll(".doorstop-git-file-row")).toHaveLength(0);
    expect(view?.querySelectorAll(".doorstop-git-file-path")).toHaveLength(0);
    expect(view?.querySelector(".doorstop-git-view-note")?.textContent).toContain("capped");
  });

  it("run in flight: the per-file action buttons disable", async () => {
    const files: DoorstopGitStatusFile[] = [gitStatusFile("reqs/REQ0001.yml", "unmodified", "modified")];
    const backend = vi.fn((operation: string) =>
      operation === DOORSTOP_GIT_STATUS_OPERATION
        ? Promise.resolve(makeGitStatusResponse({ dirty: 1, files }))
        : Promise.resolve(makeRunResponse()),
    );
    const { body, controller, context } = await mountGitBody(backend);
    await openGitView(body, controller, context);
    body.runInProgress = "Doorstop: validate";
    await flushMicro(body);
    expect(
      body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-git-file-row .doorstop-git-file-stage")?.disabled,
    ).toBe(true);
  });
});
