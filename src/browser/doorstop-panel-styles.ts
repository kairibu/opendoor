import { css } from "lit";
import { baseStyles } from "./styles/base.js";
import { projectActionsStyles } from "./styles/project-actions.js";
import { itemListStyles, findingsStyles } from "./styles/item-list.js";
import { detailPaneStyles } from "./styles/detail-pane.js";
import { statusBarStyles } from "./styles/status-bar.js";
import { gitViewStyles } from "./styles/git-view.js";
import { runViewStyles } from "./styles/run-view.js";

/** The body element's styles: one concatenation of the per-section `css`
 *  fragments (in the ORIGINAL source order — base, project actions, item list,
 *  detail pane, findings/empty, status bar, then the plan-view-tabs view areas
 *  appended after their toolbar ancestor), so the rendered CSS stays
 *  deterministic in cascade order. The former item-action-palette fragment
 *  merged into the detail-pane fragment in plan-view-tabs B3 (D5) — the action
 *  row is part of the detail pane now. */
export const panelStyles = css`${baseStyles}${projectActionsStyles}${itemListStyles}${detailPaneStyles}${findingsStyles}${statusBarStyles}${gitViewStyles}${runViewStyles}`;
