// @vitest-environment happy-dom
//
// Element-level tests for the status-bar section (src/browser/sections/status-bar.ts):
// the peer dispatch path and the last-run status bar. Describe blocks moved
// verbatim from doorstop-panel-element.test.ts; shared scaffolding lives in
// ../doorstop-panel-element-test-support.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import { type DoorstopRunResponse } from "../../doorstop-backend-contract.js";
import { commitOutcomeText, type DoorstopPanelBodyElement } from "../doorstop-panel-elements.js";
import { text } from "../../test-support.js";
import { flushMicro, makeTreeResult, settle } from "../../test-fixtures.js";
import {
  opendoorProvider,
  gitProvider,
  makeEditedItemResult,
  withGitStatusBackend,
  mountBody,
  bindBody,
  clickRunAction,
  openView,
  makeRunResponse,
  resetElementTestEnvironment,
} from "../doorstop-panel-element-test-support.js";

// Shared DOM/confirm reset between tests.
afterEach(resetElementTestEnvironment);

describe("DoorstopPanelBodyElement (peer path + last run, Phase D)", () => {
  it("dispatches through the peer and commits lastRun when the opendoor provider owns the workspace", async () => {
    const peer = withGitStatusBackend(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });
    const invalidate = vi.spyOn(controller, "invalidate").mockImplementation(() => Promise.resolve());

    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);

    // The structured request went to the peer; the terminal was NOT used;
    // one rescan followed; the in-flight marker cleared. The first peer
    // call is the ONE mount-time `doorstop.git-status` auto-fetch (the
    // strip's first-render fetch, Phase D step 14 — answered with a valid
    // status response via `withGitStatusBackend` so the strip's cached view
    // stays honest); the second is the validate run.
    expect(peer).toHaveBeenCalledTimes(2);
    expect(peer).toHaveBeenCalledWith("doorstop.git-status", {});
    expect(peer).toHaveBeenCalledWith("doorstop.run", { op: "validate" });
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(controller.runInProgress).toBeUndefined();
    expect(controller.lastRun).toMatchObject({
      op: "validate",
      title: "Doorstop: validate",
      status: "ok",
      exitCode: 0,
      signal: null,
      stdout: "Validated 4 items.",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
      durationMs: 12,
    });
    expect(controller.lastRun?.errorMessage).toBeUndefined();

    // The mirrored status bar is SUMMARY-ONLY: badge + title/duration meta, no
    // body, no Dismiss — plus a navigation link into the view that owns this
    // run's detail (the Run view for a validate run). The panel is still in
    // the Run view here (the run was triggered there), which renders the body.
    bindBody(body, controller, context);
    await flushMicro(body);
    const root = body.shadowRoot;
    expect(root?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(root?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(root?.querySelector(".doorstop-last-run-meta")?.textContent).toContain("Doorstop: validate");
    expect(root?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-dismiss")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-detail-link")?.textContent).toContain("Run view");
    expect(root?.querySelector(".doorstop-run-view .doorstop-last-run-pre")?.textContent).toContain(
      "Validated 4 items.",
    );
  });

  it("maps exit codes and killing signals onto the run status", async () => {
    // exit ≠ 0 → failed (findings are output, not infrastructure errors).
    const peerFailed = withGitStatusBackend(() => Promise.resolve(makeRunResponse({ exitCode: 3 })));
    const failed = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: peerFailed,
      provider: opendoorProvider,
    });
    await clickRunAction(failed.body, failed.controller, failed.context, "validate");
    await flushMicro(failed.body);
    expect(failed.controller.lastRun?.status).toBe("failed");
    expect(failed.controller.lastRun?.exitCode).toBe(3);

    // signal !== null → killed (partial output preserved, surfaced not thrown).
    const peerKilled = withGitStatusBackend(() =>
      Promise.resolve(makeRunResponse({ exitCode: null, signal: "SIGTERM", stdout: "partial…" })),
    );
    const killed = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: peerKilled,
      provider: opendoorProvider,
    });
    await clickRunAction(killed.body, killed.controller, killed.context, "validate");
    await flushMicro(killed.body);
    expect(killed.controller.lastRun?.status).toBe("killed");
    expect(killed.controller.lastRun?.signal).toBe("SIGTERM");
    bindBody(killed.body, killed.controller, killed.context);
    await flushMicro(killed.body);
    expect(killed.body.shadowRoot?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(killed.body.shadowRoot?.querySelector(".doorstop-last-run-status")?.textContent).toBe(
      "killed (timeout)",
    );
  });

  it("commits status error (without invalidate) when the peer request rejects", async () => {
    const peer = vi.fn(() =>
      Promise.reject(
        new Error(
          "opendoor: doorstop CLI not found on the sessiond host PATH — configure plugins.opendoor.settings.doorstopPath",
        ),
      ),
    );
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });
    const invalidate = vi.spyOn(controller, "invalidate").mockImplementation(() => Promise.resolve());

    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);

    // The run never wrote to the workspace: no rescan. The server error text
    // is surfaced in the view record; the in-flight marker clears.
    expect(invalidate).not.toHaveBeenCalled();
    expect(context.terminal.runCommand).not.toHaveBeenCalled();
    expect(controller.runInProgress).toBeUndefined();
    expect(controller.lastRun?.status).toBe("error");
    expect(controller.lastRun?.errorMessage).toContain("doorstop CLI not found");

    bindBody(body, controller, context);
    await flushMicro(body);
    const root = body.shadowRoot;
    // The bar summarises the error run; the parsed error message itself
    // renders in the Run view's last-run body (this run's detail home).
    expect(root?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(root?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-status")?.textContent).toBe("error");
    expect(root?.querySelector(".doorstop-last-run-detail-link")?.textContent).toContain("Run view");
    expect(root?.querySelector(".doorstop-run-view .doorstop-last-run-pre")?.textContent).toContain(
      "doorstop CLI not found",
    );
  });

  it("falls back to the terminal when the provider is git or the peer cannot serve requests", async () => {
    // A git-owned workspace with a peer present: the pluginId gate fails →
    // exactly today's terminal behavior.
    const peerGit = vi.fn(() => Promise.resolve(makeRunResponse()));
    const git = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: peerGit,
      provider: gitProvider,
    });
    await clickRunAction(git.body, git.controller, git.context, "validate");
    await flushMicro(git.body);
    expect(git.context.terminal.runCommand).toHaveBeenCalledWith({
      title: "Doorstop: validate",
      command: "doorstop",
      metadata: { "opendoor.op": "validate" },
      open: true,
    });
    expect(peerGit).not.toHaveBeenCalled();
    expect(git.controller.lastRun).toBeUndefined();

    // `capabilities.request` was removed back in v4 (v5 keeps the removal),
    // so `peer.request` presence is the paired-backend gate: an opendoor
    // provider with NO peer falls back to the terminal.
    const noPeer = await mountBody(() => Promise.resolve(makeTreeResult()), {
      provider: opendoorProvider,
    });
    await clickRunAction(noPeer.body, noPeer.controller, noPeer.context, "validate");
    await flushMicro(noPeer.body);
    expect(noPeer.context.terminal.runCommand).toHaveBeenCalled();
    expect(noPeer.controller.lastRun).toBeUndefined();

    // A peer may legally be openChannel-only (`request?: undefined`): the
    // gate must treat it as unpaired (never silently no-op the run) and fall
    // back to the terminal.
    const channelOnly = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peerChannelOnly: true,
      provider: opendoorProvider,
    });
    await clickRunAction(channelOnly.body, channelOnly.controller, channelOnly.context, "validate");
    await flushMicro(channelOnly.body);
    expect(channelOnly.context.terminal.runCommand).toHaveBeenCalledWith({
      title: "Doorstop: validate",
      command: "doorstop",
      metadata: { "opendoor.op": "validate" },
      open: true,
    });
    expect(channelOnly.controller.lastRun).toBeUndefined();
    expect(channelOnly.controller.runInProgress).toBeUndefined();

    // No provider and no peer at all (the default context): terminal path,
    // nothing new.
    const unpaired = await mountBody(() => Promise.resolve(makeTreeResult()));
    await clickRunAction(unpaired.body, unpaired.controller, unpaired.context, "validate");
    await flushMicro(unpaired.body);
    expect(unpaired.context.terminal.runCommand).toHaveBeenCalled();
    expect(unpaired.controller.lastRun).toBeUndefined();
    expect(unpaired.controller.runInProgress).toBeUndefined();
  });

  it("passes the structured request (array parents) to the peer, never a shell string", async () => {
    const peer = vi.fn(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });

    // Clear suspect links: the parent UIDs travel as an ARRAY in the request
    // (the server owns argv construction; the browser never joins/quotes).
    body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-clear")?.click();
    await flushMicro(body);
    expect(peer).toHaveBeenCalledWith("doorstop.run", {
      op: "clear",
      uid: "REQ0002",
      parents: ["REQ0001"],
    });

    // Validate carries no arguments.
    peer.mockClear();
    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    expect(peer).toHaveBeenCalledWith("doorstop.run", { op: "validate" });
  });

  it("disables the action buttons while a run is in flight and clears the marker afterwards", async () => {
    let resolvePeer!: (value: DoorstopRunResponse) => void;
    const peer = vi.fn(
      () =>
        new Promise<DoorstopRunResponse>((resolve) => {
          resolvePeer = resolve;
        }),
    );
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });
    const root = body.shadowRoot;
    if (root === null) throw new Error("shadow root");

    // Select REQ0002 so the action row renders (clear has one suspect there).
    root.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0002"]')?.click();
    bindBody(body, controller, context);
    await flushMicro(body);

    // The item action row (items view) and the Run view's terminal actions
    // are all guarded by the same run-in-flight marker (plan-view-tabs B2:
    // validate/publish left the toolbar for the Run view).
    const itemButtons = (): (HTMLButtonElement | null)[] => [
      root.querySelector<HTMLButtonElement>(".doorstop-review"),
      root.querySelector<HTMLButtonElement>(".doorstop-clear"),
      root.querySelector<HTMLButtonElement>(".doorstop-link"),
    ];
    const runButtons = (): (HTMLButtonElement | null)[] => [
      root.querySelector<HTMLButtonElement>(".doorstop-run-validate"),
      root.querySelector<HTMLButtonElement>(".doorstop-run-publish"),
    ];
    for (const button of itemButtons()) expect(button?.disabled).toBe(false);
    await openView(body, controller, context, "run");
    expect(runButtons()[0]).not.toBeNull();
    expect(runButtons()[1]).not.toBeNull();
    for (const button of runButtons()) expect(button?.disabled).toBe(false);

    // A pending run disables every action button synchronously.
    runButtons()[0]?.click();
    expect(controller.runInProgress).toBe("Doorstop: validate");
    bindBody(body, controller, context);
    await flushMicro(body);
    for (const button of runButtons()) expect(button?.disabled).toBe(true);

    // The item action row is guarded too while the run is in flight.
    await openView(body, controller, context, "items");
    for (const button of itemButtons()) expect(button?.disabled).toBe(true);

    // Landing the run re-enables them and clears the marker.
    resolvePeer(makeRunResponse());
    await flushMicro(body);
    expect(controller.runInProgress).toBeUndefined();
    bindBody(body, controller, context);
    await flushMicro(body);
    for (const button of itemButtons()) expect(button?.disabled).toBe(false);
    await openView(body, controller, context, "run");
    for (const button of runButtons()) expect(button?.disabled).toBe(false);
  });

  it("keeps the status bar across an invalidate and clears it only through the controller", async () => {
    const peer = vi.fn(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });

    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    // The bar is the summary row only — no body, no expansion state, no user
    // interaction needed or possible.
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();

    // A rescan (Refresh → invalidate → re-load) must NOT clear the run record.
    body.shadowRoot?.querySelector<HTMLElement>(".doorstop-refresh")?.click();
    await settle();
    expect(controller.lastRun).toBeDefined();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-last-run-meta")?.textContent).toContain(
      "Doorstop: validate",
    );

    // The bar carries no Dismiss button: `controller.dismissRun()` — the public
    // API the old button called, exercised by doorstop-panel.test.ts — is what
    // clears the record, and the bar disappears with it.
    expect(body.shadowRoot?.querySelector(".doorstop-last-run-dismiss")).toBeNull();
    controller.dismissRun();
    expect(controller.lastRun).toBeUndefined();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar")).toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-last-run")).toBeNull();
  });

  it("the detail link navigates to the view that renders the run's output", async () => {
    const peer = vi.fn(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });

    // A validate run's detail lives in the Run view.
    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    await openView(body, controller, context, "items");
    const link = body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-last-run-detail-link");
    expect(link?.textContent).toContain("Output in Run view");
    expect(link?.title).toContain("Run view");
    expect(controller.view).toBe("items");
    link?.click();
    expect(controller.view).toBe("run");
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector(".doorstop-run-view .doorstop-last-run-pre")).not.toBeNull();
  });

  it("the detail link points a git run at the Git view (its narration's home)", async () => {
    const peer = withGitStatusBackend(() => Promise.resolve({ status: "staged", staged: 2 }));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });
    await openView(body, controller, context, "git");
    body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-git-stage")?.click();
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(controller.lastRun?.op).toBe("git-stage");

    // The bar keeps the badge only; the narration renders in the Git view.
    expect(body.shadowRoot?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(body.shadowRoot?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    const link = body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-last-run-detail-link");
    expect(link?.textContent).toContain("Output in Git view");

    // Navigation-only: from another view the click lands on "git".
    await openView(body, controller, context, "items");
    body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-last-run-detail-link")?.click();
    expect(controller.view).toBe("git");
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(
      body.shadowRoot?.querySelector(".doorstop-git-view .doorstop-last-run-commit")?.textContent,
    ).toBe("staged 2 paths");
  });

  it("renders only the summary row (no link, no body) when a run has nothing to show", async () => {
    const peer = vi.fn(() =>
      Promise.resolve(makeRunResponse({ stdout: "", stderr: "" })),
    );
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });

    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    const root = body.shadowRoot;
    // Badge + meta only: no body, no link (there is nothing to open — the
    // quiet-run gate is `lastRunHasMessage`) and no expand control at all.
    expect(root?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(root?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-detail-link")).toBeNull();
    expect(root?.querySelector(".doorstop-status-bar [aria-expanded]")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(root?.querySelector(".doorstop-last-run-meta")?.textContent).toContain("Doorstop: validate");
    // The Run view still renders the body — it says "No output captured." —
    // but the panel's LAST-RUN summary never points at an empty payload.
    expect(root?.querySelector(".doorstop-run-view .doorstop-last-run")).not.toBeNull();
  });

  it("renders truncation notices and the killed badge", async () => {
    const peer = vi.fn(() =>
      Promise.resolve(
        makeRunResponse({
          exitCode: null,
          signal: "SIGTERM",
          stdout: "partial output…",
          stdoutTruncated: true,
          stderr: "partial err",
          stderrTruncated: true,
        }),
      ),
    );
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer,
      provider: opendoorProvider,
    });
    await clickRunAction(body, controller, context, "validate");
    await flushMicro(body);
    bindBody(body, controller, context);
    await flushMicro(body);
    const root = body.shadowRoot;
    // The bar carries the killed badge and the meta; the truncation notices
    // and the partial output live in the Run view's body.
    expect(root?.querySelector(".doorstop-status-bar")).not.toBeNull();
    expect(root?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(root?.querySelector(".doorstop-last-run-status")?.textContent).toBe("killed (timeout)");
    expect(root?.querySelector(".doorstop-last-run-meta")?.textContent).toContain("SIGTERM");
    const bodyElement = root?.querySelector(".doorstop-run-view .doorstop-last-run");
    expect(bodyElement).not.toBeNull();
    expect(root?.querySelectorAll(".doorstop-run-view .doorstop-last-run-notice")).toHaveLength(2);
    const sectionText = bodyElement?.textContent ?? "";
    expect(sectionText).toContain("truncated by the host stream limit");
    expect(sectionText).toContain("partial output");
    expect(sectionText).toContain("partial err");
  });

  it("passes commit: true on Review only when the workspace setting is on (omitted under the default)", async () => {
    // Default setting (off): the review request carries NO commit field.
    const peerOff = withGitStatusBackend((operation: string, input: unknown) => Promise.resolve(makeRunResponse()));
    const off = await mountBody(() => Promise.resolve(makeEditedItemResult()), { peer: peerOff, provider: opendoorProvider });
    off.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(off.body, off.controller, off.context);
    await flushMicro(off.body);
    off.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-review")?.click();
    await flushMicro(off.body);
    expect(peerOff).toHaveBeenCalledWith("doorstop.run", { op: "review", uid: "REQ0003" });
    // The no-`commit` guard is filtered to the `doorstop.run` calls: the
    // mount-time `doorstop.git-status` auto-fetch (Phase D step 14) is call
    // 0, so a bare `calls[0]` would read the git-status `{}` payload and
    // pass trivially. The exact-shape toEqual below carries the real intent.
    const reviewCall = peerOff.mock.calls.find(([operation]) => operation === "doorstop.run");
    expect(reviewCall?.[1]).toEqual({ op: "review", uid: "REQ0003" });
    expect(reviewCall?.[1]).not.toHaveProperty("commit");

    // Setting on: the request carries commit: true.
    const peerOn = withGitStatusBackend((operation: string, input: unknown) => Promise.resolve(makeRunResponse()));
    const on = await mountBody(() => Promise.resolve(makeEditedItemResult()), { peer: peerOn, provider: opendoorProvider });
    on.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(on.body, on.controller, on.context);
    await flushMicro(on.body);
    // Flip the setting on the element's result surface (as a fresh settings
    // load would); bindBody above already mirrored the controller result, so
    // the override is what the Review click reads.
    const onResult = on.body.result;
    if (onResult !== undefined) {
      on.body.result = { ...onResult, settings: { ...onResult.settings, commitAfterReview: true } };
      await flushMicro(on.body);
    }
    on.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-review")?.click();
    await flushMicro(on.body);
    expect(peerOn).toHaveBeenCalledWith("doorstop.run", { op: "review", uid: "REQ0003", commit: true });

    // The peer is the only commit path: with the setting on but NO peer,
    // the terminal command stays the plain `doorstop review <uid>`.
    const terminal = await mountBody(() => Promise.resolve(makeEditedItemResult()));
    terminal.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(terminal.body, terminal.controller, terminal.context);
    await flushMicro(terminal.body);
    if (terminal.body.result !== undefined) {
      terminal.body.result = {
        ...terminal.body.result,
        settings: { ...terminal.body.result.settings, commitAfterReview: true },
      };
      await flushMicro(terminal.body);
    }
    terminal.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-review")?.click();
    await flushMicro(terminal.body);
    expect(terminal.context.terminal.runCommand).toHaveBeenCalledWith({
      title: "Doorstop: review REQ0003",
      command: "doorstop review REQ0003",
      metadata: { "opendoor.op": "review" },
      open: false,
    });
    expect(terminal.context.terminal.runCommand).toHaveBeenCalledTimes(1);
  });

  it("renders the commit outcome narration in the Git view; a failed commit does not flip the ok badge", async () => {
    const peer = withGitStatusBackend(() =>
      Promise.resolve(
        makeRunResponse({
          op: "review",
          exitCode: 0,
          stdout: "REQ0003 now reviewed.",
          commit: { status: "committed", sha: "abc1234" },
        }),
      ),
    );
    const good = await mountBody(() => Promise.resolve(makeEditedItemResult()), { peer, provider: opendoorProvider });
    good.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(good.body, good.controller, good.context);
    await flushMicro(good.body);
    good.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-review")?.click();
    await flushMicro(good.body);
    bindBody(good.body, good.controller, good.context);
    await flushMicro(good.body);
    // The bar keeps the badge (and the link); the commit narration renders in
    // the Git view, the detail home for commit outcomes.
    await openView(good.body, good.controller, good.context, "git");
    bindBody(good.body, good.controller, good.context);
    await flushMicro(good.body);
    const goodRoot = good.body.shadowRoot;
    expect(goodRoot?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(goodRoot?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(goodRoot?.querySelector(".doorstop-last-run-detail-link")?.textContent).toContain("Git view");
    expect(goodRoot?.querySelector(".doorstop-git-view .doorstop-last-run-commit")?.textContent).toBe(
      "commit: abc1234",
    );

    // A failed COMMIT is narration: the review succeeded, so the badge stays
    // ok while the line surfaces the bounded git stderr.
    const peerFailed = withGitStatusBackend(() =>
      Promise.resolve(
        makeRunResponse({
          op: "review",
          exitCode: 0,
          stdout: "REQ0003 now reviewed.",
          commit: { status: "failed", stderr: "fatal: not a git repository" },
        }),
      ),
    );
    const failed = await mountBody(() => Promise.resolve(makeEditedItemResult()), { peer: peerFailed, provider: opendoorProvider });
    failed.body.shadowRoot?.querySelector<HTMLElement>('.doorstop-item-row[data-uid="REQ0003"]')?.click();
    bindBody(failed.body, failed.controller, failed.context);
    await flushMicro(failed.body);
    failed.body.shadowRoot?.querySelector<HTMLElement>(".doorstop-review")?.click();
    await flushMicro(failed.body);
    bindBody(failed.body, failed.controller, failed.context);
    await flushMicro(failed.body);
    await openView(failed.body, failed.controller, failed.context, "git");
    bindBody(failed.body, failed.controller, failed.context);
    await flushMicro(failed.body);
    const failedRoot = failed.body.shadowRoot;
    expect(failedRoot?.querySelector(".doorstop-status-bar .doorstop-last-run")).toBeNull();
    expect(failedRoot?.querySelector(".doorstop-last-run-status")?.textContent).toBe("ok");
    expect(failedRoot?.querySelector(".doorstop-git-view .doorstop-last-run-commit")?.textContent).toBe(
      "commit: failed — fatal: not a git repository",
    );
    expect(failed.controller.lastRun?.status).toBe("ok");
  });

  it("maps every commit outcome status to its narration text (pure)", () => {
    // The review→commit pipeline's voice (a review run — `commit: true`).
    expect(commitOutcomeText("review", { status: "committed", sha: "abc1234" })).toBe("commit: abc1234");
    expect(commitOutcomeText("review", { status: "clean" })).toBe("commit: clean (already committed)");
    expect(commitOutcomeText("review", { status: "skipped" })).toBe(
      "commit: skipped (not a git repository | review failed | deadline)",
    );
    expect(commitOutcomeText("review", { status: "failed", stderr: "boom" })).toBe("commit: failed — boom");
    // The git runs' own outcome voice — the shared `clean`/`skipped`/
    // `failed` statuses branch on the OP (the two response types are
    // indistinguishable on those statuses): a stage's `clean` means nothing
    // to stage, a commit's `clean` means nothing staged.
    expect(commitOutcomeText("git-stage", { status: "staged", staged: 3 })).toBe("staged 3 paths");
    expect(commitOutcomeText("git-stage", { status: "clean" })).toBe("clean — nothing to stage");
    expect(commitOutcomeText("git-stage", { status: "skipped" })).toBe("skipped");
    expect(commitOutcomeText("git-stage", { status: "failed", stderr: "boom" })).toBe("failed — boom");
    expect(commitOutcomeText("git-commit", { status: "committed", sha: "abc1234" })).toBe("committed abc1234");
    expect(commitOutcomeText("git-commit", { status: "clean" })).toBe("clean — nothing staged");
    expect(commitOutcomeText("git-commit", { status: "skipped" })).toBe("skipped");
    expect(commitOutcomeText("git-commit", { status: "failed", stderr: "boom" })).toBe("failed — boom");
    // The unstage inverse shares every status with stage/commit except its
    // own `unstaged` (the status-bar switch must know it, or the narration
    // silently renders empty) and its own `clean` voice.
    expect(commitOutcomeText("git-unstage", { status: "unstaged", unstaged: 3 })).toBe("unstaged 3 paths");
    expect(commitOutcomeText("git-unstage", { status: "unstaged", unstaged: 0 })).toBe("unstaged 0 paths");
    expect(commitOutcomeText("git-unstage", { status: "clean" })).toBe("clean — nothing to unstage");
    expect(commitOutcomeText("git-unstage", { status: "skipped" })).toBe("skipped");
    expect(commitOutcomeText("git-unstage", { status: "failed", stderr: "boom" })).toBe("failed — boom");
  });
});
