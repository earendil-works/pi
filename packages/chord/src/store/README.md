# store

The store (slice 6a): one per host, opened by the app over a backend (SQLite: `chord/sqlite/node`, Durable Objects'
storage), holding the host's tables, persisted documents and outbox; one commit queue serializing only the commit
step, writing the commits queued behind a running step in one backend transaction (group commit, S18); eager table
migrations; export and import.

## For apps (`index.ts`)

```ts
import { defineTable, evolveTable, importStore, json, openStore, query, sqliteBackend } from "./index.ts";

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), ctx, { outbox: true });
const host = createHost({ store, onError });          // one open host per store; the app closes the store after it

const EditsV1 = defineTable("edits", {
	version: 1,
	columns: { id: str(), path: str(), at: int(), done: bool({ default: false }), meta: opt(json(Meta, { version: 1 })) },
	key: ["id"],
	indexes: { by_path: ["path", "at"] },
});
const EditsV2 = evolveTable(EditsV1, (t) => t.add("dir", str({ default: "" })).rows((row) => ({ dir: dirname(row.path) })));

host.serve(History, (_, self) => {                     // a local type with empty params (P3)
	const edits = self.table(EditsV2);                 // created or migrated at activation
	const q = query(EditsV2).where((e) => prefix(e.path, "src/")).orderBy((e) => e.at, "desc");
	return {
		add: async (row, ctx) => self.tx(async (tx) => tx.put(edits, row), ctx),
		list: async ({ after }, ctx) => edits.page(q, 50, ctx, { after }),
	};
});

for await (const part of store.export(ctx)) write(part);              // or encodeJsonl(store.export(ctx))
const copy = await importStore(sqliteBackend(db), decodeJsonl(bytes), ctx);
```

- `openStore(backend, ctx, { outbox? })`: the store's own schema migrations, a UTF-8 check, the metadata read once;
  `outbox` turns the outbox on (from the current `lastSeq`) or off; omitted, the stored setting stays. A failure
  closes the backend. `store.lastSeq`, `store.outbox` (`read(afterSeq, limit, ctx)` from its floor, `trim(throughSeq, ctx)`),
  `store.close(ctx)` (idempotent; waits for a running step; `ctx` ends only the caller's wait).
- `defineTable(name, { version, columns, key, indexes? })`: flat columns of `str int num bool`, `opt(...)` of them,
  `json(schema, { version, migrate? })` (one JSON cell, migrated on access); defaults; key columns of non-`opt`
  `str`/`int`, index columns of non-`opt` `str`/`int`/`bool` (`bool` since ERNDL-1317). `evolveTable(prev, (t) => t…)`
  appends the next version: `rename`, `add`, `json` before an optional data step (`rows(fn)` or `update({ where?, set
  })`), `drop`, `index`, `dropIndex` after it.
- Queries: `query(Table).where((t) => cond).orderBy((t) => col, dir)` with `eq ne lt lte gt gte inArray isNull prefix
  and or not` (SQL's `NULL` rules); pages `{ items, next? }` with opaque cursors, `rows()` paging by 100 or by the
  values its condition's lists bind when more (a list bound once per that many rows), `count`.
- Live queries: `self.query(table, q, limit)` in the owning object's factory, a watchable of up to `limit` rows, run
  at activation and again in the commit step of each commit that can change it (`live-query.ts`; `host/` describes
  the rules). Not for tables written hundreds of times a second with many reads no commit can rule out.
- Column sets (slice 14, `column-set.ts`): `defineColumns(name, { columns, key, indexes? })` names the columns of
  a table other plugins may read; the table spreads `...Set.columns` in and declares `exposes: Set`. A query may
  then test `exists(Set, { setColumn: column }, (t) => cond)` (`existsNode` with the condition as data) or join one
  row by its key, `query(T).join(Set, (row) => ({ key: row.column }))`, an inner join driven from its own table.
  Tables are matched only by equality to the set's key or a declared index. `compile(Set, cond)` gives a condition
  as data, `query(T).whereNode(Set, node)` takes one after checking the whole node.
- The store's reads (slice 14): `store.reads` (`reads.ts`) indexes every registered read (`read.ts`; what it keeps: `ranged.ts` for a range or a count, `window.ts` for a list's window) by the tables
  it uses, whoever owns it, and keeps the bindings of column sets and the tables that are not ready. A transaction
  that wrote tables stages `ReadRefresh`: inside its commit step it takes the reads its writes can concern from the
  commit index (`read-index.ts`, slice 15 §3: a read whose condition fixes own columns with `eq` or `inArray` is
  filed by those values, up to 32 combinations, and by the keys of its last result; a keyed write's candidates are
  the reads holding its key, the reads whose bucket the row after the write matches, read back by key in the step
  when a bucket fixes a column outside the key, and the unindexed reads: counts, reads without an equality or using
  their table twice, reads without a result; a bulk write concerns every read of its table), runs the
  skip test (`skip.ts`: the columns an `update` assigns, the keys a read kept, then one keyed probe, the read's own
  statement limited to the rows the written row pairs with) and runs the others again. `read-plan.ts` compiles a
  query against the bindings, checks every column and match, and renders the statements; `open-query.ts` keeps a
  query compiled while bindings change, with its one read (a range, a count or a list's window); a list's window
  (`window.ts`: its progress, runs and follows; `window-rows.ts`: its rows by order, key and pair, changed by splices,
  D61) follows a commit by the rows it wrote instead of the skip test; `page.ts` reads one page with a cursor (a table
  handle's `page` and a named query's). Counters: `chord.query.runs`, `chord.query.probes`, `chord.query.skips`,
  `chord.query.rows`.
- Cached tables (ERNDL-1354): `self.cache(table, { columns?, indexes?, ordered? })` in the owner's factory keeps the
  table's rows in memory (`cache.ts`), filed in indexes declared over the row's own cached columns (the forms are the
  contracts': `byEq(...columns, { where? })`, `byPrefix(column, { eq?, where? })`: under every `/`-ending prefix, its
  own value included, within equal `eq` values; `cache-index.ts`) and ordered indexes (`{ by: byEq(...), order,
  direction? }`, `cache-ordered.ts`), each mirroring a table index (refused without one); reads synchronous (`get`,
  `index(n).get(...)`, `ordered(n).rows(...)`, `size`, `rows()`: every row, ERNDL-1395). It loads every row in key
  order, 1,000 per statement, in one turn of the commit queue (its attempt's end stops it; ordered entries sorted
  once), then joins `store.caches` (`caches.ts`). A commit's step keeps it current with no help (`cache-step.ts`): a
  keyed write names its key, a bulk write first selects the keys of its condition, then the changed keys' final rows are
  read back after the writes, one statement per table binding the keys as one JSON array (`TableSql.getManyColumns`);
  the changes are the step's part of its group's overlay (`cache-overlay.ts`) and are adopted after `COMMIT`, commit by
  commit, inside the commit's batch (a row whose routing is unchanged replaced in place), then the change feed
  (`subscribe`, public on the owner's `CachedTable`; a throwing listener removed and reported) tells them, then each
  owner's commit feed (`cache-commit.ts`, `self.subscribeCommit`, ERNDL-1389) tells its listeners once with all its
  changed caches. Text values of the key, the indexes and `intern`'s columns are interned in the owner's `interner.ts`.
  With `map` (ERNDL-1380) the cache holds the owner's record of each row (`TableCache.recordOf`: decoded, mapped, its
  key, index and intern fields checked against the stored values); an index entry of one row is a `OneRow`, a `Map` from
  its second row (`cache-index.ts`). With `where` (ERNDL-1390) only the rows storing its values are kept
  (`TableCache.holds`, before decode): loaded through the table index of its columns then the key's other columns, a
  read-back row outside it absent (a row leaving it is a deletion, one entering it an insert), and a bulk write
  assigning none of its columns selecting only the kept rows (`heldTerms`, written `+"c" = ?`).
  Step checks (`tx.check((read) => …)`, synchronous, `cache-check.ts`) run first in the step, reading caches through the
  overlay (`CacheView`, its `rows()` the adopted rows the group did not change, then the group's); a throw refuses the
  commit. Counters: `chord.cache.loaded`, `.read_back`, `.splices`, `.bytes_moved`.
- Writes in `self.tx`: `put` (an upsert), `update(key, set)`, `delete(key)`, `updateWhere(where, set)`,
  `deleteWhere(where)`; a `set` is values or expressions (`add sub max min concat replacePrefix coalesce when`); key
  columns never change. `tx.get` sees the transaction's own single-key writes, not after a bulk one (W10).
- Text is UTF-8 compared by code points (`compareText`); NUL is refused, lone surrogates replaced.
- `store.export(ctx)` holds the commit queue from its first `next()` until it ends, is closed or `ctx` aborts; parts:
  the manifest, per table its `table` write, `put`s and `index` writes, the live documents, `end`. `importStore`
  checks every part (a trust boundary) and applies the archive in one backend transaction; JSONL via `encodeJsonl` and
  `decodeJsonl`.

## For adapters (`../index.ts`, marked internal)

Durable's `StoreStorage` keeps its records in the store: `StoreOwnerTables` declares and prepares an owner's tables
(claimed, `"<owner>:<table>"`), `OwnerTable` encodes rows at staging, writes them in a step (`put`, with a step-stamped
column) and reads them through queries compiled once (`prepare`, `prepareFirst`, `prepareGet`, `reader`); the documents
engine's writes (`insertDocument`, `writeContent`, `retireRecord`) and reads at a point (`findDocument`, `loadContent`,
`listDocumentEntries`, …); `store.commitSeries` stores several commits in one backend transaction, one seq each, each
commit's check (a throw refuses it and ends the series, the commits before it stored) before its writes; `store.batch`
is the attached host's batch, in which an adapter publishes its commits; `store.mintId()` and `store.ids` are the one
allocator (D3); `store.claims` holds what can collide; `store.readTransaction` reads several queries at one
state. A step's own error is a refusal (the commit rejects with it, the store goes on); `refusalOf` classifies it for
Chord's owners. `applyBatch(store, commits, ctx)` replays outbox commits (the sync layer's entry point): refused at its
call and at its turn while an owner holds a claim or once the store diverged, and no claim is taken while it applies.

## For Chord's layers

`ChordStore` (`store.ts`: `commit(staged, fence, ctx)`, `read(fn, ctx)` guarded as Durable's `GuardedStorage`,
`take()` for an export, `settled()` (every commit queued before the call settled: an app's worker runner waits for it
before it publishes a worker's exit), the catalog), the commit `Step` and `StagedWrite`s in their `WriteOrder` (`step.ts`), the documents engine
(`engine.ts`), the catalog (`catalog.ts`), the write vocabulary (`writes.ts`, `table-writes.ts`), rows and columns
(`rows.ts`, `columns.ts`, `json-column.ts`), the compiled where/set vocabulary (`expression.ts`) and its JS evaluator (`evaluate.ts`),
SQL (`sql.ts`), the table handle and a transaction's table changes (`table-handle.ts`, `table-changes.ts`), live
queries and their re-run in a commit step (`live-query.ts`), table
histories and migrations (`table.ts`, `table-evolve.ts`, `table-history.ts`, `table-migration.ts`), the outbox
(`outbox.ts`), archives (`archive.ts`, `export.ts`, `import.ts`, `applier.ts`, `jsonl.ts`), the store's SQL schema
(`schema.ts`) and backends (`backend.ts`).

Tests: `test/store/` (one file per source; `cache-world.ts` is the cached tables' world and oracle, `cache.worker.ts`
the allocation count of `rows()`); the benchmarks in `test/bench/store.ts`, `test/bench/live-query.ts` and
`test/bench/cache.ts` (results in `docs/benchmarks.md`). Examples: `20-tables.ts`, `22-migrations.ts`,
`25-export-import.ts`, `90-cached-tables.ts`, `91-cache-records.ts`, `93-commit-changes.ts`, `94-archived-rows.ts`,
`95-cache-rows.ts`.
