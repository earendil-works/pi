# Chord v2: the slice plan

Status: approved (owner, 2026-10-22); kept current. `design.md` states the rules; this file says which slice builds
what, and (section "Carry-over") what a slice deferred to a later one.

## Why slices

Building bottom-up made each layer guess the needs of callers that did not exist yet; L2 grew generic machinery
(nodes, sinks, deliveries, publications) that nobody could follow, and was deleted. A **slice** is the thinnest
end-to-end path through every layer a feature needs, so every API has a real caller from the first line. Later slices
extend earlier code; reworking it when a real need appears is expected, guessing ahead is not.

Per slice (owner, 2026-10-22): a one-page spec written by this session (`slice-N.md`, including the carry-over
entries it takes), the owner's approval, a build by a fresh Opus 5.5 subagent, reviews of the uncommitted code by this
session and by the reviewers Astra and Fable (`v2-review-astra`, `v2-review-fable`), fixes by the builder, the owner's
review of the uncommitted diff, commit. Deferred work goes into the section "Carry-over" below, under the slice
that must do it, in the same change (owner, 2026-10-22; moved here from `carry-over.md` on 2026-10-24). Every slice that touches a hot path (links, the store, relays) also adds a light benchmark script
(`packages/chord/test/bench/`, run by hand) for timing, memory and wire size of realistic payloads, with results
in `benchmarks.md` (owner, 2026-10-22). Every slice adds one or more runnable
examples (`packages/chord/test/examples/NN-topic.ts`, numbered across slices, in the format of Durable's
`test/examples/`), each on one topic: for the owner to run and dig around in, and as references for Chord's users
(owner, 2026-10-22). Implementers and reviewers read
the slice spec, the feature map below and the whole of `design.md` in full, and check the work against all three; a
slice spec's section citations are for orientation, not a reading limit (owner, 2026-10-22).

## What exists

- **L1** (`src/contracts`, `src/data`): contracts, params and identity, argument checks, principal keys,
  errors. `index.ts` for apps, `internal.ts` for Chord's own code.
- **Slices 1, 2, 3a, 3b, 4a, 4b, 5, 6a, 6b, 8, 7a** (committed; 5 `4a5b45c45`, 6a and 6b 2026-10-27/28, 8 2026-10-28, 7a
  2026-10-29): `src/documents`, `state`, `host`, `jobs`, `link`, `remote`, `store`, `registries`; examples 01-32
  (Durable's 35-37); benchmarks in `benchmarks.md`.
- **Slice 7b** (built 2026-10-29, `slice-7b.md`): `host.reload`, staging (`host/staging.ts`), fates, adapted members
  (`host/adapted.ts`), references, jobs and registries across a reload; examples 33-34; `test/bench/reload.ts`.
- **Slice 7c** (committed 2026-10-30, `slice-7c.md`): `src/node/plugins/` (discovery, builds, evaluation,
  `pluginFile`, `mapStack`, `installDependencies`, the watcher, `rollout`), per-plugin `load` and `reload`; examples 35-39.
- **Slice 10** (built 2026-10-31, `slice-10.md`): `src/node/http/` (a `fetch` core with the security baseline,
  Chord's Node listener, `nodeRequest`, plugin sockets, links), `src/node/workers/`, `createPluginRuntime`, kinds,
  the kernel's `RouteHandle` and anonymous `host.root`, origins only from relays; examples 40-48.
- **Slice 12** (committed 2026-11-01, `slice-12.md`): the plugin model in `src/node/plugins/` (the app's versioned
  API, per-kind files, single-file plugins, installs from git and npm, `testPlugin`); examples 49-52.
- **Slice 13** (committed 2026-11-02, `slice-13.md`): the app kit, `src/node/app/` (`startServer`, `startWorker`,
  sign-ins, owner link, pairing, `Files`, `exportData`/`importData`); examples 53-55.
- **Slice 11** (committed 2026-11-03, `slice-11.md`): `src/surfaces/` (scripts objects, registered scripts, the
  connection loop, clients, themes), `src/web/`, `src/react/`, `src/tui/`, `src/node/surfaces/`, `src/node/tui/` (the
  launcher and its child-process sandbox); examples 56-59.
- **Live queries** (built 2026-11-03, decision "Live queries over an object's own tables"): `self.query` in
  `src/store/live-query.ts`; examples 59 and 61 use it; `test/bench/live-query.ts`.
- **Slice 9** (built 2026-11-04, `slice-9.md`): telemetry, `src/telemetry.ts` (`CHORD_TELEMETRY_SCHEMA`, the span sites'
  NOOP rule, open spans, typed instruments), spans of calls, methods, relays, holds, activations, natives, loads,
  reloads, resolves, revocations, routines, job phases and HTTP requests, carriers on `hold` and `call`, `ctx.trace`,
  commit events and the host-wide metrics, `telemetry` options of `createHttp`, `startServer` and `startWorker`;
  example 62; `test/bench/telemetry.ts` (with R24's container width).
- **Reload restarts every affected object** (built 2026-11-05, decision "Reload restarts every affected object; old
  work finishes on old code"): the pure swap removed; old work through the call chain (`host/old-work.ts`) and
  `call.old`, a restart's readiness (`host/readiness.ts`), reload cycles (`host/reload-cycle.ts`),
  `reloadDrainTimeout`; example 64.
- **Events and call windows by trust** (built 2026-11-11, spec `events/spec.md` §2, §3, §5, §6; decisions "Events:
  fire-and-forget members", "Call windows only for untrusted links"): the third member kind (contracts' `events` and
  `event(schema)`, edits, `accepts.events`), `host/events.ts` (the emit counter, the event flush, sources,
  subscriptions), `host/reference-events.ts` (references' event members, re-exposure), event mappings in
  `host/adapted.ts`, the `event` message and `ack.events` (both codecs), event windows and tickets in
  `remote/provider.ts`, `useEvents`, `TuiScope.on`; `callWindow` (none announced on trusted links) and relayed calls
  queued per upstream window; example 67; `test/bench/events.ts`.
- **Slice 14, first part** (built 2026-11-15, `slice-14.md`; committed `92e1db6ca`): column sets (`defineColumns`,
  `exposes`), `exists`, `existsNode`, the one-to-one `join`, conditions as data (`compile`, `whereNode`) in
  `src/store/` (`column-set.ts`, `expression.ts`, `query.ts`, `read-plan.ts`); the store's reads with the skip test
  and the keyed probe (`read.ts`, `ranged.ts` since ERNDL-1177, `reads.ts`, `skip.ts`, `open-query.ts`, `page.ts`), `self.query` rebuilt over
  them; the `queries` member kind and `self.queries`, `self.liveQuery`, `self.count`, `page` (`host/named-query.ts`,
  `host/query-reader.ts`, `host/read-declarations.ts`); lists over one source, `self.list` (`host/list.ts`,
  `host/list-window.ts`, `host/list-requests.ts`, `store/window.ts` and `store/window-rows.ts` since ERNDL-1177; `state/framed.ts`); examples 70, 71, 72 and 80 (a long list's frames as splices, ERNDL-1177); `test/bench/slice-14.ts`. The rest of the slice is under "Carry-over".
- **Slice 14, second part** (built 2026-11-15, `slice-14.md` §2, §6; not committed): admission with a typed value
  (`admission` in a remote contract, `host.serve(Type, factory, { admit })`, `host/admission.ts`: the decision an
  attempt parks on, hands its factory and follows; the seal on a change in `host/object.ts`; staging's rehearsal by
  admission fingerprint), the failure kind `denied` in both codecs, the binding fence per acknowledgement
  (`remote/hold.ts`), a route's admission (`host/route-admission.ts`, the gated path and its fence in
  `remote/path.ts`, `Channel.fence`, `createWorkers`' `admit`), `deleteHostData(address, ctx, { plugin })`; example
  69.
- **Slice 15, grantable members and flags** (built 2026-11-25, `slice-15.md` §1): `grantable(...)` and `flags` in
  remote contracts (`contracts/declare.ts`, `schema.ts`; members, grantable names and flags in `VersionData`, the
  shape a grant leaves in `grantedMembers`), `GrantableName`, `allow({ granted })` read against the contract
  (`host/admission.ts`), builders called for granted members only (`host/members.ts`), references with optional
  grantable members and `granted` (`host/reference.ts`), `granted` indexes on the wire's `bound`, `useLive` and
  `TuiScope.live` (`surfaces/live.ts`); variants removed everywhere (contracts, `evolve`, `accepts`, factories,
  references, wire, React and TUI bindings); example 77.
- **Slice 15, denials with a message** (built 2026-11-25, `slice-15.md` §2): `deny(reason, message?)`, the message
  as data in the `forbidden` error's `details.message` and part of the decision (`host/admission.ts`);
  `MessageData` and `MessageSchema` (in `contracts/message.ts` since flag labels are messages; re-exported by `data` and `surfaces`); example 78.
- **Slice 15, the commit index** (built 2026-11-25, `slice-15.md` §3): `store/read-index.ts` (buckets by the
  equalities a read's plan fixes, `ReadPlan.equalities`; kept keys, kept current by the read, `Read.kept`), used by
  `Reads.candidates` in a commit's refresh; the oracle's world shared by `test/store/skip.test.ts` and
  `read-index.test.ts` (`test/store/read-world.ts`); `test/bench/commit-index.ts`.
- **Slice 15, stale holders** (built 2026-11-25, `slice-15.md` §4, §8): reproduced across processes
  (`test/link/channel.test.ts`, fixtures `stall.ts`, `socket-link.ts`); no holder live and old; why a link closed
  (`LinkCloseReason` in `link/channel.ts`), `chord.links.closed { reason }` and the `link_closed` report of a heartbeat
  close (`remote/host-link.ts`).
- **Slice 15, lazy named queries** (built 2026-11-25, `slice-15.md` §5): a reference's `queries` member makes its
  `ReferenceQuery`s on first use (`referenceQueries` in `host/named-query.ts`, a class per member and contract
  version, cached weakly), labels built when asked; `test/bench/reference-heap.ts`.
- **Hold memory** (built 2026-11-25 on slice 15, no slice of its own; `benchmarks.md` "Hold memory"): what an object
  keeps while it is held, about halved with no change of behaviour. Maps, sets and lists of an attempt, an object,
  its documents, a decision and a reference are made by their first entry (`host/attempt.ts`, `object.ts`,
  `admission.ts`, `reference.ts`, `documents/documents.ts`); short lists are built without a `push`'s slack
  (`src/lists.ts`: `appended`, `NO_ITEMS`); a source keeps none or one dependent without a set
  (`state/dependents.ts`, telling whom a set's iteration tells whatever its dependents do meanwhile); a decision
  follows its references' states directly (`Binding.followState`), no promise and abort listener per reference, and
  ends all its follows by one listener of a signal depending on its context's; a granted set is shared by the decisions granting the same names of a contract version, held weakly
  (`grantedSet` in `host/admission.ts`), a member order by every binding of the same members (`memberOrder` in
  `contracts/contract.ts`); canonical JSON, labels and
  instance ids are flat strings (`data/principal.ts`, `host/object.ts`, `host/uuid.ts`); a read plan of an unjoined
  query shares its sides and keeps exact lists (`store/read-plan.ts`, `query.ts`, `read.ts`, `live-query.ts`).
  `test/bench/hold-heap.ts`; cost guards in `test/lists.test.ts`, `test/state/dependents.test.ts`,
  `test/host/object.test.ts` and `test/host/admission.test.ts`.
- **Hot paths** (built 2026-11-26 on the hold-memory pass, no slice of its own; `benchmarks.md` "Hot paths"): time,
  garbage and retained memory of admitted objects held over a link, of live queries and of the commit step, for plain
  data (values handed to Chord are immutable by convention: never copied, compared by identity first). An admission's
  re-read compares the value with the one it read last, field by field (`sameJson` in `data/plain-json.ts`), and its
  names as bits of the version's grant indexes (`grantTable` in `host/admission.ts`), no canonical text; granted sets
  are found by a hash of those indexes, granted members and grant indexes by the shared set, a combination's members
  held weakly by its names (`grantedMembers` in `contracts/contract.ts`); a checked implementation keeps the object's
  values over the contract's names (`MemberValues` in `host/members.ts`); the rare fields of an attempt and an object
  sit in records made on first use (`AttemptExtras`, `ObjectExtras`); holders and followers keep one member without a
  set (`src/small-set.ts`); instance ids are built from numbers (`host/uuid.ts`). The binary codec encodes into one
  kept buffer with one exact copy per message and decodes lists by readers (`link/binary.ts`); a hold's followed
  member is its own subscriber, its encoder and pending queue made at first use, a served hold keeps its params as
  their text (`remote/hold.ts`); a remote object keeps one binding without a set (`remote/bindings.ts`), makes its
  hold request per hold, and shares its granted set per version and names (`remote/consumer.ts`). A live query keeps
  its rows' values, not the backend's rows (`store/live-query.ts`; the backend's row contract in `store/backend.ts`);
  reads of one named query share their plan's shape, each still compiled and checked in full (`PlanShape` in
  `store/read-plan.ts`); the commit index files a value's one read without a set and files a read run again by
  difference (`store/read-index.ts`). What a host retains after work came and went: `test/host/retained.test.ts`
  (every cache evicts; no growth round after round). Benches `test/bench/hot-paths.ts`, `list-heap.ts`,
  `hold-heap.ts` (client heap, case 8), `commit-index.ts` (case 3).
- **A follow over a changing source** (built 2026-11-27, no slice of its own; decision "A follow re-attaches over a
  changing source", ERNDL-1191): `self.follow(over, attach)` in `host/follow-over.ts`, an attach for
  `host/follow.ts` (each attachment its own observer; a failed member retried with backoff; `follow_failed`;
  `chord.follow.attaches`), the `over` check (`followedOver`, also in staging); tests in `test/host/follow.test.ts`
  (the describes "over a changing source: …"); example 79.
- **Builds staying current** (built 2026-11-29 with ERNDL-1292's shared entries, no slice of its own; the shared entries
  removed again by ERNDL-1305, decision "A plugin's shared entries are imported from the plugin the app runs", reversed
  in part): changes during builds kept until each says what it used (replaced by comparisons with what runs,
  ERNDL-1781), the readers of a removed plugin's directory marked and built (`markReaders`, also after a build made
  while discovery changed), a directory replaced in place dirtying what was used beneath it; only the latest build
  started of a facet publishing (`Plugins` `#latest`); a failed build dirty until an apply ships a successful build,
  whatever the hosts reported (`PluginWatcher.built`); an apply never shipping a facet a newer build replaced, its
  plugin given a retry mark (`Plugins` `#rollout` through `#retryLeft`, `PluginWatcher.retry`); builds and records
  retired per facet (`facetKey`, `facetKeys`); overlapping plugins refused (`discover.ts`, `PathOwners`); tests in
  `test/node/plugins/plugins.test.ts`, `watcher.test.ts`, `discover.test.ts`, and `build.test.ts` (a bare import of
  another loaded plugin refused without a dependency).
- **A facade over named queries** (built 2026-11-29, no slice of its own; decision "A facade re-exposes a reference's
  named queries", ERNDL-1290, D115): a `queries` member implemented with a reference's (`QueriesImplementation`,
  `resolveQueries` and `ReferenceQueries.source` in `host/named-query.ts`), the member check of its listed queries'
  schemas (`checkReexposed` in `host/members.ts`), reads resolved through every facade (`Attempt.queryMember`); the
  tagged changes readers are told (`QueriesChange`, `QueryFollower` in `host/named-query.ts`; `Binding.followQueries`,
  `Holder.queriesChanged`, `ChordObject.queriesChanged`), a facade's follows of its sources and its `gone` at its end
  (`host/query-facade.ts`, `Attempt.#endFacade`), readers retiring (`Reading.retire`: `LiveQuery`, `List`); tests in
  `test/host/named-query.test.ts` (the describes "a facade: …"); example 83; `test/bench/query-facade.ts`.
- **Ticks in remote contracts** (built 2026-11-29, no slice of its own; decisions "Ticks replace grantable members and
  flags", "Ticks across versions", ERNDL-1304, D149, D153): `ticks` in `remote(...)` replacing `grantable(...)` and
  `flags` (`contracts/declare.ts`: `readTick`, `checkTickNames`; `contracts/ticks.ts`: closures and cycles
  `versionTicks`, `tickMapping`, `ticksOf`; `contracts/images.ts`: images composed on first use from each version's
  `tickStep`; `TickData`, `tickNames`, `grants`, `tickStep` and `ContractData.given` in `contracts/contract.ts`; the normal form in `fingerprint.ts`), `TickName` and
  `GrantedName`, `evolve`'s tick edits and the end-of-version checks (`contracts/evolve.ts`), an older version's
  granted set (`grantedAt`, `grantIndexes` in `contracts/contract.ts`; `Target.grantedFor` in `host/reference.ts`,
  `host/object.ts`, `remote/remote-object.ts`), admission by tick closures (`host/admission.ts`: closure masks, one
  expanded set per closure), staging's admission fingerprint over the ticks (`host/staging.ts`), `bound.granted`
  indexing ticks and given members (protocol 4, D181); the grantable model test generating tick edits
  (`test/host/grantable-model/`); examples 77 (rewritten) and 85.
- **A base change asks for a restart, naming the files** (built 2026-11-29, no slice of its own; decision "A base change
  answers restart needed", ERNDL-1294): `Plugins.changedBase(context)` in `node/plugins/watcher.ts` (the differing base
  files and the source files new in a base directory, after a verify (stamps trusted between applies, ERNDL-1781) and
  the comparisons under way; the start's inventory owns the new ones; a file a base read and a plugin uses marks both; a
  comparison never held by a pipe at a base path; a root the app marks `installed`, and a plugin it links, unwatched);
  every tracked file read and compared with each reader's hash by an apply (no timestamps then; now an apply's verify,
  ERNDL-1781), new directories tracked with the listing that named their files, every build discovering again in full
  with the sweep's rules (its calls through the limiter until the close, a call without a descriptor no answer), so
  every save before it counts, reads bounded (now `node/files/` and `node/plugins/base-records.ts`, ERNDL-1781;
  `Plugins.apply` answering `restartNeeded`); the app kit's `applyChanges` waiting for `baseWatched`, and a base that
  did not build recorded as never built (`node/app/app.ts`); the base child, one per request, for base builds and scans,
  killed at its context's abort (`node/surfaces/base-process.ts`, `base-child.ts`); `node/surfaces/node-base.ts`
  (`nodeBaseInputs` in the child, a missing static import gone, `editedSince`; exported from `chord/surfaces`); the
  surfaces' context and `close()` (the kit ends their context before the HTTP drain); the scripts objects' tagged state
  (`src/surfaces/scripts.ts` version 2) followed by `self.follow` (`node/surfaces/current.ts`, `surface-build.ts`);
  `published.ts` encoding a plugin's files once; example 86; `test/bench/surfaces.ts`.
- **The plugins state names the changed base files** (built 2026-11-30, no slice of its own; decision "The plugins
  state names the changed base files", ERNDL-1315): `PluginsState.base` the list of the differing and new base files
  instead of a flag, kept from the comparisons (no sweep for a follower), one array shared with `changedBase`'s answer
  until a comparison changes it (`node/plugins/watcher.ts`); tests in `test/node/plugins/watcher.test.ts` (the
  describe "the marks name the changed base files, kept from comparisons"); example 86 shows a follower.
- **Chord's shared code** (upstream pi): `src/watch.ts` (`Watch`, `NativeWatch`, `WatchHandle`, `WatchEnd`,
  `NativeWatchable`), Delta (`track`, `diffRevisions`, `applyImmutable`, encoders, `PendingOps`, `appendText`),
  context, JSON, output, SQLite drivers.
- **Lists over an ordered source and `bool` index columns** (built 2026-11-30, ERNDL-1317, D231, D232): the ordered
  member kind (`contracts/ordered.ts`), `self.ordered` (`host/ordered-source.ts`), a reference's ordered member
  (`host/ordered-member.ts`), lists over it (`host/ordered-window.ts`, `host/ordered-list.ts`), `sortedSplices`
  (`host/sorted-splices.ts`), the splice ops shared with the SQL list (`host/list-ops.ts`), the reader generalized
  (`host/query-reader.ts`), `bool` index columns (`store/table.ts`, `columns.ts`); example 87;
  `test/bench/ordered-list.ts`.
- **Ordered sources over the owner's values** (built 2026-12-01, no slice of its own; ERNDL-1381): `self.ordered(attach,
  { project })` (`host/ordered-source.ts`: its typed observer and calls, every call applied at once), each window
  projecting only the values it shows, the first past its end and a search's probes (`host/ordered-window.ts`), a
  `project` that throws failing its lists as a list's mapping (`host/ordered-list.ts`), the source's and the list's
  failures reported on a microtask once the failing call is applied (`host/read-declarations.ts`); example 92.
- **Cached tables** (built 2026-12-01, no slice of its own; ERNDL-1354): `self.cache(table, spec)` with indexes
  declared over the row's own columns (`byEq`, `byPrefix`, `where`) and ordered indexes, each mirroring a table index
  (`store/cache.ts`, `cache-index.ts`, `cache-ordered.ts`), loaded in one turn of the commit queue and kept by the
  commit step: keys named, a bulk write's selected first, rows read back by key, a group's overlay, adoption commit by
  commit with a change feed (`store/cache-step.ts`, `cache-overlay.ts`, `caches.ts`, `interner.ts`); step checks
  (`tx.check`, `store/cache-check.ts`); the index forms (`contracts/cache-forms.ts`); `cached(cachedFacts(...))`
  members (`contracts/cached.ts`, `host/cached-member.ts`, `host/cached-table.ts`); example 90;
  `test/bench/cache.ts`.
- **Cached records and one-row entries** (built 2026-12-01, no slice of its own; ERNDL-1380): `self.cache(table, {
  columns?, map, schema?, intern?, indexes?, ordered? })` keeps the owner's record of each row (`store/cache.ts`: the
  routed-field check against the stored values, `FitsExactly` for a `cached` member's schema, records compared with
  `sameJson`), `intern` with or without `map`; an index entry of one row as a `OneRow` (`store/cache-index.ts`); `put`
  reads a row's own fields (`store/rows.ts`); example 91; `test/bench/cache.ts`'s entries, whole and records sections.
- **Cached tables' costs per part** (built 2026-12-01, no slice of its own; ERNDL-1382): ordered moves by a loop
  (`store/cache-ordered.ts`), the read-back one statement per table, the keys bound as one JSON array
  (`store/cache-step.ts`, `TableSql.getManyColumns`), a change's key computed once; `test/bench/cache.ts`'s parts and
  costs sections; the targets re-stated per part (`benchmarks.md`, design §10).
- **A cache's rows kept by a `where`** (built 2026-12-02, no slice of its own; ERNDL-1390): `self.cache(table, {
  where })` keeps only the rows storing its values, its columns cached or not (`store/cache.ts` `holds`, the load
  through the table index of its columns then the key, `cache-step.ts`'s read-back taking a row outside it as absent);
  `cachedFacts`' `where` (`contracts/cached.ts`, compared in `host/cached-member.ts`); index reads' `where` terms with
  unary `+`; `test/bench/cache.ts`'s archive section; example 94.
- **The commit feed of an object's caches** (built 2026-12-02, no slice of its own; ERNDL-1389):
  `self.subscribeCommit(listener)`, one call per adopted commit that changed any of the object's caches, with
  `commit.changes(cache)` for each, after every cache adopted it and its per-table listeners ran
  (`store/cache-commit.ts`: `CommitFeed`, `tellOwners`; `CacheRefresh.adopt`; `host/attempt.ts`,
  `host/cached-table.ts`); declared before or after the caches, ended with the attempt, inert in a reload's staging;
  a quiet commit allocates nothing for it (an allocation-sampled test); example 93.
- **A cached table's rows** (built 2026-12-02, no slice of its own; ERNDL-1395): `rows()` on `CachedRead`, every row a
  cache holds, each once, in no stated order: the owner's handle its rows map's own iterator (`store/cache.ts`), a step
  check's view the adopted rows with its group's overlay laid over them (`store/cache-overlay.ts`); an allocation test
  against a `Map`'s `values()`, through an overlay one result per key walked and row yielded
  (`test/store/cache.worker.ts`); example 95.
- **An ordered member over a changing input** (built 2026-12-02, no slice of its own; ERNDL-1399):
  `self.ordered(over, attach)` and `self.ordered(over, attach, { project })` over a writable (`orderedOver`, also in
  staging), the source a dependent of it that restarts for each new value (`host/ordered-source.ts`: `OrderedAttaching`,
  `#movedOn`, `#restart`, `reconcile`, a token per input `inputKey`), its windows started again as a first page
  (`host/ordered-window.ts`: `sourceRestarted`, `restart`, `opening`) and moved by their list to the read of the new
  input (`host/ordered-list.ts`, a `more` reconciling the input first; `OrderedRead.input` in `host/list-requests.ts`,
  dropped by a paused list); tests in `test/host/ordered-source.test.ts`, `ordered-window.test.ts` and
  `ordered-list.test.ts` (each's describe of the new input); example 96.
- **A read naming a list pages by the list** (built 2026-12-02, no slice of its own; ERNDL-1403): `rows()` (a table
  handle's and `tx.rows`, one generator `pagedRows`) reads pages of `max(100, listed)` rows (`rowsPage` in
  `store/table-handle.ts`, `listedValues` in `store/expression.ts`), so a list of n values is bound at most once per n
  rows, at most n + rows values, a page prefetching up to `max(100, n) + 1` rows; counted through a SQLite facade
  (`listCounting` in `test/sqlite/helpers.ts`, tested in `test/sqlite/helpers.test.ts`) in
  `test/store/table-handle.test.ts` and `test/documents/transaction.test.ts`; `test/bench/store.ts`'s case of 10,000
  keys; example 97.
- **A bound SQLite seeks to** (built 2026-12-02, no slice of its own; ERNDL-1406): a range's bounds leave the order
  columns the condition fixes to the bound's value (the first 30 positions; past them a bound is written whole), come
  before the condition, and a `select` continuing within a listed lead column reads in arms, every list of the
  condition in a materialized CTE read once (`store/read-plan.ts`: `ReadPlan.#written`, `#arms`, `#armsParams`,
  `BoundsLayout`, `PlanShape.filter`, `armsText`, the shape's `fixedIn`, `lead`, `rest`, `lists`; `store/sql.ts`:
  `ConditionSql.list`, `inlineList`, `listJson`, `listValue`); counted through a SQLite facade (`visitCounting` in
  `test/sqlite/helpers.ts`, tested in `test/sqlite/helpers.test.ts`) in `test/store/read-plan.test.ts` (every range,
  a joined read's too with its probes and keyed lookups, against the rows in order; an order of 32 columns; a lone
  surrogate in a list), `test/store/table-handle.test.ts` and `test/store/window.test.ts`; `test/bench/store.ts`'s
  case of one key's 10,000 rows; example 98.
- **Answers past the window** (built 2026-12-03, no slice of its own; decision "Answers go past the window",
  ERNDL-1477): a hold's first `bound` goes past the flow-control window after the origin's waiting state, the first
  bindings of an origin in one turn in one `bound`; everything else keeps the window; a relay's re-hold of a hold whose
  first `bound` it forwarded, even empty, carries `hold.rebind` (protocol 5), bound as a rebinding; a relay forwards a
  `bound` or `state` it filtered to no entry empty, its sender kept in the FIFO (`ProviderSide.answer`, `rebind`,
  `#sendAnswers`, `forward` in `remote/provider.ts`; a hold's first binding and `hold.rebind` in `remote/hold.ts`;
  `RelayedHold.answeredOver` and `attach` in `remote/relay.ts`; `Path.releasedOn` in `remote/path.ts`; the field in
  `link/message.ts`, `binary.ts`, `text.ts`); tests pinning design §3's four invariants in
  `test/remote/provider.test.ts` (the describe "a hold's first bound past the window"), `hold.test.ts` ("fresh starts
  and the window", "the cost of follows", "keeps rebindings under the window"), `relay.test.ts` ("answers through a
  relay"), `path.test.ts` ("tells that a denial released a holder on the current link…"),
  `test/host/route-admission.test.ts` ("a readmission is a rebinding", "a first bound filtered at the relay"),
  `test/link/message.test.ts` (the field in both codecs); example 14 (steps 5 and 6).
- **A message of any namespace, formatters per options, preferences by the host's key** (built 2026-11-30, no slice of
  its own; ERNDL-1320, D280, D281, D282, D286): `renderMessage` over the bound `t.render` and the declaration
  `defineMessages` puts on its first entry (`MessagesSource`, `surfaces/messages.ts`), kept per namespace in the index
  (`TranslationIndex.own`, `surfaces/translations.ts`), formatters kept per language and options object
  (`surfaces/format.ts`), `FacetHost.principalKey` (`host/facet.ts`, `staging.ts`) and picks keyed by it, stored
  under a key that is never an array index (`surfaces/preference.ts`); tests in `test/surfaces/messages.test.ts`,
  `translations.test.ts`, `format.test.ts`, `preference.test.ts`, `test/host/facet.test.ts`; example 88;
  `test/bench/messages.ts`.
- **A replacement gets the object's current members** (built 2026-12-01, no slice of its own; decision of the same
  name, ERNDL-1358): `call(args, ctx, current)` typed by the current version (`ReplacementMembers` in
  `contracts/accepts.ts`), `Provider.replaces` (`data/args.ts`), the exposed members kept for it in an attempt's extras
  (`host/attempt.ts`); one rule for an older consumer's grant (a tick only with every member it gives there, a member
  removed since through a tick that gave it: `grantedAt` in `contracts/contract.ts`, the model in
  `test/host/grantable-model/case.ts`, the call's check in `host/attempt.ts`, a hold's names in `remote/hold.ts`,
  `host/adapted.ts`, a reference's last values in `host/reference.ts`); tests in `test/host/adapted.test.ts` (the
  describe "a replacement of a removed method gets the object's current members"), `test/contracts/accepts.test.ts`,
  `contract.test.ts`, `test/data/args.test.ts`, `test/remote/remote-object.test.ts`; example 89.
- **A list read whole** (built 2026-12-02, no slice of its own; ERNDL-1411): `self.list(name, source)` without options
  over a named query or an ordered member, `WholeList<T>` (`host/attempt.ts`, exported by `host/index.ts`); its pages
  `WindowPages` (`store/window.ts`: a whole window's first run reads every row and sets no end, `runWindow`,
  `loadBehind`), made by `pagesOf` (`host/read-declarations.ts`, also in `host/staging.ts`), carried by
  `ListLifecycle.pages` (`host/list-lifecycle.ts`), `ListWindow` and `OrderedWindow` (`pageRows`: every row of the
  source); its object keeps no end for it from its declaration (the `ListLifecycle` constructor, `keptFor`, `keep`): it
  opens whole, a paged successor a first page; tests in `test/host/ordered-list.test.ts` and `list.test.ts` (the
  describes "a whole list ..."), `ordered-window.test.ts`, `read-declarations.test.ts`, `staging.test.ts`,
  `attempt.test.ts`, `test/store/window.test.ts`; `test/bench/ordered-list.ts`'s modes `whole` and `whole-sql`; example
  99.
- **A hold declares its follow set** (built 2026-12-03, no slice of its own; decision "A hold declares its follow set",
  ERNDL-1476): `host.hold`/`host.get` take `HoldOptions<C>` `{ follow }` (`FollowedName<C>` or `"all"`; `host/host.ts`,
  `contracts/contract.ts`, exported by `host/index.ts` and `contracts/index.ts`); the reference follows the declared
  members for its life as a lease taken before placement and the `hold` names them (`Binding.declareFollows`,
  `#followedNames` in `host/reference.ts`); in design §7's common case (the live instance at the object's own version
  and fingerprint) the reference is hydrated, and over a link the provider's `bound` sent, only once each has its first
  outcome (`ChordObject.hydratedFor` in `host/object.ts`, `MemberDemand.hydratedFor` and `instanceDetached` in
  `host/member-demand.ts`, the detach point in `host/attempt.ts`, `Hold.#bindHydrated` and `#awaited` in
  `remote/hold.ts`, the joiner's wait in `remote/remote-object.ts`), the wait being `FirstOutcomes`
  (`state/first-outcomes.ts`); `followMembers(ref, members | "all")` adds names later. Main-side fixes: a draining
  hold's mapping send (`#sourceOf`), a `follow`'s indexes off the version the hold binds (`bindingServed`,
  `#followVersion`), no resent told failure. Tests in `test/host/reference.test.ts` (the describes "a hold's declared
  follow set" and "followMembers: a lease on followed members by name"), `test/state/first-outcomes.test.ts`,
  `test/host/member-demand.test.ts`, `test/remote/hold.test.ts` ("fresh starts and the window"),
  `test/contracts/declare.test.ts`; example 100. Outside the common case (a drain, a rollback, a mapping) the hold binds
  as without a follow set: carry-over below ("Later: follows", ERNDL-1490).
- **A reference that goes away keeps its last state** (built 2026-12-05, no slice of its own; decision "A reference that
  goes away keeps its last state", ERNDL-1536): a denied or ended reference (released, its object ended, revoked,
  `gone`, its host closed) answers sync reads with its last state: each state member of its last grant, read or not,
  taken once before it lets go (`Binding.read`, `#lastOf`, `#lastState` in `host/reference.ts`), its last grant
  (`#granted`, a denial no longer emptying it), an `at(key)` its key's (`KeyedMemberAt`); a member never valued throws
  the end's error, one failed on its own its failure, a given member a grant seen live lacks its not-granted failure
  (`notGranted` in `host/members.ts`, its stack made text); `watch`, `on`, `followMembers`, calls and a member's source
  reject on an ended one. The reference's sources and held keys keep the values taken then for the derives still reading
  them (`ReferenceSource.end(error, kept)` in `host/reference-source.ts`, `ReferenceKeys.lastValues` in
  `host/reference-keys.ts`; held keys end before their `at(key)` pins go). A denial is the failed path: `followed()`
  answers it as `failed` with the last member (`host/object.ts`, `remote/remote-object.ts`), a consumer keeps its
  replicas; an object over a link ends its references before it drops its replicas (`RemoteObject.lost`). Tests in
  `test/host/reference.test.ts`, `reference-source.test.ts`, `admission.test.ts`, `route-admission.test.ts`,
  `adapted.test.ts`, `ref-state.test.ts`, `ctx.test.ts`, `host.test.ts`, the grantable model,
  `test/remote/remote-object.test.ts`, `relay.test.ts`, `test/surfaces/live.test.ts` (with the GC cases: plain values
  only, no host); examples 01, 05, 69, 77.
- **Brands** (built 2026-12-05, no slice of its own; ERNDL-1537): `Brand<B, N>` and the type parameter of `str<T>()`,
  `int<T>()`, `num<T>()` (`StringSchema<T>`, `IntegerSchema<T>`, `NumberSchema<T>` in `contracts/schema.ts`, exported by
  `contracts/index.ts`): types only, the schema and its fingerprint the plain helper's; names stack (a sub-brand); the
  type parameter takes any `string` or `number` subtype (another library's brand, a literal union); each branded helper
  takes a `default` too. The store keeps them: a table's key (`KeyOf` in `store/table.ts`, through `ValueOf`) keeps each
  key column's own type; `eq`, `ne`, `lt`, `lte`, `gt`, `gte` and `inArray` (`store/expression.ts`) infer from the
  column alone (`NoInfer`), so a parent-branded, other-branded or plain value is refused and a sub-brand passes;
  `replacePrefix<T>` keeps a branded column's type. Tests in `test/contracts/schema.test.ts` (the describe "brands":
  equal JSON, contract and table fingerprints and records; typed params, rows and conditions refusing a swapped id; a
  foreign brand and a literal union; the declaration emit naming `Brand` through the entry point),
  `test/store/table.test.ts` (keys by brand) and `test/store/expression.test.ts` (comparisons by the column's type);
  example 101.
- **Names lose `~`** (built 2026-12-06, no slice of its own; ERNDL-1539): a restricted name (host kinds, object types,
  tables, documents, jobs, registries, messages namespaces, store owners) is `[a-z0-9@/._-]` (`contracts/names.ts`
  `NAME`), so an app may delimit names with `~`; the tests' refusal of `~` in `test/contracts/host-kind.test.ts`,
  `test/documents/definition.test.ts` and `test/jobs/definition.test.ts`; decisions "Names lose `~`".
- **A plugin is a folder of a repository** (built 2026-12-06, no slice of its own; ERNDL-1542): discovery by
  repositories (`node/plugins/discover.ts`: a root with `chord.plugins` is one repository, else its top folders and
  `@scope` folders; a repository is its listed folders or one plugin with facets at its top or in `src/`; a root whose
  own `package.json` can't be read is reported and lists nothing; globs follow links inside the repository and read
  only folders a remaining segment may match), a plugin named by its folder's path in its root (`host/staging.ts`
  `isPluginName`; published files write `/` as `~`), its package the nearest `package.json` above its facets and its
  install top (workspace membership by npm's own rule, ported from `@npmcli/map-workspaces`; `install.ts`: one install
  per top; `installPlugin(source, root, kinds, ctx)`, refused into a root that is one repository), install marks from
  what is installed (`watcher.ts`: a package's hash with its install top's, compared at every discovery; an event no
  discovery has seen keeps its mark; an install counts the bytes its discovery read), builds copying any file of the
  root and checking a bare import against the importing file's own `package.json` (a package's imports against every
  one admitting it), recording `BuiltFacet.tops` (an install there rebuilds the facet) and `BuiltFacet.links` (a link
  pointing elsewhere rebuilds it) (`build.ts`; the host-kind import check removed), `testPlugin` discovering by the
  same rules (`testing.ts`). Tests in `test/node/plugins/discover.test.ts`, `install.test.ts`, `build.test.ts`,
  `watcher.test.ts`, `plugins.test.ts`, `testing.test.ts`; example 102; decisions "A plugin is a folder of a
  repository".
- **The fetch alone** (built 2026-12-15, no slice of its own; ERNDL-1737): `fetchPlugin(source, dir, ctx, { npmCommand,
  maxUnpackedBytes })` in `node/plugins/install.ts`, `installPlugin`'s fetch half (git's shallow fetch of a ref, npm's
  pack with `--ignore-scripts` refused over the bytes of its archive decompressed, then extracted), writing the
  repository into a folder it makes and nothing else; every install command in a process group (`command.ts`; a tree
  through `taskkill` on Windows) killed and awaited, its killer too, on abort, its output bounded to a 64 KiB tail.
  Tests in `test/node/plugins/install.test.ts` ("fetchPlugin"), `command.test.ts`, `command-win32.test.ts`.
- **A facet is bound to its plugin's directory** (built 2026-12-07, no slice of its own; ERNDL-1548): a loaded facet is
  kept at a reload only when its script has the same digest and comes from the same plugin directory (`pluginFile`'s):
  `SetEntry.dir`, `LoadedScript` (`surfaces/loaded.ts`; a client's scripts bind none), the runtime's entries and
  `runs(host)` (`node/plugins/runtime.ts`), and the workers' rollout decision (`Runs`, `StartSet`, `sameStart`,
  `runsAll` in `node/workers/control.ts` and `runs.ts`), so the same script shipped from another root is evaluated
  again and shipped to workers. Tests in `test/node/plugins/runtime.test.ts`, `plugins.test.ts` (the describe "plugins
  whose files move, and removed plugins") and `test/node/workers/runs.test.ts`.
- **A build memo for test harnesses** (built 2026-12-08, no slice of its own; ERNDL-1586): `BuildMemo`
  (`node/surfaces/build-memo.ts`, exported from `@earendil-works/chord/surfaces` with `BuildMemoOptions`) keeps a base
  bundle for the life of the process by its request (entry, platform, prefix, conditions, tsconfig), for entries under
  its `under`, checking nothing before a reuse: the harness's contract is that those directories do not change
  meanwhile. One build per request at a time; a failed build is never kept; a joiner's wait is bounded by its own
  context. `changedInputs()` (synchronous, `node_modules` skipped, a gone input counted) names the kept inputs whose
  bytes changed, for the harness's exit check (p4 fails a test process with them). `webSurface({ memo })` passes it to
  `SurfaceBuild`, which resolves its conditions once for the key and the build alike; production passes none. Tests in
  `test/node/surfaces/build-memo.test.ts` (with a GC case) and `surface-build.test.ts` (the describe "a build memo");
  decisions "A build memo for test harnesses". Worker bases too (2026-12-15): `workerBase(request, build, context)`
  keeps a worker base by its entry as spelled and its conditions; `createWorkers({ memo })` takes it, the entry handed
  to esbuild as given. One rule for both kinds, checked synchronously: an absolute, normalized entry naming a file whose
  real path lies under `under` is kept; a relative entry, one not normalized, a link out, a directory, a package
  specifier or a path missing its extension is built every time. `base.ts` splits the build (`bundleWorkerBase`: the
  files in memory and the inputs) from the handle (`workerBaseOf`: its own directory, its own `remove`). Chord's workers
  test support passes one memo per test file over the checkout, failing the file at its end when `changedInputs()` names
  a file. Tests in `build-memo.test.ts` (the describe "worker bases", a real worker base's GC), `base.test.ts` ("handles
  sharing one bundle") and `workers-memo.test.ts`.
- **Every file a build reads is an input** (built 2026-12-08, no slice of its own; ERNDL-1586): a facet's own or
  copied file of an extension `LOADERS` doesn't name (`.txt`) is read, hashed and loaded with esbuild's `"default"`
  loader (`node/plugins/build.ts`), so an apply's sweep sees its edit; packages stay unread. Tests in
  `test/node/plugins/build.test.ts` and `plugins.test.ts` (the describe "an apply's sweep and its base answer");
  decisions "Every file a build reads is an input".
- **One file watcher: changed is what differs from what runs** (built 2026-12-13, no slice of its own; ERNDL-1781):
  Chord's file watcher in `node/files/` (`file-watcher.ts`: trees and directories watched, a recursive watch per tree on
  Windows and macOS, one per directory on Linux, ancestors alone, debounced rescans, `sweep` and `verify`;
  `file-targets.ts`: what a target covers; `file-scan.ts`: one scan, stat first, the racy rule, each path once;
  `file-snapshot.ts`: the entries, the layout, a commit settled with the wants; `content-reads.ts`, moved from
  `node/plugins/`); the plugins' marks computed on it (`node/plugins/watcher.ts`: latched marks with one counter,
  installs from the package's bytes, `set`, pending removals; `running-records.ts`: each facet's running record, its
  view of the build's layout checked at its end, and its comparison; `base-records.ts`: the base records and `base`;
  `package-records.ts`: the packages against what is installed), records handed over at a kind's first set and at a
  rollout (`Plugins` `#makeSet`, `#rollout`), unsettled where what runs is not known, an apply verifying first;
  `fingerprints.ts` removed. Tests in `test/node/files/` and `test/node/plugins/watcher.test.ts`,
  `running-records.test.ts`, `base-records.test.ts`, `package-records.test.ts`; the module's and the watcher's tests
  also on Windows (last access on); decision "One file watcher: changed is what differs from what runs".
- **Roots in a stack** (built 2026-12-15, no slice of its own; ERNDL-1839): `PluginRoot.stack`, shadowing by
  specificity and the claims of broken folders in `mergeRootListings` (`node/plugins/discover.ts`: `shadowed`,
  `DiscoveryProblem.entry` and `claim`, `pathOwners`), shadowed plugins as path owners in the component and the
  watcher, a winner change dropping the name's builds, what is installed kept per physical plugin
  (`package-records.ts`). Tests in `test/node/plugins/discover.test.ts`, `plugins.test.ts`, `watcher.test.ts`,
  `package-records.test.ts` (each a describe naming ERNDL-1839); decision "Roots in a stack: a Pi's own plugins over
  the shared ones".
- **A selection of plugins** (built 2026-12-15, no slice of its own; ERNDL-1839): `PluginsOptions.select`, `chooseAmong`
  and `PluginsDiscovery` (`excluded`, `choices`) in `node/plugins/discover.ts` and `plugins.ts`, requiredness per
  plugin on the `Plugin` record, discoveries one at a time in order, excluded plugins as path owners and name holders
  in the watcher (`nameHolders`), a kind's first set made again from a discovery published during its builds, the made
  kinds' membership in the dirty check (`PluginWatcher.sets` by kind). Tests in `discover.test.ts`, `plugins.test.ts`,
  `watcher.test.ts` (each a describe naming ERNDL-1839); decision "The app chooses which discovered plugins load;
  required per plugin". `applyOnly` and example 103: "Carry-over".

## The slices

Order (owner, 2026-10-22: routines and jobs before the store and reload; 2026-10-27: slice 8 before slice 7, whose
reload has to reload real registries; 2026-10-29: slice 7 split into 7a, 7b, 7c; the app kit as slices 10 and 11;
telemetry last, since it instruments the app kit too; 2026-11-01: the plugin model (12) and the app kit (13) before web and TUI (11), which builds into the kit).

| # | Slice | In short |
| --- | --- | --- |
| 1 | **One host, local objects** | host, facets, local objects, references, in-memory documents, transactions, derives, watches |
| 2 | **Failures and natives** | `self.open`, activation failures and recovery, backoff, the drain, timeouts |
| 3a | **Remote objects over one link** | remote contracts, principals, variants, a memory link, the message format, holds, calls, one message per commit (no relay, no drops) |
| 3b | **Surviving drops** | re-holds, parking, `ref.state`, `host.hold`, `ref.retry()`, `linger` |
| 4a | **Links and relays** | host kinds, host addresses (`placement` then), routes, two-sided links, relays and principals, IPC and WebSocket, flow control, heartbeat |
| 4b | **Authority and housekeeping** | revocation, cycles across hosts, `host.references`, `host.activity`, size limits, compression |
| 5 | **Routines and jobs** | `self.routines`, `self.job` |
| 6a | **The store** | the store (backends, tables, queries, writes, commit queue, outbox, documents engine, migrations, export), persisted documents, `self.table`, keyed watches and retirement |
| 6b | **Durable and jobs on the store** | persisted jobs, Durable's `StoreStorage`, the Chord source over Durable's views (`self.follow`) |
| 8 | **Registries and `host.root`** | registries, `self.writable`, `retryOn`, Durable's `registryReader`, `host.root` (`chord(fn, context)` and the harness object are p3's base code) |
| 7a | **The dependency model** | requests that outlive providers, parked attempts without timers, wakes, the publication gate, getters, registries as dependencies, `parked_long` (`slice-7a.md`, `dependencies/model.md`) |
| 7b | **Reload in the kernel** | `host.reload`: staging, commit, rollback; restarts (swaps until 2026-11-05), removal and re-serving; holds and `accepts` across a reload; jobs and registries across a reload; per-name wakes (`slice-7b/` brief) |
| 7c | **Plugins** | `chord/plugins` (discovery, `buildFacet`, `evaluateFacet`, `pluginFile`, `installDependencies`, the watcher, `rollout`, `mapStack`; no dev/prod split; the kernel's `load`/`reload` per plugin; `slice-7c.md`) |
| 10 | **HTTP and workers** | `chord/http` (server, `Http` registry, responses as descriptions, WebSocket entry) and `chord/workers` (a worker per address, IPC, idle stop) |
| 12 | **The plugin model** | imports (relative within a repository, package names pinned across), versioned app API with Chord re-exported, per-kind API modules and contract files with the build's import check, single-file plugins, git installs, `testPlugin`, a required root (`slice-12.md`) |
| 13 | **The app kit** | `chord/app`: `startServer`, `startWorker`, layout, worker kinds, owner link, deny by default, sign-ins, CLI tokens, storage, the files plugin, export per address, plugin roots and "apply changes", base code as API, bootstrap and a start-data facet (`slice-13.md`) |
| 11 | **Web and TUI** | `chord/web` (page host), `chord/react` (React hooks), `chord/tui` with `chord/tui/launcher` (sandbox, launcher) and `chord/surfaces` (their server side), from p2's code |
| 9 | **Telemetry** | spans, events, metrics across hosts |
| 14 | **Admission, named live queries, lists, joins by key** | admission with a typed value, route admission, named queries read live by any object on the store's host with a skip test and a keyed probe, counts, lists, column sets with `exists` and a one-to-one join, conditions as data (`slice-14.md`; built in parts, see "What exists" and "Carry-over") |
| 15 | **Grantable members and flags, denials with a message, the commit index, stale holders, lazy queries** | variants replaced by grantable members and flags, `deny(reason, message?)`, an index of open reads by equality and kept keys for the commit step, holders never left live and stale after a stall, a reference's named queries built on first use (`slice-15.md`) |

The playground (`apps/chord-playground`) moves to the new code once slice 4 exists. Round-3 cuts (C3-C16) and
carry-over entries are decided in the slice that first needs them.

## Feature map

Every feature of `design.md`, by section, assigned to the slice that builds it. A slice's spec covers every entry
assigned to it; **implementers and reviewers check the slice spec, this map and the whole design** (owner, 2026-10-22). A feature missing here is a planning bug: add it before the slice that needs it. "Doc" means a documented
pattern, no code. Decided cuts are noted where they apply.

| § | Feature | Slice |
| --- | --- | --- |
| 3 | `createHost` with `telemetry`, `onError`; host without address | 1 |
| 3 | `createHost` with `principal`, `principalKey` (3a), `address` (4a), `revokedBy` (4b), the store (6a) | 3a, 4a, 4b, 6a |
| 3 | `load([{ name, facet }])` with static facets; start barrier (host-lifetime objects live before `load` resolves) | 1 (failed plugins reported: 2) |
| 3 | `connect`, `accept`, memory link pair, incarnations in the handshake, protocol-version handshake | 3a |
| 3 | host kinds, addresses, `route` (`authorize`, `resolve`), relayed holds and calls, re-resolve after a drop | 4a |
| 3 | a resolve completing while its address is still suspended serves nobody (its link refused, the resolve result's `refused`; its rejection no failure, or a new resolve once the suspension was lifted for a holder; the last release alone refuses the link), `RouteHandle.recover`, `suspend`'s answer; §23: a stop asked during a start is that start's stop (the workers keep only route-decided stop state), the rollout recovers; example 82 | after 15 (ERNDL-1293) |
| 3 | IPC and WebSocket links, trusted links, the ack-clocked window per origin (K unacked state messages, pending queues, call window N per origin), relays with flow control per origin (`origin`, `closed`, senders FIFO), heartbeat | 4a |
| 3 | a hold's first `bound` past the window (an origin's first bindings of a turn in one, after the waiting state); every other `bound` and `state` under it (a relay's re-hold marked `hold.rebind`, protocol 5); design §3's four invariants | ERNDL-1477 |
| 3 | call windows by trust (`callWindow`, none announced on trusted links, optional `hello.calls`), relays honouring each upstream window (relayed calls queued per upstream link and origin); the event window per link and origin (`eventWindow`), event tickets, relays forwarding and filtering events without acks of their own | events |
| 3 | timeouts: `closeTimeout`, call drain, `readyTimeout` (C13: two host timeouts) | 2 |
| 3 | provider-side `linger` (C7: kept) | 3b |
| 3 | park deadline (= `readyTimeout`, C13) | 3b |
| 3 | `host.activity` (keep-alive counts) | 4b |
| 3 | `host.root(fn, …)` for code outside objects | 8 |
| 3 | requests that outlive providers: the destination by address, the publication gate, the unbound index, the check against the selected provider only; the start barrier's first outcomes (decision (a)) | 7a |
| 4 | principal type `P`, links stamp principals, principal keys in identity | 3a |
| 4 | revocation (`revokedBy`, `host.revoke`, propagation to children) | 4b |
| 5 | `local` types: params, members, checked arguments (Q15), results unchecked | 1 |
| 5 | version and fingerprint match at acquisition; reserved member names (`then`, `release`, `state`, `retry`) | 1 |
| 5 | `remote` types, identity with principal key, calls checked against the binding | 3a |
| 5 | grantable members and flags (`grantable`, `flags`, `GrantableName`), `allow({ granted })`, builders called only if granted, `forbidden` for a member not granted; variants removed | 15 |
| 5 | ticks replacing grantable members and flags (`ticks`, closures, `TickName`, `GrantedName`, `ticksOf`), `allow({ granted })` naming ticks, the normal form with ticks; `evolve`'s tick edits, `tickMapping`, an older consumer's granted set | ticks (ERNDL-1304) |
| 5 | `accepts` mappings at runtime (old consumers), keyed members per key, `contract_mismatch` | 7b |
| 5 | event members (remote `events`, local `event(schema)`), `EventMember`/`EventSource`/`EventSubscription`, the member check for event members | events |
| 5 | followed state members (`listOf(Row)`, `whileFollowed(schema)`, also given by a tick), `VersionData.followed`, their node in the normal form, the list rule (a plain member reaches no followed source: a `self.list` value or a reference's followed member, at activation and staging) | ERNDL-1242 |
| 6 | lifecycle, one object per identity, lifetime from kind and params (Q-A), factory, activation, ending | 1 |
| 6 | failure causes, backoff per identity, dependency recovery (R18) | 2 |
| 6 | `retryOn` | 8 (first independently living source: registries) |
| 6 | parked attempts (no dependency deadline or backoff, wakes on every change, retry passing on), `FailureCause` `waiting`, `parked_long` and the authoring rules against cycles | 7a |
| 6 | cycle rejection on one host (Q5) | 1 |
| 6 | cycle rejection across hosts (activation chain in hold headers) | 4b |
| 6 | shared store with per-principal views; worker-wide native owners; natives following a relocation | doc (1, 3, 2) |
| 7 | `self.get`, `host.get`, hydrated references, members as watchables, `release` | 1 |
| 7 | per-reference watches (released with their reference) | 1 |
| 7 | `ctx.get` (call-scoped references) | 3a |
| 7 | `ref.state` (tagged), `ref.retry()`, `host.hold`, calls parking, failed references | 3b |
| 7 | getters wait through `waiting`; `host.hold` throws only for invalid params | 7a |
| 7 | a reference's grantable members (optional, there while granted or before it was first live) and `granted` | 15 |
| 7 | `granted` as ticks and the members they give; an older consumer's `granted` read back through the history | ticks (ERNDL-1304) |
| 7 | `state: false` (C8: cut) | - |
| 7 | remote references of one host sharing one wire hold (sharing key per path, seen members, a non-final release cancelling its own calls newest first, the private retry after `too_large/part`, the hold span as shared work; spec `shared-holds/design.md`) | shared holds |
| 7 | optional dependencies as registries | doc (8) |
| 8 | `ctx` with telemetry and signal | 1 |
| 8 | `ctx.principal`, `ctx.incarnation` (R20), `ctx.get` (3a); relayed incarnations (Q13, 4a) | 3a, 4a |
| 8 | `ctx.trace` (C11) | 9 |
| 8 | `ctx.admittedOrigin`: the web origin an entry point admitted a child link from (`accept`'s `admittedOrigin`; the HTTP links endpoint's `request.origin`); the link's, not in the principal or sharing key, not carried by `ctx.get`, never sent | admitted origin (2026-12-14) |
| 8 | a job's `ctx.jobId`, `ctx.state` | 5 |
| 9 | `defineDocument`, singleton and keyed handles, `self.document`, in-memory documents (P2) | 1 |
| 9 | `self.tx`, `tx.draft`, `tx.retire`, drafts revoked (R12), no existence check (R13), lines per object | 1 |
| 9 | `handle.change`/`handle.retire` shorthands (C14: kept) | 1 |
| 9 | `initial()` checked once per definition (R8, D3) | 1 |
| 9 | `persist`, `checkpointWhen` (required for persisted documents), persisted only in local empty-params objects (P3), eviction | 6a |
| 9 | keyed watches (`handle.watch(key, ctx)`), `handle.at(key)`, retirement as a flag (decision "One retirement mechanism") | 6a |
| 9 | versions, `migrate`, schema fingerprints on records | 6a (in-memory migrate on reload: 7b) |
| 9 | `schemaFingerprint(schema, name)`: a schema's normal-form fingerprint, exported for an app's own stored shapes | ERNDL-1379 |
| 9 | ~~facet documents, a served object's transaction spanning its facet's documents~~ (removed: C16 accepted, owner, 2026-10-26) | 1, removed in 6a |
| 9 | rules across owners, reconciling routines | doc (5) |
| 10 | the store: backends, tables, query runner, writes, commit queue, outbox, migrations, export/import | 6a |
| 11 | `Watchable`, watches (Chord's `Watch`), the batch (W1), reentrancy | 1 |
| 11 | `NativeWatchable`, `self.writable` | 8 |
| 11 | Durable's views as sources (`self.follow` over Durable's `observeXXX`) | 6b |
| 11 | live queries (`self.query(table, q, limit)`: run before live, re-run per touching commit, diffed) | after 11 |
| 10 | column sets (`defineColumns`, `exposes`), `exists`, `existsNode`, the one-to-one `join`, conditions as data (`compile`, `whereNode`), the store's reads, the skip test and the probe | 14 |
| 11 | named queries (`queries`, `self.queries`), `self.liveQuery` (arguments that follow a value), `self.count`, `page` | 14 |
| 11 | lists over one named query (`self.list`: the rows through one end, one window per list followed by key, `more`, the end across a reload; pages until ERNDL-1177) | 14 |
| 11 | a followed commit touches only the rows it changed: splices by key and binary search, the commit index's keys and the decoded rows by the splices, a frame of splice ops; one flat copy of the row arrays per list and commit (D61, D70) | 14 (ERNDL-1177) |
| 11 | lists over several named queries merged into one | 14 (carry-over) |
| 11 | demand: follower counts per source passed on through derives, reference members and readers' arguments; the object follows its plain members and the readers no followed member alone reads; readers armed after activation resume or pause a microtask after their followers changed; a paused list has no window (D3); `openWhenValued`; availability as part of a source's state (`none`, a first failure told); object-level demand (holders' follows and older versions' plain members, followed by whichever attempt runs); the owner's own `self.query` pausing; an admission following its decision; nothing for a version without followed members | ERNDL-1242 |
| 11 | the commit index: a commit skip-tests only the reads its writes can concern (buckets by equality, kept keys) | 15 |
| 3 | why a link closed (`chord.links.closed { reason }`), a heartbeat close reported (`link_closed`); a stall leaves no holder live and old | 15 |
| 11 | a reference's named queries made on first use | 15 |
| 11 | a facade: a reference's `queries` member re-exposed (a subset with the owner's schemas, read as the owner's declaration, one read with its direct readers, moves across the owner's and the facade's restarts) | facade (ERNDL-1290) |
| 5, 11 | ordered members (`ordered(Row, { key, order, direction })`, local only, a fingerprint node of their own), `self.ordered` (attached while a list reads it, shared by the screens of one provider object, failures reported once and attached again after follow-over's backoff), lists over a reference's ordered member (a window through one end, ascending top-level splices clipped to it and their rows of a key sending their own diff, anything else whole, `more` at its call, `moreAfter` exact, the kept end across both objects' restarts), `sortedSplices`; a facade re-exposing one and a list over the own source refused | ERNDL-1317 |
| 10 | `bool` index columns (tables, column sets, `evolveTable`'s `index`) | ERNDL-1317 |
| 11 | ordered sources over the owner's values: `self.ordered(attach, { project })`, any values in the order of their projections, typed calls of them, every call applied at once (the array spliced in place or handed anew), projections only for window rows, the first past an end and a search's probes (`chord.ordered.projected`), a throwing `project` failing its lists as a mapping, failures reported on a microtask once the failing call is applied | ERNDL-1381 |
| 11 | an ordered member over a changing input: `self.ordered(over, attach)` over a writable (refused otherwise, also in staging), each new value letting go of the attachment (its calls and late settlement counted no more, detached before the next attach), every list's window started again as a first page of the new input within the same list (requests of the input before dropped, a `more` meanwhile a page of the new rows, one frame), the kept end a position of its input (a token per input: a provider's restart opens a first page, a paused list keeps no read), a `more` reconciling the input first | ERNDL-1399 |
| 10 | cached tables: `self.cache(table, { columns?, indexes?, ordered? })`, `byEq`/`byPrefix` (with `where`, a prefix within `eq` columns) over the row's own cached columns, ordered `byEq` indexes, each mirroring a table index (its SQL read, plan-tested), the load in one queue turn fenced by its attempt's end with ordered entries sorted once, the commit step's key naming, bulk key selection, read-back by key (released on a failure midway), the group's overlay, adoption commit by commit with rows replaced in place when their routing is unchanged, the change feed after every cache of the commit adopted, interning per owner and release, the counters | ERNDL-1354 |
| 10, 5, 6 | a cached table's rows: `rows()` on the owner's handle, a step check's view (through its group's overlay) and a `cached` member's read, every row once, no order stated, no copy | ERNDL-1395 |
| 10, 5 | cached records: `map` from the rows read back (`columns`) to the owner's records, typed by its result, the key, index and `intern` columns kept with the stored values (checked per record), equal records no change; `schema` exact at every depth for a `cached` member; `intern` columns; one-row index entries as a `OneRow`; `opt` columns and `put` by own presence | ERNDL-1380 |
| 5, 6 | step checks (`tx.check((read) => …)`, synchronous by type and at runtime, before the commit's writes, through the group's overlay; a throw refuses the commit, the object stays live); `cached(cachedFacts({ name: { row, key, indexes?, ordered? } }))` members (local only, a fingerprint node of their own with the forms, the owner's own caches checked against the facts' rows, key and declared forms, a reference's read handle with no reads of its own resolved at a check's `read`, typed by the facts, moved by the owner's restart, `unavailable` without a live instance) | ERNDL-1354 |
| 10, 11 | cached tables' units loaded from disk on read (residency), loadable cross-unit indexes, cold ordered ranges: canceled, superseded by the World ([ERNDL-1379 p4: the World: the things layer's in-memory world serving every list](https://linear.app/earendil/issue/ERNDL-1379)) | ERNDL-1355 |
| 11 | queries served from memory (`self.cachedQueries`), tracked reads of caches and memos, a `cached` member read inside them: canceled, superseded by the World ([ERNDL-1379 p4: the World: the things layer's in-memory world serving every list](https://linear.app/earendil/issue/ERNDL-1379)) | ERNDL-1356 |
| 6 | admission with a typed value (`admission`, `admit`, the watch table, staging's rehearsal, no jobs in an admitted object) | 14 |
| 6 | `deny(reason, message?)`: a message as data for the person in the denial's `details.message` | 15 |
| 3 | a route's admission (`RouteOptions.admit`, one decision per principal and address, the fence after a denial, `createWorkers`' `admit`) | 14 |
| 10 | `deleteHostData(address, ctx, { plugin })` | 14 |
| 22 | the failure kind `denied`; binding fences per acknowledgement | 14 |
| 11 | events: the emit counter, the event flush after published state, eligibility per binding, listeners outside the fence, re-exposure, `self.events` | events |
| 12 | `self.derive`, failures per member, lazy when unwatched, `mapShared` | 1 |
| 12 | container-width benchmark (R24) | 9 |
| 13 | `self.open`, close reasons, order, restart patterns (R16) | 2 (restarts on reload: 7b) |
| 14 | `self.on` (W2b), `self.onLive`, `sleep`, `untilAborted` (C4 decided); routines across a restart | 5 (reload: 7b) |
| 15 | `defineJob`, `self.job`, intent/run/finish, state documents, dedupe (Q9), `busy`, `running`, blocked `finish` (C3 decided); persistence, resume, restart limit; `accepts` in use | 5 (persistence: 6b; `accepts` and reload: 7b) |
| 16 | `defineFacet<P>`, facet as declarations only (documents and routines removed in 6a) | 1, 6a |
| 17 | registries: `defineRegistry`, contributions, `compose`, versions (Q8), use-site guards | 8 |
| 17 | registry readers as parked dependencies (`waiting`), `host.registry` waiting, the last good value dropped when a contribution leaves | 7a |
| 18 | `constant(value)`, start data as a core object (`SessionInfo`) | 1 (core facet pattern: 4a) |
| 18 | platform bindings as core objects | doc (8) |
| 19 | `host.references` (presence) | 4b |
| 20 | flows kept by their owner, the `steps` helper, the Questions service | doc (5); deferred decisions #9, #11 |
| 21 | `host.reload`: staging, atomic commit, restarts with old work on old code, removal and re-serving | 7b, restart-only 2026-11-05 |
| 21 | loading plugins (loader D), dev loop; the rollout across hosts is the app's (decision "Slice 7b's open points" (3)) | 7c |
| 21, 23 | `PluginRuntime.runs` (each script's digest and directory); a worker sends what it runs with `ready`, `reloaded`, `reload_failed`; the rollout decides at each worker's turn (a starting worker from its start message) and ships only a set it does not run; a start a rollout recovers loads that rollout's set, later rollouts ship to it once it started; the start timer covers the app's start hook; the crossing of reports and errors exported from `workers/child`; `test/bench/workers-rollout.ts` | after 15 (ERNDL-1296) |
| 22 | message format, header schema, unknown ids, one message per commit per link, consumers apply ops, plugin errors | 3a |
| 22 | relays, size limits per part, compression at the origin, adapted bindings get diffs | 4a (relays), 4b (limits, compression), 7b |
| 22 | trace carriers (R5) | 9 |
| 22 | the `event` message, `ack.events`, both codecs, part limits and compression for event values | events |
| 23 | `useEvents` (`chord/react`), `TuiScope.on` | events |
| 23 | `useLive` (`chord/react`), `TuiScope.live`: a reference read while live, following its `granted` (replace `useVariant` and `TuiScope.variant`) | 15 |
| 23 | workers: a worker's exit published after its link's work ended, its incarnation in `WorkerState`; a route's `opened(incarnation)` (§3) | after 14 (2026-11-15) |
| 27 | event edits (`event`, `addEvent`, `removeEvent`), `accepts.events`, one mapping per emit per older version (`event_mapping_failed`) | events |
| 27 | a replacement's `current`: the object's current methods and state members (`call(args, ctx, current)`), kept by an attempt only when its provider has a replacement | ERNDL-1358 |
| 23 | HTTP (routes, wraps, responses as descriptions, request bodies, plugin sockets), workers; channels and chunked transfers stay owner patterns until a second user | 10 |
| 23 | the app kit: `startServer`, `startWorker`, start-data objects, deny by default, sign-ins (`SignIns`), owner link and token file, device pairing, files (with chunked transfers), export and import per address, plugin roots and "apply changes", optional users, invite and ephemeral-login plugins | 13 |
| 23 | web and TUI: base bundles, registered plugin scripts and the combined file, `WebScripts`/`TuiScripts`, `startPage` with the connection loop and in-place reloads, React bindings, the sandboxed terminal (launcher, sandbox, `TuiScope`), themes (`Themes`, `ThemeChoice`, CSS variables, terminal colours), CSS modules | 11 |
| 21, 23 | a base change answers restart needed: `Plugins.changedBase` naming the files, an apply's sweep reading every tracked file so every save before it counts (D136, D172, D179; per reader, reads bounded, `compare_failed`: D154), the kit's `applyChanges` answering `restartNeeded`, a base that did not build recorded as never built, the start's inventory owning new base files, a base file a plugin uses marking both, roots marked `installed` and their links unwatched (D210), base builds and scans in the base child killed at close, the surfaces' context ended by the kit before the HTTP drain, `WebScripts`/`TuiScripts` v2 with a tagged building state followed by `self.follow`, a plugin's published files encoded once (no live rebuild: decision "A base change answers restart needed") | base changes (ERNDL-1294, 2026-11-29) |
| 21, 23 | the marks' `base` names the changed base files (in order, empty when none), kept from the comparisons events and sweeps start, never a sweep of its own; the same array `changedBase` answers | the changed base files in the marks (ERNDL-1315, 2026-11-30) |
| 21 | a plugin is a folder of a repository: roots of repositories, `chord.plugins` folders or one plugin (top or `src/`), names by folder path, dependencies from the nearest `package.json` installed per install top (npm's workspace rule), install marks from what is installed, builds copying root files with per-file dependency checks, `tops` and `links` (decision "A plugin is a folder of a repository") | ERNDL-1542 |
| 23 | a build memo for test harnesses: `BuildMemo` keeping a base bundle per request for the process's life under the harness's contract (no validation), single flight, `changedInputs()` for an exit check, `webSurface({ memo })` with the conditions resolved once; worker bases by entry and conditions, `createWorkers({ memo })`; only an absolute, normalized entry naming a file whose real path lies under its directories is kept (decision "A build memo for test harnesses") | ERNDL-1586 |
| 21 | every file a build reads is an input: a facet's own or copied file of an extension without a loader of Chord's (`.txt`) read, recorded and loaded with esbuild's default (decision "Every file a build reads is an input") | ERNDL-1586 |
| 24 | Durable integration: `chord(fn, context)` (Q6), a `RegistryReader` over composed registries; the harness object and its model and env registries are p3's (base code, owner, 2026-10-27) | 8 (Chord parts), p3 |
| 24 | `StoreStorage` | 6b |
| 27 | versions table: contracts (L1 done), registries 8, documents 6, jobs 5, link protocol 3a | as listed |
| 7, 22 | a reference's followed member (no value nor last value while unfollowed, no hydration wait unless declared: the row below), the consumer's follow counts per wire hold, `hold.follows` and the `follow` message with numbered follow sets, a `state` entry's `fresh` and a `bound` entry's `follows` echoing them (the fence), relays keeping the latest follows, `PROTOCOL_VERSION` 3 | ERNDL-1242 |
| 7, 11, 22 | a hold's declared follow set (`HoldOptions<C>` `{ follow }`, `FollowedName<C>`, `"all"`): a lease for the reference's life named in its `hold` and counted by its object; in §7's common case the reference hydrated and the provider's `bound` sent only once each member has its first outcome (`FirstOutcomes`, ended at the instance's detach), over a link never live without them; `followMembers` adding names later; example 100 | ERNDL-1476 (drain, rollback, mapping: ERNDL-1490) |
| 6, 7, 22 | a reference that goes away keeps its last state: sync reads of a denied or ended reference answer its last values (every state member of its last grant, read or not) and last grant; a member never valued throws the end's error, one failed on its own (also not granted, for a grant seen live) its failure; acquiring calls (`watch`, `on`, `followMembers`, calls, a member's source) reject on an ended one; a consumer keeps its replicas on a denial; a live derive over an ended dependency computes on its last value | ERNDL-1536 |
| 10, 27 | brands: `Brand<B, N>` and `str<T>()`, `int<T>()`, `num<T>()` over any string or number subtype, with a `default`, types only (the plain schema, JSON and fingerprint), names stacking into sub-brands; a table key keeps each key column's type, comparisons infer from the column alone (a parent, other or plain value refused, a sub-brand passes), `replacePrefix<T>`; example 101 | ERNDL-1537 |
| 27 | a member becoming followed or plain is an evolve edit (a plain version keeps it subscribed and demanded; its holders hydrate once it has a first outcome; a declared follow set is the same promise only in §7's common case) | ERNDL-1242, ERNDL-1476 |
| 29 | telemetry spans, events, metrics, carriers | 9 (cost counters: every slice) |
| 30 | cost guards per hop | every slice |

## Size

About 9-10k source lines in total, as estimated for the layers (owner: fine, on the order of Durable).

## Carry-over

Obligations a slice deliberately left to a later one, under the slice that must do them, with where they came from.
Rules (owner, 2026-10-22): whoever defers something (this session, a subagent, a reviewer) adds it here in the same
change; a slice's spec includes every entry of its section, and its build and review check them off; a done entry is
deleted (the slice's spec and code are the record). Moved here from `carry-over.md` (owner, 2026-10-24).


### Host-keyed data (decision "Documents and table rows can belong to a host"; spec `host-keyed/spec.md` §9)

- **Converting stored string-keyed documents to host keys** needs an explicit one-off store migration (the
  discriminator refuses an implicit one); none is built.
- **Adding a host column to an existing table:** `evolveTable` refuses (a host column has no default); a new base works.
- **Migration on import needs the owner's code on the importing host:** a store without its owner served refuses an
  archive whose table is older or was exported `migrating`.

### Any slice (protocol and checks)

- **Bump `PROTOCOL_VERSION`** for any message or reason change (it is 2 since slice 15, which covers every change
  listed here; slice 3b added `retry`, `loading` and `failed`'s `retryIn`; slice 4a parts, the list `bound`,
  `hello`'s `calls`, `ack`, `ping`, `pong`, `closed`,
  `origin` and the hold's `address`, `principal` and `incarnation`; the reload build `call`'s `old` and the
  `unavailable` reasons `version` and `reload_cycle`; the events build `event`, `ack`'s `events` and an optional
  `hello.calls`; all without a bump: nothing is deployed). (Owner, slice 3b.)
- **The park deadline's per-type override** is not built: a parked call waits the reference's `readyTimeout`. Build
  it only if a real case needs it. (Slice 3b spec.)
- No CBOR; revisit only if benchmarks show encoding as a bottleneck (slice 3a's and 4a's do not). (L2 decisions.)
- **The Durable conversation view's size on re-hold** is a known cost until pi #11327 (windowed view) lands. (Slice 4.)

### Any slice (memory of held objects and hot paths; from the hold-memory pass, 2026-11-25, and the hot-path pass, 2026-11-26)

- **A decision with references keeps a signal depending on its context's** (`AbortSignal.any`, 1.2 KiB with its one
  listener, `Decision.#followUntilAborted`), only to end its follows at the place of an abort's dispatch they always
  ended at: after the listeners of the context's own signal, ahead of the signals made from it later (an opener's, a
  resolver's). Both orders are observable (`test/host/admission.test.ts` "whose opener timed out…",
  `test/host/route-admission.test.ts` "is still told of a reference that fails in a listener…"). Decide the rule (an
  attempt's follows end before its abort is dispatched, say) and the owner can end them with one call, for nothing.
- **A reference is an object in dictionary mode.** Its `state`, its `granted` and each grantable member are own
  accessors (`Object.defineProperty`), which V8 keeps in a dictionary (256 B and about 130 B per accessor, for every
  `self.get`, `host.get` and hold). Accessors on a prototype per contract version would be fast properties, but they
  are no own properties then (`Object.keys`, a spread); decide whether that may change.
- **An activation's steps are async functions** (`#activate`, `#runAdmission`, `#ownSteps`, `#decide`, `settle` and
  others: 0.3 to 1.2 KiB each). Running the ones whose common path never awaits as plain functions saved about 3 KiB
  of garbage per hold and per rebuild, with the turns kept; taken out again as too brittle (owner, 2026-11-26).
- **A list's window keeps the backend's rows** (`store/window.ts`): node:sqlite returns a row as an object in
  dictionary mode, about 240 B more per row of two columns than an array of its values. Keeping the values, with one
  column list per statement as a live query's `DecodedRows` does, costs about 11 µs per 50 rows run. Undecided trade
  (`test/bench/list-heap.ts`).
- **node:sqlite's `setReturnArrays`** in the backend: a select of 100 rows 43 → 30 µs in a micro-bench and no
  dictionary rows at the source, but every row access of the store changes.
- **`Binding.followInstance`** hands each reader of a named query a release closure (about 40 B per live query); a
  token instead needs `ReferenceQuery.follow` to return something else.
- **Composite keys are identified by a JSON text per row** (`identity` in `store/read.ts`; made once per fetched row
  for the read and its decoding). Nested maps by column were built and taken out: more memory where the first key
  columns differ (8-column keys 2,621 against 363 B per row), another equality (bigint) and other set sizes. A design
  that beats the text for every key shape: choose per kept set (nested maps only where one first value covers many
  rows), normalize values to JSON's equality first (non-finite numbers to null, bigint refused), keep `Set`'s API.
- **A remote object stringifies its params per hold** (`remote/remote-object.ts`): about 100 B less per reference on
  the client; a re-hold (after a reconnect, or a route admitting it again on the same link) pays the text again (a
  32 KB param: 91 against 31 µs per re-hold). Keeping the text is 50 B per reference.
- **The commit index has no recorded trace:** the reviews compared candidates, their order, the lookup SQL and the
  skip, probe and run counts of seeded random worlds against the code before the pass. Kept as a fixture (recorded
  once, replayed by a test, re-recorded on purpose), later changes of the index would be checked the same way.
- **Decoded lists of 2 to 17 items have `push`'s capacity** (`link/binary.ts`: a decoded `bound` of two grants 314
  against 192 B per hold, transient). Exact-size lists cost the decode 142 → 219 ns per message.
- **A served hold placed again walks its params' text** when it is longer than a third of a link limit (`within` in
  `link/part.ts`; the base read the kept bytes' length): 1 MiB of params under 2 MiB limits 13.2 against 3.1 ms per
  republish. A kept byte length per served hold would end it.
- **A long text encoded where no native UTF-8 count exists** (a browser: no `Buffer`; `Writer` in `link/binary.ts`)
  reserves the rest of a text that did not fit at three bytes a unit and copies the frame right-sized: a text of 1 Mi
  two-byte units 5.77 MB of buffers and 1,437 µs against 3.16 MB and 744 µs before the pass. On Node the rest is
  counted exactly.
- **The encoder sizes a frame past its kept buffer from the message** (`partsLength` in `link/binary.ts`: parts and
  their prefixes exactly, a failure by a flat 72 B, an event by 24 B, a text by its units and, once one fell short,
  every text at its UTF-8). Of 51 frame shapes the review measured against the code before the pass (Node, medians)
  none is above it in both buffers and time; above it in one: failures whose errors are long (1.06 to 1.39 times
  the buffers, at 0.3 to 1.0 times the time), events with small ids and stamps (1.44 to 1.55 times the buffers, at a
  sixth of the time), one megabyte text that is not ASCII (the same buffers, 1.09 to 1.25 times the time: the
  native count of its bytes). The estimate runs for every message: about 0.3 KiB of garbage per rebuilt object in
  `hot-paths.ts` (its loops over holds and members); indexed loops would end that.
- **Small items** (30 to 60 B each): an open query's compiled-plan wrapper, a given query's argument wrapper, a read
  plan's equality entries; a consumer's `#move` batch closure and list copy (about 0.3 KiB of garbage per move).

### Any slice (lifetimes)

- **An ended attempt kept by plugin code keeps its object's past** (found in the events build, pre-existing): code that
  keeps a factory's `self` (or a handle reaching it: a source, a writable) after its attempt ended keeps the attempt,
  its object and what they reach, among them a provider side its link retired. Reproduced at the commit before the
  events build (`8a88d13ba`): a remote type whose factory pushes `self` into an array of the test, served over
  `rawLinked`; the raw peer holds it, gets `bound` and releases it; `expectCollected` over
  `instancesOf(ProviderSide, "message")` fails while the array holds the `self`, and passes without it. Not covered by
  any test: the events GC tests clear what they keep of an attempt before collecting (`test/remote/provider.test.ts`,
  "retire a provider side's record only once its event tickets drained"). Whether an ended attempt should cut what it
  reaches (its object, its links' records) is undecided. (Events build reviews.)

### Cached tables: the access model's next Chord items (ERNDL-1354's design)

- **Residency** ([ERNDL-1355 Chord: cached tables (residency)](https://linear.app/earendil/issue/ERNDL-1355)): canceled,
  superseded by the World ([ERNDL-1379 p4: the World: the things layer's in-memory world serving every
  list](https://linear.app/earendil/issue/ERNDL-1379)). It was: a cache's units load from disk on read and may leave
  memory; a cross-unit index loads by its SQL read (`statement`); a read of an index neither loaded nor whole is
  pending, never short. Every cache stays resident whole.
- **Queries served from memory** ([ERNDL-1356 Chord: queries served from
  memory](https://linear.app/earendil/issue/ERNDL-1356)): canceled, superseded by the World ([ERNDL-1379 p4: the World:
  the things layer's in-memory world serving every list](https://linear.app/earendil/issue/ERNDL-1379)). It was:
  `self.cachedQueries` over cached tables, following the change feed (`TableCache.subscribe`) in the commit's
  publication; reads of a `cached` member inside its functions and memos (today only a step check's `read` reads one).

### Later: follows (when a case needs it)

- **A declared follow set during a drain, a rollback or through a version mapping:** such a hold binds as without a
  follow set, its declared members coming by their own start (on the object's host the reference live at once, over a
  link `loading` until each replica's first outcome). Waiting for them there too needs demand per (holder version,
  member) reaching draining and successor attempts, with §27's implied members under the same holes. (ERNDL-1490,
  starting from ERNDL-1476's round-7 head named there, its round-7 cases as its spec.)

- **`self.follow(over, attach)` over a JSON watchable** (a reference's member, a document, a derive): only registry
  values and writables are taken, compared by identity; a JSON source changes by ops, so a new value is no new
  runtime to attach to without a comparison the case decides. (ERNDL-1191.)
- **A held attachment's retirement folds into its replacement:** calls a new attachment made before it resolved are
  given as one `[["r", newest]]` with `retired` false; a retirement among them is not carried on. Durable's views
  over a changing source (the conversation) do not retire. (ERNDL-1191.)

### Workers: what the exit order left (decision "A worker's exit is published after its link's work ended")

- **A call an exited worker made that the server relayed** to another host is cancelled there when the cancel
  arrives: its transaction on that host may commit after the server published the exit. Waiting for it needs the
  other host's answer; build it when a case reports through a relay.
- **p2 keeps its hand-written generation checks** (its principal's `generation`, the checks in its report methods)
  until it is ported: it passes `store` to `createWorkers` now, so they are redundant, not wrong.
- **`useLive`'s snapshot** (the reference's `granted`, so two `live` states with different grants differ to React) is
  tested through the page (a grant change while mounted), not with a forced coalesced render.

### Process locks

- **Remove the legacy check** in the release after the one that ships kernel locks (decision "Process locks are
  kernel locks on macOS and the BSDs"): in `src/node/workers/lock.ts` the `legacy` field of the flock address,
  `legacySocket`, `LEGACY_NOBODY`, `legacyGone`, `releasing` and their call in `processLock`; in
  `test/node/workers/lock.test.ts` the describe "the previous release's holders"; the fixture
  `test/node/fixtures/workers/legacy-holder.ts`; the CHANGELOG's line on it stays.

### Later: reload (when a case needs it)

- **`rebuild` of tables** (key and column-type changes): `evolveTable` has no edit for them; build one only when a
  real case needs it. (Slice 6a's second spec review; out of slice 7b's scope, `slice-7b.md` §12.)

- **Content-compared plugin marks:** a plugin's `dirty` mark stays latched until the plugin is applied (a rewrite with
  the same bytes, or a change and its revert, dirties it); compare a plugin's files with the bytes its last applied
  build read (`BuiltFacet.inputs` already holds their hashes), as `base` now does. (p3 step 0a,
  `apps/p3/docs/step-0a/book.md`.)

### Slice 14: what its two parts left (spec `slice-14.md`; the builds' reports, 2026-11-15)

Not built yet:

- **Lists over several sources** (§4 "Sources"; a third of the list tests; §9 item 3's merged list). The owner
  allowed it to wait; until then a sparse person's drivers are separate reads (`test/bench/slice-14.ts` measures
  them so).
- Examples `73-sidebar.ts`, `74-access.ts` and `75-reload.ts` (§9 items 1, 7, 9, 10, 11); the page, server and
  worker reload suite's cases of tests 17 to 22 (the kernel-level reload tests exist: named queries, column sets and
  lists in `test/host/query-reader.test.ts`, `named-query.test.ts` and `list.test.ts` (`tiling.test.ts` went with ERNDL-1177: `list-model.test.ts`, `list-cost.test.ts`); admission
  and route admission in `test/host/admission.test.ts` and `route-admission.test.ts`); a list's re-hold within
  `linger` over a link (§9 item 8); "a server restart with a new `admit` uses it" (test 21's integration case).

Left by the second part (admission, route admission, `deleteHostData({ plugin })`; built 2026-11-15):

- **A failed admitted object follows a denial and another allowed value, nothing else:** a source that fails
  while the object is failed changes nothing, and an object whose admission itself broke (a value that is no
  decision, an `admit` that threw) follows nothing until `ref.retry()` or a reload.
- **An ended admission source** (revoked, its host closed) breaks the attempt as an ended dependency does
  (`broken`, design §6), not `failed { waiting }` as §2.2's table words it; it never comes back, so nothing would
  wake a waiting attempt. Tested through the dependency check, not by an admission test of its own.
- **`AdmitSelf` has no type parameter** (the spec writes `AdmitSelf<P>`): nothing of it depends on the principal
  type.
- **Two persons cannot widen a read by params** (§10 test 13) is still not written: it wants the worked example's
  `PersonAccess` (the condition from the admission's sources), which is p3's.
- Bump `PROTOCOL_VERSION` for `denied` with p3's first release. Done: it is 2 since slice 15.

Left by the first part itself:

- **A list's end is kept by its object** (`ChordObject.listMemory`), not in an in-memory document as §4
  says: the same life (across attempts, gone with the object), no document machinery in a read's adoption.
- **Test files:** `store/read.ts`, `store/ranged.ts`, `store/open-query.ts` and `store/page.ts` have no test file of their own; they
  are tested in `test/store/reads.test.ts`, `test/store/skip.test.ts` and `test/store/read-plan.test.ts`.
  `host/query-reader.ts` is tested through live queries and lists (`test/host/query-reader.test.ts`,
  `list.test.ts`, `named-query.test.ts`); `state/framed.ts` and `host/read-declarations.ts` have their own since
  (`test/state/framed.test.ts`, `test/host/read-declarations.test.ts`).
- **`self.count` has no opt-in** (round 4's decision: the `counts` list is dropped; `slice-14.md` §3.1). Any reader
  may count any named query; the guide says what to count.
- **A reader's arguments from a followed source or a native** are not available when it opens: readers open before
  the natives (a waiting attempt holds none), so their argument derives read references, registries, writables and
  earlier reads only; one that reads something else fails the attempt `broken` with that rule. The case: a list
  whose arguments come from `self.follow`.
- **A removed provider's readers keep its named query** (its mapping, so its code) with their last rows until they
  end or the provider is served again: a run a commit made before the removal may still need decoding. A restarted
  provider's old queries are collected once its readers read the successor's (tested).
- **An `exists` inside a condition passed as data** (`compile`, then `whereNode` or `existsNode`) carries no column
  types: its operands are checked against the table bound now, not against the set the condition was written for
  (a typed `exists(Set, …)` is). Conditions are built by server code; a node has no types to carry.
- **`store/reads.ts` holds three things** (the index of reads, the set bindings with held tables and their
  watchers, `ReadRefresh`): to split into `reads.ts`, `set-bindings.ts` and `read-refresh.ts` with the next change
  there. Not done in code review round 2: `store.reads` is the name the reviews' reproductions use.
- **Small leftovers of code review round 1:** `QueryPage` (contracts) and `Page` (store) are one shape with two
  names; a list's method is `more` beside the values `more` and `moreAfter`, as the spec has it.
- **A shared read holds its subscribers strongly** (`store/shared-read.ts`; ERNDL-1176, Opus's explainer check): a
  reader leaves it only through its attempt's end (`detach`), its failure or another read; an object dropped without
  its attempt ending would stay subscribed. Every way an object ends today detaches (tested: release, failure, reload,
  a subscriber leaving while a frame is delivered). Weak subscriptions only if a case drops objects without ending them.
- **A list's window is not shared between lists** (decisions "Identical live reads share one source" and "A list is
  its query's rows through one end"; ERNDL-1176, ERNDL-1177): live queries and counts share one read per (provider
  instance, query, arguments, shape); two lists of one query with equal arguments are still two windows. Next (D6's
  second step): one window per target (provider instance, query, arguments) through the deepest reader's end, each
  reader an end and its own `more`, a new reader its own first page. (A window followed by key changes only its
  changed rows since D61: splices, kept keys by key, frames of the splices' ops.)
- **An object's own named query is known by its name** (ERNDL-1177 rounds 4 and 5): a list keeps its end by the path
  its reader got its query through (provider, reference member, name); a query its own object reads has no member,
  so two of one name in one object (two `self.queries` calls) share an end. The case: such a pair read by lists.
- **A failed migration's held reads** keep their rows and stay held; §5 asks for `failed unavailable` ("table X is
  not ready") with the rows as last values. The case: a screen that must say why it is stale.
- **Staging knows a recorded handle as a table, a named query of the object, or anything else.** A table given to
  a reader and a named query given to `self.query` are refused in staging; a reader given a reference's member
  that is no named query (a state member, a method) is found at activation, when the reference is bound: the
  recorded reference does not carry its contract's member kinds. The case: a wrong member name in a reload that
  should keep the old code.
- **`evolve` and `accepts` edits for named queries and ordered members** ([ERNDL-1318 Chord: evolve and accepts
  edits for ordered and queries members](https://linear.app/earendil/issue/ERNDL-1318); ordered members since
  ERNDL-1317, D232 6b): the first released contract with a `queries` or ordered member that changes. Both are carried
  over unchanged by `evolve` today; nothing depends on the edits (p4's ordered sources change in place until its first
  deploy). For an ordered member, an older consumer's list would read rows mapped to its version, in its order. With
  them, a facade's re-exposed member (ERNDL-1290) resolves only the names its current contract lists: an older
  consumer's names would have to be checked there (`Attempt.queryMember`), and its member check compare the source's
  schemas at the consumer's version.
- **A partner's row type in `map`** is `{ [column: string]: unknown }`: typed from the joined set when a second
  user asks.
- `self.list`'s carry-over of the spec's §12 (opening at a given position, the spec's "bookmark", `more` towards the
  start, a live `moreAfter` (settled for lists over an ordered source since ERNDL-1317: exact there; still the SQL
  list's), sources that follow a value, offsets), a probe for counts, an in-memory evaluator before the probe, a left
  join, aggregates, `matches`.

### Later: live queries (when a case needs it)

- **Maintaining a page from the written rows** (decision "Live queries over an object's own tables"; slice 14): an
  ordered, limited result kept from row-level changes in memory instead of running the read again. Slice 14 built
  the skip test (a commit that cannot change a read does not run it); a read it cannot rule out still runs whole.
  The case: §9's "a touch of a session every open list shows", if judged too high.

### After slice 11

- **Small examples** (owner, 2026-10-30: the 7c examples are complete but complex): once HTTP, workers, web and TUI
  exist, a pass of small, easy-to-read examples, each showing one thing a plugin author or app does.

### When v2 goes upstream

- `mapShared` lives in `src/state/derive.ts` and moves into Delta. (L2 decisions.)
- `withLinkedAbortSignal` lives in `src/host/ctx.ts` and moves next to `withAbortSignal` in `src/context` (pi
  first): a call's context linked to long-lived abort signals until the call settles, instead of `AbortSignal.any`,
  which keeps cleanup entries per call while its sources live before Node 24.16.0 (nodejs/node#62367). (Slice 4a.)

### The sync layer (not a slice; when Radius sync is built)

- Upload, acknowledgement and `store.outbox.trim`, epochs, pull-back, the split (S5, S7); a store opened with an
  outbox (decision "The outbox is optional, internal and versioned") starts its sync from an archive.
- Snapshot reads for large exports on a second SQLite connection (S4), if exports get large.

### A selection of plugins, its next step (ERNDL-1839)

- **`applyOnly(which, steps, ctx)`**: `apply` for the plugins whose names `which` takes, on `apply`'s queue, other
  edits staying pending; `ObservedPlugins.applyOnly` in p4. Its tests include the membership case through `applyOnly`
  (a failed removal, then on, then an unrelated scoped apply, then `applyOnly` of the plugin). (Design §3, §5.)
- **Example `test/examples/103-plugin-selection.ts`**: a plugin turned off, a required one failing `load`, a scoped
  apply switching plugins while another's edit stays pending. (Design §5.)

### Outside the slices

- The playground's runtime tests fail on a stale `node_modules` copy of chord 1.3.0; relink with
  `npm install --ignore-scripts` when the playground is used again. (Frozen-kernel move.)
