// @vitest-environment node
//
// Unit tests for the /opendoor-setup extension (the setup-dispatch sibling of
// opendoor-review.ts): command parsing, the single-source instruction (the
// browser's setup prompt — the doorstop-setup skill delegation), the exact
// bridge frame shape (NO metadata — a setup session publishes no UIDs) with
// its SYNCHRONOUS receipt, and every reported outcome. Host-independent: the
// released bridge is not imported; the channel literal is pinned in
// ./session-dispatch.ts and duplicated here as the test expectation (drift
// detection).

import { describe, expect, it, vi, type Mock } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { setupProjectPrompt } from "../browser/doorstop-prompts.js";
import extension, {
  defaultSetupInstruction,
  OPENDOOR_SETUP_COMMAND,
  OPENDOOR_SETUP_MESSAGE_CUSTOM_TYPE,
  OPENDOOR_SETUP_SESSION_NAME,
  parseSetupCommandArgs,
  runOpendoorSetup,
} from "./opendoor-setup.js";
import { PI_WEB_SESSION_DISPATCH_CHANNEL } from "./opendoor-review.js";

/** The channel literal the released host bridge listens on
 *  (`dist/server/sessions/extensionSessionDispatch.js`). Duplicated on
 *  purpose: if the host ever renames it, this test and the
 *  session-dispatch.ts comment are the two places that must change together
 *  (the charter's intervention signal). */
const EXPECTED_CHANNEL = "pi-web:session-dispatch:v1";

interface CapturedFrame {
  readonly input: Record<string, unknown>;
  readonly accept: ((result: unknown) => void) | undefined;
}

interface FakePi {
  readonly pi: ExtensionAPI;
  readonly commands: Map<string, (args: string) => Promise<void>>;
  /** Every string reported through `pi.sendMessage`. */
  readonly messages: string[];
  /** Every emitted frame, in order. */
  readonly frames: CapturedFrame[];
  /** The `pi.sendMessage` spy. */
  readonly sendMessage: Mock;
}

/** A stubbed `pi`: command registrations and emitted frames are captured,
 *  `events.emit` forwards to `onEmit` (which decides whether/when to call
 *  `accept`), and `sendMessage` records every reported outcome. */
function createPi(onEmit?: (frame: CapturedFrame) => void): FakePi {
  const commands = new Map<string, (args: string) => Promise<void>>();
  const messages: string[] = [];
  const frames: CapturedFrame[] = [];
  const sendMessage = vi.fn((message: { content?: unknown }) => {
    messages.push(typeof message.content === "string" ? message.content : JSON.stringify(message.content));
  });
  const pi = {
    registerCommand: (name: string, options: { handler: (args: string) => Promise<void> }) => {
      commands.set(name, options.handler);
    },
    events: {
      emit: (_channel: string, data: unknown) => {
        const frame = data as CapturedFrame;
        frames.push(frame);
        onEmit?.(frame);
      },
    },
    sendMessage,
  };
  return { pi: pi as unknown as ExtensionAPI, commands, messages, frames, sendMessage };
}

/** A `pi` stub whose emitter never calls `accept` (a host without the
 *  dispatch bridge). */
function piWithoutBridge(): FakePi {
  return createPi();
}

/** A `pi` stub whose emitter calls `accept` SYNCHRONOUSLY with `result` —
 *  exactly the released bridge's receipt discipline. */
function piWithBridge(result: Promise<unknown>): FakePi {
  return createPi((frame) => { frame.accept?.(result); });
}

describe("extension registration", () => {
  it("registers the /opendoor-setup command from the default export", () => {
    const created = createPi();
    extension(created.pi);
    expect([...created.commands.keys()]).toEqual([OPENDOOR_SETUP_COMMAND]);
  });

  it("pins the host bridge channel literal (drift is an intervention signal)", () => {
    expect(PI_WEB_SESSION_DISPATCH_CHANNEL).toBe(EXPECTED_CHANNEL);
  });
});

describe("parseSetupCommandArgs", () => {
  it("takes the trimmed remainder as the instruction and reports bare as undefined", () => {
    expect(parseSetupCommandArgs("")).toBeUndefined();
    expect(parseSetupCommandArgs("   \n ")).toBeUndefined();
    expect(parseSetupCommandArgs("  use the REQ prefix  ")).toBe("use the REQ prefix");
    // The panel's two-line insert: everything after the command line IS the
    // instruction, verbatim (whitespace-trimmed only at the edges).
    expect(parseSetupCommandArgs(`\n${setupProjectPrompt()}`)).toBe(setupProjectPrompt());
  });
});

describe("defaultSetupInstruction", () => {
  it("is exactly the browser's setup prompt — the single source of the procedure", () => {
    expect(defaultSetupInstruction()).toBe(setupProjectPrompt());
    expect(defaultSetupInstruction()).toContain("doorstop-setup");
    expect(defaultSetupInstruction()).not.toContain("doorstop create");
  });
});

describe("runOpendoorSetup", () => {
  it("emits the exact bridge frame with NO metadata and a synchronous receipt", async () => {
    const { pi, frames } = piWithBridge(Promise.resolve({ sessionId: "session-1", cwd: "/workspace/demo" }));
    await runOpendoorSetup(pi, "");

    expect(frames).toHaveLength(1);
    const frame = frames[0];
    if (frame === undefined) throw new Error("frame");
    // Exactly name + prompt: a setup session publishes no `opendoor`
    // session metadata (the review schema is the only one this package
    // writes — there are no requirement UIDs to publish).
    expect(Object.keys(frame.input).sort()).toEqual(["name", "prompt"]);
    expect(frame.input["name"]).toBe(OPENDOOR_SETUP_SESSION_NAME);
    expect(frame.input["prompt"]).toBe(setupProjectPrompt());
    expect(typeof frame.accept).toBe("function");
  });

  it("uses caller instructions verbatim instead of the default (panel insert path)", async () => {
    const notes = setupProjectPrompt();
    const { pi, frames } = piWithBridge(Promise.resolve({ sessionId: "s" }));
    await runOpendoorSetup(pi, `\n${notes}`);
    expect(frames[0]?.input["prompt"]).toBe(notes);
    expect(frames[0]?.input["name"]).toBe(OPENDOOR_SETUP_SESSION_NAME);
  });

  it("keeps the session name inside the host's 60-character bound", () => {
    expect(OPENDOOR_SETUP_SESSION_NAME.length).toBeLessThanOrEqual(60);
  });

  it("resolves (never throws) and reports when the host has no dispatch bridge", async () => {
    const { pi, frames, messages } = piWithoutBridge();
    await expect(runOpendoorSetup(pi, "")).resolves.toBeUndefined();
    // The frame was still emitted — the bridge's absence is only observable
    // through `accept` never being called.
    expect(frames).toHaveLength(1);
    expect(messages[0]).toContain("requires PI WEB's session dispatch bridge");
  });

  it("reports a rejected accepted-promise verbatim", async () => {
    const { pi, messages } = piWithBridge(
      Promise.reject(new Error("Session dispatch is disabled for this session")),
    );
    await expect(runOpendoorSetup(pi, "")).resolves.toBeUndefined();
    expect(messages[0]).toContain("was not started");
    expect(messages[0]).toContain("Session dispatch is disabled for this session");
  });

  it("reports success with the spawned session id", async () => {
    const { pi, messages } = piWithBridge(Promise.resolve({ sessionId: "session-9", cwd: "/workspace/demo" }));
    await runOpendoorSetup(pi, "");
    expect(messages[0]).toContain("Started an independent Doorstop setup session");
    expect(messages[0]).toContain("session-9");
  });

  it("reports success without inventing a session id when the result is bare", async () => {
    const { pi, messages } = piWithBridge(Promise.resolve(undefined));
    await runOpendoorSetup(pi, "");
    expect(messages[0]).toContain("Started an independent Doorstop setup session");
    expect(messages[0]).not.toContain("(session");
  });

  it("reports non-Error rejections without producing an empty message", async () => {
    const { pi, messages } = piWithBridge(Promise.reject("boom"));
    await runOpendoorSetup(pi, "");
    expect(messages[0]).toContain("boom");
  });

  it("reports through a displayed custom message so the outcome renders in the transcript", async () => {
    const fake = piWithBridge(Promise.resolve({ sessionId: "s" }));
    await runOpendoorSetup(fake.pi, "");
    expect(fake.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ customType: OPENDOOR_SETUP_MESSAGE_CUSTOM_TYPE, display: true }),
    );
  });
});
