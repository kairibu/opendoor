// @vitest-environment node
//
// Pure view-model tests for the view-tab helpers (view-model/view-tabs.ts,
// re-exported by the doorstop-panel-elements.ts barrel): the informed badge
// counts (plan-view-tabs D2) and the deep-link view fallback (D1). No DOM
// needed — these helpers are pure functions over the render inputs.

import { describe, expect, it } from "vitest";
import {
  doorstopPanelViewFrom,
  viewTabCounts,
  VIEW_TAB_LABELS,
  type DoorstopPanelView,
} from "../doorstop-panel-elements.js";
import type { DoorstopGitStatusView, DoorstopLastRunView } from "../doorstop-panel-controller.js";
import type { DoorstopWorkspaceResult } from "../doorstop-panel.js";
import { makeGitStatusResponse } from "../doorstop-panel-element-test-support.js";
import { makeTreeResult } from "../../test-fixtures.js";

function makeLastRun(status: DoorstopLastRunView["status"]): DoorstopLastRunView {
  return {
    op: "validate",
    title: "Doorstop: validate",
    status,
    exitCode: 0,
    signal: null,
    stdout: "",
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
    durationMs: 5,
    at: 1,
  };
}

describe("doorstopPanelViewFrom (deep-link view fallback, plan-view-tabs D1)", () => {
  it("passes every legal view through", () => {
    for (const view of ["items", "findings", "git", "run"] as const) {
      expect(doorstopPanelViewFrom(view)).toBe(view);
    }
  });

  it("falls back to items for junk, empty, and absent values (forward/back tolerance)", () => {
    expect(doorstopPanelViewFrom("bogus")).toBe("items");
    expect(doorstopPanelViewFrom("")).toBe("items");
    expect(doorstopPanelViewFrom(undefined)).toBe("items");
  });
});

describe("VIEW_TAB_LABELS", () => {
  it("labels every view exactly once (the strip ORDER lives in renderViewToggle)", () => {
    expect(Object.keys(VIEW_TAB_LABELS).sort()).toEqual(["findings", "git", "items", "run"].sort());
    expect(VIEW_TAB_LABELS.items).toBe("Items");
    expect(VIEW_TAB_LABELS.findings).toBe("Findings");
    expect(VIEW_TAB_LABELS.git).toBe("Git");
    expect(VIEW_TAB_LABELS.run).toBe("Doorstop");
  });
});

describe("viewTabCounts (informed badges, plan-view-tabs D2)", () => {
  const ready = (overrides: { staged?: number; dirty?: number }): DoorstopGitStatusView => ({
    state: "ready",
    response: makeGitStatusResponse(overrides),
  });

  it("findings badge counts errors + warnings (INFO excluded) with a breakdown title", () => {
    const result: DoorstopWorkspaceResult = makeTreeResult();
    result.index.findings.splice(
      0,
      result.index.findings.length,
      { severity: "error", uid: "REQ0001", message: "external reference not found: docs/x.pdf" },
      { severity: "warning", uid: "TST001", message: "suspect link: REQ0001" },
      { severity: "warning", message: "needs review" },
      { severity: "info", message: "info findings do not badge" },
    );
    const counts = viewTabCounts(result, undefined, undefined);
    expect(counts.findings).toBe(3);
    expect(counts.findingsTitle).toBe("1 error · 2 warnings");
  });

  it("findings badge is empty (and the title plain) for INFO-only findings — resolved open question 5", () => {
    const result: DoorstopWorkspaceResult = makeTreeResult();
    result.index.findings.splice(
      0,
      result.index.findings.length,
      { severity: "info", message: "needs initial review" },
    );
    const counts = viewTabCounts(result, undefined, undefined);
    expect(counts.findings).toBe(0);
    expect(counts.findingsTitle).toBe("");
  });

  it("counts zero findings before the first load (result undefined)", () => {
    const counts = viewTabCounts(undefined, undefined, undefined);
    expect(counts.findings).toBe(0);
    expect(counts.findingsTitle).toBe("");
  });

  it("git badge is dirty + staged when ready, undefined otherwise", () => {
    expect(viewTabCounts(undefined, ready({ staged: 1, dirty: 2 }), undefined).git).toBe(3);
    // Zero is the honest ready count.
    expect(viewTabCounts(undefined, ready({}), undefined).git).toBe(0);
    for (const view of [
      { state: "loading" },
      { state: "no-git" },
      { state: "error", errorMessage: "boom" },
    ] as DoorstopGitStatusView[]) {
      expect(viewTabCounts(undefined, view, undefined).git).toBeUndefined();
    }
    expect(viewTabCounts(undefined, undefined, undefined).git).toBeUndefined();
  });

  it("run badge carries the last run's status, nothing without a run", () => {
    expect(viewTabCounts(undefined, undefined, makeLastRun("ok")).lastRunStatus).toBe("ok");
    expect(viewTabCounts(undefined, undefined, makeLastRun("failed")).lastRunStatus).toBe("failed");
    expect(viewTabCounts(undefined, undefined, undefined).lastRunStatus).toBeUndefined();
  });

  it("the labels type covers exactly the four views (compile-time completeness witness)", () => {
    const views: readonly DoorstopPanelView[] = ["items", "findings", "git", "run"];
    expect(views.map((view) => VIEW_TAB_LABELS[view])).toEqual(["Items", "Findings", "Git", "Doorstop"]);
  });
});
