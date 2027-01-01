# Changing stored data: versions and migrations

Pi Roam's first release starts every stored definition at version 1: each table, `json(...)` column, document, thing
value, the shared texts' store and each kind is declared once, in its shape at the release, with no history before it.
From then on every change to stored data bumps its version, with a migration and a test that opens the old store;
nothing stored is edited in place. Chord refuses a store whose recorded version has another definition: the owning
object fails `broken`, its data unread. For the things store that stops the Pi, as dropping a column from the records
table (`things.records`) in place at version 1 would.

A version bump is reviewed by a person with an impact assessment on existing plugins and data, and we aim for few of
them: prefer a change that needs none (a new table, an optional column, a new value), since every migration is a risk
of breaking someone's data (Pi Roam's process.md, "Who decides", a developers' doc not shipped with the package).

## What is stored, and what versions it

| Stored | Its version | A change is |
| --- | --- | --- |
| a table (`<plugin>Plugin.table`) | `version`; columns, key and indexes are in its fingerprint | `evolveTable(previous, (t) => …)` |
| a `json(...)` column | its own `version` | `t.json(name, json(schema, { version, migrate }))` in `evolveTable` |
| a document (`<plugin>Plugin.document`) | `version`; its schema is in the fingerprint | a higher `version` with `migrate(old, from)` |
| a thing value (`<plugin>Plugin.thingValue`) | `version`; its schema is in the fingerprint (a document's) | a higher `version` with `migrate(old, from)` |
| a shared text (`<plugin>Plugin.textServer`) | the base's, one for every text's log and snapshot documents (`<name>-log`, `<name>-snapshot`; `TEXT_STORE_VERSION` in `text-source.ts`): no plugin chooses it | a base change: a higher version with the base's migration of both |
| pending makes' input | the kind's `version` | `Prev.evolve(…)`, `accepts` for older holders |
| a contract (`local`, `remote`) | the wire's `version` | `evolve`: nothing stored migrates with it |

Rows kept by a session or a person are removed once that one is gone for good, by the plugin that keeps them:
[plugins.md](plugins.md) §7, "Rows of a session or a person go with it".

An older store migrates when its object activates, one version at a time (a restored backup too:
`store/import-migration.ts`); a fresh store gets the newest version. A store newer than the code is refused.

A brand changes nothing stored: `str<ThingId>()` is `str()` in the fingerprint, so typing a column's ids
(names.md "Ids, keys and fields") bumps no version, and it is checked wherever the column is named (a key in
`tx.get`, `update`, `delete` or a cache lookup, a condition such as `eq` or `inArray`): a swapped or plain id there
doesn't compile. Renaming a column changes the fingerprint: an `evolveTable` step.

A stored column (a `json(...)` cell's schema too) carries no pattern and no bounds: the wire's schemas check what is
written, so a changed rule there changes nothing stored. The location columns show why: had they stored `FolderPath`
with its `^/`, taking a Windows folder (`C:\Users\anna`) would have needed a version and a `migrate` per table; they
store `{ machine: str<MachineId>(), folder: FolderColumn }` (`plugins/sessions/tables.ts`, `StoredLocationOrNull`), the
folder without a pattern.

Ids are opaque too: a new id format is no stored-data change. New UUID ids are UUIDv7s (`uuidv7()`, `/v1`), whose
mint order gives new keys locality in their index; stored UUIDv4s stay as they are (target §2, "Typed
ids").

A name is stored data too: a table's or a document's name is its SQL table's, a kind's name is in its things' rows, a
mark's and a Selection's in theirs, and a plugin's declared name in the rows it made or manages (`madeBy`, `managedBy`).
Renaming one (a new short name, or another `plugin("<name>")`) is a new table, document or kind: its data does not
follow. Chord's name of a plugin (its folder's path) is never stored: moving a plugin's folder moves no data. Every
stored change bumps its version (names: [target-api.md](target-api.md) §2 "Names", §23).

Removing a kind (a thing kind or a workspace kind) migrates nothing: its rows keep its name, and the things layer
answers them as a kind no plugin registers, the same as when its plugin is uninstalled. Its things stay as unavailable
rows (target-api §7, "An uninstalled kind"); its workspaces stay readable with everything in them, hold no new
workspaces and don't move (§8, "The built-in workspace kinds"). A plugin registering the kind again brings it all back.

## A table: `evolveTable`

```ts
// notes/store.ts: the column goes in version 2; version 1 stays, it is the history's base
const TagsV1 = notesPlugin.table("tags", {
	version: 1,
	columns: { note: str(), tag: str(), color: str() },
	key: ["note", "tag"],
	indexes: { by_color: ["color", "note", "tag"] },
});
export const Tags = evolveTable(TagsV1, (t) => t.drop("color"));
```

The edits, in the order the editor's types enforce (`packages/chord/src/store/table-evolve.ts`):

| Edit | What old rows become |
| --- | --- |
| `rename(from, to)` | the same values (key and indexes follow) |
| `add(name, column)` | `opt(…)`: absent; a scalar with a default (`int({ default: 0 })`): the default |
| `json(name, json(schema, { version, migrate }))` | cells migrate when read (below) |
| `rows((row) => patch)` | the data step: new non-key values computed from each row |
| `update({ where?, set })` | the data step as one `updateWhere` |
| `drop(name)` | a non-key column goes, its indexes first |
| `index(name, columns)`, `dropIndex(name)` | an index over non-`opt` `str`, `int` or `bool` columns, ending with the key |

- One `evolveTable` per version. Versions start at 1 at the first release and grow with migrations from there: keep
  every version since the release in code and never change a shipped step, since a store or backup of any older
  version replays them all. The one exception: a `rows` patch that threw is fixed in place, at its version ("A patch
  that threw", below). (Before the release, Pi Roam's own definitions were collapsed to version 1 with their shapes
  then; a separate command converted the development stores. That reset is not a pattern for a shipped plugin.)
- A key column can only be renamed; a different key is a new table whose rows code of your own moves: a design
  question, settled before building.
- Runnable: `packages/chord/test/examples/22-migrations.ts` (rename, add, `rows`, drop, index over two deployments).

### A `rows` patch never throws

A version's data step runs when its object activates, after the new code is already in place, and commits in chunks
of 100 rows. A patch that throws on one row stops there: the chunks before it are committed at the new version, the
table is recorded `migrating`, the object fails `broken`, and the old code refuses the store (below). So a patch
answers for every row any store may hold, old and odd ones included, and returns only values its version's columns
take; guard a value instead of assuming it:

```ts
// wrong: a title without a space throws at that row, and the store is left half-migrated
t.add("first", str({ default: "" })).rows((row) => ({ first: row.title.split(" ")[1].toUpperCase() }))
// right: every row has an answer
t.add("first", str({ default: "" })).rows((row) => ({ first: row.title.split(" ")[1]?.toUpperCase() ?? "" }))
```

Its test writes the odd rows too (an empty value, an absent `opt` column, the oldest shape) with the old definition
and opens the store with the new code ("The test every change needs").

### A patch that threw

Fix that version's patch and ship it in a new release of the plugin; the table's version stays. A store recorded
`migrating` at version 2 resumes version 2's step before any later one, so a version 3 on top would run the broken
patch again first; the table's fingerprint covers its columns, not the patch, so the edited step is accepted at the
same version. The resumed step patches only the rows not yet at version 2:

```ts
// shipped, threw on some stores
const RowsV2 = evolveTable(RowsV1, (t) => t.add("first", str({ default: "" })).rows((row) => ({ first: row.title.split(" ")[1].toUpperCase() })));
// the next release: the same version 2, its patch total
const RowsV2 = evolveTable(RowsV1, (t) => t.add("first", str({ default: "" })).rows((row) => ({ first: row.title.split(" ")[1]?.toUpperCase() ?? "" })));
```

Rows the first patch already wrote keep its output, and stores where it finished never run the new one. If those rows
need the new rule too, a later version with a repair step fixes them
(`evolveTable(RowsV2, (t) => t.rows((row) => ({ first: … })))`). This is the one allowed edit of a shipped step.

### No way back past a stored change

A plugin can't go back to a version older than a change its stores recorded: the old code refuses a newer store ("the
store has version 2, newer than the code's 1"), and its object fails `broken`, also on stores the new code migrated
cleanly. There are no down-migrations:

```text
apply v2   the server's store and each session's store record the table at version 2 as they activate
revert v1  every one of them refuses: "the store has version 2, newer than the code's 1"
```

Pi Roam has no rollback. A broken migration is fixed forward ("A patch that threw"), or the whole Pi is restored by hand
from a copy taken with the old version: stop it, set its data directory aside, and bring back a copy of the data
directory made before the update while the Pi was stopped. The backup plugin's backup follows the stores as they
change, so it holds the migrated data too. (An automatic restore point before such an update is not built yet:
[ERNDL-1712 Roll back a plugin update that migrated stored data: an automatic restore point before the
update](https://linear.app/earendil/issue/ERNDL-1712).)

## A `json` column or a document

```ts
// The pattern the notes plugin had (taken over by Markdown documents): a notebook's order, then its preferences.
const OrdersV1 = notesPlugin.table("orders", {
	version: 1,
	columns: { notebook: str(), order: json(oneOf("newest", "oldest"), { version: 1 }) },
	key: ["notebook"],
});
/** Version 2: the order becomes `{ newestFirst }`; stored cells migrate when read. */
export const Orders = evolveTable(OrdersV1, (t) =>
	t.json("order", json(obj({ newestFirst: bool() }), { version: 2, migrate: (old) => ({ newestFirst: old === "newest" }) })),
);

export const Prefs = notesPlugin.document("prefs", {
	schema: obj({ newestFirst: bool() }),
	version: 2,
	initial: () => ({ newestFirst: true }),
	migrate: (old) => ({ newestFirst: old.order === "newest" }),
});
```

A thing value (target-api §4, "A value per thing") is a keyed document of the base's: its next version is declared the
same way, `migrate` getting the stored value itself. Keep the old declaration only for the test that opens the old
store (`test/things/thing-value.test.ts`, "migrates a value the old version stored when its new owner reads it"):

```ts
/** Version 2: the count and who counted last. */
const Count = counterPlugin.thingValue(CounterKind, "count", {
	version: 2,
	schema: obj({ n: int(), by: str() }),
	empty: { n: 0, by: "" },
	migrate: (old) => ({ n: old as number, by: "" }), // version 1 stored an int
});
```

- `migrate(old, from)` is pure. It runs on access, and Chord checks its result against the new schema once. Without a
  `migrate`, or when it throws, the read is refused and the owner fails `broken`.
- A `json` cell is never written back by a read: an old cell migrates on every read until a write replaces it. A
  document's migrated value is written back by its next commit.

## A kind's next version

```ts
/** Version 2: the text becomes a title and a body; Write is renamed Edit. */
export const NoteKind = NoteKindV1.evolve(
	(e) => e.state("text", obj({ title: str(), body: str() })).renameTick("write", "edit"),
	{ atLeast: { edit: participant } },
);

thingServer(host, NoteKind, {
	implement: …,
	// Holders built against version 1 still read `text` as a string.
	accepts: { 1: { state: { text: (current) => current.body } } },
});
```

- The edits are Chord's member and tick edits (design §27); the things data that changes with them goes in `data`
  (`for` and `atLeast` of a tick, `make`, `input`, `summary`).
- Nothing stored names a tick (roles are rows of rungs, target §11), so tick edits need no mapping.
- `accepts` names each older version still served, and maps each member changed or removed since (state and results
  current to old, arguments old to current, a removed method's `{ call }`), or `"refuse"`s that version. One it doesn't
  name isn't served, also when members were only added: `accepts: { 1: {} }`. Who depends on it: [plugins.md](plugins.md)
  §6, "Your contracts have users".
- A plain member becoming given (or the reverse), or a params change, is a new history base: holders of the old one
  wait `contract_mismatch` ([page.md](page.md), "Another plugin that doesn't answer"). Decide in version 1 what each tick
  gives ([plugins.md](plugins.md) §2).
- A new `input` must still accept pending makes' stored input (new fields optional). Only a kind with a `made`
  stores its input (with each pending make, for the `made` job); one gaining a `made` starts storing it from that
  version on (its earlier versions stored none, so nothing migrates).
- Rules: [target-api.md](target-api.md) §4 "Older holders" and §23; Chord `design.md` §27.

## A contract's version

A `local` or `remote` contract's `version` is the wire's: a member change is its next version, `evolve(V1, (e) => …)`
with `accepts` where its server serves it; holders of an old one not served, or of a contract whose `version` was only
bumped, wait `contract_mismatch`. Nothing stored migrates with it: bumping a store's
local contract migrates no version, and a table changed beside it still needs `evolveTable`.

| Edit in `evolve(V1, (e) => e. …)` | What the server's `accepts: { 1: { … } }` maps |
| --- | --- |
| `addMethod(name, args, result)`, `addState(name, schema)`, `addEvent(name, schema)` | nothing: `accepts: { 1: {} }` |
| `args(name, args)`, `result(name, result)`, `method(name, args, result)` for both | `methods: { [name]: { args: (old) => …, result: (current) => … } }`, those that changed; also a new optional argument: `args: (old) => old` |
| `removeMethod(name)` | `methods: { [name]: { call: (args, ctx, current) => … } }`, its old arguments to its old result, or `"refuse"` |
| `state(name, schema)`, `event(name, schema)` | `state: { [name]: (current) => … }`, `events: { [name]: (current) => … }` |
| `removeState(name)` | `state: { [name]: (current) => … }`, `current` the values of all the state members there are now, or `"refuse"` |
| `removeEvent(name)` | nothing: nobody gets it any more |

A `"refuse"` cuts the whole version off, for everybody built against it. A worked contract over three versions: the
recipe "I want to change a contract other plugins use" ([recipes.md](recipes.md)).

A registry's `version` is the same kind of bump: a value whose shape changes (a field renamed, a required one added) is a
new version, and a reader or contributor built against the old one is bound only where the registry's `accepts` maps it.

## The test every change needs

Write rows with the old definition, close the store, open it with the new code, and read them back. Here the notes
plugin's version 2 adds `pinned` (`evolveTable(RowsV1, (t) => t.add("pinned", bool({ default: false })))`); the notes
plugin had this test (it is gone, taken over by Markdown documents); one like it type-checks and passes against
today's API (Pi Roam's own definitions start at version 1 at the first release, so none of its stores has one yet):

```ts
// test/store.test.ts: version 1 writes through an object of the store's own name, so the table is the same one
const OldStore = notesPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ notebook: NotebookId, note: NoteId, text: str() })) },
});
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(RowsV1);
		return { put: (row, ctx) => self.tx(async (tx) => { tx.put(rows, row); return null; }, ctx) };
	});
});

it("reads the notes version 1 wrote", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "notes-")), "store.db");
	await on(path, oldFacet, async (host) => {
		// The note's id is the plugin's own brand: the old store's row names it as version 1 made it.
		const row = { notebook: ids.thing("n", NotesKind), note: "a" as NoteId, text: "hi" };
		await (await host.get(OldStore, {}, context)).put(row, context);
	});
	await on(path, defineFacet((host) => serveStore(host)), async (host) => {
		const notebook = ids.thing("n", NotesKind);
		const page = await (await host.get(NotesStore, {}, context)).notes.ofNotebook.page({ notebook }, 10, context);
		assert.deepEqual(page.items, [{ note: "a", text: "hi", pinned: false }]);
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({ address: Server(), principal: { kind: "server" }, principalKey: callerKey,
		store, onError: (error) => assert.fail(error.kind) });
	try {
		await host.load([{ name: "notes", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
```

`openNodeSqliteDatabase` and `callerKey` come from `/v1/server`, the rest from `/v1`; the notes plugin's `store.ts`
exported `RowsV1`. A kind's
change is tested through a holder of the older contract (`NoteKindV1.contract`), which binds through `accepts`.

## Read before Chord: the selection store

One store is read below Chord: the base's local `pi.plugin-state.store` in the server store (`src/selection-store.ts`),
which holds what discovery needs before any plugin loads: the app's plugin switches (`switches`: `plugin`, `on`,
`switchedAt`), the app's plugin sources (`sources`) and what each resolved to (`source-records`). The selection filters
the first discovery, before any facet is served, so the start reads these tables in SQL on the closed file
(`readSelectionStore`, after a staged restore is taken and before the store opens). The base writes them only through
the local (`switch`; `publishSources`, a publication of plugin sources: the app's rows and the records, written and
removed in one transaction, each record's `revision` raised above the last one any record was given
(`source-revisions`, one row, none before the first publication: a revision is never given twice, also across a
removal and a new install of the same source; every publication keeps the mark, a removal's too), refused when
`pi.json` has a newer generation than the one the publication was judged against; `readSources` reads both whole); it never writes SQL.

- **Each table's record in Chord's catalog is checked first** (`chord_tables`: its version, state and fingerprint),
  with the refusals Chord's activation makes (`checkRecorded`, a copy pinned to Chord by
  `test/selection-store.test.ts`): a version newer than the code, one the history doesn't have, one recorded with
  another definition, or one migrating with no data step fail the start, naming the table. A table recorded
  `migrating` with a step is read: its bootstrap columns are the same at every version.
- **The bootstrap rule:** the columns the reader reads (`switches`' `plugin` and `on`; every column of `sources` but
  `addedAt`; every column of `source-records` but `publishedAt` and `boundary`) keep their names and meaning at every
  version. A version may add columns or indexes, never rename, drop or re-encode these: one that must is a new table.
  They are scalars, because a `json(...)` column migrates its cells when Chord reads them, which a reader below Chord
  can't.
- **Each cell is a trust boundary:** a stored plugin name is checked with `pluginNameProblem`, the sources' kinds and
  states against their sets, each artifact rebuilt and checked with `Artifact`; a bad cell fails the start naming its
  table. A table that is absent reads empty, on its own (a fresh store has none of them yet).

## Latency and cost

- A shared text (`textServer`) stores per thing a log and a snapshot of the text and its ids. Its ids stay bounded by
  folds (target-api §4, "A text per thing", "Folds"): once the deleted runs outnumber the present ones, or the saved
  ids weigh more than a quarter of the text plus 16 KiB, the owner makes them anew as one run, so a stored snapshot's
  text and ids stay at most about a quarter above the text however long the history (a 100 KB document after 100,000
  edits: 89 KB stored, not 1-2 MB). A fold is also a checkpoint, so the log beside it stays at most about the text's
  weight (at least 64 KiB) plus 16 KiB, a join row counted with its mark. Beside the text and ids the snapshot keeps
  the text's members, the evidence that each batch is taken once: each a client number, its caller's mark (a
  22-character digest of the caller key), the last batch taken and the counter it was last heard at, about 50 bytes;
  at most 1,024 of them (`KEEP_MEMBERS`, bounded at joins, the one heard from least recently going first), so at most
  about 50 KiB whatever the text. A fold is a row, not a stored-data change: it bumps no version.

- A data step (`rows`, `update`) runs while the object activates, in chunks of 100 rows. Every other commit of the
  store waits for each chunk. Prefer `add` with a default (no data step), and `update` over `rows` where SQL can say it.

## Footguns

```ts
// A column removed in place: stores written by version 1 refuse to open ("version 1 is recorded with another definition")
export const Tags = notesPlugin.table("tags", { version: 1, columns: { note: str(), tag: str() }, … });
// right: version 1 kept, the drop is version 2
export const Tags = evolveTable(TagsV1, (t) => t.drop("color"));

// A json column's schema changed at its version: the owner fails `broken`
order: json(obj({ newestFirst: bool() }), { version: 1 })
// right
t.json("order", json(obj({ newestFirst: bool() }), { version: 2, migrate: (old) => ({ newestFirst: old === "newest" }) }))

// Version 2 declared from scratch: a store at 1 is "older than the history's base"
const Rows = notesPlugin.table("rows", { version: 2, … });
// right
const Rows = evolveTable(RowsV1, (t) => t.add("pinned", bool({ default: false })));

// A shipped step edited: stores that ran the old step and stores that run the new one now differ
const RowsV2 = evolveTable(RowsV1, (t) => t.rows((row) => ({ dir: newRule(row) })));
// right: a new version with its own step (unless version 2's patch threw: then fix it at 2, "A patch that threw")
const RowsV3 = evolveTable(RowsV2, (t) => t.rows((row) => ({ dir: newRule(row) })));

// A patch that throws on some row: the store stays half-migrated and the old code refuses it
t.rows((row) => ({ first: row.title.split(" ")[1].toUpperCase() }))
// right: an answer for every row
t.rows((row) => ({ first: row.title.split(" ")[1]?.toUpperCase() ?? "" }))
```

## Where to read next

- Chord's `store/table-evolve.ts` (the editor), `table-history.ts` (what a store refuses).
- Chord `design.md` §10 (the bullets "Table versions", "`json(…)` columns", "Eager `rows` migrations"), §27.
- `packages/chord/src/documents/README.md` (documents and `migrate`).
