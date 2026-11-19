# opendoor — feature spec

`opendoor` is a paired PI WEB plugin that surfaces Doorstop requirements in
the workspace (Requirements panel, item state, CLI actions). The repository
README summarises the plugin; this file carries the focused feature specs.
The sections referenced from the README (§5 architecture, §6 requirements
state model, §7–§8 UI/actions) predate this file and are documented in the
README and the module headers under `src/`; the section below is the
authoritative spec for the public session-metadata / session-list row-label
pairing.

## Session metadata and session-list row labels

The flagship pairing for PI WEB 1.202610.x: a review conversation started
from the Requirements panel publishes namespaced public metadata with the
conversation, and the session list renders a compact row indicator that
reopens the Requirements tab on that item — including for unselected and
archived rows, and with no live Pi connection.

### Start review session

The item palette's **Ask agent** menu carries one entry, **Start review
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
capability). Both the review palette entry and the setup button would adopt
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
