import { css } from "lit";

/** Status-bar (region 5) styles: the one-line summary row, its badge/meta and
 *  the detail link. The shared last-run BODY styles live here too — the Run and
 *  Git views render `renderStatusBarBody` inside their own wrappers. */
export const statusBarStyles = css`
        /* --- status bar (region 5), sized to the host center status bar --- */
        .doorstop-status-bar {
          flex: 0 0 auto;
          display: flex;
          min-width: 0;
          border-top: 1px solid var(--pi-border);
          background: var(--pi-bg);
          color: var(--pi-muted);
          font: 13px system-ui, sans-serif;
        }

        .doorstop-status-bar-row {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
          padding: 7px 12px;
          overflow: hidden;
          white-space: nowrap;
        }

        /* The last-run output body — no card chrome. It has no render site in
           the bar (summary only): the Run and Git view wrappers give it the
           room, and it sizes to its content there. */
        .doorstop-last-run {
          padding: 8px 12px 10px;
          border-top: 1px solid var(--pi-border-muted);
        }

        .doorstop-last-run-commit {
          margin: 0 0 6px;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .doorstop-last-run-status {
          flex: 0 0 auto; /* the badge label keeps its full width */
          border-radius: 999px;
          padding: 0 7px;
          /* Strict parity: pi-web keeps compact chips at 11px. */
          font-size: 11px;
          white-space: nowrap;
        }

        .doorstop-last-run-status.is-ok {
          border: 1px solid var(--pi-success-border);
          color: var(--pi-success);
        }

        .doorstop-last-run-status.is-failed,
        .doorstop-last-run-status.is-error {
          border: 1px solid var(--pi-danger);
          color: var(--pi-danger);
        }

        .doorstop-last-run-status.is-killed {
          border: 1px solid var(--pi-warning);
          color: var(--pi-warning);
        }

        .doorstop-last-run-meta {
          /* Fills the row's leftover width, so the ellipsis only kicks in
             where space actually runs out — the run title never collapses to
             nothing while the badge/link pair stays fixed. */
          flex: 1 1 auto;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--pi-muted);
          font-size: 13px;
        }

        /* Navigation-only affordance (the toolbar git chip's idiom): the run's
           detail lives in the Run / Git view, so the bar just points there. */
        .doorstop-last-run-detail-link {
          flex: 0 0 auto;
          /* Buttons do not inherit font; match the bar's 13px system-ui. */
          font: inherit;
          color: var(--pi-muted);
        }

        .doorstop-last-run-pre {
          border: 1px solid var(--pi-border-muted);
          border-radius: 6px;
          background: var(--pi-surface);
          color: var(--pi-text);
          padding: 6px 8px;
          font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          white-space: pre-wrap;
          word-break: break-word;
          overflow-wrap: anywhere;
          max-height: 12em;
          overflow: auto;
          margin: 4px 0 0;
        }

        .doorstop-last-run-notice {
          margin: 4px 0 0;
          color: var(--pi-muted);
          font-size: 12px;
        }
`;
