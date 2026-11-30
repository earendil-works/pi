# 12 · An app: the coding app

## The use case

Anna wants one place for coding: a **Coding** workspace that holds what every coding session shares (her logins, the
coding tools, base instructions, subagents, skills, session defaults), with a **project** per repository below it (p3,
pi-mono), each with its own folder, model and rules, and the sessions inside the projects. She wants a rail on the left
listing projects and their sessions with live status, and one settings screen per level: Coding, a project, a session.
She sets Coding's default model to gpt-5.5; p3 keeps defaults of its own, pi-mono should simply follow Coding. In Deploy
fix she switches the skills from above off for that session only.

## What you'll learn

- **Workspace family members:** your own kinds of workspace with `WorkspaceKind.familyMember` (`leaf`, `madeIn`,
  `input`, `defaultGrants`), seeds made in `made` with `makeThing(..., { seed })`, `info.seeds`.
- **An app view:** a family member's page `views` with `app: true` (`FamilyMemberViewProps`), and which view opens (the
  View menu).
- **The rail:** `useChildren`, `useSessionRows` with its shells, `SessionMark`; and a third-party sidebar, "Active
  sessions", built from the same public API.
- **Flat settings screens:** `SessionDefaultsKind`, reading with `useNearest` (met in chapter 11), writing to the one
  here (`useHere`, chapter 11), "Override here" and "Use inherited"; the management listing (`useManagedThings`) for the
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
      <div class="row"><span class="badge k-workspace">p</span> docs <span class="muted">· setting up…</span></div>
      <div class="h">Sessions</div>
      <div class="row"><span class="dot"></span> Scratch</div>
      <div class="h">Archive · 3</div>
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

### An app is a workspace family member with an app view

**Problem.** Workspaces so far were plain ([chapter 5](05-workspaces.md)): a box for things and people. The coding app
needs workspaces that know what they are: a project only inside Coding, with a folder; Coding seeding its shared things
when it is made; everyone in a project allowed to start sessions without anybody ticking boxes first.

**Example.** The coding plugin contributes two family members to the workspace family `things.workspace` (all
workspaces are one family, [chapter 9](09-families-machines.md)): `coding.coding` and `coding.project`. Project
declares `madeIn: ["coding.coding"]` (so "New project" appears only in Coding), a make input with the folder, and
default grants giving everyone in a project Make for sessions and notebooks. Coding's `made` seeds the shared things;
a project's `made` seeds its own defaults and rules. Coding's page part has one view, the app, with `app: true`:
projects and sessions below have no view of their own, so they open in the coding app.

**Rule.** Workspace family members differ by data (leaf, make input, `madeIn`, default grants, views) and by what
their `made` seeds. All share the `Workspace` contract and the same workspace ticks.

*The coding app's tree: each workspace family member seeds its things after its commit; the session's agent thing is
the one fixed seed.*

```mermaid
flowchart TB
  subgraph SERVER["Server"]
    direction TB
    PI["Pi (things.pi)<br/><small>This device, vault, logins</small>"]
    CO["Coding (coding.coding)<br/><small>the app view lives here</small>"]
    CS["Coding's seeds<br/><small>defaults, instructions, tools, ...</small>"]
    P3["p3 (coding.project)<br/><small>madeIn coding.coding</small>"]
    PS["p3's seeds<br/><small>Defaults, Project rules</small>"]
    DF["Deploy fix (sessions.session)<br/><small>leaf</small>"]
    AG["Agent<br/><small>fixed seed</small>"]
  end
  PI -- "contains" --> CO
  CO == "made: makeThing(..., { seed })" ==> CS
  CO -- "contains" --> P3
  P3 == "made: makeThing(..., { seed })" ==> PS
  P3 -- "contains" --> DF
  DF -- "made" --> AG
  class CO,P3 focus;
  class PI,DF things;
  class CS,PS,AG plugin;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### Seeds

**Problem.** `made` runs after the workspace's commit and is retried until it succeeds. Plain makes in it could make
Defaults twice, and a seed people removed must not come back on a retry. Example: p3's `made` makes Defaults, then the
server crashes before Project rules; the retry must find Defaults, not make another.

**Rule.** A seed is made with `makeThing(..., { seed: "defaults" })`, as chapter 11's agent thing was. The key is
unique per workspace and kind, recorded in the same commit: a retry answers the existing thing (`{ seed: "existing" }`),
a removed seed stays removed (`{ seed: "removed" }`), a seed of a kind not installed is made when it registers (`{ seed:
"waiting" }`). The workspace's `info.seeds` shows progress: `seeding` until `made` returned, then `ready` with the kinds
still waiting, or `failed` with the error while it retries. The rail shows all three.

### The rail: who sees which session

**Problem.** Being present in a session is not being let in on its agent thing. A rail that sorted or counted every
session by activity would leak the activity of sessions the reader may not look into. Example: Anna's session "Billing
audit" in p3 is shared, so Leo is present in it from above, but Anna withheld Read and Send from Everyone on its agent
thing, and Leo has no other route to it (he isn't its maker, nor the owner). Leo sees its name as a **shell** row, but
not its activity or run state, and it moves neither his sorted list nor its count. Anna herself sees every session in
full: the owner holds every people tick by a route of her own.

*Leo's rail in p3: his own sessions and Anna's shared ones with their marks; "Billing audit" only as a name.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Coding › <b>p3</b></span><span class="who">Leo</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">p3 <span class="btn">+</span></div>
      <div class="row"><span class="dot run"></span> Deploy fix</div>
      <div class="row"><span class="dot"></span> <b>ERNDL-1193</b></div>
      <div class="row muted">Billing audit <span class="muted">· name only</span></div>
    </div>
    <div class="main"><div class="note">No dot, no bold, not counted: Leo isn't let in on Billing audit's agent thing.</div></div>
  </div>
</div>
```

**Rule.** `SessionRows`, the sessions plugin's list on the server, splits the sessions a reader is present in by
admission on each agent thing first. Only admitted sessions are filtered, ordered, counted and paged; the rest
are shells, sorted by name. Reading it never starts a worker: run states come from the workers' reports kept on the
server.

*The rail's admission rule: split by admission on the agent thing before any filter, order or count.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Leo"]
    RAIL["SessionGroup (p3)<br/><small>useSessionRows</small>"]
  end
  subgraph SERVER["Server"]
    ALL["sessions Leo is present in<br/><small>one probe of the index</small>"]
    IN["let in on the agent thing<br/><small>full rows</small>"]
    OUT["not let in<br/><small>shell: name, place</small>"]
    LIST[("list, count<br/><small>by lastActivity</small>")]
    SH[("shells<br/><small>by name</small>")]
  end
  RAIL -- "{ workspace: p3, archived: false, depth: 0 }" --> ALL
  ALL == "admission first" ==> IN
  ALL == "admission first" ==> OUT
  IN --> LIST
  OUT --> SH
  LIST -. "live rows" .-> RAIL
  SH -. "live names" .-> RAIL
  class IN,OUT focus;
  class RAIL plugin;
  class ALL things;
  class LIST,SH store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### Flat settings screens

**Problem.** A project wants its own defaults, but should start from Coding's, and going back must be one click. And a
session should be able to switch off something that comes from above without touching it for everyone else.

**Example.** Every project seeds Defaults of its own (its folder and model), so p3's row reads "set here" and edits p3's
thing. On pi-mono's screen Anna presses "Use inherited": pi-mono's Defaults are unlinked (their seed key remembers it,
so no retry brings them back), and the row reads "gpt-5.5, from Coding" with "Override here". Picking gpt-5.4-mini
there, another model of Coding's OpenAI login (the only login at or above pi-mono; chapter 10's Anthropic login serves
Deploy fix only), makes pi-mono a new Defaults thing with every field (location and shared copied from what the row
showed). In Deploy fix's Context list, Anna switches Skills off: that hides the skills thing in Deploy fix only.

**Rule.** Each control on a level's screen maps to a thing:
1. **Read the nearest** thing of that kind at or above, labelled by its `Origin` ("from Coding", or "from above").
   When the nearest is one the person isn't let in on, say "set nearer by someone else" and offer nothing; never fall
   back to a farther one.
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
  P->>S: useNearest(SessionDefaultsKind, pi-mono)
  S-->>P: found, from: above(Coding), defaults { gpt-5.5, ... }
  rect rgb(255,244,229)
  P->>W: makeIn(pi-mono, SessionDefaultsKind, { input: { defaults: { ...shown, model } } })
  W->>S: commit: pi-mono's Defaults (one per workspace)
  end
  S-->>P: live update: nearest is pi-mono's own, from: here
  P->>W: later, "Use inherited": unlinkThing({ thing })
```

## The code

The coding plugin: `contract.ts`, `server.ts`, `web.tsx`, the project's make step, the app view and the settings
screens. It reuses the location picker (chapter 9), `AskForLogin` and `askForFirstLogin` (chapter 10), and the
new-session form and session pane (chapter 11).

### `coding/contract.ts`: the two family members

```ts
// coding/contract.ts: the coding app's two workspace family members: Coding (shared things, projects below) and a
// project (a folder, optionally a machine and a model, that the sessions below start with; only in Coding).

import { makeTick, ModelChoice, NotesKind, obj, opt, SessionWorkspace, str, WorkspaceKind } from "@earendil-works/p4/v1";

export const Project = WorkspaceKind.familyMember("coding.project", {
  version: 1,
  leaf: false,
  makers: "people",
  madeIn: ["coding.coding"],
  input: obj({ folder: str(), machine: opt(str()), model: opt(ModelChoice) }),
  defaultGrants: {
    everyone: [makeTick(WorkspaceKind, SessionWorkspace), makeTick(NotesKind), "link", "hide", "rename"],
    agents: [makeTick(NotesKind)],
  },
  showsPeople: true,
  showsThings: true,
});

export const Coding = WorkspaceKind.familyMember("coding.coding", {
  version: 1,
  leaf: false,
  makers: "people",
  input: obj({}),
  defaultGrants: { everyone: [makeTick(WorkspaceKind, Project)] },
});
```

- **`madeIn: ["coding.coding"]`** keeps "New project" out of every other workspace's `makes`. Coding has none, so it may
  be made in any non-leaf workspace: Pi's launcher offers it to whoever has Make for it there.
- **Everyone in a project gets Make for sessions and notebooks, Link, Hide and Rename.** Leo can start a session in p3,
  hide what comes down into p3, rename p3's sessions. Manage people and Manage ticks go only to the project's maker
  and whom they give them to; the declaration refuses them in `defaultGrants.agents`.
- **`leaf: false`** lets projects hold sessions. Sessions are leaves (chapter 11).
- **`Project` comes first** because Coding's default grants name it in `makeTick(WorkspaceKind, Project)`.
- **`NotesKind` comes from `/v1`,** like every built-in kind: the coding plugin never imports the notes plugin's files.

### `sessions.defaults`: what a new session starts with

The sessions plugin declares the session defaults kind; the coding app seeds it at each level.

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
    edit: { label: m("tickEdit"), for: "people", gives: ["defaults", "set"] },
  },
  defaultGrants: { everyone: ["read"], agents: ["use"] },          // edit: the maker and the owner only
  input: obj({ defaults: SessionDefaults }),
  one: { name: "Defaults", input: { defaults: { model: null, location: null, shared: true, opensWith: null } } },
});
```

A new session's start values are read as the server (chapter 11), whatever the Agents row says; agents' Use lets a
coordinator agent read them.

### `coding/server.ts`: what each family member seeds

```ts
// coding/server.ts: what Coding and a project make after their commit. Seeds by key, so a retried `made` makes nothing
// twice and a removed seed stays removed.

import { defineFacet, InstructionsKind, MachineKind, SessionDefaultsKind, SkillsKind, SubagentsKind, CodingToolsKind, until, WorkspaceKind } from "@earendil-works/p4/v1";
import { makeThing, OneThing, Things } from "@earendil-works/p4/v1/server";
import { askForFirstLogin } from "./first-login.ts";
import { Coding, Project } from "./contract.ts";

export default defineFacet((_host, self) => {
  self.contribute(WorkspaceKind.familyMembers.server, [
    Coding.server({
      /** After Coding's commit; retried until it succeeds. Seeds what every session below shares. */
      made: async ({ workspace, by }, ctx) => {
        const things = await ctx.get(Things, {});
        await makeThing(things, SessionDefaultsKind, { workspace, name: "Defaults", by, seed: "defaults",
          input: { defaults: { model: null, location: null, shared: true, opensWith: null } } }, ctx);
        await makeThing(things, InstructionsKind, { workspace, name: "Base instructions", by, seed: "instructions", input: {} }, ctx);
        await makeThing(things, CodingToolsKind, { workspace, name: "Coding tools", by, seed: "tools", input: {} }, ctx);
        await makeThing(things, SubagentsKind, { workspace, name: "Subagents", by, seed: "subagents", input: {} }, ctx);
        await makeThing(things, SkillsKind, { workspace, name: "Skills", by, seed: "skills", input: {} }, ctx);
        // Last, so no later step can fail and retry `made` after it asked. Keyed: a retry while the request is still
        // open answers that one; requests dedupe only open ones, so asking after it was completed would ask again.
        await askForFirstLogin(workspace, by, ctx);
      },
    }),
    Project.server({
      /** After the project's commit; retried until it succeeds. `workspace` is the new project, `parent` Coding. */
      made: async ({ workspace, input, by }, ctx) => {
        const things = await ctx.get(Things, {});
        const device = await ctx.get(OneThing, { kind: MachineKind.name });                  // This device
        const machine = input.machine ?? (await until(device.thing, (id) => id !== "", ctx));
        await makeThing(things, SessionDefaultsKind, { workspace, name: "Defaults", by, seed: "defaults",
          input: { defaults: { location: { machine, folder: input.folder }, model: input.model ?? null, shared: true, opensWith: null } } }, ctx);
        await makeThing(things, InstructionsKind, { workspace, name: "Project rules", by, seed: "rules", input: {} }, ctx);
      },
    }),
  ]);
});
```

- **One contribution for both family members:** a facet contributes once per registry.
- **`made` gets `{ workspace, parent, input, by }`:** `workspace` is the new workspace, where the seeds are linked.
- **`OneThing { kind }`** (chapter 9) finds This device; its `thing` is `""` until it is made, so `until` waits for
  it.
- **Instructions stack `all`, defaults `nearest`:** the agent of a session in p3 gets Coding's base instructions, then
  p3's rules; it starts with p3's whole Defaults, not a mix with Coding's.
- **Coding tools and subagents give people no tick.** Nobody is let in on them as a person, the owner included; they
  show to managers only as bare rows (the Context list below).

### `coding/web.tsx` and the project's make step

```tsx
// coding/web.tsx: the coding app's page side: Coding's app view, the project's look and make step.

import { defineFacet, Translations, WorkspaceKind } from "@earendil-works/p4/v1";
import { CodeIcon, FolderIcon, pluginTitle } from "@earendil-works/p4/v1/web";
import { CodingView } from "./coding-view.tsx";
import { Coding, Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProjectMake } from "./project-make.tsx";

export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: CodeIcon });
  self.contribute(WorkspaceKind.familyMembers.page, [
    Coding.page({ title: messages.message("coding"), Icon: CodeIcon,
      views: [{ view: "coding.app", title: messages.message("app"), View: CodingView, app: true }] }),
    Project.page({ title: messages.message("project"), Icon: FolderIcon, Make: ProjectMake, views: [] }),
  ]);
  self.contribute(Translations, messages.translations);
});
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

- **`app: true`** makes the coding view open for every workspace below Coding too, until another family member's app
  view. That is why `Project` has `views: []`: opening p3 lands in the coding app with `open` naming p3.
- **The input is checked again on the server** against `Project`'s `input` schema; the name comes from the add dialog.

### Which view opens

A workspace's views come from two places: its family member's page part (`views`, as above) and family-wide views
registered for every workspace (Super Admin is one, [chapter 13](13-super-admin.md)). The **View** menu in the top bar
lists them for the workspace open in the address, plus the app view it inherits. The first match wins:

*How a workspace picks its view: the address, then the person's remembered choice, then the workspace's own, then
what it inherits. The person's choice is a preference (a per-person value, chapter 13).*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    direction TB
    Q["?view=<br/><small>a valid id in the address</small>"]
    PREF["views preference<br/><small>Anna's last choice here</small>"]
    SET["setView<br/><small>the workspace's own, Rename's</small>"]
    APP["inherited app view<br/><small>app: true above</small>"]
    FIRST["family member's first view<br/><small>its page part</small>"]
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

1. a valid `?view=` in the address;
2. the person's remembered choice for this workspace;
3. the workspace's own "Opens with" (`setView`, under Rename);
4. the app view it inherits (`app: true` above it);
5. its family member's first view;
6. the generic Settings view.

Inside an app, navigation keeps the app's view: clicking a session in the rail opens it in the coding app, whatever is
remembered for that session. The View menu is the way out.

### `coding/coding-view.tsx`: the rail beside what is open

`CodingView` gets `FamilyMemberViewProps`: `{ workspace, open }`. `workspace` is the highest workspace the viewer is
present in on the path from Coding down to `open`: Coding for Anna; for Kim, a guest of Deploy fix and of nothing above
it, Deploy fix itself, never a name above it.

```tsx
// coding/coding-view.tsx: the coding app: the rail (projects with their sessions, sessions right in Coding, Archive)
// beside what `open` names: Coding's screen, a project's screen, or a session.

import { useState } from "react";
import { mayMake, SessionWorkspace, WorkspaceKind } from "@earendil-works/p4/v1";
import {
  type FamilyMemberViewProps, SessionMark, Settings, useAction, useChildren, useMessages, useOpenWorkspace, useSessionRows, useWatch,
  useWorkspace,
} from "@earendil-works/p4/v1/web";
import { Coding, Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { NewSessionForm } from "./new-session.tsx";
import { SessionPane } from "./session-pane.tsx";
import { CodingScreen, ProjectScreen } from "./settings-screens.tsx";

export function CodingView({ workspace, open }: FamilyMemberViewProps) {
  const { t } = useMessages(messages);
  return (
    <div className="coding">
      <nav>
        <ProjectList coding={workspace} />
        <SessionGroup workspace={workspace} title={t("sessionsHere")} depth={1} />
        <ArchiveCount coding={workspace} />
      </nav>
      <main>{open === undefined ? <p>{t("nothingOpen")}</p> : <OpenPane open={open} />}</main>
    </div>
  );
}

/** The projects right below Coding, a page at a time, each with its sessions and its setup state. */
function ProjectList({ coding }: { coding: string }) {
  const { t } = useMessages(messages);
  const projects = useChildren(coding, { familyMembers: [Project.name] });
  const action = useAction();
  if (projects.kind !== "ready") return null;
  return (
    <section>
      <h2>{t("projects")}</h2>
      {projects.rows.map((row) => (
        <div key={row.workspace}>
          <SessionGroup workspace={row.workspace} title={row.name} depth={0} />
          {row.seeds.kind === "seeding" && <small>{t("settingUp")}</small>}
          {row.seeds.kind === "failed" && <small role="alert">{t("setupFailed", row.seeds.error)}</small>}
        </div>
      ))}
      {projects.moreAfter && <button onClick={() => action.run((ctx) => projects.more(ctx))}>{t("moreProjects")}</button>}
    </section>
  );
}

/** One group of the rail: the live sessions of `workspace` (its subtree, or right in it with depth 1), with "+". */
function SessionGroup({ workspace, title, depth }: { workspace: string; title: string; depth: number }) {
  const { t } = useMessages(messages);
  const rows = useSessionRows(workspace, { archived: false, depth, since: 0 });
  const held = useWorkspace(workspace);
  const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
  const openWorkspace = useOpenWorkspace();
  const action = useAction();
  const [adding, setAdding] = useState(false);
  const plus = makes !== undefined && mayMake(makes, WorkspaceKind, SessionWorkspace);
  if (rows.kind !== "ready") return null;
  return (
    <section>
      <h3>
        <button onClick={() => openWorkspace(workspace)}>{title}</button>
        {plus && <button aria-label={t("newSession")} onClick={() => setAdding(true)}>+</button>}
      </h3>
      {adding && <NewSessionForm project={workspace} onClose={() => setAdding(false)} />}
      <ul>
        {rows.rows.map((row) => (
          <li key={row.session}><button onClick={() => openWorkspace(row.session)}><SessionMark row={row} /> {row.name}</button></li>
        ))}
        {rows.shells.map((row) => (
          <li key={row.session} title={t("noActivity")}><button onClick={() => openWorkspace(row.session)}>{row.name}</button></li>
        ))}
      </ul>
      {rows.moreAfter.list && <button onClick={() => action.run((ctx) => rows.more("list", ctx))}>{t("moreSessions")}</button>}
      {rows.moreAfter.shells && <button onClick={() => action.run((ctx) => rows.more("shells", ctx))}>{t("moreNames")}</button>}
    </section>
  );
}

/** Archive: how many sessions in the app are archived. */
function ArchiveCount({ coding }: { coding: string }) {
  const { t } = useMessages(messages);
  const rows = useSessionRows(coding, { archived: true, depth: 0, since: 0 });
  return <p>{t("archive")}{rows.kind === "ready" && ` · ${rows.count}`}</p>;
}

/** What `open` names: Coding's screen, a project's screen, a session, or any other workspace's Settings view. */
function OpenPane({ open }: { open: string }) {
  const held = useWorkspace(open);
  const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
  if (info === undefined) return null;
  if (info.familyMember === Coding.name) return <CodingScreen coding={open} />;
  if (info.familyMember === Project.name) return <ProjectScreen project={open} />;
  if (info.familyMember === SessionWorkspace.name) return <SessionPane session={open} />;
  return <Settings target={{ kind: "workspace", workspace: open }} />;   // another family member installed below
}
```

- **`useChildren(coding, { familyMembers: [Project.name] })`** lists the workspaces right below, for whoever is present
  in them: rows `{ workspace, familyMember, name, seeds }`, paged.
- **`useSessionRows(workspace, { archived, depth, since })`** gives `rows`, `shells`, `count`, `moreAfter` (one end flag
  per list: `{ list, shells }`), `more(list, ctx)` and `markRead(session, conversation, through, ctx)`. One per group,
  each with its own paging.
- **Pins are the app's own,** not the sessions plugin's: the coding app keeps them in its `coding.sidebar` preference
  (`pinned`, chapter 14) and shows them as a Pinned group with `useSessionRowsOf(coding, pinned)`, a paged list of
  exactly those sessions, whatever their age, admitted ones in `rows` and the others as shells. This rail leaves the
  Pinned group out to stay short.
- **`SessionMark { row }`** draws a row's status mark in priority: failed (red), waiting for approval (chapter 14),
  unread (bold), working, idle.
- **Shells are plain names,** paged on their own: "more names" shows only while `moreAfter.shells` says a page follows,
  and calls `more("shells", ctx)`. Opening one shows what the viewer is let in on there, perhaps only its name and
  Settings.
- **"+" only where `mayMake` offers sessions:** with Project's default grants, everyone in p3.

### `coding/settings-screens.tsx`: one screen per level

```tsx
// coding/settings-screens.tsx: the flat settings screens: Coding (defaults, logins) and a project (name, defaults).
// Each control reads the nearest thing and writes the one at its level.

import { useState } from "react";
import { LoginKind, mayMake, SessionDefaultsKind, withGranted } from "@earendil-works/p4/v1";
import {
  AddThing, FromLabel, ModelPicker, useAction, useHere, useMakeIn, useMessages, useNearest, useNewSessionModels, useWatch, useWorkspace,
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
  const nearest = useNearest(SessionDefaultsKind, level);
  const here = useHere(SessionDefaultsKind, level);
  const found = nearest.kind === "found" ? nearest : undefined;
  const defaults = useWatch(found && withGranted(found.ref, "defaults")?.defaults);
  const held = useWorkspace(level);                 // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const makes = useWatch(ws?.makes);
  const models = useNewSessionModels(level);
  const makeIn = useMakeIn();
  const action = useAction();
  if (nearest.kind === "unavailable") return <p>{t("defaults")}: {t("setNearerBySomeoneElse")}</p>;   // rule 1
  if (found === undefined || defaults === undefined) return <p>{t("defaults")}: {t("noDefaults")}</p>;
  const own = here.kind === "found" ? here : undefined;
  const set = own && withGranted(own.ref, "set");                                         // Edit on the one here
  const override = here.kind === "none" && makes !== undefined && mayMake(makes, SessionDefaultsKind);   // Make here; not while loading
  const unlink = own && ws && withGranted(ws, "unlinkThing");                             // Link here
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
      {unlink && own && <button onClick={() => action.run((ctx) => unlink.unlinkThing({ thing: own.thing }, ctx))}>{t("useInherited")}</button>}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}

/** Coding's logins: add one through a login family member's sign-in, or ask someone who may. */
function LoginsRow({ coding }: { coding: string }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(coding);                // loading | denied | ready { ref }
  const ws = held.kind === "ready" ? held.ref : undefined;
  const makes = useWatch(ws?.makes);
  const [adding, setAdding] = useState(false);
  const mayAdd = (makes !== undefined && mayMake(makes, LoginKind)) || (ws !== undefined && withGranted(ws, "linkThing") !== undefined);
  return (
    <section>
      <h3>{t("logins")}</h3>
      {mayAdd ? <button onClick={() => setAdding(true)}>{t("addLogin")}</button> : <AskForLogin workspace={coding} />}
      {adding && <AddThing workspace={coding} kinds={[LoginKind]} onAdded={() => setAdding(false)} onClose={() => setAdding(false)} />}
    </section>
  );
}

```

- **`useNearest(Kind, workspace)`** answers `found` (with `thing`, `from`, `ref`), `unavailable` (the nearest is one the
  person isn't let in on: never fall back past it) or `none`.
- **`useHere(Kind, workspace)`** (chapter 11) answers the one thing of a `stacking: "nearest"` kind linked here, or
  `none` (or `loading`). Writing goes there; "Override here" makes it, offered only on `none`, never while loading.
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
const manageTicks = ws !== undefined && withGranted(ws, "setTick") !== undefined;   // Who may opens on a bare row only so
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
  familyMember, name, from, hidden, available, letIn }`, also for things they aren't let in on. A bare row carries no
  members and opens no reference; `Workspace.hideThing` is the write.
- **Both lists are held:** hooks can't be called conditionally, and `useManagedThings` answers `denied` for a caller
  without those ticks, who keeps chapter 5's list. Paging (`above.more`) stays as it was.
- **Who may on a bare row:** only Manage ticks admits to a bare thing's `WhoMay` (chapter 13), so a Hide holder gets
  the switch but no Who may button there. An open modal shows only while its row stays eligible; the selection stays, so
  it would show again if the right came back, until the person closes it.

### A third-party sidebar: "Active sessions"

**Problem.** The coding app's rail is one arrangement of the sessions; others want another. A plugin author wants one
list of every session that is working, waiting for approval or failed, across all of Anna's projects, with nothing else
in it. **Example.** A plugin `@acme/p4-active` adds a view "Active sessions" to every workspace. Opened on Coding it
lists Deploy fix (working) and Hello world (failed) from both projects; clicking one shows its transcript beside the
list. **Rule.** Everything the rail reads is public API: `useSessionRows` (the sessions plugin's `SessionRows`),
`useChildren`, `useManagedThings`, `SessionMark`, `Transcript`. A plugin builds its own sidebar from them, with the same
admission rule: sessions the reader isn't let in on stay shells and never show activity. The plugin registers its view
for every workspace with `workspaceView(self, { view, title, View })`, one of the family-wide views of "Which view
opens" above; chapter 13 builds Super Admin the same way.

*The "Active sessions" view on Coding, from a third-party plugin: the same rows the rail reads, another arrangement.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › <b>Coding</b> · View: Active sessions ▾</span><span class="who">Anna</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">Active · 2</div>
      <div class="row on"><span class="dot run"></span> Deploy fix <span class="muted">· p3</span></div>
      <div class="row"><span class="dot fail"></span> Hello world <span class="muted">· pi-mono</span></div>
    </div>
    <div class="main">
      <div class="row"><b>Agent</b> <span class="muted">The build fails in packages/ai: a missing export …</span></div>
      <div class="note">The transcript of the selected session: the built-in Transcript, checked against Anna's ticks.</div>
    </div>
  </div>
</div>
```

```tsx
// acme-active/web.tsx: registers "Active sessions" as a view on every workspace.
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { workspaceView } from "@earendil-works/p4/v1/web";
import { ActiveSessions } from "./active-sessions.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  workspaceView(self, { view: "acme.active", title: messages.message("active"), View: ActiveSessions });
  self.contribute(Translations, messages.translations);
});
```

```tsx
// acme-active/active-sessions.tsx: the sessions below a workspace that are working, waiting or failed, beside the
// transcript of the one selected.
import { useState } from "react";
import { MAIN_CONVERSATION } from "@earendil-works/p4/v1";
import {
  type FamilyMemberViewProps, FromLabel, SessionMark, Transcript, useAction, useMessages, useSessionRows,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The view; `workspace` is where it is opened. */
export function ActiveSessions({ workspace }: FamilyMemberViewProps) {
  const { t } = useMessages(messages);
  const rows = useSessionRows(workspace, { archived: false, depth: 0, since: 0 });
  const [selected, select] = useState<string | undefined>(undefined);
  const action = useAction();
  if (rows.kind !== "ready") return null;
  // Rows are admitted sessions; shells carry no run state, so they never count as active.
  const active = rows.rows.filter((row) => row.run.kind !== "idle" && row.run.kind !== "stopped");
  return (
    <div className="active">
      <nav>
        <h2>{t("active")} · {active.length}</h2>
        <ul>
          {active.map((row) => (
            <li key={row.session}>
              <button onClick={() => select(row.session)}>
                <SessionMark row={row} /> {row.name} <small><FromLabel origin={row.parent} /></small>
              </button>
            </li>
          ))}
        </ul>
        {rows.moreAfter.list && <button onClick={() => action.run((ctx) => rows.more("list", ctx))}>{t("more")}</button>}
      </nav>
      <main>{selected !== undefined && <Transcript session={selected} conversation={MAIN_CONVERSATION} />}</main>
    </div>
  );
}
```

Its `messages.ts` holds `active: "Active sessions"` and `more: "More"`.

- **A family-wide view gets `FamilyMemberViewProps`,** `{ workspace, open? }`, like a family member's views.
- **The same rows as the rail:** `rows` are sessions whose agent thing the reader is let in on, with their
  `run` state (`busy`, `waiting` for approval, `failed`, `stopped`, `idle`), `parent` as an `Origin`, `unread`,
  `model` and `location`. `shells` are sessions the reader may only know the name of; this view leaves them out.
- **The filter runs on the page:** `useSessionRows` filters only by `archived`, `depth` and `since` on the server. A
  page of rows is ordered by `lastActivity`, so the active sessions are mostly on the first page; "More" loads the
  next.
- **Read marks:** the built-in `Transcript` marks what it shows as read, so opening a session here clears its unread
  mark everywhere. A sidebar that opens sessions without a transcript calls `rows.markRead(session, conversation,
  through, ctx)` itself, with the same checks as the coding rail.
- **Nothing private:** the view reads only `/v1` and `/v1/web`, as the coding app does, and starts no worker. Its
  arrangement is its own; pins, if it wants them, go into its own preference and come back through
  `useSessionRowsOf(workspace, pinned)`, as the coding app's do.
- **The View menu offers it** on every workspace, like Super Admin (chapter 13); Anna's choice is remembered per
  workspace.

## What happens when ...

**Anna makes the coding app and p3.**
1. In Pi's launcher, "New" lists the workspace family members `makes` offers Anna: Coding (no `madeIn`), not Project
   (`madeIn: ["coding.coding"]`). She makes Coding; its commit puts her in with every workspace tick.
2. Coding's `made` seeds Defaults, Base instructions, Coding tools, Subagents and Skills, each by key, then asks for the
   first login. If the server dies after Coding tools, the retry answers the first three as `existing` and goes on.
3. Anna presses "New project" in Coding: `ProjectMake` hands `{ folder: "~/p3-things", machine }`. The commit makes
   p3 with Project's default grants. Its `made` seeds p3's Defaults (that folder, This device) and Project rules. Until
   `made` returns, the rail shows p3 "setting up…".

**Leo opens the coding app.** Anna put Leo into Coding by name (chapter 6), so he is present there. The view's
`workspace` is Coding. His rail lists p3 and pi-mono; in p3 his sessions and Anna's shared ones, with marks, and Anna's
private "Rotate keys" not at all. "Billing audit", where Anna withheld Everyone's Read and Send, shows as a shell,
without activity, and isn't counted. Nothing he reads starts a worker.

**Anna lets pi-mono follow Coding, then overrides it again.** pi-mono's Defaults came from its own seed, so its row read
"set here" and edits called `set`. "Use inherited" unlinks them (Anna has Link in pi-mono); the seed key remembers the
removal, so a retried `made` doesn't bring them back. The row now reads "from Coding" with Override here; picking
gpt-5.4-mini (Coding's OpenAI login offers it) makes pi-mono new Defaults with every field. A session started in pi-mono
afterwards starts with pi-mono's whole Defaults again.

**Anna switches Skills off in Deploy fix.** The Context list's switch calls `hideThing({ thing: skills, shown: false })`
on Deploy fix's `Workspace`. Deploy fix's agent no longer holds the skills thing; its part is called with an empty list
and its prompt section goes. Every other session keeps the skills.

## Recap

| API | What it does |
|---|---|
| `WorkspaceKind.familyMember(name, { leaf, madeIn, makers, input, defaultGrants, showsPeople, showsThings })` | a kind of workspace ([reference](16-reference.md)) |
| `Family.server({ made })` for a workspace family member | seeds after the commit, retried until done |
| `makeThing(..., { seed })`, `info.seeds` | retry-safe seeds; seeding, ready (with waiting kinds) or failed |
| page part `views: [{ view, title, View, app }]`, `FamilyMemberViewProps` | a family member's views; `app: true` opens it for the workspaces below |
| the View menu and its order | `?view=`, the person's choice, `setView`, the inherited app, the first view, Settings |
| `useChildren(workspace, { familyMembers })` | workspaces right below, with their seeds state |
| `useSessionRows(workspace, { archived, depth, since })` | the rail's live lists: rows, shells, count, and `markRead`; public, so any plugin builds its own sidebar |
| `useSessionRowsOf(workspace, sessions)` | a given set of sessions (an app's pins), paged like the rail's lists |
| `SessionMark { row }` | a session's status mark |
| `SessionDefaultsKind` | what a new session starts with; `stacking: "nearest"` |
| `workspaceView(self, { view, title, View })` | a view on every workspace, of any family member (a third-party sidebar) |
| `useNearest(Kind, workspace)` | read the effective thing: `found`, `unavailable` or `none` |
| `useManagedThings(workspace, filter)` | the management listing: bare rows for Hide, Link and Manage ticks holders |

Next: [13 · Super Admin](13-super-admin.md), one view on every workspace, and setup agents.
