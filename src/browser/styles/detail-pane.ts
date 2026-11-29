import { css } from "lit";

/** Detail-pane (region 3) styles: the item action row, fields, flags, links,
 *  references, extended attributes, per-item findings and the
 *  changes-since-review diff. */
export const detailPaneStyles = css`
        /* --- detail pane (region 3) --- */
        .doorstop-detail {
          padding: 12px;
          display: grid;
          gap: 10px;
          align-content: start;
        }

        .doorstop-detail-head {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          gap: 8px;
          /* Horizontal divider between the item heading and the action
             palette. Bleed through the detail pane's 12px horizontal padding
             so the rule spans the full pane width and meets the chat divider,
             matching the palette's bottom rule below. */
          padding-bottom: 10px;
          border-bottom: 1px solid var(--pi-border-muted);
          margin-inline: -12px;
          padding-inline: 12px;
        }

        .doorstop-detail-head h3 {
          margin: 0;
          font-size: 16px;
          min-width: 0;
          overflow-wrap: anywhere;
        }

        /* --- item action row (plan-view-tabs D5: the merged palette) ---
           Under the detail head, above the item body: the host's shared
           toolbar (plan plan-panel-chrome-alignment §3). ".ui-toolbar" supplies
           the flex row, the 32px control sizing and the closing bottom rule.
           Local rules below only bleed that rule to the pane edges and close
           the grid gaps around the head/palette band — no local display, gap
           or overflow rule, which would fight the host's control box or clip
           the Ask-agent dropdown that hangs out of the row. The four primary
           actions are a ".ui-toolbar-group" of "ui-button" controls; the Link
           input and the Ask-agent menu stay outside the group and keep this
           plugin's own control styling, with their own spacing because the
           shared group is gapless. */

        .doorstop-detail .doorstop-action-palette {
          /* Right-align the whole action set (Approve/Clear/Stage/Unstage,
             Link and Ask) inside the full-width palette row. The row itself
             still spans the pane so both horizontal rules meet the chat
             divider; only the controls move to the right edge. */
          justify-content: flex-end;
          /* Bleed through the pane's horizontal padding so the shared
             toolbar's closing bottom rule runs the FULL width of the pane
             and meets the chat divider at the right edge. The negative top
             margin closes the grid gap above the palette (grid gaps do not
             collapse), so the band reads head-rule → palette → palette-rule
             with no interruption. */
          margin: -10px -12px 0;
        }
        .doorstop-detail .doorstop-action-palette + * {
          /* Close the grid gap AFTER the palette for the same reason. */
          margin-top: -10px;
        }

        .doorstop-op {
          display: inline-flex;
          align-items: center;
          align-self: center;
          gap: 4px;
          /* Separated from the shared action group: the Link group is not part
             of the host's gapless control group. */
          margin-inline-start: 8px;
        }

        .doorstop-target-input {
          width: 110px;
        }

        .doorstop-op-error {
          align-self: center;
          color: var(--pi-danger);
          font-size: 13px;
        }

        .doorstop-menu {
          position: relative;
          align-self: center;
          margin-inline-start: 8px;
        }

        /* The menu now hangs under the detail head (the row sits at the TOP of
           the detail pane since D5), so it drops DOWN — opening upward would
           clip it against the panel head. */
        .doorstop-menu-items {
          position: absolute;
          left: 0;
          top: calc(100% + 4px);
          z-index: 3;
          min-width: 180px;
          display: grid;
          gap: 2px;
          padding: 4px;
          border: 1px solid var(--pi-border);
          border-radius: 7px;
          background: var(--pi-surface);
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
        }

        .doorstop-menu-item {
          border: 0;
          border-radius: 5px;
          background: transparent;
          text-align: left;
          padding: 5px 8px;
        }

        .doorstop-menu-item:hover:not(:disabled) {
          background: var(--pi-selection-bg);
        }

        .doorstop-level {
          color: var(--pi-muted);
          font-size: 13px;
        }

        .doorstop-flags {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .doorstop-flag {
          border: 1px solid var(--pi-border-muted);
          border-radius: 999px;
          color: var(--pi-muted);
          padding: 0 7px;
          font-size: 12px;
        }

        .doorstop-flag.is-inactive {
          border-color: var(--pi-danger);
          color: var(--pi-danger);
        }

        .doorstop-state-chip-row {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
        }

        /* --- changes since review (Phase D step 14) --- */
        .doorstop-changes {
          border: 1px solid var(--pi-border-muted);
          border-radius: 7px;
          padding: 6px 10px;
        }

        .doorstop-changes-summary {
          color: var(--pi-muted);
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          cursor: pointer;
          user-select: none;
        }

        .doorstop-changes-summary::-webkit-details-marker {
          color: var(--pi-muted);
        }

        .doorstop-changes-notice {
          margin: 6px 0 0;
          font-size: 13px;
        }

        .doorstop-changes-source {
          margin: 6px 0 4px;
          font-size: 12px;
        }

        .doorstop-diff-lines {
          display: grid;
          max-height: 180px;
          overflow: auto;
          border: 1px solid var(--pi-border-muted);
          border-radius: 6px;
          margin: 6px 0 8px;
        }

        .doorstop-diff-line {
          display: flex;
          gap: 7px;
          border-bottom: 1px solid var(--pi-border-muted);
          padding: 1px 7px;
          font-family: var(--pi-monospace-family, monospace);
          font-size: 12px;
        }

        .doorstop-diff-line:last-child {
          border-bottom: 0;
        }

        .doorstop-diff-line.is-added {
          background: color-mix(in srgb, var(--pi-success) 9%, transparent);
        }

        .doorstop-diff-line.is-removed {
          background: color-mix(in srgb, var(--pi-danger) 9%, transparent);
        }

        .doorstop-diff-mark {
          flex: 0 0 auto;
          width: 1em;
          text-align: center;
          user-select: none;
        }

        .doorstop-diff-line.is-added .doorstop-diff-mark {
          color: var(--pi-success);
        }

        .doorstop-diff-line.is-removed .doorstop-diff-mark {
          color: var(--pi-danger);
        }

        .doorstop-diff-line.is-same .doorstop-diff-mark {
          color: var(--pi-muted);
        }

        .doorstop-diff-text {
          min-width: 0;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .doorstop-field-change {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          gap: 6px;
          border-top: 1px solid var(--pi-border-muted);
          padding: 5px 0 0;
          margin-top: 5px;
        }

        .doorstop-field-name {
          color: var(--pi-muted);
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }

        .doorstop-field-chip {
          border-radius: 5px;
          border: 1px solid var(--pi-border-muted);
          font-size: 13px;
          padding: 1px 6px;
          overflow-wrap: anywhere;
        }

        .doorstop-field-chip-before {
          border-color: var(--pi-danger);
          color: var(--pi-danger);
          background: color-mix(in srgb, var(--pi-danger) 9%, transparent);
        }

        .doorstop-field-chip-after {
          border-color: var(--pi-success-border);
          color: var(--pi-success);
          background: color-mix(in srgb, var(--pi-success) 9%, transparent);
        }

        .doorstop-field-arrow {
          color: var(--pi-muted);
        }

        .doorstop-section-title {
          color: var(--pi-muted);
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          margin: 0;
        }

        .doorstop-text {
          border: 1px solid var(--pi-border-muted);
          border-radius: 7px;
          background: var(--pi-surface);
          padding: 8px 10px;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          margin: 0;
        }

        .doorstop-text.doorstop-text-empty {
          color: var(--pi-muted);
          font-style: italic;
        }

        /* Plan §2.1: the item body is host-rendered Markdown. The host renderer
         * mounts its nodes in THIS shadow root (the host's
         * pi-web-content-rendering-boundary element deliberately has no shadow
         * root of its own — createRenderRoot returns the element), so the prose
         * rules below reach them. The plain-text pre-wrap on .doorstop-text is
         * not appropriate inside Markdown blocks; the boundary's own source
         * fallback sets its own pre-wrap inline.
         *
         * This element does NOT inherit host typography: the boundary only
         * avoids adding a shadow root, it does not import host theme CSS into
         * ours, so every rule the document needs is restated here. */
        .doorstop-text-markdown {
          white-space: normal;
        }

        /* Edge trimming must reach the BLOCKS, not the wrappers: the boundary
         * element (display: contents) and its .content-rendering-body wrapper
         * sit between this element and the rendered blocks, so a direct-child
         * (> :first-child) selector only ever matched the boundary itself. No
         * matching :last-child rule: the body keeps the source-fallback span
         * AFTER the content wrapper, so the last block is never a last-child;
         * its trailing 8px margin is invisible inside the bordered box. */
        .doorstop-text-markdown :is(p, ul, ol, pre, blockquote, .table-scroll, h1, h2, h3, h4, h5, h6):first-child {
          margin-top: 0;
        }

        .doorstop-text-markdown :is(p, ul, ol, blockquote, .table-scroll) {
          margin: 0 0 8px;
        }

        .doorstop-text-markdown :is(ul, ol) {
          padding-left: 20px;
        }

        .doorstop-text-markdown :is(h1, h2, h3, h4, h5, h6) {
          margin: 12px 0 6px;
          font-size: 14px;
          font-weight: 600;
        }

        .doorstop-text-markdown code {
          border: 1px solid var(--pi-border-muted);
          border-radius: 4px;
          background: var(--pi-bg);
          padding: 0 3px;
          font-size: 12px;
        }

        .doorstop-text-markdown pre {
          border: 1px solid var(--pi-border-muted);
          border-radius: 6px;
          padding: 8px;
          overflow-x: auto;
        }

        .doorstop-text-markdown pre code {
          border: 0;
          background: transparent;
          padding: 0;
        }

        .doorstop-text-markdown blockquote {
          border-left: 3px solid var(--pi-border-muted);
          padding-left: 8px;
          color: var(--pi-muted);
        }

        /* The host wraps every table in a div.table-scroll role=region
         * tabindex=0 and styles it ONLY from host theme CSS
         * (pi-web base/formattedText.css), which does not reach this
         * unregistered shadow root. Without these two rules a wide table is
         * clipped by the pane and its focusable region is unusable, so the
         * panel restates the host's rules (pi-web 1.202611.1).
         *
         * overflow-wrap: normal undoes the anywhere inherited from
         * .doorstop-text: harmless (host-identical) in prose, but inside table
         * cells it would let every column collapse to min-content instead of
         * making the table overflow into its scroll region. */
        .doorstop-text-markdown .table-scroll {
          max-width: 100%;
          overflow-x: auto;
          overflow-y: hidden;
          overflow-wrap: normal;
        }

        .doorstop-text-markdown .table-scroll:focus-visible {
          outline: 1px solid var(--pi-accent);
          outline-offset: 2px;
        }

        .doorstop-text-markdown table {
          border-collapse: collapse;
          margin: 0;
        }

        .doorstop-text-markdown :is(th, td) {
          border: 1px solid var(--pi-border-muted);
          padding: 2px 6px;
          text-align: left;
        }

        .doorstop-links {
          display: grid;
          gap: 4px;
        }

        .doorstop-link-row {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          gap: 7px;
          width: 100%;
          border: 0;
          border-radius: 5px;
          background: transparent;
          text-align: left;
          padding: 3px 6px;
        }

        .doorstop-link-row:hover {
          background: var(--pi-selection-bg);
        }

        /* The per-link trash can (pointer-only, see {@link renderLinkOut}):
           right-aligned in the flex row, mirroring .doorstop-item-add. */
        .doorstop-link-remove {
          display: inline-flex;
          align-items: center;
          align-self: center;
          flex: 0 0 auto;
          margin-left: auto;
          color: var(--pi-muted);
          cursor: pointer;
        }

        .doorstop-link-remove:hover {
          color: var(--pi-text);
        }

        .doorstop-fingerprint {
          color: var(--pi-muted);
          font-size: 12px;
          /* The link row wraps, which could push the trash can onto a second
             line on narrow panes. Let the fingerprint shrink and ellipsize
             instead (min-width: 0 lifts the flex min-content floor). */
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .doorstop-attributes {
          margin: 0;
          display: grid;
          gap: 5px;
        }

        .doorstop-attribute {
          display: grid;
          grid-template-columns: max-content minmax(0, 1fr);
          gap: 10px;
          align-items: baseline;
        }

        .doorstop-attribute dt {
          color: var(--pi-muted);
          font-size: 13px;
        }

        .doorstop-attribute dd {
          margin: 0;
          min-width: 0;
          overflow-wrap: anywhere;
        }

        /* Plan plan-attribute-markdown D5: an allowlisted prose attribute
         * (initially "rationale") is host-rendered Markdown, so its row uses a
         * STACKED variant — the label above a full-width block — instead of
         * the two-column key|value grid sized for single-line <code> values.
         * The dt keeps the existing small muted label rule above.
         *
         * Nothing here restates the §2.1 prose rules: the rendered container
         * carries the shared .doorstop-text-markdown class, so block
         * margins, code/pre, blockquote and the 9bc9cc9 .table-scroll fixes
         * apply automatically. */
        .doorstop-attribute.doorstop-attribute-markdown {
          grid-template-columns: minmax(0, 1fr);
          gap: 3px;
        }

        /* The escaped-text fallback (no host renderer) is prose too: keep its
         * line breaks. This only reaches the fallback — the markdown container
         * inside resets white-space to normal (.doorstop-text-markdown). */
        .doorstop-attribute-markdown dd {
          white-space: pre-wrap;
        }

        .doorstop-findings {
          display: grid;
          gap: 4px;
        }

        .doorstop-finding {
          display: flex;
          align-items: baseline;
          gap: 6px;
          border-radius: 6px;
          padding: 3px 6px;
        }

        .doorstop-finding.doorstop-error {
          border: 1px solid var(--pi-danger);
          background: color-mix(in srgb, var(--pi-danger) 9%, transparent);
          color: var(--pi-danger);
        }

        .doorstop-finding.doorstop-warning {
          border: 1px solid var(--pi-warning-border);
          background: color-mix(in srgb, var(--pi-warning) 9%, transparent);
          color: var(--pi-warning);
        }

        .doorstop-finding.doorstop-info {
          border: 1px solid var(--pi-border-muted);
          color: var(--pi-muted);
        }

        .doorstop-finding-severity {
          flex: 0 0 auto;
          /* Strict parity: pi-web keeps compact chips at 11px. */
          font-size: 11px;
          font-weight: 600;
        }
`;
