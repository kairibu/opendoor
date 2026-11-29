import { css } from "lit";

/** Project-actions (region 1) styles: the toolbar, the document/state/search
 *  filters row, the project-scoped git strip + commit controls and the
 *  Items/Findings view toggle.
 *
 * Plan plan-panel-chrome-alignment §2: the toolbar/tab-strip chrome now comes
 * from the host's shared UI bundle (`.ui-toolbar`, `.ui-toolbar-group`,
 * `button.ui-button`), which this shadow root registers for in
 * doorstop-styles.ts. Following the bundled Git plugin's local-delta approach
 * (`pi-web-plugins/git/browser/git-panel.ts`), this fragment keeps ONLY the
 * deltas Git also keeps: the muted 12px heading, the right-aligned trailing
 * group, the single-line controls and the selected-tab colours. The shared
 * bundle supplies the flex row, the gapless 32px control sizing, the
 * separators, the bottom rule and the hover states — restating them here would
 * both duplicate the host and fight it in cascade order. The tab strip is
 * right-bound: it owns the toolbar's single auto margin, so title stays left
 * and tabs + trailing chips/Refresh group hug the right edge. */
export const projectActionsStyles = css`
        /* --- project actions (region 1) --- */
        .doorstop-project-actions {
          flex: 0 0 auto;
          font-size: 12px;
          color: var(--pi-muted);
          overflow-x: auto;
        }

        /* --- list filters (above the item list, inside the viewer) --- */
        .doorstop-list-filters {
          flex: 0 0 auto;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          padding: 6px 8px;
          border-bottom: 1px solid var(--pi-border-muted);
        }

        .doorstop-title {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          /* Matches git-panel.ts's ".git-toolbar > strong": the heading inherits
             the toolbar's muted 12px (set on the section above) and only adds
             its own inset and weight. */
          padding-inline: 10px;
          font-weight: 500;
        }

        /* The door icon is authored at 16px (doorstop-panel-icons.ts); at the
           toolbar's 12px type size it would dominate the heading, so it is
           scaled to the small-control size here rather than changing the shared
           icon used elsewhere. */
        .doorstop-title svg {
          width: 14px;
          height: 14px;
        }

        .doorstop-docs {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 5px;
        }

        .doorstop-doc-chip {
          border-radius: 999px;
          padding: 2px 9px;
          font-size: 13px;
        }

        .doorstop-doc-chip.is-selected {
          border-color: var(--pi-accent);
          background: var(--pi-selection-bg);
          color: var(--pi-accent);
        }

        .doorstop-doc-arrow {
          color: var(--pi-muted);
          font-size: 12px;
        }

        .doorstop-doc-count {
          color: var(--pi-muted);
          font-size: 12px;
        }

        .doorstop-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex: 0 0 auto;
        }

        .doorstop-dot-ok {
          background: var(--pi-success);
        }

        .doorstop-dot-unreviewed {
          background: var(--pi-warning);
        }

        .doorstop-dot-suspect {
          background: var(--pi-danger);
        }

        /* --- the right-bound tab strip --- */
        .doorstop-project-actions .doorstop-view-toggle {
          /* The strip owns the toolbar's ONLY auto margin, so it is pulled to
             the toolbar's right edge and the trailing chips/Refresh group
             follows it flush (no gap-splitting second auto margin). Mirrors
             Git, where the tab-like controls sit in the right-aligned
             trailing group. The extra ancestor keeps the specificity above
             the shared bundle regardless of sheet order. */
          margin-inline-start: auto;
        }

        .doorstop-project-actions .doorstop-toolbar-actions {
          /* Git's ".git-toolbar-actions" delta, minus the auto margin: the
             right-bound tab strip above now pulls the whole cluster to the
             right edge, and this group simply follows it. The local gap is
             the one deliberate difference: this group mixes the stale/git-status
             CHIPS (plain doorstop-* pills, not ui-buttons) with the icon-only
             Refresh button, and the shared ".ui-toolbar-group { gap: 0 }"
             would butt the pills flush against each other. The extra
             ".doorstop-project-actions" ancestor raises the specificity above
             the shared rule so the local gap wins regardless of sheet order. */
          align-items: center;
          gap: 6px;
        }

        .doorstop-stale {
          border: 1px solid var(--pi-warning-border);
          border-radius: 999px;
          color: var(--pi-warning);
          padding: 1px 8px;
          font-size: 12px;
          /* A chip, not a control: it keeps the plugin's own pill styling (no
             ui-button), so it needs its own vertical centring in the 32px
             shared toolbar row. */
          align-self: center;
        }

        /* --- project-scoped git actions (plan-add-git-actions Phase D step 17) --- */
        .doorstop-git-status {
          /* The muted chip row: single line, ellipsis overflow at the row's
             own cap (the toolbar row scrolls, so the chip never squeezes the
             title). The strip is a button — click re-fetches. text-overflow
             lives on the inner .doorstop-git-status-text span, NOT here: it
             only applies to BLOCK containers, and the button is inline-flex
             (the anonymous text flex item would hard-clip at the 240px cap
             with no ellipsis). This rule keeps overflow: hidden as the clip
             fallback and the chip's pill. It deliberately carries no
             "ui-button" class: this is a navigation/status pill, so it keeps
             the plugin's rounded chip look inside the shared toolbar. */
          display: inline-flex;
          align-items: center;
          align-self: center;
          max-width: 240px;
          overflow: hidden;
          white-space: nowrap;
          border: 1px solid var(--pi-border-muted);
          border-radius: 999px;
          background: transparent;
          color: var(--pi-muted);
          padding: 2px 9px;
          font-size: 12px;
        }

        .doorstop-git-status-text {
          /* The ellipsis clip for the chip's text (see the parent rule): a
             BLOCK element inside the inline-flex button, with min-width: 0
             so it may shrink below its content width (the flexbox default
             min-width: auto would defeat the ellipsis — a flex item never
             overflow-clips below its content). */
          display: block;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .doorstop-git-status:hover:not(:disabled) {
          background: var(--pi-selection-bg);
        }

        .doorstop-git-status-error {
          border-color: var(--pi-danger);
          color: var(--pi-danger);
        }

        .doorstop-git-commit {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }

        .doorstop-git-commit-input {
          /* Sized beside the existing toolbar buttons (the target inputs'
             width idiom) — wide enough for a real commit message, still
             one row in the toolbar. */
          width: 170px;
        }

        /* Git's ".git-toolbar .ui-button { white-space: nowrap }" delta
           (git-panel.ts): the toolbar scrolls horizontally (overflow-x: auto
           on the section above) instead of wrapping, so a narrow panel must
           not break e.g. "Doorstop" + its badge onto two lines inside a 32px
           control. */
        .doorstop-project-actions .ui-button {
          white-space: nowrap;
        }

        /* --- Items / Git / Run / Findings tab strip (spec §7.2) ---
           The chrome comes from the shared bundle: the strip is a
           ".ui-toolbar-group", each tab is "button.ui-button" (32px, gapless,
           separators supplied by the host). Only the local delta remains:
           the selected state (Git's surface-hover colours) and the
           badges/dots below. No border, radius, padding or font-size rules
           here — those would override the host's controls.

           Keyed on the ".selected" CLASS, not on aria-pressed: the host bundle
           styles both identically, but these tabs carry role="tab", where
           aria-pressed is not an allowed state (aria-selected is the tab's own
           contract). Same 0,3,0 specificity as Git's rule, so it still beats
           the bundle's 0,2,0. */
        .doorstop-project-actions .ui-button.selected {
          background: var(--pi-surface-hover);
          color: var(--pi-text);
        }

        /* --- informed tab badges/dots (plan-view-tabs D2) --- */
        .doorstop-view-tab-badge {
          min-width: 16px;
          padding: 0 5px;
          border-radius: 999px;
          background: var(--pi-selection-bg);
          color: var(--pi-muted);
          font-size: 11px;
          line-height: 16px;
          text-align: center;
        }

        .doorstop-view-tab-badge-danger {
          background: var(--pi-danger);
          color: var(--pi-bg);
        }

        .doorstop-view-tab-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex: 0 0 auto;
        }

        .doorstop-view-tab-dot-muted {
          background: var(--pi-border);
        }

        .doorstop-view-tab-dot-ok {
          background: var(--pi-success);
        }

        .doorstop-view-tab-dot-failed,
        .doorstop-view-tab-dot-error {
          background: var(--pi-danger);
        }

        .doorstop-view-tab-dot-killed {
          background: var(--pi-warning);
        }
`;
