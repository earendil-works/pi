# 12 · An app: the coding app

This chapter teaches the coding app as decided: no seeds, Coding's coding tools and subagents fixed things made in its
own commit (target §8, "Things a workspace is made with"), everything else people make ([ERNDL-1275 p4: Coding app: the
coding and project workspace kinds and the app view](https://linear.app/earendil/issue/ERNDL-1275), planned); the rail
over World views, with read marks and pins as marks and no shell rows ([ERNDL-1276 p4: sessions in lists: read marks,
unread and status marks over World views](https://linear.app/earendil/issue/ERNDL-1276) and [ERNDL-1277 p4: Coding app:
the rail](https://linear.app/earendil/issue/ERNDL-1277), planned); and kinds that declare no view ids ([ERNDL-1404 p4:
kinds declare no view ids; the page's registration is the one list](https://linear.app/earendil/issue/ERNDL-1404),
planned). None of the coding app, its rail or the sessions plugin is built yet; target §8 and §20 hold the design.

## The use case

Anna wants one place for coding: a **Coding** workspace that holds what every coding session shares (her logins, the
coding tools, base instructions, subagents, skills, session defaults), with a **project** per repository below it (p3,
pi-mono), each with its own folder, model and rules, and the sessions inside the projects. She wants a rail on the left
listing projects and their sessions with live status, and one settings screen per level: Coding, a project, a session.
She sets Coding's default model to gpt-5.5; p3 keeps defaults of its own, pi-mono should simply follow Coding. In Deploy
fix she switches the skills from above off for that session only.

## What you'll learn

- **Workspace kinds:** your own kinds of workspace with `defineWorkspace` (`leaf`, `madeIn`, `input`,
  `defaultTicks`), registered on the server with `workspaceServer`.
- **An app view:** a workspace kind declaring its app view as data (`app: "coding.app"`), the app's own registry of the
  workspaces it shows (`shows`), its route (`WorkspaceViewProps`: `{ workspace, route }`), and which view opens (the
  View menu).
- **The rail:** `useChildren`, World views registered by name (`defineWorldView`, `serveWorldViews`, `useWorldView`),
  `SessionMark`; and a third-party sidebar, "Active sessions", built from the same public API.
- **Flat settings screens:** `SessionDefaultsKind`, reading the nearest, `useThings`' last row (met in chapter 11),
  writing to the one here, "Override here" and "Use inherited"; the management listing (`useManagedThings`) for the
  Context switches.

## What Anna sees

*The coding app on pi-mono: the rail lists projects and their sessions; the main area is pi-mono's settings screen.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › <b>pi-mono</b></span><span class="who">Anna · View: Coding ▾</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">Projects</div>
      <div class="row"><span class="badge k-workspace">p</span> p3 <span class="btn">+</span></div>
      <div class="row"><span class="dot run"></span> Deploy fix</div>
      <div class="row"><span class="dot"></span> <b>ERNDL-1193</b></div>
      <div class="row on"><span class="badge k-workspace">p</span> pi-mono <span class="btn">+</span></div>
      <div class="row"><span class="dot fail"></span> Hello world</div>
      <div class="row"><span class="badge k-workspace">p</span> docs</div>
      <div class="h">Sessions</div>
      <div class="row"><span class="dot"></span> Scratch</div>
      <div class="h">Archive</div>
    </div>
    <div class="main">
      <div class="h">pi-mono · session defaults <span class="muted">from Coding</span></div>
      <div class="row">Model <span class="input">gpt-5.5 ▾</span> <span class="btn">Override here</span></div>
      <div class="row">Where <span class="chip">none: a folder of its own</span> Shared <span class="switch on"></span></div>
      <div class="h">pi-mono · instructions</div>
      <div class="row"><span class="badge k-notes">I</span> Project rules <span class="muted">set here</span></div>
      <div class="row"><span class="badge k-notes">I</span> Base instructions <span class="muted">from Coding</span></div>
      <div class="note">pi-mono's own Defaults were unlinked ("Use inherited"): the whole row now comes from Coding.</div>
    </div>
  </div>
</div>
```

*Deploy fix's Context list: things from above, each with a Hide switch, including ones Anna can't open as a person.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › p3 › <b>Deploy fix</b> › Settings</span><span class="who">Anna</span></div>
  <div class="body">
    <div class="h">Context · things from above</div>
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

### An app is a workspace kind with an app view

**Problem.** Workspaces so far were plain ([chapter 5](05-workspaces.md)): a box for things and people. The coding app
needs workspaces that know what they are: a project only inside Coding, with a folder; everyone in a project allowed to
start sessions without anybody ticking boxes first.

**Example.** The coding plugin declares two workspace kinds (every workspace has the one contract `Workspace`; its
workspace kind says what it is, [chapter 5](05-workspaces.md)): `coding.coding` and `coding.project`. Project
declares `madeIn: ["coding.coding"]` (so "New project" appears only in Coding), a make input with the folder, and
default ticks giving everyone in a project Make for sessions and notebooks. Coding declares its app view as data,
`app: "coding.app"`, and
its `workspacePage` registers that view. A project has no view of its own, and a session's own view (its transcript) comes
after the inherited app in the order, so both open in the coding app, which shows them through its own registry of the
workspace kinds it knows.

**Rule.** Workspace kinds differ by data (leaf, make input, `madeIn`, default ticks, app view) and by their hooks:
Coding's `making` names its coding tools and subagents as fixed things, a session's its agent thing (chapter 11). All
share the `Workspace` contract and the same workspace ticks.

*The coding app's tree: what every session shares lives in Coding, a project's own things in the project; the
session's agent thing comes with the session's own commit.*

```mermaid
flowchart TB
  subgraph SERVER["Server"]
    direction TB
    PI["Pi (things.pi)<br/><small>This device, vault, logins</small>"]
    CO["Coding (coding.coding)<br/><small>the app view lives here</small>"]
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
thing with `fixed: true` is the workspace's for good: Coding's coding tools and subagents (made only by plugins, linked
in Coding only, and every session below gets them from above unless it hides them), like a session's agent thing
(chapter 11). A thing with `fixed: false` is a starter thing, an ordinary thing from then on: people may change,
remove or move it (Coding's base instructions, a project's Project rules, if the app chooses to start them; else people
make them in Settings, "Override here", Add). Work that must come after the commit is the workspace kind's `made`,
retried until it succeeds as a thing kind's is ([ERNDL-1408 p4: starter things an app's workspace comes with (not
fixed), and work after a workspace's make](https://linear.app/earendil/issue/ERNDL-1408)).

### The rail: who sees which session

**Problem.** A rail lists the sessions of the projects a person is present in, with their activity: working, needs
you, unread, last activity. Must a reader be let in on a session's agent thing to see that much? Example: Anna's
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

*The rail's lists: World views the coding app registers on the server, read with one generic hook.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Leo"]
    RAIL["SessionGroup (p3)<br/><small>useWorldView(ProjectSessions, p3)</small>"]
  end
  subgraph SERVER["Server"]
    VIEWS["World views<br/><small>coding.project-sessions, ... (serveWorldViews)</small>"]
    ROWS[("session rows Leo is present in<br/><small>touchedAt, attention, summary</small>")]
    AG["agent things<br/><small>publish facts after their commits</small>"]
  end
  RAIL -- "names the view and the scope" --> VIEWS
  VIEWS == "by touchedAt" ==> ROWS
  AG -. "row facts" .-> ROWS
  ROWS -. "live rows" .-> RAIL
  class VIEWS focus;
  class RAIL plugin;
  class AG things;
  class ROWS store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### Flat settings screens

**Problem.** A project wants its own defaults, but should start from Coding's, and going back must be one click. And a
session should be able to switch off something that comes from above without touching it for everyone else.

**Example.** Anna gave p3 Defaults of its own (its folder and model), so p3's row reads "set here" and edits p3's
thing. On pi-mono's screen Anna presses "Use inherited": pi-mono's Defaults are unlinked, and the row reads "gpt-5.5,
from Coding" with "Override here". Picking gpt-5.4-mini
there, another model of Coding's OpenAI login (the only login at or above pi-mono; chapter 10's Anthropic login serves
Deploy fix only), makes pi-mono a new Defaults thing with every field (location and shared copied from what the row
showed). In Deploy fix's Context list, Anna switches Skills off: that hides the skills thing in Deploy fix only.

**Rule.** Each control on a level's screen maps to a thing:
1. **Read the nearest** thing of that kind at or above, labelled by where it comes from ("from Coding"). A nearer one
   the person isn't let in on doesn't show in `useThings`, so the screen shows the next one up (the server's own
   resolution, a session make's defaults, is unaffected).
2. **Write to the thing here.** With none here, "Override here" makes one, prefilled with the values from above.
   "Use inherited" unlinks the one here.
3. **Session defaults are one whole thing:** model, location, shared and opensWith are all set; no per-field mixing.
   Their kind stacks `nearest` ([chapter 8](08-contributions.md)): one per workspace, and only the nearest applies.
4. **Switches on things from above are Hide switches** at that level.
5. **Each control needs its tick:** editing needs the thing's `set`, "Override here" Make, "Use inherited" Link, a
   switch Hide.

*"Override here" on pi-mono: the page reads the nearest defaults, makes pi-mono's own with every field, and the
nearest moves.*

```mermaid
sequenceDiagram
  participant P as Anna's page (pi-mono screen)
  participant W as Server: Workspace (pi-mono)
  participant S as Server: things store
  P->>S: useThings(pi-mono, { of: SessionDefaultsKind })
  S-->>P: rows: Coding's Defaults last, the nearest (from: Coding); defaults { gpt-5.5, ... }
  rect rgb(255,244,229)
  P->>W: makeIn(pi-mono, SessionDefaultsKind, { input: { defaults: { ...shown, model } } })
  W->>S: commit: pi-mono's Defaults (one per workspace)
  end
  S-->>P: live update: pi-mono's own comes last (from: null)
  P->>W: later, "Use inherited": unlinkThing({ thing })
```

## The code

The coding plugin: `contract.ts`, `server.ts`, `web.tsx`, the project's make step, the app view and the settings
screens. It reuses the location picker (chapter 9), `AskForLogin` (chapter 10), and the
new-session form and session pane (chapter 11).

### `coding/contract.ts`: the two workspace kinds

```ts
// coding/contract.ts: the coding app's two workspace kinds: Coding (shared things, projects below) and a
// project (a folder, optionally a machine and a model; only in Coding). What reads them is open (target §25).

import { defineWorkspace, makeTick, ModelChoice, NotesKind, obj, opt, SessionWorkspace, str } from "@earendil-works/p4/v1";

export const Project = defineWorkspace("coding.project", {
  leaf: false,
  makers: "people",
  madeIn: ["coding.coding"],
  input: obj({ folder: str(), machine: opt(str()), model: opt(ModelChoice) }),
  defaultTicks: {
    everyone: [makeTick(SessionWorkspace), makeTick(NotesKind), "link", "hide", "rename"],
    agents: [makeTick(NotesKind)],
  },
  showsPeople: true,
  showsThings: true,
});

export const Coding = defineWorkspace("coding.coding", {
  leaf: false,
  makers: "people",
  input: obj({}),
  app: "coding.app",                                     // its app view: Coding is the coding app's workspace
  defaultTicks: { everyone: [makeTick(Project)] },
});
```

- **`madeIn: ["coding.coding"]`** keeps "New project" out of every other workspace's `makes`. Coding has none, so it may
  be made in any non-leaf workspace: Super Admin's "New" on Pi offers it to whoever has Make for it there
  ([chapter 13](13-super-admin.md)).
- **`app: "coding.app"`** is data, so the server and the page read the same declaration: the things layer gives every
  workspace below Coding an `info.app` naming Coding's id and this view, and a guest of one session gets the app
  without the page reading anything above her.
- **No view ids in the declaration:** Coding's `workspacePage` registration is its one list of views, and it must
  register its `app` view (the facet fails to load otherwise). A project registers none. (On main, until
  ERNDL-1404 lands, `defineWorkspace` still takes `views: ["coding.app"]`, the ids its `workspacePage` must register.)
- **Everyone in a project gets Make for sessions and notebooks, Link, Hide and Rename.** Leo can start a session in p3,
  hide what comes down into p3, rename p3's sessions. Manage people and Manage ticks go only to the project's maker
  and whom they give them to; the declaration refuses them in `defaultTicks.agents`.
- **`leaf: false`** lets projects hold sessions. Sessions are leaves (chapter 11).
- **`Project` comes first** because Coding's default ticks name it in `makeTick(Project)`.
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

### `coding/server.ts`: the workspace kinds and the rail's views

```ts
// coding/server.ts: Coding comes with its coding tools and subagents, fixed; a project has no hooks; the rail's views.

import { CodingToolsKind, defineFacet, SubagentsKind } from "@earendil-works/p4/v1";
import { serveWorldViews, workspaceServer } from "@earendil-works/p4/v1/server";
import { Coding, Project } from "./contract.ts";
import { ProjectSessions } from "./views.ts";

export default defineFacet((host) => {
  workspaceServer(host, Coding, {
    /** Before Coding's commit: the things it comes with, made in that one commit and fixed in Coding for good. */
    making: async () => ({ things: [
      { kind: CodingToolsKind, name: "Coding tools", input: {}, fixed: true },
      { kind: SubagentsKind, name: "Subagents", input: {}, fixed: true },
    ] }),
  });
  workspaceServer(host, Project, {});
  serveWorldViews(host, [ProjectSessions]);
});
```

```ts
// coding/views.ts: the rail's World views, shared by the server (which registers them) and the page (which names them).

import { defineWorldView, ReadAt, SessionWorkspace } from "@earendil-works/p4/v1";

/** The live sessions right in one level, newest activity first, with the reader's read mark for the unread dot. */
export const ProjectSessions = defineWorldView("coding.project-sessions", {
  of: { kind: "kinds", kinds: [SessionWorkspace.name] },
  depth: "here",
  sort: [{ by: "touchedAt", dir: "desc" }],
  marks: [ReadAt.name],                                   // read without filtering by it: a spec field 1276 adds
});
```

- **One object per workspace kind:** `workspaceServer` serves `<name>.kind` for each, so one plugin serves a workspace
  kind (a second plugin serving it fails to load), with its hooks or, as here, none.
- **Fixed things, not seeds** (things-decisions 195): Coding's `making` names its coding tools and subagents, made in
  Coding's own commit and fixed there; nobody can remove, move or link them elsewhere, and a session hides them if it
  must. People make the rest. Where the coding app asks for the first login (chapter 10) is open, designed with
  [ERNDL-1275 p4: Coding app: the coding and project workspace kinds and the app
  view](https://linear.app/earendil/issue/ERNDL-1275).
- **A World view is registered by name on the server,** and the page names it: a page never sends a spec. Pins would
  be another view, `where: { op: "mine", mark: "coding.pinned", value: true }` over the app's own mark.
- **Instructions stack `all`, defaults `nearest`:** the agent of a session in p3 gets Coding's base instructions, then
  p3's rules; it starts with p3's whole Defaults, not a mix with Coding's.
- **Coding tools and subagents give people no tick.** Nobody is let in on them as a person, the owner included; they
  show to managers only as bare rows (the Context list below).

### `coding/contract.web.tsx`: the workspaces the app shows

**Problem.** The coding app knows how to show a project and a session; a plain workspace someone makes inside Coding in
Super Admin it can't show, and another plugin may want its own kind of workspace in the rail. **Rule.** The app decides:
its contract declares a registry of the workspace kinds it shows, and its view names that registry in `shows`. A
workspace whose workspace kind isn't listed doesn't appear in the app, and its own address opens its own view.

```tsx
// coding/contract.web.tsx: the coding app's registry of the workspace kinds it shows, one entry each.

import type { ComponentType } from "react";
import { defineRegistry } from "@earendil-works/p4/v1";
import type { AppEntry, AppRegistry, OnPiece } from "@earendil-works/p4/v1/web";

/** One workspace kind the app shows: its Pane in the app's main area, and whether the rail lists its children. */
export type CodingWorkspace = AppEntry & {
  readonly Pane: ComponentType<{ workspace: string; piece: readonly string[]; onPiece: OnPiece }>;
  readonly children: boolean;
};

/** Contributed as arrays; composed into a map by workspace kind name. */
export const CodingWorkspaces: AppRegistry<CodingWorkspace> = defineRegistry("coding.workspaces", { version: 1 });
```

- **`AppEntry`** is `{ kind }`, the one field the base reads (it checks that the app shows a workspace's
  workspace kind and that of every workspace between); the rest is the app's own. An `AppRegistry<E>` takes arrays
  of entries and composes them into a `ReadonlyMap` by workspace kind.
- **The token is page-only:** its entries carry components, so it lives in `contract.web.tsx`, not `contract.ts`. A
  plugin that wants its own workspaces in the coding app imports `CodingWorkspaces` and `CodingWorkspace` from the
  coding plugin's web contract and contributes from its own page facet.
- **A `Pane` gets a piece, not a route:** the part of the address after the opened workspace, and `onPiece` to change
  it. A `Pane` with segments of its own builds a typed route from them with `useHostedRoute(shape, piece, onPiece)`;
  one that shows a registered view hands them to `HostedView`, as the session's below does.
- **Another plugin's entry** gets a rail row and its `Pane`, never session behaviour: row facts, status marks and the
  agent thing stay the real sessions'.

### `coding/web.tsx` and the project's make step

```tsx
// coding/web.tsx: the coding app's page side: Coding's app view, the workspaces it shows, the project's look and make
// step.

import { useEffect } from "react";
import { defineFacet, SessionWorkspace, Translations } from "@earendil-works/p4/v1";
import { CodeIcon, composeAppEntries, FolderIcon, HostedView, type OnPiece, pluginTitle, workspacePage } from "@earendil-works/p4/v1/web";
import { CodingView } from "./coding-view.tsx";
import { Coding, Project } from "./contract.ts";
import { CodingWorkspaces } from "./contract.web.tsx";
import { messages } from "./messages.ts";
import { ProjectMake } from "./project-make.tsx";
import { SessionHeader } from "./session-header.tsx";
import { ProjectScreen } from "./settings-screens.tsx";

type PaneProps = { workspace: string; piece: readonly string[]; onPiece: OnPiece };

export default defineFacet((host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: CodeIcon });
  host.serve(CodingWorkspaces, { compose: composeAppEntries });   // the app serves its own registry
  workspacePage(self, Coding, { title: messages.message("coding"), Icon: CodeIcon,
    views: [{ view: "coding.app", title: messages.message("app"), View: CodingView, shows: CodingWorkspaces }] });
  workspacePage(self, Project, { title: messages.message("project"), Icon: FolderIcon, Make: ProjectMake });
  self.contribute(CodingWorkspaces, [
    { kind: Project.name, Pane: ProjectPane, children: true },
    { kind: SessionWorkspace.name, Pane: SessionPane, children: false },
  ]);
  self.contribute(Translations, messages.translations);
});

/** A project in the app: its settings screen. It has no segments of its own, so stray ones are replaced away. */
function ProjectPane({ workspace, piece, onPiece }: PaneProps) {
  useEffect(() => { if (piece.length > 0) onPiece([], "replace"); }, [piece, onPiece]);
  return <ProjectScreen project={workspace} />;
}

/** A session in the app: chapter 11's header over the session view, hosted with the rest of the piece. */
function SessionPane({ workspace, piece, onPiece }: PaneProps) {
  return (
    <section>
      <SessionHeader session={workspace} />
      <HostedView target={{ kind: "workspace", workspace }} view="transcript.session" piece={piece} onPiece={onPiece} />
    </section>
  );
}
```

```tsx
// coding/project-make.tsx: the project's make step: where its sessions start (a machine and a folder).
import { useState } from "react";
import type { Location } from "@earendil-works/p4/v1";
import { type MakeProps, useMessages } from "@earendil-works/p4/v1/web";
import { LocationPicker } from "./location-picker.tsx";
import { messages } from "./messages.ts";

export function ProjectMake({ workspace, onReady }: MakeProps<{ folder: string; machine?: string }>) {
  const { t } = useMessages(messages);
  const [location, setLocation] = useState<Location | null>(null);
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (location) onReady({ folder: location.folder, machine: location.machine }); }}>
      <LocationPicker workspace={workspace} value={location} onChange={setLocation} />
      <p>{t("folderHint")}</p>
      <button type="submit" disabled={location === null}>{t("create")}</button>
    </form>
  );
}
```

- **The app serves its registry:** `host.serve(CodingWorkspaces, { compose: composeAppEntries })` in the facet that
  registers the app view. `composeAppEntries` is the base's one compose: in Chord's table order (plugin name, then
  contribution) it keeps the first entry per workspace kind and reports each later one (`registry_conflict`), so a
  third-party `sessions.session` entry can't replace the coding plugin's.
- **The view entry has no `route`:** an app view's first segment, the workspace it opens, is the base's (it reads it to
  check what the app may open, and to resolve a guest's link without the app's code). Project registers no views:
  opening p3 lands in the coding app with p3 opened.
- **The session is hosted, not drawn:** `transcript.session` is the session's own view (the transcript and the panes
  the person opened beside it, in its own grid). Hosting it with the piece keeps its focused pane in the address, so
  `/w/<coding>/<deploy-fix>/<checklist>?view=coding.app` reopens Deploy fix with its checklist focused.
- **The input is checked again on the server** against `Project`'s `input` schema; the name comes from the add dialog.
- **What reads the start folder is open:** a project's `made` made its Defaults from it, and workspace kinds have no
  `made`; where the folder goes is designed with [ERNDL-1275 p4: Coding app: the coding and project workspace kinds and
  the app view](https://linear.app/earendil/issue/ERNDL-1275) (target §25). Until then Anna sets the project's Defaults
  with "Override here".

### Which view opens

A workspace's views come from two places: its workspace kind's `workspacePage` (`views`, as above) and all-workspace views
registered for every workspace (Super Admin is one, [chapter 13](13-super-admin.md)). The **View** menu in the top bar
lists them for the workspace the page shows, plus the app view it inherits. The first match wins:

*How a workspace picks its view at the page level: the address's view, the remembered choice, Opens with, the
inherited app, its own view, Settings. The remembered choice is a preference (chapter 13 meets it, chapter 14 declares
one).*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    direction TB
    Q["the address's view<br/><small>?view=</small>"]
    PREF["the remembered choice<br/><small>Anna's views preference</small>"]
    SET["Opens with<br/><small>setWorkspaceView, Rename's</small>"]
    APP["the inherited app<br/><small>info.app, if the app shows the path</small>"]
    FIRST["its own view<br/><small>its workspace kind's first</small>"]
    GEN["Settings<br/><small>the generic view</small>"]
  end
  Q -- "absent" --> PREF
  PREF -- "none" --> SET
  SET -- "none" --> APP
  APP -- "none" --> FIRST
  FIRST -- "none" --> GEN
  class APP focus;
  class Q,PREF,SET,FIRST plugin;
  class GEN things;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

- **the address's view:** a valid `?view=`;
- **the remembered choice:** the person's own for this workspace (a preference, with chapter 14's preferences);
- **Opens with:** the workspace's own, set by `setWorkspaceView` on its parent, under Rename;
- **the inherited app:** the app named by `info.app`, but only if the app's registry shows this workspace kind and the
  workspace kind of every workspace between (a session inside a plain workspace inside Coding isn't the coding app's);
- **its own view:** its workspace kind's first view;
- **Settings:** the generic Settings view.

The resolved view is written into the address in place (`?view=coding.app`), so a copied link names its screen for
anyone. Inside the app, the app decides: its main area shows the registry entry's `Pane` for what it opens, whatever
"Opens with" says. The View menu is the way out.

**App links name the app's workspace.** Kim, a guest of Deploy fix only, follows its invite link `/w/<deploy-fix>`.
Deploy fix inherits the coding app and has no Opens with of its own, so the address is replaced with
`/w/<coding>/<deploy-fix>?view=coding.app`. The base reads Deploy fix's `info.app` (which names Coding's id, never its
name) and never Coding itself: Kim isn't present there. She gets the app with `workspace` = Deploy fix. Anna, opening
the same link, gets it with `workspace` = Coding.

### `coding/coding-view.tsx`: the rail beside what is open

`CodingView` gets `WorkspaceViewProps`: `{ workspace, route }`. `workspace` is the highest workspace the viewer is
present in on the path from Coding down to what is open: Coding for Anna; for Kim, Deploy fix itself, never a name
above it. `route.value` is what the app opens, the first segment of its piece of the address: a workspace's id, or
`undefined` at the app's start. That segment is the base's for every app view: the base reads it and checks it (the
workspace inherits this app, and the app shows it and every workspace between) before the view renders, and keeps
following it, so `route.value` names a workspace the app may show. An invalid one (the app no longer shows it) is
replaced before anything renders: a reader present in Coding gets the app's start; anyone else gets that workspace's own
address, by the order (a session opens its transcript), so Kim keeps Deploy fix even if the app stopped showing it. The
view takes `open` as given and never checks it itself.

**The rail follows the registry.** It lists only what the app shows: at each level the workspaces right below whose
workspace kind the registry lists (sessions aside), expanding those whose entry has `children: true`, and the sessions
right below each such level. A contributed workspace kind shows and expands as a project does; a session below a
workspace the app doesn't show (a plain workspace inside p3) never appears, since it would open its own view.

```tsx
// coding/coding-view.tsx: the coding app: the rail (what the app's registry shows, level by level) beside what the
// route opens: that workspace's Pane from the registry, or the app's start.

import { useState } from "react";
import { mayMake, SessionWorkspace } from "@earendil-works/p4/v1";
import {
  type WorkspaceViewProps, SessionMark, SettingsButton, useAction, useChildren, useMessages, useRegistry, useWorldView,
  SheetFrame, useSheet, useWatch, useWorkspace, type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { type CodingWorkspace, CodingWorkspaces } from "./contract.web.tsx";
import { messages } from "./messages.ts";
import { NewSessionForm } from "./new-session.tsx";
import { ProjectSessions } from "./views.ts";

/** What the app opens: a workspace's id, or undefined at its start. */
type Open = string | undefined;
type Entries = ReadonlyMap<string, CodingWorkspace>;
type OnOpen = (id: string) => void;

export function CodingView({ workspace, route }: WorkspaceViewProps<Open>) {
  const { t } = useMessages(messages);
  const entries = useRegistry(CodingWorkspaces);             // undefined while the registry loads
  if (entries === undefined) return <p>{t("loading")}</p>;
  const open = route.value;
  const go: OnOpen = (id) => route.go(id);                    // a history entry: Back returns to what was open
  return (
    <div className="coding">
      <nav><Level workspace={workspace} entries={entries} onOpen={go} /></nav>
      <main>{open === undefined ? <Start workspace={workspace} onOpen={go} /> : <OpenPane open={open} route={route} entries={entries} />}</main>
    </div>
  );
}

/** The app's start: nothing opened. Only a reader present in the app's workspace gets here. */
function Start({ workspace, onOpen }: { workspace: string; onOpen: OnOpen }) {
  const { t } = useMessages(messages);
  return (
    <section>
      <p>{t("pickOne")}</p>
      <NewSession workspace={workspace} onOpen={onOpen} />
      <SettingsButton workspace={workspace} />
    </section>
  );
}

/** What the route opens: its workspace kind's entry in the registry, given the rest of the piece. */
function OpenPane({ open, route, entries }: { open: string; route: ViewRoute<Open>; entries: Entries }) {
  const held = useWorkspace(open);
  const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
  const entry = info === undefined ? undefined : entries.get(info.kind);
  if (entry === undefined) return null;                       // loading: the base checked that the app shows it
  return (
    <entry.Pane workspace={open} piece={route.inner}
      onPiece={(piece, how) => (how === "push" ? route.go(open, piece) : route.replace(open, piece))} />
  );
}

/** One level of the rail: the listed workspaces right below `workspace`, then the sessions right below it. */
function Level({ workspace, entries, onOpen }: { workspace: string; entries: Entries; onOpen: OnOpen }) {
  const { t } = useMessages(messages);
  const shown = [...entries.keys()].filter((name) => name !== SessionWorkspace.name);
  const children = useChildren(workspace, { kinds: shown, archived: false });
  const action = useAction();
  return (
    <ul>
      {children.kind === "ready" && children.rows.map((row) => (
        <WorkspaceRow key={row.workspace} workspace={row.workspace} name={row.name}
          expands={entries.get(row.kind)?.children === true} entries={entries} onOpen={onOpen} />
      ))}
      {children.kind === "ready" && children.moreAfter && (
        <li><button onClick={() => action.run((ctx) => children.more(ctx))}>{t("more")}</button></li>
      )}
      <SessionGroup workspace={workspace} onOpen={onOpen} />
    </ul>
  );
}

type RowProps = { workspace: string; name: string; expands: boolean; entries: Entries; onOpen: OnOpen };

/** A listed workspace: opens in the app; with `children: true` it expands into a level of its own. */
function WorkspaceRow({ workspace, name, expands, entries, onOpen }: RowProps) {
  const [expanded, setExpanded] = useState(true);
  return (
    <li>
      {expands && <button onClick={() => setExpanded(!expanded)}>{expanded ? "▾" : "▸"}</button>}
      <button onClick={() => onOpen(workspace)}>{name}</button>
      {expands && expanded && <Level workspace={workspace} entries={entries} onOpen={onOpen} />}
    </li>
  );
}

/** The live sessions right in `workspace` (the registered view, depth "here"), with "+" where `makes` offers one. */
function SessionGroup({ workspace, onOpen }: { workspace: string; onOpen: OnOpen }) {
  const { t } = useMessages(messages);
  const rows = useWorldView(ProjectSessions, workspace);   // ListHold<ViewRow>: the viewer is the caller
  const action = useAction();
  if (rows.kind !== "ready") return null;
  return (
    <li>
      <NewSession workspace={workspace} onOpen={onOpen} />
      <ul>
        {rows.rows.map((row) => (                            // a session line's row: its id is the session's
          <li key={row.id}><button onClick={() => onOpen(row.id)}><SessionMark row={row} /> {row.name}</button></li>
        ))}
      </ul>
      {rows.moreAfter && <button onClick={() => action.run((ctx) => rows.more(ctx))}>{t("moreSessions")}</button>}
    </li>
  );
}

/** "+": the new-session form as a sheet; making the session opens it in the app (taking the sheets' entry). */
function NewSession({ workspace, onOpen }: { workspace: string; onOpen: OnOpen }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(workspace);
  const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
  const sheet = useSheet();
  if (makes === undefined || !mayMake(makes, SessionWorkspace)) return null;
  return (
    <>
      <button aria-label={t("newSession")} onClick={() => sheet.open("new-session")}>+</button>
      {sheet.isOpen("new-session") && (
        <SheetFrame title={t("newSession")} onClose={() => sheet.close()}>
          <NewSessionForm project={workspace} onMade={onOpen} />
        </SheetFrame>
      )}
    </>
  );
}
```

The form sits in `/v1/web`'s sheet frame, `SheetFrame { title, onClose, children }`: Elanor's `Modal` from 48rem of
the viewport, a full-screen `Drawer` below (a sheet covers the page, so the viewport decides). Its close button,
Escape and a click on the backdrop all call `onClose`, which closes the sheet through `useSheet`, so the history
entry goes with it; the frame never closes itself.

- **The rail opens with the route,** never with `useOpenWorkspace`: `route.go(session)` writes the app's piece through
  its host (the page, or a Super Admin tab), so Back steps through the sessions and projects Anna clicked, full page and
  inside a tab alike. `useOpenWorkspace` leaves the app for a workspace's own address, as Super Admin's Go to does.
- **The registry may still be loading:** `useRegistry` answers `undefined` until the registry's first composition, and
  the view shows its loading state; the base's check of `open` waits the same way, and replaces nothing meanwhile.
- **The `Pane` gets the rest of the piece:** `route.inner` is what follows the opened workspace (for a session, its
  focused pane), and the `Pane` reports its own changes through `onPiece`, which the app maps onto `route.go` or
  `route.replace` with `open` in front.
- **The start is an empty state,** "Pick a project or a session", with New session where `makes` offers one and the
  `SettingsButton` for the app's workspace. It is never a settings screen: `/w/<coding>?view=coding.app` always means
  this screen, and only a reader present in Coding reaches it (a project-only reader's links always name what they
  open).
- **`useChildren(level, { kinds, archived: false })`** lists the workspaces right below whose workspace kind the
  registry shows, for whoever is present in them: rows `{ workspace, kind, name, sort }`, paged.
- **`useWorldView(ProjectSessions, level)`** gives the level's sessions as World rows (`ViewRow`: `id`, `name`, the
  facts `touchedAt` and `attention`, the summary, the reader's marks), with the generic list answer (`moreAfter`,
  `more`). One per level, each with its own paging; a report moves its session in every view holding it.
- **The new-session form is a sheet** (`useSheet`, target §18 and §21): a modal on desktop, a full-screen sheet on a
  phone; Back, Escape, the backdrop and the close button close it (`sheet.close()`). Each `useSheet()` keys its sheets
  apart, so the start's New session and every level's "+" can all use the id `"new-session"`. `onOpen(session)` is a
  navigation (`route.go`) made while the form is open, whose entry takes the open sheets' history entry (target
  §21), so Back from the new session lands where Anna was, never on a dead form.
- **Pins and Archive are left out to stay short:** the coding app keeps pins as its own mark (`coding.pinned`, set
  per person and session) and shows them in a view whose `where` reads it, paged whatever their age. Its Archive group
  lists the archived children of a level (`useChildren(level, { kinds: [SessionWorkspace.name], archived: true })`).
- **`SessionMark { row }`** draws a row's status mark in priority: failed (red), unread (bold: the reader's
  `sessions.read-at` mark before the summary's newest answer), working, idle. Marks are for real sessions only: a
  contributed workspace's row has none.

### `coding/settings-screens.tsx`: one screen per level

```tsx
// coding/settings-screens.tsx: the flat settings screens: Coding (defaults, logins) and a project (name, defaults).
// Each control reads the nearest thing and writes the one at its level.

import { useState } from "react";
import { mayMake, ModelProviderV1, SessionDefaultsKind, withTicks } from "@earendil-works/p4/v1";
import {
  AddThing, FromLabel, ModelPicker, useAction, useMakeIn, useMessages, useNewSessionModels, useThing, useThings, useWatch, useWorkspace,
} from "@earendil-works/p4/v1/web";
import { AskForLogin } from "./ask-for-login.tsx";
import { messages } from "./messages.ts";

/** Coding's screen: its session defaults and its logins. */
export function CodingScreen({ coding }: { coding: string }) {
  return (
    <section>
      <DefaultsRow level={coding} />
      <LoginsRow coding={coding} />
    </section>
  );
}

/** A project's screen: its session defaults (renaming a project is Coding's Rename, in its Settings view). */
export function ProjectScreen({ project }: { project: string }) {
  const held = useWorkspace(project);
  const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
  return (
    <section>
      <h2>{info?.name}</h2>
      <DefaultsRow level={project} />
    </section>
  );
}

/** The session defaults row: the nearest defaults' model, edited here, overridden here, or inherited. */
function DefaultsRow({ level }: { level: string }) {
  const { t } = useMessages(messages);
  const listed = useThings(level, { of: SessionDefaultsKind });              // whole, live, nearest last
  const found = (listed.kind === "ready" ? listed.rows : []).at(-1);         // the nearest
  const own = found?.from === null ? found : undefined;                       // the one here
  const nearest = useThing(SessionDefaultsKind, level, found?.id);
  const defaults = useWatch(nearest.kind === "ready" ? withTicks(nearest.ref, "read")?.defaults : undefined);
  const held = useWorkspace(level);                 // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const makes = useWatch(ws?.makes);
  const models = useNewSessionModels(level);
  const makeIn = useMakeIn();
  const action = useAction();
  if (found === undefined || defaults === undefined) return <p>{t("defaults")}: {t("noDefaults")}</p>;
  const set = own && nearest.kind === "ready" ? withTicks(nearest.ref, "edit") : undefined;  // Edit on the one here
  const override = listed.kind === "ready" && own === undefined && makes !== undefined && mayMake(makes, SessionDefaultsKind);   // not while loading
  const unlink = own && ws && withTicks(ws, "link");                                      // Link here
  const write = (next: typeof defaults) =>
    action.run((ctx) =>
      set !== undefined
        ? set.set({ defaults: next }, ctx)
        : makeIn(level, SessionDefaultsKind, { name: t("defaults"), input: { defaults: next } }, ctx));   // Override here
  const editable = set !== undefined || override;
  return (
    <section>
      <h3>{t("defaults")} <small><FromLabel origin={found.from} /></small></h3>
      {models && <ModelPicker models={models} value={defaults.model} onChange={editable ? (model) => write({ ...defaults, model }) : undefined} />}
      <label>
        <input type="checkbox" checked={defaults.shared} disabled={!editable} onChange={(event) => write({ ...defaults, shared: event.target.checked })} />
        {t("sharedSessions")}
      </label>
      {override && <small>{t("overrideHint")}</small>}
      {unlink && own && <button onClick={() => action.run((ctx) => unlink.unlinkThing({ thing: own.id }, ctx))}>{t("useInherited")}</button>}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}

/** Coding's logins: add one through a model provider kind's sign-in, or ask someone who may. */
function LoginsRow({ coding }: { coding: string }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(coding);                // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const makes = useWatch(ws?.makes);
  const [adding, setAdding] = useState(false);
  const mayAdd = (makes !== undefined && mayMake(makes, ModelProviderV1)) || (ws !== undefined && withTicks(ws, "link") !== undefined);
  return (
    <section>
      <h3>{t("logins")}</h3>
      {mayAdd ? <button onClick={() => setAdding(true)}>{t("addLogin")}</button> : <AskForLogin workspace={coding} />}
      {adding && <AddThing workspace={coding} of={ModelProviderV1} onAdded={() => setAdding(false)} onClose={() => setAdding(false)} />}
    </section>
  );
}

```

- **The nearest and the one here come from `useThings`:** its rows always come nearest last, ordered by the World (from
  the top of the path down, the things linked here last, as the harness holds them; a page sorts them by name for
  display), so the last row is the nearest; it is the one here when its `from` is `null` (ERNDL-1410's row shape: else
  the id of the workspace above). A nearer thing the person isn't let in on doesn't show.
- **The one here** is where writing goes; "Override here" makes it, offered only when the rows have loaded and none
  is here.
  Because the kind allows one per workspace, two pages racing to override make one: the second make is refused in the
  store's commit.
- **"Override here" copies every field:** `{ ...defaults, model }` takes location, shared and opensWith from what is
  shown and changes one.
- **`FromLabel { origin }`** says "set here", "from Coding" or "from above" under the hidden-names rule
  ([chapter 5](05-workspaces.md)).
- The coding plugin's `messages.ts` gains the texts used here.

### The Context list: the management listing

Deploy fix's Context list must show the coding tools, which give people no tick, so `useThings` (chapter 5) leaves them
out. The coding app adds no list of its own: the pane's `SettingsButton` opens the session's Settings view, whose
built-in `<WhatIsHere>` lists things from above with their Hide switches, managers' bare rows included, as §14 of the
target API requires. Chapter 5's `ContextList` is how such a list is built; for an app that draws its own (the sessions
plugin in its own screens), here it is upgraded to the management listing. A plugin never imports another plugin's
files, so the coding app couldn't reuse it by import anyway.

```tsx
// excerpt: sessions/context-list.tsx
// add useManagedThings to the imports; in ContextList, where the one useThings was:
const things = useThings(workspace, { from: "above" });
const managed = useManagedThings(workspace, { from: "above" });   // denied unless Hide, Link or Manage ticks here
const above = managed.kind === "ready" ? managed : things;        // a manager sees bare rows too; others what they may use

// after `ws` and chapter 7's `share` state are declared, before the ready check:
const manageTicks = ws !== undefined && withTicks(ws, "manageTicks") !== undefined;   // Who may opens on a bare row only so
// The open Share modal's row, if it is still listed.
const shared = above.kind === "ready" ? above.rows.find((row) => row.thing === share) : undefined;

// per row: a bare row says so, and Who may shows only where its table would open
{row.name} {row.letIn ? "" : <small>{t("bareRow")}</small>} <small><FromLabel origin={row.from} /></small>
{(row.letIn || manageTicks) && <button onClick={() => setShare(row.thing)}>{t("whoMay")}</button>}

// after the map, instead of chapter 7's condition: the modal shows only while its row stays eligible
{shared !== undefined && (shared.letIn || manageTicks) &&
  <ManageDialog workspace={workspace} part="share" thing={shared.thing} onClose={() => setShare(undefined)} />}
```

- **The management listing** gives Hide, Link and Manage ticks holders a bare row for everything here, `{ thing, kind,
  implements, name, from, hidden, available, letIn }`, also for things they aren't let in on. A bare row carries no
  members and opens no reference; `Workspace.hideThing` is the write.
- **Both lists are held:** hooks can't be called conditionally, and `useManagedThings` answers `denied` for a caller
  without those ticks, who keeps chapter 5's list. Paging (`above.more`) stays as it was.
- **Who may on a bare row:** only Manage ticks admits to a bare thing's `WhoMay` (chapter 13), so a Hide holder gets
  the switch but no Who may button there. An open modal shows only while its row stays eligible; the selection stays, so
  it would show again if the right came back, until the person closes it.

### A third-party sidebar: "Active sessions"

**Problem.** The coding app's rail is one arrangement of the sessions; others want another. A plugin author wants one
list of every session that is working or failed, across all of Anna's projects, with nothing else
in it. **Example.** A plugin `@acme/p4-active` adds a view "Active sessions" to every workspace. Opened on Coding it
lists Deploy fix (working) and Hello world (failed) from both projects; clicking one shows its transcript beside the
list. **Rule.** Everything the rail reads is public API: World views (`defineWorldView`, `serveWorldViews`,
`useWorldView`), `useChildren`, `useManagedThings`, `SessionMark`, `Transcript`. A plugin builds its own sidebar from
them: it registers its own World view from its server facet, and its page names it, with the same rule as the rail:
presence shows a session's activity. The plugin registers its page view for every workspace with `workspaceView(self,
{ view, title, View, route })`, one of the all-workspace views of "Which view opens" above; chapter 13 builds Super
Admin the same way. Which session is selected is the view's own piece of the address, so a copied link opens it with
the same session selected, and Back steps back through the selections.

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
// acme-active/views.ts: the World view, shared by the server facet (which registers it) and the page (which names it).
import { defineWorldView, ReadAt, SessionWorkspace } from "@earendil-works/p4/v1";

/** Every session below the scope that is working or failed, newest activity first. */
export const ActiveSessionsView = defineWorldView("acme.active-sessions", {
  of: { kind: "kinds", kinds: [SessionWorkspace.name] },
  depth: "below",
  where: { op: "attention", values: ["working", "failed"] },
  sort: [{ by: "touchedAt", dir: "desc" }],
  marks: [ReadAt.name],                                   // a spec field 1276 adds
});

// acme-active/server.ts: registered while the plugin is installed.
import { defineFacet } from "@earendil-works/p4/v1";
import { serveWorldViews } from "@earendil-works/p4/v1/server";
import { ActiveSessionsView } from "./views.ts";

export default defineFacet((host) => {
  serveWorldViews(host, [ActiveSessionsView]);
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
import { MAIN_CONVERSATION } from "@earendil-works/p4/v1";
import {
  type WorkspaceViewProps, type RouteShape, SessionMark, Transcript, useAction, useMessages, useWorldView,
} from "@earendil-works/p4/v1/web";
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
  const rows = useWorldView(ActiveSessionsView, workspace);
  const selected = route.value;
  const action = useAction();
  if (rows.kind !== "ready") return null;
  return (
    <div className="active">
      <nav>
        <h2>{t("active")}</h2>
        <ul>
          {rows.rows.map((row) => (
            <li key={row.id}>
              <button onClick={() => route.go(row.id)}><SessionMark row={row} /> {row.name}</button>
            </li>
          ))}
        </ul>
        {rows.moreAfter && <button onClick={() => action.run((ctx) => rows.more(ctx))}>{t("more")}</button>}
      </nav>
      <main>{selected !== undefined && <Transcript session={selected} conversation={MAIN_CONVERSATION} />}</main>
    </div>
  );
}
```

Its `messages.ts` holds `active: "Active sessions"` and `more: "More"`.

- **A all-workspace view gets `WorkspaceViewProps`,** `{ workspace, route }`, like a workspace kind's views. Its
  `route` follows the `RouteShape` it registered: `parse` reads its own segments (a malformed piece falls back to the
  start with a replace), `format` writes them, and `route.go` makes a history entry through whatever hosts the view:
  the page full page, or a Super Admin tab (at home `/w.<coding>~v.acme.active/<deploy-fix>?view=things.admin`). The
  view never writes the address itself.
- **The same rows as the rail:** World rows of the sessions below the workspace the reader is present in, with their
  facts (`touchedAt`, `attention`), their summary (`run`, `busy`, `answeredAt`) and the reader's read mark. A private
  session the reader isn't present in has no row.
- **The filter runs on the server:** the view's `where` keeps only working and failed sessions, and a report
  that changes a session's attention moves it in or out of the list, live; "More" loads the next page. No counts.
- **Read marks:** the built-in `Transcript` sets the reader's `sessions.read-at` mark with the newest answer it shows,
  so opening a session here clears its unread mark everywhere. A sidebar that opens sessions without a transcript sets
  the mark itself (`MyMarks.set`), with the same checks.
- **Nothing private:** the plugin reads only `/v1`, `/v1/server` and `/v1/web`, as the coding app does, and starts no
  worker. Its arrangement is its own; pins, if it wants them, are a mark of its own plugin read by a view of its own.
- **The View menu offers it** on every workspace, like Super Admin (chapter 13); Anna's choice is remembered per
  workspace.

## What happens when ...

**Anna makes the coding app and p3.**
1. In Super Admin, on Pi's node, "New" lists the workspace kinds `makes` offers Anna: Coding (no `madeIn`),
   not Project (`madeIn: ["coding.coding"]`). She makes Coding; its commit puts her in with every workspace tick.
2. The same commit makes Coding's coding tools and subagents, fixed in Coding. Anna makes its Defaults, Base
   instructions and Skills from its settings screen and links her login; what comes from Pi (This device, the vault)
   reaches it from above.
3. Anna presses "New project" in Coding: `ProjectMake` hands `{ folder: "/home/anna/p3-things", machine }`, which
   nothing reads yet (open, above). The commit makes p3 with Project's default ticks. On p3's screen she presses
   "Override here" on the defaults row (that folder, This device) and makes Project rules.

**Leo opens the coding app.** Anna put Leo into Coding by name (chapter 6), so he is present there. The view's
`workspace` is Coding. His rail lists p3 and pi-mono; in p3 his sessions and Anna's shared ones, with marks, and Anna's
private "Rotate keys" not at all. "Billing audit", where Anna withheld Everyone's Read and Send, shows with its
activity like the others; opening it gives him no transcript. Nothing he reads starts a worker.

**Anna clicks Deploy fix in the rail, then its checklist.** The rail calls `route.go(deploy-fix)`; the page host writes
the address `/w/<coding>/<deploy-fix>?view=coding.app` (a history entry). The base reads `deploy-fix` as the opened
workspace, checks it (it inherits `coding.app` from Coding, and the registry lists `sessions.session`), and the app
renders the session entry's `Pane` with the rest of the piece, empty: the transcript. Anna opens the checklist beside
it; the session view reports its focused pane through `onPiece`, and the address becomes
`/w/<coding>/<deploy-fix>/<checklist>?view=coding.app`. Back focuses the transcript again, then returns to the app's
start. In a Super Admin tab the same clicks write the tab's address instead
(`/w.<coding>~v.coding.app/<deploy-fix>/...?view=things.admin` at home, chapter 13): the app doesn't know which host
it has.

**Anna lets pi-mono follow Coding, then overrides it again.** pi-mono had Defaults of its own, so its row read "set
here" and edits called `set`. "Use inherited" unlinks them (Anna has Link in pi-mono). The row now reads "from Coding"
with Override here; picking gpt-5.4-mini (Coding's OpenAI login offers it) makes pi-mono new Defaults with every field.
A session started in pi-mono afterwards starts with pi-mono's whole Defaults again.

**Anna switches Skills off in Deploy fix.** The Context list's switch calls `hideThing({ thing: skills, shown: false })`
on Deploy fix's `Workspace`. Deploy fix's agent no longer holds the skills thing; its part is called with an empty list
and its prompt section goes. Every other session keeps the skills.

## Recap

| API | What it does |
|---|---|
| `defineWorkspace(name, { leaf, madeIn, makers, input, defaultTicks, showsPeople, showsThings, app })` | a kind of workspace ([reference](16-reference.md)) |
| `workspaceServer(host, WorkspaceKind, hooks)` | a workspace kind registered on the server, with its hooks (`making`, naming the things it is made with; `made` after its commit), or none |
| `app: "<viewId>"` on the workspace kind, `info.app` | its app view as data; the workspaces below inherit it |
| `workspacePage`'s `views: [{ view, title, View, route?, shows? }]`, `WorkspaceViewProps` (`{ workspace, route }`) | a workspace kind's views; an app view names the registry of what it shows |
| `AppRegistry<E>` of `AppEntry` entries with a `Pane`, `shows`, `host.serve(R, { compose: composeAppEntries })` | the workspaces an app shows, each drawn by its `Pane` with its piece; served by the app |
| the View menu and its order | the address's view, the remembered choice, Opens with, the inherited app, its own view, Settings |
| `route.value`, `route.go`, `route.inner`; `RouteShape { parse, format }` | a view's piece of the address, through its host; Back steps through it |
| `HostedView { target, view, piece, onPiece }` | shows a registered view inside another, with its piece (the session view in the app) |
| `useChildren(workspace, { kinds, archived })` | workspaces right below: the rail's levels |
| `useSheet()` (`open(id, { ended }?)`, `close`, `isOpen`) | a sheet in the history: the open sheets share one entry, Back closes them; a navigation's page takes their entry; `ended` tells the opener once it ended |
| `defineWorldView`, `serveWorldViews(host, views)`, `useWorldView(View, scope, { since?, keep? })` | the rail's live lists: World views registered by name on the server, named by the page; public, so any plugin builds its own sidebar |
| `ReadAt`, `unread`, `SessionMark { row }` | the reader's read mark on a session, the unread condition, a session row's status mark |
| `SessionDefaultsKind` | what a new session starts with; `stacking: "nearest"` |
| `workspaceView(self, { view, title, View, route })` | a view on every workspace, of any workspace kind (a third-party sidebar) |
| `useThings(workspace, { of: Kind })` | its rows nearest last: the last is the one here (`from === null`), else the nearest above |
| `useManagedThings(workspace, filter)` | the management listing: bare rows for Hide, Link and Manage ticks holders |

Next: [13 · Super Admin](13-super-admin.md), one view on every workspace, and setup agents.
