// ---------------------------------------------------------------------------
// Shared PI WEB session-dispatch plumbing for the opendoor Pi extensions
// (relay `opendoor-dispatch-redesign`): the pinned host bridge channel and the
// emit/report helpers both `/opendoor-review` and `/opendoor-setup` use, so
// the frame discipline exists exactly once.
//
// The channel literal is HOST-INTERNAL (not exported from the released
// extension or server contracts). It is emitted by the host's builtin
// per-session dispatch bridge (`dist/server/sessions/extensionSessionDispatch.js`)
// and by the host's own relays extension (`dist/pi-packages/relays/extensions`),
// but it is not exported from any released contract. A change in a future host
// release surfaces here as a rejected dispatch (no listener ⇒ no `accept`
// call), which is the charter's intervention signal, never an improvisation
// site. `opendoor-review.ts` re-exports the constant so its drift test keeps
// importing it from the extension entry it belongs to.
//
// Zero runtime imports: `ExtensionAPI` is a TYPE-only import from
// `@earendil-works/pi-coding-agent` (erased at build), so the bundled
// extension stays self-contained.
// ---------------------------------------------------------------------------

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * The host's in-process extension dispatch channel. See the module header for
 * the pinning discipline.
 */
export const PI_WEB_SESSION_DISPATCH_CHANNEL = "pi-web:session-dispatch:v1";

/**
 * Emit one dispatch frame and return the bridge's SYNCHRONOUS receipt promise,
 * or `undefined` when no listener called `accept` (a host without the
 * dispatch bridge). The bridge calls `accept` synchronously with a promise
 * carrying the validation/spawn outcome; awaiting the returned promise is how
 * rejections are observed instead of disappearing into the fire-and-forget
 * event bus.
 */
export function emitSessionDispatch(
  pi: Pick<ExtensionAPI, "events">,
  input: { prompt: string; name: string; metadata?: Record<string, unknown> },
): Promise<unknown> | undefined {
  let accepted: Promise<unknown> | undefined;
  pi.events.emit(PI_WEB_SESSION_DISPATCH_CHANNEL, {
    input,
    accept: (result: unknown) => {
      accepted = result instanceof Promise ? result : Promise.resolve(result);
    },
  });
  return accepted;
}

/** Report one dispatch outcome as a displayed custom message in the
 *  initiating conversation. Reporting must never mask the dispatch outcome,
 *  so a host that rejects the message call is tolerated silently. */
export function reportDispatchOutcome(
  pi: Pick<ExtensionAPI, "sendMessage">,
  customType: string,
  text: string,
): void {
  try {
    pi.sendMessage({
      customType,
      content: text,
      display: true,
    });
  } catch {
    // The dispatch already happened (or provably did not); a reporting
    // failure is not a second failure to surface.
  }
}

/** ` (session <id>)` when the accepted result carries a session id, else "". */
export function dispatchSessionSuffix(result: unknown): string {
  if (typeof result !== "object" || result === null) return "";
  const sessionId = (result as Record<string, unknown>)["sessionId"];
  return typeof sessionId === "string" && sessionId !== "" ? ` (session ${sessionId})` : "";
}

/** Error text for the conversation; never empty. */
export function formatDispatchError(error: unknown): string {
  if (error instanceof Error && error.message !== "") return error.message;
  const text = String(error);
  return text === "" ? "unknown error" : text;
}
