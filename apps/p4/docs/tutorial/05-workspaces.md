# 5 · Workspaces: Groceries, seen from below

## The use case

Groceries lives in Family. Anna's session "Weekly shop" sits right below Family (chapter 2), and its agent works with
the list without anyone moving the list there. Leo has his own place below Family, Kids' corner, where the groceries are
only in the way, so Anna hides them there. For Leo's birthday Anna makes a third workspace, Birthday, and links "Wish
list", the notebook Leo writes in Kids' corner, into it, so one notebook is in two places. Kim, the babysitter, is a
guest (invited to see only what a workspace gives visitors) in Weekly shop and in nothing above it (chapter 6 invites
her). She must not learn the names of the workspaces above it.

## What you'll learn

- **Workspaces:** places arranged as a tree, each of a **workspace kind** (`things.plain`, `sessions.session`) that
  decides what kind of place it is. Its
  reference: `useWorkspace`, `info`.
- **Links and things from above:** a thing is linked in one or more workspaces and shows in every workspace below
  (`useThings` with `from`, `linkThing`, `unlinkThing`, `useLinkable`, `AddThing`). The last link deletes the thing.
- **Moving a workspace:** `moveWorkspace` with its subtree in one commit, its report first (`moveReport`), and the
  page's `MoveDialog`, `useMoveDrop` and `useWorkspaceDrag`.
- **Hide and `showsThings`:** a workspace below can only take away what comes from above: `hideThing({ thing, shown })`
  and its default, `setShowsThings`.
- **Presence and workspace ticks:** being present lets you into a workspace with zero ticks; the six workspace ticks
  (Make, Link, Hide, Rename, Manage people, Manage ticks) only manage it.
- **Hidden names and inert ancestors:** a reader sees the names of the workspaces on their own path, inert ones
  included, and nothing names a workspace off it; `<FromLabel from />` names where a row comes from.

## What Anna and Kim see

*Kids' corner's What is here, as Anna: Leo's Wish list is linked here; Groceries comes from Family and is switched
off.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Kids' corner</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="h">What is here</div>
    <div class="row"><span class="badge k-notes">N</span> Wish list <span class="muted">· here</span></div>
    <div class="row"><span class="switch"></span> <span class="badge k-notes">N</span> Groceries <span class="muted">· from Family · hidden</span></div>
    <div class="row"><span class="switch on"></span> <span class="badge k-machine">M</span> This device <span class="muted">· from Pi</span></div>
    <div class="row"><span class="switch on"></span> Show things from above <span class="muted">(the default for new ones)</span></div>
    <div class="note">Only Hide holders see the hidden row. Leo, without Hide, sees no Groceries here at all.</div>
  </div>
</div>
```

*Weekly shop as Kim, a guest there: no workspace off her way here is named, not in a list and not on any row; her
crumbs name her own path, Pi and Family, as plain text she can't open.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs"><span class="muted">Pi › Family ›</span> <b>Weekly shop</b></span><span class="who">Kim</span></div>
  <div class="body">
    <div class="h">What is here</div>
    <div class="row"><span class="muted">Only what she is let in on here (chapter 6).</span></div>
    <div class="note">Kim's crumbs name the workspaces on her own path, Pi and Family, as text, never as links: levels on her way that open nothing. Anna's are links.</div>
  </div>
</div>
```

## A tree of workspaces

**Problem.** Groceries is needed in several places: in Family, where everyone adds to it, and in the session where an
agent shops with it. Copying the list into each place would give two lists that drift apart; asking people to open
Family whenever they work in the session would make the agent blind to it.

**Example.** Pi is the root. Anna made Family right below Pi, and below Family: Weekly shop (a session), Kids'
corner and Birthday. Groceries is linked in Family. Opened in Weekly shop, Groceries is the same notebook with the
same notes: it *comes down* from Family. The session's agent holds it as it holds things linked in the session itself.

**Rule.**
- **Every workspace has one contract, `Workspace`,** and the same workspace ticks. Workspaces are places, not things:
  what differs is the workspace's **workspace kind** (declared with `defineWorkspace`, chapter 12): Pi is
  `things.pi` (the root, never made), Family, Kids' corner and Birthday are `things.plain` (a plain place), Weekly
  shop is `sessions.session`, a **leaf**: it holds things and people, never workspaces.
- **A link puts a thing into a workspace.** A thing may be linked in several workspaces and lives as long as it has a
  link: the last unlink deletes it. A workspace isn't linked; its parent places it.
- **What is linked above shows below,** unless it is hidden on the way. Below, a workspace adds its own things and
  hides some from above. What comes from above only ever gets less.

*The Family tree: Groceries is linked once and comes down into the workspaces below unless they hide it; Wish list is
linked twice.*

```mermaid
flowchart TB
  PI["Pi<br/><small>things.pi, the root</small>"]:::things
  G["Groceries<br/><small>notebook, linked in Family</small>"]:::focus
  FAM["Family<br/><small>things.plain</small>"]:::things
  PW["Weekly shop<br/><small>sessions.session, a leaf</small>"]:::things
  KC["Kids' corner<br/><small>things.plain, Leo's place</small>"]:::things
  BD["Birthday<br/><small>things.plain</small>"]:::things
  W["Wish list<br/><small>notebook, linked twice</small>"]:::focus
  PI -- "below" --> FAM
  G == "link" ==> FAM
  FAM -- "Groceries comes down" --> PW
  FAM -. "Groceries hidden here" .-x KC
  FAM -. "setShowsThings off" .-x BD
  KC == "link" === W
  BD == "link" === W
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### Your kind doesn't change

The notes plugin of chapters 1 to 4 needs no change for any of this. Links, hides and presence are the things layer's
business. Two lines of chapter 1's code are why:

```ts
// excerpt: notes/server.ts
// chapter 1: every store call names the notebook, never the workspace
add: ({ text }, ctx) => store.add({ notebook: thing, text, author: caller }, ctx),
```

- **Key a kind's data by the thing.** Groceries opened in Family and in Weekly shop is one notebook with one set of
  rows. `implement` also gets `workspace` (where this caller holds the thing), but notes doesn't key anything by it.
- **The admission** (the server's check that lets a caller in and fixes what their reference has) **is per
  workspace:** Anna's reference to Groceries in Family and the agent's in Weekly shop are
  built from the ticks each holds there. That is the only thing that differs.

## Hiding what comes from above

**Problem.** A workspace below gets everything from above, and some of it doesn't belong there. Kids' corner is Leo's
place; a grocery list there is noise. But Groceries must stay in Family, so unlinking it is wrong.

**Example.** In Kids' corner, Anna switches Groceries off in What is here. Groceries is still linked in Family and
still shows in Weekly shop; in Kids' corner it is gone for everyone except the holders of Hide there,
who see it as a hidden row with its switch. In Birthday she goes further: she switches off "Show things from above",
so nothing that comes down from Family or Pi shows there unless switched on one by one; Birthday shows only what is
planned there.

**Rule.**
- **`hideThing({ thing, shown })`** on the workspace switches one thing from above off (`shown: false`) or on again. It
  needs the workspace tick **Hide** there.
- **`setShowsThings({ shown })`** sets the default for things from above in that workspace; a thing's own switch wins
  over the default. A workspace kind declares where it starts (`showsThings`; the coding app's projects
  start with `true`, chapter 12).
- **A hide applies to everyone, agents included,** in that workspace and below. To take a thing away from one person
  or from the agents only, use ticks (chapter 7).
- **Hidden rows show only to Hide holders,** in every list, so they can switch them back.

## Who is in a workspace: presence

**Problem.** If looking around a workspace needed ticks, every new member would need a row of ticks before they saw
anything, and every workspace below would need them again.

**Example.** Leo is in Family (chapter 6 shows how). Without a single workspace tick he sees Family, the workspaces
below it that he is present in (Weekly shop, Kids' corner, Birthday), and every thing there he holds a tick on:
Groceries in Family, because notebooks give Everyone here Read and Write. People come down like things: being present
in Family makes him present in every workspace below, unless someone hides him there (chapter 6).

**Rule.** A workspace lets in **everyone present** (put in, from above, or through a group) with zero workspace ticks.
They get its `info` (name, workspace kind, where it sits) and `makes` (chapter 4). What they may do with each thing
there is decided by their ticks on that thing (chapter 3). The workspace ticks only manage the workspace:

| Workspace tick | Gives (on `Workspace`) | In the Family tree |
|---|---|---|
| **Make** (`@make:<kind>`, ...) | entries in `makes`, and `makeThing` (chapter 4) | Anna makes Wish list in Kids' corner, for Leo |
| **Link** (`link`) | `linkThing`, `unlinkThing`, `moveThing` (things); `removeWorkspace`, `archiveWorkspace` (a workspace right below, chapter 13) | Anna links Wish list into Birthday |
| **Hide** (`hide`) | `hideThing`, `setShowsThings`; hidden rows in lists | Anna hides Groceries in Kids' corner |
| **Rename** (`rename`) | `renameThing({ thing, name })`, `setView({ thing, view })` (things); `renameWorkspace({ workspace, name })`, `setWorkspaceView({ workspace, view })` (a live workspace right below) | Anna renames Kids' corner, on Family |
| **Manage people** (`managePeople`) | invite, put in, take out, hide people, make groups | chapter 6 |
| **Manage ticks** (`manageTicks`) | `setTick` on the workspace and every thing here | chapter 7 |

- **Workspace ticks don't come down.** Holding Manage people in Family gives nothing in Kids' corner. Anna holds every
  workspace tick everywhere anyway, by a route of her own: she is the owner of this Pi (chapter 4). Had Gran made
  Family, Gran's workspace ticks there would stop at Family's edge.
- **The maker of a workspace** is put in and gets every workspace tick that fits them, plus `@make:*` there. Anna made
  Kids' corner, and nobody else holds a workspace tick in it yet, so for now only she may hide things there; chapter 7
  gives Leo Make, Link and Hide in his own place.
- **Rename acts on the parent:** Kids' corner is a workspace right below Family, so renaming it is
  `renameWorkspace({ workspace: kidsCorner, name })` on Family's `Workspace` (a workspace is no thing: `renameThing`
  takes things only).

*Who gets what in Kids' corner: presence lets Leo in; his ticks on each thing decide what he may do with it; workspace
ticks manage the workspace.*

```mermaid
flowchart TB
  P["Leo present in Family<br/><small>comes down to Kids' corner</small>"]:::focus
  WS["Kids' corner<br/><small>info, makes: for everyone present</small>"]:::things
  T["ticks on Wish list<br/><small>Read, Write: what he may do</small>"]:::plugin
  WT["workspace ticks<br/><small>Make, Link, Hide, ...: none yet</small>"]:::later
  P == "lets in, zero ticks" ==> WS
  WS -- "things he holds a tick on" --> T
  WS -. "manage it (chapter 7 gives some)" .-> WT
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## Links: one thing in two places

**Problem.** Birthday is beside Kids' corner, not below it, so Wish list doesn't come down into it. Anna wants to plan
gifts next to the list Leo keeps, and Leo should keep writing in the same notebook.

**Example.** In Birthday, Anna opens the add dialog's Link tab. It offers Wish list, because she may link it where it
is now (she holds Link in Kids' corner) and may link here. After the link, Wish list is in both places: Leo's new
"Lego train" shows in Birthday at once.

**Rule.**
- **`linkThing({ thing })` checks both ends:** Link in the workspace it goes into, Link where the thing is linked now,
  and the thing not hidden in any workspace between.
- **A new link starts with the kind's default ticks there:** notebooks give Everyone here Read and Write in Birthday
  too. `linkThing` takes `without` like `makeThing` does, to leave some of them out.
- **`unlinkThing({ thing })`** removes one link and the ticks written there, and answers `{ kind: "removed" }` or
  `{ kind: "deleted" }`: the last link deletes the thing, and the kind's `deleted` hook clears its data (chapter 1). A
  page that asked the person to confirm passes what they confirmed, `expect: "remove"` or `"delete"`, so a link that
  went meanwhile can't turn a confirmed Remove into a Delete (chapter 13).
- **A thing from above can't be unlinked below;** hide it instead.
- **Moving is one commit:** `moveThing({ thing, from })` on the destination's `Workspace` takes the link at `from` (with
  its ticks there) and links the thing here with the kind's default ticks, checked at both ends as `linkThing` is. The
  thing never has zero links, so its `deleted` hook doesn't run.

## Moving a workspace

**Problem.** Birthday sits beside Kids' corner. Anna thinks about moving it into Kids' corner, where Leo spends his
time. Remaking it there would lose its links, ticks and every note's history; and a move changes what comes down to
it, which she should see before she agrees.

**Example.** Anna drags Birthday onto Kids' corner (or picks Move to in its menu). The page reads the move's report
first: Groceries would stop coming to Birthday, because Kids' corner hides it; nobody loses Birthday, since everyone in
it is in Family. Since the move takes something, the Move dialog opens on Kids' corner and says so; she cancels. Had
nothing been lost, the drop would have moved Birthday at once, with an Undo.

**Rule.**
- **`moveWorkspace({ workspace, to })`** on the `Workspace` of its parent moves a live workspace right below, with
  everything below it, to right below `to`, in one commit: Link where it is and at `to`, `to` neither it nor below
  it, a place its kind may go (`madeIn`, not a leaf). Ids, links, ticks, members and fixed things stay.
- **What came down from the old place stops, the new place's starts:** things, hides and ✕s of the old chain no longer
  apply, the new chain's do; people present only through the old parent lose it. Choices that name a thing no longer
  coming down (a session's machine) stay and read as unavailable until re-picked.
- **`moveReport({ workspace, to })`**, under the same check, says what the move takes: the lost things (named where the
  reader is let in on them, else counted), who loses it, the group uses removed, and the stored choices naming a lost
  thing. A thing replaced by another of its kind (a nearer Defaults) is no loss.
- **On the page:** `MoveDialog` (destination, report, the kinds' options, Move) and `useMoveDrop` (a drop: at once with
  an Undo when nothing is lost, else the dialog); `useWorkspaceDrag` gives rows their drag props. An open page on
  something that moved follows its new address; an old link opened cold is Not available.

```tsx
// excerpt: page code, Move to in a workspace row's menu
const [moving, setMoving] = useState(false);
{moving ? <MoveDialog kind={row.kind} onClose={() => setMoving(false)} parent={family} workspace={birthday} /> : null}
```

## Hidden names and inert ancestors

**Problem.** Saying where something is can leak a workspace's name. A row "Groceries · from Family" is harmless for
Leo, who is in Family. But Family also holds a workspace "Acme acquisition" Kim isn't in: listing it to her, or naming
its session's agent, would tell her a deal exists.

**Example.** Kim is a guest in Weekly shop and in nothing above it. Family and Pi are on her way there, so she holds
them **inert**: `useWorkspace(family)` answers with `info { present: false, id, name: "Family", kind, parent }` and
`children` that lead toward Weekly shop only, and nothing else (no `makes`, no methods, no thing lists). Her crumbs
and an app's path rows read Pi › Family › Weekly shop, Pi and Family as plain text: levels that open nothing. Acme
acquisition never shows: it isn't on her way. Agent authors follow the same rule (`useAgentName`, chapter 1): a
session's name only for people present in that session, else "an agent".

**Rule.** A person sees the names of the workspaces on their own paths (present there, or inert on their way to
where they are), and nothing else: the **hidden-names rule**. Rows say where they come from by an id (`from`: `null`
for here, else a workspace above on the reader's path), and the page names it through its own hold:

```ts
// excerpt: @earendil-works/p4/v1
type WorkspaceInfo =
  | { present: true; id: string; name: string; kind: string; parent: string | null; /* view, facts, ... */ }
  | { present: false; id: string; name: string; kind: string; parent: string | null };   // inert
```

Draw a row's origin with `<FromLabel from={row.from} />` ("Set here", or "from Family" named through Family's hold)
and you can't leak a name by mistake.

## The code

Two pieces a plugin or app writes on the page; everything else (What is here, the add dialog) is built in. Both are
generic parts of every session's settings screen, so the code is the same for Weekly shop and for a coding session
(chapter 12).

### `context-list.tsx`: the things from above, with Hide switches

```tsx
// sessions/context-list.tsx
import { withTicks } from "@earendil-works/p4/v1";
import { compareNames, FromLabel, useAction, useMessages, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** A workspace's Context list: the things that come down from above, each with its Hide switch. */
export function ContextList({ workspace }: { workspace: string }) {
  const above = useThings(workspace, { from: "above" });         // whole, only things the person is let in on
  const held = useWorkspace(workspace);             // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const hide = ws && withTicks(ws, "hide");                       // absent without Hide here
  const action = useAction();
  const { t } = useMessages(messages);
  if (above.kind !== "ready") return null;
  return (
    <section>
      {[...above.rows].sort(compareNames).map((row) => (
        <label key={row.id}>
          <input type="checkbox" checked={!row.hidden} disabled={hide === undefined}
            onChange={(e) => hide && action.run((ctx) => hide.hideThing({ thing: row.id, shown: e.target.checked }, ctx))} />
          {row.name} <small><FromLabel from={row.from} /></small>
        </label>
      ))}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}
```

- **`useThings(workspace, filter)`** lists things linked here or coming down, whole and live (a workspace holds tens),
  nearest last; the page sorts them by name with `compareNames`. The filter takes `from: "here" | "above"` and `of`, a
  kind or an interface (the declaration itself, `{ of: NotesKind }`). It answers `{ kind: "loading" }`, `{ kind:
  "denied" }` or `{ kind: "ready", rows }`.
- **A thing row** is `{ id, kind, implements, name, view, from, level, hidden, available, letIn, fixed }`: `from` `null`
  for a thing linked here, else the id of the workspace above it comes from, `level` that workspace's depth (Pi 0).
  `hidden` rows come only to Hide holders, so a person without Hide never sees a switch for something they can't see
  anyway.
- **`useWorkspace(workspace)`** answers `{ kind: "loading" }`, `{ kind: "denied" }` or `{ kind: "ready", ref }`, like the
  lists; `ref` is the workspace's `Workspace` reference as the person.
- **`withTicks(ws, "hide")`** narrows the workspace reference by Hide, typed with what it gives, as chapter 3 narrowed
  a notebook's: without Hide the switches are disabled, and a hand-made call would find no `hideThing` on the
  reference. The methods are named apart from the ticks (`hideThing`, not `hide`): one name is never both a member and
  a tick, because `granted` holds both.
- **Only things the person is let in on:** a thing nobody is let in on as a person (the coding tools, chapter 12) is
  missing here. Chapter 12 adds the management listing, which gives Hide holders bare rows for those too.

The default for things from above has its own switch in the built-in `<WhatIsHere workspace />`, which calls
`setShowsThings({ shown })` (Hide). Use What is here wherever a full list fits; write a list like the one above only
where an app needs fewer rows or another look.

### Linking: the add dialog

The add dialog makes (what `makes` offers, chapter 4) and links (what the person may link here):

```tsx
// excerpt: page code
import { AddThing } from "@earendil-works/p4/v1/web";
import { NotesKind } from "@earendil-works/p4/v1";            // p4 promises every built-in kind

// Birthday's "Add a notebook" button: make a new one, or link one from elsewhere (Leo's Wish list)
{adding && (
  <AddThing workspace={birthday} of={NotesKind} onAdded={() => setAdding(false)} onClose={() => setAdding(false)} />
)}
```

What its Link tab does underneath, with the same calls any page may use:

```tsx
// excerpt: page code
// in the component, beside the other hooks:
const linkable = useLinkable(birthday, { of: NotesKind });       // Wish list: Anna has Link where it is now
const held = useWorkspace(birthday);                             // loading | denied | ready { ref }
const ws = held.kind === "ready" ? held.ref : undefined;
const link = ws && withTicks(ws, "link");                        // absent without Link in Birthday
const action = useAction();

// in the JSX, per linkable row: a click links it (the notes kind's default ticks are written here)
{link && <button onClick={() => action.run((ctx) => link.linkThing({ thing: row.id }, ctx))}>{t("link")}</button>}
```

- **`useLinkable`** lists the things the person may link here: let in on the thing where it is linked now, Link
  there, Link here, nothing hidden between, never a fixed thing. It answers like `useThings`, whole; the page filters it
  by what is typed (`matchesWords`).
- **`AddThing` offers linking with Link alone,** without Make: linking makes nothing new.

### Where a workspace sits

A header that says where the open workspace sits reads `info.parent`, its parent's id (`null` for Pi):

```tsx
// excerpt: page code
const held = useWorkspace(workspace);
const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);   // { present, name, parent, ... }
<h1>{info?.parent && <FromLabel from={info.parent} />} › {info?.name}</h1>
```

## What happens when ...

**The agent in Weekly shop lists notebooks.** The session's worker holds every thing its agent is let in on in the
session, linked there or coming down. Groceries comes down from Family with the Agents row's Read and Write (the cells
Anna ticked in chapters 2 and 3), so the notes part of chapter 2 is called with it, and `notes_list` answers it beside
Hardware store (also from Family) and Picnic, which the agent made in the session (chapter 4). Nothing in the part knows
that Groceries lives one workspace up.

**Had Anna hidden Groceries in Weekly shop** (she doesn't: the next chapters need it there), `hideThing({ thing:
groceries, shown: false })` would commit on the server. In Weekly shop the thing would be hidden for everyone, so the
session's held list would lose it. The worker would call the notes part again, with Hardware store and Picnic;
`notes_read` and `notes_write` keep working on those, and a call naming Groceries is refused at the call because the
reference is gone. `hideThing({ thing, shown: true })` undoes it.

*A hide reaches a running session: the held list changes, the harness part is called again, Groceries' tools go.*

```mermaid
sequenceDiagram
  participant P as Anna's page
  participant S as Server: things store
  participant W as Worker (Weekly shop)
  P->>S: hideThing({ thing: groceries, shown: false })
  rect rgb(255,244,229)
  Note over S: one commit: Groceries hidden in Weekly shop
  S-->>W: held list changes: Groceries gone
  end
  W->>W: notes part called without Groceries
  S-->>P: What is here: Groceries hidden (Anna has Hide)
```

**Anna unlinks Wish list from Birthday.** One link goes, with the ticks written in Birthday. Wish list stays in Kids'
corner with all its notes. Had she unlinked it in Kids' corner too, that last unlink would delete the notebook, and
notes' `deleted` hook would clear its rows.

**Kim opens Weekly shop.** Her page holds the session's `Workspace`; `info.parent` is Family's id, which she holds
inert, so a header like the one above reads "from Family › Weekly shop". She sees the things she is let in on there
(chapter 6 says which); Acme acquisition, beside Weekly shop, she never sees.

## Recap

| API | What it does |
|---|---|
| `Workspace`, `things.plain`, `sessions.session` | every workspace's one contract; a workspace kind decides the kind of place ([reference](16-reference.md)) |
| `useWorkspace(workspace, { follow? })`, `info`, `children` | a workspace's reference as the person (`loading`, `denied` or `ready`; inert on the way to where they are); `info` is tagged by `present` (`{ present: true, id, name, kind, parent, view, showsThings, showsPeople, ... }`, `view`: its Opens with; inert: `{ present: false, id, name, kind, parent }`); `children` the workspaces right below, followed only while followed: named by the hold (`{ follow: ["children"] }`) or watched |
| `useThings(workspace, { from, of })` | things here and from above that the person is let in on, whole and live, nearest last |
| `Workspace.linkThing({ thing, without? })`, `unlinkThing({ thing, expect? })`, `moveThing({ thing, from, without? })` | one thing in several workspaces; the last unlink deletes it, the answer says which; a move in one commit (Link) |
| `Workspace.moveWorkspace({ workspace, to })`, `moveReport({ workspace, to })`; `MoveDialog`, `useMoveDrop`, `useWorkspaceDrag` | move a workspace right below with its subtree in one commit (Link here and at `to`), what it takes read first; the page's dialog, drop rule and drag props |
| `useLinkable(workspace, filter)`, `AddThing` | what the person may link here; the add dialog that makes or links |
| `Workspace.hideThing({ thing, shown })`, `setShowsThings({ shown })`, `showsThings` | take away what comes from above, one thing or by default (Hide) |
| `Workspace.renameThing({ thing, name })`, `setView`; `renameWorkspace({ workspace, name })`, `setWorkspaceView` | rename things here, and a live workspace right below (Rename) |
| Make, Link, Hide, Rename, Manage people, Manage ticks | the workspace ticks: they manage a workspace and never come down |
| `<FromLabel from />`, `compareNames`, `<WhatIsHere workspace />` | where a row comes from, named on the reader's own path; a whole list sorted by name; the built-in list |

Next: [6 · People](06-people.md), where Kim joins as a guest, Kids becomes a group, and Leo is hidden in Birthday.
