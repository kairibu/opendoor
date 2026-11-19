// ---------------------------------------------------------------------------
// Opendoor setup dispatch — the Pi-extension half of the "Ask agent to set up
// the project" flow (empty-state button → `/opendoor-setup` insert → this
// command → an independent setup conversation through PI WEB's OWN
// session-dispatch bridge, shared with `/opendoor-review`).
//
// Relationship to the `doorstop-setup` skill: the spawned conversation's
// instruction is the BROWSER'S setup prompt (`setupProjectPrompt()` in
// `src/browser/doorstop-prompts.ts`, imported here so the procedure text has
// exactly one source — the skill). This module adds no setup knowledge of its
// own: it only names and dispatches the session, mirroring `/opendoor-review`
// minus the metadata (a setup session has no requirement UIDs to publish, so
// the frame deliberately carries NO `opendoor` session metadata — the review
// schema is the only one this package writes).
//
// Discipline (mirrors opendoor-review.ts):
//   - Every outcome is reported into the INITIATING conversation via
//     `pi.sendMessage` (a displayed custom message): success, a rejected
//     dispatch (delegation disabled, project-scope refusal, oversized prompt),
//     or a host without the bridge. The handler never throws for an expected
//     failure, so nothing depends on Pi's extension-error path and no outcome
//     is swallowed.
//   - The instruction text the panel inserts after the command line doubles as
//     the spawned prompt (parsed verbatim from the args) AND as the
//     self-sufficient fallback an agent reads when the extension is not
//     installed — the documented degradation, identical in shape to review.
// ---------------------------------------------------------------------------

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  dispatchSessionSuffix,
  emitSessionDispatch,
  formatDispatchError,
  reportDispatchOutcome,
} from "./session-dispatch.js";
import { setupProjectPrompt } from "../browser/doorstop-prompts.js";

/** The registered Pi command (invoked as `/opendoor-setup`). */
export const OPENDOOR_SETUP_COMMAND = "opendoor-setup";

/** `customType` of the displayed message this extension reports outcomes
 *  through (rendered in the initiating conversation's transcript). */
export const OPENDOOR_SETUP_MESSAGE_CUSTOM_TYPE = "opendoor-setup-dispatch";

/** Session name for the spawned setup conversation. Fixed (no UID, unlike
 *  review), so it is well inside the host's 60-character `name` bound. */
export const OPENDOOR_SETUP_SESSION_NAME = "Doorstop setup";

/**
 * The instruction used only for a bare `/opendoor-setup`: the browser's setup
 * prompt — the single source of the setup procedure (the `doorstop-setup`
 * skill), so this module never restates bootstrap steps the skill owns. The
 * panel's insert carries the same text as its second line, so in practice the
 * spawned prompt is always this instruction (or a user's custom words).
 */
export function defaultSetupInstruction(): string {
  return setupProjectPrompt();
}

/**
 * Parse the command's argument text: the trimmed remainder is the caller's
 * instruction (verbatim). Returns `undefined` when the command was bare — the
 * default instruction is used. Unlike review there is no leading UID token:
 * the whole (trimmed) args text IS the instruction.
 */
export function parseSetupCommandArgs(args: string): string | undefined {
  const trimmed = args.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * The Pi extension factory: registers the prompt command. The dispatch itself
 * lives in {@link runOpendoorSetup}, which tests drive directly.
 */
export default function opendoorSetupExtension(pi: ExtensionAPI): void {
  pi.registerCommand(OPENDOOR_SETUP_COMMAND, {
    description:
      "Start an independent Doorstop project-setup conversation (/opendoor-setup [instruction])",
    handler: async (args) => {
      await runOpendoorSetup(pi, args);
    },
  });
}

/**
 * The whole dispatch, invocation-independent (so it is testable against a
 * stubbed `pi`): parse → emit the shared bridge frame (NO metadata — a setup
 * session publishes no UIDs) → await the synchronously accepted promise →
 * report the outcome into the initiating conversation. Never throws for an
 * expected failure.
 */
export async function runOpendoorSetup(pi: ExtensionAPI, args: string): Promise<void> {
  const custom = parseSetupCommandArgs(args);
  const prompt = custom ?? defaultSetupInstruction();
  const name = OPENDOOR_SETUP_SESSION_NAME;

  const accepted = emitSessionDispatch(pi, { prompt, name });

  if (accepted === undefined) {
    report(
      pi,
      "Doorstop setup dispatch requires PI WEB's session dispatch bridge. Update PI WEB and restart " +
        "the session daemon when safe; no session was started.",
    );
    return;
  }

  try {
    const result = await accepted;
    report(pi, `Started an independent Doorstop setup session${dispatchSessionSuffix(result)}.`);
  } catch (error) {
    report(pi, `The Doorstop setup session was not started: ${formatDispatchError(error)}`);
  }
}

/** Report one outcome as a displayed custom message in the initiating
 *  conversation (shared reporter, this module's message type). */
function report(pi: ExtensionAPI, text: string): void {
  reportDispatchOutcome(pi, OPENDOOR_SETUP_MESSAGE_CUSTOM_TYPE, text);
}
