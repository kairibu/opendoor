# opendoor — feature spec

`opendoor` is a paired PI WEB plugin that surfaces Doorstop requirements in
the workspace (Requirements panel, item state, CLI actions). The repository
README summarises the plugin and the installation/rollout steps; this file
carries the focused feature specs. §7 documents the panel's user interface
(the four view areas and the keyboard model), §8 its actions, and the
**Session metadata and session-list row labels** section the public
session-metadata pairing. The §5 architecture and §6 requirements state model
summaries live in the README and the module headers under `src/`.

## 7. User interface

The **Requirements** workspace tab (`<runtimePluginId>:workspace.doorstop`) is
one column of three regions: a slim toolbar, a viewer whose content depends on
the selected view area, and the always-present status bar. All state lives in
the per-workspace controller (`src/browser/doorstop-panel-controller.ts`); the
element and its section modules render it, so the URL, the panel and the host
actions all address the same state.

### 7.1 View areas

The toolbar's tab strip (`role="tablist"`) is the panel's primary area
selector. The selected area is controller state, deep-linked through the `view`
navigation key (§7.6), and each tab carries an informed badge computed from
data the panel already has:

| Area | Content | Readiness | Badge |
| --- | --- | --- | --- |
| **Items** | filter row, item list, detail pane (§7.2) | needs a loaded workspace | none (the `doorstop-status` workspace label owns requirement health) |
| **Findings** | plugin-computed findings and diagnostics (§7.3) | needs a loaded workspace | errors + warnings, title breaks them down; INFO-only stays empty |
| **Git** | git status state table, per-file stage/unstage, Stage all + commit (§7.4) | renders from the git status alone; controls need the paired backend | `dirty + staged` when the status is ready, a muted dot otherwise, none for a clean tree |
| **Run** | Validate / Publish and the last run's output (§7.5) | renders from the last run alone | a dot in the last run's status colour, none before the first run |

The Git and Run areas are deliberately result-independent: like the items
view's empty states, they render before the first scan lands, so a panel opened
straight into a deep-linked `view` is never blank.

The toolbar itself is the slim identity and navigation row: the project
heading (basename shown, full path as tooltip), the tab strip, the stale chip
("stale — refresh"), **Refresh**, the publish-scoped `confirmation skipped`
notice, and the one-line git status chip. The chip is navigation-only — it
reads `⎇ <branch> · <n> staged · <n> dirty · ↑<ahead> ↓<behind>` (zero and
absent parts omitted; `no git` outside a repository; a `git status error`
state on a failed fetch) and clicking it opens the Git view, which owns the
state detail, every refresh affordance and the git controls. Run and git
controls have no toolbar duplicates: each has exactly one control site.

### 7.2 Items view

- **Filter row** — document chips (prefix, item count, aggregate state dots;
  a parent-document arrow where applicable), the state filter dropdown, and
  the search box. All three are controller state and deep-linked (§7.6).
- **Item list** — a `role="listbox"` of `role="option"` rows: level, UID,
  text excerpt, configured `showAdditionalAttribute` values, item state chips
  and a git chip for a non-clean file.
- **Keyboard model** — the list is ONE tab stop with a roving tabindex (the
  selected row, else the first, carries `tabindex="0"`). ↑/↓/Home/End move
  the selection and the focus together, clamped at the ends; browsing writes
  the `uid` deep link in REPLACE mode so one arrow press is not one history
  entry, while a click keeps the PUSH write of a deliberate selection.
  Enter/Space keep the rows' native `<button>` activation. `s` / `u` stage /
  unstage the FOCUSED row through the same guarded element methods as the
  buttons (both no-ops while a run is in flight). Modifier combinations
  (Ctrl/Alt/Meta) are left to the host.
- **Pointer-only row affordances** — the per-row `+`/`−` git span and the
  insert-to-prompt arrow live inside the row `<button>`, so they are
  `aria-hidden` pointer shortcuts (a nested `<button>` would be hoisted by the
  HTML parser, and a `role="button"` span would break the ARIA contract). The
  keyboard-complete equivalents are the detail pane's action row, the Git
  view, and `s`/`u`.
- **Detail pane** — for the selected item: UID/level/header, the full item
  text rendered through the host's `markdown-rendering@1` capability (curated
  prose attributes such as `rationale` ride the same path; flags, chip rows,
  link and reference rows, findings and the diff stay deliberately plain),
  active / normative / derived flags, parents (with suspect/ok state and the
  recorded-vs-current link fingerprint), computed children, references with
  their resolved/not-found state, extended attributes, **Changes since
  review** (a lazily fetched, stamp-matched line diff plus before→after chips,
  paired installs only, `<details>` keyed by UID with a post-render self-heal
  hook; oversized texts fall back to a "too large to diff" notice), and the
  item's own plugin-computed findings.
- **Action row** — the first element of the detail head (§8.2). It renders
  only with a selection; there is no panel-level palette and no "Select an
  item…" placeholder any more.

Empty and degraded states stay explicit: no documents ("This workspace has no
Doorstop documents — run `doorstop create REQ ./reqs` in the workspace to start
a requirements tree."), nothing matching the filters, a dangling selection
("This item is no longer available — refresh the panel."), parse diagnostics
attributed per file and non-fatal, and diagnostics still rendered above an
empty state when the workspace has no parsed documents.

### 7.3 Findings view

The plugin's locally computed findings and discovery diagnostics, ordered
error > warning > info, with a counts line (`role="status"`) and a muted note
that they are plugin-local and informational. A row shows severity, UID, path
and message:

- a **resolvable UID** renders as a button that clears the filters, selects the
  item and switches to the Items view;
- a finding whose UID does NOT resolve, but whose `path` appears in the READY,
  UNTRUNCATED git status, renders the path as a button that switches to the Git
  view (whose per-file list shows it);
- anything else stays plain text.

These findings are never presented as authoritative: **Run validation** (§7.5)
is the authoritative `doorstop` output.

### 7.4 Git view

Paired installs only for its controls; unpaired installs get an explanatory
note and the toolbar chip's one-line summary. The view renders from the git
status alone, as one state table:

| State | Rendering | Refresh affordance |
| --- | --- | --- |
| loading / not yet fetched | "Refreshing git status…" | **Retry** |
| `no-git` | "Not a git repository." | **Re-check** |
| `error` | `role="alert"` message with the bounded error | **Retry** |
| ready | the summary line plus the changed Doorstop-managed files | **Refresh** |

In the ready state the file list shows each path with its git chip and its
own **Stage** / **Unstage** (gated by the same stageable/unstageable
predicates as the item rows and disabled during a run), then **Stage all**,
the commit message input and **Commit**, and any inline git error. A clean
index renders "No changed Doorstop-managed files". A response flagged
truncated by the host keeps the honest counts but suppresses the per-file rows
AND the per-file actions — unreported paths past the cap must never render as
if known (the XSS structural gate the item-row chips share). Below the
controls the view renders the last run's detail body
(`renderStatusBarBody`) whenever that run's detail is git-scoped — a git
op's outcome narration or a review→commit line (`lastRunDetailView`); every
other run's body renders in the Run view, never in both. The detail body is
the one part that does NOT depend on the git status, so it renders in **every**
state of the table — above all `no-git`: a review run with `commitAfterReview`
on a workspace that is not a git repository narrates
`commit: skipped (not a git repository)` here, which is that record's only
home.

### 7.5 Run view

**Run validation** and **Publish HTML**, followed by the last run's detail
body (`renderStatusBarBody`, the same function the Git view reuses — one
render function, two sites, chosen by `lastRunDetailView`).
Before the first run it says "No run yet". When the last run's detail is
git-scoped, this view renders neither the body nor nothing: it says the detail
is git-scoped and renders in the Git view, so the included record is always
narrated exactly once. Both buttons are the only entry
points: the toolbar no longer carries them. Publish asks for confirmation when
the host exposes `window.confirm` and sets the `confirmation skipped` notice
instead when it does not (sandboxed hosts), so the action is never silently
dropped.

### 7.6 Status bar and deep links

- **Status bar** — a ONE-LINE summary of the last run, rendered at the bottom
  of every view area: status (ok / failed / killed / error) plus
  `title · durationMs [· exit N] [· signal]`. It never renders output and has
  no expand/collapse state and no **Dismiss**. When the run has something to
  show (stdout/stderr, a backend error, a commit narration), the bar grows a
  navigation-only link — `Output in Run view` for validate/publish/review
  output, `Output in Git view` for git-op and commit narration — that opens
  the view already rendering that body; a run with nothing to show renders
  just badge + meta. Captured stdout/stderr are `<pre>` blocks there; killed
  runs keep partial output (prefer the terminal for long publishes). The
  record itself is replaced by the next run (the controller's `dismissRun()`
  still clears it programmatically).
- **Deep links** — the panel reads and writes the host's panel navigation
  query: `uid` (item), `doc` (document), `filter` (state filter), `search`
  (search box), `view` (view area), plus `file`, which the HOST writes when a
  chat Markdown link opens an item file into the panel (a deliberate
  selection clears it). Reads are tolerant — first string value wins, junk and
  empty values are treated as absent, and an unknown `view` falls back to
  `items` — and are applied idempotently on every render, so back/forward
  restores the whole panel state. Writes belong to the controller's setters:
  a deliberate selection PUSHes one history entry, keyboard browsing and the
  per-keystroke search REPLACE the current one.

### 7.7 Agent prompts

The detail pane's **Ask agent** menu (§8.2) inserts prepared prompts into the
session prompt editor — *Explain*, *Fix suspect links*, *Draft child
requirement*, *Review readiness* (builders in `src/browser/doorstop-prompts.ts`)
— plus **Start review session**, which composes `/opendoor-review <UID>` and
the item context and needs no paired backend. The document-less workspace's
**Ask agent to set up the project** button drives `/opendoor-setup` the same
way. Both dispatch paths and their degradation (no extension, no bridge,
refused dispatch) are specified in **Session metadata and session-list row
labels**.

### 7.8 Workspace label

One informational `doorstop-status` label (`REQ <n> · <n> suspect · <n>
unreviewed`) via the async-cached workspace-label pattern: synchronous
`items()`/`visible()` reads of a bounded per-workspace cache, a background
in-browser load on a cache miss, and `host.requestRender()` when the counts
land. The label is informational only — it cannot open the panel; that is the
`view.doorstop` action or the workspace tab.

## 8. Actions

### 8.1 App-level palette actions

| Action id | Title | Shortcut | Group | Behavior |
| --- | --- | --- | --- | --- |
| `view.doorstop` | Go to Requirements | `mod+7` | Navigation | open/select the Requirements panel |
| `workspace.refresh-doorstop` | Refresh Requirements | `mod+shift+d` | Workspace | re-run discovery + parse for the selected workspace |
| `workspace.doorstop-validate` | Validate Requirements | none (palette only) | Workspace | run plain `doorstop` validation in the selected workspace without focusing the panel |

`workspace.doorstop-validate` is enabled only while a Requirements panel
controller exists for the selected workspace (the machine + project +
workspace identity key the panel registry uses), and it dispatches into THAT
controller's `runDoorstop({ op: "validate" }, "Doorstop: validate")` — the same
single choke point the Run view's button uses (§8.4). Its output therefore
lands in the panel's Run view (summarised by the one-line status bar), the
panel rescans on success,
and a panel-initiated run in flight refuses the palette action through the
same in-flight gate. No shortcut is claimed: `mod+shift+d` is refresh and the
collision-checked map is crowded, so the action is palette-reachable only.
It is the one palette action that runs a Doorstop command; every other
mutation stays panel-scoped (a palette action receives no panel context, and
the controller already holds the context handle it dispatches through).

### 8.2 Item actions (detail pane action row)

| Control | Command / effect | Enabled when |
| --- | --- | --- |
| **Approve** | `doorstop review UID`, plus the pathspec-limited review commit when `commitAfterReview` is on (§8.3) | the item is not already reviewed against its current fingerprint, not mid-run |
| **Clear suspect links** | `doorstop clear UID [parents…]` (parents are the recorded suspects) | the item has suspect links, not mid-run |
| **Link** | inline parent-UID input + button → `doorstop link UID <target>`; Doorstop UID grammar enforced, shell metacharacters rejected (a bad target is an inline `role="alert"` error, never a spawn) | not mid-run (the target is validated on submit) |
| **Unlink** | the trash control on a parent link row → `doorstop unlink UID <parent>`, index-sourced so no free-text target exists | not mid-run |
| **Stage** / **Unstage** | `doorstop.git-stage` / `doorstop.git-unstage` for the item's own file (paired installs only) | Stage: the file has unstaged (`Y`) changes; Unstage: the index holds a change (`X`); neither mid-run |
| **Ask agent** | menu: Explain / Fix suspect links / Draft child requirement / Review readiness / Start review session (prompt insert) | a selection exists; *Fix suspect links* needs suspects, *Draft child requirement* needs a child document |

The action row and the keyboard `s`/`u` keys call the same guarded element
methods, so the run-in-flight invariant has one gate (§8.4).

### 8.3 Run, publish, and git actions

- **Validate** — paired: `doorstop.run` `{ op: "validate" }`, structured
  output in the Run view (summarised by the status bar); unpaired: plain
  `doorstop` through `terminal.runCommand()` in the workspace terminal. On a
  successful run the panel invalidates and rescans.
- **Publish** — `doorstop.run` `{ op: "publish", target }` (pair) or the
  equivalent terminal command; the target comes from the workspace setting
  `publish.target` (default `./public`) and is shell-quoted in the terminal
  path. Confirmation is feature-detected (§7.5). The `confirmation skipped`
  notice is the only toolbar residue of this control.
- **Stage all** — `doorstop.git-stage` over every Doorstop-managed file
  (root `.doorstop.yml`, each document config, each item file). Idempotent
  ("clean — nothing to stage"); staged deletions are skipped rather than
  fatal; disabled with no documents or mid-run; only as fresh as the loaded
  index.
- **Per-file Stage / Unstage** — `doorstop.git-stage` /
  `doorstop.git-unstage` (`git reset -q -- :(literal)<path>` server-side). Not
  path-touching, idempotent ("clean — nothing to unstage"), and unmerged
  paths (`UU`, `AA`, `DD`, `DU`, `AU`, `UD`, `UA`) are excluded because
  `git reset` would silently resolve the conflict.
- **Commit** — `doorstop.git-commit` records the staged index (`git commit -m
  <message>`, no pathspec, no add) exactly like the git CLI; an empty or
  whitespace-only message is rejected client-side (git would open an editor
  and hang the exec) and the draft survives a failed commit for a corrected
  retry. Outcomes are narrated (`staged <n> paths`, `committed <sha>`,
  `clean — nothing to stage`, `clean — nothing staged`, `skipped`, `failed —
  <stderr excerpt>`, a failing pre-commit hook's stderr included).
- **Review→commit pipeline** (`commitAfterReview`, default false, paired
  only) — after `doorstop review <uid>` exits 0 the backend records a
  pathspec-limited git commit of the item file with the conforming message
  `doorstop: review <uid>`; the Git view adds one narration line
  (`commit: <short-sha>` / `clean (already committed)` / `skipped (<reason>)` /
  `failed — <stderr excerpt>`) that never changes the review run's ok/failed
  badge. The commit is what the **Changes since review** baseline greps for.

Mutations run through the paired backend (`doorstop.run`, argv built
server-side, never a browser shell string) or the same shell command in a
named workspace terminal when unpaired; after completion the panel rescans.
Git status is refreshed on panel load, after every run, from the Git view's
refresh affordance and on demand.

### 8.4 One dispatch choke point

Every Doorstop CLI run — the Run view's validate/publish, the detail pane's
item actions, and the `workspace.doorstop-validate` palette action — funnels
through `DoorstopWorkspaceController.runDoorstop`. It early-returns while a
run is in flight (the single `runInProgress` gate), selects the peer or
terminal path, and DERIVES the terminal command from the structured request
(`doorstopTerminalCommand`), so no entry point can bypass the invariant or
invent a divergent shell string.

The project-scoped git operations have their own controller methods
(`runGitStage`, `runGitUnstage`, `runGitCommit`) and share the same run record
machinery (`beginRun` / `commitRun` / `endRun`, one `lastRun` surface, the
`invalidate()`-on-success and no-invalidate-on-error contracts); their buttons
and handlers check the same in-flight marker. The element keeps one-line
delegates for its sections and mirrors the controller's `runInProgress` for
the disabled states, so the mirrored disabled states and the controller gate
can never disagree about which actions are live.

## Session metadata and session-list row labels

The flagship pairing for PI WEB 1.202610.x: a review conversation started
from the Requirements panel publishes namespaced public metadata with the
conversation, and the session list renders a compact row indicator that
reopens the Requirements tab on that item — including for unselected and
archived rows, and with no live Pi connection.

### Start review session

The item action row's **Ask agent** menu carries one entry, **Start review
session**, alongside the plain composer-insert entries (Explain / Fix suspect
links / Draft child requirement / Review readiness). It needs NO paired
backend: it composes a two-line insert into the session prompt editor.

1. Line 1 is the Pi prompt command **`/opendoor-review <UID>`**, registered
   by the opendoor Pi extension (`src/pi-extension/opendoor-review.ts`, built
   to `dist/pi-extension/index.js` and declared by the package manifest's
   `pi.extensions`).
2. Line 2 is the item-context instruction (the self-sufficient review text
   naming the item's file path and the `doorstop` commands).

Sending the prompt hands the text to the extension's command handler, which
parses the UID from the first whitespace-delimited token, takes the remaining
text as the spawned conversation's instruction (the built-in instruction is
used only for a bare `/opendoor-review <UID>`), builds the public metadata
with the shipped strict builder (`buildDoorstopSessionMetadata("review",
[uid])`), and emits the host's own session-dispatch frame
(`pi-web:session-dispatch:v1`). The host's builtin bridge spawns an
independent conversation in a workspace of the same registered project (the
same delegation rules as `spawn_session`; the conversation belongs to the
user once published) named `Doorstop review <UID>`, with the metadata
persisted as the public session entry.

After a successful insert the panel commits a quiet `ok` **review dispatch**
run record into its existing status bar (op `ask-review`, no exit code, no
output, no commit narration). The spawned row then announces itself through
the host's `session.created` event, so the panel neither navigates nor waits.

Degradation is explicit:

- **No extension installed**: line 2 is a self-sufficient instruction, so the
  agent reading the prompt as ordinary text performs the same review in the
  current conversation; the spawned row simply does not appear.
- **No dispatch bridge** (an older host): the extension reports "requires
  PI WEB's session dispatch bridge" in the initiating conversation and starts
  nothing.
- **A refused dispatch** (delegation tools disabled, project-scope refusal,
  oversized prompt): the bridge's rejection is reported verbatim as a message
  in the initiating conversation. The panel cannot observe it — with the peer
  operation retired there is no machine-readable channel back to the browser —
  so the chat reply is the failure surface, deliberately.

### Start setup session

The document-less workspace's **Ask agent to set up the project** button drives
the setup counterpart of the review dispatch, over the SAME bridge and error
reporting (`src/pi-extension/opendoor-setup.ts`, sharing the pinned channel and
emit/report helpers with the review extension in
`src/pi-extension/session-dispatch.ts`):

1. The button composes a two-line insert (status bar: a quiet `ok` **setup
   dispatch** run row, op `ask-setup`). Line 1 is the Pi prompt command
   **`/opendoor-setup`**; line 2 is the setup instruction
   (`setupProjectPrompt()`).
2. Sending the prompt hands the text to the extension's command handler, which
   takes the trimmed remainder as the spawned conversation's instruction (a
   bare `/opendoor-setup` falls back to the same instruction), names the
   conversation `Doorstop setup`, and emits the session-dispatch frame —
   deliberately WITHOUT `opendoor` session metadata: a setup session has no
   requirement UIDs to publish, and the review schema is the only one this
   package writes.

The setup instruction deliberately does NOT restate the bootstrap procedure
(the old `setupProjectPrompt` did, and contradicted the skill on one point: it
said to commit a root-level `.doorstop.yml`, while Doorstop v3.2 keeps that
file per document). It delegates to the **`doorstop-setup` skill** — the
single source of the procedure — while still naming the two ask-first
questions and their defaults (first document `REQ`, item text not shown in the
panel) and pinning the degrade-loudly behavior: an agent without the skill
stops and reports instead of improvising. That keeps the no-extension
fallback symmetric with review: the line-2 text is self-sufficient, so the
setup happens in the current conversation when the extension is not installed.

Degradation is identical in shape to review: no bridge (older host) → the
extension reports it in the initiating conversation and starts nothing; a
refused dispatch → reported verbatim in the chat. The spawned setup session
appears in the session list without an opendoor row label.

### One-click spawn is a host-feature dependency

Neither dispatch flow spawns on button press — for review or setup. The button
press only INSERTS the `/opendoor-…` command (the quiet `ok` dispatch run row
narrates the insert, not the spawn); the subsession starts when the prompt is
submitted and the extension's command handler emits the dispatch frame. The
host's browser plugin API (v5, 1.202611.x) offers no way to close that gap
from the panel:

- `PluginPromptEditor` has no send method (insert/replace only), and the panel
  context's `sessions` surface (`PluginSessionLifecycle`) manages only
  EXISTING sessions — no create/spawn.
- The server-side `PI_WEB_HOST_PI_SESSIONS_CAPABILITY` (`PiWebHostPiSessionsV1.run`)
  could start a session with a prompt, but the host's provider-cycle rule
  (`serverPluginRuntime.ts`) fails before start any provider-contributing
  server entry that requires a late host capability — which is exactly why
  `doorstop.ask-agent` was retired (permanent, see `src/server-plugin.ts`).
- A second server-only plugin entry (no provider, requiring the capability)
  is unreachable: the panel context carries only the package-paired backend of
  its own plugin id, and emitting the internal dispatch channel from the
  server side would improvise on a host-internal literal (out of bounds by
  this repo's charter).

A true one-click spawn therefore needs a host-side change: a browser-visible
session-dispatch surface (or a provider-cycle-safe path to the PI-sessions
capability). Both the review action-row entry and the setup button would adopt
it; until then, insert + submit is the supported flow.

### Metadata schema

Namespace **`opendoor`** under the host's public `SessionUiMetadata`
(persisted as the `pi-web.session-ui-metadata` custom entry, so it survives
reopen and archive). Schema 1 payload:

| Key | Type | Rule |
| --- | --- | --- |
| `schema` | number | exactly `1`; a future value parses to nothing |
| `op` | string | enum, currently only `"review"` |
| `uids` | string[] | 1..8 non-empty Doorstop UIDs, each ≤ 32 characters |

Only deliberately public data is published: the op enum and item UIDs —
identifiers already public in panel URLs and the UI. No item text, file
paths, CLI output, git identities, or settings. The server build is strict
(rejects junk before a session is touched); the browser parse is tolerant
(absent/foreign/junk/future data renders nothing), and the label renderer
treats every UID as untrusted (safe-token pattern + length bound, enum
whitelist) before it reaches a template.

### Reopen link

A row carrying valid `opendoor` metadata renders `${firstUid} +n` (the `+n`
suffix omitted for a single UID) with the full UID list as its tooltip.
Clicking it calls the label context's `navigate` with a complete destination
on the **row's** machine and workspace, `view: "workspace"`, the qualified
Requirements panel tool, and the panel's existing `uid` deep-link key — so
the reopened tab lands on the item detail pane. The label is built entirely
from the row's detached public metadata snapshot; it reads no transcript or
private conversation data.

### Lifecycle buttons

Beside the reopen link, a labelled row renders two small `<button>` elements
over the host's optional session-lifecycle surface
(`PluginDiscoveryContext.sessions`, added in 1.202610.9; absent on older hosts,
where the row keeps the reopen link alone): a **pin** toggle on every labelled
row, plus **archive** on active rows or **restore** on archived rows — never
both. The gate is pure at render time (`session.archived` is on the row
snapshot); every lifecycle call happens in the click handler, never in the
label's `items()` render callback.

The pin toggle reads the live `pinned` state (`sessions.get` — the row
snapshot carries none) and then calls `pin` or `unpin`. Archive refuses while
the review is still running: `runtime === "busy"` is read from the catalog's
session snapshot (`catalog.sessions.get`), the only surface that carries it,
since the lifecycle state exposes just `pinned`/`archived`. It also refuses a
row still waiting for session creation (`session.pending`) and treats an
unreadable catalog snapshot as "cannot prove idle", archiving nothing. Clicks
prevent the
default, stop propagation, and never navigate; the promises are fire-and-forget
with swallowed failures, so a refused or failed lifecycle call can never break
the reopen link — the host's own row update is the success signal.

### Capability floor and degradation

The opendoor **server** entry declares no capabilities (`requires`) and no
`start()`; it loads across the plugin's whole supported range. The
capability-driven `doorstop.ask-agent` peer operation it once carried was
unreachable by construction — PI WEB rejects a workspace-provider-contributing
entry that (transitively) requires a late host capability — and has been
retired together with its dispatch module.

The **1.202610.x floor** therefore applies only to the features that need that
release: the public `SessionUiMetadata` entry, the session-list label
contribution, and the per-session extension dispatch bridge. On an older
daemon the server plugin still loads and the panel works fully; the extension
reports the missing bridge in the conversation, no metadata is ever
published, and the labels stay inert. On any host, absent/malformed metadata
renders no label — older browser hosts that do not support session labels
simply ignore the contribution. A sessiond restart (server side) plus
`/reload` in each idle conversation (extension side) is what loads the
change.
