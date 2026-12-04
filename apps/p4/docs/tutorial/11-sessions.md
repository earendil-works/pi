# 11 · Sessions: a workspace with agents in it

This chapter teaches sessions as built: the agent thing as [ERNDL-1250 p4: The agent thing and
SessionAccess](https://linear.app/earendil/issue/ERNDL-1250) built it in the sessions plugin, made as a fixed thing in
the session's own make commit (target §8, "Things a workspace is made with", §9). Archiving subagents comes with
ERNDL-1266 (planned).

## The use case

Anna starts the session "Deploy fix" in the project p3, on OpenAI's gpt-5.5 (Coding's only login so far) and on This
device. Leo, present in p3, may read the transcript and write to the agent; Kim, whom Anna also invites into Deploy fix
as a guest, may only watch. Anna also starts a private session, "Rotate keys", that nobody else in p3 sees. While Deploy
fix runs, the agent moves itself to a second checkout, `~/p3-release`, to run the slow release build there; later, once
the Anthropic login of chapter 10 exists, Anna switches the model to Claude from the session header. Leo's rail (the
coding app's list of sessions) lists Deploy fix but not Rotate keys, and reading it never starts a worker.

## What you'll learn

- **The session workspace and its agent thing:** the workspace kind `sessions.session` (leaf, `agent: true`), the agent
  thing `sessions.agent` (`AgentKind`), a **fixed thing** its `making` names, made in the session's own make commit,
  served on the server and owning the session's data.
- **The agent thing's ticks:** Read, Send (every message; includes Read), Stop, Configure (`configure`: `setModel`,
  `moveLocation`, `setCompaction`), Archive subagents; private sessions (`shared: false`).
- **Starting a session:** `makeIn` with the session's make input, start locations, the model picker
  (`useNewSessionModels`, `ModelPicker`), the nearest defaults shown but not sent (`useThings`' last row), and handing
  the new session to the app, which opens it in its own route (chapter 12).
- **Working in it:** the agent thing from `useThings(session, { of: AgentKind })`, `useSessionModels`, `Transcript`, the
  agent's `location_move`, and a tool card (`toolCard`).

## What Anna sees

*Deploy fix in Anna's browser: the header's location chip and the composer's model and thinking pickers are the agent
thing's settings, the transcript shows tool calls as cards.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › p3 › <b>Deploy fix</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="row"><span class="chip">This device: /home/anna/p3-release</span>
      <span class="btn">Settings</span></div>
    <div class="row"><b>Anna</b> Run the release build in ~/p3-release and tell me what fails.</div>
    <div class="row"><span class="badge k-machine">→</span> Moved to /home/anna/p3-release <span class="muted">· location_move</span></div>
    <div class="row"><span class="badge k-machine">$</span> npm run build <span class="muted">· bash · exit 1</span></div>
    <div class="row"><span class="badge k-notes">S</span> Ran a script <span class="muted">· 3 calls</span></div>
    <div class="row"><b>Agent</b> <span class="muted">The build fails in packages/ai: a missing export …</span></div>
    <div class="row"><span class="input">Message the agent…</span> <span class="btn primary">Send</span></div>
    <div class="row"><span class="input">gpt-5.5 (OpenAI) ▾</span> <span class="input">medium ▾</span></div>
  </div>
</div>
```

*The "+" on p3 opens the new-session sheet. Each field shows the nearest session defaults Anna may read; fields she
leaves alone aren't sent, so the server fills them from the same defaults.*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">New session in p3</div>
    <div class="row">Model <span class="input">gpt-5.5 ▾</span> <span class="muted">from p3's defaults</span></div>
    <div class="row">Where <span class="input">This device ▾</span> <span class="input">/home/anna/p3-things</span> <span class="muted">from p3's defaults</span></div>
    <div class="row">Who sees it <span class="input">Private ▾</span> <span class="muted">default: shared</span></div>
    <div class="row"><span class="btn primary">Start</span></div>
    <div class="note">Anna picked Private for "Rotate keys": only that field is sent. People from above don't see it at all.</div>
  </div>
</div>
```

*The Share modal of Deploy fix's agent thing: these ticks are the per-session rights over the agents.*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Share · Deploy fix · Agent</div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Send</th><th>Stop</th><th>Configure</th><th>Archive subagents</th></tr>
      <tr><td>Everyone here</td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td></tr>
      <tr><td>Anna <span class="muted">· maker</span></td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
      <tr><td>Leo</td><td><span class="c inherited"></span></td><td><span class="c inherited"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td></tr>
      <tr><td>Kim <span class="muted">· guest</span></td><td><span class="c inherited"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td><td><span class="c empty"></span></td></tr>
      <tr><td>Agents</td><td><span class="c empty"></span></td><td></td><td></td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
    </table>
    <div class="note">Agents get Configure and Archive subagents by default: the agent may pick its model, move itself and archive its subagents.</div>
  </div>
</div>
```

## The concept

### A session is a workspace; its agents live in a thing

**Problem.** People need rights over a session's agents: read the transcripts, write to the agents, stop a run, change
the model. But agents are a party, not a thing ([chapter 7](07-who-may.md)), and a workspace's own ticks only manage the
workspace (Make, Link, Manage people, ...). Where would "Kim may watch but not type" go?

**Example.** A session S is a workspace of the workspace kind `sessions.session`: a **leaf** (it holds things and
people, never workspaces) with `agent: true` (the things layer puts the party "this session's agent" into it when it is
made). In the same commit as S, the sessions plugin makes S's **agent thing** A, of the kind `sessions.agent`. A holds
the main agent and its subagents, each with its own conversation, model and location. Kim's "watch, don't type" is
Read without Send on A.

**Rule.** Per-session rights over the agents are ticks on A:

| Tick on A | For | Gives |
|---|---|---|
| Read (`read`) | people and agents | see the transcripts (gives no member) |
| Send (`send`) | people | write to the agents; includes Read |
| Stop (`stop`) | people | stop a run; includes Read |
| Configure (`configure`) | people and agents | `setModel`, `moveLocation`, `setCompaction`; includes Read |
| Archive subagents (`archive`, ERNDL-1266, planned) | people and agents | `archiveAgent`: a subagent leaves the list and stops its work |

A's defaults: Everyone here Read and Send, a share's guests Read, the agents `configure` (and `archive`, with
ERNDL-1266). The maker gets every tick. Archiving the session itself is not a tick on A: it is the parent's, like any
workspace's (chapter 13). A also keeps the session's data in its kind's own store: what people and agents chose, what
the worker reported, and the session's own folder.

**Send is every message.** A turn, a steering message while a run goes on and a queued follow-up all need Send, and
Send includes Read, as an editing tick includes the reading one (chapter 3): nobody writes to agents whose transcripts
they can't see. Stop and Configure include Read too. The agents hold Configure by default to switch their own model
or move; at a session the Agents party is that session's own agents, so no other session's agent reads it.

**A fixed thing.** S's `making` names A as its fixed thing, and A is made in S's own make commit: there is no moment in
which S exists without A. A is linked in S only, can't be unlinked, moved or linked elsewhere, goes with S, and S has
exactly one. Nothing runs after the commit, so nothing needs retrying.

**A is served on the server.** Every session header reads model, location and run state. If that woke the workers,
opening the coding app would start dozens. So the sessions plugin serves A with `thingServer` like any kind, over its
kind's own store: the settings people and agents chose, and the run states the worker reports. Reading A never starts a
worker. Lists don't read A at all: they read the session's row in the things layer's World, whose facts A publishes
after its commits (chapter 12).
The worker's own objects (the transcript, the conversations) stay on the worker and check their caller's ticks on A,
method by method (Read, Send, Stop).

**The worker keeps its work going.** The session's worker reports what its agents do through `OwnAgent`, one report at
a time, fenced by the worker's incarnation and a `seq` the server keeps, and stays up while a run goes on or a Durable
sleep is armed, its own timer waking the sleep. The server starts a worker only when it could have lost it: whenever the
runner changes (the server's start, a reload of the runner plugin, a wrap over it), one pass starts every session whose
row says it was working or sleeping, after a sweep deletes what workers of removed sessions left behind.

*Who holds what: S and A on the server, the conversations on the worker, which checks every caller's ticks on A.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    HD["session header<br/><small>model and location chips</small>"]
    TC["Transcript<br/><small>a conversation, tool cards</small>"]
  end
  subgraph WORKER["Worker · Deploy fix"]
    CV["conversations<br/><small>main agent, subagents</small>"]
  end
  subgraph SERVER["Server"]
    S["Deploy fix (sessions.session)<br/><small>leaf, agent party in it</small>"]
    A["Agent (sessions.agent)<br/><small>ticks Read, Send, Stop, ...</small>"]
    CFG[("A's store<br/><small>model, location, reports, folder</small>")]
  end
  HD -- "setModel / moveLocation" --> A
  TC -- "send, stop, read" --> CV
  CV == "ticks on A (SessionAccess)" ==> A
  S -- "fixed thing" --> A
  A -- "writes" --> CFG
  CFG -. "settings to follow" .-> CV
  CV -. "reports (OwnAgent)" .-> CFG
  class A,S focus;
  class HD,TC,CV plugin;
  class CFG store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### Private sessions

**Problem.** "Rotate keys" must not show up for Leo at all, not even for a moment between two commits.

**Example.** The new-session form sends `shared: false`. The session's `making` answers `showsPeople: false`, so
people from above aren't present in S; and A is made `without: { everyone: ["read", "send"] }`. The workspace, Anna's
maker rows and the switch land in one commit.

**Rule.** A private session hides people from above and gives Everyone here nothing on A. Leo isn't present in it, so it
isn't in his lists, not even as a name. If Anna later puts Leo in, he sees its name, but not its transcript: Everyone's
Read and Send were never written.

This differs from hiding one person ([chapter 6](06-people.md)): Leo is hidden in Birthday, below Family, while
everyone else from above still sees it. A private session hides everyone from above at once, from its first commit.

### Starting a session: what the server fills in

**Problem.** A form's prefill can be stale or forged, and an empty field must mean "use the defaults", while an explicit
"no folder" must not quietly become "inherit".

**Rule.** Each field the form leaves out comes from the nearest session defaults (a kind each level may have,
[chapter 12](12-an-app.md)), read as the server. A model must be one the session would get (`NewSessionModels`),
rechecked just before the commit. Where the session starts is decided by one table:

| Asked | Starts |
|---|---|
| a location | there, if the maker may use its machine (Use; Work for an agent); else the make is refused |
| `null` (no folder) | a folder of its own on This device, if the maker may use it; else on no machine |
| left out, and the defaults name a usable location with a folder | there |
| left out, otherwise | a folder of its own on This device, if usable; else on no machine |

"May use" is the machine rule of [chapter 9](09-interfaces-machines.md), checked in the session's parent at the commit.

*Making Deploy fix: `making` resolves the input and names the agent thing; A's `making` writes its row; one commit
writes S and A.*

```mermaid
sequenceDiagram
  participant P as Anna's page
  participant W as Server: Workspace (p3)
  participant X as Server: sessions plugin
  participant S as Server: things store
  P->>W: makeWorkspace({ kind: "sessions.session", input: { model } })
  W->>X: making: nearest defaults fill location, shared
  X-->>W: { requires: [Use on This device, model offered], things: [Agent { model, location }, fixed] }
  W->>X: A's making: its row, the session's folder
  W->>W: recheck requires
  rect rgb(255,244,229)
  W->>S: commit: S and A, Anna and S's agent party put in, Anna's ticks, A's default ticks
  end
  S-->>P: { workspace: Deploy fix }
```

## The code

The sessions plugin is built in; its declarations show what a session is. The coding app's page code
(the new-session form, the session header) and two additions to the environments plugin are what you write.

### `sessions/contract.ts`: the two declarations

```ts
// excerpt: sessions/contract.ts
// the session workspace kind
/** Where a new session starts: a checked location, a folder of its own on this device's machine, or nowhere. */
export const StartLocation = union([
  obj({ kind: lit("at"), location: Location }),
  obj({ kind: lit("ownFolder"), machine: str() }),        // the machine resolved at the make, never looked up again
  obj({ kind: lit("nowhere") }),
]);

export const SessionWorkspace = defineWorkspace("sessions.session", {
  leaf: true,
  agent: true,                                       // its own agent is present in it
  makers: "anyone",                                  // people, and agents with the Make tick
  // What the form may set; a field left out comes from the nearest defaults. location null: a folder of its own.
  input: obj({ shared: opt(bool()), model: opt(ModelChoiceOrNull), location: opt(union([Location, nul()])), opensWith: opt(ViewOrNull) }),
  defaultTicks: { agents: [MAKE_ANY] },             // capped by each kind's makers: the content kinds
  summary: SessionSummary,                           // what every list shows of a session (chapter 12)
});
// Its own view, `transcript.session`, is the transcript plugin's: `workspaceView` with `kinds: [SessionWorkspace]`, so
// it is offered on sessions only; the kind declares no view ids (ERNDL-1404, planned).
```

```ts
// excerpt: sessions/contract.ts
// the agent thing, one per session
export const AgentKind = defineThing("sessions.agent", {
  version: 1,
  makers: "plugin",
  workspaces: "one",
  input: obj({ model: ModelChoiceOrNull, location: StartLocation }),   // S's resolved start values, from S's `making`
  state: {
    conversations: listOf(ConversationInfo),         // main and subagents' not archived: name, model, run state, ...
    // archivedConversations: listOf(ConversationInfo), the archived subagents': a fold (ERNDL-1266, planned)
    model: ModelChoiceOrNull,          // new top-level conversations start with it
    location: LocationOrNull,          // and work there
    settings: listOf(ConversationSetting), // chosen per conversation, whole: model, location, compaction
  },
  methods: {
    // archiveAgent: method(obj({ conversation: ConversationKey, archived: bool() })) (ERNDL-1266, planned)
    setModel: method(obj({ conversation: opt(ConversationKey), model: ModelChoiceOrNull })),
    moveLocation: method(obj({ conversation: opt(ConversationKey), location: LocationOrNull })),
    setCompaction: method(obj({ conversation: ConversationKey, compaction: union([CompactionSettings, nul()]) })),
  },
  ticks: {
    read: { label: m("tickRead"), for: "all" },
    send: { label: m("tickSend"), for: "people", gives: ["read"] },   // Send includes Read
    stop: { label: m("tickStop"), for: "people", gives: ["read"] },   // Stop includes Read
    configure: { label: m("tickConfigure"), for: "all", gives: ["setModel", "moveLocation", "setCompaction"] },
    // archive: { label: m("tickArchiveAgents"), for: "all", gives: ["archiveAgent"] } (ERNDL-1266, planned)
  },
  defaultTicks: { everyone: ["read", "send"], agents: ["configure"], guests: ["read"] },   // "archive": ERNDL-1266
});
```

- **A's input is what S resolved:** the model and the start location reach A through S's `making` (below), so A's own
  `making` writes its row with them and makes the session's own folder before the one commit.
- **`conversations` is observed, the rest desired.** `settings`, `model`, `location` are what people and agents chose.
  `conversations` is what the worker last reported, through `OwnAgent`, an object only worker S may hold, fenced so a
  report from an old worker is refused. A report never writes a setting; the worker follows the settings.
- **`settings` per conversation:** with `conversation`, `setModel` and `moveLocation` change that conversation (it wins
  over the session's default; `null` location undoes a move); without, the default for new top-level conversations.
  Like `conversations`, it is a whole list (`self.list` without options on the server, `{ rows }` on the page), sent
  only while someone follows it.
- **How the worker follows them:** it makes each conversation's agent in Durable match the settings as they change,
  with Durable's `configure`, which applies from the conversation's next request, also in a run under way. A new
  top-level conversation starts with the default as it is then, so a changed default reaches the conversations made
  after it, never one that has a model. A model is written once the session's logins offer it; until then the
  conversation keeps the one it has. Nothing is resolved at a send; a send waits until the worker has applied the
  current settings.

### `sessions/session.ts`, `sessions/agent-thing.ts`: resolving the input, naming A

The sessions plugin's server part (the resolving follows the tables above):

```ts
// excerpt: sessions/session.ts
// the session workspace kind's hook: S writes no data of its own
workspaceServer(host, SessionWorkspace, {
  making: async ({ parent, input, by }, ctx) => {
    const defaults = await nearestDefaults(parent, ctx);                  // the nearest defaults, read as the server
    const model = input.model === undefined ? defaults.model : input.model;   // shared and opensWith likewise
    const start = await startLocation({ parent, asked: input.location, preset: defaults.location, by }, ctx);
    return {
      // rechecked after this await: the maker's Use (Work for an agent) on the start machine, the model still offered
      requires: model === null ? start.requires : [...start.requires, { kind: "model", workspace: parent, model }],
      ...(shared ? {} : { showsPeople: false }),
      ...(opensWith === null ? {} : { view: opensWith }),
      things: [{ kind: AgentKind, name: "Agent", input: { model, location: start.location }, fixed: true,
        ...(shared ? {} : { without: { everyone: ["read", "send"] } }) }],
    };
  },
});

// excerpt: sessions/agent-thing.ts
// the agent thing's hooks: A owns the session's data
thingServer(host, AgentKind, {
  implement: agentThing,                                                 // A's members over its own store
  making: async ({ thing, workspace, input }, ctx) =>
    (await ctx.get(AgentStore, {})).insert({ agent: thing, session: workspace, ...input }, ctx),   // row and folder
  deleted: async (thing, ctx) => (await ctx.get(AgentStore, {})).remove({ agent: thing }, ctx),   // worker data, rows
});
```

- **`things`** in `making`'s answer names the things S comes with, A with `fixed: true`. Each one's input is checked
  against its kind's, its kind's `making` runs, then one commit writes S, Anna's rows and A (marked fixed, linked in S
  only, its default ticks but its `without`). No page, agent or `makeThing` call can make a fixed thing, and none can
  link it elsewhere, remove or move it (`fixedHereOnly`, `fixedStays`). Its row shows a lock, and its Settings the line
  the session's `workspacePage` words with `fixedLine` ("Part of this session: it can't be removed, moved or linked
  elsewhere.").
- **A workspace kind has one `input`**, and the make stores none: what `making` resolved reaches A as A's input, never
  as an answer of its own. The session workspace kind has no `made`: nothing about a session must come after its
  commit.
- **`requires`** is checked again after `making`'s await and in the commit, so a Use taken away meanwhile refuses the
  make, and A's `deleted` cleans up after its `making`.

### `coding/new-session.tsx`: the "+" form

The coding app's form sends only what the person changed, and shows the rest as the server will fill it.
`useNewSessionModels(workspace)` answers the models a new session's agents there would get (`undefined` while loading);
`ModelPicker` draws them. The nearest session defaults come from `useThings` (chapter 12 explains reading the nearest
thing of a kind). The location picker is chapter 9's.

```tsx
// coding/new-session.tsx: the new-session sheet of a project: model, where, shared. Untouched fields stay out of the
// input, so the server fills them from the nearest session defaults.

import { type ReactNode, useState } from "react";
import { type Location, mayMake, type ModelChoice, SessionDefaultsKind, SessionWorkspace, withTicks } from "@earendil-works/p4/v1";
import {
  ModelPicker, useAction, useMessages, useNewSessionModels, useThing, useThings, useWatch, useWorkspace,
} from "@earendil-works/p4/v1/web";
import { LocationPicker } from "./location-picker.tsx";
import { messages } from "./messages.ts";

/** What the person changed; `undefined`: untouched, left to the defaults (an explicit `null` is a choice). */
type Draft = { model?: ModelChoice | null; location?: Location | null; shared?: boolean };

/** `onMade`: the app opens the new session where it shows sessions (the coding rail: `route.go`, chapter 12). */
export function NewSessionForm({ project, onMade }: { project: string; onMade: (session: string) => void }) {
  const { t } = useMessages(messages);
  const models = useNewSessionModels(project);
  // The nearest defaults: the project's own, else the nearest above (chapter 12).
  const listed = useThings(project, { of: SessionDefaultsKind });             // nearest last
  const nearest = (listed.kind === "ready" ? listed.rows : []).at(-1);
  const held = useThing(SessionDefaultsKind, project, nearest?.id);
  // The defaults the server will use, when the person may read them; undefined while loading or unreadable.
  const defaults = useWatch(held.kind === "ready" ? withTicks(held.ref, "read")?.defaults : undefined);
  const projectWs = useWorkspace(project);
  // Make gives `makeWorkspace`; `makes` says whether a session may be made here (the server checks again on submit).
  const make = projectWs.kind === "ready" ? withTicks(projectWs.ref, "make") : undefined;
  const makes = useWatch(projectWs.kind === "ready" ? projectWs.ref.makes : undefined);
  const action = useAction();
  const [draft, setDraft] = useState<Draft>({});
  const start = () =>
    action.run(async (ctx) => {
      if (make === undefined) return;
      const { workspace } = await make.makeWorkspace({ kind: SessionWorkspace.name, name: t("newSession"), input: draft }, ctx);
      onMade(workspace);
    });
  // What each field shows: the person's choice, else the readable default; undefined: "Use workspace default".
  const model = draft.model !== undefined ? draft.model : defaults?.model;
  const location = draft.location !== undefined ? draft.location : defaults?.location;
  return (
    <form onSubmit={(event) => { event.preventDefault(); start(); }}>
      <Field known={model !== undefined}>
        {models && <ModelPicker models={models} value={model ?? null} onChange={(next) => setDraft({ ...draft, model: next })} />}
      </Field>
      <Field known={location !== undefined}>
        <LocationPicker workspace={project} value={location ?? null} onChange={(next) => setDraft({ ...draft, location: next })} />
      </Field>
      <select
        value={draft.shared === undefined ? "default" : draft.shared ? "shared" : "private"}
        onChange={(event) => setDraft({ ...draft, shared: event.target.value === "default" ? undefined : event.target.value === "shared" })}
      >
        <option value="default">{defaults === undefined ? t("workspaceDefault") : defaults.shared ? t("defaultShared") : t("defaultPrivate")}</option>
        <option value="shared">{t("shared")}</option>
        <option value="private">{t("private")}</option>
      </select>
      <button type="submit" disabled={make === undefined || makes === undefined || !mayMake(makes, SessionWorkspace)}>{t("start")}</button>
      {action.error && <p role="alert">{action.error}</p>}
    </form>
  );
}

/** A field left to defaults the person can't read (or still loading): "Use workspace default" until they choose. */
function Field({ known, children }: { known: boolean; children: ReactNode }) {
  const { t } = useMessages(messages);
  const [choosing, setChoosing] = useState(false);
  if (known || choosing) return <>{children}</>;
  return <button type="button" onClick={() => setChoosing(true)}>{t("workspaceDefault")}</button>;
}
```

- **`Workspace.makeWorkspace({ kind, name, input }, ctx)`** on the project's reference is the page's make of a
  workspace (`makeIn` makes things); the server checks that `makes` offers the session workspace kind in p3, then runs
  `making`.
- **The form opens nothing itself:** it hands the new session to `onMade`. The coding app shows the form as a sheet
  (`useSheet`, inside its `SheetFrame`: a modal on desktop, a full-screen sheet on a phone; Back, Escape, the backdrop
  and the close button call `sheet.close()`) and ends it with
  `route.go(session)` (chapter 12): a navigation from an open sheet takes the sheets' history entry, the session
  opening inside the app, so Back from it returns to where Anna was. `useOpenWorkspace` would leave the app for the
  session's own address.
- **Shown is not sent.** Each field shows the nearest defaults Anna may read, live; a field she leaves alone stays out
  of the input, and the server fills it from the nearest defaults in `making`. Defaults she can't read, or not yet
  loaded, show "Use workspace default", never an invented value.
- **The server has the last word.** What the sheet shows is what the server would use now, not a promise. `making`
  resolves the left-out fields once; a preset location Anna may no longer use falls back by the start table above (a
  folder of its own on This device, or no machine). Then `requires` rechecks the model just before the commit and her
  use of the machine in the commit: a model no longer offered, or Use lost meanwhile, refuses the make. A resolved
  location still permitted stays as resolved, even if the defaults changed to another folder in between.
- **Untouched is not `null`:** a field left alone is `undefined` in the draft (inherit); picking "no folder" sends
  `location: null`, a choice (a folder of its own, table above).
- **The model is checked again on the server:** a model the picker showed but a login lost meanwhile refuses the make.

The coding plugin's `messages.ts` gains `workspaceDefault`, `defaultShared`, `defaultPrivate`, `shared` and `private`.

### `coding/session-header.tsx`: the session's header

The header sits above the session's transcript (chapter 12 puts it above the session view, `transcript.session`, which
draws the transcript and the panes the person opens beside it). It finds A as the one row of `useThings(session, { of:
AgentKind })` (A is fixed, the one thing of its kind there) and reads what was chosen, not what last ran. Each control
appears only with its tick.

```tsx
// coding/session-header.tsx: a session's header (location, settings) above its transcript; the model is picked in the
// composer's footer (`SessionComposer`). The location chip shows what was chosen for the main conversation, else the
// session's default.

import { useState } from "react";
import { AgentKind, type Location, MAIN_CONVERSATION, withTicks } from "@earendil-works/p4/v1";
import {
  SettingsButton, useAction, useHeld, useLive, useMessages, useThings, useWatch,
} from "@earendil-works/p4/v1/web";
import { LocationPicker } from "./location-picker.tsx";
import { messages } from "./messages.ts";

/** The session's header: location and settings, each with its tick (chapter 12 puts it in the app). */
export function SessionHeader({ session }: { session: string }) {
  const agents = useThings(session, { of: AgentKind });
  // The session's own agent thing: its kind's last row, linked right here (useThing once ERNDL-1484 makes its id
  // the session's).
  const nearest = agents.kind === "ready" ? agents.rows.at(-1) : undefined;
  // The hold names the followed member read below (`settings`; `location` is plain, it always comes).
  const agent = useLive(
    useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.id } : undefined, {
      follow: ["settings"],
    }),
  );
  const read = withTicks(agent, "read");
  const settings = useWatch(read?.settings);                       // a whole list: { rows, moreAfter: false }
  const sessionLocation = useWatch(read?.location);
  const action = useAction();
  const main = settings?.rows.find((chosen) => chosen.conversation === MAIN_CONVERSATION);
  const location = main?.location !== undefined ? main.location : sessionLocation;
  const settable = withTicks(agent, "configure");                  // absent without Configure
  return (
    <>
      <header>
        {settable && location !== undefined && (
          <LocationChip session={session} value={location}
            onMove={(next) => action.run((ctx) => settable.moveLocation({ conversation: MAIN_CONVERSATION, location: next }, ctx))} />
        )}
        <SettingsButton workspace={session} />
      </header>
      {action.error && <p role="alert">{action.error}</p>}
    </>
  );
}

/** The location chip: the current location until the person edits it; Move sends their edit. */
function LocationChip({ session, value, onMove }: { session: string; value: Location | null; onMove: (next: Location | null) => void }) {
  const { t } = useMessages(messages);
  // undefined: untouched, so the chip follows `value` (a move the agent made shows at once).
  const [draft, setDraft] = useState<Location | null | undefined>(undefined);
  // Only a whole location moves: a cleared folder hands up null, which `moveLocation` reads as "follow the owner again".
  const target = draft === null ? undefined : draft;
  return (
    <span>
      <LocationPicker workspace={session} value={draft === undefined ? value : draft} onChange={setDraft} />
      <button disabled={target === undefined} onClick={() => { if (target !== undefined) { onMove(target); setDraft(undefined); } }}>
        {t("move")}
      </button>
    </span>
  );
}
```

- **Every hook runs on every render.** `useWatch(read?.location)` reads `undefined` until A is found.
- **The model is picked in the composer's footer**, not here: `SessionComposer`'s model and thinking pickers read and
  set the same agent thing (one source); without Configure they show the choice, disabled (Leo).
- **Below the header, `Transcript { session, conversation }` and `SessionComposer { session, conversation, ref? }`**
  draw a conversation with its tool cards and, below it, the composer (inside the session view, chapter 12). Both
  hold the conversation's `TranscriptFeed` on the worker, which admits the viewer by their Read, Send and Stop on A
  (`admitBySessionAccess`): Kim gets the transcript and no composer (`SessionComposer` renders nothing without Send);
  Leo gets the composer but no Stop button. The transcript writes no read mark: it reports the newest answer shown
  (`onShown`), and whoever hosts it writes the mark.
- **No archive button here:** archiving a session is its parent's Archive, like any workspace's (the Settings view,
  Super Admin: chapter 13). The worker's work freezes with it (Durable closed, the worker stopped) and resumes where it
  was once the session is restored; an archived session is unreadable until then.
- **Move waits for a whole location:** `moveLocation` with `null` undoes a conversation's own move (it follows its
  owner again), so the chip never sends the `null` a cleared folder hands up.
- **The server checks the move:** `moveLocation` checks the caller's Use (or the agents' Work) on the machine and the
  folder, and stores it; the worker follows. There is no worker-side move.

### `environments/worker.ts`: add `location_move`

The agent moves itself the same way, through A. Add this tool to the machine part from chapter 9 (it takes the
`session` that `thingHarness` hands a part, and returns `tools: [locationMove(things, session)]` and a `namespace`
beside `prompt` and `env`, while a machine is held):

```ts
// excerpt: environments/worker.ts
// merge these names into its imports
import { AgentKind, conversationKey, forbidden, invalid, obj, str, withTicks } from "@earendil-works/p4/v1";
import { defineTool } from "@earendil-works/p4/v1/worker";

// in the part's answer:
//   namespace: { name: "location", description: "Where this conversation works: move it to another folder." },
//   tools: [locationMove(things, session)],

/** location_move: moves the calling conversation to a folder on a machine the agent holds. */
function locationMove(things: readonly Machine[], session: HarnessSession) {
  return defineTool({
    name: "location_move",
    description:
      "Moves this conversation to `folder` (a full path) on `machine` (an id, or a name no other machine here " +
      "has): your next tool calls run there. Answers `{ machine, folder }` with the machine's id.",
    parameters: obj({ machine: str({ min: 1, max: 200 }), folder: str({ min: 1, max: 4096 }) }),
    structuredOutputSchema: obj({ machine: str(), folder: str() }),
    execute: async ({ machine, folder }, api, ctx) => {
      const id = machineNamed(things, machine);
      const agent = session.things(AgentKind).at(-1);                     // the session's own agent thing
      const settable = agent === undefined ? undefined : withTicks(agent.ref, "configure");
      if (settable === undefined) throw forbidden("location_move: you may not move this conversation");
      // The server checks Work on the machine and the full path, with the message the agent reads.
      await settable.moveLocation({ conversation: conversationKey(api.conversationId), location: { machine: id, folder } }, ctx);
      const result = { machine: id, folder };
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}

/** The held machine `named` names: its id, or a name only one of them has. */
function machineNamed(things: readonly Machine[], named: string): string {
  if (things.some((held) => held.thing === named)) return named;
  // One machine may be held in several workspaces of the line: counted once.
  const found = [...new Set(things.filter((held) => held.ref.name.value === named).map((held) => held.thing))];
  if (found.length === 1) return found[0]!;
  throw invalid("args", found.length === 0 ? `location_move: no machine ${named} here` : `location_move: ${named} names ${found.length} machines here: give its id`);
}
```

- **`conversationKey(api.conversationId)`** turns Durable's conversation id into the key the agent thing uses
  (`ConversationKey`, the id as decimal text); `MAIN_CONVERSATION` is the main conversation's key.
- **`session.things(AgentKind)`** gives the held things of another kind. The agent holds its own A (it has `configure`
  by default), so the machine part finds it there.
- **Kind tools are behind code mode;** the model finds `location_move` in the `location` namespace and calls it from a
  script, or the harness offers it directly if the plugin marks it `direct: true`.

### `environments/web.tsx`: a card for `location_move`

Without a card of its own, a tool call shows as the generic card (its name and first short argument). A plugin gives
its tools cards from its page facet with `toolCard`. Add to `environments/web.tsx`:

```tsx
// excerpt: environments/web.tsx
// inside the facet
toolCard(self, "location_move", {
  describe: (call) => ({
    label: { kind: "file", verb: messages.message("cardMoved"),
      object: call.args.kind === "object" ? String(call.args.value.folder) : undefined },
  }),
  summary: (count) => ({ message: messages.message("cardMovedTimes"), count }),
});
```

- **`call.args` may be cut.** A settled script keeps its nested calls' arguments as cut text, so a card reads
  `call.args.value` only when `call.args.kind === "object"`.
- **The same card describes nested calls:** inside code mode's card ("Ran a script · 3 calls"), each nested
  `location_move` is described by this `describe`; `summary` folds repeats into one line ("Moved 2 times").
- **States come from Durable:** `pending`, `running`, `parked`, `done`, `error`, `interrupted`, `cancelled`; the card
  needs nothing for them.

## What happens when ...

**Anna starts Deploy fix and Leo looks.**
1. Anna presses "+" on p3. The sheet shows p3's defaults: gpt-5.5, This device, `/home/anna/p3-things`, shared. She
   changes nothing and presses Start. The input is `{}`.
2. `making` reads p3's nearest defaults as the server: gpt-5.5, location This device, `/home/anna/p3-things`, shared.
   Anna has Use on This device, so the start is `at` that folder. `requires` names her Use and the model.
3. `making` names A with that model and location; A's `making` writes A's row. One commit writes S and A, puts Anna
   and S's agent party in, gives Anna every workspace tick in S, and A its defaults: Everyone here Read and Send,
   guests Read, the agents `configure` and `archive`, Anna every tick.
4. Leo is present in p3 and, because the session is shared, in S (people from above show). His rail lists Deploy fix
   with its run state; opening it shows the transcript and a composer (Read and Send from Everyone here), no Stop.

**Kim, a guest, opens her invite.** In Coding she is present in S only. The guest grant gives her Read on A (Everyone
here has it, so the cap allows it). Her Transcript has no composer. Crumbs above S read "from above", never "p3".

**The agent moves to `~/p3-release`.** Anna writes "run the release build in ~/p3-release". The agent's script calls
`location_move({ machine: "This device", folder: "/home/anna/p3-release" })`. The tool finds A in
`session.things(AgentKind)`, calls `moveLocation` for its own conversation; the server checks the agents' Work on This
device and the folder, and stores it. The card reads "Moved to /home/anna/p3-release", and the next bash runs there. A
move to build-box is accepted the same way, but bash there waits for the ssh plugin's worker part (the open point of
[chapter 9](09-interfaces-machines.md)).

**Anna starts "Rotate keys" privately.** `shared: false`: `making` answers `showsPeople: false`, and A is made without
Everyone's Read and Send, in the same commit. Leo isn't present in S: it isn't in his rail, not even as a name.

## Recap

| API | What it does |
|---|---|
| `sessions.session` (`SessionWorkspace`) | the session workspace kind: a leaf with `agent: true`; its one make input ([reference](16-reference.md)) |
| `sessions.agent` (`AgentKind`) | the agent thing, owning the session's data: Read, Send (includes Read), Stop (includes Read), Configure (`setModel`, `moveLocation`, `setCompaction`; includes Read), Archive subagents (`archiveAgent`) |
| `things` (`fixed: true`), `requires`, `showsPeople` in `making`'s answer | the things S comes with, in its own commit; checks redone before the commit; a private session |
| `makeIn(workspace, Kind, args, ctx)` from `useMakeIn()`; `Workspace.makeWorkspace({ kind, name, input })` | the page's make of a thing in any workspace; of a workspace right below one |
| `useNewSessionModels(workspace)`, `useSessionModels(session)` | the models a new session would get, the models a session's agents get |
| `useThings(workspace, { of: SessionDefaultsKind })` | the session defaults at and above, nearest last: the last shows what an untouched field becomes (chapter 12) |
| `ModelPicker { models, value, onChange? }` | picks a `ModelChoice`; read-only without `onChange` |
| `useThings(session, { of: AgentKind })` | the session's agent thing (its one row) |
| `MAIN_CONVERSATION`, `conversationKey(id)` | the main conversation's key; a Durable conversation id as the agent thing's key |
| `Transcript { session, conversation, onShown? }`, `SessionComposer { session, conversation, ref? }` | a conversation with its tool cards; the composer below it (nothing without Send); each checked against the viewer's ticks on A |
| `session.things(Kind)` | the agent's held things of another kind (its own agent thing) |
| `toolCard(self, toolName, card)` | a tool's card in the transcript: `describe`, `summary`, `Detail`, ... |

Next: [12 · An app](12-an-app.md), where the coding app puts projects, sessions and their settings together.
