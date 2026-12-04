# Building p4 on Chord

How p4 fits together, what a p4 plugin looks like, the rules, and the mistakes we made with their fixes. Add to the
mistakes table whenever a package teaches something.

## How p4 fits together

```text
pages, terminal clients   not addressable; reach everything through the server (WebSocket /chord, a sign-in)
        │
     server               one per Pi: host at Server(), its store, HTTP, every plugin built here at start
        │                 one link per worker; the server relays clients' holds and calls
session workers           one process per session: host at Session({ id }), its own store, the worker facets
```

- **A host** is one participant; **a link** joins two. A plugin never sees processes: it serves objects on a host
  kind and asks for objects by contract (`ctx.get`, `self.get`); Chord routes and relays.
- **A plugin** is a folder in a plugins root with one file per facet kind: `server.ts`, `worker.ts`, `web.tsx`
  (p4's kinds today; `terminal` comes with the terminal client). The server builds its server facets with esbuild at
  each start, and the
  worker facets when they are first needed (the first worker's start or the first apply, whichever comes first; a
  later apply builds what changed), then ships them to the workers: a broken worker facet shows its error there, in
  the first worker's start and the server's log, not at the server's start. A built-in plugin failing fails the start;
  a plugin of the user's root that fails is reported in the server's log and left out. A plugin imports only
  `@earendil-works/p4/v1` (and `/v1/server`, `/v1/worker`, `/v1/web` in those facets), its kind's host packages
  (target-api.md §2, "Host packages"), its own files relatively, and its npm dependencies (inlined; a third party's
  kind is one, pinned). Another built-in plugin's kind or contract comes only through `/v1*`, never by a path into
  that plugin. Never Chord directly; never `import()` (plugins load whole, at start).
- **The store:** the server and every worker have one SQLite store, synchronous (a query blocks the event loop).
  What is needed while no worker runs lives on the server; the session's own data in the worker's store; never one
  fact in both.
- **Admission:** before an object of a remote type is built, its `admit` reads data about the caller and allows (with
  a value for the factory) or denies. The route to session workers has one too: a caller reaches a session's worker
  only while the session's agent thing lets it in (`SessionAccess`, target-api.md §9), no worker starts for one it
  does not, and no worker reaches another session's worker (`apps/p4/src/server.ts`).
- **Reload:** applying a plugin's new code restarts its live objects on that code; documents and tables stay; running
  calls finish on the old code. Server first, then workers, then clients. Base code (`src/`, the API, Chord) changes
  only with a restart: an apply answers "restart needed" with the changed files (`apps/p4/src/base-code.ts`).
  Everything a plugin keeps across a reload is in its store.
- **The base** (`apps/p4/src/`) is only what must exist before plugins load: per host kind a bootstrap (`server.ts`: the
  data directory's socket, `server.sock`, which is the lock and the command's channel (`local-socket.ts`); the store,
  the host, Chord's HTTP and plugins components, the route to session workers; `worker.ts`: the session's lock, store
  and host, connected to the server), and the registries of process values it serves (`ServerRuntime`, `WorkerRuntime`).
  Everything else is a plugin: how a session's worker runs (`runner`), the owner's `stop` and `apply` (`control`, as
  commands over the socket; there are no control routes over HTTP; on the page the owner's `control.plugins`, which
  follows the base's live view of plugins and applies through the base's one apply path, the command's), the things
  layer (`things`), the agent's runtime (`harness`), the page's pane grid (`layout`) and chrome (`chrome`), and, with
  their items, who someone is (`sign-in`: the sign-ins, the owner link's page and post) and the sessions (`sessions`).
- **The data directory's sockets** (`local-socket.ts`): `server.sock` (the server) and `supervisor.sock` (the
  background server's supervisor) are each a lock and the command's channel: one JSON request and answer. The trust
  boundary is the OS user: the directory is 0700, so only the owner's user can make or reach a socket there, and every
  process of that user may ask (the owner's programs, plugins, an agent's tools); no token travels. The start checks
  the data directory and its immediate parent only (`files.ts`), no ancestor above it (ERNDL-1059). POSIX only: p4
  refuses to start on Windows, where a named pipe is reachable by every local user (ERNDL-1059). A socket file a
  killed holder left is cleared and taken under a kernel-owned guard (Chord's `processLock`,
  `@earendil-works/chord/workers/child`), so two starters after a crash cannot both win; the guard is held for
  milliseconds, and a start that waits 10 s for it fails naming it (on Linux any local user can hold that name). A
  release removes the file only while it is still its own (same inode). Socket paths are short (108 bytes on Linux and Android, 103 on macOS):
  the start refuses a data directory too long for its longest socket, `supervisor.sock`.
- **Failures:** a failure nobody awaits goes to `reportError` (stderr now, telemetry later). A failed server store
  (`storage_failed`: a commit whose outcome is unknown) is not one of those: the server closes and exits non-zero,
  and the supervisor starts it again.
- **Session workers:** the route's `resolve` asks the runner the base uses: the one runner of `WorkerRunners` (the
  `runner` plugin's) with the wraps of `WorkerRunnerWraps` composed over it in plugin order; the status's pids (what
  `p4 stop` kills), the apply's workers step and `testServer`'s `workers` ask the same. To change how workers run
  (run some sessions elsewhere, count or delay starts), contribute a wrap, never a second runner: a second contribution
  to `WorkerRunners` is a misconfiguration, reported as a conflict naming both plugins and not used (the first by plugin
  name is). A wrap that runs sessions elsewhere answers `pids()` for its own workers plus `inner.pids()`, and keeps
  what it runs in its object: the base composes it again when the runner or a wrap changes. A start answers a
  `StartedWorker` (the link and `refused()`): the route calls `refused` when it does not take the link (the session
  was stopped while it started, or the server closes), and the runner stops that worker as a stop, never a crash; a
  wrap that adapts the link keeps the inner start's `refused`, called on its own object. The `runner` plugin forks
  one process per session, its directory `<data directory>/workers/<session id>` (ids are the sessions plugin's UUIDs). A worker
  stops itself once it was idle for its idle time (the runner's worker facet: no holds, calls, jobs or lingering
  objects, and every `WorkerBusy` count 0; the harness contributes "a run is active or a Durable sleep armed"), never
  once it is ending (`WorkerRuntime.ending`: its end stops it, once what it owes is done); its store's commits settle
  first. A runner's `stored(context)` and `remove(id, context)` let their caller go at its
  context's abort while their work goes on, and delete nothing after it, so a caller never waits on a replaced runner.
  A crashed worker fails its session until `retry` or an apply. Whenever the runner the route uses changes (the
  server's start, a reload of the runner plugin, a wrap's change), the sessions plugin's start pass sweeps the data of
  sessions gone and starts every session whose agent thing's row says it had work or a sleep pending (target §9,
  "Keeping a session's work going"). One worker per session store: a worker takes its session's lock
  (Chord's `processLock`, named `p4-session:<data directory>/workers/<id>` by the runner; the kernel owns it, so a
  killed worker leaves nothing behind) before it opens the store, so a successor (after a server's crash, or a reload
  of the runner) waits until the previous worker exited.

## The API (`@earendil-works/p4/v1`)

What each entry point holds is target-api.md §2; what each exports today is pinned by
`apps/p4/test/entry-points.test.ts` (the base exports only what exists; each item adds its names). The base's own:

| Module | What you get |
| --- | --- |
| `/v1` | everything of Chord's root (`remote`, `local`, `method`, the schema helpers, `defineTable`, `query`, `queries`, `defineRegistry`, `allow`, `deny`, `forbidden`, `invalid`, `ticksOf`, `TellingLink`, ...), `BACKGROUND_CONTEXT`, `Context`, `withAbortSignal`, `withCancel`, `JsonValue`, `defineFacet` typed with p4's principals, the host kinds `Server()` and `Session({ id })`, the helpers `contribute`, `withTicks`, `until(watchable, done, context)` (the first value for which `done` holds; the base, the plugins and the tests wait with it), `checkValue(schema, value)` (a value from outside checked at a plugin's own trust boundary, on every host) and `reportError` (a failure nobody awaits: stderr now, telemetry with the telemetry package), `P4Principal`; the built-in kinds and contracts (`NotesKind`, `Workspace`, `WhoMay`, the things layer's lists and `Locate`, the control plugin's `ControlPlugins`, the sign-in plugin's `MySignIns`); pi-ai's provider types |
| `/v1/server` | Chord's HTTP surface (`Http`, `Authenticators`, ...), `ServerRuntime` (the data directory, the machine's OS user and host name, the host, the store, the route to workers, `apply` with its `ApplyResult` and the apply's record, the live view of plugins `plugins`, `workerReported` for a runner's reports of its workers' plugins, stop), `WorkerRunners` (the one runner) and `WorkerRunnerWraps` (how a plugin changes how session workers run), `SessionAccess` (what the route holds), `LinkOpened` (hooks on accepted links and plugin sockets: a sign-in that ends closes them), `ServerCommands` (what `p4` runs over the data directory's socket, for the owner's OS user: `stop`, `apply`, a sign-in plugin's `owner-link`) and `ApplyAnswer`, the worker control messages with Chord's report crossing and run comparisons, the rollout types, Chord's `processLock` and `clearStaleLock` (a session's lock), the token helpers, Chord's sync layer, `/v1`'s `checkValue` again |
| `/v1/worker` | `WorkerRuntime` (the session, the host, the store, the directory, the idle time, `close`), `WorkerBusy` (counts that keep the worker alive), Durable's and pi-ai's worker surface |
| `/v1/web` | Chord's React bindings, `PageRoot`, `PageConnection`, the components' tokens, the route, the icons; the things layer's page side (`thingPage`, `workspacePage`, the views, the components and hooks of target-api.md §18, the page host and the view order, `useHeld`, `useSheet`, the page's holds, `signOut`), the chrome's `WorkspaceSwitcher`, `AppTiles` and `TopBarSlot`, the layout plugin's `PaneLayout` with its tree. Beside it a web facet imports the page's host packages (target-api.md §2, "Host packages"), at the versions p4 pins, their types coming with the installed p4: never its own dependencies, which would type-check against another copy than the one that runs; a p4 upgrade can move them |
| `/v1/testing` | for a plugin's `test/` folder only. `testPlugin(root, { kind: "server" } or { kind: "worker", session }, context)`: Chord's plugin tier with p4's API, kinds, modules and principals, and the base's own facet as the real host has it (`ServerRuntime` of a server that does not listen, starts no worker and applies nothing; or `WorkerRuntime` and `WorkerBusy`), each test with a temporary directory of its own, removed at `close`. `testServer({ plugins }, context)`: p4's real server on a temporary data directory with the built-in plugins and the plugins under test, workers as real processes, `client(principal, ctx)` and `token(principal)` signed in as any principal (`testing.md`, tier 3); `workerScripts(root, context)`: a root's worker scripts as a Pi builds them; `openPage({ plugins, as, viewport }, context)`: a page test's server and headless browser signed in as a person, with the driver `Browser`, `PHONE`, `DESKTOP`, `BROWSER_SKIP` and `SHOTS` (`testing.md`, "UI tests") |

Principals are identity only: `{ kind: "person", id, name }`, `{ kind: "worker", session }`, `{ kind: "server" }`. The
owner is a person too, the one whose row says so (decision "The owner is a person"). What a person may do, being the
owner among it, is data, read by admissions (the things plugin's one admission of every kind, the session's worker
objects checking their caller's ticks on its agent through `SessionAccess` (target-api §9; p3's `followSession`),
`SessionAccess` at the route), never stored in the principal.

Every plugin, built-in or of another root (a third party's, in `<data directory>/plugins`), reaches another built-in
plugin's kinds and contracts only through the API (target-api.md §2; Chord decision "The app kit, point 5"): a relative
path out of its own folder is a build error. A built-in kind re-exported by `/v1` is base: editing it answers
"restart needed" (v1 stays changeable until p4 is done).

Missing today (ask Mario, `process.md`): `withoutAbortSignal` and `pluginFile` are not exported; there is no
`terminal` facet kind yet.

## The shape of a plugin (p4's sessions plugin, `apps/p4/plugins/sessions/`)

A feature people or the agent use is a kind of thing: it follows `kind-pattern.md`, file by file, with notes as the
example to copy. This section shows the Chord side every plugin with a store has (contracts per audience, the store,
the kind served from it, worker-only objects) on the sessions plugin: a workspace kind (the session) with a fixed
thing (the agent thing) that owns the session's data in its own store.

```text
package.json         { "name": "@earendil-works/p4-sessions", "private": true, "type": "module" }
contract.ts          the shared names every facet imports: the kinds, the worker's objects on the server (`OwnAgent`)
contract.worker.ts   a registry for worker facets only (`SessionAgents`)
tables.ts            the store's tables
store.ts             the store (`AgentStore`, a `local`: server code of this plugin only), every write in it
agent-thing.ts       the agent kind served from the store (`thingServer`); session.ts, the session workspace kind
own-agent.ts         the worker's object on the server: its settings, its fenced reports
facts.ts, start-pass.ts, sweep.ts   objects of the host's life: the row facts' publisher, the start pass, its sweep
server.ts            the server facet: one call per concept above
holding.ts, settings.ts, reporter.ts, start.ts   the worker's side; worker.ts, the worker facet
web.tsx              the web facet: the kinds' titles and icons, the defaults' form (defaults-form.tsx)
test/                one test file per source file (plugin tier, `testPlugin`); route.test and walk.test end to end
```

**One audience per contract.** The owner, a session's worker and the server never share a contract; what some callers
of one audience may do and others not is a tick their admission grants (Chord D149: `ticks: { send: { label:
messages.message("…"), gives: ["say", "history"] }, export: { label: messages.message("…") } }`, a tick giving members
and other ticks or nothing, its label a message of the plugin's `messages.ts`, which the contract file may import:
Chord's `plugin-authoring.md`, "What a plugin may import"; a tick is named unlike every member). A worker reading its
own session gets its own contract.

```ts
// contract.ts: the agent thing. Its state is the session's data, read by whoever is let in on A; Configure gives the
// choices' writes. One per session, made by the session's make (`makers: "plugin"`, `workspaces: "one"`).
export const AgentKind = defineThing("sessions.agent", { version: 1, makers: "plugin", workspaces: "one",
	input: obj({ model: ModelChoiceOrNull, location: StartLocation }),     // what the session's `making` resolved
	state: { conversations: listOf(ConversationInfo), model: ModelChoiceOrNull, location: LocationOrNull,
		settings: listOf(ConversationSetting) },
	methods: { setModel: method(obj({ conversation: opt(ConversationKey), model: ModelChoiceOrNull })), … },
	// Send and Stop include Read: an editing tick gives the reading one (target §3).
	ticks: { read: { label: messages.message("tickRead"), for: "all" }, send: { …, for: "people", gives: ["read"] },
		configure: { …, for: "all", gives: ["setModel", "moveLocation", "setCompaction"] }, … },
	defaultTicks: { everyone: ["read", "send"], agents: ["configure"], guests: ["read"] } });

// contract.ts: the session's worker's object on the server, its own audience (admitted for that worker only)
export const OwnAgent = remote("sessions.own-agent", { version: 1, params: { session: str() },
	hostAddress: () => Server(), admission: obj({}),
	state: { settings: union([FollowedSettings, nul()]), choices: listOf(ConversationSetting) },
	methods: { report: method(Report, ReportAnswer) } });

// store.ts: the store, for this plugin's server code only; every other object reads its named queries
export const AgentStore = local("sessions.store", { version: 1, params: {}, members: {
	agents: queries(AgentRow, { one: obj({ agent: str() }), ofSession: obj({ session: str() }), pending: obj({}), … }),
	insert: method(obj({ agent: str(), session: str(), model: ModelChoiceOrNull, location: StartLocation })),
	report: method(obj({ session: str(), incarnation: str(), report: Report }), ReportAnswer), … } });
```

**The store owns the table; every write goes through it; reads are named queries.**

```ts
// tables.ts
export const Agents = defineTable("sessions.agents", { version: 1, columns: AGENT_COLUMNS, key: ["agent"],
	indexes: { by_session: ["session"], pending: ["pending", "agent"] } });   // one index per query's order
// Once a Pi runs on it, a changed definition is a new version (`evolveTable`): stored rows migrate, never edited.

// store.ts
host.serve(AgentStore, (_params, self) => {
	const agents = self.table(Agents);
	/** Runs `change` while agent thing `agent`'s row is there (it went: nothing written). */
	const onRow = (agent, change, ctx) => self.tx(async (tx) => {
		if ((await tx.get(agents, { agent })) === undefined) return null;
		await change(tx);                       // an update names its columns: readers that need none skip
		return null;
	}, ctx);
	return {
		agents: self.queries(agents, { map: agentRowOf }, {
			one: ({ agent }) => query(Agents).where((row) => eq(row.agent, agent)),                       // the key
			pending: () => query(Agents).where((row) => eq(row.pending, 1)).orderBy((row) => row.agent),  // index `pending`
		}),
		setModel: ({ agent, conversation, model }, ctx) => onRow(agent, async (tx) => { … }, ctx),
		// insert, remove, moveLocation, setCompaction, report (through the fence) …
	};
});
```

**A kind is `thingServer`: its object for one caller over the store, and its hooks.** The things layer admits the
caller; the object only reads and writes. A thing whose state no tick gives returns watchables (`self.liveQuery`,
`self.derive`, `self.list`), not builders.

```ts
// agent-thing.ts
thingServer(host, AgentKind, {
	implement: ({ thing, workspace, caller, self }) => {
		const store = self.get(AgentStore, {});
		const runtime = self.registry(ServerRuntime);
		const row = self.liveQuery(store.agents.one, { agent: thing }, { first: 1 });
		return {
			// Lists a screen shows whole: `self.list` without options (never a huge `first`).
			conversations: self.list("conversations", [[store.conversations.of, { agent: thing }]]).value,
			settings: self.list("settings", [[store.settings.of, { agent: thing }]]).value,
			model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),
			setModel: async (args, ctx) => {                    // the checks beyond the tick, before the store's write
				if (args.model !== null) await checkModel(runtime.value.host, workspace, args.model, ctx);
				return store.setModel({ agent: thing, ...args }, ctx);
			},
			// location, moveLocation, setCompaction …
		};
	},
	// Before the session's one commit: A's row and the session's own folder. A refused make runs `deleted`.
	making: async ({ thing, workspace, input }, ctx) => {
		await (await ctx.get(AgentStore, {})).insert({ agent: thing, session: workspace, ...input }, ctx);
	},
	// A went with its session: the worker stopped and its data deleted, then A's rows (a failure keeps them: retried).
	deleted: async (thing, ctx) => {
		await (await ctx.get(AgentStore, {})).remove({ agent: thing }, ctx);
	},
});
```

**A worker's own object admits by who it is and by a live answer; its members are the store's live reads.**

```ts
// own-agent.ts
host.serve(OwnAgent, ({ session }, _principal, _admitted, self) => {
	const store = self.get(AgentStore, {});
	const facts = self.get(FactsPublisher, {});
	const row = self.liveQuery(store.agents.ofSession, { session }, { first: 1 });
	const agent = self.derive([row], ([{ rows }]) => ({ agent: rows[0]?.agent ?? "" }));
	return {
		settings: self.derive([row], ([{ rows }]) => …),          // the session's model and location
		choices: self.list("choices", [[store.settings.of, agent]]).value,   // whole; its arguments a watchable
		report: async (report, ctx) => {                     // the worker's incarnation is Chord's, never the report's
			const answer = await store.report({ session, incarnation: ctx.incarnation, report }, ctx);
			if (answer.kind === "applied") await facts.publish({ session }, ctx);
			return answer;
		},
	};
}, { admit: admitOwnAgent });   // that session's worker, while the session is a workspace of the World (`Gives`)
```

**Helpers in the API:** `contribute(host, name, register)` makes an object that only contributes, when a contribution
needs a reference or a native (the sessions plugin's start pass, its holding and settings follower on the worker). p3's
`forward(store, Remote, own?)` (a view's members filled from a store by the remote contract's names) is not in p4's
API: `thingServer` replaces that pattern; never derive a public contract from a store (it would publish whatever
internal member is added next).

## Rules

**Data**
- One owner per datum, written only through it. **No copies** of a value in a second place: read it with a named
  query, a join or `exists`.
- **No hidden caps.** A list is `self.list` with `more`; a set that decides access is read whole or fails closed when
  it has more rows than it read. Never `{ first: 1000 }` and hope. The exception is a list whose size is stated: read
  whole (`self.list` without a first page), never with a cap (the things layer's whole lists, target §14: a
  workspace's things, people and children, the people and groups picker, a few hundred rows at most).
- Index and order columns are never optional (store "none" as 0, show `null`). Every named query says in a comment
  which index serves its condition and order, and a plan test proves it (`testing.md`). A list's whole order, the key
  Chord appends included, must be its index's order, or SQLite sorts every page: one index per list's order. An
  `inArray` on one column with an order on another walks the order's index: order by the `inArray` column first.
- A write that changes a few columns is a `tx.update`, never a `put`: readers that depend on none of the columns skip.
- Hot details (tokens streaming, progress, timers) never reach a table a list reads. A session's row holds
  transitions only.
- Counts read every row they pass: `self.count` only where a key or an index bounds it; lists use `more`.
- **Cached tables** (Chord's `self.cache`, design §10 "Cached tables"): only for the small metadata tables a rule over
  several tables reads synchronously (the things layer's workspaces, links, members, ticks). Start with SQL (a named
  query) for anything one table's condition decides. A cache holds every row in memory: ids, paths, flags, never content
  (no `json(...)` column unless listed). Its indexes are `byEq` and `byPrefix` declarations over the row's own columns
  (a prefix within a party: `byPrefix("pathText", { eq: ["partyKey"] })`), each with the table index it mirrors in the
  table's `indexes` (Chord refuses one without). Writes report nothing: no touched sets, no re-reads by hand; the commit
  step keeps the cache current. Ordered rows (`ordered(...).rows`) are read at once, never kept. Another plugin reads
  them through a `cached` member whose `cachedFacts` declare each cache's row, key and the indexes it may read.
- **A write allowed by a rule is checked in its commit:** `tx.check((read) => …)` over the caches (an own one with
  `read(cache)`, another plugin's through its `cached` member, `read(ref.facts)`), before the writes; throw the plugin's
  own refusal. Checks are synchronous: no `await` inside one. No queue of the plugin's own around such writes (p4's
  `commitIf` goes when the things layer adopts it).
- A table's definition (columns, key, indexes) is part of its version: changing it means a new version and a migration.
  Chord refuses to open a version recorded with another definition ("a history edited in place"). Until p4's first
  lasting deploy (the team's own p4; p4.mariozechner.at, where every landing deploys, is an ephemeral test instance
  whose data is wiped whenever that is simpler) p4's tables and contracts change in place at version 1 and stored data
  may be wiped (decision 144). From that deploy stored data survives updates (decision 125): no data directory is
  deleted for a new build, and nothing is changed in place, however small the change and however short the old shape was
  on main. Every changed stored definition then comes with its migration and a test of it: `evolveTable` to a new
  version for a table (p3's `apps/p3/plugins/sessions/store.ts`, `RowsV2`), `migrate(old, from)` for a `json` column
  (`apps/p3/plugins/sessions/defaults.ts`) and for a document (`packages/chord/src/documents/README.md`). A contract
  whose members change bumps its `version`: that is the wire's version, nothing stored migrates with it. The migrations
  are collapsed once before the first release ([ERNDL-1192 A clean first release: collapse migrations and reset stored
  versions to 1](https://linear.app/earendil/issue/ERNDL-1192)).

**Lists**
- A list member is `listOf(Row)` (`{ rows, moreAfter }`), and a `self.list` value backs only such a member (Chord
  refuses a plain member that reaches a list, through derives too). It is followed: the list and every read only it
  needs run while a holder follows it (a hold naming it, `follow`, target §5; a page's `useWatch`; a test's `watch`); a
  holder that never looks (an agent that only adds) costs no run and no bytes, and `ref.list.value` throws `not_ready`
  until something follows it. A page holder that reads it names it in its hold, so the first answer carries the rows; a
  watch alone follows only after that answer, a second round trip (ERNDL-1476). A member beside the list reads its own
  sources (notes' `order` reads its row), or is `whileFollowed(schema)` so it sleeps with the list. The same holds for
  another object's list: a plain member may not read a reference's `listOf` (or `whileFollowed`) member; one that
  summarizes it is followed too. A paused list comes back as a first page; `more` on it answers `null` (ERNDL-1242).
- One remote object per screen, the screen's own id in its params; `self.list` is the query's rows through one end,
  so rows that reorder leave no gap and no duplicate, and `more` sends only new rows. Never chain pages, never grow
  "the first n". A list read whole has no window to keep apart: one object per question and caller, shared by every
  screen, no screen id.
- Drive a list from what the person has (their memberships, their shares, what they created); an `exists` is never
  the selective part of a list.
- A screen composed from several plugins (the sidebar) is one server object per person composing small reads.
- A new row enters an open list's first page: a test that wants "the first page, then `more`" opens the list after
  creating the rows.
- Two objects reading the same named query with the same arguments are two reads; when it matters, one local object
  per entity holds the read and the others read it.

**Access**
- A person's data comes from admission, never from params. Params only narrow inside what admission allows.
- Conditions are built by server code; clients send values only.
- Per-person rows (pins, unread marks) are filtered by the person, not only by the access condition.
- Admission values are small (a mode, a role).
- No `self.job` in an admitted type: work for a person lives in a local store, carries the person, asks again on
  every run.
- Workers: never check whether a call comes from a worker that is gone; the runner publishes a worker's exit only
  after its link is closed (nothing it sent is handled later) and the server's store settled the commits its calls
  queued. Data kept across a worker's runs is tagged with `ctx.incarnation`.

**Reload**
- Everything kept across a reload is in the store's tables and documents; writables start over. A list's bookmarks
  survive a reload, not a restart.
- Edit and reload every facet you touch while it is used (a list open, a worker running), in a test: nothing lost, no
  error. One decided exception: a reload of the sign-in plugin closes every `/chord` link its `SignIns` tracked
  (the next object could never close them); their clients sign in again.
- A contribution made by a native's successor comes after the apply returns: a reload of the runner plugin closes the
  old runner (its workers exit) before the new one is contributed, so between the apply's answer and that
  contribution no runner exists (holds wait for it; the route continues with the next runner). A test waits for it
  with `until` on the `WorkerRunners` registry, never on the apply's answer.

**HTTP: routes, sockets, assets** (model: the terminals plugin's attach socket, `plugins/terminals/socket.ts`)
- A stream for a browser is held as the person: the request's (or socket's) scope gets the person's own reference to
  the thing, checks the member, and ends the moment the hold loses it (`abortWhen`, `abortWhenLost` of the things
  plugin), a read under way included.
- A plugin socket (`Http`'s `sockets`, with a `maxPayload` of its own) is a `/chord` link's peer: it also ends with
  the sign-in that opened it (call the composed `LinkOpened` hook with its request; no hook tracking it: refuse),
  bounds what it buffers each way (frames before its checks, a window ahead of what the page says it drew, at most what
  was sent, and the socket's own buffer), and checks each text frame against a schema (a trust boundary).
- A web facet's asset by URL (`import url from "./x.wasm?url"`) is served under `/_chord/web/assets/`; a page that
  compiles WebAssembly needs `Http`'s `csp: { "script-src": ["'wasm-unsafe-eval'"] }` from the plugin that brings it.
- Plugins have no `import()`: a web facet's JavaScript is in every page's bundle; only an asset waits for its use.

**Releases** (p4 runs from the checkout and as an installed release; both must work)
- Plugins ship as source and are built at start; their tests live in their `test/` folder (the release leaves it
  out).
- Node flags go into the worker's `execArgv` (`apps/p4/src/install.ts`), never only into `npm test`.
- A package that changes what the release ships runs `npm run release:p4:local` (`testing.md`).
- A release marks its own plugins root installed (Chord's `installed`: listed once, never watched or read at an apply)
  and records no base; a checkout passes nothing (`install.ts`'s `installed`).

**Values handed to Chord**
- Never change a value after you handed it to Chord (a state value, an admission's value, params, a method's
  arguments or result, a condition): make a new one. Chord keeps it without a copy and compares by identity first, so
  the same object changed in place reads as "unchanged": no rebuild, no update, nothing reported (Chord decision
  "Values handed to Chord are never changed afterwards", 2026-11-26; `plugin-authoring.md`, "Values you hand to
  Chord"). In-memory indexes that answer admissions (the things plugin's access index) hand out a new answer object
  for every changed answer and keep the old one untouched.

**Kinds** (the whole of it: `kind-pattern.md`; the spellings below are p3's, as its example plugins have them: p4's
are target-api §2 to §6, the kind in `contract.ts`, `thingServer`, `thingHarness`)
- A feature people or the agent use is a kind of thing: `defineThing` in `kind.ts`, `serveThing` in `server.ts`, no
  admission of your own, no check of who calls. What is not granted does not exist on the object.
- A kind's harness part is registered with the one plain form `thingHarnessPart(Kind, (things, session) => …)`; no
  helper variants. What it registers replaces what it registered before; a part's tools that follow live state (an
  MCP server's tool list) use `again`, which gives only that kind again (decision 137). Decided (142), being changed
  on main (today the harness gives only kinds that hold something): the harness calls every part on every change of
  what the agent holds, possibly nothing, and the part checks for none itself, first: `if (things.length === 0)
  return {};`. The harness keeps the kind's place in Durable's registry (an empty extension under the kind's name: a
  kind appended again changes the prompt's order and loses the provider's prompt cache); only a kind whose part went
  is uninstalled. A part that gives tasks gives them always (`{ extension: { tasks: TASKS } }` with nothing held).
- A kind's method never checks the caller's access to its own thing again. Only a method that names another thing
  (Files and Terminals name a machine) checks the caller's answer on that thing.
- Nothing a person reads is written outside `messages.ts`: no English in a state value, a view or a key.

**The page** (target-api.md §21, "Back, reload, links")
- **Only the history owner touches navigation.** Page code moves the history only through `navigate`, `redirect`, its
  view's `route.go` and `route.replace`, and `useSheet`: never `history.pushState`, `replaceState`, `go` or `back`, nor
  `navigation.navigate` or `traverseTo` of its own, and it never cancels or intercepts a navigation (no `navigate`
  listener calling `preventDefault()` or `intercept()`). A write the browser refuses (it throws: past its rate limit,
  past its state's size) is reported, nothing more; one it silently ignores is outside the contract, like a veto.
- A sheet's owner navigates while the sheet is open (`navigate` or `route.go` from inside it), not from `ended` after
  it closed: its page then takes the open sheets' history entry. A menu takes `usePopup()` on its root, so it closes
  when the page goes Back or Forward.
- **An address names its target's full path** (target-api.md §21, "The address"): never build one from an id alone
  (`/w/<id>` is "Not available"). Code holding only ids opens a target through `useViewHost().openTarget(target,
  face?)`, which writes the path (`Locate`'s, looked up when the target is off the shown path) and keeps the app
  drawing the page where it draws the target (`keepsApp`); server code answering a page with an address (an invite's
  redemption) sends the workspace's path from its line.

**Code** (the Chord v2 code style of the root `AGENTS.md`, for plugin code too)
- One concept per file, named after it; the first line says what the file is for; the public entry first, helpers
  below in the order used.
- Every export has a one-line doc comment. Comments explain a non-obvious why, never what the next line does.
- Short functions with one job; no boolean flag parameters; never the same lines twice; context last
  (`fn(args, ctx)`).
- Tagged unions for states and results; casts only where TypeScript cannot express an invariant, with a why; runtime
  checks only at trust boundaries (wire input, schema-checked arguments, files people edit), each named.
- Caches are `WeakMap`s keyed by their owner, with a GC test; no module-level strong caches; no hot-path work nobody
  asked for.
- Names from `names.md`; no `any`; no inline imports; no dev or test modes.

## Mistakes we made (and the fix)

| Mistake | Fix |
| --- | --- |
| The newest 200 as "the list" | `self.list` with `more` |
| A list declared as a plain member: it ran and crossed the link for every holder, an agent's unread one grew 1,049 rows over 1,000 notes | `listOf(Row)`: followed only while followed, a hold naming it or a watch (ERNDL-1242, ERNDL-1476) |
| A facts document beside each row, written twice | the worker reads its row with `self.liveQuery` by id |
| Two page objects tiled by row number: a row moving to the top fell between them | one list per screen; pages bounded by bookmarks inside `self.list` |
| Growing a window ("first 100, then 150") re-sent every loaded row | `more` on the same object: only new rows travel |
| The team's id taken from the page's params | the team comes from the admission; params only narrow |
| The team page joined side rows without checking the session's current app (an app's sessions, before sessions became workspaces) | a view admits by the caller's answer on the thing it shows |
| Pins read by the access condition only: Bob saw Alice's pins | per-person rows filter by the person |
| `{ first: 1000 }` for a person's shares | `exists(Shares, …)` in the condition, or read whole and fail closed |
| An `exists` as the selective part of a person's list: a guest's list walked the whole app | drive the list from the person's own rows |
| `inArray(state)` ordered by `lastTouch` walked all 10,000 rows | order by the `inArray` column first |
| Mirroring last touch into the team's row to make the order cheap | a keyed probe skips reads a write cannot affect; no copy |
| A count behind a hot column | count only what a key or an index bounds |
| A whole store exposed as a remote contract | an explicit contract and `forward` |
| Seven plugins checking a worker's generation by hand | the runner counts a worker's exit once the commits its calls queued settled |
| A test plugin re-declared another plugin's contract (a second root cannot import it): Chord refused the different schema | the API re-exports the contracts p4 promises; a plugin of another root imports them from there |
| `"report" in entry` to tell apart the members of an untagged union | tagged unions (`kind`), a `switch` on the tag; `in` only at a trust boundary on an `unknown` value |
| The worker's bundle imported the server's API module, and with it Chord's HTTP stack (`ws`, `node:http`) | the API modules per process (`SERVER_MODULES` in `server.ts`, `WORKER_MODULES` in `worker.ts`); the release's lean check catches it |
| One index for two lists: the archived list's tie-break was not in its index, so SQLite sorted every page | one index per list's order, and a plan test |
| A revoked device's open socket kept working | a sign-in closes its own links (`links.opened`'s `close`), never `host.revoke` (it ends shared objects for every device) |
| Files of a few lines each (`modules-server.ts`, `worker-core.ts`, `channel.ts`, ...) spread a concept over the tree | a few lines go into the file that uses them; split only a second concept, never for size |
| A secret file linked into place: Android forbids hard links, p3 could not start | write a temporary file, then rename it |
| The command sent the owner token to whatever listened on the port `running.json` named: a lock any local user could hold, a file a crash left | the data directory's socket is the lock and the channel: only the owner's processes reach it, the holder answers what it is, no token travels |
| A crashed server's successor started a session's worker while the previous one still closed the same store | a lock per session, taken before the store opens; the successor waits for it |
| A session lock of p3's own (sockets in a `locks/` directory, a wait for their close) beside Chord's `processLock`, which is that lock | Chord's `processLock`, named per session; check Chord before building a mechanism it may have |
| A test helper read `/proc/<pid>/task/<pid>/children`, which Android's kernel lacks | scan `/proc/*/stat` for the parent |
| Braille glyphs for the working dots: Android's font draws one frame in the wrong column | draw the dots ourselves |
| Two starters after a crash both found the killed server's socket file stale, both removed it and both took the lock: a second look at the inode narrowed the window, never closed it | clear and take a socket under a kernel-owned guard (Chord's `processLock`); a release removes only its own file (same inode) |
| An apply that came while a worker's start still awaited its preparation (the lock directory) shipped nothing to it: the start had read the scripts, the apply saw no worker yet | a rollout reaches every worker of the runner, a start that has not forked yet included |
| Private file modes, the data directory's refusals and the session lock had no test: undoing them left the suite green | the mutation check for every rule (`testing.md`, rule 9), modes and locks included |
| A persisted state with a random `initial` (the cookie's key): an initial value is never stored, so every start made a new key and signed every browser out | an empty initial value, and a generated one written once; a restart test |
| The base's composed `LinkOpened` made each link's disposer inside the function that had the request: V8 keeps one context per scope, so every open link kept its request (headers, cookie) | a closure that outlives its call is made in a function of its own, given only what it needs; a GC test through the composed registry |
| A failed store (`storage_failed`) was only logged: the server answered `running` with a closed host | the server closes and exits non-zero; the supervisor starts it again |
| A second runner contributed to change how workers run (it sorted first, so the route used it): the first runner still ran a held worker, and the status, which named only the second's, hid it from `p3 stop` | one runner; a plugin contributes a wrap (`WorkerRunnerWraps`) over it, and a second runner is reported as a conflict |
| A built-in plugin's page part took a new component token through `/v1/web`: on a running server that is the page's base bundle, built at start, so after an apply the token was `undefined` and the page part threw | everything through `/v1*` (decision 139: every facet, built-in or not, imports another plugin's kinds and contracts through `/v1*`, never by path); what comes through `/v1` is the base, which changes only with a restart, and the apply says so: it answers "restart needed" with the changed files (decision 139's live rebuild of the page base reversed by Mario, decision 174) |
| The login kind's create hook took its maker from `ctx.principal`: the hook runs inside the things store's `create`, whose caller is the server code holding the store, so every login looked made by the server | the things plugin hands the hook its maker (`by`); never read a caller from a `ctx` that passed through another plugin's store |
| A test waited for a worker's state by reading Linux's `/proc/<pid>/stat` (stopped by `SIGSTOP`): on a POSIX system without `/proc` it never saw it | the process says it over IPC (a socket the test listens on) or writes a marker file; the test answers to let it go on |
| A workspace's removal read a table again (`tx.get`) after a `deleteWhere` on it in the same transaction: Chord refuses that | read everything a transaction needs first, then write; the deletes come last |
| A list's names were a `liveQuery` whose arguments derived from a followed source (the access index's rows): Chord refuses a reader whose arguments read a followed source | read what such a list shows inside the followed computation (the index's probe reads the names before each computation; a rename tells the probes) |
| A prefix read with no order (`under` a path): Chord orders by the key, so SQLite sorted every page | order by the indexed column the prefix runs on; a plan test |
| A harness part tested with a stand-in object that imitates a held reference: nothing showed that a withheld tick removes the member | `kindServer.giving` (p3's `apps/p3/plugins/things/test/kind-server.ts`): the part from the built facet, real references held as the session's worker |
| A sleep, or an assertion on elapsed time, as the proof that something happened or did not (50 ms, then "nothing was called") | wait for the effect with `until(member, done, ctx)`; prove an absence by a counted metric, a mocked clock, or a later effect that could only come after it |
| A hand-made follow, join or lease inside a plugin (a registry value followed by hand, a changing set joined in a derive, a refresh lease in a row) | ask for the Chord primitive instead of building it: write it up for Mario (`process.md`); [ERNDL-1191 Chord: `self.follow` re-attaches over a changing source](https://linear.app/earendil/issue/ERNDL-1191) (follow), [ERNDL-1194 Chord: hold a changing set of references](https://linear.app/earendil/issue/ERNDL-1194) (a changing set) |
| English text in a state value (a fallback name, "Agent"), or a joined text key (`person:<id>`, `<thing>/<workspace>`) stored, compared or cut apart again | state holds data: `""` and a message in the view; a tagged union (`Caller`) compared by its fields; two columns instead of one joined key |
| A flag parameter that switches what a function or a tool does, the other arguments optional | two functions, or one tagged value whose variants carry the arguments they need (`notes_write`'s `change`) |
| One closure of a store's factory holding every table, queue and helper: hundreds of lines nobody can test or read alone | the factory wires; tables, named queries and writes are files or classes of their own, given only what they need |
| Tests named after review rounds ("round 3", "Astra's repro") | name the case after the rule it pins; the reviewer and round go in a comment beside it |
| A helper copied into the next plugin instead of shared (`useAction` and `failureText` word for word in two views; `person`, `holding`, `refused` in each kind's tests) | move it where both can import it in the change that needs the second copy: `apps/p3/plugins/things/test/kind-server.ts` for tests, `useErrorText` of `apps/p3/plugins/things/contract.web.tsx` for a failure's text (p3's) |
| A plugin's or a kind's name written out as a string where it is compared (`by.plugin === "@earendil-works/p3-prompt"`, `"sessions.session"` written out in two other plugins beside its owner's `SESSION_KIND`) | import the owner's contract constant (`MACHINE_KIND`), or pass the data instead of asking who called (a `create.input`, a registry entry's `plugin`) |
| A table's definition changed in place (a column added to a version that was already on main): Chord refused to open the stores written by the build before, and a running Pi's update broke | never in place once a Pi runs on it (for p4: from its first lasting deploy, the team's own, not the ephemeral p4.mariozechner.at; before it a version-1 table changes in place): `evolveTable` to a new version with a migration and its test, in the same commit; a contract whose members change bumps its `version` (decision 125) |
| A component took its phone or desktop form from its own container's width, which needs measuring: until a `ResizeObserver` reported it guessed, so a phone's Settings view opened every section for a moment and their effects held their lists; every fix of the guess (measuring in the commit, a layout box, a hidden host, a reveal into a box of no size) found another edge | the form is the viewport's (`useNarrowViewport()` of `/v1/web`, `matchMedia`, known before the first render), as the chrome's; a narrow pane on a desktop shows the desktop form, and a look that should follow the pane reflows by a CSS container query (the pane's body is the query container; decision 188) |
| A make read a kind's hooks (its registration) after an earlier part's `making` had awaited, while it had checked the input against the kind's data before: a reload in between passed as unchanged, so the new code's hooks ran on a make checked by the old | read a registration's data and hooks in one synchronous step with the check that uses them, before the first wait, and compare at every later step and in the commit (ERNDL-1249) |
| A write decided from the cached rows a refusal that must hold for archived rows too (unlinking a fixed thing): an archive takes its rows out of the caches, so the check saw nothing and the write went on | read the fact from the row the write itself reads (the persisted thing beside its link); the caches hold live rows only (ERNDL-1249) |
| A World view's attachment handed Chord a class method as its `detach`: Chord's ordered source keeps `detach` and calls it alone, so `this` was undefined and every idle children list reported `follow_failed` | what Chord calls back alone is a property (an arrow function), never a method; a test calls it with no `this` (ERNDL-1409) |
| The page's view host provider imported by path in the things plugin's facet: the facet's copy of the context was not the one `/v1/web` handed every view, so `useViewHost` never saw it | a context the page shares comes through `/v1/web` in every facet, never by path (as `InHostedView`) |
| A contribution object declared the server object it reads (`self.get(OwnAgent, ...)`): an object contributes only once what it declares is live, so until the server answered the registry had no entry and the harness, reading none, went on without it | hold that object inside the object's routine (`self.onLive`: `host.hold`, released when the routine ends), so the contribution stands from the facet's load and says "not yet" itself (the sessions plugin's holding and settings follower, ERNDL-1250) |
| A hand-made barrier between the start pass's starts and its sweep (a turn per runner, a cursor, a cancel per turn) for an order nothing required | state the invariant that makes the order needless (the sweep deletes only sessions with no agent thing's row; every start is of a session with one) and test it; build a barrier only for a rule that needs one (ERNDL-1250) |
| A form's save, once answered, cleared each field whose value equalled what it sent: an edit made while the save was under way, back to that value, was lost | number each edit; an answer clears a field only while its edit is the one that save sent (the session defaults' form, ERNDL-1250) |
