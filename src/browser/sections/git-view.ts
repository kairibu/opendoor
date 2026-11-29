/**
 * Section module for the Doorstop panel body element: Git view: the
 * project-scoped git status readout as a full panel view area (plan-view-tabs
 * D3) — the same gates the toolbar chip reads, degraded honestly, plus the
 * per-file stage/unstage rows over the status response's `files` list, the
 * Stage-all / commit controls (moved here in phase B1) and the git-scoped
 * last-run detail body.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 */

import { html, nothing, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { refreshIconSvg, gitStageIconSvg, gitUnstageIconSvg, gitCommitIconSvg } from "../doorstop-panel-icons.js";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import { doorstopPaths } from "../doorstop-panel-controller.js";
import type { DoorstopGitStatusFile } from "../../doorstop-backend-contract.js";
import {
  gitStatusFilesTruncated,
  gitStatusText,
  GIT_CHIP_LABELS,
  gitChipKind,
  itemGitState,
  itemStageable,
  itemUnstageable,
  lastRunDetailView,
} from "../doorstop-panel-view-model.js";
import { renderStatusBarBody } from "./status-bar.js";

/**
 * The Git view (plan-view-tabs D3): the STATE TABLE renders from
 * `gitStatusView` ALONE — result-independent, so the view works before the
 * first load lands (the items view's empty states) and on a workspace with no
 * documents. The state table mirrors the toolbar chip's gates exactly; only
 * the READY and UNTRUNCATED case renders paths, keeping the XSS structural
 * gate: a truncated response's per-file rows are suppressed (unreported paths
 * past the cap must never render as if known). The Stage all / commit controls
 * moved in with phase B1 and, like the paths, stay on the ready path.
 *
 * The last-run DETAIL body is different: it depends on `host.lastRun`, not on
 * the git status, so it renders in EVERY state (unpaired, loading, no-git,
 * error, ready). A review→commit run on a not-a-git workspace narrates
 * `commit: skipped (not a git repository)` HERE — the bar's link promises this
 * view, and gating the body on "ready" would leave that record with no home.
 */
export function renderGitView(host: DoorstopPanelSectionsApi): TemplateResult {
  return html`
    <section class="doorstop-git-view" aria-label="Git status">
      ${renderGitStatusStates(host)}
      ${host.lastRun !== undefined && lastRunDetailView(host.lastRun) === "git"
        ? renderStatusBarBody(host.lastRun)
        : nothing}
    </section>
  `;
}

/** The state table alone (unpaired / loading / no-git / error / ready +
 *  truncated) — everything that DOES depend on `gitStatusView`. */
function renderGitStatusStates(host: DoorstopPanelSectionsApi): TemplateResult {
  if (!host.backendActive()) {
    return html`
      <p class="doorstop-muted doorstop-standalone">
        Git actions need the paired opendoor backend — pair the workspace to
        see git status, stage, and commit here. The toolbar's git chip stays
        available for a one-line summary.
      </p>
    `;
  }
  const view = host.gitStatusView;
  const refresh = (): void => { void host.controller?.requestGitStatus(); };
  if (view === undefined || view.state === "loading") {
    return html`
      <p class="doorstop-muted doorstop-standalone">Refreshing git status…</p>
      <button type="button" class="doorstop-git-retry" ?disabled=${host.gitStatusInFlight} @click=${refresh}>Retry</button>
    `;
  }
  if (view.state === "no-git") {
    return html`
      <p class="doorstop-muted doorstop-standalone">Not a git repository.</p>
      <button type="button" class="doorstop-git-retry" @click=${refresh}>Re-check</button>
    `;
  }
  if (view.state === "error") {
    return html`
      <p class="doorstop-op-error" role="alert">Git status unavailable — ${view.errorMessage ?? "request failed"}</p>
      <button type="button" class="doorstop-git-retry" @click=${refresh}>Retry</button>
    `;
  }
  const response = view.response;
  const truncated = gitStatusFilesTruncated(response);
  return html`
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
    ${renderGitViewActions(host)}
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

/**
 * The git view's action controls (Stage all, commit input + Commit, inline
 * error) — moved from the toolbar in Phase B1 (plan-view-tabs B1). Renders
 * only when the backend is active; the per-file list above or the clean note
 * provides the file context.
 *
 * The commit INPUT is disabled while a run is in flight (like the buttons) so
 * a typed-but-never-submitted message cannot be lost when the run's
 * invalidate lands mid-typing.
 */
export function renderGitViewActions(host: DoorstopPanelSectionsApi): TemplateResult | typeof nothing {
  if (!host.backendActive()) return nothing;
  const hasDocuments = (host.result?.index.documents.length ?? 0) > 0;
  return html`
    <div class="doorstop-git-view-actions">
      <button
        type="button"
        class="doorstop-git-stage"
        title="Stage all Doorstop-managed files (requirements, documents, configs)"
        ?disabled=${host.runInProgress !== undefined || !hasDocuments}
        @click=${() => onGitStageClick(host)}
      >${gitStageIconSvg}Stage all</button>
      <div class="doorstop-git-commit">
        <input
          type="text"
          class="doorstop-git-commit-input"
          placeholder="Commit message"
          aria-label="Git commit message"
          ?disabled=${host.runInProgress !== undefined}
          ${ref(host.gitCommitInputRef)}
          @input=${(event: Event) => onGitCommitInput(host, event)}
          @keydown=${(event: Event) => onGitCommitKeydown(host, event as KeyboardEvent)}
        />
        <button
          type="button"
          class="doorstop-git-commit-button"
          title="Commit the staged index with this message"
          ?disabled=${host.runInProgress !== undefined || host.gitCommitMessage.trim() === ""}
          @click=${() => onGitCommitClick(host)}
        >${gitCommitIconSvg}Commit</button>
        ${host.gitActionError === undefined ? nothing : html`<span class="doorstop-op-error" role="alert">${host.gitActionError}</span>`}
      </div>
    </div>
  `;
}

export function onGitStageClick(host: DoorstopPanelSectionsApi): void {
  // The button's disabled state covers pointer clicks; this guard
  // covers every call path. An empty path list is DEFENSIVE only (the
  // button is disabled without documents) — surfaced as an inline
  // error, never a silent return.
  const controller = host.controller;
  if (controller === undefined) return;
  if (controller.runInProgress !== undefined) return;
  const result = host.result;
  if (result === undefined) {
    host.gitActionError = "The workspace is not loaded — refresh first";
    return;
  }
  const paths = doorstopPaths(result);
  if (paths.length === 0) {
    host.gitActionError = "Nothing to stage — the workspace has no Doorstop-managed files";
    return;
  }
  host.gitActionError = undefined;
  void controller.runGitStage(paths);
}

export function onGitCommitInput(host: DoorstopPanelSectionsApi, event: Event): void {
  host.gitCommitMessage = (event.target as HTMLInputElement).value;
}

export function onGitCommitClick(host: DoorstopPanelSectionsApi): void {
  gitCommitSubmit(host);
}

export function onGitCommitKeydown(host: DoorstopPanelSectionsApi, event: KeyboardEvent): void {
  const input = host.gitCommitInputRef.value;
  if (input === undefined) return;
  if (event.key === "Enter") {
    event.preventDefault();
    gitCommitSubmit(host);
  } else if (event.key === "Escape") {
    input.value = "";
    host.gitCommitMessage = "";
    host.gitActionError = undefined;
  }
}

/**
 * The browser must never send an empty commit message: the server
 * rejects it, and git with an empty `-m` would hang the exec until the
 * deadline. The input is cleared only on SUCCESS so a `failed` commit
 * (hook stderr, missing identity) keeps the message for a corrected
 * retry.
 */
export function gitCommitSubmit(host: DoorstopPanelSectionsApi): void {
  const controller = host.controller;
  if (controller === undefined) return;
  if (controller.runInProgress !== undefined) return;
  const input = host.gitCommitInputRef.value;
  const message = input?.value.trim() ?? "";
  if (message === "") {
    host.gitActionError = "Enter a commit message";
    input?.focus();
    return;
  }
  host.gitActionError = undefined;
  void controller.runGitCommit(message).then(() => {
    const lastRun = controller.lastRun;
    if (lastRun?.op === "git-commit" && lastRun.status === "ok" && input !== undefined) {
      input.value = "";
      host.gitCommitMessage = "";
    }
  });
}

