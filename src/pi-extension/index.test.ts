// @vitest-environment node
//
// The bundled extension entry (src/pi-extension/index.ts →
// dist/pi-extension/index.js) must register BOTH opendoor prompt commands:
// /opendoor-review (review dispatch) and /opendoor-setup (setup dispatch). The
// per-command behavior lives in the sibling suites; this file only pins the
// composition.

import { describe, expect, it, vi } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { OPENDOOR_REVIEW_COMMAND } from "./opendoor-review.js";
import { OPENDOOR_SETUP_COMMAND } from "./opendoor-setup.js";
import extension from "./index.js";

describe("extension entry composition", () => {
  it("registers both /opendoor-review and /opendoor-setup from the default export", () => {
    const commands = new Map<string, (args: string) => Promise<void>>();
    const pi = {
      registerCommand: (name: string, options: { handler: (args: string) => Promise<void> }) => {
        commands.set(name, options.handler);
      },
      events: { emit: vi.fn() },
      sendMessage: vi.fn(),
    } as unknown as ExtensionAPI;
    extension(pi);
    expect([...commands.keys()].sort()).toEqual([OPENDOOR_REVIEW_COMMAND, OPENDOOR_SETUP_COMMAND].sort());
  });
});
