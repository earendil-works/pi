# Changing stored data: versions and migrations

Every change to stored data bumps its version, with a migration and a test that opens the old store; nothing stored is
edited in place. Chord refuses a store whose recorded version has another definition: the
owning object fails `broken`, its data unread. For the things store that stops the Pi, as dropping a column from
`things.secrets` (its name then) at version 1 did. The repo check holds the rule against the versions each plugin
commits ("The repo check", below).

## What is stored, and what versions it

| Stored | Its version | A change is |
| --- | --- | --- |
| a table (`<plugin>Plugin.table`) | `version`; columns, key and indexes are in its fingerprint | `evolveTable(previous, (t) => …)` |
| a `json(...)` column | its own `version` | `t.json(name, json(schema, { version, migrate }))` in `evolveTable` |
| a document (`<plugin>Plugin.document`, persisted) | `version`; its schema is in the fingerprint | a higher `version` with `migrate(old, from)` |
| a thing value (`<plugin>Plugin.thingValue`) | `version`; its schema is in the fingerprint (a document's) | a higher `version` with `migrate(old, from)` |
| a persisted job's runs (`<plugin>Plugin.job` with `persist`) | `version`; its args', result's and state's schemas are in the fingerprint | a higher `version` with `accepts` for the runs stored at the older one |
| pending makes' input | the kind's `version` | `Prev.evolve(…)`, `accepts` for older holders |
| a contract (`local`, `remote`) | the wire's `version` | `evolve`: nothing stored migrates with it |

An older store migrates when its object activates, one version at a time (a restored backup too:
`store/import-migration.ts`); a fresh store gets the newest version. A store newer than the code is refused.

A brand changes nothing stored: `str<ThingId>()` is `str()` in the fingerprint, so typing a column's ids
(names.md "Ids, keys and fields") bumps no version, and it is checked wherever the column is named (a key in
`tx.get`, `update`, `delete` or a cache lookup, a condition such as `eq` or `inArray`): a swapped or plain id there
doesn't compile. Renaming a column changes the fingerprint: an `evolveTable` step.

Ids are opaque too: a new id format is no stored-data change. New UUID ids are UUIDv7s (`uuidv7()`, `/v1`), whose
mint order gives new keys locality in their index; the UUIDv4s stored before stay as they are (target §2, "Typed
ids").

A name is stored data too: a table's or a document's name is its SQL table's, a kind's name is in its things' rows, a
mark's and a Selection's in theirs, and a plugin's declared name in the rows it made or manages (`madeBy`, `managedBy`).
Renaming one (a new short name, or another `plugin("<name>")`) is a new table, document or kind: its data does not
follow. Chord's name of a plugin (its folder's path) is never stored: moving a plugin's folder moves no data. The
exceptions were two renames of every built-in name in place, each deploy starting from fresh data (no migrations for
names): [ERNDL-1539 Names: every declared name is `<package>.<name>`, checked at
registration](https://linear.app/earendil/issue/ERNDL-1539) (`notes.notes` to `@earendil-works/p4-notes.notes`) and
[ERNDL-1542 Plain plugin names and Chord's plugin layout (several plugins per repo, shared
package.json)](https://linear.app/earendil/issue/ERNDL-1542) (to `pi.notes.notes`; [target-api.md](target-api.md) §2
"Names", §23). Since then every stored change bumps its version again.

Removing a kind (a thing kind or a workspace kind) migrates nothing: its rows keep its name, and the things layer
answers them as a kind no plugin registers, the same as when its plugin is uninstalled. Its things stay as unavailable
rows (target-api §7, "An uninstalled kind"); its workspaces stay readable with everything in them, hold no new
workspaces and don't move (§8, "The built-in workspace kinds"). A plugin registering the kind again brings it all back.

## The repo check

A definition changed in place compiles, and the plugin's own tests pass: they start from fresh stores. The repo check
catches it before any Pi with data opens it, comparing Chord's own fingerprints (a table's covers its columns, key
and indexes, a `json` column's version and schema among them; a document's, thing value's or persisted job's its
schemas), never a second one:

```text
shipped   const Rows = marksPlugin.table("rows", { version: 1, columns: { thing, link, url: str() }, key: ["thing", "link"] });
in place  const Rows = marksPlugin.table("rows", { version: 1, columns: { thing, link, url: str(), title: str() }, key: ["thing", "link"] });

p4 stored    acme-marks: acme.marks.rows (table) version 1 changed in place: column title added. Stores at version 1
             refuse it: keep version 1 as it shipped and make the change version 2, evolveTable(<the shipped
             version>, (t) => …) (data.md). If version 1 never shipped, delete its entry in …/stored.json and write
             it again (p4 stored --write)
```

Each plugin commits `stored.json` in its folder (a layout B repository's at its top, beside `package.json`): every
table version (its whole history), persisted document, thing value and persisted job its server and worker code
declares, with Chord's fingerprint and, for a table, Chord's record of its columns, key and indexes (what the message
names and a review reads in the diff). `p4 stored [<repository>]` builds the repository's plugins as a Pi does,
evaluates each server and worker script with its host's own modules, and fails on:
- a version changed in place, also one a plugin's server and worker code declare differently, or that only one of
  them declares (a definition in several facets has one history, the same in each);
- a version dropped: a table's below its history's base, a table version declared apart from the newest version's
  history (a version 2 declared from scratch beside version 1, also with version 1 evolved's columns), or a newest
  version below one committed;
- a version the file lacks;
- a definition two plugins of the repository declare (in each, naming both: a contract file re-exporting from a module
  that declares stored data, [plugins.md](plugins.md) §6); a copy into a plugin of another repository, through an npm
  dependency, it can't see;
- a script that doesn't build or doesn't evaluate.

`p4 stored --write` checks the file it would write the same way, adds the versions a file lacks and never changes an
entry, and writes nothing while any plugin's code doesn't build or evaluate; a removed definition's entries stay
(its stores keep their data, and a later declaration of it must match). p4's own runs in `npm run check` (`npm run
check:stored`: the base's `src/things/stored.json`, every built-in plugin and recipe, checked together); a third
party's repository puts `p4 stored .` in its own check.

**Changing an entry** is deliberate, by hand, and shows in the diff: a version that never shipped and changed again
(delete its entry, then `--write`), or a fresh-data deploy that changes the things store in place, as the roles build
does: an item that edits a things table in place updates `src/things/stored.json` in the same commit. The base's
definitions are listed in `src/things/stored.ts` (`BASE_STORED`; `test/things/stored.test.ts` fails on a table,
persisted document or job the things store records and the list lacks).

**What it doesn't see:**
- a definition made inside a function (a facet's or a factory's): it reads what a module's top level makes, so stored
  definitions are made at a module's top level ([plugins.md](plugins.md) §6);
- a `rows` patch: no fingerprint covers it (a patch that threw is fixed at its version, below);
- a document's keying (a singleton made keyed at its version): Chord keeps it apart from the document's fingerprint,
  so a change of it is a new version by the rule alone;
- a plugin whose repository skips the check. An apply refusing an in-place change is planned ([ERNDL-1751 Stored
  definitions: refuse an in-place edit at apply](https://linear.app/earendil/issue/ERNDL-1751)); until then Chord's
  refusal per store holds.

## A table: `evolveTable`

```ts
// things/tables.ts: the column goes in version 2; version 1 stays, it is the history's base
const SecretsV1 = thingsPlugin.table("secrets", {
	version: 1,
	columns: { tokenHash: str(), thing: ThingId, vault: ThingId, vaultKind: str(), reference: str() },
	key: ["tokenHash"],
	indexes: { by_thing: ["thing", "tokenHash"], by_vault: ["vault", "tokenHash"] },
});
export const Secrets = evolveTable(SecretsV1, (t) => t.drop("vaultKind"));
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

- One `evolveTable` per version. Keep every version in code and never change a shipped step: a store or backup of any
  older version replays them all. The one exception: a `rows` patch that threw is fixed in place, at its version
  ("A patch that threw", below).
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

p4 has no rollback. A broken migration is fixed forward ("A patch that threw"), or the whole Pi is restored by hand
from a copy taken with the old version: stop it, set its data directory aside, and bring back a copy of the data
directory made before the update while the Pi was stopped. The backup plugin's backup follows the stores as they
change, so it holds the migrated data too. (An automatic restore point before such an update was prototyped and
parked: [ERNDL-1712 Roll back a plugin update that migrated stored data: an automatic restore point before the
update](https://linear.app/earendil/issue/ERNDL-1712).)

## A `json` column or a document

```ts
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
	{ ticks: { edit: { atLeast: participant } } },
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
- `accepts` maps, per older version, each member changed or removed since (state and results current to old,
  arguments old to current, a removed method's `{ call }`), or `"refuse"`s that version.
- A plain member becoming given (or the reverse), or a params change, is a new history base: holders of the old one
  wait `contract_mismatch`. Decide in version 1 what each tick gives ([plugins.md](plugins.md) §2).
- A new `input` must still accept pending makes' stored input (new fields optional). Only a kind with a `made`
  stores its input (with each pending make, for the `made` job); one gaining a `made` starts storing it from that
  version on (the session's agent kind at version 2: its version 1 stored none, so nothing migrated).
- Rules: [target-api.md](target-api.md) §4 "Older holders" and §23; Chord `design.md` §27.

## A contract's version

A `local` or `remote` contract's `version` is the wire's: a member change bumps it (or `evolve`s it, with
`accepts`); holders of the old one wait `contract_mismatch`. Nothing stored migrates with it: bumping `NotesStore`
migrates no note, and a table changed beside it still needs `evolveTable`. A registry's `version` is the same kind of
bump: a value whose shape changes (`pi.server-runtime`'s `home` replacing `workRoot`, a machine kind's connector giving
its `home`) is a new version, so a reader or contributor built against the old one is never bound.

## The test every change needs

Write rows with the old definition, close the store, open it with the new code, and read them back. Here notes'
version 2 adds `pinned` (`evolveTable(RowsV1, (t) => t.add("pinned", bool({ default: false })))`); this one
type-checks and passes (on main, the things store's `pi.things.invites` version 2 has one:
`test/things/people.test.ts`, "an old store's invite links"):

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
async function on(path: string, facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, principalKey: callerKey,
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

`openNodeSqliteDatabase` and `callerKey` come from `/v1/server`, the rest from `/v1`; `store.ts` exports `RowsV1`. A kind's change is tested through a holder of the older contract (`NoteKindV1.contract`), which
binds through `accepts`.

## Latency and cost

- A data step (`rows`, `update`) runs while the object activates, in chunks of 100 rows. Every other commit of the
  store waits for each chunk. Prefer `add` with a default (no data step), and `update` over `rows` where SQL can say it.

## Footguns

```ts
// A column removed in place: stores written by version 1 refuse to open ("version 1 is recorded with another definition")
export const Secrets = thingsPlugin.table("secrets", { version: 1, columns: { tokenHash: str(), thing: str(), vault: str(), reference: str() }, … });
// right: version 1 kept, the drop is version 2
export const Secrets = evolveTable(SecretsV1, (t) => t.drop("vaultKind"));

// A json column's schema changed at its version: the owner fails `broken`
order: json(obj({ newestFirst: bool() }), { version: 1 })
// right
t.json("order", json(obj({ newestFirst: bool() }), { version: 2, migrate: (old) => ({ newestFirst: old === "newest" }) }))

// Version 2 declared from scratch: a store at 1 is "older than the history's base"
const Rows = notesPlugin.table("rows", { version: 2, … });
// right
const Rows = evolveTable(RowsV1, (t) => t.add("pinned", bool({ default: false })));

// A contract file re-exporting from a module that declares a table: the table is copied into every importer's
// bundle, so another plugin declares it too, and once the owner bumps it an importer's old copy declares the older one
export { nearestDefaults } from "./defaults.ts"; // defaults.ts declares the table
// right: what others reach lives in a module without stored definitions (sessions' `defaults-store.ts`)
export { nearestDefaults } from "./defaults-store.ts";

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
- The repo check: `src/stored-check.ts` (`p4 stored`), `src/stored-declarations.ts` (what a script declares),
  `src/stored-entries.ts` (the file, the conflicts and their messages).
