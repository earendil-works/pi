# 16 · Reference

## The use case

You know the chapters and need one item fast: its host, its shape, and the chapter that teaches it. This chapter has the
whole API in one place, by host, each item with the chapter that introduces it. Nothing here is new. Items marked \* no
chapter teaches; they are listed so the tables are complete, and the target API describes them. The source of truth is
the target API, [`target-api.md`](https://github.com/earendil-works/pi/blob/main/apps/p4/docs/target-api.md) in the pi
repository (`apps/p4/docs/`), with its decisions 1 to 218 in
[`things-decisions.md`](https://github.com/earendil-works/pi/blob/main/apps/p4/docs/things-decisions.md); section
numbers below (§) are `target-api.md`'s. After the tables: what changes from main, the open points, the order the rework
is built in, and a glossary. Rows marked "planned" name the item that builds them (the target API marks them the same
way).

## What you'll learn

- **Where each part of the screen comes from:** a map from the UI to the API.
- **Every API by host:** shared (`/v1`), server (`/v1/server`), page (`/v1/web`), worker (`/v1/worker`), the
  `Workspace` contract, the agent tools.
- **Fine print:** bounds and exact rules the tables leave out.
- **What changes from main, the open points, the rework order.**
- **A glossary** of the tutorial's app-design words.

## The screen, mapped to the API

*The coding app on Deploy fix, each part labelled with the API that draws it.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Coding › p3 › <b>Deploy fix</b> · View ▾ <span class="chip">workspaceView, workspace kind views</span></span><span class="who">Anna</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">p3 <span class="btn">+</span></div>
      <div class="row on"><span class="dot run"></span> Deploy fix</div>
      <div class="row"><span class="dot"></span> ERNDL-1193</div>
      <div class="note">useSelection over the app's registered Selections, SessionMark; "+" is useMakeIn when mayMake</div>
    </div>
    <div class="main">
      <div class="row"><b>Deploy fix</b> <span class="btn">⚙</span></div>
      <div class="note">the session frame's header: mark, name, the gear (the app's settings screen), items</div>
      <div class="row"><span class="badge">$</span> bash · npm run check</div>
      <div class="row"><span class="badge k-notes">N</span> Changed · Deploy notes</div>
      <div class="note">Transcript; each tool call's card from toolCard (the generic card otherwise)</div>
      <div class="row"><span class="input">Message the agent…</span> <span class="btn primary">Send</span></div>
      <div class="row"><span class="input">claude-sonnet-4-5 (Anthropic) ▾</span> <span class="input">medium ▾</span></div>
      <div class="note">SessionComposer, only with Send; its footer's pickers over useSessionModels, setModel for its
        conversation behind Configure on the agent thing</div>
      <span class="btn">Settings</span> <span class="btn">Share</span>
      <div class="note">SettingsButton → Settings; Share → ManageDialog part "share" → ShareAndTicks</div>
    </div>
  </div>
</div>
```

## Hosts and entry points

*The four entry points: shared data everywhere, one entry point per host; a plugin's own kind from its `contract.ts`,
a built-in kind through `/v1`, a third-party kind from a pinned dependency.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    WEB["/v1/web<br/><small>thingPage, hooks, components</small>"]
  end
  subgraph WORKER["Worker · the session's agent"]
    WK["/v1/worker<br/><small>thingHarness, defineTool</small>"]
  end
  subgraph SERVER["Server"]
    SV["/v1/server<br/><small>thingServer, Things, People</small>"]
  end
  V1["/v1 (shared)<br/><small>schemas, defineThing, kinds</small>"]
  KIND["contract.ts<br/><small>the plugin's own kind, data only</small>"]
  V1 --> WEB
  V1 --> WK
  V1 --> SV
  KIND -. "import" .-> WEB
  KIND -. "import" .-> WK
  KIND -. "import" .-> SV
  class V1 focus;
  class WEB,WK,SV things;
  class KIND plugin;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

Facets are found by file name: `server.ts`, `web.tsx`, `worker.ts`, each `export default defineFacet((host, self) =>
{ ... })`; `package.json` only names the package. Chapter numbers below link to the chapter that introduces the item.
The tables hold what the chapters use; target §2 lists every entry point in full: the base's own names (`P4Principal`,
`Server`, `Session`, `contribute`, `reportError`, `ServerRuntime`, `WorkerRuntime`, `PageRoot`, the runners and
commands, ...), what each re-exports from Chord, Durable and pi-ai, and `/v1/testing` for a plugin's tests
(`testPlugin`, `testServer`, `workerScripts`, `testModelProvider`: a model provider of a test kind, no sign-in).

## Shared (`/v1`)

| Item | What | Ch. |
|---|---|---|
| schema builders (`obj`, `str`, `int`, `bool`, `arr`, `opt`, `oneOf`, `lit`, `union`, `nul`, `unknown`, `listOf`) | state, method and input types | [1](01-hello-thing.md) |
| `defineThing(name, { version, state, methods, events, ticks, defaultTicks, makers, workspaces, stacking, input, one })`, `Kind.evolve(editor, data?)` | a kind; its next version (no `views`: [ERNDL-1404](https://linear.app/earendil/issue/ERNDL-1404), planned, main still takes them) | [1](01-hello-thing.md), [3](03-read-and-write.md), [4](04-making-things.md), [8](08-contributions.md), [15](15-under-the-hood.md) |
| `defineInterface(name, { version, state?, methods?, events?, ticks, defaultTicks? })`, `evolveInterface(prev, edit, mappings?, data?)`, `defineThing(name, { implements, ... })` | an interface, its next version, and a kind implementing it (merged into its contract) | [9](09-interfaces-machines.md) |
| `defineWorkspace(name, { leaf, agent, makers, madeIn, input, defaultTicks, showsPeople, showsThings, app, summary? })` | a workspace kind, one `input`, no `resolved` (no `views`: [ERNDL-1404](https://linear.app/earendil/issue/ERNDL-1404), planned, main still takes them) | [11](11-sessions.md), [12](12-an-app.md) |
| `defineFacet`, `local`, `queries`, `defineTable`, `method`, `event` | facets, the plugin's store object, tables, members | [1](01-hello-thing.md), [13b](13b-polls.md) (`event`) |
| `defineMessages`, `Translations` | the plugin's texts, every language | [1](01-hello-thing.md) |
| `withTicks(ref, ...ticks)`, `ref.granted.has(tick)` | narrow a reference by ticks, typed with the members they give; ask for a tick (`granted` holds the ticks granted and the members they give) | [3](03-read-and-write.md) |
| `mayMake(makes, Kind)`, `makeTick(Kind)` (a kind, a workspace kind or an interface), `MAKE_ANY` | Make | [4](04-making-things.md), [9](09-interfaces-machines.md) |
| `definePreference(key, { version, schema, default, migrate? })` | a preference | [14](14-approvals-and-more.md) |
| `invalid("args", text, { message })`, `forbidden(text, { message })` | refusals: text for logs and agents, message for people | [2](02-agents-use-it.md) |
| `constant`, `PluginError`, `withAbortSignal` | a fixed watchable; a plugin's own error; a Chord context from an abort signal (Chord's, re-exported) | [9](09-interfaces-machines.md), [10](10-logins-and-secrets.md) |
| `formatTime`, `until`, `partyKey`, `sourceKey`, `MAIN_CONVERSATION`, `conversationKey(id)` | times, waiting for a value, a party's key, a source's key (a member row's React key), the main conversation's key, a conversation's key | [1](01-hello-thing.md), [6](06-people.md), [7](07-who-may.md), [10](10-logins-and-secrets.md), [11](11-sessions.md) |
| `defineEntry<D>(kind)`, `UserEntry`, `AssistantEntry`, `ToolResultEntry`, `CompactionEntry`, `ResetEntry`, `SystemEntry`\* | an entry kind of a plugin's own (its data typed, never checked), drawn by `entryRenderer`; Durable's built-in ones | [11](11-sessions.md) |
| `INPUT_ENTRY`\*, `InputAuthor`\* (`InputData`), `inputDraft`\*, `senderText`\*, `inputAuthor`\*, `saidParts`\* | who sent an input: the harness's input entry and its author, the model's sender block first, read back from the entry (target §6) | – |
| `TranscriptFeed`\* (`EntriesPage`, `EntriesQuery`, `Send`, `ImageRef`, `ImageReference`) | a conversation on the session's worker: the view, earlier pages, an image's bytes, `submit`, `abort` (target §9) | – |
| `SIGN_IN_STORAGE`\*, `LINK_PROTOCOL`\*, `TOKEN_PROTOCOL`\*, `SIGN_OUT_PATH`\*, `MySignIns`\* | where a page keeps its sign-in's token, the subprotocols its link offers, where it signs out, and a person's own sign-ins (§10) | [15](15-under-the-hood.md) |
| types `Caller`, `Source`, `Party`, `ModelChoice`, `Location`, `ConversationKey`, `RequestOutcome`, `EventMember` (an event member on a reference: `useEvents`, `on`) | shared data | [1](01-hello-thing.md), [5](05-workspaces.md), [10](10-logins-and-secrets.md), [11](11-sessions.md) |
| promised kinds `Workspace`, `ThisDevice`, the workspace kinds `Pi`, `Plain`, `SessionWorkspace`, `AgentKind` (`sessions.agent`, with `SessionSummary`, `RunState`: [ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250)), the interfaces `ModelProviderV1`, `MachineV1`, `VaultV1`, `SessionDefaultsKind`, `InstructionsKind`, `SkillsKind`, `SubagentToolsKind`, `CodingToolsKind`, `NotesKind`, `BackupKind` (the backup, the one of its kind in Pi, whose Settings part an app's settings screen embeds) | every built-in kind and interface, promised for other plugins (a later built-in kind joins with its plugin) | [5](05-workspaces.md)–[12](12-an-app.md) |
| contracts `SessionModels`, `NewSessionModels`, `ModelProviderModels`, `Machines` (with `MachineRow`, `MachineStatus`); `ReadAt`, `unread` | pickers (a model provider's rows shared by every holder); a session's read mark (rising) and the unread condition, `unread(ReadAt, SessionSummary.field("answeredAt"))` | [9](09-interfaces-machines.md), [11](11-sessions.md), [12](12-an-app.md) |
| `DefaultApp`\*, `VIEW_ID_PATTERN`\*, `PathRow`\* | the install's default app (every person reads it, an owner sets it), a view's or an app's id's characters, a workspace on a target's path from Pi (`Locate`) | [13](13-super-admin.md) |

## Server (`/v1/server`)

| Item | What | Ch. |
|---|---|---|
| `thingServer(host, Kind, { implement, making, made, deleted, workspaceGone\*, exported?, imported? })` | a kind's object for one caller, and its hooks | [1](01-hello-thing.md), [4](04-making-things.md), [11](11-sessions.md), [14](14-approvals-and-more.md) |
| `implement({ thing, workspace, caller, granted, self })` | state a tick gives as builders (an interface's members too); `self.get` only here | [1](01-hello-thing.md), [9](09-interfaces-machines.md) |
| `thingInterface(host, Interface)`, `workspaceServer(host, WorkspaceKind, hooks)`, `thingAs(self, Interface)` | an interface's owner; a workspace kind's hooks; holding a thing through an interface (`uninstalled`, `interface_version`, `interface_mismatch` otherwise) | [9](09-interfaces-machines.md), [10](10-logins-and-secrets.md) |
| `makeThing(things, Kind, { workspace, name, input, by, without? }, ctx)`, `makeWorkspace(things, WorkspaceKind, { workspace, name, input, by, without? }, ctx)` | make as trusted code (the things a workspace is made with only through a workspace kind's `making`: `things`, each `fixed` or a starter thing, with `requires`, `without`, `showsPeople`) | [11](11-sessions.md), [12](12-an-app.md) |
| `requestThing(things, KindOrInterface, { workspace, why, key, by }, ctx)` | ask people for a thing, no reply | [10](10-logins-and-secrets.md) |
| `Things` (`make`, `request`, `answerOf`\*, `archivedOf`, `offerDefaultApp`\*) | the things layer for server code | [10](10-logins-and-secrets.md), [11](11-sessions.md) |
| `People` (`persons.ofIds`) | names for authors; people writes are internal to the things plugin | [1](01-hello-thing.md), [6](06-people.md) |
| `SignIns`\*, `SignInFlow`\*, `SignInProviders`\* | the sign-in plugin's: sign-ins (`issue`, `revoke`, `urlToken`, ...), what a provider calls once someone proved who they are, the providers' routes under `/_p4/sign-in/<name>/` (§10) | [15](15-under-the-hood.md) |
| `Secrets` (`put`, `get`, `replace`, `remove`) | the vault, server only | [10](10-logins-and-secrets.md) |
| `ModelDefinitions` | a model provider kind's models' definitions, keyed by kind (the providers plugin's registry) | [10](10-logins-and-secrets.md) |
| `serveSelections` | a plugin's Selections, registered by name | [12](12-an-app.md) |
| `OneThing { kind }` | a kind's `one` thing (this device) | [9](09-interfaces-machines.md) |
| `MachineHosts`, `reachMachine`, with `MachineHost`, `MachineConnector`\* | the machine kinds' hosts, keyed by kind, and a machine's host as the server reaches it in a workspace | [9](09-interfaces-machines.md) |
| `SessionIndex`\* (`sessions.one`, `sessions.all`), `SessionStart`\* | the sessions there are, by id or in id order, for other plugins' server code (the backup's); the session worker's object the server holds to start one | [11](11-sessions.md) |
| `machineTick`, `machineAvailable`, `checkMachine` (with the type `MachineAnswer`) | the machine rule: Use of a person, Work of an agent, the server always; a refusal saying why | [9](09-interfaces-machines.md), [11](11-sessions.md) |
| `Preferences` | the preference registry | [14](14-approvals-and-more.md) |
| `callerOf`, `callerOfPrincipal`\*, `thingsSourceOf`\* (ERNDL-1427, planned), `rootsOf`\*, `givesTo`\*, `abortWhenLost`\* | a source's caller; server lists; ticks on a named thing; streams that end with a tick | [4](04-making-things.md), [9](09-interfaces-machines.md) |
| `SessionAccess`\*, `callerKey`\* | the base's contract the route to a session's worker holds (declared by the base, served by the sessions plugin: [ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250)), and a principal's key in it | [11](11-sessions.md) |

## Page (`/v1/web`)

| Item | What | Ch. |
|---|---|---|
| `thingPage(self, Kind, { title, Icon, views, Settings, Make })`, `ThingViewProps<K>`, `ThingSettingsProps<K>` (with `readOnly`), `MakeProps<I>` | a kind's look, views, Settings part, make step | [1](01-hello-thing.md), [3](03-read-and-write.md), [4](04-making-things.md), [13b](13b-polls.md) |
| `pluginTitle(self, { title, Icon })` | the add dialog's heading | [4](04-making-things.md) |
| `workspacePage(self, WorkspaceKind, { title, Icon, Make?, fixedLine?, views? })`, `WorkspaceViewProps` (`{ workspace, route }`); `interfaceHeading(self, Interface, { title, Icon })`, `interfaceViews(self, Interface, views)` | a workspace kind's look, its fixed things' Settings line and its views; an interface's group heading (the owner's) and views for every thing implementing it | [9](09-interfaces-machines.md), [12](12-an-app.md) |
| `workspaceView(self, { view, title, View, kinds?, route?, nests?, area? })`, `appView(self, { app, title, Icon, View, root?, route? })`, `AppProps` | a view on every workspace (or on `kinds`); an app, anchored to a workspace kind or global, which the address picks (home's: Super Admin) | [12](12-an-app.md), [13](13-super-admin.md) |
| `ViewRoute` (`value`, `inner`, `go`, `replace`), `RouteShape` (`parse`, `format`), `OnPiece`, `HostedView { target, view, piece, onPiece }`, `useHostedRoute`, `useHostedView`\*, `InHostedView`\*, `useViewHost` (`openTarget`), `ViewHostProvider`, `followLink`\*, `useLinkHref`\* | a view's piece of the address through its host; hosting a view; asking the host to show another target; a link's `href` and click (under a framing host's link base) | [12](12-an-app.md), [13](13-super-admin.md) |
| `useSheet`, `SheetFrame`, `usePopup`\*, `TopBarSlot`\*, `pageHold`\*, `signOut`\*, `pageSignIn`\* | sheets in the history (the open stack one entry, Back closes it); a menu's open state, closed when the page traverses; a top view's own controls in the top bar; a hold for the page's life; signing the page out and the sign-in it started with | [12](12-an-app.md), [13](13-super-admin.md) |
| `useNarrowViewport`\* | whether the viewport is a phone's (below 48rem), following it: the page's phone and desktop forms (§18) | – |
| `personView`, `groupView`, `preferenceView` | views of persons, groups (the things plugin's `things.person`, `things.group`); a part in `/me` | [6](06-people.md), [13](13-super-admin.md), [14](14-approvals-and-more.md) |
| `toolCard(self, tool, { describe, running, failure, summary, hasResult, Result, Detail, CallInput, CallDetail })`, `ToolCards`\* | a tool's transcript card; its call carries `session`; the registry, one card per tool name | [11](11-sessions.md), [13b](13b-polls.md) |
| `entryRenderer(self, Entry, Render)`, `EntryRenderers`\* | another plugin's entry kind drawn in every transcript (`EntryRendererProps<D>`); the registry, one renderer per kind | [11](11-sessions.md) |
| `useWatch`, `useAction`, `useMessages`, `useErrorText`\*, `useNames`, `useAgentName`, `useEvents` | reading, calls, texts, authors' names, events | [1](01-hello-thing.md), [13b](13b-polls.md) (`useEvents`) |
| `useWorkspace` (no id: Pi; its `children` the level below), `useThing` (loading, denied or ready), `useThings`, `useLinkable`, `useManagedThings`, `useArchived`, `useDescendants`, `usePeople`, `usePicker`, `useAgentsPicker`, `useLocate`, `usePathRows`, `useThingAs`, `useMakeIn`, `compareNames`, `matchesWords`, `FromLabel`, `useHeld`\* (the page's one reference per params, lingering), `useHeldAll`\* (the same for a list of params that changes) | references and lists (whole lists sorted and filtered on the page; a paged one takes `{ screen }`) | [5](05-workspaces.md), [9](09-interfaces-machines.md), [11](11-sessions.md), [12](12-an-app.md), [13](13-super-admin.md), [13b](13b-polls.md) |
| `useWhoMay`, `usePerson`, `useGroup`, `useMe`\*, `usePreference` | Who may, people (a person as themself and the owners hold them, a group), preferences | [6](06-people.md), [7](07-who-may.md), [14](14-approvals-and-more.md) |
| `useSelection`, `useSessionModels`, `useNewSessionModels`, `useMachines` | the rail and an app's pins (Selections; sessions in them drawn with `markOf` and `SessionMark`), pickers | [9](09-interfaces-machines.md), [11](11-sessions.md), [12](12-an-app.md) |
| `useRegistry`, `useOpenWorkspace`, `useScreenId`\* | a registry's value, leave for a workspace's own address (inside an app: `route.go`), the screen's id | [11](11-sessions.md), [12](12-an-app.md) |
| `Settings`, `ThingPart`, `KindMake`\*, `AddThing` (`part`: the side it opens on; `onAdded(made, what)`), `WhatIsHere`, `WhoIsHere`, `Invite`, `ShareAndTicks`, `ManageDialog` (`"what"`, `"share"`), `PersonDetails` | built-in parts | [4](04-making-things.md)–[7](07-who-may.md), [13](13-super-admin.md) |
| `ModelPicker`, `FromLabel`, `SettingsButton`, `Transcript` (`onShown`, `onQuote`), `SessionComposer` (`ref`), `Composer` (`ComposerProps`, `ComposerHandle`, `Quote`, `REFUSED_WITH_NOTICE`), `SenderLine` (`MessageSender`), `FilesBrowser`\*, `Terminal`\*, `SessionMark`, `markOf`, `WorkspaceSwitcher`\*, `AppTiles`\*, `AppShell`\* | app building blocks | [5](05-workspaces.md), [11](11-sessions.md), [12](12-an-app.md) |
| `PaneLayout` | the pane grid every view uses, nested | [13](13-super-admin.md) |
| `defineComponent`\*, `Components`\* | replaceable components | |

## Worker (`/v1/worker`)

| Item | What | Ch. |
|---|---|---|
| `thingHarness(self, Kind, (things, session) => part)` | a kind's harness part | [2](02-agents-use-it.md) |
| part fields `namespace`, `tools`, `prompt`, `tasks`\*, `effect`\*, `again`; `againWhen(watchables, decides)` | tools, prompt sections, tasks, follow live state | [2](02-agents-use-it.md), [8](08-contributions.md) |
| part fields `env`, `providers`, `ready` | a machine's environment, a login's providers | [9](09-interfaces-machines.md), [10](10-logins-and-secrets.md) |
| part field `hooks`; `HarnessPlugins` hooks | approvals and policies: a `beforeTool` hook, a part's only while a thing of its kind is held | [14](14-approvals-and-more.md) |
| `HeldThing` (`thing`, `workspace`, `depth`, `kind`, `implements`, `ref`, `granted`), `InterfaceHeld` | one held thing, nearest last; as an interface-wide part gets it, its reference typed by the interface | [2](02-agents-use-it.md), [9](09-interfaces-machines.md) |
| `HarnessSession` (`session`, `workspace`, `makes`, `make`, `hold`, `request`, `things`, `location`; `makes` and `make` after the holding, ERNDL-1419, planned), `makeAsAgent` (`AgentMake`) | the session, built once | [2](02-agents-use-it.md), [4](04-making-things.md), [10](10-logins-and-secrets.md), [11](11-sessions.md) |
| `defineTool({ name, description, parameters, structuredOutputSchema, replay, direct?, scope?, execute })` | a tool; kind tools behind code mode, which must declare `structuredOutputSchema` (`str()` for text); a `direct` tool may leave it out | [2](02-agents-use-it.md), [11](11-sessions.md) |
| `thingHarness(self, Interface, part)`, `HarnessPlugins`\*, `PromptSection`, `HarnessEffects`\*, `defineSignal`\*, `createCodingTools` | one part over every kind implementing an interface, always-on extensions, prompt sections, effects, signals, the coding tools | [8](08-contributions.md), [9](09-interfaces-machines.md), [11](11-sessions.md), [14](14-approvals-and-more.md) |
| `chord(fn, context)`\*, `HarnessSettings`\*, `ToolTask`\*, `GenerationTask`\*, `CompactionTask`\* | a tool's Chord calls as the session's worker, references released when `fn` settles (§6); Durable's run settings a plugin gives the session (§19); the built-in tasks' tokens, for an always-installed extension's hooks (§2) | [10](10-logins-and-secrets.md) |
| `ModelProviderCode`, `loadProvider` | a model provider kind's request code, keyed by kind; pi-ai's built-in provider of an id, loaded at its first use (also in `/v1/server`) | [10](10-logins-and-secrets.md) |
| `MachineEnvs` (with `MachineEnvironment`) | each machine kind's execution environment on the worker, keyed by kind, read by the machine part | [9](09-interfaces-machines.md) |
| `NodeExecutionEnv`, `ExecutionEnv`, `ConversationId`, `lazyStream` | Durable's local execution environment and its type, the conversation id; a stream that starts after an async step (`/v1/worker`) | [9](09-interfaces-machines.md), [10](10-logins-and-secrets.md), [11](11-sessions.md) |
| an event member's `on(listener, ctx)` | listens to a kind's events on the worker until `ctx` is aborted | [13b](13b-polls.md) |
| `admitBySessionAccess` | a worker object's admission from `SessionAccess`'s answer ([ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250)) | [11](11-sessions.md) |

## The `Workspace` contract and the agent tools

| Member | Needs | Ch. |
|---|---|---|
| `info` (`{ workspace, name, kind, parent, app, view, showsThings, showsPeople }`), `makes` | presence | [5](05-workspaces.md), [12](12-an-app.md) |
| `requestThing({ kind, why })` | presence, not a guest (the internal tick `request`) | [10](10-logins-and-secrets.md) |
| `makeThing({ kind, name, input, without? })`, `makeWorkspace({ kind, name, input, without? })` | Make (the internal tick `make`, granted while `makes` is not empty) | [4](04-making-things.md) |
| `linkThing({ thing, without? })`, `unlinkThing({ thing, expect? })` (answers `removed` or `deleted`), `moveThing({ thing, from, without? })`, `removeWorkspace({ workspace })`, `archiveWorkspace({ workspace, archived })` | Link | [5](05-workspaces.md), [13](13-super-admin.md) |
| `hideThing({ thing, shown })`, `setShowsThings` | Hide | [5](05-workspaces.md) |
| `renameThing({ thing, name })`, `setView({ thing, view })`; `renameWorkspace({ workspace, name })`, `setWorkspaceView({ workspace, view })` (a live workspace right below) | Rename | [5](05-workspaces.md), [13](13-super-admin.md) |
| `picker`\*, `invite`, `putIn`, `takeOut`, `hideParty`, `setShowsPeople`, `makeGroup` | Manage people | [6](06-people.md) |
| `setTick({ thing, party, tick, value })` | Manage ticks | [7](07-who-may.md) |
| `completeRequest({ request, kind, name, input })`, `declineRequest({ request, why? })` | Make for the stored kind | [10](10-logins-and-secrets.md) |

| Agent tool (namespace `things`) | What | Ch. |
|---|---|---|
| `thing_request` | ask people for a thing; answers at once (step 5) | [10](10-logins-and-secrets.md) |
| `people_manage`, `ticks_set` | Manage people, Manage ticks, for an agent holding them | [13](13-super-admin.md) |

Registries a facet contributes to (one value per registry, an array for several entries): `Preferences`, `Http`,
`MachineHosts`, `TerminalHosts` (with Terminals: ERNDL-1263, planned), the CLI and runner
registries (server); `Translations` (server, page); `pluginTitle`, `Components` (page); `HarnessPlugins`, `MachineEnvs`
(worker); an app's own `defineRegistry`. The helpers collect their calls into a facet's one contribution: `thingPage`,
`workspacePage`, `interfaceHeading`, `interfaceViews`, `personView`, `groupView`, `workspaceView`, `appView`,
`preferenceView`, `toolCard`, `entryRenderer` (page), `thingHarness` (worker, a kind's or an interface's).
`thingServer`, `workspaceServer` and `thingInterface` contribute each kind, workspace kind or interface from an object
of its own (`<name>.kind`); a second plugin serving the same name fails to load.

## Fine print: bounds and exact rules

What the tables leave out, with the target API's section:
- **An apply rebuilds the plugins whose files changed; a base change needs a restart** (§2, decision 139, its rebuild
  reversed by Mario, decision 174): every plugin, built-in or not, imports p4 only through `/v1`, `/v1/server`,
  `/v1/web` and `/v1/worker`, never relatively into another plugin. What they load is each host's base, and it includes
  the built-in plugins' promised declarations they re-export (every built-in kind's `contract.ts`, the things',
  sessions' and providers' contracts). A changed input of any base (the page's, the session workers', the server's) is
  never applied live: the apply answers `restart needed` with the files (`p4 apply` prints them), and the server's
  restart applies it (session workers resume where Durable left them, chapter 15; open pages reload on a new page base).
  An apply that could not compare a base (its files would not resolve: a syntax error in a server file) answers `base
  not compared` with why, never a silent success, and compares again at the next apply. A built-in declaration that
  shared `/v1` re-exports is an input of all three bases; a host-only API input (re-exported only by `/v1/web`,
  `/v1/worker` or `/v1/server`) is an input of the bases that read it; a tick-label messages file such a declaration
  imports counts as a base input too. A plugin file outside the bases reloads only its plugin. Each apply looks at the
  plugin roots again (a plugin added or removed since is loaded or dropped), except a root the app marks installed (a
  release's shipped plugins), which is never watched or read by an apply and changes with an upgrade. A third-party kind
  is part of its importer's build at the version it pinned (§2).
- **`without`** only subtracts default ticks for one link, in its commit: `{ agents: ["write"] }` leaves out the
  agents' Write, `{ everyone: "all" }` every default for Everyone here. No wire caller passes positive grants or `by`,
  and only a workspace kind's `making` names the things a workspace is made with (§8).
- **`requires`** in `making`'s answer: `{ kind: "answer", workspace, thing, caller, tick? }` checked in the make's
  commit, `{ kind: "model", workspace, model }` just before it; any failure refuses the make (§8, §9).
- **An agent's Make:** `session.makes` lists only kinds that give agents at least one tick, and `session.make` answers
  `{ thing, held }` once the agent holds the new thing: a thing just made has no tick rows, so no ✕ can keep its
  maker out. A make is still refused for ordinary reasons (Make lost meanwhile, the parent gone; §8, decisions 168,
  170).
- **Instructions and skills:** people read them through Read (Everyone here by default), agents get the same members
  through Use, Edit adds `set` / `setFolder`; a skill's text is the method `readSkill`, given only by Use (the tool
  `skills_read` calls it; §18, decision 170).
- **`scope: "main"`** on a tool holds for nested calls too: a script in a subagent can't call a main-only tool (§6).
- **The rail's bounds:** a Selection pages (a level may hold thousands of sessions); a session's row carries its facts
  and summary, never its subagents (§20).

## What changes from main

| Main | Target |
|---|---|
| `defineThing` with `settings`, the `configure` hook, `settingsOf`; `Workspace.configure` | no settings: state and methods behind ticks; `Workspace.renameThing`, `setView` |
| `defineWorkspace` (p3's); `MachineTypes`, `LoginProviders`, `LoginCatalogs` | workspace kinds (`defineWorkspace`, workspaces out of `things.things`); machines and model providers are kinds implementing an interface |
| `@open`, the Access column, `noAccessForAll` | at least one tick lets in; workspaces let in everyone present; machines Use, logins Manage |
| Configure, Manage access | Rename, Manage ticks; the owner's Manage ticks can't be withheld; agents holding management ticks use them directly |
| cell click: given or withheld, then reset; ✕ on Agents removes one route | the cycle none → given → withheld; `toggle`; ✕ on Agents vetoes every agent route |
| `serveThing`, `ThingParts`, `Views`, `PluginTitles`, `MeSections`, `thingHarnessPart` | `thingServer`, `thingPage`, `workspacePage`, `interfaceHeading`, `interfaceViews`, `pluginTitle`, `preferenceView`, `thingHarness` |
| no code mode in main's harness | code mode, kind tools deferred, `structuredOutputSchema` |
| the session kind with Read, Send, Stop, Manage | the session workspace kind and the agent thing `sessions.agent`, served on the server, owning the session's data ([ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250)) |
| model and location written on the worker | the agent thing's `setModel` and `moveLocation` behind Configure (`configure`), also at spawn |
| `Workspace.make({ kind, private, defaults })`, `makes: string[]` | `make(Kind, { name, input, without? })` (the wire methods `Workspace.makeThing` and `makeWorkspace`), `makes: string[]` of thing and workspace kinds, `making`'s `requires`, `without`, `showsPeople` and `things` |
| `Made.workspace` (the parent) | `making({ workspace, parent })` naming the things the workspace is made with (`things`, fixed or starter); `made({ workspace, parent, by })` after the commit, no stored input; no seeds |
| `thingsOfKind`, `WorkspaceChildren`, `Roots`, `UsableMachines`, unpaged | the lists of chapters 5 and 12, paged through the index |
| `SessionRow` per session; pins in the sessions store | Selections over session rows; read marks and pins are marks; presence shows activity ([ERNDL-1276](https://linear.app/earendil/issue/ERNDL-1276)) |
| one generic tool call view | `toolCard`, a parked state, code mode's card |
| things with no people tick invisible to managers | the management listing |
| the kinds' gone tables | deletion reruns the `deleted` hook (chapter 15) |
| queued subagent messages withdrawn on a withhold | delivered for now; losing Use only stops offering the tool |
| relative imports into other plugins | everything through `/v1`, `/v1/server`, `/v1/web`, `/v1/worker` |
| no requests, vault, preferences | chapters 10 and 14 |
| the navigator; `/` opening the first topmost workspace | home: drawn by an app (`?app=`, the owner's default, the first global app by plugin name): the home app's launcher, Super Admin's tree and nested pane grid among its tiles; Start in only on a page load at `/` |
| a view reading the route's `rest` and calling `navigate` | each view's piece of the address through its host, every address naming its target's full path from Pi and its app or view (`?app=`, `?view=`); apps chosen by the address (`appView`, `AppProps`) |

## Open points

1. **Request claims** (Armin, [ERNDL-707 Inbox (questions, approvals,
   notices)](https://linear.app/earendil/issue/ERNDL-707)): Anna and Leo may both start the OpenAI sign-in a session
   asked for, and one of them wastes it. Claims would stop that, at the price of a claim nobody finishes.
2. **Per-person vaults** (Caren, [ERNDL-1092 Settings: secrets](https://linear.app/earendil/issue/ERNDL-1092)): a vault
   is chosen by where a thing is made, so Anna's GitHub token in the Family vault sits beside Leo's.
3. **Export and import** ([ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238)):
   who may export, what a workspace export holds, how a failed import is staged.
4. **A remote machine's worker part** ([ERNDL-731 pi-env and devices](https://linear.app/earendil/issue/ERNDL-731)):
   a worker part gets no config, so an SSH host's `env` on the worker has no way to its connection yet; build-box
   serves Files and Terminals, not an agent's bash (chapter 9).
5. **Closed: the coding tools' gate rule.** The base has no gates: a plugin that wants a person's yes before some
   calls gives its own `beforeTool` hook (chapter 14).
6. **Closed: where the coding app asks for the first login, and what a project's start folder does** ([ERNDL-1275 p4:
   Coding app: the coding and project workspace kinds and the app view](https://linear.app/earendil/issue/ERNDL-1275)):
   the ask is the page's; a project's start folder is its fixed Defaults (target §25).
7. **Closed: starter things that aren't fixed, and work after a workspace's make** ([ERNDL-1408 p4: starter things and
   work after a workspace's make (things with fixed, workspace made)](https://linear.app/earendil/issue/ERNDL-1408)):
   `making`'s `things` with `fixed: false`, and a workspace kind's `made` (chapter 12).

Revisited later, not open for this rework: deletion's mechanism ([ERNDL-1251 Deleting a thing: option R in the things
layer](https://linear.app/earendil/issue/ERNDL-1251)) and the things layer's performance at scale ([ERNDL-1286
Performance at scale: hundreds of people and agents](https://linear.app/earendil/issue/ERNDL-1286), with deletion's
known limits and measured alternatives).

## The rework order

*Six steps, each on the one before; export and import have no step yet.*

```mermaid
flowchart TB
  S0["0 · Chord<br/><small>listOf, ticks in contracts, restart needed</small>"]
  S1["1 · things layer<br/><small>interfaces, agent thing, ticks, lists</small>"]
  S2["2 · plugins<br/><small>notes … people pages</small>"]
  S3["3 · Super Admin<br/><small>home, tree, pane grid</small>"]
  S4["4 · coding app<br/><small>coding, project, rail, cards</small>"]
  S5["5 · inbox, vault, preferences<br/><small>requests, file vault</small>"]
  EX["export and import<br/><small>ERNDL-1238, no step yet</small>"]
  S0 --> S1 --> S2 --> S3 --> S4 --> S5
  S5 -.-> EX
  class S1,S5 focus;
  class S0,S2,S3,S4 things;
  class EX later;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

0. **Chord:** `listOf` and `whileFollowed`; a base change answered as "restart needed", naming the files; ticks in
   remote contracts (`evolve` tick edits, `tickMapping`, `ticksOf`); shared entries removed (third-party kinds pinned).
1. **The things layer:** interfaces and workspace kinds; the agent thing on the server owning the session's data, and
   `SessionAccess`; workspace views and the View menu; presence and the tick rules (Who may, the Share modal, management
   ticks for named agents only, the two warnings); the management listing; private making, `requires`, the things a
   workspace is made with (fixed or starter) in its own commit and a workspace kind's `made`; the lists, paged through
   the index; code mode in the harness and the agent tools `people_manage` and `ticks_set`; every built-in kind promised
   in `/v1`, third-party kinds pinned, `Kind.evolve`; `names.md` and `thing-practices.md`.
2. **The plugins** onto the new API: notes, checklist, canvas, prompt, providers, environments, files, terminals,
   sessions, harness, subagents, transcript, tools, backup, layout, chrome, sign-in, people pages.
3. **Super Admin:** home's global app, with its tree and nested pane grid, the routes and the View menu.
4. **The coding app:** the two workspace kinds, flat settings screens, sessions in lists over Selections, the rail,
   tool cards.
5. **The inbox** (requests), **the vault** (logins move their credentials into it), **preferences**
   (replacing `MeSections`; the rail's arrangement becomes `coding.sidebar`).

Between steps: before step 5 the View menu writes only `?view=` (it remembers nothing), Start in waits, the rail uses
fixed defaults, logins keep their credentials in the providers store and `/me` keeps `MeSections`. Until p4's first
lasting deploy (the team's own p4, not the ephemeral test instance p4.mariozechner.at) any step may change tables and
contracts in place at version 1; from then every change bumps its version.

## Recap

This chapter adds no API. Use it to find the chapter that teaches an item; for the reasons behind a rule, follow the
decisions the target API cites
([`things-decisions.md`](https://github.com/earendil-works/pi/blob/main/apps/p4/docs/things-decisions.md), decisions 1
to 218).

## Glossary

The app-design words of this tutorial, each with the chapter that introduces it.

| Word | Means | Ch. |
|---|---|---|
| access index | the things store's in-memory answer to "who gets what", computed top down and re-read after each commit | [15](15-under-the-hood.md) |
| add dialog | p4's dialog (`AddThing`) that makes a thing in a workspace or links one from elsewhere | [4](04-making-things.md) |
| admission | the server's check that lets a caller in on a thing and fixes what their reference has | [5](05-workspaces.md), [15](15-under-the-hood.md) |
| agent thing | the one thing in each session (`sessions.agent`) that holds its agents and the session's data; its ticks are the rights over them | [11](11-sessions.md) |
| agents (the party), Agents row | the agents of every session here and below; a ✕ on its row vetoes every agent route | [2](02-agents-use-it.md), [7](07-who-may.md) |
| app | a component drawing the whole main area for a path and a focus (`appView`): anchored to a workspace kind (`root`), it draws wherever one is on the address's path; global, anywhere `?app=` names it, and at home | [12](12-an-app.md) |
| approval gate | a plugin's `beforeTool` hook that parks a tool call until a person says yes or no | [14](14-approvals-and-more.md) |
| bare row | a row of the management listing for a thing the reader isn't let in on: name and place, no members | [12](12-an-app.md) |
| cell | one party's one tick on one thing in one workspace: none, given or withheld | [7](07-who-may.md) |
| Chord | the layer under p4 that runs every object, its calls and its live reads, on every host | [3](03-read-and-write.md) |
| code mode | the model calls kind tools from scripts instead of seeing each in its tool list | [2](02-agents-use-it.md) |
| contribution | a tick that hands the party something (prompt text, a tool) instead of guarding something | [8](08-contributions.md) |
| conversation | one agent's thread of messages; a session has a main one and one per subagent | [9](09-interfaces-machines.md), [11](11-sessions.md) |
| default tick | `everyone` and `agents`: the ticks written for those parties on each new link; `guests`: the ticks a Read share's guest group gets on things of the kind, live | [1](01-hello-thing.md), [6](06-people.md) |
| Durable | the agent runtime p4's harness is built on: conversations, tool calls, replay after a restart | [8](08-contributions.md) |
| event | a member that announces what happened to whoever watches; never stored | [13b](13b-polls.md) |
| Everyone here | the party of every person present in a workspace, guests excluded | [3](03-read-and-write.md) |
| facet | a plugin's file for one host: `server.ts`, `web.tsx`, `worker.ts` | [1](01-hello-thing.md) |
| interface, implementing kind | a contract many kinds implement, each from its own plugin; a kind that implements one | [9](09-interfaces-machines.md) |
| fixed thing | a thing its workspace's `making` names with `fixed: true`, made in the workspace's own commit, linked there only and gone with it (a session's agent thing, Coding's coding tools and subagents) | [11](11-sessions.md) |
| guest | someone invited to see only what a share gives visitors; in the share's guest group, never Everyone here | [6](06-people.md) |
| harness | the loop on the worker that prompts the model and runs its tools | [2](02-agents-use-it.md) |
| harness part | a kind's function (`thingHarness`) that turns the held things of the kind into tools, prompt sections and more | [2](02-agents-use-it.md) |
| held thing | a thing a session's agent is let in on where the session is, with its live reference | [2](02-agents-use-it.md) |
| hidden-names rule | a person sees the names of the workspaces on their own paths only (inert ones included: crumbs, path rows, `from`); a session's agent is named only for people in that session; ids aren't hidden | [5](05-workspaces.md) |
| home | what `/` shows: an app with no path and no focus (Super Admin, or another global app) | [13](13-super-admin.md) |
| host | where code runs: the server, a page (one person's browser tab), a worker (one session); also, of a view: the page or view that shows it and keeps its piece (`HostedView`, `useViewHost`) | [1](01-hello-thing.md), [12](12-an-app.md) |
| inert | a workspace on a reader's way to where they are present, where they aren't: held with its name and the level toward their presence only, opening nothing | [5](05-workspaces.md) |
| hosted view | a view shown inside another (a Super Admin tab, an app's main area) with its piece of the address; the outer view is its host | [12](12-an-app.md), [13](13-super-admin.md) |
| inbox | where requests reach the people who may answer them | [10](10-logins-and-secrets.md) |
| kind | what a thing is, declared once: state, methods, events, ticks (`defineThing`); its members and ticks are one Chord contract with one version | [1](01-hello-thing.md) |
| leaf | a workspace that holds things and people but no workspaces (a session) | [5](05-workspaces.md) |
| let in | holding at least one tick on a thing; without one, the thing doesn't exist for the party | [1](01-hello-thing.md), [3](03-read-and-write.md) |
| link | a thing put into a workspace; it shows there and below; the last unlink deletes the thing | [5](05-workspaces.md) |
| live query | a named query followed live: readers update when a commit changes its rows | [1](01-hello-thing.md) |
| location | where a conversation works: a machine and a folder on it | [9](09-interfaces-machines.md) |
| machine rule | a person needs Use on a machine, an agent Work, server code always may | [9](09-interfaces-machines.md) |
| make step | a kind's or workspace kind's form for its make input (`Make`), shown by the add dialog and the inbox | [9](09-interfaces-machines.md) |
| maker, `makers` | the party that made a thing (it gets every tick that fits it); the kind's cap on who may make it | [4](04-making-things.md) |
| Make, `makes` | the workspace tick to make things of a kind there; what a caller may make in a workspace (for an agent, only kinds that give agents a tick) | [4](04-making-things.md) |
| management listing | the list (`useManagedThings`) that gives Hide, Link and Manage ticks holders bare rows too | [12](12-an-app.md) |
| member | a kind's state, methods and events: what a reference has | [1](01-hello-thing.md) |
| message | a text a person reads, in their language (`defineMessages`) | [1](01-hello-thing.md) |
| named query | a store's declared read (`queries`), read live or a page at a time | [1](01-hello-thing.md) |
| owner | the person who owns a Pi: every people tick on everything; their Manage ticks can't be withheld | [4](04-making-things.md), [7](07-who-may.md) |
| pane grid | `PaneLayout`: splits and tabs when wide, chips when narrow; grids nest, each the person's per device | [13](13-super-admin.md) |
| party | whoever ticks are given to: a person, a group, Everyone here, the agents, one session's agents | [1](01-hello-thing.md), [6](06-people.md) |
| permission | a tick that guards something (may see, may change) | [3](03-read-and-write.md), [8](08-contributions.md) |
| piece (of the address) | the part of the address a view owns, after its host's: Super Admin's focused tab, an app's opened workspace | [12](12-an-app.md), [13](13-super-admin.md) |
| Pi | a p4 installation, and its top workspace | [1](01-hello-thing.md) |
| preference | one value per person and key, shown in `/me`; no ticks | [13](13-super-admin.md), [14](14-approvals-and-more.md) |
| presence | being in a workspace (put in, from above, or through a group); it lets you in with zero ticks | [5](05-workspaces.md), [6](06-people.md) |
| private session | a session that hides people from above and gives Everyone here nothing on its agent thing | [11](11-sessions.md) |
| rail | the coding app's list of projects and sessions | [12](12-an-app.md) |
| reference | the typed object through which code uses a thing, as the caller | [1](01-hello-thing.md) |
| request | asking people for a thing the asker can't make; the answer comes back where the ask came from | [10](10-logins-and-secrets.md) |
| route | one way a party reaches a tick: its own row, a group, Everyone here, the maker, the owner; also, a view's `route` (`ViewRoute`): its piece of the address and how to change it | [3](03-read-and-write.md), [7](07-who-may.md), [12](12-an-app.md) |
| session | a workspace where people work with agents; its worker runs them | [2](02-agents-use-it.md), [11](11-sessions.md) |
| Settings part | a kind's part in a thing's Settings view | [3](03-read-and-write.md) |
| Share modal, Who may table | the table of who may do what with a thing (`ShareAndTicks`) | [7](07-who-may.md) |
| Selection | a list of rows across a subtree that a plugin registers by name and a page reads with `useSelection` (a sidebar's sessions) | [12](12-an-app.md) |
| source | who caused a change: a thing, a sign-in provider or a plugin (automated: taken back when it goes), `manual` (a person's or an agent's act by hand: no one's to take back), and as `madeBy` the person or agent who made something | [4](04-making-things.md), [6](06-people.md) |
| stacking | whether every thing of a kind that reaches a workspace applies (`all`) or only the nearest (`nearest`) | [8](08-contributions.md) |
| starter thing | a thing its workspace's `making` names with `fixed: false`, made in the workspace's own commit, an ordinary thing from then on | [12](12-an-app.md) |
| store object | a plugin's own `local` that owns its tables and does its writes; server only | [1](01-hello-thing.md) |
| Super Admin | a global app, `admin.app`, a plugin of its own (home's, and anywhere's with `?app=admin.app`): the tree from Pi of every workspace the reader is present in or on their way to, and what they open in a pane grid | [13](13-super-admin.md) |
| thing | anything people and agents use: a notebook, a login, a machine, a workspace | [1](01-hello-thing.md) |
| tick | one thing a kind gives a party in a workspace: members and other ticks, or no member at all (a yes the kind checks with `granted.has`); a permission or a contribution | [1](01-hello-thing.md), [3](03-read-and-write.md) |
| tool card | how a tool call shows in the transcript (`toolCard`) | [11](11-sessions.md) |
| vault | where secrets live, bound to the thing that owns them; server only | [10](10-logins-and-secrets.md) |
| View menu | the top bar's menu of the views a workspace can open in | [12](12-an-app.md), [13](13-super-admin.md) |
| What is here, Who is here | a workspace's built-in lists of its things and of its people, with their switches | [5](05-workspaces.md), [6](06-people.md) |
| withhold, veto | a ✕: on a person's row it takes a tick by every route; on the Agents row it vetoes every agent route | [7](07-who-may.md) |
| worker | the host that runs one session's agents | [2](02-agents-use-it.md) |
| workspace | a place that holds things and people; workspaces form a tree under Pi | [1](01-hello-thing.md), [5](05-workspaces.md) |
| workspace ticks | Make, Link, Hide, Rename, Manage people, Manage ticks: they manage a workspace and never come down | [5](05-workspaces.md) |

Next: [17 · Appendix: p4 for systems people](17-nt-analogy.md).
