/**
 * Section module for the Doorstop panel body element: Item list: document/state/search filters, the item rows and the findings view.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 */

import { html, nothing, type TemplateResult } from "lit";
import { classMap } from "lit/directives/class-map.js";
import { repeat } from "lit/directives/repeat.js";
import { gitStageIconSvg, gitUnstageIconSvg, insertPromptIconSvg } from "../doorstop-panel-icons.js";
import { composeSetupCommand } from "../doorstop-prompts.js";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import { type DoorstopDocumentConfig, type DoorstopIndex, type ItemRecord, type ItemStateKey } from "../../doorstop-contract.js";
import type { DoorstopGitStatusFile } from "../../doorstop-backend-contract.js";
import type { DoorstopWorkspaceResult } from "../doorstop-panel.js";
import { ALL_DOCUMENTS_LABEL, documentStateDots, dotTitle, doorstopShowAdditionalAttribute, EMPTY_WORKSPACE_MESSAGE, filteredItems, FINDINGS_EMPTY_HINT, FINDINGS_EMPTY_MESSAGE, FINDINGS_PLUGIN_LOCAL_NOTE, findingsCountText, findingsViewCounts, findingsViewRows, GIT_CHIP_LABELS, gitChipKind, itemExcerpt, itemGitState, itemStageable, itemTextRow, itemUnstageable, shownAttributeRows, STATE_CHIP_LABELS, stateChipKind, type FindingsViewRow } from "../doorstop-panel-view-model.js";
import { renderDetail } from "./detail-pane.js";
import { renderGitView } from "./git-view.js";
import { renderRunView } from "./run-view.js";

/** The implicit default state key; only surface "non-normative" in list rows. */
const DEFAULT_STATE_KEY: ItemStateKey = "normative";

export function renderListFilters(host: DoorstopPanelSectionsApi, result: DoorstopWorkspaceResult): TemplateResult {
  return html`
    <section class="doorstop-list-filters">
      <div class="doorstop-docs" role="list" aria-label="Doorstop documents">
        ${renderDocumentChip(host, undefined, result)}
        ${result.index.documents.map((document) => renderDocumentChip(host, document, result))}
      </div>
      <select class="doorstop-state-filter" aria-label="Filter by state" @change=${(event: Event) => onStateFilterChange(host, event)}>
        <option value="" .selected=${host.stateFilter === undefined}>All states</option>
        ${Object.entries(STATE_CHIP_LABELS).map(
          ([key, label]) =>
            html`<option value=${key} .selected=${host.stateFilter === key}>${label}</option>`,
        )}
      </select>
      <input
        class="doorstop-search"
        type="search"
        aria-label="Search items"
        placeholder="Search UID or text"
        .value=${host.search}
        @input=${(event: Event) => onSearchInput(host, event)}
      />
    </section>
  `;
}

export function renderDocumentChip(
  host: DoorstopPanelSectionsApi,
  document: DoorstopDocumentConfig | undefined,
  result: DoorstopWorkspaceResult,
): TemplateResult {
  const prefix = document?.prefix ?? ALL_DOCUMENTS_LABEL;
  const count =
    document === undefined
      ? result.index.items.length
      : result.index.items.filter((item) => item.documentPrefix === document.prefix).length;
  const dots = document === undefined ? [] : documentStateDots(document, result.index.items);
  const selected =
    document === undefined
      ? host.selectedDocumentPrefix === undefined || host.selectedDocumentPrefix === ""
      : host.selectedDocumentPrefix === document.prefix;
  return html`
    <button
      type="button"
      role="listitem"
      class=${classMap({ "doorstop-doc-chip": true, "is-selected": selected })}
      data-prefix=${document?.prefix ?? ""}
      @click=${() => { host.controller?.selectDocument(document?.prefix ?? ""); }}
    >
      ${document?.parentPrefix === undefined ? nothing : html`<span class="doorstop-doc-arrow">← ${document.parentPrefix}</span>`}
      <span class="doorstop-doc-prefix">${prefix}</span>
      <span class="doorstop-doc-count">${String(count)}</span>
      ${dots.map((dot) => html`<span class=${`doorstop-dot doorstop-dot-${dot}`} title=${dotTitle(dot)}></span>`)}
    </button>
  `;
}

export function renderViewer(host: DoorstopPanelSectionsApi): TemplateResult {
  // The Git and Run views are RESULT-INDEPENDENT (plan-view-tabs Phase A
  // step 7): the Git view renders from `gitStatusView` alone and the Run
  // view from `lastRun`, so both work before the first load lands — the
  // same readiness as the items view's empty states. The findings view reads
  // the index, so it stays behind the result gate.
  if (host.view === "git") return renderGitView(host);
  if (host.view === "run") return renderRunView(host);
  const result = host.result;
  if (result === undefined) {
    return html`<p class="doorstop-muted doorstop-standalone">${host.loading ? "Loading workspace…" : "Run Refresh to scan for Doorstop documents."}</p>`;
  }
  // Rendered in BOTH branches: diagnostics must never be silently
  // dropped — a workspace whose only document failed to parse still
  // shows the strip above the empty state.
  if (host.view === "findings") {
    return renderFindingsView(host, result);
  }
  return html`
    ${renderListFilters(host, result)}
    ${result.index.documents.length === 0
      ? html`
          ${renderDiagnostics(host, result)}
          <section class="doorstop-empty">
            <p>${EMPTY_WORKSPACE_MESSAGE}</p>
            ${host.context === undefined
              ? nothing
              : html`
                  <button
                    type="button"
                    class="doorstop-setup"
                    title="Inserts /opendoor-setup — sending it starts an independent Doorstop setup session"
                    @click=${() => {
                      host.insertPrompt(composeSetupCommand());
                      host.controller?.commitAskSetup();
                    }}
                  >Ask agent to set up the project</button>
                `}
          </section>
        `
      : html`
          <section class="doorstop-split">
            <section class="doorstop-list">
              ${renderDiagnostics(host, result)}
              ${renderItemList(host, result)}
            </section>
            <section class="doorstop-detail-pane">${renderDetail(host, result)}</section>
          </section>
        `}
  `;
}

export function renderItemList(host: DoorstopPanelSectionsApi, result: DoorstopWorkspaceResult): TemplateResult {
  if (result.index.items.length === 0) {
    return html`<p class="doorstop-muted doorstop-standalone">No Doorstop items found (item files may be binary or truncated — see the diagnostics above).</p>`;
  }
  const items = filteredItems(result.index, host.selectedDocumentPrefix, host.stateFilter, host.search);
  if (items.length === 0) {
    return html`<p class="doorstop-muted doorstop-standalone">No items match the current document, state, or search filters.</p>`;
  }
  // One lookup pass for the whole list; each row reads its own path.
  const gitFiles = host.readyGitFiles();
  // The configured attribute NAMES, computed once per list render; the
  // empty default keeps the original 4-column row grid (no stray gap).
  const attributeKeys = doorstopShowAdditionalAttribute(result);
  // Roving tabindex (plan-view-tabs D6): the list is ONE tab stop — the
  // selected row, else the first row, carries tabindex=0 and every other row
  // -1. Arrow keys move the selection AND focus (see onItemListKeydown).
  const tabbableUid = items.some((item) => item.uid === host.selectedUid)
    ? host.selectedUid
    : items[0]?.uid;
  return html`
    <div
      class=${classMap({ "doorstop-items": true, "has-item-attrs": attributeKeys.length > 0 })}
      role="listbox"
      aria-label="Doorstop items"
      @keydown=${(event: Event) => onItemListKeydown(host, event as KeyboardEvent)}
    >
      ${repeat(items, (item) => item.uid, (item) => renderItemRow(host, item, gitFiles, attributeKeys, item.uid === tabbableUid))}
    </div>
  `;
}

export function renderItemRow(
  host: DoorstopPanelSectionsApi,
  item: ItemRecord,
  gitFiles: Map<string, DoorstopGitStatusFile> | undefined,
  attributeKeys: readonly string[],
  tabbable: boolean,
): TemplateResult {
  const selected = host.selectedUid === item.uid;
  const gitState = itemGitState(gitFiles?.get(item.path));
  const shownAttributes = shownAttributeRows(item, attributeKeys);
  // The item body renders as its own indented second row when `text` is one
  // of the configured names; raw (unquoted) prose, unlike the key: value
  // attribute pairs above. DELIBERATELY plain text, not Markdown (plan
  // plan-piweb-1-202611-1 §2.1): the row is a one-line list excerpt inside a
  // <button>, where block Markdown would break the row's structure and the
  // accessible name; the rendered document lives in the detail pane
  // (detail-pane.ts renderItemText).
  const textBody = attributeKeys.includes("text") ? itemTextRow(item) : undefined;
  // The per-row add/remove is pointer-only by design: the row IS a
  // <button>, so a nested <button> would be hoisted out by the HTML
  // parser. A <span> parses fine, but a role="button" that is not
  // keyboard-operable would violate the ARIA contract — and the
  // affordance is redundant with the keyboard-reachable detail-pane action
  // row's Stage/Unstage buttons (plus the Git view and the `s`/`u` row keys)
  // — so it is hidden from the accessibility tree (`aria-hidden`) and left as
  // a pointer shortcut. One span hosts BOTH directions: the minus (index/X
  // dirty) takes precedence over the plus (worktree/Y dirty) so a
  // `staged-changed` (`MM`) row shows the requested "I staged by mistake"
  // minus, and the detail pane's Stage button remains the keyboard path for
  // the plus half.
  const stageable = itemStageable(gitFiles?.get(item.path));
  const unstageable = itemUnstageable(gitFiles?.get(item.path));
  // The insert-into-prompt arrow follows the same pointer-only contract (it
  // is aria-hidden, no role, and stops propagation so the row keeps its
  // selection); unlike the git affordance it renders on clean rows too, so a
  // clean row can still send its UID to the prompt. It is gated on the panel
  // context because `insertPrompt` is a silent no-op without one (standalone /
  // unpaired panel) — an ungated arrow would be a dead affordance.
  return html`
    <button
      type="button"
      role="option"
      aria-selected=${selected ? "true" : "false"}
      tabindex=${tabbable ? "0" : "-1"}
      class=${classMap({ "doorstop-item-row": true, "is-selected": selected })}
      data-uid=${item.uid}
      @click=${() => { host.controller?.selectUid(item.uid); }}
    >
      <span class="doorstop-item-level">${item.level}</span>
      <code class="doorstop-item-uid">${item.uid}</code>
      <span class="doorstop-item-summary">${itemExcerpt(item)}</span>
      ${shownAttributes.length === 0
        ? nothing
        : html`<span class="doorstop-item-attrs">${shownAttributes.map((row) => `${row.key}: ${row.text}`).join(" · ")}</span>`}
      <span class="doorstop-item-chips">
        ${item.stateKeys
          // DEFAULT_STATE_KEY is the default; only surface "non-normative" in the list.
          .filter((key) => key !== DEFAULT_STATE_KEY)
          .map((key) => renderStateChip(key))}
        ${gitState === "clean" ? nothing : html`<span class=${`doorstop-chip doorstop-chip-${gitChipKind(gitState)}`}>${GIT_CHIP_LABELS[gitState]}</span>`}
        ${unstageable && host.runInProgress === undefined
          ? html`<span
              class="doorstop-item-add"
              aria-hidden="true"
              title=${`git reset ${item.path}`}
              @click=${(event: Event) => { event.stopPropagation(); host.unstageItem(item); }}
            >${gitUnstageIconSvg}</span>`
          : stageable && host.runInProgress === undefined
            ? html`<span
                class="doorstop-item-add"
                aria-hidden="true"
                title=${`git add ${item.path}`}
                @click=${(event: Event) => { event.stopPropagation(); host.stageItem(item); }}
              >${gitStageIconSvg}</span>`
            : nothing}
        ${host.context === undefined
          ? nothing
          : html`<span
              class="doorstop-item-insert"
              aria-hidden="true"
              title=${`Insert ${item.uid} into the prompt`}
              @click=${(event: Event) => { event.stopPropagation(); host.insertPrompt(item.uid); }}
            >${insertPromptIconSvg}</span>`}
      </span>
      ${textBody === undefined ? nothing : html`<span class="doorstop-item-text">${textBody}</span>`}
    </button>
  `;
}

/**
 * The item list's keyboard model (plan-view-tabs D6).
 *
 * ↑/↓/Home/End move the selection AND the focus together. The selection goes
 * through `controller.moveUid`, whose `uid` navigation write REPLACES the
 * current history entry — browsing a list one arrow at a time must not push one
 * back/forward entry per press (`selectUid` stays the click path, one pushed
 * entry per deliberate click). Focus is applied to the target row directly:
 * `repeat` is keyed by UID, so a re-render updates these very nodes instead of
 * replacing them and the focused element stays focused.
 *
 * `s`/`u` stage/unstage the FOCUSED row through the element's guarded
 * `stageItem`/`unstageItem` (both no-op while a run is in flight).
 *
 * Enter/Space need no handler: the rows stay native `<button>`s, so native
 * button activation keeps selecting the row. The rows' pointer-only git spans
 * and the insert-arrow stay as they are — the detail pane's action row and the
 * Git view are the keyboard-complete equivalents.
 */
export function onItemListKeydown(host: DoorstopPanelSectionsApi, event: KeyboardEvent): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const container = event.currentTarget;
  if (!(container instanceof HTMLElement)) return;
  const rows = [...container.querySelectorAll<HTMLElement>(".doorstop-item-row")];
  if (rows.length === 0) return;
  const focused = event.target instanceof HTMLElement
    ? event.target.closest<HTMLElement>(".doorstop-item-row")
    : null;
  const currentIndex = focused === null ? -1 : rows.indexOf(focused);

  if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
    event.preventDefault();
    const lastIndex = rows.length - 1;
    // With nothing focused (the container itself has focus — it is not
    // tabbable, so this is a defensive branch) the selected row is the origin.
    const origin = currentIndex === -1
      ? rows.findIndex((row) => row.getAttribute("aria-selected") === "true")
      : currentIndex;
    const base = origin === -1 ? 0 : origin;
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? lastIndex
        : event.key === "ArrowDown"
          ? Math.min(base + 1, lastIndex)
          : Math.max(base - 1, 0);
    const next = rows[nextIndex];
    if (next === undefined) return;
    next.focus();
    const uid = next.dataset["uid"];
    if (uid !== undefined) host.controller?.moveUid(uid);
    return;
  }

  // s/u act on the FOCUSED row only (a keydown bubbling from the container
  // itself has no row to stage).
  if (event.key !== "s" && event.key !== "u") return;
  if (focused === null) return;
  event.preventDefault();
  const uid = focused.dataset["uid"];
  if (uid === undefined) return;
  const item = host.result?.index.byUid.get(uid);
  if (item === undefined) return;
  if (event.key === "s") host.stageItem(item);
  else host.unstageItem(item);
}

export function renderStateChip(key: ItemStateKey): TemplateResult {  const kind = stateChipKind(key);
  return html`<span class=${`doorstop-chip doorstop-chip-${kind}`}>${STATE_CHIP_LABELS[key]}</span>`;
}

export function renderDiagnostics(host: DoorstopPanelSectionsApi, result: DoorstopWorkspaceResult): TemplateResult | typeof nothing {
  if (result.index.diagnostics.length === 0) return nothing;
  return html`
    <section class="doorstop-diagnostics" aria-label="Workspace diagnostics">
      ${result.index.diagnostics.map((diagnostic) => {
        const kind = diagnostic.severity === "error" ? "doorstop-error" : "doorstop-warning";
        return html`
          <div class=${`doorstop-diagnostic ${kind}`}>
            <span class="doorstop-severity">${diagnostic.severity}</span>
            <span class="doorstop-diagnostic-copy">
              ${diagnostic.path === undefined ? nothing : html`<code>${diagnostic.path}</code>`}
              ${diagnostic.message}
            </span>
          </div>
        `;
      })}
    </section>
  `;
}

export function renderFindingsView(host: DoorstopPanelSectionsApi, result: DoorstopWorkspaceResult): TemplateResult {
  const rows = findingsViewRows(result.index);
  const counts = findingsViewCounts(rows);
  return html`
    <section class="doorstop-findings-view" aria-label="Doorstop findings">
      <header class="doorstop-findings-head">
        <span class="doorstop-findings-counts" role="status" aria-label="Finding counts">${findingsCountText(counts)}</span>
        <span class="doorstop-findings-note doorstop-muted">${FINDINGS_PLUGIN_LOCAL_NOTE}</span>
      </header>
      ${rows.length === 0
        ? html`
            <section class="doorstop-empty">
              <p>${FINDINGS_EMPTY_MESSAGE}</p>
              <p class="doorstop-muted">${FINDINGS_EMPTY_HINT}</p>
            </section>
          `
        : html`<div class="doorstop-findings-list" role="list" aria-label="Validation findings">
            ${rows.map((row) => renderFindingRow(host, row, result.index))}
          </div>`}
    </section>
  `;
}

export function renderFindingRow(host: DoorstopPanelSectionsApi, row: FindingsViewRow, index: DoorstopIndex): TemplateResult {
  const kind =
    row.severity === "error" ? "doorstop-error" : row.severity === "warning" ? "doorstop-warning" : "doorstop-info";
  const uid = row.uid;
  const navigable = uid !== undefined && index.byUid.has(uid);
  // The path-only artefact link (plan-view-tabs D2, resolved open question 1):
  // a finding whose UID does not resolve but whose path appears in the READY,
  // UNTRUNCATED git status links to the Git view — its per-file list will
  // show the path. A finding with neither a resolvable UID nor a ready-status
  // path stays plain text (today's behavior), and a navigable UID row keeps
  // its uid link unchanged.
  const pathNavigable =
    !navigable && row.path !== undefined && host.readyGitFiles()?.has(row.path) === true;
  return html`
    <div class=${`doorstop-finding-row ${kind}`} role="listitem">
      <span class="doorstop-severity">${row.severity}</span>
      ${uid === undefined
        ? nothing
        : navigable
          ? html`<button type="button" class="doorstop-finding-uid" data-uid=${uid} title=${`Show ${uid} in the item list`} @click=${() => { selectFindingTarget(host, uid); }}><code>${uid}</code></button>`
          : html`<code class="doorstop-finding-uid">${uid}</code>`}
      ${row.path === undefined
        ? nothing
        : pathNavigable
          ? html`<button type="button" class="doorstop-finding-path-link" data-path=${row.path} title=${`Open ${row.path} in the Git view`} @click=${() => { selectFindingGitTarget(host); }}><code class="doorstop-finding-path">${row.path}</code></button>`
          : html`<code class="doorstop-finding-path">${row.path}</code>`}
      <span class="doorstop-finding-message">${row.message}</span>
    </div>
  `;
}

/** The path-only artefact link's navigation (plan-view-tabs D2): switch to
 *  the Git view — the per-file list shows the finding's path. Reuses
 *  {@link selectFindingTarget}'s idiom (controller-mediated deliberate
 *  navigation, no element-local view writes). */
export function selectFindingGitTarget(host: DoorstopPanelSectionsApi): void {
  host.controller?.setView("git");
}

export function selectFindingTarget(host: DoorstopPanelSectionsApi, uid: string): void {
  const controller = host.controller;
  if (controller === undefined) return;
  controller.selectDocument("");
  controller.setStateFilter(undefined);
  controller.setSearch("");
  controller.selectUid(uid);
  // plan-view-tabs D1: the view is controller state now — the deliberate
  // switch goes through setView (nav write + requestRender), not the
  // element-local @state of the pre-D1 toggle.
  controller.setView("items");
}

export function onStateFilterChange(host: DoorstopPanelSectionsApi, event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  host.controller?.setStateFilter(value === "" ? undefined : (value as ItemStateKey));
}

export function onSearchInput(host: DoorstopPanelSectionsApi, event: Event): void {
  host.controller?.setSearch((event.target as HTMLInputElement).value);
}
