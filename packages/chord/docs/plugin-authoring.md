# Writing a Chord plugin

For agents and people writing plugins for an app built on Chord v2. Self-contained: everything a plugin author needs
is here. In the examples the app is "Acme", its API package `@acme/app`; replace it with your app's (its docs name the
package and the versions it provides).

## What a plugin is

A plugin is a feature of a running app: it serves objects (state plus methods) and contributes to the app's
registries (routes, panels, tools). The app loads it on its hosts (the server, its workers, browser pages, terminal
clients), reloads it when it is edited, and leaves it out alone when it is broken. Plugins talk to each other only
through object contracts and registries.

## Layout

An app's plugin root holds **repositories**: every folder at its top is one (a folder `@scope` holds repositories, as
`node_modules` does). A repository is one plugin, or several listed in its `package.json`. A plugin is a folder with
one facet file per host kind it runs on:

```text
plugins/stats/                one repository, one plugin (its facet files at the top)
  package.json                { "dependencies": { ... } }       optional: only for dependencies
  server.ts                   the server facet           one file per host kind the app has, each optional:
  worker.ts                   the worker facet           <kind>.ts, .tsx, .js or .mjs; default export: a facet
  web.tsx                     the web (page) facet
  tui.ts                      the terminal client facet
  contract.ts                 contracts every kind may import (data only)
  contract.web.tsx            contracts and tokens for web facets only (`contract.<kind>.ts(x)` by convention)
  *.ts, *.css, assets/        plain files of the plugin

plugins/weather/              one plugin, its facet files in src/ (a top with none of its own)
  package.json  src/server.ts  src/web.tsx  test/

plugins/acme-suite/           several plugins, one package.json
  package.json                { "dependencies": { "zod": "3.23.8" }, "chord": { "plugins": ["polls", "stats"] } }
  polls/server.ts  polls/contract.ts
  stats/server.ts             imports ../polls/contract.ts and ../shared/vote.ts (copies)
  shared/vote.ts              no plugin: any plugin of the root may import it
```

- **Its name** in the app is its folder's path inside the root: `stats`, `weather`, `acme-suite/polls`,
  `@acme/polls` under a scope folder. Segments of letters, digits, `.`, `_` and `-`; anything else is reported
  ("rename the folder"). Reloads, marks and errors name it so. A `package.json`'s `name` plays no role; what your plugin
  declares is named the app's way (its docs say how).
- **`chord.plugins`** lists a repository's plugin folders: `"chord": { "plugins": ["./notes", "plugins/*",
  "!plugins/draft"] }` (paths, globs and `!` exclusions; `.` is the repository itself; a listed folder inside another
  listed one, or one without a facet file, is reported; a glob follows a link inside the repository). Without it the
  repository is one plugin: its facet files at its top, else in `src/`; neither is reported ("no plugin found: list
  your plugins in chord.plugins"). A root whose own `package.json` has `chord.plugins` is one repository itself (an
  app's built-in plugins); one whose `package.json` can't be read is reported and lists nothing.
- **Dependencies:** a plugin's are those of the nearest `package.json` at or above its facet files inside its
  repository: the repository's, or its own folder's in npm workspaces (the workspace top lists it in `workspaces`). They
  are installed once per such `package.json` (at the workspace top for a workspace, `workspaces` matched as npm does),
  so plugins sharing one share one install; an edit of it (or of the workspace top's) asks for the install. The app
  runs it (`plugins.installDependencies(name, ctx)`), or you run `npm install` there yourself and the app accepts it
  (`plugins.acceptInstall(accept, ctx)`, its judge deciding per install top): the next apply rebuilds the plugins
  sharing it from `node_modules` as it is then.
  `"chord": { "external": ["better-sqlite3"] }` keeps named packages external in Node facets (native addons); Node
  keeps the version it loaded first, so a new version of one runs only in a new process. A plugin without a
  `package.json` above it has no dependencies.
- **Files of the root outside any plugin** (a repository's `shared/`) are plain files: a plugin that imports one gets a
  copy, rebuilt when it changes. A repository linked into the root from elsewhere counts as the root's.
- A **single-file plugin** is a file at the top of a root (one that is no repository itself) named `<name>.<kind>.ts`
  (or `.tsx`, `.js`, `.mjs`): `hello.server.ts` and `hello.web.tsx` are the plugin `hello` with two facets. No
  `package.json`, so no dependencies; it imports only the app's API and defines its contracts inline. When it needs
  more, make it the folder `hello/`: the app treats it as the same plugin.

## A facet

```ts
// plugins/stats/worker.ts
import { defineFacet, int, local, str } from "@acme/app/v3";
import { Indexers } from "@acme/app/v3/worker";
import { Notes } from "../notes/contract.ts";

const Stats = local("bob.stats", { version: 1, params: { project: str() }, members: { words: int() } });

export default defineFacet((host, self) => {
	self.contribute(Indexers, { name: "word count" });                 // a registry entry while the plugin is loaded
	host.serve(Stats, ({ project }, self) => {                          // a factory, run per object
		const notes = self.get(Notes, { project });                      // a dependency: Stats waits until Notes is live
		return { words: self.derive([notes.text], ([text]) => text.split(/\s+/).filter(Boolean).length) };
	});
});
```

A facet only declares (`host.serve`, `self.contribute`, `host.references`), synchronously. Everything at runtime
happens in objects: state in documents and tables, standing behaviour in a `local` object with empty params (it lives
as long as the host). Names are prefixed by the plugin (`bob.stats`).

## Values you hand to Chord

Everything you hand Chord is plain data (JSON plus bytes) that you never change afterwards: a state value, an
admission's value, a reference's params, a method's arguments and result, a condition. Chord keeps the object you gave
it without copying it, and compares by identity first: the same object is "unchanged".

```ts
// Wrong: one kept object, changed in place. The second decision is the same object: Chord sees no change, the
// person's object is not rebuilt, and nothing reports it.
const decision = { granted: [] as string[] };
admit: (params, principal, self) => self.derive([role], ([r]) => {
	decision.granted.length = 0;
	if (r === "editor") decision.granted.push("edit");
	return allow(decision);
});

// Right: a new value every time.
admit: (params, principal, self) => self.derive([role], ([r]) => allow({ granted: r === "editor" ? ["edit"] : [] }));
```

The same for a writable: `items.set([...items.value, item])`, never `items.value.push(item); items.set(items.value)`.
Nothing freezes values or checks this; a mutated value simply never arrives.

Ids are values like any: give each kind of id a brand so TypeScript tells them apart, at no cost on the wire or in the
store (`test/examples/101-branded-ids.ts`):

```ts
type WorkspaceId = Brand<string, "workspace">;
const WorkspaceId = str<WorkspaceId>();                    // the same JSON, check and fingerprint as str()
const newWorkspace = () => crypto.randomUUID() as WorkspaceId;   // the one place its values are made
params: { workspace: WorkspaceId, note: NoteId }            // a swapped id in a get, a row or a query: a type error
```

Keys and conditions are checked by brand: `tx.get(rows, { notebook, note })` refuses the two swapped, and
`eq(r.workspace, thing)` a thing's id where a workspace's belongs (a condition infers from its column alone; name a
wider type to compare as it: `inArray<ThingId>(r.machine, things)`).

The helpers take any subtype of `string` or `number`, so another library's ids fit as they are (Durable's
`int<EntryId>()`); a literal union (`str<"on" | "off">()`) is your promise, not a check: `oneOf` checks it.

## Tables shown live

A table has no watch. To show its rows live, the object owning it declares a live query with a limit:

```ts
host.serve(Store, (_params, self) => {                 // a local type with empty params: it may have tables
	const items = self.table(Items);
	const newest = self.query(items, query(Items).orderBy((i) => i.id, "desc"), 50);
	return { items: newest, add: async (row, ctx) => self.tx(async (tx) => tx.put(items, row), ctx) };
});
```

- Chord runs it before the object goes live and again in each commit of the object that writes the table; watchers get
  only what changed. A commit writing no such table runs nothing.
- Only the object's own tables, the query fixed for the object's attempt (decide it from params), the limit required
  (`invalid/args` without one).
- One query per writing commit, at most `limit` rows (for 100 rows about 60 µs more per commit, 80 µs when watched;
  `benchmarks.md`): there may be dragons for a table written hundreds of times a second. Keep a document for those.
- Never read a table in `self.open` to fill a window: a live query reruns by itself after every commit and at a
  reload's restart; a read in `self.open` is a one-time snapshot.

## Queries other objects read

`self.query` is for your own windows. What other objects read, a store offers under names (slice 14):

```ts
// contract: the queries, each with the schema of its arguments (part of the fingerprint)
sessions: queries(SessionRow, { visible: obj({ app: str(), condition: unknown() }), one: obj({ id: str() }) }),

// the table's owner: one builder per listed query; `reads` are the columns the mapping gets
const sessions = self.queries(rows, { map: rowOf, reads: ["id", "title", "state", "lastTouch"] }, {
	visible: ({ app, condition }) => query(Rows).where((s) => eq(s.app, app))      // index by_app (app, lastTouch)
		.whereNode(SessionColumns, condition).orderBy((s) => s.lastTouch, "desc"),
	one: ({ id }) => query(Rows).where((s) => eq(s.id, id)),
});

// any object on the store's host
const store = self.get(SessionsStore, {});
self.liveQuery(store.sessions.visible, args, { first: 50 })     // Watchable<{ rows, more }>; `args` may be a watchable
self.count(store.sessions.visible, args)                        // Watchable<number>: read the rule below first
await store.sessions.visible.page(args, 100, ctx, { after })    // not live: for jobs and scripts
```

- **Name the index.** Each builder says, in a comment, which index its order and its condition's selective part run
  on, and gets a plan test. An `inArray` on one column with an order on another walks the order's index: order by
  the `inArray` column first.
- **A write names what it changes.** `tx.update(table, key, { lastTouch })` tells every reader which columns
  changed: the ones that depend on none of them skip for free, the others ask one keyed probe before they run. A
  `put` tells them nothing. A touch is an `update`.
- **`reads` is a projection.** A column the mapping does not list is absent (also one the query orders or matches
  by), and its changes re-run nothing. `partnerReads` is the same for a joined set's row.
- **A transaction of many rows runs the reads over its table.** A read asks at most eight probes per commit; past
  that it runs. Imports and bulk writes cost one run per open read, not one probe per row.
- **A reader's arguments come from what is there when the object activates:** params, references, registries,
  writables. Reads open before natives and followed sources, so an object waiting on a read holds no native;
  arguments computed from one fail the object `broken`, with this rule in the message.
- **A count is exact and expensive.** Every run reads every matching row, nothing caps it, and every write to its
  tables runs it again unless it is an `update` of no condition column. Count what a key or an index bounds (a
  team's sessions), never behind a hot condition column. The number of loaded rows is free: `rows.length`, with
  "+" while `more`.
- **Another plugin's rows: a column set.** Its contract declares the columns you may use (`defineColumns`), its
  table `exposes` them. Test `exists(Set, { setColumn: column }, (t) => condition)`, or join one row by its key:
  `query(Mine).join(Set, (row) => ({ id: row.session }))`. Tables are matched only by equality to the set's key or
  a declared index.
- **The driver finds, the condition decides.** Drive a list from rows the person has (their teams, their shares,
  what they created) and apply their whole condition to what the rows point at. An `exists` is never the selective
  part of a list: it walks the table for a person who sees few of many rows.
- **Conditions are built by server code** (`compile(Set, condition)`, `whereNode`, `existsNode`). Clients send
  values (an app id, a team), never a condition.
- **No substring filter.** The only text operator is `prefix`. Filtering as you type goes through a search
  plugin's method, its hits read with a named query; never read everything and filter in a derive.
- **A screen's list is `self.list`.** `self.list("sessions", [[store.sessions.visible, args]], { first: 50 })`
  returns `{ value, more }`: `value` (`{ rows, moreAfter }`) is the state member, `more` the method's body. One
  remote object per screen, with the screen's own id in its params (a fresh id is a fresh list). Never chain
  `liveQuery` calls or page methods to build a list, and never read "the first n" with a growing n: a row that moves
  would leave a gap. `moreAfter` may be stale after a delete: a `more` that loads nothing turns it false.
- **A list a screen shows whole is `self.list` without options.** `self.list("notes", [[store.notes.of, { notebook
  }]])` returns `{ value }`: every row from the first value, `moreAfter` always false, no `more`. It is a list in
  everything else (followed only while watched, each change as row diffs). Each open one holds every row it shows (a
  SQL list stores, keys and decodes each one), so read whole what a screen shows whole (a tree's level, a notebook's
  notes), and page what can grow without bound. Never write "whole" as a huge `first`.
- **A source of access fails closed.** A read that decides what someone may see throws when it has `more` rows
  than it read.

## Rows kept in memory: ordered members

When another runtime keeps the rows of a list in memory, in order (an access index, a view of cached records), it
offers them as an ordered member: `rows: ordered(Row, { key: ["id"], order: ["hidden", "name"] })` in a `local`
contract, implemented by `self.ordered(attach)`, and screens list it with `self.list("rows", ref.rows, { first })`,
or whole with `self.list("rows", ref.rows)`.

```ts
rows: self.ordered(async (observer) => {
	view.observers.add(observer);
	return { value: view.records, detach: () => view.observers.delete(observer) };
}, { project: (record: Session) => ({ id: record.id, name: record.name, hidden: marks.hidden(record.id) }) }),

// after a commit, inside its batch: splice the array in place, then tell it
view.records.splice(at, 1);
observer.advance({ kind: "value", value: view.records, ops: [["p", [], at, 1, []]], retired: false }, ctx);
```

- **Hold your own values, project at the window.** With `{ project }` the array holds anything (your cached records,
  a class with methods) and `project` makes the member's row of one; Chord calls it only for the values a window
  shows, the first past a window's end, and the probes of a search through a kept end (`chord.ordered.projected`).
  Without it, the array holds the rows themselves.
- **Typed by your values.** The observer's calls carry them (`OrderedValueCall<V>`), checked: type the attachment
  (`OrderedValueAttach<Session>`), or, written inline, annotate its return type or `project`'s parameter, as above.
- **Keep the order of the projections.** The array is in the member's order of its values' rows as they project now.
  Whatever changes a value's row (a mark, a field) you tell as a splice of that value, out and back in at its place, in
  the same batch: Chord never projects a value again on its own.
- **Tell a move as ascending splices.** A value whose row moves up goes in at its new place first, then out behind
  it: `["p", [], to, 0, [value]]`, then `["p", [], from + 1, 1, []]`; one moving down goes out first, then in.
  "Out, then in" for a move up is not ascending, and every window reads the array whole again: in example 92, 8
  projections for a move that costs 1.
- **Every call is applied at once.** With `{ project }`, Chord applies each call as you make it (inside the batch
  running, else in a commit of its own), never later: splice your array in place, or hand a new one (a rebuild, as
  `["r", values]`) and splice that one in place right after, at any time. Tell each change from the cache feed inside
  the commit's batch to make it part of that commit's frames; never change an array you passed as an op's values.
  Ops are top-level splices `["p", [], at, removed, values]` in ascending order, or `["r", values]`. A plain
  `self.ordered(attach)` stays as it was: a new immutable array each time, calls made outside a batch applied together
  on the next microtask, and `sortedSplices(before, after, Rows)` makes its ops for rows recomputed whole.
- **Failures.** A `project` that throws fails the lists it was making rows for (`query_failed`, their last rows kept)
  until the next value; a failed call or a failed end of your runtime fails the source (`follow_failed`). Both reach
  `onError` a microtask later, once the failing call is applied: a handler that corrects your runtime there (drops the
  record it could not read, supplies a fallback) makes ordinary calls, each applied in its own right.
- **Rows of what was typed: an input.** A search (a picker, "link a thing") is one list object per open screen whose
  rows depend on the query. Make the query a writable of the source and attach for it: `self.ordered(typed, (query,
  observer, ctx) => attach(query, observer, ctx))`, with a method that sets it (`search: async (q) => { typed.set(q);
  return null; }`). Each new value lets go of the attachment, every list over the member starts again at a first page
  of the new rows (a `more` asked meanwhile, also right after the search in the same turn, is a page of them), and
  holders see one replacement once the new rows came; an input overtaken while it attached is never shown. Don't
  switch attachments by hand, and don't make a list object per keystroke. The input is the source's attempt's: its
  restart is another input (its lists open a first page of the writable's initial value), so a page re-sends its
  search when its hold becomes live. Example 96.

## Tables in memory: cached tables

Start with SQL: a live query or a named query answers a condition on one table. When a rule over rows of several
small tables decides what someone sees (access, a tree, presence), and it must answer synchronously for every screen
and admission, cache those tables:

```ts
host.serve(Store, (_params, self) => {
	const links = self.table(Links); // indexes: { by_thing: ["thing"], by_path: ["path"], by_sort: ["workspace", "sort"] }
	const cache = self.cache(links, {
		indexes: { here: byEq("workspace"), byThing: byEq("thing"), under: byPrefix("path") },
		ordered: { inOrder: { by: byEq("workspace"), order: ["sort"] } },
	});
	// cache.index("here").get("family"): every link in Family, synchronous, complete, anywhere on the host (live: read
	// it now, call `get` again later)
	return { facts: { links: cache }, link: async (row, ctx) => self.tx(async (tx) => tx.put(links, row), ctx) };
});
```

- **Metadata only.** A cache holds every row of its table in memory: a links row of two key columns, three more and
  four indexes measures 518 B, each part's cost listed in `benchmarks.md`, "Cached tables" (about 29 B a row per
  shared index entry, 77 B per one-row entry).
  Content (texts, JSON) stays on disk: a `json(...)` column is cached only when listed, a `host(...)` column never.
- **Keep only what you read: `map`.** The cache can hold your own compact record of each row instead of the row:
  ```ts
  const sessions = self.cache(t.sessions, {
  	columns: ["id", "parent", "pathText", "kind", "attention", "touchedAt", "summary"], // what map gets, typed
  	map: (row) => ({
  		id: row.id, parent: row.parent, pathText: row.pathText, kind: row.kind, attention: row.attention,
  		touched: Math.floor(row.touchedAt / 1000), // seconds: a small integer
  		turns: row.summary.turns, // the one field of the summary you show
  	}),
  	intern: ["kind", "attention"], // one shared string per value, however many rows repeat it
  	indexes: { children: byEq("parent"), underOf: byPrefix("pathText", { eq: ["kind"] }) },
  });
  ```
  Reads, index entries and the change feed give your records, typed by `map`. Keep the key, every column an index
  reads and every `intern` column under the column's name with the row's value (Chord checks each record and refuses
  one that doesn't, naming the field); everything else is yours to convert or leave out. Leave the row `map` gets as
  it is, and return a fresh plain object with writable fields (not frozen: Chord interns them in place); reference
  other records by their ids, never by object (a record is replaced at every change of its row). To expose a mapped
  cache through a `cached(...)` member, give `map` a `schema` of exactly the record's fields, at every depth (each
  member of a union, nested objects, array elements). `intern` works without `map` too, for `str()` columns.
- **Keep only the live rows: `where`.** A table that flags rows (archived, 0 while live) need not keep the flagged ones
  in memory. Declare the table index the load reads by, the `where`'s columns (the key follows in every index):
  ```ts
  const Links = defineTable("links", {
  	version: 1,
  	columns: { workspace: str(), thing: str(), path: str(), archivedAt: int() },
  	key: ["workspace", "thing"],
  	indexes: { live: ["archivedAt"] }, // the load's index: without it the cache is refused
  });
  const links = self.cache(self.table(Links), {
  	where: { archivedAt: 0 }, // only live rows
  	columns: ["workspace", "thing", "path"], // the flag need not be cached
  	indexes: { here: byEq("workspace") },
  });
  ```
  A write that sets the flag (one bulk `updateWhere` for a whole project) takes its rows out: the feeds see each as a
  deletion, its memory goes; setting it back brings them in as inserts. Other bulk writes read back only the kept
  rows, so the archive costs them nothing. `map` never sees a row outside the `where`. A `cached(...)` member's facts
  declare the same `where`. A `where` on a leading part of the key needs no index of its own: the primary key serves.
- **Nothing to report.** Write as always; the commit step reads every changed row back and the cache adopts it after
  `COMMIT`, a bulk `updateWhere` or `deleteWhere` included. An `update` of columns the cache neither caches nor names
  in its `where` costs it nothing.
- **Indexes are declarations** over the row's own cached columns: `byEq(...columns, { where? })`, `byPrefix(column, {
  eq?, where? })` (paths: a row under every `/`-ending prefix, its own included; with `eq`, within equal values of
  those columns, read `get(prefix, ...values)`), ordered `{ by: byEq(...), order }`. No functions, no other table's
  columns. Each needs a table index it mirrors (Chord refuses one without; a prefix within `eq`: the `eq` columns, then
  the prefix column; ordered: the `by` columns, then the order).
- **Entry reads are live:** `index(...).get(...)` gives the entry's own map and `ordered(...).rows(...)` its own
  array, changed in place at each commit (an entry growing from one row to two, or back, is a new map; an emptied entry
  is dropped, a later one is new; no entry gives a shared empty one). Read them now and don't keep them across turns:
  call `index(...).get` or `ordered(...).rows` again.
- **Every row: `rows()`.** `cache.rows()` iterates every row the cache holds, each once, in no stated order, with no
  copy: a directory of every person needs no index kept only to walk it (`for (const person of persons.rows())`). It
  is live like the entry reads: iterate it now. Inside a step check, `read(cache).rows()` includes the group's earlier
  steps, but it walks every row inside the commit step, which holds the store's commit queue (and, when an earlier step
  changed this cache, every key it changed too, allocating per key): in a check, read by `get` and indexes where they
  answer, and keep `rows()` for the owner's own reads.
- **Follow your cache's commits** with `cache.subscribe((changes) => …)`: once per commit that changed it, with each
  row's `{ key, before, after }` typed as the cache's rows (`undefined`: absent), after every cache of the commit
  adopted it (read any of them: they show the whole commit); it returns the removal. It runs inside the commit's
  publication: read caches there, but don't write: a `self.tx` inside it rejects `invalid/reentrant`. A listener that
  throws is removed and reported (`listener_error`). It ends with the attempt: a restart's factory subscribes again.
- **Follow a whole commit** with `self.subscribeCommit((commit) => …)` in the factory when your memos read several of
  your caches: once per commit that changed any of them, after all of them adopted it and their per-table listeners
  ran, with `commit.changes(cache)` for each of your caches (empty when the commit left it unchanged). Update a memo
  there, not in a per-table listener, which runs while a later table of the same commit is still to be told. Declare it
  before or after the caches. The same rules hold: read, don't write; a throw removes it; it ends with the attempt.
  ```ts
  const members = self.cache(t.members, {});
  const ticks = self.cache(t.ticks, { indexes: { of: byEq("workspace", "person") } });
  self.subscribeCommit((commit) => world.apply(commit.changes(members), commit.changes(ticks)));
  ```
- **A permission and its write as one decision:** `tx.check((read) => …)` runs in the commit step before the writes,
  over the caches as the commit finds them; throw to refuse (the object stays live). A check is synchronous: it may
  not return a promise. Inside a check read through `read` (`read(cache)`, `read(ref.facts)`); a cache read directly
  shows only what is adopted.
- **Other plugins read your caches** through a `cached(...)` member that declares what they may read: `cachedFacts({
  links: { row: LinkRow, key: ["workspace", "thing"], indexes: { here: byEq("workspace") } } })`. Your cache must have
  that key and those indexes, of the same forms (it may have more of its own); renaming one is a new contract. Holders
  get a read handle with no reads of its own, typed by the declaration: only a step check's `read` reads it (`get`, the
  declared indexes, `rows()`).

## Who may do what: admission

A factory is synchronous: it cannot read rows about its caller before it builds the caller's object. A remote type
whose access depends on data declares an **admission** (slice 14): the contract names the value, `admit` reads the
data and decides, and the factory is handed the value. What a caller may do is said by **ticks** (D149): one shape
for everyone and `ticks`, each giving members and other ticks (or nothing: a right that is no member); a member some
tick gives is there only for a caller granted a tick that gives it, a member no tick gives for everyone admitted.

```ts
// contract.ts (`import { messages } from "./messages.ts"`: see "What a plugin may import")
export const Transcript = remote("notes.transcript", { version: 1, params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	admission: obj({ mode: oneOf("read", "write") }),
	state: { title: str(), history: arr(Change) },
	methods: { say: method(str(), str()) },
	ticks: {                                              // a tick's label: a message of the plugin's catalog
		write: { label: messages.message("tickWrite"), gives: ["history", "say"] },   // only for writers
		export: { label: messages.message("tickExport") },                          // a right that is no member
	} });
// worker.ts: `PersonHere` is a local object on the worker that follows the server's answer for this person (it
// holds a remote object of the server, in a contract the app's API owns)
host.serve(Transcript, (params, principal, { mode, granted }, self) => ({
	title, history: () => self.liveQuery(...), say,                  // a given state member is a builder
}), { admit: ({ session }, principal, self) =>
		self.derive([self.get(PersonHere, { session, person: principal.id }).mode], ([mode]) =>
			mode === "none" ? deny("no access")
				: mode === "read" ? allow({ mode }) : allow({ mode, granted: ["write", "export"] })) });
```

- `admit` declares only `self.get` (and `at(key)`), `self.registry`, `self.derive` and `self.liveQuery`, and returns
  a watchable of `allow(value)` or `deny(reason, message?)`. It runs first in every attempt. The reason is English,
  for logs; the message is what the person sees, a message as data (`t.message("notShared", owner)`) their client
  renders in their language: it arrives as the `forbidden` error's `details.message` (example
  `test/examples/78-denial-messages.ts`).
- **The value is small and changes rarely** (a mode, a role, the ticks it grants). `granted` holds the granted ticks,
  the ticks they give and the members those give (`granted.has("export")`, `granted.has("say")`). Chord builds and
  sends only the granted given members; a call to one not granted fails `forbidden`. A tick renamed or split in a later
  version (`evolve`'s tick edits) is read back for an older consumer, and `tickMapping(contract, version)` maps tick
  names your plugin stored at an older version. Another value
  rebuilds the person's object; an equal one changes nothing. What a list shows is not in it: a list's condition is
  an argument of its named query.
- A denial shows `failed { denied }`; running calls reject `forbidden/revoked` (except one whose write already
  committed: it answers with its result), later ones `forbidden`. After a write that may take your own access, answer
  without waiting on your own object (design §6, "A call that committed answers"). Sync reads keep the last state
  (values, `ref.granted` and its given members), as they do once a reference ended (released, its object ended, gone,
  its host closed): one gone thing never fails a whole render or turn. Watch `ref.state` to let go of it, and never act
  on a grant alone for work that is not a call on the reference (a flag tick): wait out `loading` and act only while the
  reference is `live` and grants the tick. An object that had failed shows the denial too; when the person is allowed
  again it is retried.
- **In a component, read the reference with `useLive(ref)`** (a terminal: `scope.live(ref)`) and ask for the right
  you need: `ref?.say && <Send />`, `useWatch(ref?.history)`, `ref?.granted.has("export")`. `useLive` gives the
  reference while it is live (and while it rebinds after it was), `undefined` otherwise, and re-renders when the
  person's grant changes, so a writer's controls come and go in the same render as the grant.
- **No `self.job` in an admitted type.** Work for a person lives in a `local` store, carries the person in its
  arguments, and asks the person's access again on every run.
- **The objects an admission reads `accept` their previous version.** A reader whose version is refused is sealed
  until its own code follows (a rollout's gap). While such an object only restarts, the last decision is kept.
- The principal is identity only. Plugins never branch on principal kinds beyond "a person"; they read the value.
- A route's `admit` (the app's base code, `createWorkers`' `admit`) decides who reaches a worker at all; it reads
  only contracts the app's API owns.

## Reports from a worker

A server object a worker reports to needs no check against a worker that is gone. When a worker exits, the app's
workers component closes its link first (a report not handled yet is dropped, a running one is aborted: its
transaction under `ctx` does not commit), waits for the commits already queued, and only then shows the exit in its
state and starts a successor. Write the report inside the call, under its `ctx`. For data you keep across runs of a
worker (the last report of each), store `ctx.incarnation` with it and compare with the incarnation in the workers'
state (the app's API shows it): another incarnation is another run.

## What a plugin may import

| Import | Resolves to |
| --- | --- |
| its own files (`./label.ts`, `./icon.svg?url` in web facets) | inlined into its script |
| the app's API, a version in the path: `@acme/app/v3`, its kind's module `@acme/app/v3/worker` | the app's own instance (a host package), never copied |
| any other file of its root by relative path: another plugin's `../notes/contract.ts`, a repository's `../shared/vote.ts`, another repository's of the same root | inlined (a copy, frozen at this build, rebuilt when the file changes) |
| a package in the `dependencies` of the importing file's nearest `package.json`: `@bob/notes`, `@bob/notes/web` | inlined from `node_modules` at the installed version, through the package's `exports` |
| a plugin inside a dependency on a whole repository of several: `@bob/plugins/notes/contract.ts` | inlined, as any package file |
| a `chord.external` package, a Node builtin (Node facets) | loaded when the script runs |
| `pluginFile` from `@earendil-works/chord/plugins` | the absolute path of a file of this plugin |

**Everything a plugin imports is its own copy, but the host packages** (the app's API and the packages the app
provides, such as React): a contract file copied into two plugins is two module instances, so plugins share identity
only through what the app's API provides (its component tokens and registries), and Chord binds contracts by name,
version and fingerprint, never by object.

Refused at build, each with the file, line and rule:

- `@acme/app/v1` when the app does not list v1 ("@acme/app/v1 is not available: this app provides v3, v2");
  another kind's module (`@acme/app/v3/web` from a worker facet); two API versions in one facet.
- Chord itself (`@earendil-works/chord`): the app's API re-exports what plugins may use.
- A relative path leaving the plugin's root (base code is reached through the app's API, other repositories' plugins
  through dependencies).
- A package not in the `dependencies` of the importing file's nearest `package.json`, or whose files lie, by their real
  paths, outside a `node_modules` at or above that `package.json` (up to its install top): a `file:` dependency linked
  elsewhere, a package importing `../src`.
- A Node builtin in a browser build; `import.meta`, `__dirname`, `__filename`, a literal `import("x")`, top-level
  `await` (read files through `pluginFile`).
- In a single-file plugin, anything but host packages.
- A name a host package doesn't export (`import { defineFacet } from "@acme/app/v3/web"` where `defineFacet` is
  `@acme/app/v3`'s): `No matching export in "@acme/app/v3/web" for import "defineFacet"`. Checked when the app gives
  its host packages' names (`hostExports`), for an ES import of a host package that is an ES module, as the app's
  hosts load it. Not checked: a CommonJS package (React) or one re-exporting CommonJS (their names are known only
  when they run), a `require(…)`, a namespace import's property (`api.absent()`), and a TypeScript file's
  `export { x } from` a host package (esbuild takes it for a possible type).

File names carry no rule: a `contract.web.tsx` is a convention for what only web facets use, and the API's per-kind
modules are what keeps one kind's code out of another's facets. Contract files mention native things (React
components, functions) only through `import type`; at runtime they import only the API and the plugin's own data-only
files. A contract file may import its plugin's `messages.ts` (for flag labels): it imports only the API, and its
catalog functions are pure. This is the rule; the other docs point here.

## An app's API is a package

The app's API is a workspace package of the app's repository: a `package.json` named `@acme/app` with an `exports`
entry per module, listed in the repository root's `workspaces`, so `npm install` links it into `node_modules`:

```json
{
	"name": "@acme/app",
	"private": true,
	"type": "module",
	"exports": {
		"./v3": "./src/api/v3/index.ts",
		"./v3/web": "./src/api/v3/web.ts",
		"./v3/worker": "./src/api/v3/worker.ts"
	}
}
```

Plugins, tests and tools resolve it alike: a facet imports `@acme/app/v3`, and so do the app's base code, a test, and
a plugin's `contract.ts` that a test or a script imports. In a plugin's build it stays a host package (left out of the
script, the process's own instance passed in when the script is evaluated).

## Errors

Throw Chord's own errors where Chord's built-in checks would, from the API (it re-exports them):
`invalid("args", "a note needs a title")` for arguments a method refuses (`"params"` for params a factory refuses),
`forbidden("viewers only")` for a principal a factory or method refuses. The caller gets the same
`{ code: "invalid", reason: "args" }` or `{ code: "forbidden" }` across every link. For codes of the plugin's own throw
`new PluginError(code, message, details)`. Only the code, reason, message and JSON details cross a link, never a stack
or a cause.

## Contracts and versions

A plugin carries the contract it was written against. Plugins of one root import each other's contract files by
relative path. A plugin from another repository takes the contracts as a dependency pinned to
a version: an npm version, or a git ref (`"@bob/notes": "github:bob/notes#<commit>"`, `"git+https://...#v2"`). The app's
own contracts for third parties come with its API (`@acme/app/v3` exports `Notes`). An edit of a contract file copied by
relative path rebuilds every plugin importing it; when its plugin is removed, its importers fail naming the file, keep
their code and stay dirty until an apply ships a successful build. Each importer runs its own copy of a contract file
(copied or from its pinned dependency), so compare what it declares by name (a contract binds by name, version and
fingerprint), never by object. When a contract changes shape, bump its `version`; the provider serves older consumers
through `accepts`, else they wait "contract mismatch" (visible, never wrong data).

## Reloads

A reload of the plugin restarts each of its live objects. The calls running at that moment, and every call they make
with their `ctx`, finish on the old code; new calls wait for the new code; documents and tables stay. Two rules keep
that working: a root opened inside a method takes the method's `ctx` (`host.root(fn, withoutAbortSignal(ctx))`), so its
calls count as the method's; and work longer than a few seconds is a job, since a call still running at
`reloadDrainTimeout` (5 s) is cut `released`.

## How the app builds it

The server builds each facet with one esbuild call from source: TypeScript and TSX (JSX with the automatic React
runtime), JS, JSON, CSS (web facets: one stylesheet per facet), assets and WASM by URL (`import url from "./x.svg?url"`).
No type check, no build hooks, no `dist` needed; generated files are committed. The script is evaluated in each
process of its kind with that process's API modules. A failed build or evaluation leaves the plugin out (at startup)
or keeps its old code (at a reload), reported with the error.

## Styles, themes and state across reloads (web and terminal facets)

- A web facet's CSS is served with its script and swapped when the plugin reloads. Scope it with a **CSS module**: a
  file named `*.module.css` has its class names made unique to the plugin and the file, and its import is the mapping
  (`import styles from "./notes.module.css"; <div className={styles.card}>`). Plain CSS files still work; their class
  names should then start with the plugin's name.
- Read the app's look from its CSS variables (`var(--accent)`, `var(--bg)`, `var(--fg)`, `var(--muted)`, `var(--error)`,
  `var(--warning)`, `var(--success)`, and the app's own roles), never fixed colours: the active theme sets them.
- In a terminal facet, ask the app's theme lookup for a role (`theme.fg("accent", "Notes")`); never write raw colours.
- A reload of the plugin remounts its components (each is a new function): their `useState` starts over. Keep what
  must survive an update (a half-typed message, a scroll position) in page state, kept by the page's host under a key
  prefixed with the plugin's name: `usePageState("stats.draft", "")` instead of `useState("")` (from the app's web
  API); in a terminal facet `scope.pageState("stats.draft", "")` on the `TuiScope` it was given. Any value, never sent
  anywhere, gone with the page.
- A theme is data: contribute a `Theme` (`{ id, name, mode, colors, web?, tui? }`) to the kit's `Themes` registry,
  from a web facet and a terminal facet to reach both. Users pick one dark and one light theme.

## Messages

Text people read is written once, in code, and rendered in each viewer's language (design §23, "Messages and
languages"). From the app's API:

```ts
// plugins/stats/messages.ts: imported by every facet that renders, and by the worker when it builds messages as data
export const messages = defineMessages("bob.stats", {
	en: { title: "Stats", words: (n: number) => (n === 1 ? "1 word" : `${formatNumber(n)} words`), done: (by: string) => `${by} finished` },
	de: { title: "Statistik", words: (n) => (n === 1 ? "1 Wort" : `${formatNumber(n)} Wörter`), done: (by) => `${by} ist fertig` },
});
```

- The namespace is the plugin's name; keys are names (`title`), never English text; the English catalog comes first and
  annotates its functions' parameters, the others take them from it. A missing key, an unknown one or a wrong argument
  is a type error. Plurals and word order are functions; dates, times and numbers go through `formatTime` and
  `formatNumber` inside them (they follow the language being rendered); options are a constant declared once (`const
  WRITTEN = { dateStyle: "medium" }`), one constant per variant where they vary with the params (a currency), so the
  language keeps one formatter for each.
- Every facet that renders contributes the plugin's own catalogs: `self.contribute(Translations, messages.translations)`
  (registries are per host; the host learns the languages offered from them). A plugin whose messages others show (a
  denial, a tick's label, a message in state) contributes them from a facet on every client kind that shows them (the
  page, the terminal), even one that renders nothing else there: other plugins render them with `renderMessage`, which
  shows the key of a namespace the host has no catalogs of.
- Render in the host's language: `const { t } = useMessages(messages)` in a component, `const t =
  scope.messages(messages)` in a terminal facet. The plain `messages(key, ...)` has no language of its own (outside a
  render: the first catalog); never use it in UI code.
- Objects never store sentences: a member typed `union([MessageSchema, nul()])` holds `messages.message("done", by)`
  (keys whose arguments are strings, numbers, booleans or `null`; a date as an ISO string), and each client renders it
  with `t.render(message)`, which shows the key of a message it does not know. A message of another plugin (a denial's,
  a tick's label) renders with `renderMessage(message, language)`, exactly as that plugin's `t` would.
- A translation is a plugin: its catalogs typed `MessagesOf<typeof messages>` (a type-only import of the other plugin's
  `messages.ts`), partial allowed, in one shared file contributed as a list from each facet that renders:
  `self.contribute(Translations, [{ namespace: "bob.stats", locale: "fr", messages: statsFr }])`; `override: true`
  replaces the plugin's own catalog of that locale.
- Never translated: the model's prompts and answers, log lines, error codes.

## Installing

- `plugins.installPlugin({ kind: "git", git: "https://github.com/bob/stats.git", ref: "v1.2.0" }, root, ctx)`: a
  shallow clone of the branch, tag or commit into `<root>/stats`; its plugins are the folders its `chord.plugins`
  lists, else the repository itself. `{ kind: "npm", npm: "@bob/stats", version: "1.2.0" }`: the package extracted
  into `<root>/@bob/stats`. Then their dependencies are installed, once per install top (`npm install --omit=dev
  --ignore-scripts`; no lifecycle scripts run). The app's component passes its facet kinds; the standalone
  `installPlugin(source, root, kinds, ctx, options)` takes them. Refused: a root that is one repository (its
  `package.json` lists its plugins), a repository discovery reports a problem in (plugins overlapping through a link
  included), a plugin path the app has already, an existing directory, a ref or name starting with `-`.
- The standalone `fetchPlugin(source, dir, ctx, { npmCommand, maxUnpackedBytes })` from `@earendil-works/chord/plugins`
  is the fetch alone: the repository written into `dir` (a new folder), nothing discovered, named or installed, an npm
  package refused before extraction when it unpacks to more than `maxUnpackedBytes` (its archive's bytes decompressed,
  headers included). An app that shows a repository before trusting it checks the folder, then installs its dependencies
  with `installDependencies` once the person agreed.
- Removing is deleting the directory. To update, install another ref (a new directory) or delete and install again.

## Testing a plugin alone

```ts
import { testPlugin } from "@earendil-works/chord/plugins";
import * as apiV3 from "@acme/app/v3";
import * as apiV3Worker from "@acme/app/v3/worker";

const Notes = apiV3.local("acme.notes", { version: 1, params: { project: apiV3.str() }, members: { text: apiV3.str() } });
const Stats = apiV3.local("bob.stats", { version: 1, params: { project: apiV3.str() }, members: { words: apiV3.int() } });
const notesStub = apiV3.defineFacet((host) => host.serve(Notes, () => ({ text: apiV3.constant("a b c") })));

const t = await testPlugin("./plugins/stats", {             // a plugin folder, or a single-file plugin's file
	kind: "worker",
	kinds: ["server", "worker", "web"],                                  // the facet kinds to find (by default: [kind])
	api: { name: "@acme/app", versions: ["v3"] },
	modules: { "@acme/app/v3": apiV3, "@acme/app/v3/worker": apiV3Worker },   // the real API modules
	stubs: [{ name: "@acme/notes", facet: notesStub }],                   // facets serving what it uses
	principal: { kind: "worker", project: "p1" },                          // the host's principal (optional)
}, ctx);
const stats = await t.host.get(Stats, { project: "p1" }, ctx);           // stats.words.value: 3
t.contributions(apiV3Worker.Indexers);   // its entries in a registry nobody serves (the helper collects them)
t.unserved();                            // contracts its requests wait for: stub these
await t.root(async (ctx) => ..., ctx, { principal: { kind: "user", id: "u1" } });
await t.close(ctx);
```

The plugin is built as production builds it and loaded on an in-memory host (a `:memory:` store). Its root is the
folder holding its repository: the nearest repository above it that lists it in `chord.plugins`, else its own folder
(above a scope folder `@scope`), so its relative imports and dependencies resolve as in the app; a root that is one
repository is taken as a repository of its parent (an app's `notes` tests as `plugins/notes`). Stubs are ordinary
facets with fake data; `hostStubs(host, store)` makes stubs once the test's host exists, for an app registry that
hands out the host or its store. A test imports the API by its package name and the plugin's own contracts from its
`contract.ts` (the build bundles its own copy; contracts are data: the same name, version and schema bind); contracts
of plugins it has no files of, it declares again, as `Notes` above.

## Checklist

1. A folder whose path is a plugin name, its facet files at its top or in `src/` (several plugins of one repository
   listed in `chord.plugins`), or a single file `<name>.<kind>.ts`; a `package.json` above it only for dependencies.
2. One facet file per kind it runs on; each default-exports `defineFacet(...)`.
3. Imports: the app's API at one version, own files, other files of the root by relative path (copies), other
   repositories' by package name pinned in `dependencies`.
4. Contracts named the app's way (prefixed with the plugin's declared name, `bob.stats`, never its folder's path);
   a version bump for every change of shape.
5. Live rows of a table through `self.query(table, q, limit)` (your own windows) or a named query read with
   `self.liveQuery` (other objects), never a read in `self.open`; an index named for every named query; touches as
   `update`.
5a. Access that depends on data in an admission (`admission` in the contract, `admit` in `serve`), never in every
   method; no jobs in an admitted type; admission sources `accept` their previous version.
6. What only one kind uses in a file of its own (`contract.<kind>.ts(x)`), importing that kind's API module.
7. A test with `testPlugin` and stubs for every name `t.unserved()` lists.
8. Texts people read in `messages.ts` (`defineMessages`), its catalogs contributed from each facet that renders, state
   holding messages as data.
