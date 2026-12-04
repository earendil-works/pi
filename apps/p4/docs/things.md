# The things layer

For changing the things plugin itself (`apps/p4/plugins/things/`): its store, its World, its admissions, its lists
and the page's data side. Writing a kind on top of it is [plugins.md](plugins.md); the decided target is
`reference/target-api.md` (sections below). Every file starts with a comment saying what it is for: read the heads
first, then the file you change, whole.

## What runs where

**The model.** A *workspace* is a line in the tree under Pi; a *thing* is linked in one or more workspaces and shows
below unless hidden; *parties* (Everyone here, Agents, a person, a group, one session's agent) are put in workspaces;
*tick rows* (one tick, party and source, given or withheld) sit on a thing or on the workspace itself. An *answer* is
what one caller gets for one thing in one workspace: its ticks with their closure, the kind and contract version they
were read at, the nearest link's depth, the name (`Answer`, `contract.server.ts`). Everything below computes answers
and lists from these rows.

**One store, one writer.** `ThingsStore` (`store.ts`, server) owns every table (`tables.ts`; people in `people.ts`)
and is their only writer. Other plugins' server code uses `Things` and `People` (`things-object.ts`); pages and agents
use `Workspace` (`workspace-object.ts`), `Group`, `Person` and the list objects. Every write goes through the store's
`write`:

```ts
// store.ts: a caller-checked write
link: ({ caller, ...args }, ctx) =>
  write((tx) => tree.link(tx, args), ctx,
    guarded(caller, (c) => linkCheck(args, c), (asks) => linkRefusal(asks.reads, treeKinds, args))),
```

1. `checks.put` registers a `tx.check`: in the commit step, over the caches as the commit finds them, the caller's
   permission first (none for server code), then the structure.
2. The body only stages rows (`tree.ts`, `ticks.ts`, `people.ts`, `archive.ts`, `invites.ts`) and reports removals
   in `Changes`.
3. In the same commit: `cleanup.settle` (the persons a removed source made), then the persisted jobs:
   `things.retire` per removed thing (`lifecycle.ts`), `things.remove` per cut workspace (`removal.ts`, which starts
   `things.gone` per cleared one), sign-outs (`sign-outs.ts`).
4. Chord adopts the commit into the caches; `self.subscribeCommit` runs `World.apply` inside the commit's
   publication, so every frame the commit causes goes out before the write answers.
5. After the commit: the archived folds it changed are read again; pending `made` hooks of removed things abort.

Server-only writes (`setTicks`, `removeWorkspace`) have no check: the body holds the store's line through the commit,
so a refusal thrown there is decided at its turn too.

**Making** (`make.ts`): the kind and its hooks are looked up once (the make keeps that registration); the input is
checked; a wire caller's kind is checked against `makes` before anything is written; each part with `making` is
written down first (`things.making`, `pending-makes.ts`). One commit then writes every part and starts `things.made`
per `made` hook, checked for: `makes` still offering the kind, every part's registration unchanged, the tree's rules,
and the workspace kind's `requires` (`requires.ts`). A refusal or a `making` throw runs `deleted` for every part whose
`making` started. `makes.ts` computes offers from `@make:` rows and the make catalog; `one.ts` makes a kind's `one`
thing in Pi through the same path.

**Archive and removal.** An archive (`archive.ts`) stamps one `archivedAt` on every live row of a subtree in one
commit. The caches keep only rows with `archivedAt` 0, so the subtree leaves the World in that commit; a restore
brings back exactly what that archive took. A removal cuts the top line in one commit (the subtree gives nothing from
then on), then `things.remove` clears it one workspace per background commit.

**The World** (`world.ts`, one per store attempt, owned by the store object):

| Part | Files | What it does |
| --- | --- | --- |
| Caches | `caches.ts` | Chord cached tables of every table the rules read, live rows only, with the rules' and lists' indexes |
| Rules | `rules.ts` (pure), `entries.ts`, `access-rules.ts` | A workspace's access (rules 1–3), whom a caller counts as (4), their answer (5). Two readers: the World over adopted caches with its memos; a write's check over the step's reads (`stepAccess`, a memo for that check only) |
| Memos | `world.ts` (`#accessOf`, `#keeps`) | A workspace's access is memoized only where asked again: it has children, or something watches it. Memory follows containers and watchers, never leaves |
| Answer watchers | `world.ts` `attach`, `admission.ts` | `Gives { workspace, caller }`; every kind's admission reads its caller's answer there |
| Group views | `world.ts` `attachGroup` | `GroupAccess` filed by where it looked and the keys that can change it |
| Computed lists | `world-rows.ts`, `list-rows.ts`, `picker.ts`, `who-may-lines.ts` | Whole lists (things, managed, linkable, people, picker, Who may) as `RowsSource`; `Locate` and Who may's head as `ValueSource`. Asked again whole when access may have changed, patched by key when only a shown field or label changed |
| Open views | `world-views.ts`, `world-view.ts`, `selection-spec.ts` | Selections, `Workspace.children`, descendants: one sorted array of cached records per spec and frame, shared, settled per commit |
| Presence paths | `presence-paths.ts`, `list-watches.ts` | Each asker's workspaces on a path to presence: inert admission and children read it |
| Lines | `line-infos.ts` | `Workspace.info` per held workspace |
| Archived folds | `archived-lists.ts` | Read from the store (three statements), only while open |
| Locate | `located.ts`, `locate.ts` | Path rows plus the target's row, O(depth); one identical `denied` for every case no list shows |
| Facts, marks | `row-facts.ts`, `summaries.ts`, `marks.ts`, `my-marks.ts`, `kind-forms.ts` | `touchedAt`, `attention`, summaries (cached columns) and marks (one table) |

`apply` collects what the commit changed (`Pending`: workspaces whose access rows changed, renamed and shown things,
persons, parties, labels, presence), drops memos at and below changed workspaces, asks the watchers and lists at
watched workspaces at and below them (`FiledBelow`, by key), patches by key what only changed a shown field, then
settles the open views.

**Admission** (`admission.ts`): the server gets every tick while the thing's row exists; anyone else their answer
from `Gives`, else `notGiven`, or `catchingUp` while the answer was read at another contract version (a reload).
`thing-server.ts` serves a kind's object with it and its `accepts` (`interface-accepts.ts` composes an interface's).
`Workspace` admits present, inert (`OnPath`) or denied.

**The page's data side** (browser, through `/v1/web`; rendering is [page.md](page.md)'s):

| Part | Files |
| --- | --- |
| List hooks (`WholeHold`, `PagedHold`), `useLocate`, `useSelection` | `lists-page.ts`; rows and orders `lists.ts`; server side `list-objects.ts` |
| `useThing`, `useWorkspace`, `thingPage`, `workspacePage` | `thing-page.ts`, `kinds-view.ts` |
| What an address shows (path rows from `Locate`), Not available | `page-view.ts`, `path-rows.ts` |
| `useViewHost().openTarget` | `view-host.ts` |
| Which view opens; which app draws; Home's default | `view-order.ts`, `use-view-order.ts`, `views.ts`; `app-order.ts`, `apps.ts`, `default-app.ts` |
| Hosted views, route pieces, page-lifetime holds | `hosted-view.tsx`, `hosted-route.ts`, `page-holds.ts` |

## Which file for which change

| Change | Start in | Then |
| --- | --- | --- |
| A new field a list row shows | `tables.ts` (column; index if a query reads it) | `caches.ts` columns, the writer (`tree.ts`), `showsOtherwise` in `world.ts`, `lists.ts` row schema, `list-rows.ts` `thingRow` |
| Who gets what | `rules.ts` | `test/reference.ts` (the dumb model), `world.test.ts` (differential), `rules.test.ts` |
| A caller-checked write | `checks.ts` (permission), the writer's refusal function | `store.ts`, `contract.server.ts`, `workspace-object.ts` (method under its tick) |
| A whole list | `lists.ts` (contract, row, order) | `list-rows.ts` (rows whole and by key), `rowsSpecOf`, `list-objects.ts`, `lists-page.ts` |
| A Selection feature | `selection-spec.ts` | `world-views.ts` (routing), `world-view.ts` (order, settle) |
| Making | `make.ts` | `pending-makes.ts`, `requires.ts`, `hooks.ts`, `makes.ts` |
| Archive, removal, delete hooks | `archive.ts`, `removal.ts`, `lifecycle.ts` | `cleanup.ts`, `archived-lists.ts`, `jobs.ts` |
| Inert ancestors, children | `presence-paths.ts` | `list-watches.ts`, `workspace-object.ts` |
| Kinds and versions | `kind.ts`, `declaration.ts`, `interface.ts` | `lookup.ts`, `entries.ts` (old rows via `tickMapping`), `kind-forms.ts` |
| Which view or app opens | `view-order.ts`, `app-order.ts` (pure) | `use-view-order.ts`, `page-view.ts` |

Test helpers (`test/`): `world.ts` (the plugin on a SQLite file, counted work, `reload`, `rows`), `world-probe.ts` (the
World alone; a fresh World is the oracle of a view's upkeep), `reference.ts`, `kind-server.ts`, `plans.ts`,
`page-world.ts`, `mutations.ts`.

## Rules

- **A permission and its write are one decision:** the check runs in the commit step, never as an await before the
  transaction.
- **Permission before structure; no existence oracle.** A refused caller gets the same refusal whether the target
  exists or not; reads that answer callers (`Locate`, admissions, lists) give one identical `denied` for missing,
  hidden and not let in.
- **The caches feed the World.** No write tells it anything by hand: a fact the World needs is a cached column, and
  `apply` routes its changes.
- **Nothing walks what a change can't reach:** watchers by key (`#viewsAt`, `#listsAt`, `FiledBelow`, cache indexes);
  memos for containers and watched workspaces only.
- **Unchanged keeps its identity** (`sameAnswer`, `sortedSplices`): Chord compares by identity first and sends
  nothing. Compare field by field, never by serializing.
- **Registries are read now, never across an await** (`deleteOf`, `madeOf`). A make keeps the registration it started
  with and is refused if it changed. The World sees one kinds snapshot (`installKinds`); `kindsChanged` drops every
  memo and asks everything.
- **Effects after a commit are persisted jobs started in it,** safe to repeat, retried with backoff.
- **Archived rows are not the World's.** Only archive, restore and removal write them; folds read them on disk.
- **Hidden names:** a row names where it comes from by a workspace id on the reader's own path; agents are named
  only for people present in their session (`labels.ts`).
- **Tables change in place at version 1** until the first lasting deploy; after it, a new version, a migration, a test.
- **A rules change updates `test/reference.ts`** and passes the differential run; each rule added gets a case in
  `test/mutations.ts`.

## Latency and cost

The World counts its work through the context's telemetry; tests assert it with `w.count(name)`:

| Counter | Counts |
| --- | --- |
| `things.world.attaches` | watchers, group views, lists attached |
| `things.world.asks` / `renames` | answer watchers asked again / patched for a rename |
| `things.world.computes` | workspace access computed (memo misses) |
| `things.world.makes` | `makes` computed |
| `things.world.lists` / `patches` | computed lists asked again whole / patched by key |
| `things.world.group_asks`, `paths`, `archived` | group views asked, presence paths built, archived folds read |
| `things.picker.reads` | person, group and session lines a picker read |
| `things.world.apply` (histogram) | the World's time inside each commit |

Open views count their comparisons (`View.counts`). Pin the number per common action: a write deciding no access asks
nothing, a rename patches only the lists showing the thing, an unrelated workspace's commit asks no list. Models:
`world.test.ts`, `list-objects.test.ts` ("a commit recomputes only the lists of the workspaces it reaches"),
`group-object.test.ts` ("what a group view costs").

- `apply` runs inside the commit, on the store's queue: its time delays every later write. Archiving the proof's
  largest project takes 3.3 s, of which the World's part is under 8 ms.
- A check walks the target's path only (five keyed reads per ancestor), never what is below.
- Whole lists are small by design. What grows without bound is paged and read now (Selections, the archived fold,
  the agents picker).
- Every named query has a plan test (`test/plans.ts`, `plans.test.ts`): its index, no temporary B-tree, also after a
  bookmark.
- Benches (`bench/things.ts`, `lists.ts`, `archive.ts`) must compile; only the daily run runs them.

## Footguns

**A check reading the adopted caches** misses the earlier steps of its group.

```ts
// wrong: inside tx.check
allowed: () => caches.links.get({ workspace, thing }) !== undefined,
// right: through the step's reads
allowed: (asks) => asks.reads.links.get({ workspace, thing }) !== undefined,
```

**Asking before the transaction:** the answer can change during the await.

```ts
// wrong
if (world.answerNow(workspace, workspace, caller)?.ticks.includes("link")) await write((tx) => tree.link(tx, args), ctx);
// right: decided at the commit
write((tx) => tree.link(tx, args), ctx, guarded(caller, (c) => linkCheck(args, c), (asks) => linkRefusal(...)));
```

**Refusing in a checked write's body** tells a refused caller what exists.

```ts
// wrong: in the body
if ((await tx.get(t.things, { thing })) === undefined) throw invalid("args", "no thing");
// right: a refusal function the check runs after the permission (tree.ts)
export function linkRefusal(c: Reads, kinds: TreeKinds, { workspace, thing }: LinkArgs): void {
	if (c.things.get({ thing }) === undefined) throw invalid("args", `things: no thing ${thing}`);
```

**Writing from `apply`:** `self.tx` inside a commit's publication rejects `invalid/reentrant`.

```ts
// wrong, in World.apply
void readArchived(source);
// right: after the batch (world.ts #askArchived), or after the write's commit (archivedChanged)
queueMicrotask(() => void this.#reread(list));
```

**A new shown field the lists never patch.** In `tables.ts` and `caches.ts` but not in `showsOtherwise`, so open
lists keep the old row.

```ts
// right: world.ts compares every field a row shows (here a new `renamedAt`)
before.name !== after.name || before.view !== after.view || before.linkCount !== after.linkCount ||
  before.fixed !== after.fixed || before.renamedAt !== after.renamedAt
```

A line field that decides access belongs in `decidesAccess` the same way, or memos below keep the old access.

**Memoizing every workspace:** `this.#memos.set(id, computed)` without `#keeps(id)` holds every session nobody
watches.

**A fresh object for an unchanged value:** `{ ...answer }` per ask sends a frame to every holder. Keep `last[thing]`
when `sameAnswer` holds; return `view.last` when nothing differs.

**A cache entry kept across turns:** `index(...).get(...)` is the live entry; call `get` again after an await.

**`rows()` in a check or `apply`:** it walks every row, in a check while holding the commit queue. Use `get`,
indexes and `#watchedUnder(changed)`.

**A hook kept across an await** (`const { deleted } = hooks.value.get(kind)!.value; await x; ...`) may call a
contribution that ended. Look it up at each call.

**A growing list held whole:** the agents picker or the archived fold as a `RowsSource` scales with a team's sessions.
Page it and read it now (`agentsPage`).

## Reference code

At origin/main, under `apps/p4/plugins/things/`. To understand and debug the layer, and as models:

| What | Where |
| --- | --- |
| The write path: transaction, check, World, effects | `store.ts:293-346`; guarded methods `store.ts:449-469`, `506-529` |
| Named queries, each stating its index | `store.ts:752-1003` |
| Keyed reads with no cap; registry read at each call | `store.ts:634-684`, `692-728` |
| `tx.check` with a per-check memo; O(depth) permissions | `checks.ts:46-91`, `160-220` |
| One rule set, two readers | `access-rules.ts:1-8`, `143-536`; `stepAccess`, `computeAccess` `542-585`; `offers` `222-257` |
| Cached tables: `where`, indexes, ordered; the step's view | `caches.ts:25-116`, `149-180` |
| Refusals at the write's turn; one-commit link, unlink, move | `tree.ts:654-747`, `620-642`, `295-369` |
| How the World works | `world.ts:1-27` (head); identity reuse `1170-1195`; memos `954-971`, `1222-1248`; rename by key `1003-1036` |
| A view's settle by cost; comparisons without allocation | `world-view.ts:1-28`, `468-563`, `971-1044` |
| Splices and patch by key | `world-rows.ts:95-318` |
| The admission; `Gives` through a registry | `admission.ts:45-112`, `118-141`; `contract.server.ts:687-812` |
| `givesTo`, `abortWhenLost` | `contract.server.ts:640-680` |
| Hook types | `hooks.ts:68-120` |
| Page holds: `useThing`, `useThingHold`, `thingPage`, `useThings`, paged lists | `thing-page.ts:151-350`; `lists-page.ts:83-92`, `164-186`, `243-251` |

Read but don't model on: `serveStore` as a whole (a 500-line composition root), the `World` class as a whole
(several concepts in one file), `World.apply`, `#askLists`, `Views.apply`.

## Don't copy

- Party keys built by hand (`world-views.ts:641`, `643`, `773`): use `partyKey()`, the one writer of that text.
- `startsWith("thing/")` (`world-views.ts:581`): use `namesParty()`.
- The `Op` type extracted twice by type gymnastics (`world.ts:129`, `world-rows.ts:229`): use `OrderedValueOp`.
- Casts with no why (`admission.ts:128`, `138`).
- `Who` read with `!` (`access-rules.ts:92-112`): make it a union tagged by asker kind.
- Issue history in a contract header (`contract.worker.ts:6-9`).

## Planned (target-api)

Not built; read the section before changing the part: §22 step 3, calls counted per thing and `deleted` run again
after them (ERNDL-1251); §8 "Moving a workspace" (ERNDL-1343); §7, §14 `thingsSourceOf` (ERNDL-1427); §3, §8 no view
ids in kinds (ERNDL-1404); §8 the agent thing has the session's id (ERNDL-1484); §8 `session.make` (ERNDL-1419).

## Where to read next

- target-api §3, §4, §7, §8, §10, §11, §14, §22; `reference/things-decisions.md` by item number, when a head cites one.
- Chord: design §10 "Cached tables" and plugin-authoring "Tables in memory: cached tables" (caches,
  `subscribeCommit`, `tx.check`); design §15 (jobs), §17 (registries); `src/lists.ts` (ordered sources, splices).
- [testing.md](testing.md): tiers, plan, counted-work and GC rules.
