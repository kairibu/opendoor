/**
 * Section module for the Doorstop panel body element: Project actions: identity, toolbar, and git status chip.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 *
 * Phase B1: the git controls moved into `sections/git-view.ts`; the toolbar
 * keeps only the slim status chip that navigates to the Git view.
 * Phase B2: the run controls (Run validation / Publish HTML) moved into
 * `sections/run-view.ts` — the toolbar is the slim identity + navigation row
 * (title, tab strip, stale chip, the publish-scoped confirmation notice,
 * the git chip, and the icon-only Refresh button last on the right); the
 * run actions live in the Run view.
 */

import { html, nothing, type TemplateResult } from "lit";
import { classMap } from "lit/directives/class-map.js";
import { doorstopIconSvg, refreshIconSvg } from "../doorstop-panel-icons.js";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import {
  gitStatusText,
  viewTabCounts,
  VIEW_TAB_LABELS,
  type DoorstopPanelView,
} from "../doorstop-panel-view-model.js";

export function renderProjectActions(host: DoorstopPanelSectionsApi): TemplateResult {
  const projectPath = host.context?.workspace.path ?? "";
  // The heading is the project path (not a static "Doorstop" label):
  // basename displayed, full path kept as the tooltip.
  const projectLabel = projectPath === "" ? "Doorstop" : projectPath.split("/").filter(Boolean).pop() ?? projectPath;
  return html`
    <section class="doorstop-project-actions">
      <strong class="doorstop-title" title=${projectPath === "" ? nothing : projectPath}>${doorstopIconSvg}${projectLabel}</strong>
      ${renderViewToggle(host)}
      <div class="doorstop-toolbar-actions">
        ${host.stale ? html`<button type="button" class="doorstop-stale" title="Doorstop ran or files changed behind the panel — click to rescan" @click=${() => onRefreshClick(host)}>stale — refresh</button>` : nothing}
        ${host.confirmSkipped ? html`<span class="doorstop-muted doorstop-confirm-skipped" title="No confirmation dialog is available in this environment — publishing proceeded without one">confirmation skipped — publishing</span>` : nothing}
        ${renderGitStatus(host)}
        <!-- Icon-only Refresh, last (right-most) in the toolbar row. -->
        <button type="button" class="doorstop-refresh" title="Re-read the workspace" aria-label="Refresh" @click=${() => onRefreshClick(host)}>${refreshIconSvg}</button>
      </div>
    </section>
  `;
}

/**
 * The four-area view tab strip (plan-view-tabs D1/D2): the panel's PRIMARY
 * area selector, with informed badges — Findings counts errors + warnings
 * (title breaks it down), Git counts dirty + staged when the status view is
 * ready (a muted dot otherwise), Run shows the last run's status dot. Items
 * carries no badge by design (the host label owns requirement health). A tab
 * click goes through `controller.setView` — the controller owns the view
 * since D1 (deep-linked through the `view` key; the element's `view`
 * property is only its mirror).
 *
 * Strip order (user request): Items, Git, Run ("Doorstop"), Findings — the
 * everyday views first, the exception report last.
 */
export function renderViewToggle(host: DoorstopPanelSectionsApi): TemplateResult {
  const counts = viewTabCounts(host.result, host.gitStatusView, host.lastRun);
  return html`
    <div class="doorstop-view-toggle" role="tablist" aria-label="Requirements panel view">
      ${renderViewTab(host, "items", "Item list and detail")}
      ${renderViewTab(
        host,
        "git",
        "Git status, stage, and commit",
        counts.git === undefined
          ? html`<span class="doorstop-view-tab-dot doorstop-view-tab-dot-muted" title="Git status not loaded yet"></span>`
          : counts.git === 0
            ? nothing
            : html`<span class="doorstop-view-tab-badge">${String(counts.git)}</span>`,
      )}
      ${renderViewTab(
        host,
        "run",
        "Validate and publish",
        counts.lastRunStatus === undefined
          ? nothing
          : html`<span class=${`doorstop-view-tab-dot doorstop-view-tab-dot-${counts.lastRunStatus}`} title=${`Last run: ${counts.lastRunStatus}`}></span>`,
      )}
      ${renderViewTab(
        host,
        "findings",
        counts.findingsTitle === "" ? "Validation findings" : counts.findingsTitle,
        counts.findings === 0
          ? nothing
          : html`<span class="doorstop-view-tab-badge doorstop-view-tab-badge-danger">${String(counts.findings)}</span>`,
      )}
    </div>
  `;
}

/** One tab of the strip; `badge` is the informed extra (count badge or status
 *  dot), already computed by {@link renderViewToggle}. */
function renderViewTab(
  host: DoorstopPanelSectionsApi,
  view: DoorstopPanelView,
  title: string,
  badge: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  const selected = host.view === view;
  return html`
    <button
      type="button"
      role="tab"
      class=${classMap({
        "doorstop-view-tab": true,
        [`doorstop-view-${view}`]: true,
        "is-selected": selected,
      })}
      aria-selected=${selected ? "true" : "false"}
      title=${title}
      @click=${() => { host.controller?.setView(view); }}
    >${VIEW_TAB_LABELS[view]}${badge}</button>
  `;
}

/**
 * The one-line git status chip — NAVIGATES to the Git view on click
 * (plan-view-tabs D3, resolved open question 2): the Git view's state table
 * owns every refresh affordance (retry / re-check / Refresh) AND the
 * Stage-all and commit controls (since B1), so the toolbar chip is a
 * navigation-only affordance. Title keeps the state summary plus the
 * navigation hint.
 */
export function renderGitStatus(host: DoorstopPanelSectionsApi): TemplateResult | typeof nothing {
  const view = host.gitStatusView;
  const open = (): void => { host.controller?.setView("git"); };
  if (view === undefined) return nothing;
  switch (view.state) {
    case "loading":
      return html`<button
        type="button"
        class="doorstop-git-status"
        title="Refreshing git status… — open the Git view"
        aria-busy=${host.gitStatusInFlight}
        @click=${open}
      ><span class="doorstop-git-status-text">⎇ …</span></button>`;
    case "no-git":
      return html`<button type="button" class="doorstop-git-status" title="Not a git repository — open the Git view" aria-busy=${host.gitStatusInFlight} @click=${open}><span class="doorstop-git-status-text">no git</span></button>`;
    case "error":
      return html`<button
        type="button"
        class="doorstop-git-status doorstop-git-status-error"
        title=${`Git status unavailable — ${view.errorMessage ?? "request failed"} — open the Git view`}
        aria-busy=${host.gitStatusInFlight}
        @click=${open}
      ><span class="doorstop-git-status-text">git status error</span></button>`;
    case "ready":
      return html`<button type="button" class="doorstop-git-status" title=${`${gitStatusText(view.response)} — open the Git view`} aria-busy=${host.gitStatusInFlight} @click=${open}><span class="doorstop-git-status-text">${gitStatusText(view.response)}</span></button>`;
  }
}

export function onRefreshClick(host: DoorstopPanelSectionsApi): void {
  void host.controller?.invalidate();
}

