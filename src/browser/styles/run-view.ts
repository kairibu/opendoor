import { css } from "lit";

/** Run-view (plan-view-tabs D4) styles: the validate/publish action row, the
 *  no-run note, and the last-run body wrapper around the shared
 *  `renderStatusBarBody` output (its own styles live in status-bar.ts). */
export const runViewStyles = css`
        /* --- run view (plan-view-tabs D4) --- */
        .doorstop-run-view {
          flex: 1 1 auto;
          min-height: 0;
          overflow: auto;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .doorstop-run-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
        }

        .doorstop-run-validate,
        .doorstop-run-publish {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 3px 10px;
          border-radius: 999px;
          font-size: 13px;
        }

        .doorstop-run-validate:not(:disabled),
        .doorstop-run-publish:not(:disabled) {
          cursor: pointer;
        }

        .doorstop-run-view-note {
          margin: 0;
          font-size: 13px;
        }

        /* The last-run detail body reuses the status bar's inner styles
           (.doorstop-last-run-*); this view wrapper gives it room to scroll
           (the bar is summary-only and renders no body of its own). */
        .doorstop-run-view .doorstop-last-run {
          border-top: 1px solid var(--pi-border-muted);
          flex: 1 1 auto;
        }
`;
