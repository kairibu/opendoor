# opendoor — a Doorstop requirements-management plugin for PI WEB

`opendoor` is a PI WEB plugin that surfaces
[Doorstop](https://github.com/doorstop-dev/doorstop) requirements stored in the
workspace in a **Requirements** workspace tab with
the document tree, per-item state (reviewed/unreviewed changes, suspect links),
validation findings and `doorstop` actions, plus agent prompts
that insert requirement context into the session. 
The paired backend also recovers an item file's reviewed version from git for 
the **Changes since review** diff, and Review can opt in to a review commit 
(`commitAfterReview`).

Full feature spec: [`docs/feature-doorstop-plugin.md`](docs/feature-doorstop-plugin.md)
(§7 user interface, §8 actions; the §5 architecture and §6 requirements state
model summaries live in this README and the module headers under `src/`).

## Installation

Install from npm as a Pi package (requires **pi-web 1.202611.7 or newer**):

```bash
pi install npm:opendoor-plugin
```

or via the UI: **Settings → Packages → `npm:opendoor-plugin`**.

After installing, restart `pi-web-sessiond` (server plugins load only on
sessiond restart) and reload the browser tab — the Requirements tab then
appears for any workspace whose root has a `.doorstop.yml`.

## Status

Requires **pi-web 1.202611.7 or newer** (browser and server plugin API v5).
Discovery and item enumeration skip per-entry size and modification time
lookups (`metadata: "none"`). The panel uses `navigation.patch()` to update
related URL parameters in a single history operation. Both APIs shipped in
1.202611.7.

The browser plugin also requires two host capabilities:

- `markdown-rendering@1` renders item text and allowlisted prose
  attributes in the detail pane (`src/browser/doorstop-markdown.ts`).
- `stylesheet-integration@1` — the panel's shadow root
  opts into the host's shared UI bundle (`button.ui-button`, `.ui-toolbar`,
  `.ui-toolbar-group`) for the toolbar, the view tab strip and the item action
  palette — the same chrome the bundled Git plugin uses
  (`src/browser/doorstop-styles.ts`). Styling in that bundle is experimental in
  pi-web: classes and appearance may change between host releases.

One package (`opendoor-plugin`) ships the PI WEB plugin (both entries below) 
and the Pi extension (`/opendoor-review`).

- **Browser entry** (`src/browser/pi-web-plugin.ts`, apiVersion 5, name
  `Opendoor`) delegates to `createOpendoorBrowserContributions`
  (`src/browser/doorstop-contributions.ts`): the **panel** `workspace.doorstop`
  (title **Requirements**, order 5 — below the Files panel's order 10 so doorstop
  item links reach its `fileOpenQuery` first, at the cost of the Requirements tab
  preceding Files in the tab order; controller registry in
  `src/browser/doorstop-panel.ts`, the four view areas in **Using the panel**),
  the **actions** `view.doorstop` (mod+7), `workspace.refresh-doorstop`
  (mod+shift+d) and `workspace.doorstop-validate` (palette-only, no shortcut —
  validate without focusing the panel), the **label** `doorstop-status`
  (requirement-health counts, feature spec §7.4), and the **session-row label**
  `doorstop.review` (reopens the
  Requirements tab from a row carrying public `opendoor` metadata, archived rows
  included — feature spec, **Session metadata and session-list row labels**;
  labelled rows also carry small lifecycle buttons — a pin toggle on every one,
  archive while the review is no longer busy, restore on archived rows — over
  the host's optional session-lifecycle surface, so a pre-1.202610.9 host renders
  the reopen link alone).
- **Server entry** (`src/server-plugin.ts`, apiVersion 5, default export
  `PiWebServerPlugin`) contributes a workspace provider for projects whose root
  has a `.doorstop.yml` (cheap `fs.access` probe; everything else stays with the
  bundled Git provider) and serves six operations: `doorstop.run` (one CLI
  invocation; a review carrying the opt-in `commit: true` flag is followed by a
  pathspec-limited `doorstop: review <uid>` commit), the read-only
  `doorstop.item-baseline` (the reviewed version, from git history), and
  `doorstop.git-status` / `-stage` / `-unstage` / `-commit` (see **Git
  actions**). `src/doorstop-backend.ts` validates each request, builds argv
  server-side (never a browser shell string) and runs it via `execFile()`; see
  its header for timeouts and per-workspace serialization. The entry declares no
  `requires` and no `start()`: the retired `doorstop.ask-agent` dispatch could
  not live there (provider-cycle rule) — see `src/server-plugin.ts`.
- **Pi extension** (`src/pi-extension/index.ts`, bundled to
  `dist/pi-extension/index.js`, declared by `pi.extensions`) registers two
  prompt commands over the shared session-dispatch bridge
  (`src/pi-extension/session-dispatch.ts`):
  `/opendoor-review <UID> [instruction…]` publishes the public `opendoor`
  metadata (`{ schema: 1, op: "review", uids }`), and `/opendoor-setup
  [instruction…]` starts a metadata-less project-setup conversation whose
  instruction delegates the procedure to the `doorstop-setup` skill. Both ask
  PI WEB's per-session dispatch bridge to start an independent conversation in
  the same project (the `spawn_session` rules, model/thinking inherited),
  reporting every outcome in the initiating conversation — the pathways
  **Start review session** (item action row) and **Ask agent to set up the
  project** (empty state) drive.

Dispatch (`runDoorstop` on `src/browser/doorstop-panel-controller.ts`, which
derives the terminal command from the request) uses
`context.peer.request("doorstop.run", …)` (the review-commit flag rides along
when enabled; **Changes since review** uses `doorstop.item-baseline`) with the
output narrated in the Run view (and, for git-scoped runs, the Git view) with the
one-line status bar summarising the run, or falls back to `terminal.runCommand()`
with the same shell command when unpaired. Shared types and operation contracts
live in `src/doorstop-contract.ts` and `src/doorstop-backend-contract.ts`.

## Workspace settings (`.pi-web/opendoor.json`)

Optional per-workspace configuration, read on every plugin load (missing file →
defaults; malformed or invalid values → warning diagnostics + defaults). pi-web's
`plugins.<id>.settings` is host-side and reaches only server entries, so this
file plays the role `.pi-web/tasks.json` plays for the bundled workspace-tasks
plugin; server-entry knobs are in **Host settings** below:

```json
{
  "version": 1,
  "publish": { "target": "./public" },
  "discovery": { "excludedDirectories": ["published", "vendor"] },
  "showAdditionalAttribute": ["text", "component"],
  "commitAfterReview": false
}
```

- `publish.target` — path passed to `doorstop publish all`; must be a safe
  workspace-relative path (no `..`, no absolute, no drive prefix, no leading
  `-`). Shell-quoted at the terminal-command boundary when it contains characters
  outside the inert `\w./-` alphabet; on the backend path it is an argv element,
  never a shell string.
- `discovery.excludedDirectories` — additional directory names the
  `.doorstop.yml` walk never enters (merged with the built-in
  `.git`/`node_modules` skips, max 16 names).
- `showAdditionalAttribute` — attribute NAMES rendered in every item-list row as
  `key: value` (values jsonish-quoted, joined with ` · `, in configured order);
  any extended attribute key works, an attribute an item lacks is skipped, and no
  unconfigured attribute ever appears. The modeled `text` is special-cased: the
  body renders raw and unquoted on an indented second line below the row, clamped
  to two lines with an ellipsis (the full body lives in the detail pane), skipped
  when empty. Default `[]` leaves today's rows unchanged. Invalid entries are
  dropped with a warning each, duplicates deduplicated, capped at 16 names;
  unknown keys simply match nothing.
- `commitAfterReview` — opt-in boolean (default `false`): on a paired workspace
  the **Review** action's `doorstop review <uid>` is followed by a
  pathspec-limited commit of the item file with the conforming message
  `doorstop: review <uid>` (git `add` then `commit -m … -- <path>`; other
  staged/unstaged work is untouched). Committing user content is strictly opt-in;
  the Git view narrates every outcome (`commit: <sha>` / `clean` (already
  committed) / `skipped` (not a git repository | item file not found | review
  failed | deadline) / `failed` — `<stderr>`) with the status bar summarising the
  run; Review is otherwise unchanged.

## Host settings (`plugins.opendoor.settings`)

Optional, server-side only (needs the paired install and a sessiond restart);
wrong types fall back to defaults:

```json
{ "doorstopPath": "/opt/venv/bin/doorstop", "gitPath": "git", "timeoutMs": 8000 }
```

- `doorstopPath` — the Doorstop CLI binary, default `"doorstop"`, resolved on the
  **sessiond host PATH** (the daemon environment, not your login shell — set it
  when the CLI lives in a venv or is off the service PATH).
- `gitPath` — the git binary for the review→commit pipeline, the
  `doorstop.item-baseline` fetch and the four git actions. Default `"git"` on the
  **sessiond host PATH** — the same escape hatch as `doorstopPath`.
- `timeoutMs` — per-run exec timeout in ms. May SHORTEN the 8 500 ms default but
  never exceed it (the host bounds every provider callback at 10 s, so a longer run
  would be killed by pi-web, not by the plugin). It also bounds every git exec of
  the review→commit pipeline, the `doorstop.item-baseline` fetch and the git
  actions: one deadline budget per callback.

## Using the panel

Three regions, top to bottom: a slim toolbar (project heading — the project
basename, full path on hover — the four-area tab strip, the stale chip, Refresh,
the publish-scoped "confirmation skipped" notice and, on paired installs, the
one-line git status chip), a viewer that swaps with the selected area, and the
always-present **status bar**.

### View areas

The tab strip is the panel's primary area selector. The selected area is a
deep link through the panel's `view` navigation key (absent or junk → Items), so
reload and back/forward restore it, and each tab carries an informed badge:

- **Items** (default) — the filter row (document dropdown with counts and All
  as the default, the state filter, the search box), the keyboard-operable item
  list, and the detail pane below it. No badge: the workspace label `doorstop-status`
  already owns requirement health.
- **Findings** — the plugin-computed findings and diagnostics (error > warning >
  info). They are informational: **Run validation** in the Run view gives the
  authoritative `doorstop` output. A finding with a resolvable UID navigates back
  to that item; a finding whose UID does not resolve but whose path appears in
  the ready, untruncated git status links to the Git view, where the per-file list
  shows it; a finding with neither stays plain text. The badge counts **errors +
  warnings** (its title breaks them down); INFO-only findings leave it empty.
- **Git** — the git status readout as a full view over one state table
  (refreshing / `no git` / `error` / ready), each state with its own refresh
  affordance (`Retry`, `Re-check`, `Refresh`), then the changed
  Doorstop-managed file list with per-file **Stage**/**Unstage**, **Stage all**
  and the commit input + **Commit** (see **Git actions**). The badge shows
  `dirty + staged` once the status is ready and a muted dot until then; a clean
  tree shows no badge. The status readout renders from the git status alone, so
  it works before the first scan — but its controls need the paired backend. A
  truncated host response keeps the honest counts and suppresses the per-file
  list, so paths beyond the cap never render as if known. A git-scoped last run
  (a git op, or a review→commit) narrates below the controls in EVERY state of
  the table, including `no git`.
- **Run** — **Run validation** and **Publish HTML**, plus the last run's output
  body when its detail belongs to this view ("No run yet" before the first run;
  a git-scoped run's narration lives in the Git view instead, and this view says
  so). The badge is a dot in the last run's status colour. These are now the only
  control sites: the toolbar is identity + navigation.

### Toolbar, status bar, keyboard

- **Toolbar** — the project heading, the tab strip, a **stale** chip when Doorstop
  ran or files changed behind the panel (click to rescan), **Refresh**, the
  publish-scoped `confirmation skipped — publishing` notice, and the slim git chip
  (`⎇ <branch> · <n> staged · <n> dirty · ↑<ahead> ↓<behind>`, zero parts
  omitted; `no git` outside a repository; a `git status error` state on a failed
  fetch). The chip is navigation-only: clicking it opens the Git view, which owns
  the state detail, the refresh affordances and the git controls. The row uses the
  host's shared UI chrome (the bundled Git plugin's gapless 32px toolbar and tab
  buttons), so the heading is the muted 12px label and the active tab is marked by
  background + text colour.
- **Status bar** (bottom of every view, sized like the center-panel one): after a
  paired action it shows status (ok / failed / killed / error), the run title and
  duration (plus exit code / signal where they apply) on ONE line, and the panel
  re-scans automatically. The bar never renders output: when the run has
  something to show it grows a navigation-only link — `Output in Run view` for
  validate/publish/review output, `Output in Git view` for git-op and
  review→commit narration — and a run with nothing to display renders just the
  badge and the meta. There is no **Dismiss**: the next run replaces the record
  (the controller's `dismissRun()` still clears it). Killed runs keep partial
  output, shown in the view the link opens (prefer the terminal for long
  publishes). With `commitAfterReview` on, the **Git view** adds the `commit: …`
  line from **Workspace settings**; a failed or skipped commit never changes the
  run's ok/failed badge.
- **Keyboard** (item list, `listbox` pattern): the list is ONE tab stop with a
  roving tabindex. ↑/↓/Home/End move the selection and the focus together
  (browsing writes one history entry, not one per press), Enter/Space keep the
  row's native button behavior, and `s` / `u` stage / unstage the focused row
  (both no-ops mid-run). The rows' `+`/`−` git affordances and the insert-arrow
  are pointer shortcuts only; the detail pane's action row, the Git view and
  `s`/`u` are the keyboard-complete equivalents.

### Item list, detail pane, and item actions

- **List rows**: level, UID, excerpt, `showAdditionalAttribute` values and state
  chips; the git state chip appears only when the item's file is not clean.
- **Detail pane**: Markdown item text (the host's `markdown-rendering@1`
  capability; curated prose attributes such as `rationale` ride the same path),
  active / normative / derived flags, parents with suspect/ok state, computed
  children, references with their resolved/not-found state, extended attributes,
  the **Changes since review** diff and the item's own plugin-computed findings.
- **Action row** (top of the detail pane, rendered only with a selection):
  **Approve** (`doorstop review UID`, plus the review commit when
  `commitAfterReview` is on; disabled once the item is reviewed), **Clear suspect
  links** (`doorstop clear UID [parents…]`), **Link** via the inline parent-UID
  input (Doorstop UID grammar enforced; shell metacharacters rejected; the trash
  control on a parent link row is **Unlink**, index-sourced), Stage / Unstage for
  the item's own file on paired installs (`doorstop.git-stage` /
  `doorstop.git-unstage`; see **Git actions**), and the **Ask agent** menu. Each
  disables independently: Stage without unstaged (`Y`) changes, Unstage with
  nothing staged (`X`), both mid-run.
- **State chips** per item (feature spec §6): inactive, non-normative, reviewed /
  unreviewed changes, suspect links, no child links, no links, unknown link,
  missing reference.
- **Changes since review** (detail pane, paired installs only): an item with
  unreviewed changes and a stored `reviewed` fingerprint gets a collapsed section;
  expanding it fetches the reviewed item file from git history via
  `doorstop.item-baseline`, stamp-matches it against the fingerprint and renders a
  line diff plus chips for `ref`/`references`/link-UID/extended-attribute changes.
  With no recoverable baseline it says so ("no git history", "could not locate the
  reviewed version — history may have been rewritten"). The `doorstop: review
  <uid>` message is the historical anchor feature spec §12's deferred browser-side
  git parsing could not give; recovery runs server-side.

### Git actions

Paired only; otherwise every git control is hidden and you commit manually.

- **Git status** — the slim toolbar chip above, and the full readout in the Git
  view (branch, staged/dirty counts, ahead/behind). It refreshes on panel load,
  after every run (a stage, unstage or commit invalidates the cache), from the
  Git view's own refresh affordance and on chip click (which navigates, not
  refreshes); outside a repository the other git controls report `skipped`.
- **Stage all** (Git view) — stages every Doorstop-managed file (root
  `.doorstop.yml`, each document config, each item file) via `doorstop.git-stage`.
  Idempotent: a second click over an already-staged set reports `clean — nothing
  to stage` instead of a git error (staged deletions are skipped, not fatal).
  Disabled during a run or with no documents in the loaded index, and only as
  fresh as that index — files created after the last **Refresh** are missed until
  you refresh and stage again.
- **Unstage / stage (per file)** — the Git view lists each changed
  Doorstop-managed file with its own Stage/Unstage, the item rows swap their
  plus for a **minus** on a staged file, and the detail pane's action row offers
  the same pair for the selected item, all via `doorstop.git-unstage`
  (`git reset -q -- :(literal)<path>` server-side). A file both staged and further
  modified (`MM`) still shows the minus; the action row then offers Stage and
  Unstage as two independently-disabled buttons. Unstaging restores the index
  entry but never touches the working tree (a staged addition returns to `??`, a
  staged deletion to an unstaged deletion); it is idempotent
  (`clean — nothing to unstage`) and excludes unmerged paths (`UU`, `AA`, `DD`,
  `DU`, `AU`, `UD`, `UA`), where `git reset` would silently resolve the conflict.
  During a run no minus appears and the buttons are disabled; the per-file
  affordance is also suppressed when the status file list is truncated, so stale
  path data is never acted on.
- **Git commit** (Git view) — a message input plus **Commit**, served by
  `doorstop.git-commit`. It records **the staged index** (`git commit -m
  <message>`, no pathspec, no add), exactly like the git CLI: unstaged WIP is
  never swept in, files you staged yourself are included, and the chip's
  `staged` count shows what a commit will record. Empty or whitespace-only
  messages are rejected client-side (git would open an editor and hang the exec);
  nothing staged reports `clean — nothing staged`. Enter submits, Escape clears
  the draft. Outcomes are narrated in the Git view (`staged <n> paths` /
  `committed <sha>` / `clean — nothing to stage` / `clean — nothing staged` /
  `skipped` / `failed — <stderr excerpt>`), including a failing pre-commit hook's
  stderr, with the status bar summarising the run.

### Asking the agent

- **Ask the agent** menu: inserts ready-made prompts (explain, fix suspect links,
  draft child requirement, review readiness) into the session prompt editor from
  the item's paths and state (feature spec §7.3). **Start review session**
  composes `/opendoor-review <UID>` plus the item context there and needs no
  paired backend: the extension starts an independent review conversation whose
  row carries a **`firstUid +n` label** reopening the Requirements tab on that
  workspace (unselected and archived rows included, no live Pi connection needed),
  landing on the item detail pane. After the insert the status bar shows a quiet
  `ok` **review dispatch** run row. Without the extension the inserted text is
  still a self-sufficient review instruction, so the review happens in the current
  conversation; a refused dispatch is reported in the chat by the extension (see
  **Session metadata and session-list row labels** in the feature spec).
- The document-less workspace's **Ask agent to set up the project** button
  works the same way: it inserts `/opendoor-setup` plus the setup instruction
  (status bar: a quiet `ok` **setup dispatch** row), and the extension spawns an
  independent `Doorstop setup` conversation. The instruction delegates the
  procedure to the `doorstop-setup` skill — the single source of the bootstrap
  steps — and still names the two ask-first questions and their defaults
  (first document `REQ`, item text not shown), so the no-extension fallback
  performs the same setup in the current conversation. As with review, the
  button press only inserts — the subsession starts when the prompt is sent
  (the browser plugin API has no spawn/send surface; a true one-click spawn is
  a host-feature dependency — see the feature spec).

Fingerprints and requirement state are recomputed in the browser from the YAML
files; everything mutating goes through the visible `doorstop` CLI — paired,
headlessly via the server entry, or in a workspace terminal when unpaired —
plus, opt-in, the narrated review commit (`commitAfterReview`) — so all effects
stay auditable in git.


## Commands

```sh
npm install            # install dependencies
npm test               # vitest (unit tests under src/**/*.test.ts)
npm run test:coverage  # v8 coverage report
npm run typecheck      # tsc --noEmit (strict)
npm run build          # esbuild → dist/browser, dist/server, dist/pi-extension
                       # + the dist-root manifest (see the build script header)
npm run dev            # watch build
```

## Installing the plugin locally (id `opendoor`)

The package carries two independently enabled halves: the **PI WEB plugin**
(browser + server entries) and the **Pi extension** (`/opendoor-review` +
`/opendoor-setup`). The
repository-root `package.json` is the npm-package-root manifest, so both halves
come from ONE install through **Settings → Packages** (npm name, git/URL or a
local source); the `ln -s dist` route below remains for plugin-only development.

### PI WEB plugin (browser + server entries)

Install the package once — **Settings → Packages** with source
`opendoor-plugin` (or this repository's path / git URL) — then enable
**Opendoor** under **Settings → Packages** (its inline PI WEB plugin switch;
named **Pi packages** and **PI WEB plugins** before PI WEB 1.202612.5).
Plugin-only local build:

```sh
npm run build
ln -s "$(pwd)/dist" ~/.pi-web/plugins/opendoor
```

For the first install or a server change, **restart the session daemon** from
outside its hosted sessions, then reload the page. Restarting interrupts active
sessions and terminals.

```sh
systemctl --user restart pi-web-sessiond.service
curl -s http://127.0.0.1:8504/pi-web-plugins/manifest.json
```

The manifest should list an `opendoor` entry **with a `backendRevision`** (signing
the paired server module); if it is missing, the server module failed to load
(check the sessiond log) and the plugin works fully via the terminal fallback.

For **local development on PI WEB 1.202612.3 or newer**, run `npm run dev`
and reload the browser tab after a UI rebuild. The previous backend keeps
running even if the build also rewrote `dist/server-plugin.js`. If the UI
expects a changed request or response format, restart the daemon before testing.
A browser refresh or Pi's `/reload` does not load server changes.

### Review dispatch (Pi extension)

Installing the package loads the extension; enabling the PI WEB plugin is a
separate decision. After installing or updating the package, run `/reload` in
each idle conversation so `/opendoor-review` and `/opendoor-setup` are
registered there (an ordinary
Pi-resource change — no provider restart). The extension needs PI WEB's
session-dispatch bridge (1.202610.x); on an older host it reports "requires PI
WEB's session dispatch bridge" and doesn't start.

