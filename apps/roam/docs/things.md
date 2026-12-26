# The things layer

How the things layer works, for reading and debugging: the base's `apps/roam/src/things/` (store, World, server objects,
lists, page registries and hooks, served by the core facets `pi.things`), the things plugin's pages and components
(`apps/roam/plugins/things/`, its catalog contract `/v1/things`) and the harness plugin's parts and agents' tools
(`apps/roam/plugins/harness/`); the decided target is [target-api.md](target-api.md). Each file in it starts with a comment saying what it is for: read the heads first.

## What runs where

**Answers.** Everything below computes, from the role rows, the things' places and the switches, one *answer* per
caller, thing and workspace: its ticks with every tick they give, the kind and contract version they were read at,
the depth of its place above the workspace, the name (`Answer`, `contract.server.ts`). The ticks are the caller's role
on the thing (`thing-rung.ts`, capped at Participant through a place below the thing's own) looked up in the kind's
rung table, plus, through such a place, the kind's `here` ticks of the caller's role at the workspace asked
(`ticksThrough` in `rules.ts`). Two places make ticks that way: `AccessRules.#ticksOn`, every answer's, and
`newAgentsTicks`, a new session's own agents' (Participant on what comes down, Editor's here ticks). `placedOf`
(`located.ts`) reads a role's ticks directly, but only at the thing's own place, where `here` changes nothing. Plugin
code reads a thing's ticks from an answer (`givesTo`, `Things.answerOf`, an admission), never from a role.

**One store, one writer.** `ThingsStore` (`store.ts`, server) owns every table (`tables.ts`; people in `people.ts`)
and is their only writer; it is internal to the base (no entry point exports it). Plugins' server code uses `Things`
and `People`
(`things-object.ts`: `makeThing`, `makeWorkspace`, `answerOf`, `archivedOf`, `setRowFacts`, names); pages and agents
use `Workspace` (`workspace-object.ts`), `Group`, `Person` and the list objects. Every write goes through the store's
`write`:

```ts
// store.ts: a caller-checked write
move: ({ caller, ...args }, ctx) =>
  write((tx) => tree.move(tx, args), ctx,
    guarded(caller, (c) => moveCheck(args, c), (asks) => moveRefusal(asks.reads, treeKinds, args))),
```

1. The check runs as a `tx.check` in the commit step, over the caches as the commit finds them: the caller's
   permission first (none for server code), then the structure. A refused caller learns nothing about the target.
2. The body only stages rows (`tree.ts`, `ticks.ts`, `people.ts`, `archive.ts`, `invites.ts`).
3. In the same commit: `cleanup.settle` (the persons a removed source made), then the persisted jobs:
   `pi.things.retire` per removed thing (`lifecycle.ts`, runs its `deleted` hook; a kind with thing values gets one
   from `thingServer` that retires them after its own, `thing-value.ts`),
   `pi.things.remove` per cut workspace (`removal.ts`, which starts `pi.things.gone` per
   cleared one: `workspaceGone` hooks), the plugins' steps for removed persons (`persons-removed.ts`, the job
   `pi.things.sign-out` running every `PersonsRemoved` step: the sign-in plugin ends their sign-ins), and what an archive,
   a restore or a clear did to workspaces (`changes.workspaceChanges`), queued per `WorkspaceChanges` handler's owner in
   the table `workspace-change-queue` and drained by `pi.things.tell-workspace-changes`, keyed by the owner
   (`workspace-changes.ts`: one change at a time in commit order, each narrowed to what still holds, deleted only once
   the handler answered).

**Records bound to things** (`thing-records.ts`, `ThingRecords` in `/v1/server`): a plugin reserves a row naming
itself (`owner`), a token and a thing on the store's transaction line, so it is atomic with the thing's make, then
commits it; the layer knows nothing of what the token stands for (the secrets plugin's encrypted values). When the
thing is retired, `pi.things.retire` runs, after the kind's `deleted`, the `ThingCleanups` step of each owner holding a
record of it, waiting for an owner's step until its plugin contributes one.
4. Chord adopts the commit into the caches; `self.subscribeCommit` runs `World.apply` inside the commit's
   publication, so every frame the commit causes goes out before the write answers.
5. After the commit: the archive lists it changed are read again; pending `made` hooks of removed things abort.

**Making** (`make.ts`): the kind and its hooks are looked up once (the make keeps that registration); the input is
checked; a wire caller's kind is checked against `makes` before anything is written; each part with `making` is written
down first (`pi.things.making`, `pending-makes.ts`). One commit then writes every part and starts
`pi.things.made` per `made` hook, checked for: `makes` still offering the kind, every part's
registration unchanged (a reload of its plugin refuses the make), the tree's rules, and the workspace kind's `requires`
(`requires.ts`): an `answer` (a caller's answer for a thing there, with a tick) checked in the commit's check, a `check`
(the kind's own question about what no commit reads, the sessions plugin's model check) run as the server just before
the commit. A refusal or a `making` throw runs `deleted` for every part whose `making` started. `made` waits while
the kind's plugin is away or its code can't read the stored input, and retries with backoff (`madePending` shows
attempts and the last error). `makes.ts` computes offers from each kind's `make` and the caller's rung; `one.ts` makes a
kind's seeded thing in Pi through the same path. A server make (`Things.make`, `makeThing`) can set `fixed: true` for a
new thing directly in Pi, without a `key` (`store.ts`). `make.ts` writes the mark in the first commit, so Move and Delete
already refuse it before the make answers.

**Keyed makes** (`keyed-make.ts`): server code keeping a thing that mirrors something outside Pi Roam (the Radius
plugin's model provider, a Radius machine) passes `key` to `makeThing`; the id derives from it (`thingIdFor`: a UUIDv5
of Pi's id, the kind's name and the key), so a thing deleted and made again comes back under the same id and every
stored choice naming it works again. The three jobs above are keyed by the thing's id and Chord joins a start to an
unsettled run of the same key, so a keyed make runs one at a time per id: a live thing of the id is answered (nothing
made), an archived one refuses (`keptArchived`), and with none the make waits until no `making`, `made` or `retire` run
keyed by the id is unsettled (counted, `keyed-waits`), then makes it. Only `Things.make` takes a key. Grants and
placement go with a delete as for any thing; rows other plugins keep by the id (a session's model choice, a person's
Recent folders on a machine) attach to the thing made again, which is the point. Known issue: a blocked run (its
`finish` failed five times, or of a version the code doesn't take) keeps its key, but `running` lists it without one, so
the wait doesn't see it and a later start keyed by the id joins it. A `deleted` hook must never await a keyed make of
its own thing: the make waits for that retirement. A key is the kind's: a plugin making another plugin's kind qualifies
its key with its own name (`<plugin>Plugin.id(...)`). A keyed make of a live thing takes its live step under the claim
(`LiveStep`): a plain one answers the thing; one that finds it gone meanwhile has the id's row read again, so a delete
that won the race ends in a fresh make.

**Kept things** (`kept.ts`): a keyed thing a plugin (its keeper) keeps in step with an entry of a config file. The make
carries `kept` (`KeptClaim`: keeper, layer, file and the file's generation it was decided from), only from server code,
in Pi, with a key and not fixed; its row's `keptBy`, `keptLayer` and `keptFile` (`Things`, index
`by_keeper`) are written in its first commit, never on a live thing nobody keeps (`keptOtherwise`). The make checks
the generation current (`ServerRuntime.config.current`, through `MakeStore.configCurrent`) before `making` and again in
its commit's check (`staleConfig`). A live kept thing of the id takes the kept live step (`store.ts` `keptLive`): one
server write checking it is the keeper's from that file in Pi, writing the layer only when it changed (fenced the same
way; unchanged writes nothing). `Things.remove`'s `kept` is one write in Pi whose commit's check finds the row still
the keeper's from that file (a row gone meanwhile included: `keptChanged`) and the generation current. `removeRefusal`
refuses a kept thing to people and agents (`keptStays`, after `notHere`), `moveRefusal` to everyone; `list-rows.ts`
`bareAt` offers no Move on one. A kept thing is no different from any other thing to the rules: rename, roles,
switches and marks work as usual.

**The keeper's loop** (`keep-from-file.ts`, `keepThingsFrom`): one routine on a JSON wake (the file's generation, a
counter raised when one of its kinds' registrations changes (its `KindHooks` entry by identity: a hot reload replaces
it with the kind still registered), `Things.restoring`, a counter raised when device policy's part for one of its kinds
changes (`policySlice`, compared by identity: another kind's change raises nothing), the keeper's dependencies). A pass
that a newer state ends early still drops the records of the keeps that failed in it; a kept make passes the value its
keeper prepared (`prepared`), so the kind prepares (places) nothing again. A pass reads the state once, asks the maker
(`spec.by`), reads the keeper's rows (`readAll` over `kept.ofKeeper`), prepares each read layer's entries
(`spec.entries`), decides a verdict per key and row before any write (`decide`, `decideKey`), publishes its
preparation only while its generation is current, then writes in order and reports once. A second routine on the same
wake cancels a running pass whose wake differs. The prepared set loses an entry the moment a state (the follow's
observer sees every one, in order) no longer lets it win as prepared (`stillWinning` over each layer's raw entries,
projected once per state); only a pass's new preparation brings it back. The declarations are the prepared set's;
`settled` is the prepared entries with an `applied` record (the last successful keep per thing, its key): a record is
carried with a preparation only for an entry reused unchanged (the same object) whose thing still stands, and a failed
or waiting keep loses it, so a record is always that very preparation's.

**Things named by key** (`thing-by-key.ts`): `namedThing` reads a config file's `{ "thing": "<kind>:<key>" }` (or
`"<kind>"`, a seeded thing); `keyedThingId` (`things-object.ts`) is the id a keyed make of it takes.

**Archive and removal.** An archive (`archive.ts`) stamps one `archivedAt` on every live row of a subtree in one commit.
The caches keep only rows with `archivedAt` 0, so the subtree leaves the World in that commit: every hold at or below it
is denied, and only the archive lists at and above its parent list it. A restore brings back exactly what that archive took. A removal
cuts the top line in one commit (the subtree gives nothing from then on), then `pi.things.remove` clears
it one workspace per background commit, found by parent, deepest first.

**Moving a workspace** (`moveWorkspace` on the parent's `Workspace`, given by Move there; its report `MovePreview`). The write
reads both lines at its turn (`tree.moving`), then its check decides at the commit: Move at the parent and at `to` and Share
in the workspace for a wire caller (`moveWorkspaceCheck`: a move changes who gets it, so only who may share it moves
it; `moveCheck` asks Share's check on a moved thing likewise), then the structure (`moveWorkspaceRefusal` in `tree.ts`: live and right below, `to`
live and neither it nor below it, holding workspaces). The one commit removes the uses of groups whose managing
workspace it leaves (`tree.moveWorkspace`, found by the groups, never the subtree), sets the line's parent, and rewrites
the path text of the line and of every line below it, archived ones included, with one statement (`tree.moveWorkspace`).
No other row stores a path, and a removal sweeps by parent, so a move above a removal under way changes nothing for it.
Races are decided at the commit: an archive or removal committed first leaves no live line and the move is refused as
for none; one committed after sees the new path. The World follows the parent change: memos and watchers at and below it
are asked again; open views at or below it are built again, those above its old or new place take only the moved row
(`#moved` in `world-views.ts`).

**The pre-move report** (`moveReport` in `store.ts`, which `MovePreview` reads, `move-preview.ts`) runs the move's own check first, so it reveals nothing the move
wouldn't. It reads three World answers (`move-report.ts`: what the workspace's agents stop getting from above, who
stops being present; named where the caller may see them, else counted), takes one snapshot of the subtree at its turn
(`subtreeOf`, `thing-references.ts`) in which each plugin's `ThingReferences` contribution counts its stored
choices naming a lost thing, and flags archived lines below with one index seek (`tree.archivedBelow`,
`archivedLeftOut`). A failed contribution fails the report. `MovePreview`'s admission refuses in words what the World
already tells of the move's check (no Move at either end, no Share in the workspace, a destination at or below it, a
kind not registered, a destination holding no workspaces): a denial answers a hold at once, while a first read the
store refuses fails `MovePreview`'s source, which a holder waits out as a dependency's failure until its deadline.

**The World** (`world.ts`, one per store attempt, owned by the store object):

| Part | Files | What it does |
| --- | --- | --- |
| Caches | `caches.ts` | Chord cached tables of every table the rules read, live rows only, with the rules' and lists' indexes |
| Rules | `rules.ts` (pure), `entries.ts`, `access-rules.ts` | A workspace's access (rules 1–3), whom a caller counts as (4), their answer (5). Two readers: the World over adopted caches with its memos; a write's check over the step's reads |
| Memos | `world.ts` (`#accessOf`, `#keeps`) | A workspace's access is memoized only where asked again: it has children, or something watches it. Memory follows containers and watchers, never leaves |
| Answer watchers | `world.ts` `attach`, `admission.ts` | `Gives { workspace, callerKey }`; every kind's admission reads its caller's answer there |
| Group views | `world.ts` `attachGroup` | `GroupAccess` (`change`, `see`, `none`) for `Group`'s admission |
| Computed lists | `world-rows.ts`, `list-rows.ts`, `picker.ts`, `invite-links.ts`, `located.ts` | Whole lists (things, managed, the share list, invite links, picker; the agents picker's view too, paged on the wire, found from the agents' rows on the caller's places' paths and below) and keyed values (`Locate`; a place's plugin roles, `Workspace.roles`, by `plugin-roles.ts`, the rule `setRole`'s check reads too). Asked again whole when access may have changed, patched by key when only a shown field or label changed |
| Open views | `world-views.ts`, `world-view.ts`, `selection-spec.ts`, `expiries.ts` | Selections (a person's or the server's: the workspaces they have a role at, the things their role on where they live gives a tick of, `World.#seesThing`), `Workspace.children` (a present row with the line's own access, `ownAccess`: Private and the people and groups given a role right there, counted per viewer), descendants: one sorted array of cached records per spec and frame, shared, settled per commit; rows held through a time window re-checked as it ends (one timer queue, the World's clock) |
| Presence paths | `presence-paths.ts`, `list-watches.ts` | Each reader's workspaces on a path to presence: inert ancestors and children read it, a children list told each workspace that came onto them or left |
| Lines | `line-infos.ts` | `Workspace.info` and `Workspace.activity` per held workspace: two followers over one cached line, each told only a change of its part (a turn's facts reach no `info` follower) |
| Archive lists | `archived-lists.ts`, `list-watches.ts` | Read from the store, only while open: the archived lines by path, each seek starting past the subtree of the last row a restore brings back; one statement for the reader's role rows at the rows and the rows naming their agents, a page at a time (a restore can make a session Private). `ArchivedPlace` (`archived-place.ts`): one archived line read by key and judged by the same rule, filed at Pi (asked by every archive-family write while held: a restore tool holds it for one call) |
| Confirmations | `previews.ts`, `invite-links.ts`, `all-people.ts`, `move-preview.ts`, `pulses.ts`, `pulse-reads.ts` | What an open sheet shows, held only while it shows: a session's agents' things, the parties Private would stop, a party's inherited role, a selected link's people, a person's roles (computed lists and a value, asked again by any presence or name change, a link's people also at its expiry); a move's report and `HasWorkspaceOfKind`, read from the store at the World's pulses (a count it raises at each change that can touch them), one read out at a time, a read a pulse overtook dropped and read again, an unchanged value not told again. The page holds them: the invite sheet `InviteAgents`, Share's Private confirm and party sheet, a link's sheet and Revoke, a person's sheet, the move dialog `MovePreview` (`useMoveRead`) |
| Locate | `located.ts`, `locate.ts` | Path rows plus the target's row, O(depth); one identical `denied` for every case no list shows |
| Names by id | `target-names.ts`, `target-names-view.ts` | `TargetNames`: a chunk of workspace or thing ids named for one caller, by the rules `Workspace`'s admission (`ownRole`, the paths to presence) and `ThingPlace` (`placedOf`) read, O(depth) a row (lines by key, nothing a workspace holds); the page's chunks `target-chunks.ts`; asked whole by a role row or the groups of its asker, patched by key by a line at, above or below an id, a thing's rename or move |
| Facts, marks | `row-facts.ts`, `summaries.ts`, `marks.ts`, `my-marks.ts`, `kind-forms.ts` | `touchedAt`, `attention`, summaries (cached columns) and marks (one table) |

**Roster group offers.** An open people picker follows `PluginGroupSources` as well as the usual presence changes.
A roster group is offered only after its connected source has finished syncing, even when the group has no members.
A roster's groups and memberships are the things layer's named source `synced-groups/<plugin>/<provider>/<scope>`
(`plugin-groups.ts`, `pluginGroupManager`; key `plugin/pi.things/synced-groups/…`, one prefix for every roster), the
people it enrolls made by `enrollment/<plugin>` (`plugin/pi.things/enrollment/<plugin>`); a sign-in provider's people and
groups are the sign-in plugin's named source `<provider>` (`plugin/pi.sign-in/<provider>`). `groupRosterPlugin` reads
the roster's plugin from its source.
`setRole` checks again at the commit, so a pick made before a switch cannot create a dormant grant. Existing role
rows stay editable or removable; a None row that only stops inheritance cannot be turned into a grant while the
source is unavailable.

`apply` collects what the commit changed (workspaces whose access rows changed, renamed and shown things, persons,
parties, labels, presence), drops memos at and below changed workspaces, asks the watchers and lists at watched
workspaces at and below them (by key), patches by key what only changed a shown field, then settles the open views. A
change that can't reach a watcher touches nothing.

**Admission** (`admission.ts`): the server gets every tick while the thing's row and the line of the workspace the
reference is held in exist (Pi's alias `PI_WORKSPACE` always), then is denied; anyone else gets their answer from
`Gives`, else `notGiven`, or `catchingUp` while the answer was read at another contract version (right after a reload
of the kind's plugin). `thing-server.ts` serves a kind's object with it and its `accepts`.
`Workspace` admits present, inert (on a path to presence: the inert `info`, `children` toward it, nothing else: no
`makes`, no `activity`) or denied. The Request tick gives `raise` to people at Participant or above (target §13).

**The page's data side** (browser, through `/v1/web`, the page host's parts through `/v1/web/kit`; rendering is
[page.md](page.md)'s):

| Part | Files |
| --- | --- |
| List hooks (`WholeHold`, `PagedHold`: a hold's states, `unavailable` with its `why`, `failed` with its words), `useLocate(target)`, `useSelection`, `useTargetNames` | `lists-page.ts`; rows and orders `lists.ts`; server side `list-objects.ts` |
| `useThing`, `useWorkspace`, `thingPage`, `workspacePage` | `thing-page.ts`, `kinds-view.ts` |
| What an address shows (`PageShown`: loading, unavailable ("Not available"), failed, an app, or a target in its face; the path rows from `Locate`) | `page-view.ts`; `useLocate` in `lists-page.ts` |
| Links and moves to a target (`useLinks`, `Destination`), an arrival address resolved | `view-host.ts`, `destination.ts`; `page-view.ts`, `app-order.ts` (`arrivalOf`) |
| Which view opens; which app draws; Home's default | `view-order.ts`, `use-view-order.ts`, `views.ts`; `app-order.ts`, `apps.ts`, `default-app.ts` |
| Hosted views, route pieces, page-lifetime holds | `hosted-view.tsx`, `hosted-route.ts`, `page-holds.ts` |
| Moving: `MoveDialog` (a workspace or a thing, `Moving`; a destination level by level, by `mayGo` in `move-read.ts`), the kinds' options (`moveOption`), `useMove`, the report and the offers for one destination `useMoveRead` | `move-dialog.tsx`, `move-options.ts`, `move-read.ts`, `use-move.ts` |
| An open page following its moved target: the paths the page showed each target at; an address naming one whose rows now differ is replaced with the new path (`?view=`, a registered app's `?app=`, and the piece kept: nobody moved the page); a reload of the old path is Not available | `shown-targets.ts`, `page-view.ts` (`usePageView`, `followed`) |

## Where to look

| Symptom | Read |
| --- | --- |
| A hold is denied, or `catchingUp` | `admission.ts`; the caller's answer from `Things.answerOf`; `rules.ts` for why; `workspace-object.ts` for a workspace |
| A thing from above is missing at a place, or reads hidden | `rules.ts` `accessHere` (its switch there, else the place's default; one of an `override` kind hidden there hides that kind from above, but one shown there by its own switch), `list-rows.ts` `hiddenOf` (a Hide holder's hidden rows) |
| A list misses a row, or a row doesn't update | `list-rows.ts` (the row rules: hidden, bare, from), `world.ts` `apply` and `#askLists` (what asks or patches it), `world-rows.ts` (splices), `caches.ts` (what is in memory: live rows, listed columns) |
| A Selection's rows or order | `selection-spec.ts`, `world-view.ts` (order fields, settle); who sees a row: `world.ts` `#seesLine`, `#seesThing` (`AccessRules.letInAtPlace`); a row lost and still there, or given and missing: what routes the change to the view, `world-views.ts` (`apply`: `#present` for a role at a place, `#onThing` for one on a thing, `lost` for the views whose rows' order before can't be told), and `test/things/selection-oracle.test.ts`; a row that stays past its window: `expiries.ts` |
| A make or a move is refused | `make.ts` (`prepareThings` for the things a workspace is made with), `requires.ts`, `makes.ts` (the offer: `make`, an `override` kind's one here, `appliesOnlyBelow`), `tree.ts` refusal functions (`oneHere`, `belowRefusal`) |
| A `made` hook never ran or keeps failing | `pending-makes.ts`; `Things.madePending` |
| A keyed make hangs, or a keyed thing's id changed | `keyed-make.ts` (the wait: `keyed-waits`, the id's runs in `running`); the thing made without `key` |
| A kept thing can't be deleted, or comes back | `kept.ts` (`keptStays`: only server code removes it), `tree.ts` `removeRefusal`; its keeper's loop over the file (`keep-from-file.ts`: the verdict per key, its record in the keeper's report, `pi-roam config check`) |
| A plugin not told of an archive, a restore or a removal (`WorkspaceChanges`) | `workspace-changes.ts` (the queue's rows by owner, `w.rows("workspace-change-queue")`; a run waiting for its owner's handler); where each change is pushed: `archive.ts` (`archive`, `restore`), `tree.ts` (`clear`); `test/things/workspace-changes.test.ts` |
| A `deleted` or `workspaceGone` hook | `lifecycle.ts`, `removal.ts`, `jobs.ts`; a kind's thing values (their owners, `ThingValueWriters`, their retirement after `deleted`): `thing-value.ts` |
| An archived workspace, the archive list | `archive.ts`, `archived-lists.ts`; what asks the list again: `list-watches.ts` |
| Inert crumbs or children | `presence-paths.ts`, `world-view.ts` |
| A page says Not available, or the wrong view or app opens | `page-view.ts`, `located.ts`, `view-order.ts`, `app-order.ts` (the last two pure: one rule per step) |
| A rung's ticks, a kind's table | `rung-table.ts` (the table, computed at declaration: `kind.ts`; its `here` sets and the refusal of a here tick giving a member), `rungs.ts` (a tick's reach), `kind-forms.ts` (the table's record), `role-at.ts` (`roleAt`, who wins), `thing-rung.ts` (rule (c): the rung of a thing reached from below its place), `rules.ts` (what a place has, a role's ticks, `ticksThrough`: the here ticks through a place), `role-rows.ts` (the system's rows, the role writes) |
| An agent's Admin for a while (an elevation), or one that didn't end | `elevations.ts` (the writes, Take back's check), `role-at.ts` (`WalkRows.elevated`: the Admin pass), `store.ts` (the ends' loop, `deadlines.ts`; the open's sweep), `archive.ts` (held out, a restore past its end), `elevation-ends.ts` (telling the agents of an end); what people see: `session-elevations.ts` (the dock's list), `list-rows.ts` (`ShareRow.elevation`: Share's row stays "Admin · elevated", by whom and until when and Take back in the party's sheet), `world-views.ts` (`RowAccess.elevated`); target §11 "Elevations"; `test/things/elevations.test.ts`, `test/things/session-elevations.test.ts` |
| A tick a person has at one place and not at another (a machine's Use) | a `here` tick: `rules.ts` `ticksThrough` (the role at the place asked, uncapped), `access-rules.ts` `#ticksOn`, `newAgentsTicks` (a new session's agents: Editor's here ticks); `test/things/here-ticks.test.ts` |
| A value from `pi.json` not pushed, or pushed again | `policy-push.ts` (the step: its inputs, what is due), `policy-records.ts` (what was pushed, removals), the kind's `policy.value` hooks; `test/things/policy-push.test.ts` |
| A lock stays "Being applied", is released or held closed | `policy-locks.ts` (requests, bind, settle), `policy-push.ts` (`#settle`, the deadline), `lookup.ts` (a locked kind's table and seed), `rules.ts` `accessHere` |
| An interface hold refused | `binding.ts`, `interface-accepts.ts`, `thing-as.ts` |
| Who is an owner, an owner-only check, the flag given or taken | `owner-access.ts` (`OwnerAccess`, `admitOwner`: the flag read live); `people.ts` (`setOwner`, `setOwnerRefusal`: the machine's owner stays one); `store.ts` `setOwner` (the owner's Admin row at Pi written and removed with the flag; the machine's owner's id read once at open: the owner mark never changes); `test/things/all-people.test.ts` |
| A move refused, or its report | `tree.ts` (`moving`, `moveWorkspaceRefusal`), `checks.ts` `moveWorkspaceCheck`, `store.ts` `moveReport`; `test/things/move-workspace.test.ts` |
| A Selection or an open page after a move | `world-views.ts` `#moved`; `shown-targets.ts`, `page-view.ts`; `plugins/things/test/page-follow.test.ts` |

The layer's own test hosts (under `apps/roam/test/things/`): `world.ts` (the layer's core facet on a SQLite file with
counted work, `reload`, `rows`), `world-probe.ts` (the World alone), `reference.ts` (the dumb model the differential
test and the Selections' oracle compare with), `random-writes.ts` and `selection-writes.ts` (the writes they make at
random);
the rest are [testing.md](testing.md)'s.

## What the layer guarantees

- **A permission and its write are one decision,** taken at the commit. A write never lands on access that changed
  meanwhile.
- **No existence oracle.** A refused caller gets the same refusal whether the target exists or not; `Locate`,
  admissions and lists give one identical `denied` for missing, hidden and not let in.
- **Answers are complete:** an answer's `ticks` hold every tick the given ticks give (`ticksOfRole`, `thingAnswerOf` in
  `rules.ts`). They are ticks only; a reference's `granted` also holds the members those ticks give (`granted` in
  `thing-server.ts`).
- **A write's frames are published before its answer.** When a write resolves, every hold and list it changed has
  been told on this server; another client receives the frames over its own link, later.
- **Unchanged keeps its identity:** a value that didn't change sends no frame and keeps its object.
- **Effects after a commit are persisted jobs started in it:** `made`, `deleted`, `workspaceGone` and the plugins'
  handlers of workspace changes survive a crash and are retried with backoff (so they must be safe to repeat:
  [plugins.md](plugins.md) §3).
- **Archived is unreadable until restored;** removed is gone at the cut, its cleanup in the background.
- **Hidden names:** a row says where it comes from by a workspace id on the reader's own path; an agent is named only
  for people present in its session.
- **Device policy binds in the layer** (`policy-compile.ts`, `policy.ts`, `policy-store.ts`; target §4 "Device policy:
  a kind an admin may restrict"): a thing the installed policy blocks gives no answer to anyone (server code too, but
  for a lock's blocks), a thing whose change of what it runs is marked is closed until settled, and a policy change
  judges again by key only the rows of the kinds and things it changed
  ([things-decisions.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/things-decisions.md) 271).
- **A seeded kind's values and locks** (`policy-values.ts`, `policy-push.ts`, `policy-locks.ts`, `policy-records.ts`;
  target §4 "Device policy: a seeded kind's values and locks"): a pusher per seeded kind with a value hook pushes what
  the files set, per field, when the file's field changes (a push answered after its kind's plugin went is still
  recorded, and the kind's steps run one at a time across its pushers, so a plugin back pushes nothing again over a
  person's later edit; one still unanswered a minute after its pusher ended is given up, its root cancelled so its
  write can't land, and pushed again: with a server stopping mid-push, the only pushes made twice); a lock is checked
  in every store write's commit and gates the seed until the store reads the locked values
  ([things-decisions.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/things-decisions.md) 272).
- **Kinds by their registration:** after a plugin reload the World reads the new kinds, with the policy installed over
  them first (a locked kind's new registration is gated from its first answer, never offered or answered ungated
  between); holds catch up; a make that started under the old registration is refused.
- **Typed ids:** the layer makes the `ThingId`s, `WorkspaceId`s (a session's as `SessionId` through `sessionOf`),
  `PersonId`s and `GroupId`s, every key (`partyKey`, `callerKeyOf`, `sourceKey`, `itemKey`, `managedByKey`; a plugin's
  source `plugin/<plugin>`, its named source `plugin/<plugin>/<name>`, a plugin's name holding no `/`) and its
  constants (`NEW_AGENTS`, a new session's own agents' caller key; `NO_PARENT`, the parent of Pi's line; `NO_KIND`, any kind in
  a list filter; `NO_VIEW`, `NOT_ARCHIVED` (`/v1`'s `NO_TIME`), `NO_GROUP`, `NO_PERSON`, `NOT_ASKED`; a time ahead is
  `epochPlus`'s). A plugin's declared name is a `PluginName` (`plugin().name`, or `pluginOfName(kind)`: a kind's name
  before its last dot), what stored sources hold; Chord's name of a plugin (registry rows, the Plugins tab) is a
  `PluginPath`, never stored; `givesTo` takes `NEW_AGENTS` for a new session's own agents. A grant row's `thing`, a list row, a
  mark's or a row fact's `row` is a `ThingOrWorkspaceId` (a workspace's own grants name the workspace); a Selection
  row's `row` a `SelectionRowKey` (a line's workspace id or a thing's). Its registries of kinds are keyed by
  `KindName`. `idOf(Kind, row)` narrows a row's thing to the kind's `IdOf`. A `ThingOrWorkspaceId` read in a table keyed
  by one of them goes through `asThing`/`asWorkspace` (the read decides which it is); keys and conditions are checked by
  brand, so nothing else passes a union or a plain text there.

## Latency and cost

The World counts its work through the context's telemetry; a test reads it with `w.count(name)` (the in-memory
adapter). Use the counters to pin a plugin's own cost and to see whether a cost grows with the tree (each named
`pi.things.<short>`, `thingsPlugin.id("world-computes")`; the table gives the short names):

| Counter | Counts |
| --- | --- |
| `world-attaches` | watchers, group views, lists attached |
| `world-asks` / `world-renames` | answer watchers asked again / patched for a rename |
| `world-computes` | workspace access computed (memo misses) |
| `world-makes` | `makes` computed |
| `world-lists` / `world-patches` | computed lists asked again whole / patched by key |
| `world-group-asks`, `world-paths`, `world-archived`, `archived-seeks` | group views asked, presence paths built, archive lists read, their seeks |
| `world-aged` | rows re-checked as their time window ended |
| `target-names-asks` / `target-names-patches` | `TargetNames` sides asked again whole / ids patched by key |
| `keyed-waits` | rounds keyed makes waited for runs keyed by their id (`keyed-make.ts`) |
| `picker-reads` | person, group and session lines a picker's whole computation read, each once (a row patched by key reads its line uncounted) |
| `move-report-reads` | move reports a held `MovePreview` read (`move-preview.ts`) |
| `world-apply` (histogram) | the World's time inside each commit |

Models: `world.test.ts`, `list-objects.test.ts` ("a commit recomputes only the lists of the workspaces it reaches"),
`group-object.test.ts` ("what a group view costs").

- The store has one line. Every things write, including `setRowFacts` and marks, queues behind the one before it,
  and an archive holds the line for its whole commit (`bench/archive.ts` measures a 10,188-session project). Hot
  values stay out of listed tables ([plugins.md](plugins.md) §7).
- A person's or agent's admission reads its answer from the World in memory and runs no query; the server's follows
  the thing's row (`serverRow` in `admission.ts`).
- Whole lists come whole ([plugins.md](plugins.md) §7); what grows without bound is paged (Selections, the archive
  list, the agents picker).
- `Things.archivedOf` never asks the World: one keyed read of the lines, and one of their ancestors when some are
  missing (`archivedOf` in `store.ts`). Use it for many workspaces at once.

## Footguns

**Expanding an answer by hand.** Answers already hold every tick their ticks give.

```ts
// wrong
const mayRead = answer.ticks.includes("read") || answer.ticks.includes("write");
// right: one tick, read as is (worksThere, environments/machines.ts)
return answer?.ticks.includes("work") === true;
```

**Reading the things store from another plugin.** `ThingsStore` is internal; its shapes are no contract (what tests
may import: [testing.md](testing.md)).

```ts
// wrong
const store = await ctx.get(ThingsStore, {});
// right: the promised `Things` object (sessions/facts.ts)
const [world] = await things.factsOf({ rows: [session] }, context);
```

**Facts inside the kind's own commit.** `setRowFacts` is a write of the things store: two stores, two transactions.

```ts
// wrong
await self.tx(async (tx) => { tx.put(t.agents, row); await setRowFacts(things, SessionWorkspace, facts, ctx); }, ctx);
// right: read the kind's committed row, then publish (sessions/facts.ts, excerpt)
const [row] = (await store.agents.ofSession.page({ session }, 1, context)).items;
if (row === undefined) return;
await setRowFacts(things, SessionWorkspace, { row: session, ...factsOf(row) }, context);
```

**A background write that brings back a removed thing's row.** Removal clears through `deleted`, and the things layer
runs it again after the calls on the thing (and, for a workspace, on the things held in it) that ran beside it (target
§22). Only calls are counted: a routine, a job or server code writing by a stored id is not, so its later `put` stays
forever.

```ts
// wrong: a routine
await self.tx(async (tx) => tx.put(rows, { provider, ...change }), ctx);
// right: update only what still exists (settle in providers/model-provider-store.ts)
self.tx(async (tx) => {
	if ((await tx.get(rows, { provider }))?.token !== expectedToken) return false;
	tx.update(rows, { provider }, change);
	return true;
}, context);
```

**A method's work not awaited.** A thing's cleanup runs again after the calls beside it, counted from a method's start
until its promise settles (target §22). Work it starts and doesn't await is not counted, so its write can land after
the last run. Write under the call's context too: a caller's cancel then reaches the write.

```ts
// wrong: answers at once; the write is nobody's call
writeText: async ({ markdown }, _ctx) => {
	void text.setText(markdown, BACKGROUND_CONTEXT);
	return null;
},
// right (markdown-documents/server.ts)
writeText: async ({ markdown }, ctx) => {
	await text.setText(markdown, ctx);
	return null;
},
```

A long call holds the cleanup: a stream on a thing held in a workspace keeps the workspace's `deleted` and
`workspaceGone` waiting until it ends (nothing blocks meanwhile; the job waits). So a method never waits for its own
thing's or workspace's retirement (a keyed make of its own id, say): the retirement waits for the method.

**A `made` that puts a workspace's row.** `made` is retried until it succeeds, also after its thing moved out of a
workspace that went since; its `workspaceGone` ran already, so a put brings the gone workspace's row back for good.
`made` writes rows keyed by its thing, and a per-workspace row only as an update of one still there. `making` likewise
prepares only what the thing's own `deleted` clears (rows keyed by the new thing): a refused make clears by the
thing's id, so a workspace-only row it put would rely on `workspaceGone`, which may have run already.

```ts
// wrong
made: async ({ thing, workspace }, ctx) => (await ctx.get(Store, {})).putShelf({ workspace, thing }, ctx),
// right: the thing's own row; the workspace's only if it is still there
made: async ({ thing, workspace }, ctx) => {
	const store = await ctx.get(Store, {});
	await store.putOwn({ thing }, ctx);
	await store.bumpShelfIfThere({ workspace }, ctx);
},
```

**The nearest row taken blindly.** A Hide holder's list carries hidden rows, which apply to nobody.

```ts
// wrong
const nearest = rows.at(-1);
// right (sessions/nearest-defaults.ts)
const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
```

## Reference code

Under `apps/roam/src/things/`. The page's hooks are cited in [page.md](page.md). Models for plugin
code from the layer's contract:

| What | Where |
| --- | --- |
| `givesTo`, `abortWhen`, `abortWhenLost` | `contract.server.ts` |
| Hook types (`making`, `made`, `deleted`, `workspaceGone`) | `hooks.ts` (`ServerHooks`) |
| Key texts with one writer (`partyKey`, `sourceKey`, `itemKey`) | `contract.ts` |

To understand how the layer works (read, don't copy into plugins):

| What | Where |
| --- | --- |
| The write path | `store.ts` (its `write`; the methods passing `guarded(...)` checks) |
| Named queries, each stating its index | `store.ts` (the `queries` it serves) |
| Checks at the commit; O(depth) permissions | `checks.ts` (`guarded`, `permitted`, `moveCheck`, `moveWorkspaceCheck`); refusals in `tree.ts` (`moveWorkspaceRefusal`, `moveRefusal`, `removeRefusal`, ...) |
| One rule set, two readers | `access-rules.ts` (its head, `AccessRules`, `computeAccess`, `stepAccess`) |
| Cached tables: `where`, indexes, ordered | `caches.ts` (`openCaches`) |
| How the World works | `world.ts`: its head; `apply` and the `#ask…` methods it calls; the memos (`#dropMemo`, `#watched`) |
| A view's settle by cost | `world-view.ts`: its head, `View.settle` |
| Splices and patch by key | `world-rows.ts` (`RowsSource`, `ValueSource`) |
| The admission and `Gives` | `admission.ts` (`admitThing`); `Gives` in `contract.server.ts` |
| A delete run again after the calls beside it | `calls.ts` (`RunningCalls`, `untilQuiet`); `thing-server.ts` (the counted methods); `lifecycle.ts`, `removal.ts` |

## Don't copy

- A type extracted by type gymnastics, twice (`Op` in `world.ts` and in `world-rows.ts`): name the type once.
- Casts with no why (the `as Watchable<…>` of `onPath` and `Gives` in `admission.ts`).

## Planned (target-api)

Not built, things-layer parts only (the other planned items are their area docs'):
- §7, §14: interface and kind lists for server code ([ERNDL-1427
  thingsSourceOf](https://linear.app/earendil/issue/ERNDL-1427)).
- §14: `RolePlaces` rebuilding only the changed subtree, reaching only the views a change touches ([ERNDL-1563
  RolePlaces: rebuild only the changed subtree, reach only the views a change
  touches](https://linear.app/earendil/issue/ERNDL-1563)).
- §18: `ThingPart` drawing a placeholder the size of a loading part, and page holds that linger, so embedded parts
  never push the page (the Settings face's parts) ([ERNDL-1562 Parts never push the page: placeholders the
  size of a loading part, and holds that linger](https://linear.app/earendil/issue/ERNDL-1562)).

## Where to read next

- target-api §3, §4, §7, §8, §10, §11, §13, §14, §22; [things-decisions.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/things-decisions.md) by item
  number, when a head cites one.
- Chord: design §10 "Cached tables" and plugin-authoring "Tables in memory: cached tables" (caches,
  `subscribeCommit`, `tx.check`); design §15 (jobs), §17 (registries); `src/lists.ts` (ordered sources, splices).
- [testing.md](testing.md): tiers, counted work, plans.
