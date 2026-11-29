/**
 * Section module for the Doorstop panel body element: Detail pane: the item
 * action row (review/clear/stage/link + the Ask-agent menu), item fields,
 * links, references and the baseline diff.
 *
 * Free render functions and handlers.  All state lives in the coordinator
 * (`../doorstop-panel-element.ts`), whose surface this module sees through the
 * narrow `DoorstopPanelSectionsApi` interface (type-only import, so the runtime
 * dependency stays one-way: coordinator -> sections).
 *
 * Plan-view-tabs D5 merged the former panel-level item-action palette into
 * this module: both surfaces are `selectedUid`-driven, so the actions render
 * with the detail head instead of in a separate bottom row. Plan
 * plan-panel-chrome-alignment's follow-up moved the palette INTO the head row
 * itself: uid/level/heading on the left, the palette right-bound at the row's
 * right edge. The moved code lives in the SAME module as its call site — no
 * section↔section runtime import.
 */

import { html, nothing, type TemplateResult } from "lit";
import { classMap } from "lit/directives/class-map.js";
import { keyed } from "lit/directives/keyed.js";
import { ref, type Ref } from "lit/directives/ref.js";
import { gitStageIconSvg, gitUnstageIconSvg, trashIconSvg } from "../doorstop-panel-icons.js";
import { composeReviewCommand, draftChildRequirementPrompt, explainItemPrompt, fixSuspectLinksPrompt, reviewReadinessPrompt } from "../doorstop-prompts.js";
import type { DoorstopPanelSectionsApi } from "../doorstop-panel-section-host.js";
import { type DoorstopIndex, type ItemRecord, type LinkRecord } from "../../doorstop-contract.js";
import { computeItemStamp, doorstopReferencePathFound } from "../../doorstop-state.js";
import type { DiffLine, ItemFieldDiff } from "../../doorstop-diff.js";
import { type DoorstopBaselineView } from "../doorstop-panel-controller.js";
import type { DoorstopWorkspaceResult } from "../doorstop-panel.js";
import { diffValueText, documentConfigFor, doorstopCommitAfterReview, firstChildDocumentPrefix, gitStatusFileFor, isMarkdownAttribute, itemStageable, itemUnstageable, isValidTargetUid, jsonishText, referenceListText, shortFingerprint, suspectParentItems } from "../doorstop-panel-view-model.js";

// Item text is Markdown: since pi-web 1.202611.1 the body renders through the
// host's `markdown-rendering@1` capability (plan plan-piweb-1-202611-1 §2.1;
// decision D1 and the host-floor consequence live in doorstop-markdown.ts).
// Extended attributes ride the same capability ONLY for the curated prose
// allowlist in `DOORSTOP_MARKDOWN_ATTRIBUTES` (currently `rationale`, matched
// case-insensitively) and only for string values — see plan
// plan-attribute-markdown decisions D2/D3 and the `renderAttribute` doc below.
// Everything ELSE in this pane stays plain: flags, chips, link rows,
// references, non-allowlisted extended attributes, findings and the item
// header are plugin-rendered escaped text, deliberately NOT run through the
// markdown renderer. The baseline diff is plain EVEN for an allowlisted
// attribute (plan D4): a review decision needs the exact before/after bytes.
export function renderDetail(host: DoorstopPanelSectionsApi, result: DoorstopWorkspaceResult): TemplateResult {
  const selectedUid = host.selectedUid;
  if (selectedUid === undefined) {
    return html`<p class="doorstop-muted doorstop-standalone">Select an item in the list to inspect its details.</p>`;
  }
  const item = result.index.byUid.get(selectedUid);
  // result is always assigned at the end of a load and the controller
  // clears dangling selections after every re-load, so a missing item
  // only means a selection that no longer exists — never a loading race.
  if (item === undefined) {
    return html`<p class="doorstop-muted doorstop-standalone">This item is no longer available — refresh the panel.</p>`;
  }
  const children = result.index.childrenByUid.get(item.uid) ?? [];
  const findings = result.index.findings.filter((finding) => finding.uid === item.uid);
  return html`
    <section class="doorstop-detail" aria-label="Item details">
      <div class="doorstop-detail-head">
        <code class="doorstop-detail-uid">${item.uid}</code>
        <span class="doorstop-level">level ${item.level}</span>
        ${item.header === undefined ? nothing : html`<h3>${item.header}</h3>`}
        ${renderItemActionRow(host, item, result.index)}
      </div>
      ${renderFlags(host, item)}
      <div class="doorstop-state-chip-row">
        ${item.stateKeys.map((key) => host.renderStateChip(key))}
      </div>
      <h4 class="doorstop-section-title">Text</h4>
      ${renderItemText(host, item)}
      ${renderChangesSinceReview(host, item)}
      <h4 class="doorstop-section-title">Parent links</h4>
      ${renderLinksOut(host, item, result.index)}
      <h4 class="doorstop-section-title">Child links</h4>
      ${renderLinksIn(host, item, result.index, children)}
      <h4 class="doorstop-section-title">References</h4>
      ${renderReferences(host, item, result.index)}
      ${Object.entries(item.attributes).length === 0
        ? nothing
        : html`
            <h4 class="doorstop-section-title">Extended attributes</h4>
            <dl class="doorstop-attributes">
              ${Object.entries(item.attributes).map(([key, value]) => renderAttribute(host, key, value))}
            </dl>
          `}
      <h4 class="doorstop-section-title">Findings</h4>
      ${findings.length === 0
        ? html`<p class="doorstop-muted">No local findings for this item.</p>`
        : html`<div class="doorstop-findings" aria-label="Findings for this item">
            ${findings.map((finding) => {
              const kind = finding.severity === "error" ? "doorstop-error" : finding.severity === "warning" ? "doorstop-warning" : "doorstop-info";
              return html`<div class=${`doorstop-finding ${kind}`}><span class="doorstop-finding-severity">${finding.severity}</span><span>${finding.message}</span></div>`;
            })}
          </div>`}
    </section>
  `;
}

/**
 * The item body — rendered Markdown since plan `plan-piweb-1-202611-1` §2.1.
 *
 * The host capability returns a Lit `TemplateResult` synchronously (the host
 * defers parsing until the node is visible); embedding it here is safe for the
 * same reason the panel already embeds host-provided `html` tags: a template
 * result is a structural object, not a binding to a particular lit runtime.
 * The host applies its DOCUMENT policy — raw source HTML is escaped, images are
 * omitted, links are limited to `http:`/`https:`/`mailto:` — so `item.text`
 * stays untrusted input end to end.
 *
 * `text` is the body WITHOUT the `header`: `parseDoorstopItem`'s
 * `deriveMarkdownBody` consumes the first level-1 heading of a markdown item
 * into `item.header`, which the detail head renders as plain text, so the
 * heading is never duplicated in the body.
 *
 * `truncated` is deliberately NOT passed: a truncated item read never reaches
 * the index (`applyItemRead` in doorstop-panel.ts skips it with a warning
 * diagnostic), so every `item.text` is complete within the plugin's read
 * bounds. `allowManualPreview` mirrors the bundled Files document preview — a
 * fence with a manual content renderer offers its Render button instead of
 * silently staying source.
 *
 * The fallback branch is the pre-§2.1 escaped-text rendering, kept so item
 * text never disappears: it covers a body element constructed without the host
 * renderer (tests) and the theoretical pre-`start()` render described in
 * doorstop-markdown.ts (decision D1).
 */
function renderItemText(host: DoorstopPanelSectionsApi, item: ItemRecord): TemplateResult {
  if (item.text === "") {
    return html`<p class="doorstop-text doorstop-text-empty">empty</p>`;
  }
  const renderer = host.markdownRenderer;
  const machineId = host.context?.machine.id;
  if (renderer === undefined || machineId === undefined) {
    return html`<p class="doorstop-text">${item.text}</p>`;
  }
  return html`<div class="doorstop-text doorstop-text-markdown">${renderer.render({
    machineId,
    text: item.text,
    allowManualPreview: true,
  })}</div>`;
}

/**
 * One extended-attribute row — plan `plan-attribute-markdown` §2.
 *
 * MARKDOWN branch (D2 allowlist, `isMarkdownAttribute`): the row uses the
 * stacked layout variant `.doorstop-attribute-markdown` and the value goes
 * through the SAME host request as the item body — current-context
 * `machineId`, `allowManualPreview: true`, never `truncated` (an attribute is
 * small and complete by construction). Reusing the shared
 * `.doorstop-text-markdown` prose class means the §2.1 rules (block margins,
 * code/pre, and the `9bc9cc9` `.table-scroll` fixes) apply here without a
 * single duplicated rule (D5).
 *
 * `value.trim()` is the D3 render decision: YAML block scalars usually end in
 * a newline, so a whitespace-only value renders the muted `empty` marker of
 * §2.1 and never calls the renderer. The trimmed text (never the raw padded
 * value) is what the renderer sees.
 *
 * FALLBACK: no `.markdownRenderer` / no `machineId` (a directly-constructed
 * element, or the pre-`start()` window described in doorstop-markdown.ts D1)
 * renders the trimmed source as escaped literal text — the `dd` keeps
 * `white-space: pre-wrap` for exactly this case, so line breaks survive and
 * the value never disappears.
 *
 * PLAIN branch: byte-for-byte the pre-plan markup — the two-column
 * `jsonishText` `<code>` row — for every non-allowlisted key and for every
 * non-string value of an allowlisted key (D3).
 *
 * The diff view deliberately does NOT call this (D4): `renderFieldChange`
 * keeps `diffValueText` so a review sees the exact before/after bytes.
 */
export function renderAttribute(host: DoorstopPanelSectionsApi, key: string, value: unknown): TemplateResult {
  if (!isMarkdownAttribute(key, value)) {
    return html`<div class="doorstop-attribute"><dt>${key}</dt><dd><code>${jsonishText(value)}</code></dd></div>`;
  }
  const text = value.trim();
  const renderer = host.markdownRenderer;
  const machineId = host.context?.machine.id;
  const body =
    text === ""
      ? html`<p class="doorstop-text doorstop-text-empty">empty</p>`
      : renderer === undefined || machineId === undefined
        ? text
        : html`<div class="doorstop-text-markdown">${renderer.render({ machineId, text, allowManualPreview: true })}</div>`;
  // Single line on purpose: inter-element whitespace would survive as a text
  // node, and the stacked `dd` is `white-space: pre-wrap` for the fallback.
  return html`<div class="doorstop-attribute doorstop-attribute-markdown"><dt>${key}</dt><dd>${body}</dd></div>`;
}

export function renderFlags(host: DoorstopPanelSectionsApi, item: ItemRecord): TemplateResult {
  return html`
    <div class="doorstop-flags" aria-label="Item flags">
      <span class=${classMap({ "doorstop-flag": true, "is-inactive": !item.active })}>
        ${item.active ? "active" : "inactive"}
      </span>
      <span class="doorstop-flag">${item.normative ? "normative" : "non-normative"}</span>
      <span class="doorstop-flag">${item.derived ? "derived" : "non-derived"}</span>
    </div>
  `;
}

/** `computeItemStamp(parent, config, false)` is exactly the
 *  link-record stamp the state chain compares against. */
export function renderLinksOut(host: DoorstopPanelSectionsApi, item: ItemRecord, index: DoorstopIndex): TemplateResult {
  if (item.links.length === 0) return html`<p class="doorstop-muted">No parent links.</p>`;
  return html`
    <div class="doorstop-links" aria-label="Parent links">
      ${item.links.map((link) => renderLinkOut(host, item, link, index))}
    </div>
  `;
}

export function renderLinkOut(host: DoorstopPanelSectionsApi, item: ItemRecord, link: LinkRecord, index: DoorstopIndex): TemplateResult {
  // The trash can is pointer-only by design: the known-target row IS a
  // <button>, so a nested <button> would be hoisted out by the HTML
  // parser. A <span> parses fine, but a role="button" that is not
  // keyboard-operable would violate the ARIA contract — and the keyboard path
  // is the item list's `s`/`u` keys plus the action row — so it is hidden from
  // the accessibility tree (`aria-hidden`) and left as a pointer shortcut.
  // `stopPropagation` is mandatory on the known-target row so the click does
  // not also navigate to the link target.
  const remove = html`
    <span
      class="doorstop-link-remove"
      aria-hidden="true"
      title=${`doorstop unlink ${item.uid} ${link.uid}`}
      @click=${(event: Event) => { event.stopPropagation(); unlinkLink(host, item, link.uid); }}
    >${trashIconSvg}</span>
  `;
  const target = index.byUid.get(link.uid);
  if (target === undefined) {
    return html`
      <div class="doorstop-link-row">
        <code>${link.uid}</code>
        <span class="doorstop-chip doorstop-chip-danger">unknown</span>
        <span class="doorstop-fingerprint">not in the index — ${link.fingerprint === null ? "no recorded fingerprint" : `recorded ${shortFingerprint(link.fingerprint)}`}</span>
        ${remove}
      </div>
    `;
  }
  const current = computeItemStamp(target, documentConfigFor(index, target), false);
  const suspect = link.fingerprint !== null && link.fingerprint !== current;
  return html`
    <button
      type="button"
      class="doorstop-link-row"
      data-uid=${link.uid}
      title=${`Open ${link.uid}`}
      @click=${() => { host.controller?.selectUid(link.uid); }}
    >
      <code>${link.uid}</code>
      <span class=${suspect ? "doorstop-chip doorstop-chip-danger" : "doorstop-chip doorstop-chip-ok"}>${suspect ? "suspect" : "ok"}</span>
      <span class="doorstop-fingerprint">recorded ${shortFingerprint(link.fingerprint)} · current ${shortFingerprint(current)}</span>
      ${remove}
    </button>
  `;
}

export function renderLinksIn(
  host: DoorstopPanelSectionsApi,
  item: ItemRecord,
  index: DoorstopIndex,
  children: readonly ItemRecord[],
): TemplateResult {
  if (children.length === 0) {
    return html`<p class="doorstop-muted">No child links.</p>`;
  }
  return html`
    <div class="doorstop-links" aria-label="Child links">
      ${children.map((child) =>
        html`<button type="button" class="doorstop-link-row" data-uid=${child.uid} title=${`Open ${child.uid}`} @click=${() => { host.controller?.selectUid(child.uid); }}>
          <code>${child.uid}</code>
          <span class="doorstop-muted">${child.level}</span>
        </button>`,
      )}
    </div>
  `;
}

export function renderReferences(host: DoorstopPanelSectionsApi, item: ItemRecord, index: DoorstopIndex): TemplateResult {
  // The RAW stored paths are shown (refRaw/referencesRaw when the
  // resolution is not a no-op): they are what the file says and what
  // `doorstop` matches (find_ref filename semantics) — a resolved form
  // could name a path that exists nowhere while the ref is perfectly
  // valid. Found/missing uses the same shared matcher as the
  // missing-reference chip.
  const paths: string[] = [];
  if (item.ref !== "") paths.push(item.refRaw ?? item.ref);
  const storedReferences = item.referencesRaw ?? item.references;
  if (storedReferences !== undefined) {
    for (const reference of storedReferences) paths.push(reference.path);
  }
  if (paths.length === 0) return html`<p class="doorstop-muted">No file references.</p>`;
  return html`
    <div class="doorstop-links" aria-label="File references">
      ${paths.map((path) => {
        const found = doorstopReferencePathFound(index.knownFilePaths, path);
        return html`
          <div class="doorstop-link-row">
            <code>${path}</code>
            ${found ? nothing : html`<span class="doorstop-chip doorstop-chip-danger">not found</span>`}
          </div>
        `;
      })}
    </div>
  `;
}

/**
 * The `<details>` is wrapped in `keyed(item.uid, …)` so a selection
 * switch RE-CREATES the node (fresh, collapsed, with a real `toggle` on
 * expand) instead of Lit reusing the old item's open node — a reused
 * node fires no `toggle`, which would strand the new item on
 * "Loading baseline…". {@link updated} covers the remaining reuse
 * hole (same item re-rendered after its cache key changed).
 */
export function renderChangesSinceReview(host: DoorstopPanelSectionsApi, item: ItemRecord): ReturnType<typeof keyed> | typeof nothing {
  if (!item.stateKeys.includes("unreviewed") || item.reviewed === null) return nothing;
  if (!host.backendActive()) return nothing;
  const view = host.controller?.baselineViewFor(item);
  return keyed(
    item.uid,
    html`
      <details class="doorstop-changes" @toggle=${(event: Event) => onChangesToggle(host, event)}>
        <summary class="doorstop-changes-summary">Changes since review</summary>
        ${view === undefined || view.state === "loading"
          ? html`<p class="doorstop-muted doorstop-changes-notice">Loading baseline…</p>`
          : renderBaselineView(host, view)}
      </details>
    `,
  );
}

export function renderBaselineView(host: DoorstopPanelSectionsApi, view: DoorstopBaselineView): TemplateResult {
  switch (view.state) {
    case "loading":
      return html`<p class="doorstop-muted doorstop-changes-notice">Loading baseline…</p>`;
    case "no-git":
      return html`<p class="doorstop-muted doorstop-changes-notice">No git history — previous version unavailable</p>`;
    case "no-match":
      return html`<p class="doorstop-muted doorstop-changes-notice">Could not locate the reviewed version (history may have been rewritten)</p>`;
    case "error":
      return html`<p class="doorstop-muted doorstop-changes-notice">Baseline unavailable — ${view.errorMessage ?? "request failed"}</p>`;
    case "ready": {
      const diff = view.diff;
      if (diff === undefined) return html`<p class="doorstop-muted doorstop-changes-notice">No changes found.</p>`;
      return renderBaselineDiff(host, view, diff);
    }
  }
}

export function renderBaselineDiff(host: DoorstopPanelSectionsApi, view: DoorstopBaselineView, diff: ItemFieldDiff): TemplateResult {
  return html`
    ${view.source === undefined
      ? nothing
      : html`<p class="doorstop-muted doorstop-changes-source">matched via ${view.source === "review-commit" ? "review commit" : "history walk"}</p>`}
    ${diff.text === undefined
      ? html`<p class="doorstop-muted doorstop-changes-notice">Text changed — too large to render a line diff.</p>`
      : html`<div class="doorstop-diff-lines" role="list" aria-label="Text changes since review">
          ${diff.text.map((line) => renderDiffLine(host, line))}
        </div>`}
    ${diff.ref === undefined ? nothing : renderFieldChange(host, "ref", diff.ref.before, diff.ref.after)}
    ${diff.references === undefined
      ? nothing
      : renderFieldChange(host,
          "references",
          referenceListText(diff.references.before),
          referenceListText(diff.references.after),
        )}
    ${diff.linksAdded.length === 0 && diff.linksRemoved.length === 0
      ? nothing
      : html`<div class="doorstop-field-change">
          <span class="doorstop-field-name">links</span>
          ${diff.linksAdded.map((uid) => html`<code class="doorstop-field-chip doorstop-field-chip-after">+ ${uid}</code>`)}
          ${diff.linksRemoved.map((uid) => html`<code class="doorstop-field-chip doorstop-field-chip-before">− ${uid}</code>`)}
        </div>`}
    ${diff.extended.map((change) => renderFieldChange(host, change.name, change.before, change.after))}
  `;
}

export function renderDiffLine(host: DoorstopPanelSectionsApi, line: DiffLine): TemplateResult {
  const mark = line.kind === "added" ? "+" : line.kind === "removed" ? "−" : "";
  return html`
    <div class=${`doorstop-diff-line is-${line.kind}`} role="listitem">
      <span class="doorstop-diff-mark">${mark}</span>
      <span class="doorstop-diff-text">${line.text === "" ? "\u00a0" : line.text}</span>
    </div>
  `;
}

export function renderFieldChange(host: DoorstopPanelSectionsApi, label: string, before: unknown, after: unknown): TemplateResult {
  return html`
    <div class="doorstop-field-change">
      <span class="doorstop-field-name">${label}</span>
      <code class="doorstop-field-chip doorstop-field-chip-before">${diffValueText(before)}</code>
      <span class="doorstop-field-arrow">→</span>
      <code class="doorstop-field-chip doorstop-field-chip-after">${diffValueText(after)}</code>
    </div>
  `;
}

export function onChangesToggle(host: DoorstopPanelSectionsApi, event: Event): void {
  const details = event.currentTarget;
  if (!(details instanceof HTMLDetailsElement) || !details.open) return;
  const item = host.selectedItem();
  if (item === undefined) return;
  void host.controller?.requestBaseline(item);
}

/** Unlink one parent from one item — the detail pane's index-sourced unlink
 *  (there is no free-text Unlink input: the target comes from `link.uid`).
 *  The guard mirrors {@link stageItem}: a run already in flight must never be
 *  overlapped. There is no `targetError` interaction: an index-sourced UID
 *  cannot fail the free-text validation, and `parseDoorstopRunRequest`
 *  re-validates server-side. */
export function unlinkLink(host: DoorstopPanelSectionsApi, item: ItemRecord, target: string): void {
  const controller = host.controller;
  // Deliberately redundant with the guard inside runDoorstop: keeping the
  // same early-out here as stageItem/unstageItem makes the in-flight
  // contract uniform across every detail-pane action.
  if (controller === undefined || controller.runInProgress !== undefined) return;
  host.runDoorstop({ op: "unlink", uid: item.uid, target }, `Doorstop: unlink ${item.uid}`);
}

// --- item action row (plan-view-tabs D5) --------------------------------------
//
// The former panel-level item-action palette, merged into the detail pane here.
// Every constraint it carried is unchanged: the palette's render gate survives
// implicitly (the detail pane only exists in the items view and only for a
// resolvable selection — its own empty states replace the old "Select an
// item…" placeholder), `askMenuOpen` is still reset on a selection change and
// still dismissed by the document-level outside click/Escape listeners, and
// `linkInputRef`/`targetError`/`doorstopCommitAfterReview` wiring is untouched.

/** The item's action row: Approve / Clear suspects / Stage / Unstage, the
 *  free-text Link input and the Ask-agent menu. Rendered under the detail
 *  head — the actions belong to the item that head names.
 *
 *  Plan plan-panel-chrome-alignment §3: the palette is the host's `.ui-toolbar`
 *  and the four primary actions are a single `.ui-toolbar-group` of
 *  `ui-button` controls, so they read like the bundled Git plugin's staging
 *  row (32px, gapless, shared hover/disabled states). The free-text Link group
 *  and the Ask-agent menu stay OUTSIDE the shared classes on purpose: they are
 *  plugin-specific controls and keep the hand-rolled input/button look — the
 *  `button:not(.ui-button)` reset guard in `styles/base.ts` is what makes that
 *  possible. */
export function renderItemActionRow(
  host: DoorstopPanelSectionsApi,
  item: ItemRecord,
  index: DoorstopIndex,
): TemplateResult {
  const suspects = suspectParentItems(item, index);
  return html`
    <div class="doorstop-action-palette ui-toolbar" role="group" aria-label="Item actions">
      ${renderActionRow(host, item, index, suspects)}
    </div>
  `;
}

export function renderActionRow(
  host: DoorstopPanelSectionsApi,
  item: ItemRecord,
  index: DoorstopIndex,
  suspects: readonly ItemRecord[],
): TemplateResult {
  const reviewed = item.stateKeys.includes("reviewed");
  const suspectUids = suspects.length > 0 ? suspects.map((parent) => parent.uid) : [];
  // ONE ready-check for both the buttons and their stageable/
  // unstageable predicates; `readyGitStatus` already owns the
  // paired/ready/untruncated gate, so the chip row and the action
  // buttons can never disagree.
  const gitStatus = host.readyGitStatus();
  const gitFile = gitStatus === undefined ? undefined : gitStatusFileFor(gitStatus, item.path);
  const stageable = itemStageable(gitFile);
  const unstageable = itemUnstageable(gitFile);
  return html`
    <div class="ui-toolbar-group doorstop-action-group">
      <button
        type="button"
        class="ui-button doorstop-review"
        ?disabled=${reviewed || host.runInProgress !== undefined}
        title=${reviewed
          ? `${item.uid} is already reviewed against its current fingerprint`
          : `Mark ${item.uid} reviewed`}
        @click=${() => { reviewItem(host, item); }}
      >Approve</button>
      <button
        type="button"
        class="ui-button doorstop-clear"
        ?disabled=${suspects.length === 0 || host.runInProgress !== undefined}
        title=${suspects.length === 0
          ? `No suspect links to clear`
          : `Re-record the parent fingerprints of ${item.uid}`}
        @click=${() => { clearSuspects(host, item, suspectUids); }}
      >Clear suspect links</button>
      ${gitStatus === undefined
        ? nothing
        : html`<button
            type="button"
            class="ui-button doorstop-item-stage"
            ?disabled=${host.runInProgress !== undefined || !stageable}
            title=${stageable
              ? `Stage ${item.path}`
              : `${item.uid} has no unstaged changes — commit next`}
            @click=${() => { host.stageItem(item); }}
          >${gitStageIconSvg}Stage</button>
          <button
            type="button"
            class="ui-button doorstop-item-unstage"
            ?disabled=${host.runInProgress !== undefined || !unstageable}
            title=${unstageable
              ? `Unstage ${item.path} (git reset)`
              : `${item.uid} has nothing staged`}
            @click=${() => { host.unstageItem(item); }}
          >${gitUnstageIconSvg}Unstage</button>`}
    </div>
    <div class="doorstop-op">
      <input
        type="text"
        class="doorstop-target-input"
        data-op="link"
        placeholder="parent UID"
        ${ref(host.linkInputRef)}
        @keydown=${(event: Event) => onTargetKeydown(host, event as KeyboardEvent)}
      />
      <button type="button" class="doorstop-link" title=${`doorstop link ${item.uid} <target>`} ?disabled=${host.runInProgress !== undefined} @click=${() => { runTargetOp(host, "link", host.linkInputRef, item); }}>Link</button>
    </div>
    ${host.targetError === undefined ? nothing : html`<span class="doorstop-op-error" role="alert">${host.targetError}</span>`}
    ${renderAskMenu(host, item, index, suspects)}
  `;
}

export function renderAskMenu(
  host: DoorstopPanelSectionsApi,
  item: ItemRecord,
  index: DoorstopIndex,
  suspects: readonly ItemRecord[],
): TemplateResult {
  const children = index.childrenByUid.get(item.uid) ?? [];
  const childPrefix = firstChildDocumentPrefix(index, item);
  return html`
    <div class="doorstop-menu">
      <button
        type="button"
        class="doorstop-menu-toggle"
        aria-expanded=${host.askMenuOpen ? "true" : "false"}
        @click=${() => onAskMenuToggle(host)}
      >Ask agent</button>
      ${host.askMenuOpen
        ? html`
            <div class="doorstop-menu-items" role="menu" aria-label="Ask the agent about ${item.uid}">
              <button type="button" role="menuitem" class="doorstop-menu-item doorstop-explain" @click=${() => { host.insertPrompt(explainItemPrompt(item)); }}>Explain</button>
              <button
                type="button"
                role="menuitem"
                class="doorstop-menu-item doorstop-fix-suspects"
                ?disabled=${suspects.length === 0}
                title=${suspects.length === 0 ? "No suspect links — nothing to fix" : `Fix the suspect links of ${item.uid}`}
                @click=${() => { host.insertPrompt(fixSuspectLinksPrompt(item, suspects)); }}
              >Fix suspect links</button>
              <button
                type="button"
                role="menuitem"
                class="doorstop-menu-item doorstop-draft-child"
                ?disabled=${childPrefix === undefined}
                title=${childPrefix === undefined ? "No child document to add to" : `Draft a child item in the ${childPrefix} document`}
                @click=${() => {
                  if (childPrefix !== undefined) host.insertPrompt(draftChildRequirementPrompt(item, childPrefix));
                }}
              >Draft child requirement</button>
              <button type="button" role="menuitem" class="doorstop-menu-item doorstop-review-readiness" @click=${() => { host.insertPrompt(reviewReadinessPrompt(item, children)); }}>Review readiness</button>
              <button
                type="button"
                role="menuitem"
                class="doorstop-menu-item doorstop-start-review-session"
                title=${`Start an independent review session for ${item.uid} (inserts /opendoor-review)`}
                @click=${() => { insertReviewCommand(host, item); }}
              >Start review session</button>
            </div>
          `
        : nothing}
    </div>
  `;
}

/**
 * Start review session (relay `opendoor-dispatch-redesign` design §2.1/§3):
 * compose the `/opendoor-review <uid>` insert and hand it to the shared
 * composer-insert path, then commit the status bar's ask-run record so the
 * bar reports the insert in the SAME run-outcome area every other panel
 * action uses. The peer `doorstop.ask-agent` operation no longer exists, so
 * there is no navigation and no `targetError` write on this path; the spawned
 * conversation announces itself (and its session-row label) through the
 * host's `session.created` event.
 *
 * The `context === undefined` guard mirrors {@link DoorstopPanelSectionsApi.insertPrompt}'s
 * own no-op guard: a handler with no prompt editor must not claim a run that
 * never happened (and the entry is not hidden without a paired backend — the
 * composer-insert entries are the unchanged fallback).
 */
export function insertReviewCommand(host: DoorstopPanelSectionsApi, item: ItemRecord): void {
  if (host.context === undefined) return;
  host.insertPrompt(composeReviewCommand(item));
  host.controller?.commitAskReview(item.uid);
}

export function reviewItem(host: DoorstopPanelSectionsApi, item: ItemRecord): void {
  // The commit flag is OMITTED under the default (optional-field
  // idiom) so old servers and in-flight requests across a mixed-version
  // reload window parse the request fine.
  const commit = doorstopCommitAfterReview(host.result);
  host.runDoorstop(
    commit ? { op: "review", uid: item.uid, commit: true } : { op: "review", uid: item.uid },
    `Doorstop: review ${item.uid}`,
  );
}

export function clearSuspects(host: DoorstopPanelSectionsApi, item: ItemRecord, suspectUids: readonly string[]): void {
  if (suspectUids.length === 0) return;
  host.runDoorstop({ op: "clear", uid: item.uid, parents: suspectUids }, "Doorstop: clear suspect links");
}

export function runTargetOp(host: DoorstopPanelSectionsApi, op: "link", inputRef: Ref<HTMLInputElement>, item: ItemRecord): void {
  const input = inputRef.value;
  const target = input?.value.trim() ?? "";
  // An unvalidated free-text target could smuggle shell syntax into
  // `doorstop link ${item.uid} ${target}`.
  if (target === "") {
    host.targetError = `Enter a link target UID (e.g. ${item.documentPrefix}0001)`;
    input?.focus();
    return;
  }
  if (!isValidTargetUid(target)) {
    host.targetError = `Invalid link target "${target}" — expected a Doorstop UID like ${item.documentPrefix}0001 (no spaces, quotes, or special characters)`;
    input?.focus();
    return;
  }
  host.targetError = undefined;
  if (input !== undefined) input.value = "";
  host.runDoorstop({ op, uid: item.uid, target }, `Doorstop: ${op} ${item.uid}`);
}

export function onTargetKeydown(host: DoorstopPanelSectionsApi, event: KeyboardEvent): void {
  const input = event.target as HTMLInputElement;
  // The action row has exactly one free-text target input (Link);
  // {@link unlinkLink} sources its UID from the index instead of an input.
  if (input.getAttribute("data-op") !== "link") return;
  if (event.key === "Enter") {
    event.preventDefault();
    const item = host.selectedItem();
    if (item !== undefined) runTargetOp(host, "link", host.linkInputRef, item);
  } else if (event.key === "Escape") {
    input.value = "";
  }
}

export function onAskMenuToggle(host: DoorstopPanelSectionsApi): void {
  host.askMenuOpen = !host.askMenuOpen;
}
