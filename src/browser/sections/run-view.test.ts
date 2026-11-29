// @vitest-environment happy-dom
//
// Element-level tests for the run-view section (src/browser/sections/run-view.ts,
// plan-view-tabs D4): the validate/publish controls, the confirm flow, and the
// last run's expanded output reusing the status-bar body. Shared scaffolding
// lives in ../doorstop-panel-element-test-support.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import { flushMicro, makeTreeResult, settle } from "../../test-fixtures.js";
import { DEFAULT_OPENDOOR_SETTINGS } from "../../doorstop-settings.js";
import type { DoorstopPanelBodyElement } from "../doorstop-panel-elements.js";
import type { WorkspacePanelContextV5 } from "@jmfederico/pi-web/plugin-api";
import type { DoorstopWorkspaceController } from "../doorstop-panel-controller.js";
import {
  bindBody,
  makeRunResponse,
  mountBody,
  opendoorProvider,
  resetElementTestEnvironment,
  stubConfirm,
  withGitStatusBackend,
} from "../doorstop-panel-element-test-support.js";

// Shared DOM/confirm reset between tests.
afterEach(resetElementTestEnvironment);

/** The element-local `confirmSkipped` state the narrow section interface does
 *  not expose — tests reach the class field directly, exactly as the
 *  element's own handlers do (the item-action-palette suite's BodyShell
 *  idiom). */
interface BodyShell {
  confirmSkipped: boolean;
}

/** Switch the panel to the Run view and mirror the controller's view back
 *  onto the body (plan-view-tabs D1: the view is controller state; the bare
 *  mountBody wiring does not re-run the mirror after a click). */
async function openRunView(
  body: DoorstopPanelBodyElement,
  controller: DoorstopWorkspaceController,
  context: WorkspacePanelContextV5,
): Promise<void> {
  body.shadowRoot?.querySelector<HTMLElement>(".doorstop-view-run")?.click();
  bindBody(body, controller, context);
  await flushMicro(body);
}

describe("DoorstopPanelBodyElement (run view, plan-view-tabs D4)", () => {
  it("renders Validate and Publish with the workspace publish target; Run validation dispatches through the single choke point", async () => {
    const confirmSpy = stubConfirm(true);
    const backend = withGitStatusBackend(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    await openRunView(body, controller, context);
    const view = body.shadowRoot?.querySelector(".doorstop-run-view");
    expect(view?.querySelector(".doorstop-run-validate")).not.toBeNull();
    expect(view?.querySelector(".doorstop-run-publish")).not.toBeNull();
    expect(view?.querySelector(".doorstop-run-publish")?.getAttribute("title")).toBe(
      `Publish the tree to ${DEFAULT_OPENDOOR_SETTINGS.publishTarget}`,
    );

    // The peer path dispatch (the same runDoorstop choke point the toolbar
    // uses): a validate run lands and mirrors back as the expanded output.
    view?.querySelector<HTMLButtonElement>(".doorstop-run-validate")?.click();
    await settle();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(controller.lastRun).toMatchObject({ op: "validate", status: "ok" });
    // The expanded body REUSES renderStatusBarBody: the same output surface
    // the bottom bar renders, now inside the Run view.
    expect(body.shadowRoot?.querySelector(".doorstop-run-view .doorstop-last-run")).not.toBeNull();
    expect(body.shadowRoot?.querySelector(".doorstop-run-view .doorstop-last-run-pre")?.textContent).toContain(
      "Validated 4 items.",
    );
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("Publish from the Run view confirms against the target and runs the publish op", async () => {
    const confirmSpy = stubConfirm(true);
    const backend = withGitStatusBackend(() => Promise.resolve(makeRunResponse({ op: "publish" })));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    await openRunView(body, controller, context);
    body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-run-view .doorstop-run-publish")?.click();
    await settle();
    bindBody(body, controller, context);
    await flushMicro(body);
    expect(confirmSpy).toHaveBeenCalledWith(
      `Publish the Doorstop tree as HTML to ${DEFAULT_OPENDOOR_SETTINGS.publishTarget} in the workspace terminal?`,
    );
    expect(controller.lastRun).toMatchObject({ op: "publish", status: "ok" });
  });

  it("a refused confirm never dispatches; a confirm-less host sets the confirmSkipped notice", async () => {
    const confirmSpy = stubConfirm(false);
    const backend = withGitStatusBackend(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    await openRunView(body, controller, context);
    body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-run-view .doorstop-run-publish")?.click();
    await flushMicro(body);
    expect(confirmSpy).toHaveBeenCalled();
    expect(controller.lastRun).toBeUndefined();
    expect((body as DoorstopPanelBodyElement & BodyShell).confirmSkipped).toBe(false);

    // Sandboxed hosts without window.confirm: the publish proceeds and the
    // notice is set (the toolbar row renders it wherever the user is).
    delete (window as unknown as { confirm?: unknown }).confirm;
    body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-run-view .doorstop-run-publish")?.click();
    await flushMicro(body);
    expect((body as DoorstopPanelBodyElement & BodyShell).confirmSkipped).toBe(true);
  });

  it("renders the no-run note before any run and disables the actions while a run is in flight", async () => {
    const backend = withGitStatusBackend(() => Promise.resolve(makeRunResponse()));
    const { body, controller, context } = await mountBody(() => Promise.resolve(makeTreeResult()), {
      peer: backend,
      provider: opendoorProvider,
    });
    await openRunView(body, controller, context);
    expect(body.shadowRoot?.querySelector(".doorstop-run-view-note")?.textContent).toContain("No run yet");

    body.runInProgress = "Doorstop: validate";
    await flushMicro(body);
    expect(body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-run-view .doorstop-run-validate")?.disabled).toBe(true);
    expect(body.shadowRoot?.querySelector<HTMLButtonElement>(".doorstop-run-view .doorstop-run-publish")?.disabled).toBe(true);
  });
});
