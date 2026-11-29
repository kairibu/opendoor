/**
 * Section module for the Doorstop panel body element: Status bar — a ONE-LINE
 * summary of the last run (status badge + title/duration meta) plus a
 * navigation affordance to the view that holds the run's detail. The detail
 * body itself (`renderStatusBarBody`, exported below) renders in the Run view
 * (validate/publish/review output) and in the Git view (git-op and commit
 * narration) — never in the bar, and there is no expand/collapse state. Both
 * call sites gate on `lastRunDetailView`, so a record is narrated in exactly
 * one view.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 */

import { html, nothing, type TemplateResult } from "lit";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import { type DoorstopLastRunView } from "../doorstop-panel-controller.js";
import { commitOutcomeText, lastRunDetailView, lastRunHasMessage } from "../doorstop-panel-view-model.js";

/**
 * The bar itself is summary-only by design: badge + `title · durationMs
 * [· exit N] [· signal]`. A run with detail grows a link into the view that
 * renders it (Run for validate/publish/review output, Git for git-op/commit
 * narration) — the same navigation-only idiom as the toolbar's git chip. A run
 * with nothing to show renders just badge + meta; there is no Dismiss (the
 * next run, or `controller.dismissRun()`, replaces the record).
 */
export function renderStatusBar(host: DoorstopPanelSectionsApi): TemplateResult | typeof nothing {
  const lastRun = host.lastRun;
  if (lastRun === undefined) return nothing;
  const statusLabel = lastRun.status === "killed" ? "killed (timeout)" : lastRun.status;
  const detailParts: string[] = [lastRun.title, `${String(lastRun.durationMs)} ms`];
  if (lastRun.exitCode !== null && (lastRun.status === "failed" || lastRun.status === "killed")) {
    detailParts.push(`exit ${String(lastRun.exitCode)}`);
  }
  if (lastRun.signal !== null) detailParts.push(lastRun.signal);
  const detailView = lastRunDetailView(lastRun);
  const detailViewLabel = detailView === "git" ? "Git" : "Run";
  return html`
    <section class="doorstop-status-bar" aria-label="Last run">
      <div class="doorstop-status-bar-row">
        <span class=${`doorstop-last-run-status is-${lastRun.status}`}>${statusLabel}</span>
        <span class="doorstop-last-run-meta">${detailParts.join(" · ")}</span>
        ${lastRunHasMessage(lastRun)
          ? html`<button
              type="button"
              class="doorstop-last-run-detail-link"
              title=${`Open this run's output in the ${detailViewLabel} view`}
              @click=${() => { host.controller?.setView(detailView); }}
            >Output in ${detailViewLabel} view</button>`
          : nothing}
      </div>
    </section>
  `;
}

/**
 * The last run's detail body — the shared, host-independent render of one
 * `DoorstopLastRunView`: the commit/git narration line, the backend error, the
 * captured stdout/stderr with their truncation notices, and the honest
 * "No output captured." note. Rendered by the Run view for run-scoped detail
 * and by the Git view for git-scoped detail (gated by `lastRunDetailView` at
 * each site). Takes NO host: the body depends on the record alone, which is
 * what lets both views share it.
 */
export function renderStatusBarBody(lastRun: DoorstopLastRunView): TemplateResult {
  return html`
    <div class="doorstop-last-run">
      ${lastRun.commit === undefined
        ? nothing
        : html`<p class="doorstop-last-run-commit doorstop-muted">${commitOutcomeText(lastRun.op, lastRun.commit)}</p>`}
      ${lastRun.status === "error"
        ? html`<pre class="doorstop-last-run-pre">${lastRun.errorMessage ?? ""}</pre>`
        : nothing}
      ${lastRun.stdout === ""
        ? nothing
        : html`
            <pre class="doorstop-last-run-pre">${lastRun.stdout}</pre>
            ${lastRun.stdoutTruncated
              ? html`<p class="doorstop-last-run-notice">stdout truncated by the host stream limit (2 MiB) — output not fully captured</p>`
              : nothing}
          `}
      ${lastRun.stderr === ""
        ? nothing
        : html`
            <pre class="doorstop-last-run-pre">${lastRun.stderr}</pre>
            ${lastRun.stderrTruncated
              ? html`<p class="doorstop-last-run-notice">stderr truncated by the host stream limit (2 MiB) — output not fully captured</p>`
              : nothing}
          `}
      ${lastRun.stdout === "" && lastRun.stderr === "" && lastRun.status !== "error"
        ? html`<p class="doorstop-last-run-notice">No output captured.</p>`
        : nothing}
    </div>
  `;
}
