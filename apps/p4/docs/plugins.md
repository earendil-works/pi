# Plugins and kinds

A p4 plugin: its files, kinds and store, and the rules every plugin follows. Copy notes (`plugins/notes/`).

## 1. The shape

```text
plugins/<plugin>/
  package.json        { "name": "@earendil-works/p4-<plugin>", "private": true, "type": "module" }
  contract.ts         kinds and shared schemas: data only, imported by every facet (/v1 re-exports a built-in's)
  contract.server.ts  what other plugins' server code reaches: registries, local contracts (also .worker.ts, .web.ts)
  messages.ts         defineMessages("<plugin>", …): every text a person reads
  store.ts            the store object: tables, named queries, writes
  server.ts           server facet: thingServer, the store, routes
  worker.ts           worker facet: thingHarness (harness.md)
  web.tsx             page facet: thingPage, views (page.md)
  test/               one test file per source file
```

`server.ts` runs once per Pi as trusted code, `web.tsx` per tab as the person, `worker.ts` per session as its agent.

- Each facet is `export default defineFacet((host, self) => { … })`, found by file name; nothing registers a plugin.
- **Imports:** `@earendil-works/p4/v1`; `/v1/server`, `/v1/worker`, `/v1/web` in their facets; `/v1/testing` in
  `test/`; your own files; your npm dependencies (bundled). A web facet also gets the host packages (React, React DOM,
  Elanor, Marked, Elanor's Base UI parts), never as dependencies. No facet imports Chord directly or uses `import()`.
- **Another plugin's kind or contract comes only through `/v1*`.** A path out of your plugins root is a build error; a
  path into a sibling builds as a copy, a second module whose contexts and registries are not the shared ones (sign-in,
  sessions and coding still reach into `things/` this way: don't copy). A third party's kind is a pinned npm dependency.
- **Tests** of a built-in plugin may also import `test/until.ts`, `plugins/things/test/*`, `things/contract.server.ts`
  and, for plan tests, Chord's SQLite adapter; a third party's have `/v1/testing` only.
- **Built-in or under test:** a folder in `apps/p4/plugins/` is built-in, loaded by every Pi and every test server; a
  plugin elsewhere is loaded with `testServer({ plugins: [dir] })`. Never pass a built-in folder there (it loads twice).
- **Apply** rebuilds changed plugins and restarts their objects; tables stay. Changing what `/v1*` re-exports (a
  built-in kind's `contract.ts` too) answers "restart needed".

## 2. A kind: `defineThing`

A kind is data holding one Chord contract (`Kind.contract`) with one `version`.

```ts
export const NotesKind = defineThing("notes.notes", {
	version: 1,
	makers: "anyone",
	state: { order: NotesOrder, list: listOf(Note) },
	methods: { more: method(), add: method(obj({ text: NoteText }), str()), /* page, edit, remove, setOrder */ },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["order", "list", "more", "page"] },
		write: { label: messages.message("tickWrite"), gives: ["read", "add", "edit", "remove", "setOrder"] },
	},
	defaultTicks: { everyone: ["read", "write"], agents: ["read", "write"], guests: ["read"] },
	input: obj({ text: opt(NoteText) }),
});
```

| Field | Rule |
| --- | --- |
| name | `<plugin>.<kind>`; kinds, workspace kinds and interfaces share one name space; one plugin serves a kind |
| `ticks` | verbs; `label` a message; `for` `"people"`, `"agents"` or `"all"` (default); `gives` members and ticks. No `gives`: a flag tick, read as `granted.has("bash")` (`tools/contract.ts:14-25`) |
| `defaultTicks` | what a new link starts with for `everyone`, `agents`, `guests`; decide `guests` on purpose |
| `makers` | always stated: `"anyone"`, `"people"` (credentials, money, code), `"plugin"` (default: server code only) |
| `workspaces`, `stacking` | only when not `"many"`, `"all"`; `stacking: "nearest"`: one per workspace, the nearest wins |
| `input` | what a make hands over, checked on the server; never a secret |
| `one` | `{ name, input }`: the plugin's single thing, fixed in Pi; server code finds it with `OneThing { kind }` |
| `views` | on main, the view ids its `thingPage` registers, exactly, in order (`views: ["notes.notes"]`); goes with ERNDL-1404 |

- **One tick lets a party in;** a member no tick gives is there for everyone let in. Put every member under a tick or
  say in a comment why it is plain.
- **An editing tick gives the reading one** (`write: { gives: ["read", …] }`). Writing without reading is its own tick
  (`drop: { gives: ["add"] }`). Default both, so withholding Write leaves a reader.
- **A name is one member or one tick over the kind's whole history.** A colliding method takes another name
  (`castVote`, `linkThing`).
- **Decide in version 1 what each tick gives:** making a plain member given starts a new history; old tick rows then
  count for nothing.
- **No settings:** a setting is state plus a method behind a tick (`setOrder`).
- `granted`, and answers read as data (`things.answerOf`, `givesTo`), already hold the ticks given ticks give, and
  their members: never expand a set by hand.

## 3. Serving it: the store and `thingServer`

**The store** is a `local` with empty params, `<plugin>.store` (`notes/store.ts:34-145`): it owns the tables, keys
rows by thing id, reads through named queries, writes one transaction each, and checks no caller. Columns are plain
`str()`, `int()`, `num()`, `bool()`, `opt(…)` or `json(…)`: no bounds or patterns (argument schemas check them).

```ts
const Rows = defineTable("notes.rows", { version: 1,
	columns: { notebook: str(), id: str(), text: str(), at: int(), author: json(Caller, { version: 1 }) },
	key: ["notebook", "id"], indexes: { by_time: ["notebook", "at"] } });

host.serve(NotesStore, (_params, self) => {
	const rows = self.table(Rows);
	return {
		notes: self.queries(rows, { map, reads: ["id", "text", "at", "author"] }, {
			// Index `by_time`: the notebook fixed, then `at` either way.
			of: ({ notebook, order }) => query(Rows).where((n) => eq(n.notebook, notebook))
				.orderBy((n) => n.at, order === "newest" ? "desc" : "asc"),
		}),
		edit: ({ notebook, id, text, author }, ctx) => self.tx(async (tx) => {
			if ((await tx.get(rows, { notebook, id })) === undefined) throw noNote(notebook, id);
			tx.update(rows, { notebook, id }, { text, at: await nextAt(tx, notebook), author });
			return null;
		}, ctx),
	};
});
```

**`thingServer`** registers the kind and serves one object per thing and caller (`notes/server.ts:31-63`). The things
layer admits; `implement` only reads and writes.

```ts
thingServer(host, NotesKind, {
	implement: ({ thing, caller, self }) => {
		const store = self.get(NotesStore, {});          // self.get only in the factory
		const people = self.get(People, {});
		let loaded: NotesList | undefined;               // set by the `list` builder; `more` comes with it (both Read's)
		return {
			order: () => orderOf(self, store, thing),      // a builder: runs only for a caller granted `order`
			list: () => {
				loaded = notesList(self, store, people, thing);
				return loaded.value;
			},
			more: (ctx) => loaded!.more(ctx),
			add: ({ text }, ctx) => store.add({ notebook: thing, text, author: caller }, ctx),
		};
	},
	making: async ({ thing, input, by }, ctx) => { /* the first note, author callerOf(by) */ },
	deleted: async (thing, ctx) => {
		await (await ctx.get(NotesStore, {})).clear({ notebook: thing }, ctx);
	},
});
```

`self.list` answers `ListHandle<Row>` (`{ value, more }`; `WholeList<Row>` without `first`), both exported by `/v1`.

| Hook | When | Rule |
| --- | --- | --- |
| `implement` | per caller: `{ thing, workspace, caller, granted, self }` | given members are builders; `caller` is for authorship only |
| `making` | before the make's commit: `{ thing, workspace, input, by }` | a throw makes nothing; a refused commit runs `deleted` |
| `made` | after the commit | retried until it succeeds: idempotent |
| `deleted` | after the thing went, or a refused make | retried, safe to repeat; writes need no gone check |
| `workspaceGone` | a workspace is gone | clears per-workspace data |

- **No access check** in `implement`: what is not granted does not exist on the object. Only a method naming
  *another* thing (a machine) checks the caller there: `givesTo(self, workspace, caller)` or `things.answerOf(…)`.
- **Shared connections stay shared** (the store or a host-lifetime object); a native is owned with `self.open(open,
  close)` (`runner/server.ts:9-21`).

## 4. Making, workspace kinds, interfaces

**Making.** `makers` is only a ceiling: the caller also needs the workspace's Make tick (`makeTick(Kind)`, or
`@make:*`) there. A plain workspace gives nobody Make (its maker and the owner hold it); Everyone here covers people
only, agents need the Agents row. So "anyone present makes notebooks" is a workspace kind's default, or one write:

```ts
defaultTicks: { everyone: [makeTick(NotesKind)], agents: [makeTick(NotesKind)] },   // a workspace kind's
// a Manage ticks holder's Workspace reference (`withTicks(ref, "manageTicks")`):
await manager.setTick({ thing: workspace, party: { kind: "agents" }, tick: makeTick(NotesKind), value: "given" }, ctx);
```

Agents are offered only kinds that give agents a tick. Server code calls `makeThing(things, Kind, { workspace, name,
input, by }, ctx)`, the page `useMakeIn()`, the agent `makeAsAgent` (`/v1/worker`; `session.make` is planned: harness.md). `by` is a
`Source`; `callerOf(by)` makes it an author. The maker gets every tick that fits it, as ordinary rows.

**Workspace kinds** are data plus hooks, unversioned ([things.md](things.md)):

```ts
export const Coding = defineWorkspace("coding.coding", { leaf: false, makers: "people", input: obj({}),
	defaultTicks: { everyone: [makeTick(Project), makeTick(SessionWorkspace)] } });
workspaceServer(host, Coding, {
	making: async () => ({ things: [{ kind: CodingToolsKind, name: "Coding tools", input: {}, fixed: true }] }),
});
```

A workspace's own state lives in things it is made with (`things` in `making`'s answer, one commit; `fixed: true`:
never unlinked or moved). `madeIn` limits the parents.

**Interfaces** are one contract many kinds implement (`environments/contract.ts:17-39`): the owner declares it
(`defineInterface`) and registers it (`thingInterface`); a kind declares `implements`; consumers hold through it,
never naming a kind (`thingAs` on the server, `useThingAs` on the page, `thingHarness(self, Interface, part)`).

Interface names are reserved in the kind; a plain interface member stays plain; a kind adds no members to an
interface tick. Native code goes through the owner's registries keyed by kind
(`environments/contract.server.ts:84-87`).

## 5. Messages, refusals, routes

**Messages** (`notes/messages.ts:11-36`). The namespace is the plugin's name; keys are names (`noNote`), never English.
A message sent as data is `messages.message("key", …)`; plurals and dates are catalog functions.
Contribute `messages.translations` to `Translations`. Prompts, tool descriptions, logs and codes stay English. Test:
`checkCatalog(messages)`.

**Refusals** are thrown inside the write's transaction: English text for logs and agents, a message for people.

```ts
function noNote(notebook: string, id: string) {
	return invalid("args", `notes: ${notebook} has no note ${id}`, { message: messages.message("noNote") });
}
```

`invalid("args", …)` for a bad argument or a refusing state; `forbidden(…)` for a caller who may not use another thing;
`reportError("<plugin>: …", error, ctx)` for a failure nobody awaits. Texts start with `<plugin>: `. Secrets never
reach an error, log or state. Tests assert the code and the key.

**Routes** carry bytes a browser reads or sends directly (downloads, uploads, streams); everything else is a member.
Contribute `Http`'s `routes` from `contribute(host, "<plugin>.<route>", …)` (`sign-in/providers.ts:15-44`); a handler
answers an `HttpResponse` (`json`, `bytes`, `error`). A route about a
thing reads `request.query` as the trust boundary it is, holds the thing **as the person**
(`ctx.get(Kind.contract, { workspace, thing })`: admission applies), answers 403 when the member is absent, and ends a
body the moment the hold loses it (`abortWhenLost(ref, member, controller, ctx)`, `/v1/server`). Every way out releases what
it opened, once.

## 6. Versions and migrations

- **Until the first lasting deploy** (the team's own p4, not p4.mariozechner.at) tables and contracts change in place
  at version 1; stored data may be wiped.
- **After it,** stored data survives updates. A table's columns, key and indexes are its version: a change is
  `evolveTable` with what each old row becomes, plus a test opening the old store. A `json` column or a document
  migrates with `migrate(old, from)`.
- **A kind's next version** is `Prev.evolve((e) => e.removeTick("export"), data?)`: Chord's member and tick edits, the
  things data in `data`. Tick rows follow the history. Older holders are served through `accepts`, or `"refuse"`d.
- A contract's `version` is the wire's: nothing stored migrates with it. A pending make's stored input must still
  pass the new `input` (new fields optional).

## 7. The shared rules

**Data**
- One owner per datum, written only through it. No copies: a named query, a join or `exists`.
- No hidden caps. A list is `self.list` with `more`; a set deciding access is read whole or fails closed. A list of
  stated small size (a workspace's things) is read whole: `self.list` without `first`.
- Index and order columns are never optional (store "none" as 0). Each named query names its index in a comment and
  has a plan test ([testing.md](testing.md)). A list's whole order, the key Chord appends included, is its index's: one
  index per order. With `inArray` on a column, order by that column first.
- Changing some columns is `tx.update`, never `put`: readers of other columns skip.
- Hot details (streamed tokens, progress) never reach a table a list reads. `self.count` only where an index bounds it.
- In a transaction read first, then write; deletes last.

**Lists**
- A list member is `listOf(Row)`, backed by a `self.list` value only. It runs only while followed (a hold naming it, a
  watch). A member beside it reads its own sources or is `whileFollowed(schema)`.
- A kind's `listOf` member is one window per caller; a list object of your own is one per screen (its id in params)
  when paged, one per question and caller when whole. Never chain pages or grow "the first n".
- Drive a list from what the person has; `exists` is never its selective part.

**Access**
- A person's data comes from admission, never params; params only narrow. Conditions are built by server code.
- Per-person rows (pins, marks) are filtered by the person.
- No `self.job` in an admitted type: work for a person lives in a local store and asks again each run.
- Never read a caller from a `ctx` that passed through another plugin's store: hooks get `by`.

**Reload:** what survives is in tables and documents; writables start over. Reload every facet you touch while in
use (a list open, a worker running), in a test.

**Values handed to Chord** (state, admissions, params, arguments, results) are never changed afterwards: make a new
one, as Chord compares by identity. What Chord calls back
alone is a property (an arrow function), never a method.

**Code:** the root `AGENTS.md`'s Chord v2 style holds for plugins (one concept per file, a header line, doc comments,
no flag parameters, tagged unions, casts with their why). Also:
- Comments say why, never history (issue keys, decision numbers).
- No runtime checks of typed values from our own modules.
- No module-level state; caches: [testing.md](testing.md) rule 8.
- No English in state (`""`; the view renders a message). No text keys built by hand (`` `person:${id}` ``): a key
  comes from `callerKey`, `partyKey` or `sourceKey`; stored or compared, a tagged union or two columns. Import the owner's constant (`ThisDevice.name`), never a kind name written out.
- Use Chord's primitive (`keyedEntries`, `self.follow`, lists), never a hand-made one.

## 8. Latency and cost

- A change costs what it changed: keep unchanged row objects (`mapShared`, `notes/server.ts:156-163`); equal derived
  arguments keep a query.
- An agent's tool reads a page now (`notes/server.ts:114-142`), not a held list that grows.

## 9. Footguns

```ts
// A capped plain list: runs for every holder, hides row 1,001
items: self.liveQuery(store.items.of, { thing }, { first: 1000 })
// right: state `items: listOf(Item)`, built in its builder (only for callers granted it)
items: () => self.list("items", [[store.items.of, { thing }]], { first: 50 }).value

// An access check of your own
add: (args, ctx) => { if (!granted.has("write")) throw forbidden("…"); … }
// right: Write gives `add`; without it the member is absent
add: (args, ctx) => store.add({ thing, ...args, author: caller }, ctx)

// A touch as a put: wakes every reader
tx.put(rows, { ...row, seenAt: now })
// right
tx.update(rows, { thing, id }, { seenAt: now })

// A value changed after Chord got it: nothing updates
state.rows.push(row); return state;
// right
return { ...state, rows: [...state.rows, row] };

// The maker from ctx in a hook: that is the things store's caller, the server
making: async ({ thing }, ctx) => author(ctx.principal)
// right
making: async ({ thing, by }, ctx) => author(callerOf(by))

// A new admission per derive: re-admits every caller on every change
self.derive([answers], ([a]) => (a[ws] !== undefined ? allow({}) : NO))
// right: a constant, and own keys only
self.derive([answers], ([a]) => (Object.hasOwn(a, ws) ? PRESENT : NO))

// A keyed registry composed by hand
compose: (table) => { const m = new Map(); for (…) … }
// right
compose: (table, { report }) => keyedEntries(table, (vs) => Object.fromEntries(vs.map((v) => [v.kind, v])), report)

// A tick named like a member: "Type 'Method<…>' is not assignable to type 'never'"
methods: { edit: method(…) }, ticks: { edit: { label, gives: ["edit"] } }
// right: rename the method
methods: { change: method(…) }, ticks: { edit: { label, gives: ["change"] } }
```

## 10. Reference code

Under `apps/p4/plugins/`, at origin/main.
- **notes**: `contract.ts:60-97`, `store.ts:34-145`, `server.ts:31-63` (`thingServer`), `server.ts:87-108` (a list
  per caller with joined names), `server.ts:114-142` (a page read now), `messages.ts:11-36`, `web.tsx:11-22`.
- **tools**: `contract.ts:14-25` (agents-only flag ticks, `nearest`), `server.ts:9-11` (the minimal `thingServer`).
- **environments**: `contract.ts:17-39` (an interface and a kind implementing it), `contract.ts:51-58` (a `remote`
  projection), `contract.server.ts:28-67` (a cross-plugin rule written once), `machines.ts:24-72` (constant
  admissions over `givesTo`).
- **secrets**: `contract.server.ts:25-62` (plaintext zeroed in `finally`),
  `vault-backends.ts:37-46` (a keyed registry with `keyedEntries`).
- **sign-in**: `mine.ts:11-41` (a person's own list), `sign-ins.ts:121-143` (a timed job off a live query).
- **backup**: `store.ts:276-295` (field-by-field comparison), `server.ts:78-115` (the session from the admission),
  `targets.ts:43-69`, `:81-96` (an extension registry with a schema per type, checked at every open).

## 11. Don't copy

- `environments/worker.ts:91-109`, `environments/hosts.ts:13-17`, `providers/registries.ts:11-29`,
  `backup/targets.ts:71-79`: hand-made keyed compose (footgun above).
- `secrets/server.ts:225-277`, `secrets/vault-backends.ts:64-78`, `providers/model-provider-store.ts:523-530`: runtime
  checks and `try/catch` against our own typed modules.
- `providers/session-models.ts:285-297`: a caller built by hand (use `callerOfPrincipal`) and `now[ws] === undefined`
  (a prototype key passes; use `Object.hasOwn`).
- History in comments, also in the model files: `notes/messages.ts:1`, `notes/worker.ts:6`,
  `notes/test/server.test.ts:487`, backup's headers, `runner/local-runner.ts:4`.

## 12. Read next

- Design: [reference/target-api.md](reference/target-api.md) §2 (entry points, host packages), §3 (kinds), §4
  (`thingServer`), §7 (interfaces), §8 (workspace kinds, makes), §11 (ticks), §23 (versions).
- Chord's `docs/plugin-authoring.md`: "Values you hand to Chord", "Tables shown live", "Queries other objects read",
  "Contracts and versions"; `design.md` §10 (store), §21 (reload); `src/documents/README.md` (migrations).
- Source: `plugins/things/thing-server.ts`, `hooks.ts`, `kind.ts`; the exports, `src/api/v1/`.
