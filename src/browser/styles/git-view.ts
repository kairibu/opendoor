import { css } from "lit";

/** Git-view (plan-view-tabs D3) styles: the status head, the per-file rows
 *  (path + chip + stage/unstage actions), and the honest degradation notes. */
export const gitViewStyles = css`
        /* --- git view (plan-view-tabs D3) --- */
        .doorstop-git-view {
          flex: 1 1 auto;
          min-height: 0;
          overflow: auto;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        /* The git-run/commit detail body (renderStatusBarBody) renders here
           — the Git view is the detail home for git ops and commit narration,
           so it owns the room (no panel-max-height cap any more). */
        .doorstop-git-view .doorstop-last-run {
          border-top: 1px solid var(--pi-border-muted);
          flex: 0 0 auto;
        }

        .doorstop-git-view-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
        }

        .doorstop-git-view-title {
          color: var(--pi-muted);
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .doorstop-git-view-note {
          margin: 0;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .doorstop-git-files {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .doorstop-git-file-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          padding: 3px 0;
          border-bottom: 1px solid var(--pi-border-muted);
        }

        .doorstop-git-file-row:last-child {
          border-bottom: none;
        }

        .doorstop-git-file-path {
          overflow-wrap: anywhere;
          min-width: 0;
        }

        .doorstop-git-file-actions {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          margin-left: auto;
        }

        .doorstop-git-file-stage,
        .doorstop-git-file-unstage,
        .doorstop-git-retry,
        .doorstop-git-refresh {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 1px 8px;
          border-radius: 999px;
          font-size: 13px;
        }

        .doorstop-git-file-stage:not(:disabled),
        .doorstop-git-file-unstage:not(:disabled),
        .doorstop-git-retry:not(:disabled),
        .doorstop-git-refresh:not(:disabled) {
          cursor: pointer;
        }
`;
