/**
 * Section module for the Doorstop panel body element: Git view: the
 * project-scoped git status readout as a full panel view area (plan-view-tabs
 * D3) — the same gates the toolbar chip reads, degraded honestly, plus the
 * per-file stage/unstage rows over the status response's `files` list.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 */

import { html, nothing, type TemplateResult } from "lit";
import { refreshIconSvg, gitStageIconSvg, gitUnstageIconSvg } from "../doorstop-panel-icons.js";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import type { DoorstopGitStatusFile } from "../../doorstop-backend-contract.js";
import {
  gitStatusFilesTruncated,
  gitStatusText,
  GIT_CHIP_LABELS,
  gitChipKind,
  itemGitState,
  itemStageable,
  itemUnstageable,
} from "../doorstop-panel-view-model.js";

/**
 * The Git view (plan-view-tabs D3): renders from `gitStatusView` ALONE —
 * result-independent, so the view works before the first load lands (the
 * items view's empty states) and on a workspace with no documents. The state
 * table mirrors the toolbar chip's gates exactly; only the READY and
 * UNTRUNCATED case renders paths, keeping the XSS structural gate: a
 * truncated response's per-file rows are suppressed (unreported paths past
 * the cap must never render as if known).
 *
 * The Stage all / commit controls are NOT here yet — Phase A is additive and
 * they still live in the toolbar (project-actions); Phase B1 moves them in.
 */
export function renderGitView(host: DoorstopPanelSectionsApi): TemplateResult {
  if (!host.backendActive()) {
    return html`
      <section class="doorstop-git-view" aria-label="Git status">
        <p class="doorstop-muted doorstop-standalone">
          Git actions need the paired opendoor backend — pair the workspace to
          see git status, stage, and commit here. The toolbar's git chip stays
          available for a one-line summary.
        </p>
      </section>
    `;
  }
  const view = host.gitStatusView;
  const refresh = (): void => { void host.controller?.requestGitStatus(); };
  if (view === undefined || view.state === "loading") {
    return html`
      <section class="doorstop-git-view" aria-label="Git status">
        <p class="doorstop-muted doorstop-standalone">Refreshing git status…</p>
        <button type="button" class="doorstop-git-retry" ?disabled=${host.gitStatusInFlight} @click=${refresh}>Retry</button>
      </section>
    `;
  }
  if (view.state === "no-git") {
    return html`
      <section class="doorstop-git-view" aria-label="Git status">
        <p class="doorstop-muted doorstop-standalone">Not a git repository.</p>
        <button type="button" class="doorstop-git-retry" @click=${refresh}>Re-check</button>
      </section>
    `;
  }
  if (view.state === "error") {
    return html`
      <section class="doorstop-git-view" aria-label="Git status">
        <p class="doorstop-op-error" role="alert">Git status unavailable — ${view.errorMessage ?? "request failed"}</p>
        <button type="button" class="doorstop-git-retry" @click=${refresh}>Retry</button>
      </section>
    `;
  }
  const response = view.response;
  const truncated = gitStatusFilesTruncated(response);
  return html`
    <section class="doorstop-git-view" aria-label="Git status">
      <header class="doorstop-git-view-head">
        <span class="doorstop-git-view-title">${gitStatusText(response)}</span>
        <button type="button" class="doorstop-git-refresh" title="Refresh the git status readout" @click=${refresh}>${refreshIconSvg}Refresh</button>
      </header>
      ${truncated
        ? html`<p class="doorstop-muted doorstop-git-view-note">
            More than ${String(response.files.length)} changed files — the status list is capped by the host
            limit, so per-file actions are unavailable (the counts above are honest).
          </p>`
        : response.files.length === 0
          ? html`<p class="doorstop-muted doorstop-git-view-note">No changed Doorstop-managed files — the index and working tree are clean.</p>`
          : html`<div class="doorstop-git-files" role="list" aria-label="Changed Doorstop-managed files">
              ${response.files.map((file) => renderGitFileRow(host, file))}
            </div>`}
    </section>
  `;
}

/**
 * One per-file row: the path, its git chip, and the per-file Stage/Unstage
 * dispatch (plan-view-tabs D3) — gated by the SAME stageable/unstageable
 * predicates the item rows use, but addressed by PATH through
 * `host.stagePath`/`host.unstagePath` (the files list is pre-filtered
 * server-side to Doorstop-managed paths). Not a `<button>` row — unlike the
 * item list there is no row-level selection, so real buttons are legal here.
 */
function renderGitFileRow(host: DoorstopPanelSectionsApi, file: DoorstopGitStatusFile): TemplateResult {
  const gitState = itemGitState(file);
  const stageable = itemStageable(file);
  const unstageable = itemUnstageable(file);
  return html`
    <div class="doorstop-git-file-row" role="listitem">
      <code class="doorstop-git-file-path">${file.path}</code>
      ${gitState === "clean"
        ? nothing
        : html`<span class=${`doorstop-chip doorstop-chip-${gitChipKind(gitState)}`}>${GIT_CHIP_LABELS[gitState]}</span>`}
      <span class="doorstop-git-file-actions">
        ${stageable
          ? html`<button
              type="button"
              class="doorstop-git-file-stage"
              title=${`git add ${file.path}`}
              ?disabled=${host.runInProgress !== undefined}
              @click=${() => { host.stagePath(file.path); }}
            >${gitStageIconSvg}Stage</button>`
          : nothing}
        ${unstageable
          ? html`<button
              type="button"
              class="doorstop-git-file-unstage"
              title=${`git reset -- ${file.path}`}
              ?disabled=${host.runInProgress !== undefined}
              @click=${() => { host.unstagePath(file.path); }}
            >${gitUnstageIconSvg}Unstage</button>`
          : nothing}
      </span>
    </div>
  `;
}
