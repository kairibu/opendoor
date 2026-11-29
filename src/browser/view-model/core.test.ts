// @vitest-environment node
//
// Pure view-model tests for the last-run DETAIL routing helpers
// (view-model/core.ts, re-exported by the doorstop-panel-view-model.ts barrel):
// `isGitRunOp`, `lastRunDetailView` and `lastRunHasMessage`. These pin the
// contract the status bar's link, the Run view's body and the Git view's body
// all share — one record is narrated in exactly ONE view — without mounting an
// element. No DOM needed.

import { describe, expect, it } from "vitest";
import type { DoorstopLastRunView } from "../doorstop-panel-controller.js";
import {
  isGitRunOp,
  lastRunDetailView,
  lastRunHasMessage,
} from "../doorstop-panel-view-model.js";

/** A quiet run record of the given op (no output, no commit) — each test
 *  overrides only the fields the routing decision reads. */
function makeLastRun(
  op: DoorstopLastRunView["op"],
  overrides: Partial<DoorstopLastRunView> = {},
): DoorstopLastRunView {
  return {
    op,
    title: "Doorstop: run",
    status: "ok",
    exitCode: 0,
    signal: null,
    stdout: "",
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
    durationMs: 12,
    at: 0,
    ...overrides,
  };
}

describe("last-run detail routing (view-model/core.ts)", () => {
  it("routes git ops to the Git view", () => {
    expect(lastRunDetailView(makeLastRun("git-stage"))).toBe("git");
    expect(lastRunDetailView(makeLastRun("git-unstage"))).toBe("git");
    expect(lastRunDetailView(makeLastRun("git-commit"))).toBe("git");
  });

  it("routes a commit-carrying run to the Git view whatever its op", () => {
    // The review→commit path: a `review` run whose record carries the commit
    // outcome narrates in the Git view, not the Run view.
    expect(
      lastRunDetailView(makeLastRun("review", { commit: { status: "committed", sha: "abc1234" } })),
    ).toBe("git");
    // Even a non-git-op record with a commit outcome (defensive: the outcome
    // is the actual narration, so the view follows the narration).
    expect(
      lastRunDetailView(makeLastRun("validate", { commit: { status: "clean" } })),
    ).toBe("git");
  });

  it("routes every other run to the Run view", () => {
    expect(lastRunDetailView(makeLastRun("validate"))).toBe("run");
    expect(lastRunDetailView(makeLastRun("publish"))).toBe("run");
    expect(lastRunDetailView(makeLastRun("review"))).toBe("run");
    expect(lastRunDetailView(makeLastRun("clear"))).toBe("run");
    expect(lastRunDetailView(makeLastRun("ask-review"))).toBe("run");
    expect(lastRunDetailView(makeLastRun("ask-setup"))).toBe("run");
  });

  it("isGitRunOp names exactly the three git ops", () => {
    expect(isGitRunOp("git-stage")).toBe(true);
    expect(isGitRunOp("git-unstage")).toBe(true);
    expect(isGitRunOp("git-commit")).toBe(true);
    for (const op of ["validate", "publish", "review", "clear", "ask-review", "ask-setup"] as const) {
      expect(isGitRunOp(op)).toBe(false);
    }
  });

  it("lastRunHasMessage gates the detail link on an actual payload", () => {
    expect(lastRunHasMessage(makeLastRun("validate"))).toBe(false);
    expect(lastRunHasMessage(makeLastRun("validate", { stdout: "Validated 4 items." }))).toBe(true);
    expect(lastRunHasMessage(makeLastRun("validate", { stderr: "boom" }))).toBe(true);
    expect(lastRunHasMessage(makeLastRun("validate", { status: "error", errorMessage: "no peer" }))).toBe(true);
    expect(lastRunHasMessage(makeLastRun("review", { commit: { status: "clean" } }))).toBe(true);
  });
});
