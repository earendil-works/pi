# 15 · Under the hood: the things store

## The use case

Leo has Groceries open on his phone. Anna, in Family's Who may, withholds Write from him; his add box disappears within
the same breath. A minute later the agent of "Weekly shop" is adding "Milk" to Groceries just as Anna unlinks Groceries,
its last link; the notebook goes, and no stray "Milk" row stays behind in the notes store. Nothing in the notes plugin
made either of these work. This chapter opens the things layer to show what did: the tables, the one commit per write,
the access index, admission and its seals, deletion, how stored data changes once p4 is deployed, and how code changes
while everything keeps running. You write none of this; knowing it explains the rules earlier chapters asked you to
follow.

## What you'll learn

- **The things store:** one Chord object on the server and its tables; every write one transaction, followed by the
  access index before it answers.
- **The access index:** who gets what, computed in memory, top down, from grants, links, presence and switches.
- **Admission and seals:** how a kind's object learns a caller's ticks (`admitThing`, `Gives`) and loses members at
  once.
- **A sign-in's links:** the base's table of open links by sign-in, so a revoke closes exactly that device's.
- **Deletion (option R)** and **data and migrations** (`evolveTable`, a kind's next version with `Kind.evolve`, tick
  rows read through `tickMapping`).
- **Changing code while p4 runs:** a plugin change reloads in place; a base change asks for a restart, after which
  pages reload and Durable resumes the workers; why p4's code is one shared copy.

## What Leo sees

*Leo's Groceries before and after Anna's ✕ on his Write: the add box goes; the list stays, because Read still comes
from Everyone here.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Family › <b>Groceries</b></span><span class="who">Leo</span></div>
  <div class="body cols">
    <div class="main">
      <div class="h">10:02 · before</div>
      <div class="row"><span class="input">A new note</span> <span class="btn primary">Add</span></div>
      <div class="row"><span class="badge k-notes">N</span> Bread <span class="muted">· Anna</span></div>
      <div class="row"><span class="badge k-notes">N</span> Eggs <span class="muted">· Weekly shop</span></div>
    </div>
    <div class="main">
      <div class="h">10:03 · after Anna's ✕</div>
      <div class="row"><span class="badge k-notes">N</span> Bread <span class="muted">· Anna</span></div>
      <div class="row"><span class="badge k-notes">N</span> Eggs <span class="muted">· Weekly shop</span></div>
      <div class="note">No reload: Leo's reference lost add, edit and remove; withTicks(ref, "write") is undefined.</div>
    </div>
  </div>
</div>
```

## The store and its tables

The things store is one Chord object on the server: a `local` with empty params, so there is exactly one. It owns p4's
model tables; its members are named queries over them, and the writes. It is trusted server code and checks no caller: a
person's change goes through `Workspace`, which their ticks admit, and that object calls the store as `manual`, the
source of an act by hand (decision 182). Kinds keep their content in their own stores (chapter 1): the things store
knows that Groceries exists, its name and where it is linked; the notes store holds its notes, keyed by Groceries' id.
The two never write each other's tables; the things store calls the kind's hooks.

*The things store's tables on main (the target keeps them and adds the rows below): one row per fact people set,
nothing derived on disk.*

```mermaid
flowchart TB
  subgraph SERVER["Server"]
    direction TB
    T[("things.things, .workspaces<br/><small>things, the tree</small>")]
    L[("things.links<br/><small>thing in workspace</small>")]
    M[("members, switches<br/><small>who is in, what shows</small>")]
    G[("things.ticks<br/><small>one tick, one source</small>")]
    P[("people tables<br/><small>persons, groups</small>")]
    IX["access index<br/><small>in memory, per workspace</small>"]
  end
  T --> IX
  L --> IX
  M --> IX
  G == "rows → answers" ==> IX
  P --> IX
  class G,IX focus;
  class T,L,M,P store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

| Table (main) | One row is |
|---|---|
| `things.things` | a thing, a workspace too: id, kind, name, its own default view, who made it and when |
| `things.workspaces` | a workspace's line: its parent (empty for Pi), its path from the root (also as text, so one prefix read finds a subtree), and the two defaults: do things and people from above show |
| `things.links` | a thing linked in a workspace, with its kind; the last link going takes the thing |
| `things.workspace-members` | a party put into a workspace, and by whom |
| `things.switches` | a thing or party from above, shown or hidden in a workspace by hand |
| `things.ticks` | one tick, on one thing, for one party, written in one workspace, by one source, given or withheld, at the kind's version (its contract's) |
| `things.persons`, `groups`, `group-members`, `group-managers`, `invites` | people (the owner flag on a person), groups and who manages them, invite links (hashed) |
| `sign-in.sign-ins`, `sign-in.identities` | the sign-in plugin's: a sign-in (its secret's hash, provider and subject, label, kind, the person, when made and last used), and an identity a provider proved, mapped to its person |
| the things store's jobs (Chord's run records) | what is due after a commit, each started in the commit that makes it due: a removed thing's delete hooks (`things.retire`), a workspace's removal (`things.remove`), the telling of a cleared workspace's kinds (`things.gone`), a removed person's sign-outs (`things.sign-out`); a make's `made` (`things.made`), and a make under way before its commit (`things.making`) |

**Cells are rows.** A cell of the Who may table (chapter 7) is the rows of one party and tick there, from every source:
Groceries in Family has Write for Everyone here (source: the kind's defaults of chapter 1), Read for Everyone here and
the agents and Write for the agents (source: manual, Anna's clicks in chapters 2 and 3). Anna has no row of her own:
server code made Groceries, and she holds every people tick as the owner, a route without rows. ✕ on Leo's own row is a
row with `gives: false`. `setTick` replaces the manual source's row; `setTicks` replaces every row of one source, all
or none.

**What the target adds,** each written in the commit it belongs to:

| Table (target) | One row is |
|---|---|
| `things.things` (new columns) | a thing's `name`, `view`, `fixed` (a workspace's fixed thing), its maker and `linkCount` (how many workspaces link it, kept in the commit that links or unlinks it); workspaces are not in it (their lines in `things.workspaces` hold their workspace kind, name and maker) |
| `things.requests` | a request, its derived reply address and its `RequestOutcome` (chapter 10) |
| `things.secrets` | which secrets a vault holds; a make in progress reserves one with `reserved: true` |
| `things.preferences` | one value per person and key |

Deletion runs as the `things.retire` job (below). A make is two jobs, each only when a part has the hook:
`things.making`, one per part with a `making` hook (a workspace and each thing it is made with), from that part's first
write until the make commits (cut off by a crash, its finish clears what `making` may have prepared, unless the thing
committed) and `things.made`, one per part with a `made` hook (a thing kind's with its input, a workspace kind's with
none), started in the commit, run again after a restart until `made` succeeded. `things.things.fixed` marks a fixed
thing, written in its workspace's make commit.

## One commit per write

**Problem.** A change and the access it gives must never disagree: if Anna's ✕ committed but Leo's next call still
saw his old ticks, the ✕ would be a suggestion. **Rule:** every write goes through one function. Its transaction runs
in the access index's queue and records what it touched; after the commit the index reads exactly that again, before
the write answers. A checked write (Leo's Make, a Link that checks both ends) asks the index in the same operation,
so nothing changes between check and commit. After the commit come the effects outside it: delete hooks, ending
sign-ins, `made` hooks.

## The access index

Who gets what isn't a table: the **access index** computes it in memory, inside the store's object. A workspace loads
with a handful of reads; each workspace's result comes from its parent's and is kept. After a commit, **access is
never patched**: links, grants, switches, members and workspace lines are access facts, and the touched workspaces are
read again whole, results at and below them dropped, and their watchers asked. **Facts that decide no access are
patched by key** (decision 176): the index keeps one entry per thing a loaded workspace links (its name), shared by every workspace that links it; a rename is one keyed read of that thing, and only the watchers at
or below a workspace linking it are asked (a link count is the store's, for lists: the index reads none). Only a
changed answer is told, as a new object, so a rename re-admits each holder of the thing once (every reference's `name`
comes from its answer).

The rules go top down, as chapters 3 to 7 taught them:
1. **Things come down** unless a switch or the workspace's default hides them. A thing takes the grants written where
   it is linked; below the link, rows can only withhold.
2. **Presence comes down** the same way: a workspace's members, plus whoever is present above and shown here. Leo
   comes down into Birthday through Kids, but a switch hides him there, so Birthday doesn't exist for him.
3. **Whom a caller counts as:** Leo isn't put into Family by name, but Kids is, so in Family he counts as Kids and, as
   Kids isn't an outside group, as Everyone here. An owner gets every people tick on every thing; trusted server code
   everything; a session's agent counts as itself and as the agents.
4. **His answer is the union** of the ticks of every party he counts as: ticks add up, with no precedence. A row
   withheld from one party takes the tick from that route only; one withheld from Leo himself takes it by every route;
   ✕ on Agents vetoes every agent route; the owner's Manage ticks can't be withheld.
5. **At least one tick lets him in.** With none, the thing doesn't exist for him (except as a bare row in a manager's
   listing, chapter 12).

Lists (chapter 5's `useThings`, a level's `children`, Who may) are **probes** over the index: each is asked again
only after a commit that can change it. A small list (a workspace's things, people and children) is told whole, then as
row diffs; a list that can grow without bound (a Selection, chapter 12) pages with the ends Chord keeps. The
hidden-names rule (chapter 5) is applied there, once, for every list.

## Admission and seals

How does Leo's notebook object learn his ticks? Every kind gets one admission, `admitThing(Kind)`, built in by
`thingServer`. It reads `Gives`, a local object per workspace and caller that follows the index: the server is granted
everything; anyone else the ticks their answer for the thing holds (`allow({ granted: ["read"] })`). Chord takes their
closure and builds only the members they give (Read gives `order`, `list`, `more`, `page`; Write would add `add`,
`edit`, `remove`, `setOrder`). No answer: denied, with a message the person sees.

*Anna's ✕ reaches Leo's open page: the commit, the index's new answer, the admission's new decision, Chord's seal.*

```mermaid
sequenceDiagram
  participant A as Anna's page
  participant S as Server: things store + index
  participant N as Server: Groceries object (Leo)
  participant L as Leo's page
  A->>S: setTick(Groceries, Leo, write, withheld)
  S->>S: commit, then read Family again
  rect rgb(255,244,229)
  S-->>N: Gives: Leo's answer on Groceries = Read
  N->>N: admitThing: allowed, granted [read]: Read's members only, attempt sealed
  end
  N-->>L: reference loses add, edit, remove, setOrder
  L->>L: withTicks(ref, "write") is undefined: add box gone
```

- **A changed decision seals the attempt at once:** running calls are rejected, and a new attempt admits with the new
  grant. Nobody waits for running calls.
- **Had his answer gone** (Kids taken out of Family), the decision would be a denial: running calls rejected as
  revoked, his reference shown denied.
- **A kind's version** is checked too: while the index still reads a thing's grants at another version than the
  registered kind's (its plugin just reloaded), the caller is denied briefly, "catching up", rather than given names
  that mean something else.
- **This is why chapter 2's tools check at the call:** `HeldThing.granted` is the offer; the reference is the truth.

## A sign-in's links

**Problem.** Leo signs out his phone on `/me`, but his phone's page holds a link opened with that sign-in. Ending the
sign-in's row is not enough: the open link must close too, and only that one: his laptop stays signed in. **Rule:**
the base keeps a table of open links by sign-in. Leo's principal on that link is `{ kind: "person", id, name,
signIn }`; the server records the link under `signIn` before any plugin's hook sees it and drops it when it closes.
A revoke deletes the sign-in's row, then asks the base to close that sign-in's links (`ServerRuntime.closeLinks`).

- **No window between them:** an open records first, then the sign-in plugin's hook checks that the sign-in still
  exists; a revoke deletes first, then closes. Either the check sees the row gone, or the close finds the link. The
  check reads the sign-in off the link's token, so it holds also when the plugin reloaded between the link's
  authentication and its open.
- **One person, one caller:** every host keys principals by `callerKey` (`person:<id>`), so Leo's phone and laptop
  share his objects; only the link table tells the sign-ins apart.
- **Nothing is kept for a sign-in without open links:** its entry goes with its last link.

## Deletion: option R

### The problem

Two stores are involved: the things store says whether Groceries exists, the notes store holds its notes. In Chord a
transaction covers only one object's tables, so removing Groceries and clearing its notes are two commits, never one.
A write that was under way can commit after the clear: on main, Leo's `add` waits a moment, Anna unlinks Groceries,
notes' delete hook clears the notes, then Leo's write commits under an id nobody will delete again. On main notes and
checklist guard with gone tables, canvas with a gone bit, kept forever and checked in every write; prompt, model
settings and session defaults have no guard.

### What the things layer does

The current choice (Mario, 2026-11-28: "fine for now") cleans up instead of preventing: it runs the kind's `deleted`
hook again when the calls that were running beside it have ended. It is internal to the things layer; a kind's API
doesn't change. The rerun after calls under way comes with [ERNDL-1251 Deleting a thing: option R in the things
layer](https://linear.app/earendil/issue/ERNDL-1251) (planned; main runs the hook once per delete); the known limits and
the measured alternatives are kept in [ERNDL-1286 Performance at scale: hundreds of people and
agents](https://linear.app/earendil/issue/ERNDL-1286) ("Merged from ERNDL-1240").

*A write that lands after the first clear is removed by a second run, started when the last call on the thing ends.*

```mermaid
sequenceDiagram
  participant W as Worker (Weekly shop)
  participant O as Server: thingServer (counts calls)
  participant T as Server: things store
  participant N as Server: NotesStore
  W->>O: notes_write → add "Milk" (count 1)
  T->>T: removal commit, its delete job started
  T->>N: run 1: deleted → clear
  O->>N: the add commits late: an orphan row
  O-->>W: add answers (count 0)
  rect rgb(255,244,229)
  O->>T: a call ran beside run 1: run again
  T->>N: run 2: deleted → clear (orphan gone)
  end
  T->>T: no call beside run 2: the job finishes
```

1. **Removal:** the commit that removes the thing also starts its delete, a persisted job of the things store
   (`things.retire`, keyed by the thing: Chord keeps its record until it finishes).
2. **First run:** the job runs the kind's `deleted` hook, once a plugin serves the kind. It clears the data and must
   be safe to repeat; a hook that throws is tried again with backoff.
3. **Running calls:** `thingServer` counts the calls running on each thing: every method of its objects, for every
   caller, and the things store's own hook calls. If calls ran while the hook ran, the job runs the hook again when the
   last of them has ended, until a run had no call beside it. Then it finishes.
4. **Restart:** a run cut off by a restart runs again at the start; nothing from before a restart still runs. Cut off
   by five crashes in a row, it waits for new code (a reload of the kind's plugin, or the next start) instead of
   crashing again at once.
5. **Server callers:** the server's admission denies a thing whose row is gone, so server code holding an old
   reference can't start new calls on it.

Cost: about 120 ns per method call for the counter; one small entry per thing while calls run; normally one hook run
per delete. No timers. The kinds' gone tables go.

### What a kind writes

Only its `deleted` hook, safe to repeat, as notes has since chapter 1:

```ts
// excerpt: notes/server.ts
// inside thingServer(host, NotesKind, { ... })
deleted: async (thing, ctx) => (await ctx.get(NotesStore, {})).clear({ notebook: thing }, ctx),
```

```ts
// excerpt: notes/store.ts
// inside host.serve(NotesStore, ...)
clear: ({ notebook }, ctx) => self.tx(async (tx) => {
  tx.deleteWhere(rows, (n) => eq(n.notebook, notebook));
  tx.delete(orders, { notebook });
  return null;
}, ctx),
```

R covers writes inside a call on the thing or its hooks. Two rules keep the rest harmless (`thing-practices.md`):
- **Await what you start** in a method: work started and not awaited isn't counted, so its write could land after the
  last run.
- **Background work only updates rows that still exist:** read the row in the transaction and update it if it's
  there; never put a new row for a thing outside a call on it or its hooks. Main's sessions store already does this
  for worker reports:

```ts
// excerpt: sessions/store.ts
// main's: a worker's report updates the session's row, never makes one
report: ({ session, state }, ctx) =>
  self.tx(async (tx) => {
    const key = { id: Session({ id: session }) };
    const found = await tx.get(rows, key);
    if (found === undefined) throw invalid("args", `sessions: no session ${session}`);
    tx.update(rows, key, { state, lastTouch: Date.now() });
    return null;
  }, ctx),
```

**Known limits** (ERNDL-1286): an orphan lives until the call that wrote it settles, plus one run; a handler that
never settles keeps it until the next restart; a write outside calls that breaks the second rule can leave an orphan
forever. The measured alternatives: T (one owner-local gone table through a things helper), H (a mark plus an
existence check per write), C (a Chord-level `ownedBy` declaration checked in the writer's commit).

## Data and migrations

- **Until p4's first lasting deploy stored data may be wiped:** p4's tables and contracts change in place at version 1
  and nobody writes migrations. p4.mariozechner.at, where every landing deploys p4, is an ephemeral test instance whose
  data is wiped whenever that is simpler; the first lasting deploy is the team's own p4, and it starts the migrations.
- **From p4's first lasting deploy** every change bumps its version: a table's with `evolveTable`, and a kind's change,
  of its members or its ticks, is its next version (below).
- **A thing's data lives as long as its thing:** `deleted` clears it (above).

A table version, as main's session defaults went through them: each version is one `evolveTable` over the one before,
and a cell migrates in one step from the version it was written in.

```ts
// excerpt: sessions/defaults.ts
// main's
/** Version 2: the model choice names a login; defaults of version 1 keep everything but their model. */
const Settings = evolveTable(SettingsV1, (t) =>
  t.json("defaults", json(obj({ model: union([ModelChoice, nul()]), shared: bool(), opensWith: union([str({ max: 200 }), nul()]) }), {
    version: 2,
    migrate: (old) => ({ ...(old as SessionDefaults), model: null }),
  })),
);

/** Version 3: a default location; defaults of an earlier version have none. */
const SettingsV3 = evolveTable(Settings, (t) =>
  t.json("defaults", json(SessionDefaults, {
    version: 3,
    migrate: (old, from) => ({ ...(old as SessionDefaults), ...(from === 1 ? { model: null } : {}), location: null }),
  })),
);
```

A history is never edited in place: a Pi that deployed version 2 has cells of version 2's shape. Ticks work the same
way, through the kind's one version. A kind's ticks are part of its Chord contract, so a tick renamed, split, removed
or giving other members is the kind's next version, written with `Kind.evolve(editor, data?)`: the editor takes Chord's
`evolve` edits (`addTick`, `removeTick`, `renameTick`, `changeTick`, `splitTick`, and the member edits), `data` the
things layer's own data that changes with it. Tick rows record the version they were written at; the access index
reads an older row through Chord's `tickMapping(Kind.contract, row.version)`: a renamed tick under its new name, a
split one as each target, a removed one as nothing. Rows are written back at the current version with their next
write. The canvas, dropping its unused Export tick, in the target form (main's canvas still has `ticksVersion: 2` and
`migrateTicks`):

```ts
// excerpt: canvas/contract.ts
// the target form: version 2 drops Export; rows written at version 1 naming it count for nothing
export const CanvasKind = CanvasKindV1.evolve((e) => e.removeTick("export"));
```

What `evolve` can't do is change whether a member is given by a tick: a member no tick gave that a tick now gives (or
the reverse) starts a new history (a new `defineThing` with its own version), and tick rows written before it count
for nothing. Decide what each tick gives in version 1.

## Changing code while p4 runs

**Problem.** p4 is changed while people use it: the owner edits the notes plugin while Leo has Groceries open and Weekly
shop's agent is halfway through a script. A restart for every edit would drop Leo's page and stop the agent.
**Example.** Anna fixes a typo in the notes view and changes how `add` trims its text, then applies the change. Leo's
list stays on screen and redraws with the new view; the agent's running `notes_write` finishes on the old code, its next
one runs on the new. Nothing restarted.

**Rule.** What a change touches decides what happens:

| Changed | What happens |
|---|---|
| a plugin's files | **Live reload, nothing restarts.** The server, every worker and every page load the plugin's new code in place. Its objects switch over: calls already running finish on the old code (old work, at most 5 s), new calls wait and run on the new; tables and stored data stay. A view remounts in place, with its loading state for a moment; no page reloads. A plugin whose new code fails keeps its old code, and the others apply. Each apply also looks at the plugin folders again: a plugin added or removed there since is loaded or dropped by that apply. A built-in kind's `contract.ts` is not a plugin file here: `/v1` re-exports it, so it belongs to the base (next row). A third-party kind an importer pinned changes for that importer only when that importer bumps its pinned dependency. The plugins a release ships are installed: never watched or read again by an apply, they change only with an upgrade, which restarts p4. |
| the base: p4's shared code (`/v1`, `/v1/web`, `/v1/worker`, the things layer, and the built-in plugins' promised declarations they re-export: every built-in kind's `contract.ts`, the things', sessions' and providers' contracts) | **Restart needed.** The apply changes nothing of the base and answers "restart needed" with the changed files (`p4 apply` prints them). The server's restart applies it: every session's worker starts again and Durable resumes each session from what it stored (conversations go on, a tool call that was running runs again if it is `replay: "safe"`, chapter 2, and otherwise shows as interrupted, a parked approval stays parked, chapter 14); open pages reconnect and reload when the page base changed. An apply that could not compare the base (a file of it would not resolve, such as a syntax error in a server file) says "base not compared" with why, never a silent success, and compares again at the next apply. A release compares no base: its base changes only with an upgrade. |

**Why one shared copy.** Every facet imports p4 only through the four entry points (chapter 1), and each host process
holds one copy of that code, not one bundled into each plugin. There are two reasons:
- **One things layer:** kinds, contracts and references are the same objects for every plugin, so a `Workspace` or a
  `NotesKind` reference means the same in the coding app as in the notes plugin, and no plugin runs against an older
  copy of the API than its neighbours.
- **Size:** a copy per plugin would cost about 0.22 MiB per kind in every worker.

The price is the second row of the table: a change to the shared copy reaches everything that imported it, so it needs
a restart instead of reloading in place. Base changes are rare; plugin changes, the common case, never restart
anything. Nobody has to think about which is which: the apply decides from what changed and names the files when a
restart is needed.

*Two changes while Leo reads Groceries and Weekly shop's agent works: a plugin change reloads in place; a base change
asks for a restart, and after it Durable picks the session up where it was.*

```mermaid
sequenceDiagram
  participant A as Anna's page (owner)
  participant S as Server: p4 base
  participant W as Worker (Weekly shop)
  participant L as Leo's page
  A->>S: apply: the notes plugin changed
  S->>S: notes objects switch over: running calls finish on old code
  S-->>W: notes' worker facet reloads in place
  S-->>L: notes' view remounts in place, no page reload
  Note over S,L: nothing restarted
  rect rgb(255,244,229)
  A->>S: apply: /v1/worker changed (base)
  S-->>A: restart needed: src/api/v1/worker.ts
  A->>S: restart the server
  S->>W: the session's worker starts again
  W->>W: Durable resumes: conversations go on, safe calls replay
  end
  Note over L: page base unchanged: reconnects, no reload
```

## What happens when ...

**Anna withholds Write from Leo** (the mock above): one commit writes the ✕ row; the index reads Family again; Leo's
`Gives` gets a new answer (Read); the admission decides "Read's members only" and Chord seals the attempt; the page's
reference loses the writes; the add box goes. An `add` Leo had already sent is rejected by the seal.

**Anna unlinks Groceries while the agent adds "Milk"** (the deletion diagram): one commit removes the link, its grants,
the thing everywhere, and starts its delete. Run 1 clears the notes; the late add commits; the count drops to
zero; run 2 clears "Milk"; the job finishes. The agent's next `notes_list` doesn't name Groceries.

**The server restarts between the two runs.** The job's record is still there; at start its run runs again, which
clears "Milk". No call from before the restart can still be running.

## Recap

| Mechanism | What it guarantees |
|---|---|
| the things store, one commit per write | a change and the access it gives never disagree ([16 · Reference](16-reference.md)) |
| the access index | answers computed top down, kept per workspace, re-read only where a commit touched |
| `admitThing`, `Gives`, seals | a reference loses members the moment a tick goes; running calls are rejected |
| option R (a delete job, counted calls, rerun) | a late write is removed; a kind writes only a repeatable `deleted` |
| `evolveTable`, a kind's `version` with `Kind.evolve` and `tickMapping` | stored data and grants survive changes from p4's first lasting deploy on (the team's own; p4.mariozechner.at is an ephemeral test instance) |
| the links by sign-in | a revoke closes exactly that sign-in's open links, never another device's |
| live reload, restart needed | a plugin change restarts nothing; a base change is named by the apply and applied by a restart, after which pages reload and Durable resumes the workers |

Next: [16 · Reference](16-reference.md), every API by host with the chapter that introduces it.
