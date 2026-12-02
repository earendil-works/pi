# p3 decisions

The owner's decisions for p3, newest last. Chord decisions are in `packages/chord/docs/decisions.md`; the working
rules are in `workflow.md`. An entry marked **(Superseded …)** is kept as the record; the entry it names wins. Paths in
older entries that say `docs/<file>` or `apps/p3/docs/<file>` now are `apps/p3/docs/archive/<file>` (moved 2026-11-14).

- **(Superseded by "p3 lives on main", 2026-11-07.)** **Work on branch `p3` in `/home/badlogic/pi`, no worktrees (owner, 2026-11-06: "no worktree. work in a branch in the
  pi folder"):** the shared checkout is switched to `p3`; p3 work, and Chord changes p3 needs, are committed there and
  pushed to `origin/p3`; Chord changes are brought to main afterwards. Build subagents work in the same checkout.
- **p3 lives on main (owner, 2026-11-07: "switch to main, p3 can live there too, branch sucks"; supersedes "Work on
  branch p3"):** `apps/p3/` on main of earendil-works/pi; commit only your own files, never `git add -A`.
- **Reloads first (owner, 2026-11-06: "first order is actually the whole reload shit. that needs to be smooth and
  perfect ... keep [server restarts] to its absolute minimum"):** base code is vocabulary (the API re-exports Chord's
  plugin surface once; the principal, `defineFacet`, host kinds; the start script, the worker entry, a web entry
  rendering one slot); every behaviour, the page's shell included, is a plugin. Registry tokens, contracts and helpers
  live in the contract file of the plugin that serves them. An object owning a native sits in a small plugin of its
  own; the logic around it in other plugins, read at use. A step is done only when editing each of its plugins during
  use loses nothing and leaves the kit's restart mark (`plugins.state.base`) false.
- **(The step order is superseded by `slices/`, 2026-11-14; baby steps stand.)** **Baby steps (owner, 2026-11-06: "we want baby steps, not humongous steps, we should start with something
  simple"):** step 0 is the kit server (own port and data directory), the owner's sign-in and one page plugin showing a
  value from a server object, done when editing it on the page and on the server reloads it in place without a
  restart (the reload test every later step keeps green). Then one small step each: a session list, a session worker,
  the harness with a fake model and a minimal chat, real models, and on. The first spec draft (the whole skeleton at once)
  moved to `docs/map/`: a map of where the steps lead, not a spec.
- **(Superseded by "The principal is identity only", 2026-11-13.)** **Principals are `server`, `worker`, `user`, `guest` (owner, 2026-11-06):** `{ kind: "server" }`, `{ kind: "worker";
  session }`, `{ kind: "user"; id }`, `{ kind: "guest" }` reserved until sharing is designed. The owner is the first
  user: the kit's owner link signs in as the user p3 names (Chord decision "The kit's owner is a principal the app
  chooses").
- **Keep the app kit, change it where it does not fit (owner, 2026-11-06: "ok"):** p3 starts with `startServer` and
  `startWorker`; gaps found (the owner principal; later a plugin's access to its host's store and root scope,
  keep-alive counts from plugins, an "apply changes" object) are fixed in the kit, each a Chord decision.
- **UI is contributed from a plugin's facet (owner, 2026-11-06: "A"):** a page or terminal plugin contributes its
  components from its facet's setup; objects in a page supply data (held with `useHold`), never the UI itself. Reason:
  a facet's contribution is swapped in one update on a reload, always styled; an object's UI stays old until its
  successor is live and can show unstyled meanwhile (Chord decision "A restarting page object's old UI may show
  unstyled").
- **Code is committed only after the owner reviewed it; docs, specs and decisions without (owner, 2026-11-06).**
- **Base entries are named after what they are (owner, 2026-11-06: "i want things to be named after what they are"):**
  `server.ts` (the server: `startServer`), `worker.ts` (a session worker: `startWorker`), `supervisor.ts` (runs the
  server as a child and starts a fresh one on request or after a crash, so "restart needed" can be acted on from the
  page); the `p3` command runs the supervisor. To be specified in step 0b.
- **Startup building is measured with telemetry (owner, 2026-11-06):** spans for a server start (store, each base
  build, plugin discovery, each plugin build, the load), each worker start and each Apply, in the kit's telemetry
  store; to be specified as a small Chord change.
- **Requirement for the skeleton: groupings and views are plugins (owner, 2026-11-07, relayed by session cbe4592b from
  the owner's discussion with Christian, Max and David):** plugins contribute kinds of groupings (sessions per
  env/cwd, projects, Discord servers, recent, ...), each grouping any addressable thing (sessions, envs, MCP servers,
  project files) and rendering its own header and extras, without stepping on other plugins' groupings. Selecting an
  addressable thing shows a view of it that plugins define: the main area is not always a transcript (an env: a file
  browser, terminals, later VNC). Transcripts stay central; layouts must allow less transcript (an agent may compose a
  view). The container (a sidebar or not) is open. Skeleton consequence: the page's route is a `(kind, id)` of an
  addressable thing, the main area renders the view registered for that kind, group kinds and views are registries (web
  and terminal). Access policies are out of scope for now but must fit later (session resources). Sketch: session
  cbe4592b's artifact `p2-sidebar-groups`.
  Addendum (owner, 2026-11-07, relayed by cbe4592b): go radical. The layout itself is plugin-defined (sidebar +
  transcript + panel is one layout among others, shipped as the default "so as not to rattle cages"); the data model of
  addressable things, groupings and views is the point and must allow free composition, also where the terminal cannot
  show all of it; access control (which resources a project or session may use, who may see or do what) must attach to
  the same model later, not be designed separately.
- **No per-run authority; what is brought into a session is the control (owner, 2026-11-08: "there is no point in trying
  to prevent prompt injections. that's why one should be able to define what is brought into a session"):** everyone
  who may send in a session uses every resource in its selection, whoever started the run (as decided earlier: `origin`
  is out, illusory against prompt injection). The stress test's "authority per run" gap (`model-stress/report.md`, both
  reviews) is dropped; defining a session's resources (projects, lock-down, what is brought in) is the mechanism.
- **(Superseded by "Locks" and "Direction", 2026-11-13: one owner, only people confined, locks instead of resources and a policy plugin.)** **Resource model direction (owner, 2026-11-08, voice walkthrough; to be specified and reviewed against p2's
  features, then explained):** users (including a reserved instance user for company resources); resources, each owned
  by one user, with its own login or none, never changing whose login it uses (Cristina's own Radius login is her own
  resource); users create resources only for themselves, admins for the instance user; plugins create their built-in
  resources (tools, prompt sections: one Durable extension = one resource) for the instance user when installed.
  Groupings are plugin-defined and only show things (any number per session, computed like folders/recent or curated
  like projects); a grouping "with resources" keeps its own resource list in its own plugin and tells core how to read
  it; a session has exactly one resource source: its own list, its owner's defaults (the rule "everything I own plus
  every instance resource I may use", so new tools appear by themselves) or one grouping with resources (one field on
  the session: the invariant is structural). Everyone who may send in a session uses its whole list (no per-run
  authority). One replaceable policy plugin (a registry with one provider; built-in default: the single user may do
  everything) guards create, bring, add-member and similar typed operations through one guarded step in core; plugins
  never know about ACL, SAML or Radius; the UI only renders server views (e.g. a per-user list of creatable kinds
  computed with the policy). Workers follow their session's list live; the harness lets in only extensions whose
  resource is on it (and belongs to the contributing plugin); resource plugins' per-session server views check the list.
  Configured resources cover fine-grained cases (conversation access to one session with chosen actions, expiring list
  entries). Rendering: renderers per contract and form (row, card, detail, ...) from any plugin, detail views assembled
  from panels several plugins contribute. No stringly-typed APIs.
- **(Superseded by "Session data on the server as host-keyed documents", 2026-11-09.)** **Session metadata store on the server (owner, 2026-11-09, voice):** a session's data lives in one of two places, and
  a plugin picks one per fact. (1) The **session metadata store** on the server, provided by the base: everything about
  a session that is needed while its worker is not running (title, pin, archive, location, a Discord channel binding, a
  plugin's labels or settings for that session). Any plugin writes to it under its own typed key per session (a token
  defined once in its contract file with a name and a schema, like `defineDocument`); server code reads and writes it by
  session id without starting the worker; the worker reads its own session's metadata through a view and writes through
  server methods (one writer: the server). A rename is one server write. (2) The **session's own store**: everything
  only used while the worker runs (transcript, Durable state, a plugin's working data). Never keep the same fact in
  both. Export of one session = its store plus its entries in the metadata store; import writes both back and resolves
  references to instance things (environment, providers). Sessions stay self-contained as a unit; no tagging of
  arbitrary tables, no pending edits. Replaces the split proposed on PR #11951 (comment 6737930304).
- **Backups, not session sync; one format (owner, 2026-11-09, voice):** no per-session sync and no synced read-only
  copies elsewhere (a session without its instance, its environments, providers and plugins, is useless; the use case
  is working with a session, never reading it remotely). Radius offers whole-instance backups (the server store and all
  session stores together) and restore onto a new machine. The **sync format** of Chord's stores stays the one format
  for both backups and exports (a single session's export: its store plus its session metadata entries): it encodes
  every kind of data the core stores hold, plugin data included, and we bet on it.
- **Session data on the server as host-keyed documents (owner, 2026-11-09, supersedes the typed metadata store of the
  "Session metadata store" entry):** each plugin keeps its per-session server data in its own server object as Chord
  documents or table rows keyed by the session's host address (`defineDocument(..., { keyed: Session })`, table columns
  `host(Session)`; Chord decision "Documents and table rows can belong to a host"); its worker part follows its own
  document through its own view (pinned with `at(Session({ id: principal.session }))`). Export of a session = its own
  store + every server record and row belonging to its address, in the store archive format; import into a non-empty
  store refuses, replaces explicitly, or copies under a new id; delete retires them. The rule stays: anything needed
  while the worker is off lives on the server, the rest in the session's store, never both. No central metadata store,
  no `metadataOf`, no export callbacks.
- **Efficiency is a requirement (owner, 2026-11-09):** p3 must be extremely efficient: dozens to hundreds of session
  workers on one reasonably beefy machine, and a super snappy UI. Every design and build step states its memory per
  worker, its startup cost and its bytes on the wire for common UI actions (switching sessions and conversations),
  and measures them; findings of p2's perf work (session "fucked up perf", subagent `worker-mem`) feed p3's design.
  Any Chord change made for performance (for example references sharing or keeping replicas) must keep Chord's
  correctness guarantees and goes through the full review.
- **Tests are isolated and deterministic (owner, 2026-11-09, after p2's subagents test race):** each test case gets its
  own session (and its own subagents, conversations and stores); nothing a case leaves behind is visible to the next.
  The fake model answers what the test scripted for each request, deterministically, never "whatever came last"; a
  request it has no script for fails the test. A test waits for an effect it caused (an entry newer than its own input,
  a result of its own call), never for a pattern that may already be there. A failure under load is a bug until its
  root cause is known.
- **(Superseded by "The agent writes plugins" and "Artifacts and views".)** **A view's frame is a Chord client with a view principal and its own socket (owner, 2026-11-10):** agent-made views
  run in sandboxed frames that connect to the server with their own link, authenticated by a short-lived token scoped to
  the view, as a principal `{ kind: "view", session, view, for }` that never gets the viewer's powers; objects serve view
  variants (the room for real-time collaboration among them). One WebSocket per view, not piggybacked on the page's:
  a fast view never queues behind the page's traffic; piggybacking (a weaker principal for a relay's origin) waits for
  a case. Details: `views.md` §4a.
- **Read-only sharing (owner, 2026-11-11: "we obv want read-only sharing"; merged.md §4 question 2):** a session can be
  shared with a viewer who reads everything and sends nothing (`mayView` without `maySend`), besides full participation.
- **The agent writes plugins; sketches stay single-player (owner, 2026-11-11: "radical idea: this is all fucking
  stupid. what if the agent had a tool to write/edit the contents of plugins directly"):** anything an agent builds that
  is multiplayer, persistent or needs rules (games, shared boards, Max's glyph editor) is a plugin the agent writes and
  applies itself, with a server object, typed contracts and Chord state and events, whatever environment the agent
  otherwise works in. The trust boundary is access to the server; prompt injection through ingested content is an
  accepted risk (it already applies when the agent works on the server machine), and a guest who may send can already
  have the agent run `bash` there. The plugin tools are ordinary tools in the session's selection: a locked-down
  session does not get them, as it does not get `bash`; no extra apply gate. Sandboxed HTML views remain only as
  single-player artifacts. Dropped: the generic room (p2 rooms v1 stays as a playground), the rooms v2 leader design
  and the rooms v3 sequenced model (`apps/p2/docs/rooms-v3/`, kept as the record of the use cases), view principals for
  sketches, and views.md's two-tier decision for agent-made views. First built in p2.
- **Artifacts and views (owner, 2026-11-12; p2 builds it first, p3 takes the same structure with rough edges sanded
  down):** each plugin owns its per-session data, keyed by the session's host address on the server (export, import and
  delete carry it; versions are the plugin's business). A web registry `ArtifactKinds` (title, icon, live
  `useItems`/`useCount`, optional `Row` and removal, the view kind that opens an item) collects listable items for the
  artifacts sheet and button; `ViewKinds` only gives panes (`PaneProps` `item`, `inline`). Inline artifacts are a tool
  card rendering the item's pane, mounted only while visible. Plugin tools are code-mode only, grouped by the code-mode
  namespace their extension declares (description in the prompt, instructions on demand); the prompt lists namespaces
  from configuration so it stays stable when servers connect. Supersedes "A view's frame is a Chord client with a view
  principal" and drops rooms and the view library. As built in p2: html artifacts keep the custom views' page API
  (`window.p2view`, state per artifact); a reader who may not change the session's views opens an item in the
  artifacts side panel on their own device; a session's clone and fork copy its artifacts.
- **(Superseded by "Locks" and "Direction", 2026-11-13.)** **Instance resources, not an instance user (owner, 2026-11-13: "an instance user seems stupid. instance resources
  make more sense"; refines "Resource model direction"):** a resource's owner is `{ kind: "user", user }` or
  `{ kind: "instance" }`. Resources plugins create when installed (tools, prompt sections) and company resources (a
  shared login, a team server) are instance resources; the policy plugin decides who may create or bring them (default:
  the single user may do everything). No pretend user appears in lists, presence or audit.
- **(Withdrawn later on 2026-11-13: "settings are garbage"; replaced by "Apps are plugins; users and guests are the confined people" below; org-managed Pis to be redone on apps.)** **Org-managed Pis through managed settings (owner, 2026-11-13: "I'm in favor of the Opus model ... it just needs to
  be flexible"; supersedes the policy plugin of "Resource model direction" and the company resources of "Instance
  resources"):** one Pi per person; everything an org wants is a setting. Plugins declare their configuration with
  `defineSetting` (a name, a schema, an initial value, merge `value` or `entries`) in their contract file; the base keeps
  the member's values and every write goes through `Settings.set` (the page, the agent's tools, other plugins). The
  org's values form one managed layer that gives any setting a value with lock `default` (a starting point; org
  entries sit beside the member's, read-only) or `locked` (only the org's value counts; the member's values are kept
  and ignored); `set` refuses a locked setting or an org entry with the error code `managed` ("Managed by Acme").
  Provisioning and deny lists are the same data; there are no operations, levels, rule tables or policy functions.
  A machine is enrolled by a root-owned file at a fixed path (`/etc/p3/enrollment.json`: org, server, org key,
  allowed plugin sources; no secrets); an enrolled Pi stays locked (gate `pending`: no sessions, only the app root
  loads, settings at their initial values) until its first sync with the org server (Radius) delivered a profile
  signed with the org key and bound to the member and the Pi, the required plugins installed at pinned refs and
  hashes, and the profile was written as the cache; later starts open from the cache and follow updates live
  (settings first, plugin additions once installed). Gate states `unmanaged`, `pending`, `ready`, `stale` (optional
  `maxOffline`), `revoked`. "No agent-written plugins" means only approved builds load (`p3.plugins.own`). In-process
  checks are guardrails against the member's agent and well-behaved plugins; sharing, peers and org models are
  enforced at Radius from the same profile. Kit change: `startServer` takes plugin roots and an `admit` function.
  Needed in the base now, before any org: the settings mechanism as the only configuration (no plugin JSON files),
  the `managed` error, installs and Apply only through the base, the sharing and peer audience settings, and a gate
  that is always `unmanaged`. Company resources (a shared login, a team server) are org-managed entries of the setting
  that holds them; no policy plugin decides who may create or bring anything. Design: `org-managed/book.md`.
- **(Superseded in its principals and session check by "People, apps and locks" and "The principal is identity only"; apps as trusted plugins stand.)** **Apps are plugins; users and guests are the confined people (owner, 2026-11-13: "an app is code, which creates
  layouts/views/objects it needs, and can reuse existing shit"; "the point of apps is that I the owner can construct
  it such that members (users) can only access what I give the app and its sessions"; "no defensive shit" for privacy
  against the owner; supersedes "Org-managed Pis through managed settings" of the same day):** one Pi, one owner, who installs every plugin; apps (the robot for his son, family, a football
  club, coding as the built-in app) are plugins and trusted: they call each other and any plugin freely. Only people
  are confined, by their principal: `owner`, `user { app, id }` (a member of one app's own user pool: invited by the
  owner, signs up on the app's page, configured by the owner per app), `guest { id, sessions: read | write, revision }`
  (p2's guest, from the same invite and sign-in path). Every object serves only the principals it knows (deny by
  default); users reach the rest through their app's objects (a remote object for users, the app's local store acting
  as the host behind it). One session check for every session view and object: the owner always; a user if the
  session's app says so (`Apps` registry: id, title, layout, `access`); a guest from its principal. What an app's
  sessions get is its worker facet's harness filters. For users the check depends on data, so it never runs in a
  factory: it runs in the session worker's route `authorize`, in methods and derives at use (workers ask the server's
  `SessionAccess`), and in HTTP handlers. Each app's own access rules are its own objects (her journal
  keyed by her id). Privacy against the owner is only an app's UI courtesy (he owns the machine and the code; no base
  machinery). Design and gaps (kit: per-app user pools and invites, revocation, current principals; harness:
  `scope.app`, fixed folder): `apps/book.md`.
- **(The person principal with roles, sessions and revision is superseded by "The principal is identity only"; locks are refined by "Locks".)** **People, apps and locks (owner, 2026-11-13, evening; supersedes the per-app user pools of "Apps are plugins; users
  and guests are the confined people", and with it `self.choose`; replaces the settings layer of "Org-managed Pis"):**
  everyone besides the owner is a **person** `{ kind: "person", id, name, roles: app → role, sessions: id → read |
  write, revision }`, rights in the principal as p2's guests ("maybe guest is sufficient"); a change bumps the
  revision and revokes. Identity is pluggable (providers with server, web and terminal parts); by default Radius
  (verified email; Google/GitHub at Radius) and this device; more devices by pairing. A session belongs to exactly
  one app; any app may show any session; the owner always passes. Lockdown is **locks**: a plugin declares a switch or
  a limit (`defineSwitch`, `defineLimit`: schema, open, closed, narrow), registers it with the server (`Locks`), and
  enforces it where it hands things out; layers company (the org profile: initial copy on disk, then Radius) > Pi >
  app (the app's code defaults, then the owner's app sheet) > session, only narrowing; one sheet per scope for
  technical owners, with the agent's help (`locks` tools). Plugins outside Pi's own root get a plugin switch per app
  (`otherPlugins: "on" | "off"` in the app, the owner chooses the apps on install); base plugins declare locks. Radius
  learns the locks from member Pis' reports and by loading selected plugins' server facets in a sandbox. Design, kit
  changes, open questions: `people/book.md` (second edition). The owner: "this still seems overly complex".

- **Direction (owner, 2026-11-13):** one Pi per person, one owner who installs every plugin; plugins (apps among them)
  are trusted code; only people are confined. Pi must be "super malleable, with basic primitives that allow almost
  everything": keep extension points cheap. Colin's plan: Dec 1 Pi Roam, Dec 18 Org Devices (each member their own Pi
  on an org machine), February hosted.
- **The principal is identity only (owner, 2026-11-13, late; supersedes the person principal with roles, sessions and
  revision of "People, apps and locks", the stamped principals, session lists in the principal and string-encoded
  session ids discussed that day):** `{ kind: "owner" }`, `{ kind: "person", id, name }`, plus `worker { session }`
  and `server`. Roles, shares and private sessions are data of apps and plugins, read live by admissions (below); a
  role change bumps no revision and revokes nothing. Identity is pluggable: identity-provider registries the people
  plugin owns (server; a web button; a terminal flow optional, a pairing code by default); built in: Radius (a
  verified email; Google or GitHub happen at Radius) and this device; more devices by pairing. No defensive machinery
  against the owner (privacy from him is an app's UI courtesy). A session's agent reaches other sessions only as its
  session's lock `conversations.reach` allows; it inherits no rights from its creator or sender.
- **Apps and sessions (owner, 2026-11-13):** an app is a plugin (its layouts, views, objects; it reuses any other
  plugin's); coding is the built-in app. A session belongs to exactly one app; any app may show any session; moving a
  session to another app is allowed (its app is a fact admissions read live; the locks of the new app's layer apply
  from the next turn). `defaultApp`: a Pi setting, per person a preference; new sessions without a choice and the start
  page go there; fallback coding. An app may admit another app's people (the robot lets family members watch).
- **Admission before the factory (owner, 2026-11-13; Chord):** `host.serve(Type, factory, { admit })`; `admit`
  declares references, registries and derives and returns a watchable `allow(level) | deny(reason)`; the factory gets
  the level. Design: `packages/chord/docs/admission/design.md` (reviewed by Opus, Astra, Sol, Fable; Fable's round 2
  not yet folded in). Open for the owner: the staging rule, dropping last values on a denial, the route staying coarse
  (recommendations in slice 4's brief). p3 use: `SessionsStore.facts` (keyed, server), `SessionAccess { session,
  person }` (server, held by the session's worker), each app's `access` rule in the `Apps` registry.
- **Locks (owner, 2026-11-13; refines "People, apps and locks"):** design in `archive/locks/design.md` (with Fable's
  review, slice 6). A plugin declares a lock (id, title and description as `MessageData`, schema, open, closed,
  `narrow`), registers it with the server (`Locks`), reads it (`lockValue`, `lockValueFor`) and enforces it where it
  hands things out; locks are static declarations, runtime things are values. Layers org > Pi > app (the app's code
  defaults, then the owner's app configuration) > session, only narrowing; one sheet per layer; `LockEditors`; the
  agent's `locks_*` tools from the owner's sessions. Locks take effect from the next turn: a running turn keeps its
  snapshot, no check at the call ("that's not a security boundary we need"). Plugins outside Pi's own root have a
  plugin switch per app and session (`otherPlugins: "on" | "off"` per app, the install dialog chooses the apps; an
  app's own plugin is always on); base plugins have none; an org's ban is the loader's admission. Every user-visible
  text in p3 is a message (`MessageData`, rendered per viewer); Radius gets the texts in reports. Radius learns locks
  from member Pis' reports, or when the admin says "analyse this plugin" (Radius loads its server facets in a sandbox
  and collects its `Locks`). Open: candidates (the sheet's possible values; Fable proposes a function next to the
  lock, called when the picker opens), the page side of the plugin switch, the kit and Radius changes.
- **The org profile is the top layer (owner, 2026-11-13):** enrollment file on disk (an initial copy), then what Radius
  delivers, signed, cached, followed live (`archive/org-managed/book.md` for enrollment, the gate and machine
  lock-down; its settings layer is superseded by locks).
- **Process rules (owner, 2026-11-13):** read docs and code in full before designing; never present invented APIs
  (every function shown is real, with its file, or defined right there); mark code BUILT or PROPOSED; never write
  about competing products in public repos; handoffs start with "Read first, in full"; docs may be committed, code
  only after the owner's review.
- **Tool access (owner, 2026-11-06, recorded in the archived handoff of that day):** a turn's `origin` (owner-only
  turns) is out, illusory against prompt injection; a tool's `scope` stays (structural: main conversation, subagents);
  no new fields on tool declarations; no hardcoded tool lists; script-only tools through Durable's
  `callers: ["tools"]`; without code mode the extensions registry's compose applies the `tool_search` fallback.
- **Models and credentials (owner, 2026-11-06 and 2026-11-07):** plugins can provide model providers; workers get only
  the access tokens of their session's providers, as view state, and the server refreshes them; each config file has
  one owner on the server, others follow its state and write through its methods. Third parties integrate sign-in and
  accounts; a plugin uses an account for an MCP sign-in or a provider (`archive/accounts/book.md`).
- **No per-user environments (owner, 2026-11-10, repeated 2026-11-13):** a session in any app may use every
  environment of the Pi; an app may limit its sessions to one; separation beyond that is a separate Pi.
- **Rejected (owner, 2026-11-13; do not propose again):** managed settings (`defineSetting`, a managed layer), a plugin
  manifest in `package.json`, per-plugin "features", permission levels, operation registries and policy rule tables,
  resource rows, a `plugins: { only }` list in app code, a generic "pick plugins per session" sheet, per-app user pools
  with `self.choose`, stamped principals, session lists in the principal, session ids that encode their app.
- **Two research notes stay in the repo (owner, 2026-11-13):** `archive/hermes-opencode-teams.md` and
  `archive/openclaw-teams.md` predate the rule against writing about competing products in public repos; the owner
  kept them. Nothing new of that kind goes into the repo.
- **Docs, slices and the workflow (owner, 2026-11-14):** `apps/p3/docs/` holds only the current working set
  (`README.md`, `overview.md`, `names.md`, `workflow.md`, `decisions.md`, `slices/`); everything older moved to
  `archive/`. p3 is built in small slices, each with a brief; before a slice is built its brief is filled out in
  detail; then build, review by Sol, Astra and Fable, fix, review again, fix, a walkthrough, and the owner's review with
  Fable; work stops whenever a decision comes up (`workflow.md`). The p3 session is the builder. Names are one per
  thing, everywhere (`names.md`): `transcript` (not chat), `person` (not user or guest), a run is the agent's work from
  an input to its answer, a turn one assistant answer plus its tool calls. Fast and low memory is a goal: every slice
  measures worker start, idle RSS, server start and bytes on the wire (p2's worker starts take seconds on the phone).
  The kit's plugin loading is kept.
- **No worktree (owner, 2026-11-14):** p3 is built in the shared checkout `/home/badlogic/pi` on main, as decided on
  2026-11-06 for the then branch; commit only your own files. The resource model stays superseded by locks: Fable's comparison
  (2026-11-14, private: `research/p3-people-2026-11-13/resources-vs-locks-adm-fable.md`) recommends locks (one owner
  leaves only restriction; several times smaller to build and for plugin authors) and three of its ideas for locks,
  open in slice 6.
- **Slices give p2's features, clean (owner, 2026-11-14: "we need a clear spec for each slice that ensures we have the
  features of p2, but clean and extensible where appropriate"):** no audit of the conversation's history ("we'll
  encounter shit anyways"); instead each slice's details start with p2's features in its area (p2's code, the
  functionality map `apps/p2/docs/p3-functions/`), each built, carried to a named slice, or proposed to drop.
- **Fundamentals first; Chord fixed from an analysis of all features (owner, 2026-11-14):** p2's features first, then
  what p3 adds (admission, people and apps, locks, org), each a small, finely scoped slice built and iterated until
  clean ("on paper is useless" for p3's features). How Chord must change comes from Fable's analysis of p2's features
  and p3's planned ones: the small set of primitives that lets all of them be built cleanly ("directionally chord is
  likely ok, unless fable has a brilliant new idea that simplifies everything").
- **Recovering a person who lost their only device (owner, 2026-11-14):** a person signed in on one device only (no
  identity provider, no paired device) who loses that sign-in cannot get back in alone; that is accepted, as long as the
  owner can send a new invite that binds to the same person (their sessions and data stay theirs). Slice 5 builds it.
- **Persons, guests and links (owner, 2026-11-14, voice):** there is one kind of person; what a person reaches is data,
  never their principal. The principal kinds stay `owner`, `person`, `worker`, `server` (no `guest` kind: a kind of its
  own would make every plugin care). Two kinds of rows point at a person: an app membership (person, app, role) and a
  session share (person, session, read or write); anyone may have both. A session shared with someone already on the
  Pi needs no invite: a share row is added. One link mechanism with a target and a use rule: an app invite (join app
  X as role R, single use by default) and a session share link (session S, read or write, reusable until revoked, as
  p2's share link). Opening a link: sign in as yourself, or pick a name, which creates a temporary person (device
  only, marked as made by that link). Every share made from a link points back to it; revoking the link deletes them
  all, and every temporary person who came only through it is deleted with their sign-in ended; changing the link
  from write to read changes all its shares. What a deleted person wrote stays readable (entries store the author's
  name). A temporary person may bind a Radius login (to sign in on other devices); that does not make them permanent:
  only something the owner gives them (a membership) keeps them when the link goes.
- **Admission returns the variant (owner, 2026-11-14, voice; refines "Admission before the factory"):** `admit` takes
  the principal, reads the data it needs and returns a variant or a denial; the factory builds that variant. No
  separate "level" vocabulary. Many plugins in one session ask the same question, so the sessions plugin answers it
  once (read or write, from the app's rule and the shares) and each plugin's `admit` turns that answer into its own
  variant. Plugins never look at principal kinds; app-specific permissions (a coach and a player) live only in the
  app's own plugins and their own admissions.
- **Admission hands the factory its data (owner, 2026-11-14, voice; supersedes "Admission returns the variant" of the
  same day):** factories are synchronous, so admission is where data about the caller is read; it returns a typed
  value the contract declares (the variant one field of it, plus what the object needs about this caller: role, team,
  memberships), and the factory gets that value. Equal values change nothing; a different one rebinds. Every object
  type may take an admission, an app's own stores and objects included; an app defines one and reuses it. Recorded
  in `packages/chord/docs/admission/design.md` §0 with its open points.
- **Slice 0 changes Chord first; the kit moves into p3 (owner, 2026-11-14):** before slice 1 is redone, a Chord slice
  ("slice 0") adds admission that hands the factory a typed value and named queries any object on the store's host
  can run live (range, total). Its design is reviewed by Opus, Sol and Astra (twice) before the owner; a concise
  explainer of the additions follows the reviewed design. The app kit (`packages/chord/src/node/app`) is copied into
  p3 as base code and changed there; Chord keeps its general components (workers, HTTP, plugin loading, surfaces);
  the kit stays in Chord only while p2 uses it and goes when p3 is done (supersedes "Keep the app kit, change it
  where it does not fit", 2026-11-06). No deadline planning from agents' estimates ("agents suck at estimates").
- **A session's state and last touch are session facts (owner, 2026-11-14):** working, waiting, settled, failed and
  the last-touch time are columns of the session row, owned and written by the sessions plugin on transitions; the
  status plugin keeps only hot details (current step, progress). Script rollups may come back later over the active
  set only (open).
- **A plugin guide for agents (owner, 2026-11-15):** p3 gets a guide for agents (and people) writing p3 plugins, as
  `packages/coding-agent/docs/extensions.md` is for extension-writing agents: the few patterns a plugin needs (a store
  and its named queries, a view with its admission, a list, a contribution), each as a complete example, the rules and
  the footguns. It is its own slice (23, after locks), written as the API settles and kept current with every slice. It is also
  the test of whether Chord apps are easy to reason about: a fresh agent given only the guide writes a few plugins
  (a private journal, a sidebar grouping, a shared board), and the lines, concepts and mistakes are counted.
- **Pluggable worker runners (owner, 2026-11-15):** where a session's worker runs is a plugin: a runner registry in
  p3's kit, local fork the default, remote machines next, Durable Objects once their profile is decided. A runner is
  easy to write and gets everything from the server (the full worker bundle, then changed plugin bundles as rollout
  steps, start data). One runner may host several sessions. The server as the hub is the scale-up bottleneck; a
  solution is wanted later, not now. Slice 24.
- **Stale workers are Chord's problem (owner, 2026-11-15):** no plugin checks whether a call comes from a worker that
  is gone. The workers component closes a worker's link and aborts its calls before it publishes the exit or starts a
  successor, and records each running worker's incarnation before its first call. p2's hand-written generation
  checks become unnecessary (bookkeeping that is not a staleness check stays).
- **The p3 kit, slice 1 redo (owner, 2026-11-15, decisions A to F):** the kit copied into p3 is typed to p3 (no
  principal parameter; it imports p3's name, API, kinds and principals; `startServer` takes only `dataDir`, `root`,
  `listen`, the session worker kind and `onError`) and keeps only what slice 1 uses (later slices add back what they
  need). `forward(store, Remote, variant, own?)` takes the members a view implements itself as a fourth argument. A
  session's state and last touch have no writer before the harness (slice 3). p3's own names in the kit (`p3.info`,
  `p3.sign-ins`, cookie `p3-sign-in`, `/_p3/owner`): a browser shares cookies across ports of one host. p3's default
  data directory is `~/.pi/p3`. `forward` reads a contract's member names through Chord's `memberNames(contract,
  variant)`.
- **p2's plugin patterns, fixed (owner, 2026-11-15; reviewed by Fable, Sol and Astra):** views of a store are
  explicit remote contracts filled by `forward` (never a public contract derived from a store); a contribution that
  needs a reference or a native uses p3's `contribute` helper; one audience per contract (workers and the server get
  their own contracts; variants are levels of one audience); `useVariant(ref, variant)` in `chord/react` and the
  terminal scope, typed, the UI's way to read a variant (a UI-only exception to Chord's C15); stale-worker checks are
  Chord's (decision "Stale workers are Chord's problem").
- **Chord is cut down at the end, if needed (owner, 2026-11-15):** no removal of Chord parts (jobs, sync, telemetry
  ingest) now; a size audit only once p3 is built, and only where needed.
- **Walkthroughs make the owner the owner (owner, 2026-11-15):** a slice's walkthrough exists so the owner understands
  what was built, how and why, in full: self-contained (no source access assumed), code over prose, the list of every
  file created and touched first, creative where that explains better (`workflow.md`, step 7).
- **p3's practices on Chord (owner, 2026-11-15):** `chord-practices.md` holds the shape of a p3 plugin, the rules and
  the mistakes made with their fixes; it is read before every slice and in every handoff, and kept current.
- **The builder (owner, 2026-11-15):** the p3 session is the builder from here on; subagents review (and research).
- **Sign-in with Radius comes right after slice 1 (owner, 2026-11-15):** its own slice (25), with a small web and
  terminal scaffold and its own plain styles until Elanor's components arrive; the research is private
  (`/home/badlogic/chord-notes/research/p3-radius-signin.md`).
- **Slice 1's review round 1 (owner, 2026-11-15):** the p3 kit has exactly one worker kind, sessions
  (`src/kit/session-workers.ts`). A sign-in that ends (revoked, or expired unused) closes its own links at once,
  through the close function Chord's HTTP component now hands `links.opened(request, principal, close)`; not through
  `host.revoke`, which ends objects by principal and so would end the owner's shared objects for every device.
- **The basics before iterating (owner, 2026-11-15):** slice 26 (the release build, the shipped package
  `@earendil-works/p3` with types third-party plugins type-check against, the `p3` command with `server`, `status`,
  `stop`, `restart`, a background supervisor, and several Pis on one machine by `--pi`/`--dir`), then slice 27 (a
  terminal client scaffold that `p3` connects to), then slice 25 (sign-in with Radius); further arguments (mirroring
  coding-agent's where sensible) are iterations on that base. The API is `@earendil-works/p3/v1`, no shorthand; the
  built-in plugin is `@earendil-works/p3-sessions`; Chord exports the `Method` and `LiteralsSchema` types so
  contracts can be named in declarations. The lockfile change of the rename is OK.
- **Fable plans and reviews, never builds (owner, 2026-11-15):** builders are Opus; Fable writes designs, briefs and
  reviews only. (Slice 14, the frame fixes, slice 1's redo and slice 26's first part were built by Fable before this
  rule; each went through review rounds by Opus, Sol and Astra with mutation checks.)
- **Correction (2026-11-15):** p3's sign-in cookie is `p3-<id>`, named after the Pi's random id (slice 26, several
  Pis on one machine), not `p3-sign-in` as the slice 1 redo entry says. The API package is `@earendil-works/p3`.
- **Stack traces in the release: names kept, no source maps (owner, 2026-11-16):** the release bundle keeps
  identifiers (`minifySyntax` and `minifyWhitespace` only), as coding-agent's bundle does, so a raw stack names real
  functions; no source maps ship. Mapping stacks to source positions (maps beside the bundle, a short-lived mapper
  process for crashes and `p3 report`) is a nice-to-have for later, not planned. Identifiers stay unminified (owner,
  2026-11-16, after the measurement: minifying them in the release and the worker base saves 1.1 MiB per idle worker
  and 2.4 MiB on the server, 5 ms of a warm worker start; not worth unreadable stacks).
- **Signing in a new device: the new device shows a code, a signed-in one approves it (owner, 2026-11-16):** a
  browser or terminal without a sign-in gets the sign-in screen with the registered identity providers: Radius, and
  pairing. Pairing shows a short single-use code on the new device (`K7QM-2PXF`); the owner approves it on a device
  already signed in (`p3 pair <code>`, the local page, the terminal client), and the waiting device gets its own
  sign-in, revocable on its own. No link travels, so the Pi never needs to know the address it is reached by (a
  tunnel's domain, a LAN address). Passwords for the owner are out: a Pi exposed to the web would make them phishable
  and guessable. The owner link printed at start stays as the first sign-in. Remote requests are accepted for any host name
  (owner, 2026-11-16, same day): authority comes only from host-bound sign-ins; pairing codes expire within minutes,
  the approval shows everything needed to judge the request, and pairing is rate-limited (slice 25, "Decided since").
- **The release gets a worker-only entry (owner, 2026-11-16):** a session worker (and the supervisor) loads a bundle of
  its own instead of the chunk it shares with the server (esbuild's JS API, `ws`, `node:http`, the server side of
  Chord's workers): about 1.5 MiB less per worker and a faster warm start (mem-audit, `p3-memory.md`). Built after slice
  26's round-3 fixes, in slice 26.
- **No build cache (owner, 2026-11-16):** nothing built is kept between starts, as Chord's decision "A" says: every
  start builds the server's plugins and the worker base again (about 30 ms and 120 ms today). A cache keyed by what a
  build read would save that, at the risk of serving old code after an edit; not built. To be measured again once p3
  has many plugins.
- **Chord's package is installed beside p3, accepted (owner, 2026-11-16):** an install of p3 also installs Chord's
  whole package (about 15 MB: its sources, compiled components and declarations), because the shipped plugin API's
  declarations and JavaScript import Chord (a plugin's type check and its own tests outside the server). The server
  never loads it (its Chord is in the bundle). Accepted as it is; slimming Chord's package is a matter for publishing.
- **Windows is a target; a running server proves its identity over HTTP (owner, 2026-11-16):** p3 runs on Linux,
  macOS, Windows and Android. A command trusts a listening server's record only after asking that server, on the
  recorded port with the owner token, who it is, and getting the record's own run id back: a reused pid cannot answer
  as the server, on any platform. Process start times remain only for what does not listen (a starting server, a
  supervisor), read on Windows through PowerShell; there `ps` does not exist.
- **Slice 1 approved (owner, 2026-11-16):** the walkthrough is fine; slice 1 is committed together with slice 26.
- **Session worker memory levers and a budget (owner, 2026-11-16):** workers get the measured safe levers: the
  worker-only entry with splitting, the provider SDKs bundled, Chord's worker base minified, a warm compile cache
  (`flushCompileCache()` after start), and `--liftoff-only`, `--optimize-for-size` and `--max-semi-space-size=4` in
  their `execArgv`; background recompilation stays on (turning it off saves 1.5 to 2.5 MiB for up to 25% more CPU).
  p3 enforces its minimum Node version at start, and every flag is checked in the supported versions. A memory test
  in the release tests runs a real worker with Durable and pi-ai (stub provider), a burst and five parallel subagents,
  and fails if the worker's USS ever exceeds 55 MiB, one budget for every supported Node (owner, same day: raised
  from 45 to 50, because after five parallel streams glibc keeps about 10 MiB it freed, the session's own data is
  about 4 MiB, and the glibc setting that removes it only helps on Linux; then to 55, because Node 26's workers settle
  about 7 MiB above Node 24's and 50 failed one run in five on Node 26).
- **p3 ships as a single executable, likely (owner, 2026-11-17):** p3 itself is likely distributed as a Node single
  executable application (SEA: one binary per platform with Node and p3's code inside), not installed from npm; the
  packages (the API `@earendil-works/p3` that plugins type-check against, Chord and the others) still go to npm. First
  step: the local release build (`release:p3:local`) also makes the executable, and the release tests, the memory test
  and the bench run against it beside the npm install, measured overnight. Later the release uploads the executables.
- **Base entries live in `src/bootstrap/` (owner, 2026-11-18; refines "Base entries are named after what they are"):**
  the process entries (the `p3` command, the server, a session worker, the supervisor, the single executable's main)
  move from `apps/p3/`'s root to `apps/p3/src/bootstrap/`, keeping their names; the root holds no `.ts` files.
- **Packaging is its own work, later (owner, 2026-11-18; replaces the first step of "p3 ships as a single executable,
  likely"):** the single-executable build made for the local release is taken out again; packaging p3 (an executable,
  the native desktop apps) becomes a package of its own in p3 that someone takes on. The measurements stay as the
  record: a Node 26 executable matched the npm install on Node 26 in every number, 156 MiB on disk (36 MB as xz); a
  Node 24 executable cannot give workers their V8 flags and failed the memory budget; coding-agent's Bun binary is
  117 MiB (42 MB as xz). The move of the entries to `src/bootstrap/` stays.
- **Lock decisions wait for slice 6 (owner, 2026-11-18):** the lock sheet study's decisions (fewer layers, folding
  locks into `harness.tools`, presets, the lock list; private: `/home/badlogic/chord-notes/research/p3-locks-sheet/`)
  are taken when locks are built, not before. The owner is not convinced locks are any good: slice 6 starts by
  questioning the mechanism itself, not only its details.
- **p3 ships with its own Node (owner, 2026-11-18):** p3 is only shipped with a Node of its own (bundled beside it, or
  a single executable), so p3 controls the Node version a user runs; no install runs on a Node p3 did not choose.
  Slice 27's decision 1 is settled by it: the terminal's sandbox gets Node 26, whose permission model blocks the
  network. Whether the minimum for running from a checkout rises to Node 26 is still open.
- **Node 26 or newer everywhere (owner, 2026-11-18: "node 26+ all the way"):** p3's minimum Node is 26, also for running
  from a checkout and for its tests; Node 24 support goes (its branch in the workers' V8 flags, its test runs).
- **The terminal's sandbox runs on p3's minimum Node; shipped p3 carries a fixed one (owner, 2026-11-18):** Node 26.5.1
  fixed a high-severity hole in the permission model (CVE-2026-58043) that the terminal's sandbox (slice 27) relies on.
  The sandbox accepts the older Nodes p3 supports (from 26.3.1, the phone's Termux Node) with that hole; the Node p3 ships
  with is 26.5.1 or newer, so shipped installs have the fix.
- **Packages: owners, audits, sign-off and browser testing (owner, 2026-11-18, for the team's package work; the guides
  in `guides/` carry them):**
  - **Chord and Durable belong to Mario.** Package builders and their agents never change `packages/chord` or
    `packages/durable`; an agent that needs a change there writes it up (the problem, an example, the change it needs)
    and tells its user to take it to Mario.
  - **p3's shared base and test code belong to Mario:** `src/kit`, `src/api`, `src/bootstrap`, `src/install.ts`, the
    test harnesses (`test/topology.ts`, `test/launched.ts`, `test/commands.ts`); changes there go to him.
  - **The whole team audits.** Whoever pushes a package posts a short video or explainer on its Linear issue and in
    #packages on Discord; the team signs off.
  - **Browser testing beyond headless Chromium is manual, by people with the devices, and part of the sign-off:** Safari
    on iOS, Firefox on Android, Chrome on Android.
- **No lazy loading in plugins for now (owner, 2026-11-18):** plugins keep loading their whole facet at a process's
  start (the plugin build refuses `import()`); no Chord change for it. A package that wants a heavy library in a worker
  facet measures its cost per idle worker and brings it to Mario.
- **The owner is a person (Mario, 2026-11-22; supersedes the owner kind of "The principal is identity only"):** the
  principal is `{ kind: "person", id, name }`, `worker { session }` or `server`; there is no `owner` kind. The owner is
  the person whose row in the people plugin has the owner flag: made at the server's first start (named after the OS
  user, renamed later), exactly one, and never removable. Why: one kind of caller instead of a special case in every
  plugin; owner rights are data, read live (`SessionAccess` and `AppAccess` answer a person whose row says owner as
  writing every session and entering every app; `admitOwner` admits the owner's objects); the owner is a member of
  groups and sessions, brings things and has options like anyone, and whatever was stored as `owner` (who brought a
  thing, an author) is the owner's person's id. The owner link and `p3`'s command sign in as the owner's person.
- **Things are made by how their kind says; sessions follow one party (Mario, 2026-11-23; `base.md`, "Things"):**
  a thing is one record of its kind with one id, a name and an owner (a person, a group, the Pi, or nobody), kept by
  the sessions plugin; its kind keeps only what is in it, by that id, on the server. Sessions use things through
  links, with options per party.
  - **A kind says how its things come to exist** (`creation`): `content` (a canvas, notes, a checklist: a writer of
    a session or its agent makes one there, owned by nobody), `person` (a login, an inbox, an MCP server: a person
    makes one in "My things", for themselves, one of their groups, or as the owner for the Pi), `plugin` (the coding
    tools: only server code, `ensureThing`; the default for a kind that says nothing). Why: the agent works for
    every writer of its session, so whatever it could make for someone, any writer, a guest too, could have it make.
    It therefore makes only content, never an owned thing, never gives one an owner, never changes options. And
    power belongs to whoever pays for it or owns the machine: a login is made by the person who signs in, the coding
    tools on this machine by the Pi, never by a guest who adds a second one with other options.
  - **"In all my sessions"** (`everywhere`) is the thing's owner's choice; **a session follows one party, or
    nobody**, and has that party's `everywhere` things, live, while the party writes in it (following the owner
    includes the Pi's). The owner and an app's server code choose whom a session follows; the coding app's sessions
    follow the owner who made them. Why: defaults without adding by hand. A new session has the coding tools and
    the owner's login, and a login added later reaches the sessions that follow its owner, with no copies to keep in
    step. This is live inheritance, which the owner ruled out on 2026-11-22; he took it back for this one case,
    with one party per session so it stays explainable. Its open problems, and those of the reviews of the things
    model, are decided with Armin (`next.md`, "Open, with Armin").
  - Superseded: a kind's own records with `ref`, members bringing things (`BringThings`, `ThingKinds.records`), the
    agent making things for a member or the Pi and keeping them.
- **Plugins are trusted; a shell is its machine's user (Mario, 2026-11-23, after Armin's question):** admission
  confines people and the agent, never plugins: a plugin the owner installs may reach any store and object on its
  host, and no contract lists which plugins may get it (no isolation in one process, no loss of extensibility). An
  agent with a shell on a machine can do whatever that machine's user can, the Pi's data and the command socket
  included: that is how it writes plugins. Confining an agent means no shell, or a location without the owner's files
  (a sandbox). Documented in `base.md`, "What admission confines".
- **A kind keeps its own store object; no generated store (Mario, 2026-11-27: "this doesn't look like it is saving
  us anything"):** the target API (the API rework, decisions 144-155 of the main session) does not generate a kind's
  store from `thingServer` (tables, named queries and writes declared there), and adds no things-layer storage for a
  kind's values (`persisted(schema)`) or rows (`persistedList(Row)`). Why: of the 15 kinds on main, 6 store nothing of
  their own, 4 store a few small values, 2 a value plus a secret or a catalog, 3 a collection; a generated store would
  save notes about 50 of its 315 lines (the `local` contract, `serveStore`, `clear`, the gone table, `present()`),
  while the rest is the kind's own logic (unique `at`, the order cursor, authors' names, the queries). The repeated
  part, the gone mark against a write landing after the thing's `delete` hook (notes, checklist, canvas), goes with a
  things-level fence instead: the hook runs only after every call admitted on the thing settled. Until that fence
  exists, the gone tables stay.
