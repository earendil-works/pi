# 12 · An app: the coding app

This chapter teaches the coding app as built ([ERNDL-1275 The coding and project workspace kinds and the app
view](https://linear.app/earendil/issue/ERNDL-1275),
[ERNDL-1277 The rail](https://linear.app/earendil/issue/ERNDL-1277),
[ERNDL-1278 The session pane and tool cards](https://linear.app/earendil/issue/ERNDL-1278)): no seeds; a project's start
folder its fixed Defaults, made in its own commit (target §8, "Things a workspace is made with"); the rail over a
level's `children` and a Selection, held by the app's frame, with the read mark and the status mark of [ERNDL-1276 p4:
sessions in lists: read marks, unread and status marks over World views](https://linear.app/earendil/issue/ERNDL-1276);
the session frame with the app's own registry of session parts. Coding comes with its fixed coding tools (the tools
plugin's kind, [ERNDL-1268 Coding Tools](https://linear.app/earendil/issue/ERNDL-1268)); its subagents come with
[ERNDL-1266](https://linear.app/earendil/issue/ERNDL-1266) (planned); the flat settings screens come with
[ERNDL-1279 p4: Coding app: flat settings screens](https://linear.app/earendil/issue/ERNDL-1279); kinds that declare no
view ids [ERNDL-1404](https://linear.app/earendil/issue/ERNDL-1404) (planned).

## The use case

Anna wants one place for coding: a **Coding** workspace that holds what every coding session shares (her logins, the
coding tools, base instructions, subagents, skills, session defaults), with a **project** per repository below it (p3,
pi-mono), each with its own folder, model and rules, and the sessions inside the projects. She wants a rail on the left
listing projects and their sessions with live status, and one settings screen per level: Coding, a project, a session.
She gives Coding its own session defaults with the model gpt-5.5 (until then Pi's apply), and later lets Coding follow
Pi again; each project keeps defaults of its own (its folder). In Deploy fix she switches the skills from above off for
that session only.

## What you'll learn

- **Workspace kinds:** your own kinds of workspace with `defineWorkspace` (`leaf`, `madeIn`, `input`,
  `defaultTicks`), registered on the server with `workspaceServer`, and a `making` that turns a make input into a fixed
  thing.
- **An app:** `appView` anchored to a workspace kind (`root: Coding`), what it gets (`AppProps`: `{ root, path, focus,
  route }`), the address that picks it (`?app=`, the path's nearest anchored app) and which view opens when no app
  draws (the View menu, `?view=`); the main area by focus.
- **The rail:** a level's `children`, a Selection registered by name (`defineSelection`, `serveSelections`,
  `useSelection`), `SessionMark`; held by the app's frame, so a phone's drawer reopens with nothing to fetch; and a
  third-party sidebar, "Active sessions", built from the same public API.
- **The session frame:** the app's own registry of session parts (`CodingSessionParts`), a contributed header item,
  and the read mark the frame writes from the transcript's `onShown`.
- **Flat settings screens:** one generic screen per level in the app's piece (`-/~settings`): every kind that stacks
  `nearest` (session defaults among them) read as `useThings`' last row not hidden (met in chapter 11), its Settings
  part embedded (`ThingPart`, `readOnly` from above), "Override here" through `AddThing` and "Use inherited"; the
  management listing (`useManagedThings`) for the From above switches.

## What Anna sees

*The coding app on Coding's settings screen (the start's gear): the rail beside it; Pi's defaults apply, read-only.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › <b>Coding</b></span><span class="who">Anna · Coding ▾</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">Projects</div>
      <div class="row"><span class="badge k-workspace">p</span> p3 <span class="btn">+</span></div>
      <div class="row"><span class="dot run"></span> Deploy fix</div>
      <div class="row"><span class="badge k-workspace">p</span> pi-mono <span class="btn">+</span></div>
      <div class="h">Sessions</div>
      <div class="row"><span class="dot"></span> Scratch</div>
    </div>
    <div class="main">
      <div class="h">Settings of Coding <span class="btn">All settings</span></div>
      <div class="h">Applies here · Session defaults</div>
      <div class="row">Defaults <span class="muted">from Pi</span></div>
      <div class="row">Model <span class="chip">none</span> Where <span class="chip">a folder of its own</span>
        Shared <span class="switch on"></span></div>
      <div class="row"><span class="btn">Override here</span></div>
      <div class="h">Here</div>
      <div class="row"><span class="badge k-notes">I</span> Base instructions</div>
      <div class="h">Model providers</div>
      <div class="row">OpenAI (anna@…) <span class="muted">set here</span>
        <span class="btn">Add a model provider</span></div>
      <div class="note">From above and People follow; a session's screen is the same, at its level (next mock).</div>
    </div>
  </div>
</div>
```

*Deploy fix's Context list: things from above, each with a Hide switch, including ones Anna can't open as a person.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › p3 › <b>Deploy fix</b></span>
    <span class="who">Anna · Coding ▾</span></div>
  <div class="body">
    <div class="h">From above</div>
    <div class="row"><span class="switch on"></span> Coding tools <span class="muted">· from Coding</span></div>
    <div class="row"><span class="switch on"></span> Base instructions <span class="muted">· from Coding</span></div>
    <div class="row"><span class="switch"></span> Skills <span class="muted">· from Coding · hidden here</span></div>
    <div class="row"><span class="switch on"></span> OpenAI (anna@…) <span class="muted">· from Coding</span></div>
    <div class="row"><span class="switch on"></span> Project rules <span class="muted">· from p3</span></div>
    <div class="note">Coding tools give people no tick: the row is a bare row of the management listing.</div>
  </div>
</div>
```

## The concept

### An app, anchored to a workspace kind

**Problem.** Workspaces so far were plain ([chapter 5](05-workspaces.md)): a box for things and people. The coding app
needs workspaces that know what they are: a project only inside Coding, with a folder; everyone in a project allowed to
start sessions without anybody ticking boxes first.

**Example.** The coding plugin declares two workspace kinds (every workspace has the one contract `Workspace`; its
workspace kind says what it is, [chapter 5](05-workspaces.md)): `coding.coding` and `coding.project`. Project
declares `madeIn: ["coding.coding"]` (so "New project" appears only in Coding), a make input with the folder, and
default ticks giving everyone in a project Make for sessions and notebooks. The coding app itself is a page part,
`appView(self, { app: "coding.app", ..., root: Coding })`: wherever a Coding workspace is on an address's path, the
coding app draws the main area, so Coding, a project and a session all show in it, its own way.

**Rule.** Workspace kinds differ by data (leaf, make input, `madeIn`, default ticks) and by their hooks: Coding's
`making` names its coding tools and subagents as fixed things, a session's its agent thing (chapter 11). All share the
`Workspace` contract and the same workspace ticks. Which workspace kind anchors which app is the page's (`appView`'s
`root`); the server never reads it.

*The coding app's tree: what every session shares lives in Coding, a project's own things in the project; the
session's agent thing comes with the session's own commit.*

```mermaid
flowchart TB
  subgraph SERVER["Server"]
    direction TB
    PI["Pi (things.pi)<br/><small>This device, vault, logins</small>"]
    CO["Coding (coding.coding)<br/><small>the coding app's root</small>"]
    CS["Coding's things<br/><small>coding tools, subagents (fixed); defaults, instructions, ...</small>"]
    P3["p3 (coding.project)<br/><small>madeIn coding.coding</small>"]
    PS["p3's things<br/><small>Defaults, Project rules</small>"]
    DF["Deploy fix (sessions.session)<br/><small>leaf</small>"]
    AG["Agent<br/><small>fixed thing</small>"]
  end
  PI -- "contains" --> CO
  CO -- "linked" --> CS
  CO -- "contains" --> P3
  P3 -- "linked" --> PS
  P3 -- "contains" --> DF
  DF == "making: fixed" ==> AG
  class CO,P3 focus;
  class PI,DF things;
  class CS,PS,AG plugin;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### What a new workspace starts with

**Problem.** Every session below Coding needs the coding tools and the subagents, and a new project should come with
Defaults and Project rules. Making things after the workspace's commit needs a hook retried until it succeeds, with
keys so a retry makes nothing twice and a thing people removed doesn't come back.

**Rule.** What a workspace comes with, its `making` names in `things`, made in its own commit, no retry needed. A
thing with `fixed: true` is the workspace's for good, like a session's agent thing (chapter 11): a project's Defaults,
made from its make input (the folder, the machine, the model), so every session made in it starts in that folder;
Coding's coding tools and subagents once their kinds are registered (made only by plugins, linked in Coding only, and
every session below gets them from above unless it hides them; a fixed thing whose kind isn't registered would refuse
the make, so each entry comes with its kind's item). A thing with `fixed: false` is a starter thing, an ordinary thing
from then on: people may change, remove or move it. Work that must come after the commit is the workspace kind's
`made`, retried until it succeeds as a thing kind's is ([ERNDL-1408 p4: starter things an app's workspace comes with
(not fixed), and work after a workspace's make](https://linear.app/earendil/issue/ERNDL-1408)).

### The rail: who sees which session

**Problem.** A rail lists the sessions of the projects a person is present in, with their activity: working, failed,
unread, last activity. Must a reader be let in on a session's agent thing to see that much? Example: Anna's
session "Billing audit" in p3 is shared, so Leo is present in it from above, but Anna withheld Read and Send from
Everyone on its agent thing, and Leo has no other route to it.

**Rule.** Presence shows a session's activity. Leo sees Billing audit's row with its marks, sorted by its activity like
any other; he can't read its transcript, write to its agent or stop it, which its agent thing's ticks guard, and the
row carries no transcript text and no failure's detail. A session that must hide its activity is private
(`shared: false`, chapter 11): people from above aren't present in it, so it has no row for them at all. Lists never
read the agent thing: a session is a row of the things layer's World (things-decisions 194), with the facts and summary
its agent thing publishes after its commits, and reading it never starts a worker.

*Leo's rail in p3: his own sessions and Anna's shared ones with their marks; Rotate keys, private, not at all.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Coding › <b>p3</b></span><span class="who">Leo</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">p3 <span class="btn">+</span></div>
      <div class="row"><span class="dot run"></span> Deploy fix</div>
      <div class="row"><span class="dot"></span> <b>ERNDL-1193</b></div>
      <div class="row"><span class="dot run"></span> Billing audit</div>
    </div>
    <div class="main"><div class="note">Billing audit shows its activity; opening it, Leo gets its Settings and no transcript.</div></div>
  </div>
</div>
```

*The rail's data: a level's `children`, whole, and a Selection the coding app registers on the server; both held by
the app's frame, the rail drawing from them.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Leo"]
    FRAME["the app's frame<br/><small>useWorkspace(level).children,
      useSelection(ActiveSessions, { under: coding })</small>"]
    RAIL["the rail<br/><small>sidebar or drawer: renders what the frame holds</small>"]
  end
  subgraph SERVER["Server"]
    VIEWS["Selection<br/><small>coding.active-sessions (serveSelections)</small>"]
    ROWS[("session rows Leo is present in<br/><small>touchedAt, attention, summary, his marks</small>")]
    AG["agent things<br/><small>publish facts after their commits</small>"]
  end
  FRAME -- "names the Selection and the scope" --> VIEWS
  VIEWS == "working, failed or unread; by touchedAt" ==> ROWS
  AG -. "row facts" .-> ROWS
  ROWS -. "live rows" .-> FRAME
  FRAME -- "context" --> RAIL
  class VIEWS focus;
  class FRAME,RAIL plugin;
  class AG things;
  class ROWS store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### The app holds its rail

**Problem.** On a phone the rail is a drawer: closed, its components unmount. If the rail held its own lists, every
reopening would hold Coding and each expanded project again and wait for their rows. **Rule.** An app holds what its
persistent chrome shows at its root, for the app's whole life: the coding app's frame holds Coding's `children`, each
level row's workspace, an expanded level's `children`, which levels are expanded, and the Active Selection (on the
app's own screen, so one list serves every navigation inside the app). The rail, in the sidebar or the drawer, only
renders from it. Closing and reopening the drawer sends nothing, and an expanded project's sessions show at once. It
uses the hooks every page uses (`useWorkspace`, `useWatch`, `useSelection`), called in the frame and passed down by
context: no cache of its own.

### Flat settings screens

**Problem.** Coding wants its own session defaults, but should start from Pi's, and going back must be one click. And
a session should be able to switch off something that comes from above without touching it for everyone else.

**Example.** Anna presses the gear on the app's start: the app's piece becomes `-/~settings` (a history entry; Back
returns) and the main area shows Coding's settings screen. Its session defaults read "from Pi", read-only: they are
Pi's, edited on Pi's screen. "Override here" opens the add dialog on the defaults kind; its form starts with Pi's
values, Anna picks gpt-5.5 and makes Coding's own Defaults, with every field. The row now reads "set here", with Save
and "Use inherited", which unlinks them again. On p3's screen the defaults are p3's own and fixed (its folder, made
with the project): Save for whoever holds Edit, no "Use inherited". On Deploy fix's screen they read "from p3"; in its
From above, Anna switches Skills off: that hides the skills thing in Deploy fix only.

**Rule.** Each control on a level's screen maps to a thing:
1. **Read the nearest** thing of that kind at or above that isn't hidden there, labelled by where it comes from ("from
   Pi"). A nearer one the person isn't let in on doesn't show in `useThings`, so the screen shows the next one up (the
   server's own resolution, a session make's defaults, is unaffected).
2. **Write to the thing here.** With none here, "Override here" makes one, prefilled with the values from above.
   "Use inherited" unlinks the one here. A thing from above shows read-only.
3. **Session defaults are one whole thing:** model, location, shared and opensWith are all set; no per-field mixing.
   Their kind stacks `nearest` ([chapter 8](08-contributions.md)): one per workspace, and only the nearest applies.
4. **Switches on things from above are Hide switches** at that level.
5. **Each control needs its tick:** saving needs the thing's Edit, "Override here" Make, "Use inherited" Link, a
   switch Hide.

The screen is generic: it imports no kind. Session defaults show because their kind stacks `nearest`; a plugin's own
nearest-stacking kind shows the same way, with its own Settings part.

*"Override here" on Coding: the page reads the nearest defaults, makes Coding's own with every field, and the nearest
moves.*

```mermaid
sequenceDiagram
  participant P as Anna's page (Coding's screen)
  participant W as Server: Workspace (Coding)
  participant S as Server: things store
  P->>S: useThings(coding)
  S-->>P: rows nearest last: Pi's Defaults (from: Pi), This device (from: Pi), Coding's own things (here)
  P->>P: the defaults' make step (AddThing): its form starts from Pi's values
  rect rgb(255,244,229)
  P->>W: makeThing({ kind: "sessions.defaults", input: { defaults: { ...Pi's, model: gpt-5.5 } } })
  W->>S: commit: Coding's Defaults (one per workspace)
  end
  S-->>P: live update: Coding's own comes last (from: null)
  P->>W: later, "Use inherited": unlinkThing({ thing })
```

## The code

The coding plugin: `contract.ts`, `server.ts`, `web.tsx`, the project's make step, the app with its rail and session
frame, and the settings screen. The transcript and its composer are the transcript plugin's
(chapter 11).

### `coding/contract.ts`: the two workspace kinds

```ts
// coding/contract.ts: the coding plugin's workspace kinds: Coding (shared things, projects and sessions below) and a
// project with a start folder.

import {
  defineWorkspace, makeTick, ModelChoiceOrNull, NotesKind, obj, opt, SessionWorkspace, type Static, str,
} from "@earendil-works/p4/v1";

/** Coding: projects and sessions below it; everyone present may make a project or a session right here. */
export const Coding = defineWorkspace("coding.coding", {
  leaf: false,
  makers: "people",
  input: obj({}),
  defaultTicks: { everyone: [makeTick({ name: "coding.project" }), makeTick(SessionWorkspace)] },
});

/** A project's make input: its start folder (a full path, as a session's location takes it), machine, model. */
export const ProjectInput = obj({
  folder: str({ min: 1, max: 4096, pattern: "^/" }),
  machine: opt(str({ min: 1, max: 200 })),
  model: opt(ModelChoiceOrNull),
});
export type ProjectInput = Static<typeof ProjectInput>;

/** A project, only inside Coding; everyone present may make sessions and notes there. */
export const Project = defineWorkspace("coding.project", {
  leaf: false,
  makers: "people",
  madeIn: [Coding.name],
  input: ProjectInput,
  defaultTicks: {
    everyone: [makeTick(SessionWorkspace), makeTick(NotesKind), "link", "hide", "rename"],
    agents: [makeTick(NotesKind)],
  },
});
```

- **`madeIn: [Coding.name]`** keeps "New project" out of every other workspace's `makes`. Coding has none, so it may
  be made in any non-leaf workspace: Pi's Add dialog (or Super Admin's "New") offers it to whoever has Make for it
  there ([chapter 13](13-super-admin.md)).
- **No app in the declaration:** the coding app anchors itself to Coding on the page (`appView`'s `root`, below), so
  the server reads nothing of it, and a guest of one session gets the app from her own path, Coding an inert row of it.
- **No view ids in the declaration:** a workspace kind's `workspacePage` registration is its one list of views; Coding
  and a project register none (the coding app draws them).
- **Everyone in Coding may make a project or a session there; everyone in a project sessions and notebooks, Link,
  Hide and Rename.** Leo can start a session in p3, hide what comes down into p3, rename p3's sessions. Manage people
  and Manage ticks go only to the maker and whom they give them to; the declaration refuses them in
  `defaultTicks.agents`.
- **`makeTick({ name: "coding.project" })`:** Coding comes first (Project's `madeIn` names it), so its default ticks
  name the project kind by its name.
- **The folder is a full path,** because the Defaults' location takes one; `~` would be refused at the make.
- **`NotesKind` comes from `/v1`,** like every built-in kind: the coding plugin never imports the notes plugin's files.

### `sessions.defaults`: what a new session starts with

The sessions plugin declares the session defaults kind; each level may have one (its `one` thing in Pi is the start).

```ts
// excerpt: sessions/contract.ts
// the whole nearest defaults thing applies to a new session
export const SessionDefaults = obj({ model: ModelChoiceOrNull, location: LocationOrNull, shared: bool(), opensWith: ViewOrNull });
export const SessionDefaultsKind = defineThing("sessions.defaults", {
  version: 1,
  makers: "people",
  stacking: "nearest",
  state: { defaults: SessionDefaults },
  methods: { set: method(obj({ defaults: SessionDefaults })) },
  ticks: {
    read: { label: m("tickRead"), for: "people", gives: ["defaults"] },
    use: { label: m("tickUse"), for: "agents", gives: ["defaults"] },
    edit: { label: m("tickEdit"), for: "people", gives: ["read", "set"] },   // Edit includes Read
  },
  defaultTicks: { everyone: ["read"], agents: ["use"] },          // edit: the maker and the owner only
  input: obj({ defaults: SessionDefaults }),
  one: { name: "Defaults", input: { defaults: { model: null, location: null, shared: true, opensWith: null } } },
});
```

A new session's start values are read as the server (chapter 11), whatever the Agents row says; agents' Use lets a
coordinator agent read them.

### `coding/server.ts`: the workspace kinds and the rail's Selection

```ts
// coding/server.ts: Coding (with its fixed coding tools; its subagents come with their kind's item), the project kind,
// the app's Selection of active sessions, and the Coding a fresh Pi comes with.

import { defineFacet } from "@earendil-works/p4/v1";
import { serveSelections } from "@earendil-works/p4/v1/server";
import { serveCoding } from "./coding-kind.ts";
import { serveProject } from "./project.ts";
import { serveStarter } from "./starter.ts";
import { ActiveSessions } from "./views.ts";

export default defineFacet((host) => {
  serveCoding(host);        // workspaceServer(host, Coding, { making: () => the fixed coding tools })
  serveProject(host);
  serveSelections(host, [ActiveSessions]);
  serveStarter(host);       // once per Pi: a Coding made by the plugin, unless one is there; never again after
});
```

```ts
// excerpt: coding/project.ts: the project's making turns its make input into its fixed Defaults
workspaceServer(host, Project, {
  making: async ({ parent, input, by }, ctx) => {
    const above = await nearestDefaults(parent, ctx);             // the sessions plugin's nearest above, the server's
    const machine = input.machine ?? (await thisDevice(ctx));       // This device's, refused when there is none
    const caller = callerOf(by);
    if (caller.kind !== "server")                                    // the machine rule, now and at the commit
      checkMachine(machine, caller, await machineAnswer(await ctx.get(Things, {}), parent, machine, caller, ctx));
    const tick = machineTick(caller);
    const model = input.model !== undefined ? input.model : above.model;
    const location = { machine, folder: input.folder };
    const defaults = { model, location, shared: above.shared, opensWith: above.opensWith };
    return {
      requires: [
        ...(tick === undefined ? [] : [{ kind: "answer", workspace: parent, thing: machine, caller, tick } as const]),
        ...(model === null ? [] : [{ kind: "model", workspace: parent, model } as const]),
      ],
      things: [{ kind: SessionDefaultsKind, name: "Defaults", input: { defaults }, fixed: true }],
    };
  },
});
```

```ts
// coding/views.ts: the rail's Selection, shared by the server (which registers it) and the page (which names it).

import {
  anyOf, attention, defineSelection, ReadAt, SessionSummary, SessionWorkspace, unread,
} from "@earendil-works/p4/v1";

/** The sessions below Coding that are working, failed or unread for the reader, newest activity first. */
export const ActiveSessions = defineSelection("coding.active-sessions", {
  kinds: [SessionWorkspace],
  depth: "below",
  where: anyOf(attention("working", "failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
  sort: [{ by: "touchedAt", dir: "desc" }],
});
```

- **One object per workspace kind:** `workspaceServer` serves `<name>.kind` for each, so one plugin serves a workspace
  kind (a second plugin serving it fails to load), with its hooks or, as Coding for now, none.
- **Fixed things, not seeds** (things-decisions 195): a project's Defaults are made in its own commit and fixed there;
  nobody removes them, their Edit holders change them. Fields left out come from the nearest defaults above, so p3's
  model is its own once made. Coding's coding tools and subagents join its `making` with their kinds.
- **The maker must be able to use the machine,** at the make and again in its commit (`requires`), and the model must
  be one a new session's agents there are offered, as for a session (chapter 11).
- **A Selection is registered by name on the server,** and the page names it: a page never sends a spec. Its rows
  carry every mark the reader has stored on them (the read mark for the unread dot). Pins would be another Selection,
  `where: marked(Pinned, true)` over the app's own mark.
- **Instructions stack `all`, defaults `nearest`:** the agent of a session in p3 gets Coding's base instructions, then
  p3's rules; it starts with p3's whole Defaults, not a mix with Coding's.

### `coding/web.tsx` and the project's make step

```tsx
// coding/web.tsx: the coding app's page side: the workspace kinds' looks and the project's make step, the app anchored
// to Coding, and the app's own registry of a session's parts.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
  appView, CodeIcon, CodingSessionParts, FolderIcon, pluginTitle, workspacePage,
} from "@earendil-works/p4/v1/web";
import { CodingApp } from "./coding-app.tsx";
import { Coding, Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProjectMake } from "./project-make.tsx";

export default defineFacet((host, self) => {
  host.serve(CodingSessionParts, { compose: (table) => table.flatMap((item) => item.value) });
  pluginTitle(self, { title: messages.message("plugin"), Icon: CodeIcon });
  workspacePage(self, Coding, { title: messages.message("coding"), Icon: CodeIcon });
  workspacePage(self, Project, { title: messages.message("project"), Icon: FolderIcon, Make: ProjectMake });
  // The app draws wherever a Coding workspace is on the address's path: Coding, its projects, their sessions.
  appView(self, { app: "coding.app", title: messages.message("app"), Icon: CodeIcon, root: Coding, View: CodingApp });
  self.contribute(Translations, messages.translations);
});
```

```tsx
// excerpt: coding/project-make.tsx: the project's make step: its folder, its model (prefilled from the nearest
// defaults; untouched, left out), its machine (this device's unless the reader picks another they may use)
export function ProjectMake({ workspace, onReady }: MakeProps<ProjectInput>) {
  const models = useNewSessionModels(workspace);
  const { defaults } = useNearestDefaults(workspace);
  const [folder, setFolder] = useState("");
  const [model, setModel] = useState<ModelChoice | undefined>(undefined);
  const [machine, setMachine] = useState(THIS_DEVICE);
  // ... Elanor's Field, Input, ModelPicker and Dropdown; Next:
  onReady({ folder, ...(model === undefined ? {} : { model }), ...(machine === THIS_DEVICE ? {} : { machine }) });
}
```

- **`root: Coding`** anchors the app: the page host draws it wherever a Coding workspace is on the address's path
  (the nearest such workspace is its `root`), unless the address names another app (`?app=`) or a view (`?view=`,
  which means no app). Which kind roots an app is the page's data; nothing on the server reads it.
- **Projects and Coding register no views:** the coding app draws them. A session keeps its own view, the transcript,
  which `?view=transcript.session` shows alone; inside the app the app draws its own session frame.
- **`CodingSessionParts`** is the app's own registry (below), in `/v1/web` so any plugin contributes to it.
- **The input is checked again on the server** against `Project`'s `input` schema; the name comes from the sheet (or
  the generic add dialog, which runs the same make step).

### Which app or view draws

**Problem.** Deploy fix can be shown by its own view (the transcript) or drawn by the coding app; a copied link must
open the same screen for anyone, and Kim, a guest of Deploy fix only, must get the coding app without reading Coding.
**Rule.** The address picks it. It names the full path of workspace ids from Pi, then what draws:

```text
/w/<pi>/<coding>/<p3>/<deploy-fix>?app=coding.app              the coding app on Deploy fix
/w/<pi>/<coding>/<p3>/<deploy-fix>?view=transcript.session     Deploy fix's own view, no app
/w/<pi>/<coding>/<p3>/<deploy-fix>/-/<checklist>?app=coding.app the app's piece after "-"
```

*What draws the main area, first match: the address's app, the address's view (no app), the path's nearest anchored
app, the target's view by the order.*

```mermaid
flowchart TB
  subgraph PAGE["Page · the address"]
    direction TB
    APP["?app=<br/><small>a registered app</small>"]
    VIEW["?view=<br/><small>no app: the order</small>"]
    NEAR["the nearest anchored app<br/><small>the deepest path row its kind roots</small>"]
    ORDER["the target's view by the order<br/><small>asked, remembered, Opens with, own, kinds, all, Settings</small>"]
  end
  APP -- "absent" --> VIEW
  VIEW -- "absent" --> NEAR
  NEAR -- "none" --> ORDER
  class NEAR focus;
  class APP,VIEW plugin;
  class ORDER things;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

- **What draws is written into the address in place:** `/w/<pi>/<coding>/<p3>/<deploy-fix>` becomes `…?app=coding.app`,
  no history step, so a copied link names its screen for anyone.
- **A path that isn't the target's real one is not available:** `/w/<deploy-fix>` alone shows "Not available", never
  rewritten. Code holding only an id (a tool card, the invite link's redemption) resolves the path when it navigates:
  `useViewHost().openTarget(target)`.
- **The order when no app draws:** the address's view, the remembered choice (with preferences, chapter 14), Opens
  with, the workspace kind's own views, the all-workspace views offered on its kind, those offered on every kind,
  Settings. The View menu lists those views and writes `?view=`: it is the way out of an app.
- **Kim's link** to Deploy fix is the same address as Anna's. The page reads Deploy fix's path rows through `Locate`
  (Pi, Coding and p3 inert, named; Deploy fix present), finds Coding as the nearest anchored root and draws the coding
  app with `root` Coding and Deploy fix the focus; Kim reads nothing above her, and the app shows her only her session.

### `coding/coding-app.tsx`: the rail beside the focus

`CodingApp` gets `AppProps`: `{ root, path, focus, route }`. `root` is the Coding workspace on the path, `path` the
path rows from Pi down to the address's workspace (`{ id, kind, name, present }`: Kim's has Pi, Coding and p3 inert),
`focus` what the address names (`null` at the app's start, Coding itself), and `route` the app's own piece, after `-`.
The app holds the rail's data in its frame (`RailTreeProvider`) and decides what the focus shows: a session's frame, a
project's screen, anything else's own view hosted, or the start.

```tsx
// excerpt: coding/coding-app.tsx
export function CodingApp({ root, path, focus, route }: AppProps<CodingRoute>) {
  const { t } = useMessages(messages);
  if (root === null) return <Empty data="no-coding" text={t("noCoding")} />;   // ?app= with no Coding on the path
  const rootPath = path.slice(0, path.findIndex((row) => row.id === root) + 1);
  return (
    // One rail per root: another Coding's starts afresh.
    <RailTreeProvider focus={focus} key={root} path={path} rootPath={rootPath}>
      <SettingsOpener.Provider value={() => route.go("settings")}>   {/* every gear: the level's screen, ~settings */}
        <AppFrame rail={<Rail />} start={focus === null && route.value === "main"}
          startActions={<StartGear root={root} />}>
          <Main focus={focus} path={path} root={root} route={route} />
        </AppFrame>
      </SettingsOpener.Provider>
    </RailTreeProvider>
  );
}

/** The main area by the focus; the focus's own path row (the path ends at it) tells its kind. */
function Main({ root, path, focus, route }: {
  root: string; path: readonly PathRow[]; focus: Target | null; route: ViewRoute<CodingRoute>;
}) {
  if (route.value === "settings" && (focus === null || focus.kind === "workspace")) {
    const level = focus === null ? root : focus.workspace;
    return <SettingsScreen key={level} level={level} />;
  }
  if (focus === null) return <Start path={path} root={root} />;
  if (focus.kind === "workspace") {
    const kind = path.at(-1)!.kind;
    if (kind === SessionWorkspace.name) return <SessionFrame key={focus.workspace} session={focus.workspace} />;
    if (kind === Project.name) return <ProjectScreen key={focus.workspace} path={path} project={focus.workspace} />;
  }
  return <HostedFocus route={route} target={focus} />;   // its view by the order (HostedView), else <Settings>
}
```

```tsx
// excerpt: coding/rail-tree.tsx: the frame holds every level the rail shows, one holder per level row
const LevelHolder = memo(function LevelHolder({ id, open, expanded, publish }: LevelHolderProps) {
  const hold = useWorkspace(id);
  const ref = hold.kind === "ready" ? hold.ref : undefined;
  const makes = useWatch(ref?.makes);                              // "+" where it offers a session
  const children = useWatch(open ? ref?.children : undefined)?.rows;   // followed only while expanded
  useEffect(() => publish(id, { makes, children }), [id, makes, children, publish]);
  useEffect(() => () => publish(id, undefined), [id, publish]);
  return children?.filter((row) => row.kind !== SessionWorkspace.name).map((row) => (
    <LevelHolder key={row.id} id={row.id} expanded={expanded} publish={publish}
      open={row.presence.kind === "inert" || expanded(row.id)} />    // an inert level leads to the reader's presence
  ));
});
// in RailTreeProvider: the Active Selection on the app's own screen, one list for the app's whole life
const active = useSelection(ActiveSessions, { under: root, screen: "coding.app" });
```

```tsx
// excerpt: coding/rail-level.tsx: one level, rendered from what the frame holds
export function RailLevel({ id, ids }: { id: string; ids: readonly string[] }) {
  const { levels, expanded, toggle, selected } = useRailTree();
  const Mark = useComponent(SessionMark);                          // once per list, not a token per row
  const children = levels.get(id)?.children;
  if (children === undefined) return null;
  const rows = children.filter((row) => row.kind !== SessionWorkspace.name).sort(compareNames);
  const sessions = children.filter((row) => row.kind === SessionWorkspace.name).sort(byTouchedAtDesc);
  return (
    <SideNavigation.Root data-coding-level={id}>
      <SideNavigation.List>
        {rows.map((row) => (
          <LevelRow key={row.id} ids={ids} level={levels.get(row.id)} row={row} selected={row.id === selected}
            open={row.presence.kind === "inert" || expanded(row.id)} toggle={toggle} />
        ))}
        {sessions.map((row) => (
          <SessionRow key={row.id} ids={ids} Mark={Mark} row={row} selected={row.id === selected} />
        ))}
      </SideNavigation.List>
    </SideNavigation.Root>
  );
}

// excerpt: coding/rail-row.tsx: a row is a link to its full path, the app kept: one push, no Locate
const path = targetPath([...ids, row.id], { kind: "workspace", workspace: row.id }, { kind: "app", app: "coding.app" });
<SideNavigation.Link active={selected} href={path} onClick={(event) => followLink(event, path)}>
  {row.name}
</SideNavigation.Link>
```

- **The rail renders only what the frame holds:** a level is its workspace's `children`, whole and live (`ChildRow {
  id, kind, name, presence }`): workspaces that aren't sessions as level rows by name, its sessions by `touchedAt`,
  newest first, both sorted on the page. Rows are memoized by their row object, so a session's report re-renders its
  row and its level only.
- **The rail knows every row's path,** so a row is a plain link with `?app=coding.app` (`followLink`: a plain pick
  navigates, a pick with a modifier stays the browser's), a history entry, and Back steps through the sessions Anna
  clicked. An Active row knows only its parent, so it opens through `useViewHost().openTarget`, which looks the path
  up.
- **A guest's rail** starts at Coding, inert for her: its `children` are only the way to her presence. Kim sees p3 as
  text (expanded by itself) and Deploy fix below it; no "+", no New project (an inert hold has no `makes`), no Active
  section (a Selection is for readers present where it is asked).
- **On a phone** the rail is a left drawer behind ☰ (Elanor's `Drawer`), opened through `useSheet`, so Back closes it
  first; a pick navigates while it is open, which takes the sheet's entry, so one Back from the session returns where
  Anna was. At the app's start the rail is the main area itself, with no history entry. On a desktop it is a sidebar.
- **The start is an empty state,** "Pick a project or a session", with New project and New session where `makes`
  offers them, the first-login ask while no model reaches a new session, and the gear, which opens Coding's settings
  screen in the app's piece. Every gear in the app does the same for its level (`settings-screen.tsx`, below); a thing
  the app hosts has its own Settings face behind its gear, and the screen's "All settings" opens the level's (full
  page, outside the app: the Settings face never stays inside an app).
- **The new-session form is a sheet** (`useSheet`, `SheetFrame`: a modal on desktop, a full-screen sheet on a phone;
  Back, Escape, the backdrop and the close button close it). Making the session navigates to it while the form is
  open, whose entry takes the open sheets' history entry (target §21), so Back from the new session lands where Anna
  was, never on a dead form.
- **Pins and Archive are left out to stay short** (planned: ERNDL-1449, ERNDL-1450): the coding app would keep pins as
  its own mark (`coding.pinned`) read by a Selection whose `where` reads it, and an Archive fold over
  `useArchived(level)`.
- **`SessionMark { row }`** draws a row's status mark, `markOf(row)`'s answer, in priority: failed (red, its reason as
  the tooltip), unread (blue; the row draws the name bold with `markOf(row) === "unread"`), working, idle. It takes a
  Selection's row as it is, a level's child by `child.presence` when present, and holds nothing interactive.

### The session frame and the app's own registry

**Problem.** A plugin wants another transcript for coding sessions, or a chip in the session's header (a git branch),
without the coding app knowing it. **Rule.** The coding app declares its own registry, `CodingSessionParts`, entries
tagged by slot, and decides how it uses them: `transcript` and `composer` take the first entry by plugin name, else the
transcript plugin's `Transcript` and `SessionComposer`; `header` takes every entry, in plugin order, after the gear. The
frame passes the transcript `onShown` and writes the reader's read mark itself, so a swapped transcript can't leave a
session unread; it passes `onQuote` to the composer's handle, so an answer's Quote lands in whichever composer it
uses.

```tsx
// excerpt: coding/session-frame.tsx
export function SessionFrame({ session }: { session: string }) {
  const held = useWorkspace(session);
  const entries = useRegistry(CodingSessionParts);
  const onShown = useMarkRead(session);                            // writes ReadAt; a lower value (markBelow) is done
  const composer = useRef<ComposerHandle>(null);
  const feed = useLive(useHeld(TranscriptFeed, { session, conversation: MAIN_CONVERSATION }));   // the transcript's own
  const writes = withTicks(feed, "send") !== undefined;            // Send: a composer, so a Quote
  if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;   // archived: in place
  if (entries === undefined) return <Skeleton />;
  const { Transcript, Composer, header } = frameParts(entries);     // the coding app's rule
  return (
    <div className={styles.frame}>
      <SessionHeader items={header} session={session} workspace={held} />   // ☰ (phone), mark, name, gear, items
      <Transcript conversation={MAIN_CONVERSATION} onShown={onShown} session={session}
        onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined} />
      {writes ? <Composer conversation={MAIN_CONVERSATION} ref={composer} session={session} /> : null}   // with Send
    </div>
  );
}
```

```tsx
// a plugin's header item in every coding session: its web facet
import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts } from "@earendil-works/p4/v1/web";
import { BranchChip } from "./branch-chip.tsx";                    // its own: the session's git branch

export default defineFacet((_host, self) => {
  self.contribute(CodingSessionParts, [{ slot: "header", id: "acme.branch", Item: BranchChip }]);
});
```

- **The model is the composer's:** its pickers (chapter 11) show what was chosen and set it with Configure; the header
  has no model chip, so there is one place to see and change it.
- **A plugin with a preference for its part** contributes a watchable that holds its entry only while on; the coding
  app keeps no per-person choice.
- **What renders inside the transcript** (tool cards, entry renderers) is the transcript's own extension points
  (chapter 11); this registry says only which transcript and composer a coding session uses, and adds header items.

### `coding/settings-screen.tsx`: one screen per level

Every gear inside the app opens the settings screen of the level the main area shows, in the app's piece. The app
declares its piece's shape: none is its main area (the hosted view's piece follows), `~settings` the screen.

```ts
// coding/app-route.ts: the app's piece; registered with appView(self, { ..., route: codingRoute })
export type CodingRoute = "main" | "settings";
export const codingRoute: RouteShape<CodingRoute> = {
  parse: (segments) => {
    if (segments[0] !== "~settings") return { value: "main", inner: segments };
    return segments.length === 1 ? { value: "settings", inner: [] } : undefined;   // more after it: malformed
  },
  format: (value) => (value === "settings" ? ["~settings"] : []),
};

// coding/coding-app.tsx: every gear in the main area opens its level's screen (a history entry; Back returns)
<SettingsOpener.Provider value={() => route.go("settings")}>
  <Main focus={focus} path={path} root={root} route={route} />
</SettingsOpener.Provider>
// in Main: the screen of the focused workspace, Coding at the app's start
if (route.value === "settings" && (focus === null || focus.kind === "workspace"))
  return <SettingsScreen key={level} level={focus === null ? root : focus.workspace} />;
```

The screen reads one whole list of what is at or above its level and the kinds' data, and hands them to its sections:

```tsx
// coding/settings-screen.tsx (excerpt): generic, it imports no kind
export function SettingsScreen({ level }: { level: string }) {
  const held = useWorkspace(level);
  const ws = held.kind === "ready" ? held.ref : undefined;
  const makes = useWatch(ws?.makes);
  const listed = useThings(level);                                   // whole, live, nearest last
  const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);        // each kind's stacking, interface, ...
  const rows = listed.kind === "ready" ? listed.rows : undefined;
  const of = { level, rows, kinds, makes, ws };
  return (
    <>
      <Button onClick={() => host.openTarget({ kind: "workspace", workspace: level }, { kind: "settings" })}>
        {t("allSettings")}
      </Button>
      <AppliesHere {...of} />      {/* the effective thing of each kind that stacks nearest */}
      <HereThings {...of} />       {/* the other things linked here, each with its Settings part; Add */}
      <ModelProviders {...of} />   {/* the rows implementing ModelProviderV1, FromLabel; AddThing over it */}
      <ContextList level={level} ws={ws} />   {/* From above: the management listing, a Hide switch each */}
      <WhoIsHere workspace={level} />
    </>
  );
}
```

```tsx
// coding/applies-here.tsx (excerpt): per kind that stacks nearest, its last row not hidden is what applies; a kind
// the reader may make here with none applying is listed too (row undefined), so Override here stays offered
const nearest = new Map<string, ThingListRow | undefined>();
for (const row of rows) if (!row.hidden && kinds[row.kind]?.stacking === "nearest") nearest.set(row.kind, row);
for (const kind of makes ?? [])
  if (kinds[kind]?.stacking === "nearest" && !nearest.has(kind)) nearest.set(kind, undefined);

// one kind's entry: row undefined says "None applies here."
const here = row !== undefined && row.from === null;
const link = here && !row.fixed && ws !== undefined ? withTicks(ws, "link") : undefined;   // a fixed thing stays
{row && <FromLabel from={row.from} />}
{row && <ThingPart workspace={level} thing={row.id} part="Settings" readOnly={!here} />}  // from above: values only
{!here && mayMake(makes, { name: kind }) && <Button onClick={() => setOverriding(true)}>{t("overrideHere")}</Button>}
{link && (
  <Button onClick={() => action.run((ctx) => link.unlinkThing({ thing: row.id }, ctx))}>{t("useInherited")}</Button>
)}
{overriding && <AddThing workspace={level} of={{ of: "thing", name: kind }} onAdded={close} onClose={close} />}
```

```tsx
// sessions/defaults-form.tsx (excerpt): the defaults' make step starts from the nearest defaults above
export function DefaultsMake({ workspace, onReady }: MakeProps<{ readonly defaults: SessionDefaults }>) {
  const { defaults, known } = useNearestDefaults(workspace);         // useThings' last row not hidden, read with Read
  if (!known) return null;
  const onDone = (chosen: SessionDefaults) => onReady({ defaults: chosen });
  return <DefaultsForm value={defaults ?? NEW_DEFAULTS} done={t("next")} onDone={onDone} workspace={workspace} />;
}
// its Settings part gets readOnly with the other ThingSettingsProps: no Save then
export function DefaultsSettings({ workspace, ref, readOnly }: ThingSettingsProps<typeof SessionDefaultsKind>) {
  const edit = readOnly ? undefined : withTicks(ref, "edit");
  // ... <DefaultsForm key={edit === undefined ? "read" : "edit"} ... />: turned read-only, it drops the unsaved edits
```

- **The nearest and the one here come from `useThings`:** its rows always come nearest last, ordered by the World (from
  the top of the path down, the things linked here last, as the harness holds them; by each row's `level`, its
  workspace's depth), so the last row of a kind not hidden there is what applies; it is the one here when its `from`
  is `null` (else the id of the workspace above). A nearer thing the person isn't let in on doesn't show. A Hide
  holder's list carries the rows hidden there, which apply to nobody, so the screen skips them as the server does.
- **From above is read-only:** the screen writes only at its level, so a thing from above shows its values through its
  Settings part with `readOnly`, and is edited on its own level's screen.
- **"Override here" is the kind's own make step,** through `AddThing` narrowed to the kind: the defaults' form starts
  from the values above, so the thing made carries every field. Because the kind allows one per workspace, two pages
  racing to override make one: the second make is refused in the store's commit ("There is one here already").
- **`FromLabel { from }`** says "Set here" or "from p3", naming the workspace above through its own hold
  ([chapter 5](05-workspaces.md)).

### From above: the management listing

Deploy fix's From above must show the coding tools, which give people no tick, so `useThings` (chapter 5) leaves them
out. The screen lists the management listing instead: a Hide, Link or Manage ticks holder gets a bare row for each
thing they can't open; anyone else gets the rows they may use.

```tsx
// coding/context-list.tsx (excerpt)
const above = useManagedThings(level, { from: "above" });            // bare rows too, for a Hide holder
const hide = ws === undefined ? undefined : withTicks(ws, "hide");
<Switch.Root checked={!row.hidden} disabled={hide === undefined}
  onCheckedChange={(shown) => hide && action.run((ctx) => hide.hideThing({ thing: row.id, shown }, ctx))} />
{names.thing(row.kind, row.name)} <FromLabel from={row.from} /> {row.letIn ? null : t("notLetIn")}
```

- **The management listing** gives Hide, Link and Manage ticks holders a bare row for everything here, `{ id, kind,
  implements, name, view, from, level, hidden, available, letIn, fixed, onlyHere }`, also for things they aren't let in
  on. A bare row carries no members and opens no reference; `Workspace.hideThing` is the write, and hides the thing at
  this level only.
- **A kind stacking `nearest` hides farther ones itself:** p3 has Defaults of its own, so Pi's stop coming down there;
  hiding p3's at Deploy fix leaves no defaults applying in Deploy fix (a new session there starts with the kind's
  empty defaults) until the switch is turned back on. The defaults row stays, saying none applies, with "Override
  here" for whoever may make defaults there (its form starts from the empty ones): no defaults applying never means
  none may be made.

### A third-party sidebar: "Active sessions"

**Problem.** The coding app's rail is one arrangement of the sessions; others want another. A plugin author wants one
list of every session that is working or failed, across all of Anna's projects, with nothing else
in it. **Example.** A plugin `@acme/p4-active` adds a view "Active sessions" to every workspace. Opened on Coding it
lists Deploy fix (working) and Hello world (failed) from both projects; clicking one shows its transcript beside the
list. **Rule.** Everything the rail reads is public API: Selections (`defineSelection`, `serveSelections`,
`useSelection`), a level's `children`, `useManagedThings`, `SessionMark`, `Transcript`. A plugin builds its own sidebar
from them: it registers its own Selection from its server facet, and its page names it, with the same rule as the rail:
presence shows a session's activity. The plugin registers its page view for every workspace with `workspaceView(self,
{ view, title, View, route })`, one of the all-workspace views of "Which app or view draws" above; opened with
`?view=acme.active` on Coding, it shows instead of the coding app. Which session is selected is the view's own piece of
the address, so a copied link opens it with the same session selected, and Back steps back through the selections.

*The "Active sessions" view on Coding, from a third-party plugin: the same rows the rail reads, another arrangement.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › <b>Coding</b> · View: Active sessions ▾</span><span class="who">Anna</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">Active</div>
      <div class="row on"><span class="dot run"></span> Deploy fix</div>
      <div class="row"><span class="dot fail"></span> Hello world</div>
    </div>
    <div class="main">
      <div class="row"><b>Agent</b> <span class="muted">The build fails in packages/ai: a missing export …</span></div>
      <div class="note">The transcript of the selected session: the built-in Transcript, checked against Anna's ticks.</div>
    </div>
  </div>
</div>
```

```ts
// acme-active/views.ts: the Selection, shared by the server facet (which registers it) and the page (which names it).
import { attention, defineSelection, SessionWorkspace } from "@earendil-works/p4/v1";

/** Every session below the scope that is working or failed, newest activity first. */
export const ActiveSessionsView = defineSelection("acme.active-sessions", {
  kinds: [SessionWorkspace],
  depth: "below",
  where: attention("working", "failed"),
  sort: [{ by: "touchedAt", dir: "desc" }],
});

// acme-active/server.ts: registered while the plugin is installed.
import { defineFacet } from "@earendil-works/p4/v1";
import { serveSelections } from "@earendil-works/p4/v1/server";
import { ActiveSessionsView } from "./views.ts";

export default defineFacet((host) => {
  serveSelections(host, [ActiveSessionsView]);
});
```

```tsx
// acme-active/web.tsx: registers "Active sessions" as a view on every workspace.
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { workspaceView } from "@earendil-works/p4/v1/web";
import { ActiveSessions, selectedSession } from "./active-sessions.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  workspaceView(self, { view: "acme.active", title: messages.message("active"), View: ActiveSessions, route: selectedSession });
  self.contribute(Translations, messages.translations);
});
```

```tsx
// acme-active/active-sessions.tsx: the sessions below a workspace that are working or failed, beside the
// transcript of the one selected.
import { isChordError, MAIN_CONVERSATION, MyMarks, ReadAt, type Reference } from "@earendil-works/p4/v1";
import {
  messageOf, type WorkspaceViewProps, type RouteShape, SessionMark, Transcript, useAction, useComponent, useHeld,
  useMessages, useSelection,
} from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";
import { messages } from "./messages.ts";
import { ActiveSessionsView } from "./views.ts";

/** The view's piece of the address: the selected session's id, or nothing. */
export const selectedSession: RouteShape<string | undefined> = {
  parse: (segments) =>
    segments.length === 0 ? { value: undefined, inner: [] } : segments.length === 1 ? { value: segments[0], inner: [] } : undefined,
  format: (selected) => (selected === undefined ? [] : [selected]),
};

/** The view; `workspace` is where it is opened, `route.value` the selected session. */
export function ActiveSessions({ workspace, route }: WorkspaceViewProps<string | undefined>) {
  const { t } = useMessages(messages);
  const rows = useSelection(ActiveSessionsView, { under: workspace });
  const selected = route.value;
  const action = useAction();
  const marks = useHeld(MyMarks, {});                              // none until this component has taken it
  // What shows a session marks it read: the newest answer the transcript reports shown (a transcript sets no mark).
  // A report before the marks are held waits for them; a lower value than the stored one (`markBelow`) is done.
  const waiting = useRef<{ session: string; at: number } | undefined>(undefined);
  const write = (held: Reference<typeof MyMarks>, session: string, at: number) =>
    action.run(async (ctx) => {
      try {
        await held.set({ workspace: session, row: session, mark: ReadAt.name, value: at }, ctx);
      } catch (failure) {
        if (!(isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow")) throw failure;
      }
    });
  useEffect(() => {
    const kept = waiting.current;
    if (marks === undefined || kept === undefined) return;
    waiting.current = undefined;
    write(marks, kept.session, kept.at);
  }, [marks]);
  const markRead = (session: string) => (answeredAt: number) => {
    if (marks === undefined) waiting.current = { session, at: answeredAt };
    else write(marks, session, answeredAt);
  };
  const Mark = useComponent(SessionMark);
  if (rows.kind !== "ready") return null;
  return (
    <div className="active">
      <nav>
        <h2>{t("active")}</h2>
        <ul>
          {rows.rows.map((row) => (
            <li key={row.id}>
              <button onClick={() => route.go(row.id)}>{Mark && <Mark row={row} />} {row.name}</button>
            </li>
          ))}
        </ul>
        {rows.moreAfter && <button onClick={() => action.run((ctx) => rows.more(ctx))}>{t("more")}</button>}
      </nav>
      <main>
        {selected !== undefined && (
          <Transcript session={selected} conversation={MAIN_CONVERSATION} onShown={markRead(selected)} />
        )}
      </main>
    </div>
  );
}
```

Its `messages.ts` holds `active: "Active sessions"` and `more: "More"`.

- **A all-workspace view gets `WorkspaceViewProps`,** `{ workspace, route }`, like a workspace kind's views. Its
  `route` follows the `RouteShape` it registered: `parse` reads its own segments (a malformed piece falls back to the
  start with a replace), `format` writes them, and `route.go` makes a history entry through whatever hosts the view:
  the page full page (`/w/<pi>/<coding>/-/<deploy-fix>?view=acme.active`), or a Super Admin tab. The view never
  writes the address itself.
- **The same rows as the rail:** World rows of the sessions below the workspace the reader is present in, with their
  facts (`touchedAt`, `attention`), their summary (`run`, `busy`, `answeredAt`) and the reader's read mark. A private
  session the reader isn't present in has no row.
- **The filter runs on the server:** the view's `where` keeps only working and failed sessions, and a report
  that changes a session's attention moves it in or out of the list, live; "More" loads the next page. No counts.
- **Read marks:** what shows a session marks it read, never the transcript: the view passes `onShown`, and writes the
  reader's `sessions.read-at` mark (`ReadAt`) with the newest answer the transcript reports shown, so opening a session
  here clears its unread mark everywhere, on every device. The mark only rises: a stale tab's lower value is refused
  with the message key `markBelow` (`messageOf(error)?.key`), which the view takes as done, not as an error; the
  stored one is kept. The coding app's session frame does the same.
- **Nothing private:** the plugin reads only `/v1`, `/v1/server` and `/v1/web`, as the coding app does, and starts no
  worker. Its arrangement is its own; pins, if it wants them, are a mark of its own plugin read by a view of its own.
- **The View menu offers it** on every workspace, like Super Admin (chapter 13); Anna's choice is remembered per
  workspace.

## What happens when ...

**Anna opens the coding app and makes p3.**
1. Her fresh Pi already has Coding: the coding plugin made it in Pi at its first start (once: it records that, so a
   Coding she removes doesn't come back), as the plugin, with Coding's default ticks; she is present there from Pi.
   Another Coding is made like any workspace kind (no `madeIn`), never a Project outside one (`madeIn:
   ["coding.coding"]`).
2. Its make commit would make Coding's coding tools and subagents, fixed in Coding (once their kinds are registered).
   The switcher lists the coding app under Apps, opening her one Coding; its start asks her to sign in while no model
   reaches a new session there, and she links her login. What comes from Pi (This device, the vault, the Defaults)
   reaches it from above.
3. Anna presses "New project" in Coding: `ProjectMake` hands `{ folder: "/home/anna/p3-things" }` (the machine and
   the model left out). The commit makes p3 with Project's default ticks and its fixed Defaults: that folder on This
   device, Coding's model. The app opens p3, which the rail lists and expands; a session made in p3 starts in its
   folder.

**Leo opens the coding app.** Anna put Leo into Coding by name (chapter 6), so he is present there. The app's `root`
is Coding, and his rail starts there. His rail lists p3 and pi-mono; in p3 his sessions and Anna's shared ones, with
marks, and Anna's private "Rotate keys" not at all. "Billing audit", where Anna withheld Everyone's Read and Send, shows
with its activity like the others; opening it gives him no transcript. Nothing he reads starts a worker.

**Anna clicks Deploy fix in the rail.** Its row is a link to `/w/<pi>/<coding>/<p3>/<deploy-fix>?app=coding.app` (the
rail knows the path: p3's level is on it), so the click pushes that address, a history entry, with no `Locate` of its
own. The page checks the path against Deploy fix's real one and draws the coding app with `root` Coding and Deploy fix
the focus; the frame keeps the rail as it was and the main area shows the session frame: its header, the transcript,
the composer. The transcript reports the newest answer on screen and the frame writes Anna's read mark, so Deploy fix
turns read in her rail, on every device. Back returns to where she was. (Panes beside the transcript, the checklist
focused in the app's piece, come with the session grid: ERNDL-1428, ERNDL-1429, planned.) In a Super Admin tab no app
is applied: Deploy fix's tab shows its own view by the order (chapter 13).

**Anna gives Coding defaults of its own, then lets it follow Pi again.** The start's gear pushes `-/~settings`; the
defaults row reads "from Pi", read-only. "Override here" opens the add dialog on the defaults kind (Anna made Coding:
she has Make there); its form starts with Pi's values, she picks gpt-5.5, and Make commits Coding's own Defaults with
every field. The row reads "set here" with Save (her Edit) and "Use inherited" (her Link). A session made right in
Coding now starts with gpt-5.5, and so does a new project's fixed Defaults when its form leaves the model out. "Use
inherited" unlinks Coding's: the row reads "from Pi" again. (A session can override too, but it is a leaf: its own
defaults change no session below it.)

**Anna moves Deploy fix from p3 to pi-mono.** She drags its row in the rail onto pi-mono (the rail's drop calls
`useMoveDrop`; the rail's drag is [ERNDL-1513](https://linear.app/earendil/issue/ERNDL-1513) (planned): until then Super
Admin's tree drags it, or Move to opens the same dialog). The move's report is read first: nothing stops coming (both
projects are in Coding), but the sessions plugin's line in the Move dialog offers "Work in the new place's folder (This
device:/home/anna/pi-mono)", on at first: pi-mono's nearest Defaults names that folder and Deploy fix works in p3's.
Since an option is on, the drop opens the dialog instead of moving at once. Anna presses Move: one commit puts Deploy
fix under pi-mono, then the option's step calls the agent thing's `moveLocation` for the session's default and for its
main conversation, each checked as any move (Configure on its agents, This device usable there). Her open tab follows to
`/w/<pi>/<coding>/<pi-mono>/<deploy-fix>`.

```ts
// excerpt: sessions/web.tsx, the folder option (follow-folder.ts)
moveOption(self, {
  kinds: [SessionWorkspace.name],
  offer: async ({ workspace, to, host }, ctx) => {
    // the nearest Defaults at `to` the mover sees, where the session's default and its main conversation work, and the
    // machine as `Machines` answers it at `to`: offered only where either works elsewhere and the mover may choose
    return { label: messages.message("followFolder", machine.name, location.folder), byDefault: true,
      run: async (runCtx) => {   // the agent thing held for the call, with Configure
        await agent.moveLocation({ location }, runCtx);                                   // the default
        await agent.moveLocation({ conversation: MAIN_CONVERSATION, location }, runCtx);  // the main conversation
      } };
  },
});
```

**Anna switches Skills off in Deploy fix.** From above's switch calls `hideThing({ thing: skills, shown: false })`
on Deploy fix's `Workspace`. Deploy fix's agent no longer holds the skills thing; its part is called with an empty list
and its prompt section goes. Every other session keeps the skills.

## Recap

| API | What it does |
|---|---|
| `defineWorkspace(name, { leaf, madeIn, makers, input, defaultTicks, showsPeople, showsThings })` | a kind of workspace ([reference](16-reference.md)) |
| `workspaceServer(host, WorkspaceKind, hooks)` | a workspace kind registered on the server, with its hooks (`making`, naming the things it is made with; `made` after its commit), or none |
| `appView(self, { app, title, Icon, View, root?, route? })`, `AppProps` (`{ root, path, focus, route }`) | an app, anchored to a workspace kind (`root`) or global; it draws the main area wherever the address picks it |
| the address: `/w/<pi>/…/<ws>[/-/<piece>]` with `?app=` or `?view=` | the full path of ids from Pi; what draws: `?app=`, `?view=` (no app), the path's nearest anchored app, the order |
| `useViewHost().openTarget(target)` | opens a target at its full path (looked up when needed), keeping the app |
| `workspacePage`'s `views: [{ view, title, View, route? }]`, `WorkspaceViewProps` (`{ workspace, route }`) | a workspace kind's views |
| the View menu and its order | the address's view, the remembered choice, Opens with, the kind's own views, views offered on its kind, on every kind, Settings; writes `?view=` |
| `route.value`, `route.go`, `route.inner`; `RouteShape { parse, format }` | a view's piece of the address, through its host; Back steps through it |
| `HostedView { target, view, piece, onPiece }` | shows a registered view inside another, with its piece (the session view in the app) |
| `useWorkspace(workspace)`'s `children`, `useArchived(workspace)` | the workspaces right below, whole: the rail's levels, held by the app's frame; a level's archive |
| `CodingSessionParts` (`transcript`, `composer`, `header` entries) | the coding app's own registry: which transcript and composer a coding session uses, and its header items |
| `useSheet()` (`open(id, { ended }?)`, `close`, `isOpen`) | a sheet in the history: the open sheets share one entry, Back closes them; a navigation's page takes their entry; `ended` tells the opener once it ended |
| `defineSelection` (with `touchedSince`, `attention`, `unread`, `marked`, `anyOf`, `allOf`), `serveSelections(host, selections)`, `useSelection(Selection, { under, since? })` | the rail's live lists: Selections registered by name on the server, named by the page; public, so any plugin builds its own sidebar |
| `ReadAt`, `SessionMark { row }` | the reader's read mark on a session, a session row's status mark |
| `SessionDefaultsKind` | what a new session starts with; `stacking: "nearest"` |
| `workspaceView(self, { view, title, View, kinds?, route })` | a view on every workspace, of any workspace kind, or on `kinds` only (a third-party sidebar) |
| `useThings(workspace, { of: Kind })` | its rows nearest last: the last is the one here (`from === null`), else the nearest above |
| `moveOption(self, { kinds, offer })` | a workspace kind's plugin's line in the Move dialog: offered before the move, its step run after it (the sessions plugin's folder option) |
| `useManagedThings(workspace, filter)` | the management listing: bare rows for Hide, Link and Manage ticks holders |
| `ThingPart { workspace, thing, part: "Settings", readOnly }`, `ThingSettingsProps` | a kind's Settings part embedded; `readOnly` where the screen writes elsewhere (a thing from above) |
| `ThingKindsView` (`kinds[name].stacking`) | every kind's data on the page: which kinds stack `nearest` |

Next: [13 · Super Admin](13-super-admin.md), one view on every workspace, and setup agents.
