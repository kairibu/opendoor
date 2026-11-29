/**
 * Section module for the Doorstop panel body element: Run view: the validate
 * and publish controls plus the last run's expanded output (plan-view-tabs
 * D4, the sole control site since phase B2) — the run-scoped actions as a
 * full panel view area.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 *
 * `renderStatusBarBody` is imported from the sibling status-bar section at
 * RUNTIME — deliberately: it is a free function over `DoorstopLastRunView`
 * (view-model-shaped, not host-shaped), the exact reuse D4 prescribes, and
 * status-bar imports no sibling section, so no section↔section cycle is
 * created (the renderStateChip host-mediated precedent concerns
 * host-consuming render surfaces, not shared pure render helpers — the
 * item-list → detail-pane import is the same one-way shape).
 */

import { html, type TemplateResult } from "lit";
import { publishIconSvg, validateIconSvg } from "../doorstop-panel-icons.js";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import { doorstopPublishCommand, doorstopPublishTarget } from "../doorstop-panel-view-model.js";
import { renderStatusBarBody } from "./status-bar.js";

/**
 * The Run view (plan-view-tabs D4): Validate + Publish and the last run's
 * output body, reusing `renderStatusBarBody` (same data, two render sites,
 * one function). The handlers below are THE handlers since phase B2 moved
 * them out of the toolbar — this view is the only control site; the toolbar
 * keeps just the identity/navigation row plus the publish-scoped
 * `confirmSkipped` notice. Renders from `lastRun` ALONE — result-independent,
 * so the view works before the first load lands. The bottom status bar stays
 * in every view as the compact one-line outcome (D4); this is the expanded
 * home.
 */
export function renderRunView(host: DoorstopPanelSectionsApi): TemplateResult {
  const lastRun = host.lastRun;
  return html`
    <section class="doorstop-run-view" aria-label="Run validation and publish">
      <div class="doorstop-run-actions">
        <button
          type="button"
          class="doorstop-run-validate"
          title="Run \`doorstop\` in the workspace (terminal when unpaired)"
          ?disabled=${host.runInProgress !== undefined}
          @click=${() => onValidateClick(host)}
        >${validateIconSvg}Run validation</button>
        <button
          type="button"
          class="doorstop-run-publish"
          title=${`Publish the tree to ${doorstopPublishTarget(host.result)}`}
          ?disabled=${host.runInProgress !== undefined}
          @click=${() => onPublishClick(host)}
        >${publishIconSvg}Publish HTML</button>
      </div>
      ${lastRun === undefined
        ? html`<p class="doorstop-muted doorstop-run-view-note">No run yet — validate to see output here.</p>`
        : renderStatusBarBody(host, lastRun)}
    </section>
  `;
}

export function onValidateClick(host: DoorstopPanelSectionsApi): void {
  host.runDoorstop("validate", "Doorstop: validate", { op: "validate" }, "doorstop", true);
}

export function onPublishClick(host: DoorstopPanelSectionsApi): void {
  // Publishing writes HTML artifacts across the workspace, so confirm
  // before running when the host exposes a confirm dialog. Sandboxed
  // plugin hosts may not define window.confirm (it silently evaluates
  // false/undefined there), so feature-detect: run publish anyway and
  // surface a muted notice rather than dropping the action.
  const target = doorstopPublishTarget(host.result);
  if (typeof window.confirm === "function") {
    if (!window.confirm(`Publish the Doorstop tree as HTML to ${target} in the workspace terminal?`)) return;
    host.confirmSkipped = false;
  } else {
    host.confirmSkipped = true;
  }
  host.runDoorstop(
    "publish",
    "Doorstop: publish",
    { op: "publish", target },
    doorstopPublishCommand(host.result, target),
    false,
  );
}
