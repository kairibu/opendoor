/**
 * View-tab view-model helpers (plan-view-tabs D2): the live counts and labels
 * the four-area tab strip renders, computed from existing view-model data
 * only — pure functions, no DOM. The badge semantics are the plan's
 * resolutions:
 *
 *  - Findings badge counts ERRORS AND WARNINGS (resolved open question 1);
 *    the badge shows the summed count, the title breaks it down
 *    (`3 errors · 2 warnings`). INFO-only findings keep the badge empty.
 *  - Git badge shows the `dirty + staged` count when the git status view is
 *    ready, and a muted dot otherwise (loading / no-git / error / not yet
 *    fetched — the strip and the Git view carry the detail).
 *  - Run badge shows the last run's status as a small dot when a run exists.
 *  - Items carries no badge (the host label `doorstop-status` already owns
 *    requirement health).
 */

import type { DoorstopGitStatusView, DoorstopLastRunView } from "../doorstop-panel-controller.js";
import type { DoorstopWorkspaceResult } from "../doorstop-panel.js";
import type { DoorstopPanelView } from "./core.js";
import { findingsViewCounts, findingsViewRows } from "./findings.js";

/** The tab strip's computed badge data for one render. */
export interface ViewTabCounts {
  /** Findings badge: errors + warnings (INFO excluded by design). */
  findings: number;
  /** Findings tab title breakdown, e.g. `3 errors · 2 warnings` (empty when
   *  the badge itself is empty — the tab keeps its plain label title). */
  findingsTitle: string;
  /** Git badge: `dirty + staged` when the git status view is ready;
   *  `undefined` otherwise (the tab renders its muted dot). Zero renders as
   *  zero — the honest count of a clean ready status. */
  git: number | undefined;
  /** Run badge: the last run's status when one exists; `undefined` when no
   *  run has been committed yet (no dot at all). */
  lastRunStatus: DoorstopLastRunView["status"] | undefined;
}

/** The four tab labels, keyed by view (the strip ORDER lives in
 *  renderViewToggle: Items, Git, Run, Findings). */
export const VIEW_TAB_LABELS: Record<DoorstopPanelView, string> = {
  items: "Items",
  findings: "Findings",
  git: "Git",
  run: "Doorstop",
};

/** Count the tab badges from the render inputs. `result` may be `undefined`
 *  before the first load lands — the Findings badge then counts zero (the
 *  findings rows come from the index). The git and run badges are
 *  result-independent by design (D2): both views render before the first
 *  load. */
export function viewTabCounts(
  result: DoorstopWorkspaceResult | undefined,
  gitStatusView: DoorstopGitStatusView | undefined,
  lastRun: DoorstopLastRunView | undefined,
): ViewTabCounts {
  const rows = result === undefined ? [] : findingsViewRows(result.index);
  const counts = findingsViewCounts(rows);
  const errors = counts.errors === 1 ? "1 error" : `${String(counts.errors)} errors`;
  const warnings = counts.warnings === 1 ? "1 warning" : `${String(counts.warnings)} warnings`;
  return {
    findings: counts.errors + counts.warnings,
    findingsTitle: counts.errors + counts.warnings === 0 ? "" : `${errors} · ${warnings}`,
    git:
      gitStatusView?.state === "ready"
        ? gitStatusView.response.dirty + gitStatusView.response.staged
        : undefined,
    lastRunStatus: lastRun?.status,
  };
}
