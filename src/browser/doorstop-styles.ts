// ---------------------------------------------------------------------------
// Host shared-UI stylesheet integration for the panel (plan
// plan-panel-chrome-alignment §1, capability `8f7c3328` in pi-web 1.202610.5).
//
// The panel used to restate every control it needed: hand-rolled rounded
// `button` cards in `styles/base.ts`, a bordered pill tab strip, and a wrapped
// action palette. The host now ships ONE shared UI bundle — `button.ui-button`,
// `.ui-toolbar`, `.ui-toolbar-group`, `.ui-tabs` — that the bundled Git plugin
// consumes, and this module is how the panel opts its own shadow root into the
// same bundle so the toolbar heading, the Items/Git/Run/Findings tab strip and
// the item action palette read like Git's.
//
// The capability (`pi-web/stylesheet-integration@1`) is ROOT REGISTRATION, not
// CSS text: `registerRoot(root, { sharedUi: true })` makes the host adopt its
// compiled shared sheet into this plugin's shadow root and returns the release
// function (the Files/Git plugins' idiom, pi-web
// `pi-web-plugins/files/FilesPanel.ts`). Only the root this panel actually owns
// registers; nested host elements style themselves.
//
// STYLING BOUNDARY: the shared bundle styles CLASSES, not this plugin's content
// layout. Everything the bundle does not cover (the list, detail prose,
// findings, diffs) stays in `styles/*.ts`; `styles/base.ts` narrows its global
// button reset to `button:not(.ui-button)` so the two never fight over the same
// element.
//
// EXPERIMENTAL API: the host describes shared-UI styling as EXPERIMENTAL — the
// capability version (`stylesheet-integration@1`) describes the integration
// interface, not a stable set of CSS classes or an unchanged appearance (see
// pi-web `docs/plugins.md`, "Stylesheet integration", and the host commit that
// introduces the bundle, "inject experimental shared UI styles"). The classes
// this panel relies on (`ui-button`, `.selected`, `ui-toolbar`,
// `ui-toolbar-group`) may change between pi-web releases, so a host upgrade can
// need a matching styling pass here; the panel's own `doorstop-*` layout rules
// stay in `styles/*.ts` and are unaffected.
//
// DECISION (see doorstop-markdown.ts for the full argument): the capability is
// DECLARED in `requires`, because `PluginCapabilityResolver.resolve` is total —
// there is no optional resolve, and an undeclared capability is rejected before
// `start()` runs. Declaring is therefore the only way to obtain it.
//
// HOST FLOOR — checked, unchanged: `stylesheet-integration@1` (including the
// `sharedUi` option) first ships in pi-web **1.202610.5** (`2cfc8bc3` added the
// capability, `8f7c3328` added the shared bundle). That PRE-DATES the plugin's
// existing markdown floor **1.202611.1**, so this requirement does NOT raise the
// floor and README/peerDependencies keep their current number. The browser
// entry's effective floor remains 1.202611.1, set by `markdown-rendering@1`.
// ---------------------------------------------------------------------------

import type { PluginCapability } from "@jmfederico/pi-web/plugin-api";

/**
 * The host stylesheet integration as this plugin consumes it. Structurally the
 * public `StylesheetIntegrationCapabilityV1`, re-stated here with only the
 * member the panel uses so the panel element and the contribution factory do
 * not have to import from the host package at runtime (host imports stay
 * type-only, as everywhere else in this plugin).
 */
export interface DoorstopStylesheetIntegration {
  /** Adopt the host's shared sheets (with `sharedUi`) into `root`; returns the
   *  release function. Register on connect, release on disconnect. */
  readonly registerRoot: (
    root: ShadowRoot,
    options?: { readonly sharedUi?: boolean },
  ) => () => void;
}

/**
 * Host capability `{ pluginId: "pi-web", id: "stylesheet-integration",
 * version: 1 }` (pi-web 1.202610.5+). The `parse` guard mirrors the host's own
 * (`src/client/src/plugins/styles.ts`): the capability value is frozen but
 * untyped across the API boundary, so a hostile or mismatched host must fail
 * loudly at resolve time instead of producing a `registerRoot` call to
 * `undefined` later.
 */
export const DOORSTOP_STYLESHEET_CAPABILITY: PluginCapability<DoorstopStylesheetIntegration> = {
  pluginId: "pi-web",
  id: "stylesheet-integration",
  version: 1,
  parse(value) {
    if (
      typeof value !== "object" ||
      value === null ||
      !("registerRoot" in value) ||
      typeof value.registerRoot !== "function" ||
      !("subscribe" in value) ||
      typeof value.subscribe !== "function"
    ) {
      throw new Error("Stylesheet integration capability v1 requires registerRoot and subscribe");
    }
    return value as DoorstopStylesheetIntegration;
  },
};

/**
 * Late-bound holder for the resolved integration.
 *
 * Same ordering problem as the markdown holder: `activate()` runs FIRST and
 * returns the contributions (including the panel render function), while
 * `start()` — the only place `capabilities.resolve` exists — runs after it and
 * before the contributions are published. The factory closes over this holder,
 * `start()` fills it in, and every panel render reads it. A failed start rolls
 * the plugin back, so the panel never renders with a half-filled holder; it
 * stays `undefined` only for a directly-constructed body element (tests), which
 * then simply gets no shared bundle.
 */
export interface DoorstopStylesheetHolder {
  integration: DoorstopStylesheetIntegration | undefined;
}

export function createDoorstopStylesheetHolder(): DoorstopStylesheetHolder {
  return { integration: undefined };
}
