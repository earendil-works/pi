# Writing p4 plugins and apps: the target API (v3.5)

For plugin and app authors: the API p4 is built to. Everything here is to be built or changed; section 27 gives the
order, section 26 maps main's names to the new ones. **OPEN** marks a point still to decide, with whom. Code mode
follows [ERNDL-724 Code mode and tools](https://linear.app/earendil/issue/ERNDL-724).

**Tutorial:** [`tutorial/`](tutorial/README.md) teaches this API chapter by chapter with one running story
([rendered on Radius](https://radius.earendil.com/artifact/01m8hzdr7cesjs1perjwhaeq29)); it stays true to this
document.

**Decisions:** 144 to 159 with Mario on 2026-11-27 (`things-decisions.md`), the main session's 160, 161 and 164 on
points the reviews left open, Mario's 162, 163, 165 and 166 of 2026-11-28, which win where they differ, the main
session's 167 closing the tutorial's gaps, Mario's 168 (an agent's Make ceiling) and the main session's 169 (tutorial
review round 2), Mario's 170 (approving the main session's recommendations), and for v3.4 Mario's 172 (a kind's ticks in
its Chord contract, one version, `contract.ts`, built-in kinds through `/v1`, third-party kinds pinned, make naming),
the main session's 173 (member and tick names unique: the Workspace methods `linkThing`, `unlinkThing`, `hideThing`,
`renameThing`, `makeThing`, `requestThing`, polls' `castVote`) and Mario's 174 (a base change answers "restart needed";
nothing is rebuilt live), and for v3.5 175, Mario's with the designer's taken for him (the UI item: Super Admin as
home and Pi's view, no launcher, the nested pane grid, each view's piece of the address through its host, the view
order with named steps, an app view declared as data, the things layer's reads and writes the UI needs). Numbers
appear below only where a builder needs to look one up.

Contents:
1. The model in one page
2. A plugin: files, facets, imports
3. Things: `defineThing`
4. A thing's server side: `thingServer` and the plugin's store
5. A thing's page side: `thingPage`
6. A thing's harness part: `thingHarness`, behind code mode
7. Families: one kind, many family members
8. Workspaces and their family members
9. Sessions and the agent thing
10. People: persons, groups, invites
11. Ticks: who may
12. Approvals: gates before a tool runs
13. Requests: "make me a thing" (the inbox)
14. Lists: finding things
15. Secrets: the vault
16. Preferences
17. Export and import (to be decided)
18. Reusing built-ins
19. Registries and extension points per host
20. Writing an app: the coding app
21. Views, routes and Super Admin
22. Deleting a thing: options
23. Data
24. The notes plugin, end to end
25. Open points
26. What changes from main
27. The rework order

---

## 1. The model in one page

The words, the hosts, and the three rules everything else builds on.

| Word | What it is |
|---|---|
| **thing** | anything people and agents use: a notebook, a login, a machine, a session's agent, a workspace |
| **kind** | what a thing is: its state, methods and ticks, declared once with `defineThing` or `defineThingFamily`. Its members and ticks are one Chord contract (`Kind.contract`) with one version; the things layer adds who the ticks are for, default ticks, makers and the make input |
| **family** | a kind whose implementations, its **family members**, come from plugins: one login per provider, this device's machine, the project workspace (section 7) |
| **family member** | one implementation of a family, named `<plugin>.<name>` (`environments.this-device`). Every thing stores its kind and family member; a `defineThing` kind has one, named as the kind |
| **workspace** | a thing of the family `things.workspace`. It holds things (linked in it), people (put in it) and, unless its family member is a leaf, workspaces |
| **link** | a thing is linked in one or more workspaces. What is linked above shows below, unless hidden there |
| **party** | whom a tick is given to: everyone here, the agents, a person, a group, one session's agent |
| **tick** | one thing a thing grants a party in a workspace: a permission or a contribution (section 3). It gives members (methods, state, events) and other ticks, or nothing (a tick of its own); declared in the kind's Chord contract |
| **reference** | a typed object through which code uses a thing, as the caller. Members the caller's ticks don't give are absent |
| **agent** | a party, not a thing. A session's agents (main agent, subagents) live in its **agent thing** (section 9) and carry the session's id |

| Host | Facet file | Acts as |
|---|---|---|
| server | `server.ts` | trusted server code |
| page | `web.tsx` | the signed-in person |
| worker (one per session) | `worker.ts` | that session's agent |

Each host gets the same objects under the same names; the host decides what you may do. Three rules hold everywhere:
- **At least one tick on a thing lets a party in.** It sees the thing, opens its views, and its reference has what its
  ticks give plus every member no tick gives. With no tick the thing doesn't exist for it, except as a bare row in the
  management listing (section 14).
- **A workspace lets in everyone present** (put in, from above, or through a group), with zero workspace ticks.
  Workspace ticks give only management methods (section 8).
- **Every change goes through a reference or the workspace,** so the page, an app's UI and an agent's tool meet the
  same checks.

**Presence vs ticks.** Problem: if looking around a workspace needed ticks, every new member would need a row of ticks
first. Example: Leo is put into Family. Without any workspace tick he sees Family, the workspaces below he is present
in, and every thing there he holds a tick on. To invite Kim he needs the workspace tick Manage people. Rule: presence
decides who is in a workspace, ticks on a thing what a party may do with it, workspace ticks who manages the workspace.

---

## 2. A plugin: files, facets, imports

```
plugins/notes/
  package.json        name "@earendil-works/p4-notes", the facets it has
  contract.ts         the kind: data only (its Chord contract with its ticks, and the things layer's data), imported by
                      every facet of the plugin; other plugins get it through /v1
  store.ts            the plugin's store object: tables, named queries, writes (server only)
  server.ts           thingServer: the object for one caller, hooks
  web.tsx             thingPage: title, icon, views, Settings, Make; tool cards
  worker.ts           thingHarness: the agent's tools and prompt
  messages.ts         the plugin's texts (defineMessages), every language
  notes-view.tsx      components, named after what they show
  test/               one test file per source file
```

Every facet is `export default defineFacet((host, self) => { ... })`. A plugin imports p4 only through four entry points
(and its tests through a fifth, `/v1/testing`), never relatively into another plugin. In this table and those of
sections 4, 6, 8, 14, 18 and 19, *(reference)* marks an item no tutorial chapter teaches: it is part of the API,
described here only.

| Entry point | Holds |
|---|---|
| `@earendil-works/p4/v1` (shared) | schema builders, `defineThing`, `defineThingFamily`, `familyMemberParts`, `defineFacet`, `local`, `queries`, `defineTable`, `withTicks`, `mayMake`, `makeTick` and `MAKE_ANY` (`@make:*`) with the type `Makes` (section 8), `definePreference`, `Translations`, `formatTime`, `until`, `partyKey`, `sourceKey` (a party's and a source's key, as rows and React keys use them), the type `ThingKind` (a kind as `defineThing` returns it), `event` (Chord's event declaration), `conversationKey` and `conversationId` (a conversation's key and Durable's id, each from the other), `MAIN_CONVERSATION` (section 9); the shared types `Caller`, `Source`, `Party`, `Origin`, `ModelChoice` (with `ThinkingLevel`), `Location`, `ConversationKey`, `RequestOutcome`, `EventMember`; the promised kinds and contracts (every built-in kind, below): `WorkspaceKind`, `Workspace`, `SessionWorkspace`, `AgentKind`, `LoginKind`, `MachineKind`, `SessionDefaultsKind`, `InstructionsKind`, `SkillsKind`, `SubagentsKind`, `CodingToolsKind`, `VaultKind`, `NotesKind`, `SessionModels`, `NewSessionModels`, `Machines`, `SessionRows`, `SessionRowsOf`, `Group`, `WhoMay`, `MAKE_ANY` (section 8); the base's `P4Principal`, `SIGN_IN_STORAGE`, `LINK_PROTOCOL` and `TOKEN_PROTOCOL` (where a page keeps its sign-in's token and the subprotocols its link offers, section 10), the host kinds `Server` and `Session`, `contribute` (an object that only contributes), `reportError`, and the type `WithTicks` (a reference narrowed by `withTicks`). Re-exported: Chord's plugin surface whole (everything `@earendil-works/chord` exports, among it the schema builders `obj`, `str`, `int`, `bool`, `arr`, `lit`, `nul`, `opt`, `union`, `oneOf`, `unknown`, `json`, `listOf`; `method`, `constant`, `query`, `eq`, `and`, `defineMessages`, `PluginError`, `invalid`, `forbidden`; the types `Ctx`, `Self`, `Reference`, `Watchable`, `FacetHost`, `Tx`, `Static`, `MessageData`), its context helpers (`BACKGROUND_CONTEXT`, `Context`, `withAbortSignal`, `withCancel`), `JsonValue`, `NativeWatchable` (what `until` follows), and pi-ai's provider and auth types (`Api`, `Model`, `Provider`, `ProviderAuth`, `OAuthAuth`, `AuthContext`, `AuthEvent`, `AuthPrompt`, `AuthResult`, `Credential`, `CredentialStore`) |
| `/v1/server` | server only: `thingServer`, `thingFamilyMemberServer` (a family member's server part, section 7), the types `ThingImplementArgs` (what a kind's `implement` takes) and `ThingImplementation` (what `thingServer` takes: `implement` and the hooks), `Things`, `People`, the sign-in plugin's `SignIns`, `SignInFlow` and `SignInProviders` (with the types `SignInProvider`, `SignInRoute`; section 10), `Secrets`, `SessionConfig`, `OneThing`, `Preferences` (the registry), `makeThing`, `requestThing`, `callerOf`, `familyMembersOf` with the types `FamilyMembers` and `FamilyMemberRow` (section 7), `nearestOf` *(reference)*, `hereOf` *(reference)*, `rootsOf` *(reference)*, `givesTo` *(reference)*, `abortWhenLost` *(reference)*, `checkValue` *(reference)* (a value checked against a schema at a plugin's own trust boundary, the make step's input among them); the base's `SessionAgent` (section 9: declared by the base, served by the harness plugin), `callerKey`, `ServerRuntime` (the registry and its type; `apply` answers `ApplyResult`: the rollout, `restartNeeded`, and `comparison`, a `BaseComparison` over the bases `ServerBase`; `closeLinks(signIn)` closes a sign-in's open links, section 10), `ServerCommands` with the type `ServerCommand`, the control plugin's `ApplyAnswer` with `AppliedHost`, `LinkOpened` with `LinkOpenedHook`, `WorkerRunners` with `WorkerRunner` and `WorkerRunnerWraps` with `WorkerRunnerWrap` (and `StartedWorker`, `WorkerState`), the worker's control messages (`ToWorker`, `FromWorker`, `workerMessage`, `workerControl`), `newToken`, `hashToken`, `matchesHash`. Re-exported: Chord's HTTP surface whole (everything `@earendil-works/chord/http` exports: `Http`, `Authenticators`, ...), its plugin script and rollout types (`PluginScript`, `RolloutHost`, `RolloutResult`, `RolloutStep`), its sync layer for the backup's server side (`FileSystemSyncRemote`, `SessionSyncStore`, `SYNC_PROTOCOL`, `JsonObject`, `PutBatchResult`, `SyncBody`), its process locks (`processLock`, `clearStaleLock`), and its report crossing and run comparisons for a runner (`crossed`, `uncrossed`, `crossedReport`, `uncrossedReport`, `CrossedError`, `CrossedReport`, `Runs`, `StartSet`, `startSetOf`, `sameStart`, `runsAll`) |
| `/v1/web` | page only: `thingPage`, `thingFamilyMemberPage` (a family member's page part, section 7), `pluginTitle`, `workspaceView`, `homeView`, `personView` *(reference)*, `groupView` *(reference)*, `preferenceView`, `toolCard`, `useEvents`, the components and hooks of section 18, an icon set (Material icons by name: `DescriptionIcon`, `BuildIcon`, `CodeIcon`, `FolderIcon`, ...; this rework adds `ComputerIcon`, `CloudIcon`, `KeyIcon`, `HowToVoteIcon`, the ones the built-ins and the tutorial use). A kind's or family member's `Icon` takes any React component (`ComponentType`), so a plugin may bring its own; the props types `ThingViewProps`, `FamilyMemberViewProps`, `MakeProps` and the tool card's `ToolCall`, and what the things layer's hooks answer (`ThingHold` of `useThing` and `useWorkspace`, `Action`, `Names`, `FamilyMemberListing` of `useFamilyMembers`); the base's `PageRoot`, `PageConnection`, the components' tokens (`defineComponent`, `componentOf`, `Components`, `useComponent`, the types `ComponentToken`, `ComponentEntry`), the route (`Target`, `Route`, `useRoute`, `targetPath`, `navigate`, `redirect`; for the base and hosts, never a view) and a view's piece of it (`ViewRoute`, `RouteShape`, `OnPiece`, `AppEntry`, `AppRegistry`, `composeAppEntries`, section 21) and the icon set (the icons `apps/p4/src/api/v1/web.ts` lists; one outside it fails a plugin's type check). Re-exported: Chord's React bindings whole (everything `@earendil-works/chord/react` exports), and the transcript's message types (pi-ai's `AssistantMessage`, `ToolResultMessage`, `UserMessage`; Durable's `ConversationView`, `EntryRecord`, `LiveState`) |
| `/v1/worker` | worker only: `thingHarness`, `thingFamilyMemberHarness` (a family member's worker part, section 7), `defineTool`, `HeldThing`, `HarnessSession`, `makeAsAgent` with `AgentMake` and `AgentMade` (an agent's make, section 6), `HarnessEffects` *(reference)*, `HarnessPart`, `HarnessTool`, `HarnessLocation`, `ThingHarness` *(reference)* (what a part returns and takes), `ThingHarnessParts` *(reference)* (the registry `thingHarness` contributes to), `PromptSection`, `defineSignal` *(reference)*, `againWhen`, `chord` (a tool's Chord calls as the session's worker, section 6), `lazyStream` (a provider whose request code loads on its first request, as on main), Durable's tool and conversation API (with `createCodingTools`, `NodeExecutionEnv`, `ExecutionEnv`, `ConversationId`); `HarnessPlugins` *(reference)* and `HarnessSettings` with its type `RunSettings` (section 19); the base's `WorkerRuntime` (the registry and its type, `images` among its values: the worker's one image processor, `ImageProcessor`, Durable's pi-images on the worker's own thread) and `WorkerBusy`. For the harness and sessions plugins only, base-internal (section 19): `HeldThings` with `Holding`, `SessionSettings`, `SessionHarness` with `OpenHarness` and `Deadline`, `withChordHost`, and the parts of Durable and pi-ai the harness opens Durable with, as a plugin can't bring its own copy (Durable's `Harness`, `StoreStorage`, `createRegistry`, `Registry`, `Wake`, `SubmissionId`, `createFitImagesExtension`, `AgentDoc`: a conversation's agent document, read in a commit; pi-ai's `createModels`, `Models`). Re-exported: Durable's tool, task, extension and conversation API (`defineTool`, `defineTask`, `defineExtension`, `defineDoc`, `LiveDoc`, `configure`, `hook`, `section`, `AssistantEntry`, `ROOT_CONVERSATION_ID`; the built-in tasks' tokens `ToolTask`, `GenerationTask` and `CompactionTask`, for an always-installed extension's hooks; the types `Agent`, `AgentChange`, `Conversation`, `ConversationHandle`, `ConversationId`, `ConversationRecord`, `ConversationView`, `EntryId`, `Extension`, `LiveState`, `PromptSection`, `SettledSubmissionRecord`, `Submission`, `TaskGraph`, `TaskId`, `TaskRuntime`, `ToolExecutionApi`, `Tx`), its environments (`NodeExecutionEnv`, `ExecutionEnv`) and coding tools (`createCodingTools`); pi-ai's `lazyStream`, `clampThinkingLevel`, its faux provider for plugins' tests (`fauxProvider`, `fauxAssistantMessage`, `fauxText`, `fauxToolCall`) and the types `Message`, `ModelThinkingLevel`, `Provider`; Chord's sync uploads (`uploadSession`, `FileSyncStateStore`, `FlushScheduler`; the types `SessionSyncUploader`, `SyncFileSystem`, `UploadResult`, `PutBatchResult`, `SyncBody`) |
| `/v1/testing` | a plugin's tests: `testPlugin` (one facet built as production builds it, beside the base's facet), `testServer` (the real server in the test's process, test clients signed in as any principal), `workerScripts` (a root's worker scripts, for a runner's or a wrap's tests), the types `TestedFacet`, `TestServerOptions`, `TestServer`. Re-exported: Chord's `TestedPlugin` and the server's `ServerError` |

Each entry point lists p4's own names here exhaustively, types included, and names what it re-exports, each surface
with its members or as a whole module. The base exports only what exists today (the base's names and the re-exports
above); the item that builds a name adds it. `apps/p4/test/entry-points.test.ts` pins each entry point's runtime names
(types leave no trace at run time: the type names are this table's promise, checked by the code and tests that import
them).

Facets are found by file name: `server.ts`, `web.tsx` and `worker.ts`, each with a default export from `defineFacet`;
`package.json` only names the package. Not entry points, because only the base and the things plugin use them:
`MyPreferences` (behind `usePreference`, section 16), `ApprovalAnswer` and `SessionInbox` (an answer's and a reply's way
to a worker, sections 12 and 13).

- **A plugin's own kind** lives in its `contract.ts` (Chord's convention for data every facet imports); pieces only one
  host needs go into `contract.<host>.ts(x)` (`contract.server.ts`, `contract.web.tsx`). Its facets import it
  relatively.
- **A built-in kind** is promised through `/v1`: `/v1` promises every built-in kind (today the kinds listed above,
  `NotesKind` among them; a built-in plugin's later kind is added by its item), and other plugins import it from there,
  never from the plugin's files. A built-in kind re-exported by `/v1` is an input of the base, so editing its
  `contract.ts` needs a restart (next point); a consumer still on the old copy binds through `accepts` or waits
  `contract_mismatch` until the restart, never reads wrong data.
- **A third-party kind** is a dependency of its importer, pinned to a version (npm or git, as Chord's contracts are
  shared): `"@acme/p4-polls": "1.2.0"` in the importer's `package.json`, then
  `import { PollsKind } from "@acme/p4-polls/contract"` (data, no server or page code), bundled into the importer from
  its own `node_modules`. Its holds carry the pinned contract version; the polls plugin serves older versions through
  its contract's history (`evolve`, `accepts`). The things layer reads a kind's things data (`for`, default ticks,
  makers, input) only from the kind its own plugin registered with `thingServer`, never from an importer's copy, so a
  pinned copy only holds the thing at its version. Its components and server code come through registries
  (`<ThingPart>`, section 18).
- **An apply rebuilds the plugins whose files changed; a base change needs a restart** (decision 139, its rebuild
  reversed by Mario, decision 174): an apply rebuilds every plugin whose build read a changed file, and looks at the
  plugin roots again, so a plugin added to or removed from a root since is loaded or dropped by that apply. A root the
  app marks installed (a release's shipped plugins) is never watched or read by an apply: it changes with an upgrade,
  which restarts. A change of what a base read (the page's, the session workers', the server's own: the API's modules
  with every built-in kind's `contract.ts` they re-export, the base files, Chord) is never applied live: the apply
  answers "restart needed" with the changed files, and the server's restart applies it (session workers resume through
  Durable, open pages reload on the new base). An apply that could not compare a base (its files would not resolve, as
  with a syntax error in a server file) never answers success silently: it says "base not compared" with why, and
  compares again at the next apply. A release compares no base: its base, as its shipped plugins, changes only with an
  upgrade. A third-party kind is part of its importer's build, as the version it pinned: it changes for that importer
  when the importer's dependency is bumped and installed.
- **UI texts are messages,** never literals: `messages.message("tickWrite")`, shown in the reader's language with
  `useMessages(messages).t`. Agent-facing text (tool descriptions, prompt sections) is plain English.

---

## 3. Things: `defineThing`

A kind is declared once, as data: its members, ticks, and who may make one. Notes is the running example (all files in
section 24):

```ts
// notes/contract.ts
export const NotesKind = defineThing("notes.notes", {
  version: 1,
  makers: "anyone",
  state: { order: NotesOrder, list: listOf(Note) },
  methods: {
    more: method(),
    page: method(obj({ after: opt(str()) }), NotesPage),
    add: method(obj({ text: NoteText }), str()),
    edit: method(obj({ id: str(), text: NoteText })),
    remove: method(obj({ id: str() })),
    setOrder: method(obj({ order: NotesOrder })),
  },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["order", "list", "more", "page"] },
    write: { label: messages.message("tickWrite"), gives: ["add", "edit", "remove", "setOrder"] },
  },
  defaultTicks: { everyone: ["read", "write"], agents: ["read", "write"], guests: ["read"] },
  input: obj({ text: opt(NoteText) }),
});
```

| Field | Meaning | Default |
|---|---|---|
| `version` | the kind's one version: its Chord contract's (members and ticks); every change of either bumps it (section 23) | required |
| `state`, `methods`, `events` | the members a reference has. `name` is on every reference and may not be declared | none |
| `ticks` | each: `label` (a message), `for` (`"people"`, `"agents"`, `"all"`), `gives` (members and other ticks of the kind). Without `gives`, a tick that gives no member, granted by its own name | `for: "all"` |
| `defaultTicks` | what a new link starts with: `everyone`, `agents`, `guests` (a share's guests), typed by tick names, checked against each tick's `for` | none |
| `makers` | who makes things of it: `"anyone"` (people and agents), `"people"`, `"plugin"` (server code only) | `"plugin"` |
| `workspaces` | how many workspaces one may be linked in: `"one"`, `"many"` | `"many"` |
| `stacking` | when several reach a workspace: `"all"` apply, or only the `"nearest"` (the whole thing; one per workspace) | `"all"` |
| `input` | schema of what the make step hands over; an object, `{}` when nothing is asked. Never a secret: that comes as a one-time attempt handle (section 15) | `obj({})` |
| `one` | the plugin's single thing of the kind, `{ name, input }` (plus `familyMember` for a family): made in Pi when the kind registers, made again if deleted | none |

Kind names are `<plugin>.<name>`. A `/` in a kind or family member name is refused: Make ticks read
`@make:<kind>/<familyMember>`. One plugin serves a kind: a second plugin serving the same kind fails to load (its error
names the kind and the plugin serving it), and the first keeps working. A duplicate kind is two plugins claiming one
contract, an author's error, so it is refused, not resolved; "the first by plugin name wins, the second is reported"
holds for entries of registries (tool cards, `homeView`, app registries), not for kinds, nor for a family's members:
one plugin serves a member name, as one serves a kind (section 7).

**The kind holds a Chord contract.** `defineThing` passes the members and each tick's `label` and `gives` to Chord's
`remote()`, with the things layer's params `{ workspace, thing }`, its host address and its admission;
`NotesKind.contract` is that contract (a reference is `self.get(NotesKind.contract, { workspace, thing })`, section 14).
Chord fingerprints and versions members and ticks together, so a kind has one version. `for`, `defaultTicks`, `makers`,
`workspaces`, `stacking`, `input` and `one` are the things layer's own data, read live from the kind its plugin
registered (changing them needs no version). Kind APIs take the kind (`useThing(NotesKind, ...)`,
`session.make(NotesKind, ...)`, `makeTick(NotesKind)`); Chord APIs take `NotesKind.contract`. The things layer reads a
kind's ticks, labels and gives from the contract (`ticksOf(NotesKind.contract)`), never from a copy.

**Permission or contribution.** Problem: some ticks guard something, others hand the party something, and both must be
given and withheld per party and workspace. Example: notes' Write lets a party add notes, Send lets it write to a
session's agents, Make and Manage people let it work on a workspace (permissions). Instructions' Use puts their text in
the agent's prompt, the coding tools' Bash puts a tool in its hands, a login's Use lets its models answer the agent
(contributions). Rule: both are ordinary ticks, handled the same way.

Rules:
- **Every thing has a `name`** from the things layer; renaming is the workspace's Rename (section 8). A seeded thing's
  name is data (people rename it), not a message.
- **A member no tick gives is there for everyone let in.** Forgetting to put a member under a tick is the author's
  mistake; the guide warns, the API doesn't guard.
- **Each kind gives people the tick that means something to them:**
  - a machine: Use ("may run my sessions and files here", everyone present by default), Edit (its config), and the
    agents' Work;
  - a login: Manage (sign in again, see its account), held by its maker and the owner unless given; removing a login is
    unlinking it (Link);
  - session defaults: Read and Edit;
  - a kind with nothing for people (coding tools, subagents): no people tick. Nobody is let in on it as a person, the
    owner included (no reference, Settings or state); Hide, Link and Manage ticks holders see its rows in the
    management listing, Manage ticks holders open its Who may table (section 14).
- **No Open tick.** A kind that wants a read-only level declares Read, as notes does.
- **No settings.** A setting is state plus a method behind a tick (`setOrder`); the Settings part (section 5) and tools
  (section 6) call that method.
- **Events** are fire-and-forget members, declared as a schema per event (`events: { voted: Vote }`): a tick gives one
  like any member (`gives: ["voted"]`), and one no tick gives reaches everyone let in. Nothing is stored; a caller not
  listening misses it. Serving one: section 4; listening: sections 5 and 6.
- **What `granted` holds.** A caller's `granted` (in `implement`, on a reference, on a held thing) is Chord's one set:
  the ticks granted, the ticks those give, and the members they give. So `granted.has("write")` and
  `granted.has("add")` both answer, and a tick that gives no member (the coding tools' Bash) is read the same way:
  `granted.has("bash")`.
- **A tick may give ticks.** `moderate: { gives: ["history", "export"] }` with `export` a tick of its own: granting
  Moderate grants Export too (Chord takes the closure; a cycle is refused at declaration). A ✕ withholds a tick on its
  own row, not what another given tick gives: with Moderate given, ✕ on Export leaves Export in effect, and the form
  notes "still given by Moderate".
- **Names are unique.** A name is one member or one tick, never both, over the kind's whole history (a tick is never
  named like a member ever declared, and the reverse), because one `granted` set holds both. Ticks are verbs; a
  method that would collide takes another name (skills' `readSkill`, polls' `castVote`, the workspace's `linkThing`,
  section 8).
- **Decide what each tick gives in version 1.** Whether a member is given by a tick or plain is fixed over a history:
  making a plain member given, or removing the last tick that gives one, starts a new history base, and tick rows
  written before it count for nothing (section 23).
- **Audience.** A tick may `give` only ticks whose `for` covers its own (a people tick no agents-only tick, a
  `for: "all"` tick only `"all"` ticks); the declaration refuses anything else. An agents-only tick never shows in a
  person's row, a people-only tick never goes to an agent; the store refuses such a grant.
- **The maker gets every tick that fits it,** as ordinary, editable tick rows (source: the maker): a person the ticks
  for people and all, an agent those for agents and all (fewer for a workspace, section 8). The owner gets every tick
  for people and all, as a route of its own.

---

## 4. A thing's server side: `thingServer` and the plugin's store

The plugin's **store object** (a `local` with empty params) owns its tables, declares named queries with schemas, and
does each write in its own transaction. `thingServer` serves the kind's object for one caller on top of it.

```ts
// notes/store.ts
export const NotesStore = local("notes.store", {
  version: 1,
  params: {},
  members: {
    notes: queries(StoredNote, { of: obj({ notebook: str(), order: NotesOrder }) }),
    orders: queries(obj({ order: NotesOrder }), { of: obj({ notebook: str() }) }),
    add: method(obj({ notebook: str(), text: NoteText, author: Caller }), str()),
    edit: method(obj({ notebook: str(), id: str(), text: NoteText, author: Caller })),
    remove: method(obj({ notebook: str(), id: str() })),
    setOrder: method(obj({ notebook: str(), order: NotesOrder })),
    clear: method(obj({ notebook: str() })),
  },
});

// notes/server.ts (shape)
thingServer(host, NotesKind, {
  implement: ({ thing, caller, self }) => {
    const store = self.get(NotesStore, {});
    const people = self.get(People, {});
    let loaded: NotesList | undefined;           // set by the `list` builder; `more` comes with it (both Read's)
    return {
      order: () => orderOf(self, store, thing),  // a builder: runs only for a caller granted `order`
      list: () => (loaded = notesList(self, store, people, thing)).value,
      more: (ctx) => loaded!.more(ctx),
      add: ({ text }, ctx) => store.add({ notebook: thing, text, author: caller }, ctx),
      ...
    };
  },
  making: async ({ thing, input, by }, ctx) => { ... },
  deleted: async (thing, ctx) => (await ctx.get(NotesStore, {})).clear({ notebook: thing }, ctx),
});
```

| Field | Gets | Does |
|---|---|---|
| `implement` | `{ thing, workspace, caller, granted, familyMember, config, writeConfig, self }` | one thing's members for one caller. `workspace`: where the caller holds it; `granted`: the ticks granted and the members they give (section 3); `familyMember`: a family's thing's member's server part bound to the thing, `undefined` while it isn't installed (and for a `defineThing` kind); `config`: the thing's config, live (`{}` for a `defineThing` kind); `writeConfig`: checks and stores a new one (section 7) |
| `making` | `{ thing, workspace, input, by, familyMember }`, `ctx` | before the commit that makes the thing: prepares its contents. `workspace`: where it is made (a workspace family member gets `{ workspace: the new id, parent }`, section 8). A throw makes nothing. May answer `{ view }` (its own default view) |
| `made` | the same (`input` the resolved input, section 8), `ctx` | after the commit, the family's then the family member's; waits while no plugin serves the kind with a member that reads the thing's declaration, or while the code registered can't read the stored input; a throw is tried again with backoff (1 s doubling to 60 s) until it succeeds; ends when the thing is removed |
| `deleted` | `thing`, `ctx` | after the thing went (section 22), also when a make was refused after `making` wrote; retried, safe to repeat |
| `workspaceGone` *(reference)* | `workspace`, `ctx` | clears what the kind kept per workspace; retried |
| `exported`, `imported` | section 17 | both or neither; to be decided |

- **Context last:** required arguments, then `ctx`, then optional ones; several values go in one object.
- **Members a tick gives are built only for granted callers.** Such a state member is a builder, run only if a
  granted tick gives it, so its reads are declared only then: a write-only caller opens no read.
- **A `listOf` member is followed only while watched,** with every read declared in its builder (`whileFollowed`,
  step 0). A member beside the list that reads the same sources (notes' `order`) is either an ordinary live member, as
  here, or marked `whileFollowed` so it sleeps with the list (decision 138): a notebook held but not shown reads only
  its order. `more` on an unwatched list does nothing and answers `null`; on a watched one it loads the next page.
- **`self.get` only in the factory.** A method uses a reference the factory declared, or `ctx.get`.
- **Hooks are idempotent; a failed make cleans up.** A make is two persisted jobs of the things store, each only when
  a part has the hook (section 23): `things.making` from a commit of its own before the first `making` until the make
  commits, and `things.made`, started in the make's commit with the new id, parent, kind, family member and its
  declaration, the non-secret resolved input and the source, its attempts and last error in the run's state. When
  `making` throws, or the commit is refused afterwards (the caller lost Make while `making` awaited, the parent or a
  workspace above it went, the kind's hooks or the family member's registration changed, even by a reload or by
  uninstall and reinstall under the same name), it runs the `deleted` of each part whose `making` started: family
  member's, then family's, keeping the family member and version even after an uninstall. A crash or a stop of the
  store during `making` runs the `deleted` of every part with a `making` hook (which of them started is unknown then),
  unless the make committed; a crash after the commit runs `made` again at the next start.
- **A pending make's input meets new code as stored.** `made` gets the input as `making` resolved it, and it runs only
  on code that reads it: the member's `resolved` schema (else its `input`; a `defineThing` kind's `input`) must accept
  the stored value. An upgrade that changed it leaves the make waiting, reported, until code that can read it is
  registered (a fix, or a rollback); there is no input adapter. Change `resolved` so it still accepts what pending
  makes stored (new fields optional).
- **Store writes need no gone check:** the things layer removes what a late write leaves (section 22). Background
  work only updates rows that still exist.
- **Shared connections stay shared** (a machine's host, a provider's catalog loop): in the plugin's store or a
  host-lifetime object, never per caller.
- **Refusals:** `invalid("args", text, { message })` or `forbidden(text, { message })`; the text for logs and agents,
  the message for people. A party that may not do something already lacks the method, so kinds rarely refuse
  themselves.
- **Calls naming another thing** (Files and Terminals name a machine) check the caller's ticks there with
  `givesTo(self, workspace, caller)` (live) or `things.answerOf(...)` (now). A stream that must end when the caller
  loses a tick holds `abortWhenLost(ref, member, controller, ctx)`.
- **Events** come from one source every caller's object shares, as main's canvas motion (`BoardMotion`) does: a
  `local` per thing declares the member with Chord's `event(Vote)`, its server object makes the source with
  `self.events<Vote>()` and emits with `.emit(value)`; each caller's object hands out that reference's member
  (`voted: shared.voted`), so admission still decides who gets it. A method that changes state emits after its write
  committed.

---

## 5. A thing's page side: `thingPage`

`thingPage` tells the page how to name, show and make things of a kind.

```tsx
// notes/web.tsx (shape)
export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: DescriptionIcon });   // the add dialog's heading
  thingPage(self, NotesKind, {
    title: messages.message("kindTitle"),
    Icon: DescriptionIcon,
    views: [{ view: "notes.notes", title: messages.message("view"), area: "main", View: NotesView }],
    Settings: NotesSettings,
  });
  self.contribute(Translations, messages.translations);
});

function NotesView({ ref }: ThingViewProps<typeof NotesKind>) {
  const read = withTicks(ref, "read");                         // undefined without Read
  const write = withTicks(ref, "write");                        // undefined without Write
  const list = useWatch(read?.list);
  const action = useAction();
  return <NoteList rows={list?.rows} onAdd={write && ((text) => action.run((ctx) => write.add({ text }, ctx)))} ... />;
}
```

| Field | Meaning |
|---|---|
| `title`, `Icon` | how the page names and shows the kind (never by its id); `Icon` is any React component |
| `views` | `{ view, title, area, View, route? }`; `area` `"main"` (beside the navigation) or `"page"` (whole page); `route` its piece of the address (section 21). The first is the default |
| `Settings` | its part in the thing's Settings view; optional |
| `Make` | its make step when the input needs a form (a sign-in): `MakeProps<Input>`, `{ workspace, familyMember: string, onReady(input: Input) }`, typed by `input` |

Views and parts get `ThingViewProps<K>`: `{ workspace, thing, ref, route }`, `ref` being the live reference as the
person, `route` the view's piece of the address (section 21; a view without `route` gets one with no segments). Person
and group views (`personView`, `groupView`) get `route` the same way. `thingPage` draws loading and denied itself, so a
view always has a held reference: nothing while it loads, the denial's message (`useErrorText`) when denied.
- **State is a watchable:** `useWatch(ref.order)` gives the value and re-renders on change; `useWatch(undefined)` is
  `undefined`, so a member a caller isn't granted can be watched without a branch. Outside React, a watchable's
  current value is `.value` (`ref.name.value` in a tool).
- **Narrow by tick, separately:** `withTicks(ref, "read", "write")` returns the reference typed with every member those
  ticks give if all are granted, else `undefined`; an unknown tick or a member's name is refused in the types, and a
  tick chosen at runtime (`withTicks(ref, selected)`, a union) guarantees only what every tick it may be gives.
  Narrowing Read and Write apart gives a write-only caller an add box and no list.
- **Ticks:** `ref.granted.has("send")` (a tick that gives no member is read this way; any granted tick is in `granted`).
- **Events:** `useEvents(ref.voted, ({ value, at }) => ...)` calls the latest listener for each event while the
  component is mounted; it re-renders nothing by itself, and an `undefined` member (not granted) does nothing.
- **One thing by id:** `useThing(Kind, workspace, thing)`, and `useWorkspace(workspace)` for a workspace, answer `{
  kind: "loading" } | { kind: "denied" } | { kind: "ready", ref }`, like the lists, so a tool card can tell "loading"
  from "you can't open this".
- **Calls:** `useAction().run((ctx) => write.add({ text }, ctx))` from an event handler, never during render. Every
  method takes `ctx`; `action.error` is the refusal's message as text.
- **Names:** `useNames()` gives `{ kind(name), thing(kind, name) }`; an agent author shows with
  `useAgentName(session)`, that session's name when the reader is present in that session, else "an agent" (the
  hidden-names rule, section 8): a hold of the session's `Workspace` while the component is mounted, shared on the wire
  with every other component holding it.
- **Times** show with `formatTime(at, options)`, in the reader's language (a message may take it, as notes'
  `written` does).
- **Texts from another plugin:** a plugin translates another's messages by contributing a catalog for that namespace,
  `self.contribute(Translations, [{ namespace: "notes", locale: "de", messages: { tickRead: "Lesen" } }])`; missing
  keys fall back to the first catalog.
- Persons, groups and preferences take views too (`personView`, `groupView`, `preferenceView`, section 16); tool cards
  come from `toolCard` (section 18).

---

## 6. A thing's harness part: `thingHarness`, behind code mode

A harness part gives the session's agent tools and prompt text for the things of its kind the agent holds.

```ts
// notes/worker.ts (tool functions in section 24)
export default defineFacet((_host, self) => {
  thingHarness(self, NotesKind, (things, session) => {
    const readable = things.filter((n) => n.granted.has("read"));
    const writable = things.filter((n) => n.granted.has("write"));
    return {
      namespace: { name: "notes", description: "Notebooks: lists of notes everyone here sees." },
      tools: [
        ...(things.length > 0 ? [notesList(things)] : []),
        ...(readable.length > 0 ? [notesRead(readable)] : []),
        ...(mayMake(session.makes, NotesKind) ? [notesCreate(session)] : []),
        ...(writable.length > 0 ? [notesWrite(writable)] : []),
      ],
    };
  });
});
```

- **Called with every held thing of the kind,** nearest last (by depth, then id), again whenever that list, a grant or
  `session.makes` changes, and also with none (the part checks for itself). A `HeldThing` is
  `{ thing, workspace, depth, familyMember, familyMemberPart, ref, granted }`; `familyMember` names the thing's family
  member, and `familyMemberPart` is that family member's worker part (`undefined` for a `defineThing` kind and while the
  member's plugin isn't installed on the worker, or the worker's is another declaration than the server's, or the
  server counts the thing as not installed: its config one the installed member can't read, section 7), resolved by
  the holding from the worker's registry (decision 171).
- **The agent thing is held like any kind:** the agent has `steer` on its own agent thing by default (section 9), so
  `session.things(AgentKind)` has it.
- **No tick, not held:** ✕ on every tick in the Agents row removes a thing from the list.
- **A grant is checked twice:** `HeldThing.granted` (as published) decides which tools to install; the reference
  decides at the call (`withTicks(ref, ...)` in `execute`), so a tick taken back after the offer refuses the call.
- **Tool names:** `<kind noun>_<verb>`, usually `_list`, `_read`, `_create`, `_write`; one tool with a tagged action for
  kinds with many actions (`terminal`, `subagent`). Tools take ids from `_list`, so descriptions stay fixed text.
- **Tasks are always installed,** with or without tools now: stored work survives a withhold.
- **Images are fitted before they are stored:** the harness installs Durable's `fit-images` in every conversation,
  after every part and `HarnessPlugins` extension, with the worker's one image processor (`WorkerRuntime.images`), so a
  tool result's image (a part's tool, code mode's, an always-installed hook's) is fitted to the conversation model's
  limits whichever tool returned it.
- **Events on the worker:** `await ref.voted.on(listener, ctx)` listens until `ctx` is aborted (a part's own
  `again`, or a tool waiting for a vote with a bound).

What a part may return (all optional):

| Field | Meaning |
|---|---|
| `namespace` | the part's code-mode namespace |
| `tools` | tools (`defineTool`), each with `direct?`, `scope?: "main"` *(reference)* |
| `prompt` | prompt sections (`PromptSection` or an array: Durable's `{ key, render }`, rendered at each request) |
| `gates` | approval gates (section 12, step 5) |
| `tasks` *(reference)* | Durable task definitions, always installed |
| `effect(h: HarnessEffects, ctx)` *(reference)* | runs once after install, before work resumes and before the part's new tasks are installed; `h` commits and reads, never submits or waits. Real use: moving a plugin's stored data once (the subagents plugin's stored subagents after its rename) |
| `again(refresh)` | follows live state that isn't a grant; `refresh` calls the part again; answers the stop. Real uses: an MCP server's tool list, a skills folder's files. Written with `againWhen` (below), never by hand |
| `env(location, ctx)` | the execution environment at a location (the machine family); the first installed kind that gives one wins, asked in order among the parts given when the lookup started |
| `providers` | model providers, one per thing, each registered under its thing's id, the id a `ModelChoice`'s `provider` names (the login family) |
| `ready(ctx)` | resolves once what it gives is complete (the session's models): called once per give, in a context that ends with the give, and shared by every resume and submit that waits for it, each waiting at most 10 s in all (`READY_MS`: a part that never gets ready can't stop the agent) |

`HarnessEffects` is Durable's `Pick<Harness, "commit" | "snapshot" | "inspect">` plus
`submission(id, ctx)` (a submission's `id`, `status` and `abort`: a queued one may be aborted) and
`agent(id: ConversationId, ctx): Promise<Agent | undefined>`; nothing that asks for progress (`wait`, `submit`).

`againWhen(watchables, decides)` (`/v1/worker`) builds `again`: it watches each watchable, calls `decides` on each
value, and calls `refresh` when one of those results changes (compared with `===`); it answers the stop. The skills part:
`again: againWhen(usable.map(({ ref }) => ref.skills), (skills) => skills.length > 0)`, so a set turning empty or
non-empty gives the part again, and an edited description doesn't.

A part that needs a session-scoped object (the login family's part needs `SessionModels { session }`, whose `catalog`
only the session's worker is granted) holds it with `session.hold(SessionModels, { session: session.session }, ctx)`,
passing its give's `ready` context or its `effect` context: a plain reference, held as the session's worker, released
when that context ends (a `ready` context with the give: the part given again, its kind gone, the holding withdrawn;
an `effect` context with the part function) or when the harness closes. Each part's hold is its own reference, and
Chord shares one wire hold among a host's references to one object, so two parts holding the same object cost one
hold. No part reaches the worker runtime itself. A tool that needs an object for one call uses the call scope instead:
`chord(async (ctx) => (await ctx.get(Contract, params)).method(...), context)` (`/v1/worker`) runs as the session's
worker, with the tool's `context` (Durable's), and releases every reference it took when it settles.

`session` (`HarnessSession`) is built once per session, outside any tool call; a tool's `ToolExecutionApi`
(`api.conversationId`, `api.taskId`, `api.models`) is the per-call side.

| Member | Meaning |
|---|---|
| `session`, `workspace` | the session's id, and the workspace the agent holds its things in (today the same id; don't rely on it) |
| `makes`, `make(Kind, { familyMember?, name, input, without? }, ctx)` | what the agent may make in the session, and making it (section 8). Answers `{ thing, held }`, `held` being the new `HeldThing`, once the thing is in the published held list. `makes` offers an agent only kinds it can hold (section 8), so there is no "made but not held" answer; a make is still refused for ordinary reasons (Make lost meanwhile, the parent gone, the input refused). A tool never waits for the held list itself; the make never asks to repeat a committed make. Both arrive with the holding ([ERNDL-1250 p4: The agent thing and SessionAgent](https://linear.app/earendil/issue/ERNDL-1250)), which wires `make` over `makeAsAgent` (`/v1/worker`, typed `AgentMake`), and notes' `notes_create` with them |
| `hold(Contract, params, ctx)` | a session-scoped object (`SessionModels`), held as the session's worker for as long as `ctx` lasts (above) |
| `request(args, api, ctx)` | ask people for a thing (section 13, step 5); the reply goes to the calling conversation |
| `things(Kind)` | the held things of another kind, `readonly HeldThing<Kind>[]`, as of the last published list (synchronous): the machine part reaches the session's agent thing with it |
| `location(conversation, ctx)` | where a conversation works; moving it and changing a model go through the agent thing (section 9) |

From step 5 the things layer's part gives every agent `thing_request` (section 13) in the namespace `things`.

### Code mode

Step 1 installs Durable's `createCodemodeExtension({ sandbox, models: false })` with its QuickJS sandbox (as
`apps/p2/plugins/codemode` does) in the session's top-level conversations and in subagents that may call tools.
`models: false`: no `models.*` catalog, classifier or image tools; models come only through the session's logins. The
sandbox opens on first use.

- **Kind tools are behind code mode by default:** Durable's `deferred: true` and `callers: ["tools"]`. The model finds
  them with `searchTools`, `describeTool`, `describeNamespace` and calls them from scripts
  (`await tools.notes_create({ name: "Plan" })`).
- **Each part is its own namespace** (`Extension.namespace`: `{ name, description, instructions? }`), listed in the
  `codemode` prompt section while the part is installed, also before it has tools.
- **`direct: true`** also offers a tool to the model (read, write, edit, bash, subagent); scripts may call it too.
  `createCodingTools()` answers Durable's tools as they are; the coding tools part keeps those its ticks grant and
  marks them `direct: true`.
- **Values for scripts:** kind tools declare `structuredOutputSchema` and return `structuredOutput`, so a script gets
  `{ id }` as a value; `output` stays the model's text.
- **Replay:** `_list` and `_read` set `replay: "safe"`; writes keep Durable's default `"unsafe"`.
- **`scope: "main"`** (top-level conversations only) holds for nested calls: a script in a subagent can't call a
  main-only tool.
- `defineTool` from `/v1/worker` is Durable's, typed with p4's `direct?` and `scope?`.

---

## 7. Families: one kind, many family members

Problem: a session needs "a machine", but machines differ (this device; later perhaps an SSH host from another plugin),
each with its own connection code, while the harness, Files and the Who may table shouldn't care which. Example: the
family `environments.machine` declares Use, Work and Edit once; the environments plugin contributes the family member
`environments.this-device` with its own `connect` (server) and `env` (worker). Rule: ticks, views, default ticks and
the harness part exist once, on the family, and consumers see only the family. Each family member brings a shared
declaration (data) and one part per host.

```ts
// environments/contract.ts: the family and what a family member supplies on each host
export type MachineServer = { connect(thing: string, ctx: Ctx): Promise<MachineHost> };
export type MachineWorker = { env(thing: string, location: Location, ctx: Context): Promise<ExecutionEnv> };
export type MachinePage = { title: MessageData; Icon: ComponentType; Make?: ComponentType<MakeProps<unknown>> };

export const MachineKind = defineThingFamily("environments.machine", {
  version: 1,
  makers: "people",
  state: { status: MachineStatus, config: unknown() },          // status: for everyone let in; config: the family member's readable part
  methods: { setConfig: method(obj({ config: unknown() })) },    // checked against the family member's config schema
  ticks: {
    use: { label: messages.message("tickUse"), for: "people" },   // gives no member: may run my sessions and files here
    work: { label: messages.message("tickWork"), for: "agents" }, // gives no member: the agents run commands there
    edit: { label: messages.message("tickEdit"), for: "people", gives: ["config", "setConfig"] },
  },
  defaultTicks: { everyone: ["use"], agents: ["work"] },
  one: { familyMember: "environments.this-device", name: "This device", input: {} },
  familyMembers: familyMemberParts<{ server: MachineServer; worker: MachineWorker; page: MachinePage }>(),
});

// a family member: data only; any plugin may contribute one with the same calls
export const ThisDevice = MachineKind.familyMember("environments.this-device", {
  version: 1,
  makers: "plugin",
  config: obj({}),
  input: obj({}),
});

// one call per member and host, collected into the facet's one contribution per shared registry
thingFamilyMemberServer(host, ThisDevice, { connect: (_config, thing, ctx) => localHost(thing, ctx) });   // server.ts
thingFamilyMemberHarness(self, ThisDevice, { env: (_thing, location, ctx) => localEnv(location, ctx) });  // worker.ts
thingFamilyMemberPage(self, ThisDevice, { title: messages.message("thisDevice"), Icon: ComputerIcon });    // web.tsx
```

- **The shared declaration** (`Family.familyMember(name, {...})`): name, version, `makers`, `config` schema, `input` (an
  object schema, `obj(...)`: the declaration refuses another, such as a union, whose `config` the reserved-field rule
  below couldn't pin), and `migrate(old, from)` (below); data only. A host's helper takes the member and its part on
  that host (decision 171), as `thingServer`, `thingPage` and `thingHarness` take a kind: `thingFamilyMemberServer(host,
  Member, part)` (`/v1/server`) takes `FamilyMemberPart<MachineServer, Config>`: the family's server functions with the
  stored config (typed by the schema, checked when written) as first argument, and the member's hooks (`making` gets its
  input typed); the family calls `connect(thing, ctx)` and the helper reads the config and hands it on.
  `thingFamilyMemberHarness(self, Member, part)` (`/v1/worker`) and `thingFamilyMemberPage(self, Member, part)`
  (`/v1/web`) take the family's interface as is: config stays on the server (a Work-only agent isn't granted it); the
  page's types `Make` by the family member's `input` (`MakeProps<Input>`), where the family's interface says
  `MakeProps<unknown>`. Called with a union of members (a loop over `[Desk, Room]`), a helper takes only a part every
  one of them takes. No part casts; no function crosses a host. A family's server functions answer a promise and take a
  context last (`connect(thing, ctx)`, `models(credential, ctx)`): the things layer reads the thing's config with that
  context at each call, so `defineThingFamily` refuses (in the types) a server interface of another shape. It binds them
  by name wherever the part defines them (an own property, a class's method, or a getter answering one, read at the
  call), with the part as `this`.
- **Three shared registries, one per host** (`things.family-members.server`, `.worker`, `.page`, decision 171), served
  by the things plugin: each a map by family, then family member name, each entry with its family, plugin and part. On
  the server each member's part is served by an object of its own (`<family>.<member>.member`, for the host's life, as
  `thingServer` serves a kind's), which contributes it; the worker and page helpers go through the facet's setup-scoped
  collector, so a facet contributes once per shared registry (Chord: one value per contributor per registry) with any
  number of calls. Either way a plugin may bring members of several families (an ssh plugin: a machine and a login
  family member). Reading is `familyMembersOf` (below).
- **One plugin serves a member name:** a second plugin serving a member of a name another plugin serves fails to load
  (its error names the member and the plugin serving it), and the first keeps working, as for a kind (section 3): no
  "first by plugin name wins" for members. The server decides what is installed: a family member is installed when the
  server's registry has it; its server part may be empty (`thingFamilyMemberServer(host, Project, {})`). A member whose
  make input brings no `config` while its config schema refuses `{}` (what its things would be made with) is reported
  and not installed.
- **A member's identity is its name, version and declaration** (as Chord matches a contract by name, version and
  fingerprint): the declaration's fingerprint, Chord's normal-form hash of its `config` schema, is recorded with each
  thing beside the version its config was written at (none for a member without a config, a workspace member, and a
  `defineThing` kind: nothing stored to read). Declarations of a name at one version with other config schemas are
  two members: one plugin's code edited in place, or another plugin installing the name once the first is gone. A thing
  written under the other declaration counts as not installed, as one written at a newer version does (below):
  unavailable, its row and config kept, never handed to code that reads its config otherwise. An equal declaration
  from another plugin is the same member and takes over its things unchanged (a plugin moved or renamed with the same
  code keeps them). So a
  member's config schema changes only with its version: changed in place, at the same version, it fails closed, every
  existing thing of it unavailable, writes included, until code with the old schema is back. Its make input is no
  part of it (an input changed in place keeps the things; a stale input is refused by the server's own check of it).
- **Pages and workers follow the server:** their registries keep every plugin's part of a member, and a host uses the
  part of the plugin the server installed the member from (plugin A bringing only a page part and plugin B a server and
  a page part make B's member, shown with B's look); a member the server lacks has no part there. Without a page part
  a family member gets a generic look; without a worker part it gives the agent nothing. A host uses that plugin's part
  only when it is of the server's declaration (the same version and fingerprint): in a rollout across hosts, code on a
  worker or page that is still another declaration's gives the worker no part and the page the generic look (no make
  step the server would refuse), until that host has the matching code. A worker part reaches its thing's member as
  `HeldThing.familyMemberPart`, which the holding resolves this way, per thing too: from the answer's `memberVersion`
  and `memberFingerprint`, none for a thing whose config the installed member can't read (the server counts it as not
  installed).
- **Listing a family's members:** on the server, `familyMembersOf(self, Kind)` (`self.registry` and `self.derive`, so in
  a factory) has three readers. `installed` is a live JSON watchable of the installed members' rows `{ familyMember,
  plugin, version, fingerprint, makers, defaultTicks? }`: what a consumer follows to start and stop its work per member
  (`self.on(members.installed, ...)`, a login's catalog loop). `get(familyMember)` and `all()` read the members as the
  registry has them at that call, rows with `part(thing)` too: a part is read at each use, never kept (Chord's rule for
  a registry's entries), so a reload of a member's plugin at the same version needs no notice (the next `get` reads the
  new part) and `installed` changes only when a member comes, goes or changes its data. `plugin` is the member's own
  (the server's winner), `defaultTicks` the member's own when it declares them (a workspace family member);
  `part(thing)` is the family's interface bound to one thing of that member (each call reads the thing's config; a thing
  of another member or kind is refused `invalid`, one whose member isn't installed now `unavailable`): what a family's
  code outside `implement` uses (the `MachineHosts` resolver). A member's code is reached only through a thing of it
  (`part(thing)`, `implement`'s `familyMember`): no row hands out its part unbound. `get(Member)`, by the member's
  token, finds the row only while the installed member is that family's member of the token's declaration (name, version
  and fingerprint: another version's, another family's, or another plugin's declared otherwise, finds none). On the
  page, `useFamilyMembers(Kind)` answers rows `{ familyMember, plugin, installed, version, makers, defaultTicks?,
  title?, Icon?, Make? }`: the server's members (`installed: true`) with the look and make step of the page part of
  their plugin, then any member only a page part names (`installed: false`: no make offers it). The add dialog groups
  the rows by plugin and previews a new thing's default ticks. No `.value` on a token, and a family's members are
  entries of a shared registry, not a registry of their own.
- **Config is stored by the things layer** with the thing, under its family member's name and the declaration it was
  written under (its version and fingerprint). A member's make input carries the thing's first config as its field
  `config`, which is the member's `config` schema itself and required (the declaration and its types refuse another);
  without that field the thing starts with `{}` (a present `config: null` is stored as `null` when the schema takes it).
  The first config is checked against the member's `config` schema before any `making` runs. `implement` gets `config`,
  a watchable of the stored config (opened at its first read: read it in `implement` or a builder as `args.config`,
  never by destructuring it, a rest pattern included, so a holder whose ticks build no config member opens no read; it
  shows the config through `migrate` while the member reads it, and as stored while the member isn't installed or can't
  read it), and `writeConfig(config, ctx)`: the store checks it in the write that stores it, against the member
  registered then (`unavailable` while the member isn't installed or can't read the stored config, which is never
  overwritten; `invalid` when the schema refuses it), and stores it under the member's declaration: the family's
  `setConfig` (under the people tick for it) calls that. A member's server functions get the config read at each call,
  typed. A worker part never gets it; how a remote machine's worker part reaches its connection (an SSH host's `env`) is
  open, designed with the ssh plugin ([ERNDL-731 pi-env and devices](https://linear.app/earendil/issue/ERNDL-731);
  section 25).
- **A member's config across versions:** the member's `migrate(old, from)` (pure, as a preference's, section 16)
  comes with its config's first change of meaning (never on version 1): a config written at an older version is read
  through it, and written back at the current version by the next `writeConfig`; without `migrate` an older config
  reads as it is. A config the installed code can't read fails closed: written at a newer version (a downgrade), or at
  its version under another declaration (above). The thing counts as not installed (`familyMember` undefined, its
  calls refused `unavailable`), reported where a holder's admission finds it, once per thing and declaration across
  holders (forgotten when the thing is deleted).
- **Hooks:** a family member's server part takes `thingServer`'s hooks (`making`, `made`, `deleted`, `workspaceGone`,
  `exported`, `imported`) plus what the family asks (`connect`). The family's hook runs first.
- **The family delegates** to the family member, calling `familyMember.connect(thing, ctx)`:
  `implement: ({ thing, familyMember }) => familyMember === undefined ? unavailable(thing) : ...`. `familyMember` is the
  member's server part bound to the thing, `undefined` while it isn't installed; a member installed or removed
  re-admits the holders of its things once (their objects rebuilt with it or without), a reload of its code nobody (the
  bound part calls the code registered at each call).
- **Make per family member:** `makeTick(MachineKind)` (`@make:environments.machine`) covers all;
  `makeTick(MachineKind, ThisDevice)` (`@make:environments.machine/environments.this-device`) only that one. A family
  member's `makers` caps it below the family's.
- **A removed family member's things stay,** shown unavailable, with their rows and their config and its version.
  `implement` still runs for their holders, with `familyMember: undefined` (the family shows its status); none of the
  member's code runs and no Make offers it. A deleted thing's `deleted` hooks wait whole (the member's and the
  family's), across restarts, and run, the member's first, once a member that reads the thing's declaration registers
  (its own, or a newer version: a downgrade's older code, or another plugin's declaration, never clears what this one
  made); so does pending `made` work. Its `workspaceGone` follows
  the rule for kinds: the hooks registered when a workspace goes run for it, so a member out then misses that workspace
  (its plugin's per-workspace data for it stays the plugin's). A family's `one` thing waits, unreported, for the member
  it names and is made once it registers; a failed make of it is reported once per registration of the kind (its hooks'
  contribution: a facet reloaded with the same declaration registers it anew) and of that member, and one that fails
  while either changed is made again with the new ones. Reinstalling restores the
  things.
- **A family member that needs ticks of its own** is its own kind.
- **No secrets in state, input or stored hook input.** A login family member's make input names a finished sign-in
  attempt (owner-bound, held by the server, as `providers/contract.ts` does); its `making` takes the credential from the
  attempt into the vault (section 15). `config` holds only the readable part, under the family's people tick for it (a
  machine's Edit, a login's Manage).
- **A `defineThing` kind** has one family member named as the kind (`notes.notes`): `makes` lists it, its things store
  it, nothing else shows it.

| Family | Family members | What a family member supplies |
|---|---|---|
| `providers.login` | one per pi-ai built-in provider, a compatible endpoint | server: sign-in, its catalog loop; worker: the provider's request code; page: sign-in form. Ticks: agents' Use (`authorize`), people's Manage (sign in again, account); removal is unlink |
| `environments.machine` | `environments.this-device` | server: `connect`; worker: `env`; page: title, icon |
| `secrets.vault` | `secrets.file` | server: `put`, `get` (section 15) |
| `things.workspace` | `things.pi`, `things.plain`, `sessions.session`, `coding.coding`, `coding.project`, a plugin's own | section 8 |

The login family's members, as decided (117 to 119, 124): the models moved to `SessionModels` (section 14), so the
login keeps its account and the request auth.

```ts
// providers/contract.ts
export const LoginKind = defineThingFamily("providers.login", {
  version: 1,
  makers: "people",                                               // never an agent: a credential is a person's decision
  state: { login: union([LoginInfo, nul()]) },                    // provider, providerName, method, status, models; for everyone let in
  methods: {
    authorize: method(obj({}), RequestAuth),                      // one model request's auth, refreshed on the server
    signInAgain: method(obj({ attempt: str() })),                 // a finished sign-in attempt replaces the credential
  },
  ticks: {
    use: { label: messages.message("tickUse"), for: "agents", gives: ["authorize"] },
    manage: { label: messages.message("tickManage"), for: "people", gives: ["signInAgain"] },
  },
  defaultTicks: { agents: ["use"] },                             // maker and owner hold Manage (section 3)
  familyMembers: familyMemberParts<{ server: LoginServer; worker: LoginWorker; page: LoginPage }>(),
});
// a family member's make input: obj({ attempt: str() }), a sign-in its maker finished (section 15)
```

`LoginServer` (sign-in, refresh, the catalog loop), `LoginWorker` (the provider's request code) and `LoginPage`
(title, icon, the sign-in form as `Make`) carry main's `providers.catalogs`, `providers.providers` and sign-in code;
their exact members are written with step 2. A sign-in attempt is the providers plugin's own (main's
`providers.sign-in` remote and `SignIns`).

**A login learns its provider from its attempt, not from a data field.** `FamilyMemberPart` passes the family's
functions and the config, nothing else, so `LoginServer` has no `provider` field and a family member has no
`familyMember.provider`. Each provider's family member registers its server part with a `making` that closes over its
provider: `thingFamilyMemberServer(host, OpenAI, { making: loginMaking("openai"), ... })`. That `making` calls the providers plugin's
`adopt({ attempt, thing })` (section 15), which answers `{ provider, credential }`, and refuses an attempt whose
`provider` differs from its own (a finished Anthropic sign-in handed to the OpenAI family member makes nothing).

---

## 8. Workspaces and their family members

All workspaces are one family, `things.workspace`, declared by the things layer, with one contract (`Workspace`) and
the same workspace ticks. A session, a project and the coding app differ only in their **family member**. A reference
is `self.get(Workspace, { workspace })` (`WorkspaceKind.contract === Workspace`), not the `{ workspace, thing }` form of
other kinds.

### Who is let in, and what the ticks give

Everyone present (put in, from above, through a group) is let in with zero workspace ticks: they see its info, its
views, the workspaces below they are present in, and the things there they are let in on. Workspace ticks give only:

| Tick | Gives (on `Workspace`) |
|---|---|
| **Make** (`@make:<kind>`, `@make:<kind>/<familyMember>`, `@make:*`) | entries in `makes`, and `makeThing` (through the contract's internal tick `make`, granted while `makes` is not empty; it is not stored and not shown in Who may, whose Make column stands for the `@make:` rows) |
| **Link** (`link`) | `linkThing`, `unlinkThing` (the last link deletes the thing; unlinking a workspace right below removes it), `moveThing` (below), `archiveThing({ thing, archived })` (archiving a workspace right below marks it archived) |
| **Hide** (`hide`) | `hideThing({ thing, shown })` for things from above, `setShowsThings` (the default for things from above: What is here's "show things from above" switch); hidden rows in lists |
| **Rename** (`rename`) | `renameThing({ thing, name })`, `setView({ thing, view })` (a thing's "Opens with" in its Settings view) for things linked here and workspaces right below |
| **Manage people** (`managePeople`) | `picker` *(reference)*, `invite`, `putIn`, `takeOut`, `hideParty`, `setShowsPeople`, `makeGroup` |
| **Manage ticks** (`manageTicks`) | `setTick` on the workspace and every thing here (on things from above: withhold only; the workspace's own ticks never come from above); the Who may table of things here it isn't let in on (section 14) |

- **`info` and `makes`** are for everyone present, `requestThing` for everyone present but guests (through the
  contract's internal tick `request`; a guest's reference lacks it, so a page checks `withTicks(ws, "request")`). `info`
  is `{ workspace, name, familyMember, parent: Origin | null, seeds, archived, app, showsThings, showsPeople }`: `seeds`
  below ("Seed things"); `archived` is `{ kind: "no" } | { kind: "here", at, by } | { kind: "above" }` (archived by its
  own mark, or below an archived workspace, which `above` never names; `by` under the people rules); `app` is the app
  view it inherits ("The inherited app", below); `showsThings` and `showsPeople` whether things and people from above
  show here by default (Hide's `setShowsThings`, Manage people's `setShowsPeople`).
- **Unlinking says what the person confirmed:** `unlinkThing({ thing, expect? })` answers
  `{ kind: "removed" | "deleted" }` to every caller. `expect` (`"remove"` or `"delete"`) is what a person was asked to
  confirm, compared in the commit: `"remove"` on what has meanwhile become the thing's last link is refused
  (`last_link`, and the page asks again with the Delete confirm); `"delete"` when another link appeared only removes
  this one. Without `expect` (an agent's tool, server code, a flat settings screen's "Use inherited", section 20) the
  unlink does what the Link row says. A page that asks "Delete" or "Remove from here" chooses by the management row's
  `onlyHere` (section 14).
- **Moving is one commit:** `moveThing({ thing, from, without? })`, on the destination's `Workspace`, given by its Link
  tick, removes the link at `from` with that link's grants and links the thing here with the kind's default ticks
  minus `without` (as `linkThing`). The commit checks Link at both ends, the caller let in on the thing at `from`, the
  thing not hidden on the way, not fixed, not linked here already, a `stacking: "nearest"` kind's one per workspace,
  and that it is no workspace (refused `invalid`: moving a workspace is still open, decision 79). The thing never
  passes through zero links, so no `deleted` hook runs; a refusal leaves it where it was. A kind with
  `workspaces: "many"` is offered Move here or Link here, a `"one"` kind just moves.
- **Method names differ from tick names** (section 3, "Names are unique"): the Link, Hide and Rename ticks are `link`,
  `hide`, `rename`; the methods they give are `linkThing`, `unlinkThing`, `hideThing`, `renameThing`; the internal ticks
  `make` and `request` give `makeThing` and `requestThing`.
- **Workspace ticks don't come down:** Manage people in Family gives nothing below it.
- **Management ticks go to named parties only:** Manage people and Manage ticks go to a person, a group or one named
  session's agent, never the Agents row, which would hand them to every session below, including those anyone with
  Make may start. The store refuses such a grant; a kind's or family member's `defaultTicks.agents` naming them is
  refused at declaration.
- **Link checks both ends:** Link here and where the thing comes from, and the thing not hidden at any workspace
  between.
- **Hidden rows** show only to Hide holders there, in every list.
- **Things and people come down** unless hidden. Below, a workspace adds its own where its ticks allow; what comes from
  above only gets less.

**Hidden names and `Origin`.** Problem: saying where a thing comes from can leak a workspace's name. Example: Kim, a
guest in one session below "Acme acquisition", sees a note "from Acme acquisition" and learns a deal exists. Rule: a
person never sees the name of a workspace they aren't present in; rows, `Origin` values, crumbs, party labels and
authors say "from above". An `Origin` is `here`, `above(workspace, name)` (reader present there) or `aboveUnnamed`.
Agents likewise: a session's agent shows by the session's name only to people present in that session, else as "an
agent". This guide calls it the **hidden-names rule** (decision 96). It hides names, not ids: an address or an
`info.app` may carry the id of a workspace above the reader, never its name (decision 175).

### `makes` and `make`

```ts
type Makes = readonly { kind: string; familyMembers: "all" | readonly string[] }[];

/** Whether `makes` offers Kind (and a family member, for a family). */
function mayMake(makes: Makes, Kind: ThingKind, familyMember?: FamilyMember): boolean;
```

`makes` is what the caller may make here: their exact `@make:<kind>/<familyMember>`, `@make:<kind>` and `@make:*`
ticks, minus what is withheld (a withheld family member under a wildcard drops only it), capped by the kind's and each
family member's `makers`, without workspace family members in a leaf, without family members that can't be made
(`things.pi`) or aren't installed, and without those whose `madeIn` doesn't list this workspace's family member. For an
agent, `makes` also holds only kinds that give agents at least one tick (a tick `for: "agents"` or `"all"`; decision
168): an agent never makes a thing it couldn't hold.

A make, on any host (below), accepts only a pair `makes` offers at its commit and checks the input against its schema on
the server; a caller over the wire is checked against `makes` before anything is written too. After `making` awaited,
the commit checks again: for a caller over the wire, the caller still present with Make; for every caller, the parent
and every workspace above it still there, the kind's hooks and the family member's registration the ones the make
started with (a reload, an uninstall or a reinstall of their plugin refuses it; another plugin's reload doesn't), and
the tree's rules (a leaf holds no workspaces, `madeIn`, one `stacking: "nearest"` thing per workspace). No part's
`making` starts once its registration changed. A thing just made has no tick rows yet, so no ✕ can apply to it: for an
agent, the ceiling above (only kinds that give agents a tick) already guarantees that it holds what it made. One shape
and answer on every host:

```ts
make(Kind, { familyMember?, name, input, without? }, ctx)   // familyMember: a family member's token; a defineThing kind has none
  → { thing }                                                 // the worker adds `held`, the new HeldThing (section 6)
```

| Host | Call |
|---|---|
| server | `makeThing(things, Kind, { familyMember?, workspace, name, input, by, seed?, fixed?, without? }, ctx)`, calling the local `Things.make` with names (a local contract takes data, not tokens). Trusted (section 10). With `seed` it answers `{ seed: "made" \| "existing", thing } \| { seed: "removed" } \| { seed: "waiting" }` |
| page | `makeIn(workspace, Kind, args, ctx)` from `useMakeIn()`, typed by the kind's input, for any workspace (the rail's "+" names the project); calls the wire method `Workspace.makeThing({ kind, familyMember?, name, input, without? })` |
| worker | `session.make(Kind, args, ctx)`, in the session (making elsewhere returns with coordinator agents) |

**`without` only subtracts defaults:** `{ everyone?: string[] | "all", agents?: string[] | "all" }` names default ticks
not to write for this link, in the same commit; `Workspace.linkThing({ thing, without? })` takes it too. A wire caller
never passes `by`, positive grants, `seed` or `fixed`.

### Archived workspaces

Archived is a property of any workspace below the root, held in its line: `archiveThing({ thing, archived })` on the
parent's `Workspace`, given by Link there, marks or clears a workspace right below (who and when; an unchanged mark
writes nothing; no confirm). It comes down: every workspace below a marked one is `above`, which never names the
workspace that holds the mark. It decides no access: nothing is re-admitted, no holder of a thing below is asked again;
the marked workspace is read again as after any write, and the `Workspace` holders at and below it get their new
`info.archived`. Lists fold by the own mark only (section 14). Server code reads it for many workspaces at once with
`Things.archivedOf({ workspaces })` (`[{ workspace, archived: "no" | "here" | "above" }]`): two keyed reads (the lines,
then their ancestors), never the access index; ids of no workspace, and workspaces below a removed one, are left out. A
session's archived is its workspace's (section 9).

### A workspace family member

```ts
// coding/contract.ts
export const Project = WorkspaceKind.familyMember("coding.project", {
  version: 1,
  leaf: false,
  makers: "people",
  madeIn: ["coding.coding"],
  input: obj({ folder: str(), machine: opt(str()), model: opt(ModelChoice) }),
  defaultTicks: {
    everyone: [makeTick(WorkspaceKind, SessionWorkspace), makeTick(NotesKind), "link", "hide", "rename"],
    agents: [makeTick(NotesKind)],
  },
  showsPeople: true,
  showsThings: true,
});
export const Coding = WorkspaceKind.familyMember("coding.coding", {
  version: 1, leaf: false, makers: "people", input: obj({}),
  app: "coding.app",                                   // its app view, as data: server and page read the same declaration
  defaultTicks: { everyone: [makeTick(WorkspaceKind, Project)] },
});

// coding/server.ts: both family members, one call each (collected into one contribution)
thingFamilyMemberServer(host, Coding, { made: seedCoding });
thingFamilyMemberServer(host, Project, {
  /** After the project's commit; retried until it succeeds. `workspace` is the new project, `parent` where it is. */
  made: async ({ workspace, input, by }, ctx) => {
    const things = await ctx.get(Things, {});
    const device = await ctx.get(OneThing, { kind: MachineKind.name });                // this device's machine
    const machine = input.machine ?? (await until(device.thing, (id) => id !== "", ctx));
    await makeThing(things, SessionDefaultsKind, { workspace, name: "Defaults", by, seed: "defaults",
      input: { defaults: { location: { machine, folder: input.folder }, model: input.model ?? null, shared: true, opensWith: null } } }, ctx);
    await makeThing(things, InstructionsKind, { workspace, name: "Project rules", by, seed: "rules", input: {} }, ctx);
  },
});

// coding/web.tsx: the component of Coding's app view; a project opens in it (section 20)
thingFamilyMemberPage(self, Coding, { title: messages.message("coding"), Icon: CodeIcon,
  views: [{ view: "coding.app", title: messages.message("app"), View: CodingView, shows: CodingWorkspaces }] });
thingFamilyMemberPage(self, Project, { title: messages.message("project"), Icon: FolderIcon, Make: ProjectMake, views: [] });
```

| Field | Meaning |
|---|---|
| `leaf` | `true`: holds things and people, never workspaces (a session) |
| `agent` | `true`: the workspace has a session's agents (the session family member); the things layer puts its named agent party (`{ kind: "agent", session: <its id> }`) into it in the make's commit |
| `makers` | `"anyone"`, `"people"`, `"plugin"` |
| `madeIn` | the parent family members it may be made in, as plain names (`"coding.coding"`, not tokens); a name not installed never matches. Without it, any non-leaf. Content kinds don't use it: they may be made in a leaf too |
| `input` | the make step's input |
| `resolved` | schema of the input `making` resolves (section 9), stored with the pending make and given to `made`; without it, `made` gets `input`. A member that declares it and gets no `input` from `making` is refused unless the input as given fits it; a resolution of `null` stays `null` |
| `defaultTicks` | the workspace and Make ticks the new workspace starts with, for `everyone` and `agents`, typed |
| `showsPeople`, `showsThings` | whether people and things from above show at first (`false`: hidden until switched on) |
| `app` | the id of its app view (`"coding.app"`), registered in its page part's `views`: the workspace is that app's workspace, and the workspaces below inherit the app ("The inherited app", below) |
| `making` (server) | before the commit; gets `{ workspace /* the new id */, parent, input, by, familyMember }`; may answer `{ input, requires, without, showsPeople, showsThings, view }` (below) |
| `made` (server) | after the commit: makes the seed things, retried until done; gets `{ workspace, parent, input, by, familyMember }` |
| `views` (page) | `{ view, title, View, route?, area?, nests?, shows? }`, each `View` given `FamilyMemberViewProps<R>` (`{ workspace, route }`, section 21). The first is its own view (the default); family-wide views are offered beside them (section 21). An entry `{ view: "things.admin" }` without `View` names a family-wide view as this family member's own (that is how Super Admin is Pi's). `route` declares the view's piece of the address; an app view declares none (its piece is the base's, section 21) and names its registry in `shows`, an `AppRegistry<E>` (section 20). `area`: `"main"` (default) or `"page"`, as for thing views (section 5) |

`making`'s answer is written in the make's commit: `input` (resolved), the switches `without`, `showsPeople`,
`showsThings`, `view`, and `requires`, rechecked after `making`'s await, any failure refusing the make:
`{ kind: "answer", workspace, thing, caller, tick? }` (`caller` a `Caller` or `"agents"`; without `tick`, any answer)
in the make's commit, `{ kind: "model", workspace, model }` (still offered there) just before it.

**The inherited app.** Problem: a session in a project in Coding has no view of its own, yet must open in the coding
app, and a guest of that one session may not learn Coding's name. Example: Kim, a guest of Deploy fix only, follows its
invite link; the page must know Deploy fix's app without reading Coding. Rule: the things layer computes
`info.app` from the access index (one walk up the stored path, in memory):
`{ view, familyMember, workspace, highest, between } | null`.
- `workspace` is the nearest workspace **at or above** this one (itself included) whose family member declares `app`;
  `view` is that id, `familyMember` its family member's name (the page finds the `View` with one keyed read). So a
  family member with an app of its own stops an outer app's inheritance for itself and everything below.
- `highest` is the highest workspace from `workspace` down to this one the caller is present in: what the app view
  gets as its `workspace` (section 20).
- `between` lists the family member names of the workspaces strictly between `workspace` and this one. The app
  applies only if its registry (`shows`) lists this family member and every one in `between`: a session inside a
  plain workspace inside Coding opens its own view, since the coding app doesn't show `things.plain`.
- Ids above aren't secret (the hidden-names rule hides names): Kim's `info.app` names Coding's id and `coding.app`,
  never Coding's name.

**The maker of a workspace** is put in and gets every workspace tick that fits them, and `@make:*` there. An agent
maker gets Make, Link, Hide and Rename, never Manage people or Manage ticks: those need an explicit grant.

**A private make is one commit:** `making` answers `without` and `showsPeople: false`, and the workspace, its
maker's rows and those switches are written together. `makeThing` takes `without` too, so a seed can be made without
its kind's `everyone` row in its own commit.

### Seed things

Problem: `made` is retried until it succeeds, so plain makes in it could duplicate things, and a seed people removed
must not come back on a retry. Example: a project's `made` makes Defaults, then crashes before Project rules; the retry
must find Defaults, not make another. Rule: seeds are made in `made` with `makeThing(..., { seed })`:
- **The seed key** (`seed: "defaults"`) is unique per workspace and kind, recorded with the make in one commit. A
  retry answers the existing thing; a removed seed stays removed (the key remembers it).
- **A seed of a kind not installed** is recorded and made when the kind registers (`{ seed: "waiting" }`).
- **The parent is checked at each seed's commit;** a workspace deleted while seeding cancels its pending seeds.
- **`info.seeds`:** `{ kind: "seeding" }` until `made` returned, then `{ kind: "ready", waiting: [kinds] }`. A `made`
  that keeps failing shows `{ kind: "failed", error, retrying: true }`, never a silent "Setting up".

**Fixed seeds** belong to their workspace for good. `fixed: true` (server code only): linked in this workspace only
(Link elsewhere refused), can't be unlinked, goes with the workspace, one per kind per workspace (checked in the
make's commit; a second fixed make answers the existing one). A session's agent thing is fixed; while it is missing
the session can't work.

**A kind's `one` thing is not a seed of Pi:** it is made in Pi when the kind registers (also for a plugin installed
later), found by its reserved key `@one` after renames, and, unlike a seed, made again if deleted. A family's `one`
names its family member (this device). Server code finds it with `OneThing { kind }` (`/v1/server`, as on main): its
`thing` is the id, `""` until it is made.

### The built-in workspace family members

| Family member | Leaf | Makes in `made` | Views |
|---|---|---|---|
| `things.pi` (the root, never made) | no | nothing (kinds make their `one` things) | Super Admin, named by id (`{ view: "things.admin" }`, section 21) |
| `things.plain` | no | nothing | none: the generic Settings view |
| `coding.coding` | no | session defaults, base instructions, coding tools, subagents, skills | the coding app (`app: "coding.app"`) |
| `coding.project` | no | session defaults (folder, model), project rules | none: it opens in the coding app |
| `sessions.session` | yes | the agent thing (fixed) | the transcript; below an app that shows it and every workspace between, the app |

---

## 9. Sessions and the agent thing

A session S is a workspace of family member `sessions.session`. Its agents live in its **agent thing** A
(`harness.agent`), a fixed seed (section 8), one per session.

**Why an agent thing.** Problem: people need per-session rights over the agents (read the transcripts, write to the
agents, stop a run), but agents are a party, not a thing, and a workspace's own ticks only manage it. Example: a robot
session's owner wants a switch "may talk to the robot" per person (`RobotTalkers`, section 11); that switch is Send on
the robot session's A. Rule: those rights are ticks on A. S keeps the session's data; A holds none and exposes S's
settings behind its ticks.

```ts
// harness/contract.ts
export const AgentKind = defineThing("harness.agent", {
  version: 1,
  makers: "plugin",
  workspaces: "one",
  state: {
    agents: arr(AgentInfo),          // main and subagents: conversation, name, model, location, run state
    model: ModelChoiceOrNull,        // new top-level conversations start with it
    location: LocationOrNull,        // and work there
    archived: bool(),
    settings: arr(obj({ conversation: ConversationKey, model: opt(ModelChoiceOrNull), location: opt(LocationOrNull) })),   // chosen per conversation
  },
  methods: {
    setModel: method(obj({ conversation: opt(ConversationKey), model: ModelChoiceOrNull })),
    moveLocation: method(obj({ conversation: opt(ConversationKey), location: LocationOrNull })),
    setArchived: method(obj({ archived: bool() })),
  },
  ticks: {
    read: { label: m("tickRead"), for: "all" },                                     // see the transcripts (gives no member)
    send: { label: m("tickSend"), for: "people" },                                  // write to the agents (gives no member)
    stop: { label: m("tickStop"), for: "people" },                                  // stop a run (gives no member)
    steer: { label: m("tickModelLocation"), for: "all", gives: ["setModel", "moveLocation"] },
    archive: { label: m("tickArchive"), for: "people", gives: ["setArchived"] },
  },
  defaultTicks: { everyone: ["read", "send"], agents: ["steer"], guests: ["read"] },   // agents choose models, move
});                                                  // no make input: A holds no data, S does
```

The agent thing's `archived`, `setArchived` and `archive` tick go with [ERNDL-1250 p4: The agent thing and
SessionAgent](https://linear.app/earendil/issue/ERNDL-1250) and [ERNDL-1264 p4: sessions reimplemented (session
defaults, SessionConfig, the sessions store)](https://linear.app/earendil/issue/ERNDL-1264): archived is the workspace's
(section 8).

```ts
// sessions/contract.ts: the session family member
/** Where a new session starts: a checked location, a folder of its own on this device's machine, or nowhere. */
export const StartLocation = union([
  obj({ kind: lit("at"), location: Location }),
  obj({ kind: lit("ownFolder"), machine: str() }),        // the machine resolved at the make, never looked up again
  obj({ kind: lit("nowhere") }),
]);

export const SessionWorkspace = WorkspaceKind.familyMember("sessions.session", {
  version: 1,
  leaf: true,
  agent: true,                                       // its own agent is present in it
  makers: "anyone",                                  // people, and a coordinator agent with the Make tick
  // What the form may set; a field left out comes from the nearest defaults. location null: a folder of its own.
  input: obj({ shared: opt(bool()), model: opt(ModelChoiceOrNull), location: opt(union([Location, nul()])), opensWith: opt(ViewOrNull) }),
  // What `making` resolves; the pending make stores it and `made` gets it.
  resolved: obj({ shared: bool(), model: ModelChoiceOrNull, location: StartLocation, opensWith: ViewOrNull }),
  defaultTicks: { agents: [MAKE_ANY] },             // capped by each kind's makers: the content kinds
});

// sessions/server.ts (shape)
thingFamilyMemberServer(host, SessionWorkspace, {
  making: async ({ workspace, parent, input, by }, ctx) => {
    const things = await ctx.get(Things, {});
    const sessionsStore = await ctx.get(SessionsStore, {});
    const resolved = { shared, model, location, opensWith };               // resolved as below, through `things`, as the server
    await sessionsStore.insert({ session: workspace, ...resolved }, ctx);   // S's row and worker folder, keyed by S
    return {
      input: resolved,
      requires: [{ kind: "answer", workspace: parent, thing: machine, caller: maker, tick: "use" /* "work" for an agent */ },
        { kind: "model", workspace: parent, model }],                      // each only when there is a machine, a model
      ...(shared ? {} : { showsPeople: false }),
      ...(opensWith === null ? {} : { view: opensWith }),
    };
  },
  made: async ({ workspace, input, by }, ctx) => makeThing(await ctx.get(Things, {}), AgentKind, { workspace, name: "Agent",
    by, fixed: true, seed: "agent", without: input.shared ? undefined : { everyone: ["read", "send"] }, input: {} }, ctx),
  deleted: async (workspace, ctx) => (await ctx.get(SessionsStore, {})).remove({ session: workspace }, ctx),   // also after a refused make; retried
});
```

How `making` resolves the input:
- **Each field the form left out comes from the nearest session defaults,** read as the server. A form's prefill is
  never trusted, and an explicit `null` never becomes "inherit".
- **A model** must be in the prospective catalog (`NewSessionModels`). `requires` rechecks it just before the make's
  commit, and the maker's Use (a person) or Work (an agent) on the start machine in the commit.
- **A private session** (`shared: false`) hides people from above, and its agent thing is made without Everyone's Read
  and Send.
- **The start location** follows **R41**: where a new session starts, either an explicit location, a permitted preset,
  an own folder on a usable machine, or nowhere (`startLocation`, main's cases from `sessions/session.ts:startsAt`).
  "May use" (usable) is the machine rule (section 14), checked in the parent.

| Asked | Starts |
|---|---|
| a location | `at` it, if the maker may use its machine; else the make is refused |
| `null` | `ownFolder` on this device's machine, if the maker may use it; else `nowhere` |
| left out; the defaults name a location with a folder, on a machine that still exists and the maker may use | `at` it (a permitted preset) |
| left out, otherwise (no preset, its folder empty, or not usable) | `ownFolder` on this device's machine, if the maker may use it; else `nowhere` |
| server code making it (a plugin) | the given location as it is; else the preset if its machine still exists; else `ownFolder` |

### Agents, ids and data

- **The agents** are the main agent and its subagents, each with its own conversation (transcript), model and location.
  The party "this session's agent" (`{ kind: "agent", session: S }`) stands for all of them. The things layer puts it
  into every workspace whose family member declares `agent: true`, in the make's commit, so it holds S's providers,
  tools and machines from the start. Agent presence is stored in two cases only: the session's own agent in its session
  (`agent: true`), and a session's agent that Manage people puts into another workspace (a coordinator). Otherwise
  presence is stored for persons and groups put in (decision 110).
- **One id, the session's:** parties, authors, the worker principal (`worker:<S>`), the data folder and the worker's
  address (`Session({ id: S })`) carry S. A is found by `(S, AgentKind)`.
- **S owns the session's data.** Its family member's hooks, keyed by S, insert the session row and allocate the worker
  folder (`making`) and remove both (`deleted`, also after a refused make). A only reads and writes them; undoing a
  losing agent-thing seed never removes a surviving S's data.
- **The session's own agent always runs its conversations.** Its ticks on A only gate the methods: with `steer`, it may
  switch its model or move itself, through the same methods and checks.
- **Subagents stay their own kind** (`subagents.subagents`). Its Use gives the `subagent` tool, so subagents can be
  switched on for a whole workspace from above; it configures a subagent's tool list only. Messages already queued
  for a subagent are delivered whatever happens to the subagents thing (withheld, hidden, unlinked); losing Use only
  stops offering the tool.
- **Inviting into a session** is Manage people, as for any workspace. Members count as "everyone here" (Read and Send
  by default). A guest gets the share's guest grant (A's `guests` default, Read), capped per tick: a guest has a
  tick only if Everyone here has it. A withholding still applies.

### A is served on the server

Problem: the rail and session headers read every session's model and run state; if that woke workers, opening the
coding app would start dozens. Rule: the harness plugin serves A on the server with `thingServer`. Its state comes from
the sessions plugin's `SessionConfig` (`/v1/server`); its ticks are checked there, for people and agents alike.
Reading A never starts the worker.

```ts
// harness/server.ts: A's state is given by no tick, so the factory returns watchables, not builders
implement: ({ workspace, caller, self }) => {
  const config = self.get(SessionConfig, {});
  const row = self.liveQuery(config.rows.of, { session: workspace }, { first: 1 });   // A's one workspace is S
  return {
    model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),   // settings, location, archived likewise; agents: config.agents.of, first 200
    setModel: (args, ctx) => config.setModel({ session: workspace, ...args, caller }, ctx),   // moveLocation, setArchived likewise
  };
},
```

- **`SessionConfig`** is the sessions plugin's narrow promise to the harness: named queries `rows.of` and `agents.of`,
  writes `setModel`, `moveLocation`, `setArchived`. The sessions store stays private.
- **Desired and observed stay apart.** `settings`, `model`, `location`, `archived` are what people and agents chose,
  on the server. `agents` is what the worker reported (run states, the model each conversation actually used). A
  report never writes a setting; the worker follows the settings.
- **Reports** carry run states, every conversation id (all of them, not the 20 the rail shows), each top-level
  conversation's newest answer and its newest message's time:
  `SessionFacts.report({ generation, seq, run, agents, conversations, answers, lastMessage })`, sent also when only a
  message arrived. `generation` is the incarnation id the server's runner gave the worker at start. The server accepts
  a report only from a newer incarnation, or the same one with a higher `seq`. The rail's `lastActivity` is
  `lastMessage`, never the time a report arrived.
- **Conversations:** `MAIN_CONVERSATION` is known from the start. A new conversation can be configured once the worker
  reported it, which `spawn` does before it returns.
- **Conversation keys:** the agent thing, `SessionConfig` and `SessionRows` name a conversation by its
  `ConversationKey` (`str({ max: 20, pattern: "^[1-9][0-9]*$" })`, as on main): Durable's `ConversationId` as decimal
  text, its one spelling. `conversationKey(id)` (`/v1`) turns one into the other (`location_move`:
  `conversationKey(api.conversationId)`); `MAIN_CONVERSATION` is `conversationKey(ROOT_CONVERSATION_ID)`.
- **Archived** stops sends and resumes in every conversation and stops the worker; stored work stays. Restoring writes
  the row on the server; the worker starts with the next send or wake.

### Models and locations: one writer

- **Every explicit choice goes through A's `setModel` or `moveLocation`,** spawn included. Agents get `steer` on their
  own A by default, so choosing a subagent's model and moving a conversation (where Work allows) work as on main.
  There is no worker-side config write.
- **Scope:** with `conversation`, that conversation (it wins over the default; `location: null` undoes a move, so it
  follows its owner again); without, the session's default for new top-level conversations. A new top-level
  conversation is made with the default as it is then, so a changed default reaches the conversations made after it
  (and a main conversation that has no model yet), never one that has a model; nothing is resolved at a submit.
- **Spawn with an explicit model** creates the conversation, reports its id, and commits `A.setModel` for it before its
  first message is dispatched. A refused or interrupted setup refuses the whole spawn, so a subagent never starts on
  the inherited model.
- **The worker follows the choices** through the sessions plugin's `SessionSettings` (base-internal, section 19,
  contributed from `SessionFacts`' row): it makes each conversation's agent in Durable match them with Durable's
  `configure`, which applies from the conversation's next request, also in a run under way. A model is written only
  once the session's providers offer it (Durable ends a run whose model it doesn't know with `no_model`; it doesn't
  wait), and until then the conversation keeps the model it has. A conversation's own compaction is written as chosen:
  `null` clears it (back to the run settings), an absent one leaves the agent's (a subagent keeps the one it
  inherited). A conversation with its own entry follows it: change it through A, as a change made in Durable directly
  is overwritten. A submit or a resume configures nothing; each waits, as for the holding, until the worker has applied
  the current settings.
- **Checks:** A's admission gives the method (`steer`, `archive`). `SessionConfig` checks the rest: a model the
  session's logins offer (`SessionModels`); a conversation of S; for a move, the machine rule (section 14) for the
  caller, and Work there for S's agents. A coordinator moving another session's agent needs its own `steer` on that A
  and that session's agents' Work.

### Reaching the worker

- **`SessionAgent { session, caller }`** (flat params, a server projection) resolves S → A: it finds S's fixed agent
  thing, checks that S is a `sessions.session` and A an `AgentKind`, and follows `caller`'s answer on A. The route to
  the worker, the worker's method-by-method checks and the admission of `SessionModels { session }` use it. Neither it
  nor a restore wakes the worker. The worker's own catalog and waker paths need no tick on A and stay separate.
- **`caller` never comes from input.** Trusted admission code fills it from the principal of the hold being decided
  (the person behind a Transcript call, the page caller at the route). The server enforces main's asking rule
  (`things/answer.ts:mayAsk`): a person asks only about themselves, worker S only about subjects in S, the server about
  the routed subject.
- **The worker's objects stay on the worker,** as on main: `Transcript { session, conversation }` and the conversation
  objects check their caller's ticks on A (`read`, `send`, `stop`) through `SessionAgent`, method by method (Send works
  without Read when given apart). The worker follows its settings through the sessions plugin's `SessionSettings`,
  contributed from `SessionFacts`, its own session row (above).
- **Routes are checked before any wake:** a page caller needs an answer on A, so a visitor who sees only S's shell
  can't wake an archived worker. The server's own paths (the waker, inbox deliveries) are separate. A route from one
  session's worker to another's is refused.
- **The rail never starts a worker:** it reads `SessionRows` (section 20).

---

## 10. People: persons, groups, invites

People change persons, groups and presence on the page, as themselves, through `Workspace` and `Group`; the checks are
the things layer's. The server-side writes behind them (`People.makePerson`, `makeGroup`, `addToGroup`,
`removeFromGroup`, `Things.putIn`, `takeOut`, `hideParty`, `invite`, `setTick`, `setTicks`) are internal to the
things plugin: no other plugin writes people. Server code of other plugins reads names through `People`'s named query
`persons.ofIds({ persons }) → { person, name }` (notes' authors).

```tsx
// page, as the person: Who is here's Invite button (Manage people in Family)
const held = useWorkspace(family);                                    // loading | denied | ready { ref }
const ws = held.kind === "ready" ? held.ref : undefined;
const manage = ws && withTicks(ws, "managePeople");                  // absent without Manage people
action.run(async (ctx) => setUrl((await manage.invite({ name: "Kim", role: "guest" }, ctx)).url));

// a group's page: members, and changes for whoever passes the manager check
const group = useGroup(kids);                  // Reference<Group> | undefined: info { group, name, managedBy }, members listOf({ person, name, source })
const change = group && withTicks(group, "change");
action.run((ctx) => change.addMember({ person: leo }, ctx));
```

- **`Workspace.invite({ name, role, uses?, expires?, group? })`** answers `{ url }`; `role` is `"member"` or
  `"guest"`. Making a group is `Workspace.makeGroup({ name })` (Manage people), managed by that workspace.
- **`Group`** has `info` (`{ group, name, managedBy }`), `members` (a list of `{ person, name, source }`, one row per source
  that put the person in, a page at a time) for those who may see them, and `addMember({ person })`,
  `removeMember({ person })` (the tick `change`) for its manager. No group removal in this rework, as on main: a group
  goes with its manager (a workspace-managed group with its workspace). Its admission follows the access index's group
  view (`GroupAccess`): `change` for its manager, `see` for a member, an owner or one it is present for (looked for
  only where the group's lines and the caller's meet, the deeper of each pair on one path), else nothing, live as
  people are put in and taken out, while the group's row exists; `info` is that row as the admission read it
  (a group's name and manager never change), so a group removed while held denies its holders and fails nothing.
- **Groups** are managed by `people` (the owners), a workspace, a share, a sign-in provider or a plugin. One manager
  check decides every change of members, direct or through an invite: for a workspace-managed group, Manage people in
  that managing workspace (a person, or a setup agent holding it), not where the group is merely used; for a
  people-managed group, the owners (until manager edits are designed, decision 178); a sign-in provider's group
  changes only through the provider (company groups from SAML or Radius, built with [ERNDL-706 Sign-in and
  identity](https://linear.app/earendil/issue/ERNDL-706)). Workspace managers change members only, not the group's
  name, managers or existence.
- **Sources, and what a cleanup takes back** (decision 182): every row a write puts records its source. What a person or
  a session's agent does for others by hand (a put-in, a member added, a group made here, a tick cell) is `manual`, no
  one's to take back: removing a person (with [ERNDL-706 Sign-in and
  identity](https://linear.app/earendil/issue/ERNDL-706)) removes only what names them, never the kids they put into
  Family, and deleting a session never takes out the people its setup agent put in. An automated source (a thing such as
  a share, a sign-in provider, a plugin) is cleaned up when it goes, in its own commit (`deleteEverythingFrom`, typed to
  automated sources only): the rows it wrote, the groups it manages with all naming them, and the persons it made whom
  no one else gave anything (a put-in, a membership in another group, a tick naming them; a row by hand counts, whoever
  did it: `manual` records no doer); what such a person made, and the rows they wrote as their own (a maker's), keep no
  one (a share's guest who wrote a note goes with the share; the note stays, `madeBy` as history).
- **A workspace-managed group stays in its subtree:** it may be put in and given ticks only there. The things store
  enforces this in the put and grant writes (`setTicks` included), not only in the picker.
- **Invites** are per workspace, `role` `"member"` or `"guest"`, one use or several, with an expiry, optionally joining
  a group. Creating and redeeming both check that the inviter holds Manage people in the invite's workspace, the
  manager check for a group, and that a workspace-managed group's subtree holds the invite's workspace.
- **What people see of people** (picker, Who is here, `WhoMay`, group members) is checked on the server before search,
  sort and serialization: the picker offers parties by the caller's presence; guests see no other members of a
  workspace and no group's members; a group's members show to its managers and to members present where it is put in.
- **Agents manage no people** unless given Manage people. A setup agent holding Manage people or Manage ticks uses
  them directly, without approval, through the things layer's tools `people_manage` and `ticks_set` (footgun in
  section 11).
- **Signing in:** the owner link signs in the machine's owner; an invite link makes a person (or adds a signed-in one)
  and signs them in. A person sees and ends their own sign-ins on `/me` (`SignIns`: `revoke({ person, id })`).
- **The sign-in plugin** (`plugins/sign-in`) brings the server's sign-ins. `SignIns` keeps one row per sign-in (its
  secret's hash, provider and subject, label, kind, the person), read by key for each request in the transaction that
  writes its last use (at most once a minute; nothing of the table is kept in memory): a page sends its token as its
  link's second subprotocol (`["p4", "p4.token.<token>"]`, the server answers the first), HTTP as a bearer token, and
  a navigation that carries no header (a download, a terminal attach) a single-use URL token
  (`urlToken({ signIn, path })`, valid 60 s, only for that path, asked by the server code serving that person); no
  cookie is ever set. `issue({ person: { id, name }, provider, subject, label, kind })` makes one. The page keeps
  its token in `localStorage` (origin-scoped) and shows itself signed out once `/_p4/signed-in` refuses it, forgetting
  the token only while it is still the one kept (another tab may have kept a new one). `rows.ofPerson` lists a
  person's sign-ins by when they were made, then by id. A sign-in unused for 400 days ends: at its next use, or by the
  plugin's idle routine, which follows the earliest sign-in (a live query of its index) and ends those due with their
  links closed, at once when the plugin starts (a reload keeps the base's links) and then while the server runs (one
  wait at a time: until there is a sign-in, then a timer until its end). The person principal carries its
  sign-in (`signIn`), so the base records each link under it before any hook sees it, and a revoke (`revoke`,
  `revokeOf`, a source's cleanup through `SignOuts`) closes exactly that sign-in's links; the plugin's link
  check judges a link by the token it carries, so a reload of the plugin between a link's authentication and its open
  changes nothing. Every host keys principals by `callerKey`, so one person is one caller on every device.
  `SignInFlow` is what a provider calls once someone proved who they are: `complete({ provider, subject, name, makes,
  groups?, label, kind })` maps the identity to its person (making one for a new subject when `makes` is `"person"`),
  replaces the provider's groups of that person, and issues a sign-in, ended again when a removal took the person
  meanwhile; `identify` maps an identity to a person the provider knows (the owner's), `revokeIdentity` ends its
  sign-ins. `SignInProviders` holds one value per provider (its name, title and routes), served under
  `/_p4/sign-in/<name>/`, public. The `owner` provider is built in: `p4` asks the server for a one-time owner link (10
  minutes, a fresh one drops the previous) over the data directory's socket, which any process of the owner's OS user
  may ask (a stated non-goal: Pi trusts that user); the link's page posts the fragment's token, which never reaches a
  server log.

---

## 11. Ticks: who may

How ticks are given and withheld per party, what a cell of the Who may table means, and the forms built on it.

### Parties

| Party | Who | Put in or out? |
|---|---|---|
| Everyone here | every person who counts as here (put in, from above, through a group); never an agent, never an outside guest | fixed row |
| Agents | the agents of every session here and below | fixed row |
| Person | one person | yes; hidden by a switch |
| Group | its members | yes; hidden by a switch |
| A session's agent | one session's agents | yes (a coordinator put into a workspace); labelled under the hidden-names rule |

A share's guests get the share's guest grant, as one row for its guest group, never through Everyone here. It is capped
per tick: a guest has a tick only if Everyone here has it.

### Cells

Per thing, party and tick, written in a workspace, a cell is **none**, **given** or **withheld**, stored as one row per
tick and source (decision 112) and shown together.

| Cell shows | Means |
|---|---|
| ✓ | given here |
| ✕ | withheld here |
| greyed ✓ | none here; another route gives it (the form names it: "Everyone here", "given by Moderate") |
| empty | none here; no route gives it |

- **None adds up the other routes:** Everyone here, the person's groups, rows above (things linked above), being the
  maker, being an owner, other ticks that give this tick.
- **✕ on a person's own row withholds the tick by every route** for that person, here and below, the owner route
  included (a tick another given tick gives stays in effect, with its note, section 3).
- **Except the owner's Manage ticks:** they can't be withheld. The cell shows locked, a withholding write is refused,
  admission always answers it, so an owner can clear any ✕, their own included.
- **✕ on the Agents row vetoes every agent route** here and below, named session-agent rows and agent makers included.
- **✕ on Everyone or a group** takes away only that route.
- **Below the link** (thing linked above) only withholding is allowed.
- **A click cycles** none → given → withheld → none (below the link: none ↔ withheld). The server computes each cell's
  look, effective value and the values a click may write; a value that can't take effect (a ✓ under a veto from above)
  isn't offered. A local ✓ made ineffective by a veto draws ✓ with "withheld for agents" (or "for Leo").
- **Management ticks go to named parties only** (section 8).

Two footguns, both documented in `thing-practices.md`:
- **"Leo off"** (✕ on every tick) covers the ticks that exist; a tick a later plugin version adds, given to Everyone,
  reaches Leo.
- **Send to a managing agent.** A setup agent's management calls go straight through, so whoever may Send to its
  session can have it use its management ticks. A setup session should be private. The server computes a warning,
  never a gate, naming no workspace the viewer isn't present in: when someone gives Send on a session whose agent holds
  a management tick anywhere ("this session's agent can manage people and ticks; Send lets them ask it to"), and when
  someone gives a management tick to an agent whose session others may Send to.

### Keeping someone out

| Goal | How |
|---|---|
| Leo off one thing | ✕ on every tick in Leo's row |
| Leo out of a workspace | Manage people: take him out if put in here; hide him if he comes from above or through a group |
| all agents off a thing | ✕ on every tick in the Agents row (every session below, every agent route) |
| one session's agent off a thing | in that session, a row for its agent, ✕ |
| a thing gone from one session for everyone | Hide it in that session |

### The forms, three layers

1. **Data and write:** `WhoMay { workspace, thing }` (live, per party: label, cells),
   `Workspace.setTick({ thing, party, tick, value })`. `value` is `"none" | "given" | "withheld"`. `thing` may be the
   workspace itself: its own ticks (Make, Link, Manage people, ...) are set the same way. A row for a party not shown
   yet (a person, a group, one session's agent) is added by setting a tick for it; the form offers parties through the
   picker.
2. **Headless:** `useWhoMay(workspace, thing, { ticks?, parties? })` answers `{ kind: "loading" }`,
   `{ kind: "denied" }` or `{ kind: "ready", ticks, lines, set, toggle }`. A line is `{ party, label, cells }`; a cell
   `{ local, effective, look, next, canTurn: { on, off }, reason? }`. `local` is the cell's own value; `look` is
   `"given" | "withheld" | "inherited" | "empty" | "locked"` (✓, ✕, greyed ✓, empty, the owner's Manage ticks); `next`
   lists the values a click may write, in the cycle's order (none → given → withheld); `reason` says why a change
   isn't offered.
3. **Components:** `<ShareAndTicks workspace thing layout="table" | "cards" | "compact" ticks? parties? />`, the Who may
   table in the Share modal.

Writes:
- `setTick` / `set(party, tick, value, ctx)`: the one local cell (this workspace, party, tick; manual source); other
  sources' rows stay.
- `toggle(party, tick, on, ctx)`: the local cell, set so the effective value becomes `on`. Off withholds when another
  route gives the tick, else clears; on gives, or clears a local ✕ when another route gives it. Only where `canTurn`
  allows.

```tsx
// the robot's own form: one switch per person, "may talk to the robot" = Send on its agent thing
function RobotTalkers({ robot, agent }: { robot: string; agent: string }) {
  const form = useWhoMay(robot, agent, { ticks: ["send"], parties: ["person"] });
  const action = useAction();
  if (form.kind !== "ready") return null;
  return form.lines.map((line) => {
    const cell = line.cells.get("send")!;
    return <Switch key={partyKey(line.party)} label={line.label} checked={cell.effective} hint={cell.reason}
      disabled={cell.effective ? !cell.canTurn.off : !cell.canTurn.on}
      onCheckedChange={(on) => action.run((ctx) => form.toggle(line.party, "send", on, ctx))} />;
  });
}
```

Server code of other plugins reads, never writes: `things.answerOf({ workspace, thing, caller }, ctx)`. The server
writes (`setTick`, `setTicks`, which replaces every row of one source, all or none) are the things plugin's own.

---

## 12. Approvals: gates before a tool runs

An approval holds one agent tool call until a person answers yes or no. Built in step 5.

**Approvals vs requests.** An approval holds back a call the agent wants to make: "Run `rm -rf build`?" waits for a
yes from someone with Send. A request (section 13) asks a person to make a thing the agent can't, such as an OAuth
login, and the agent carries on at once. In both, the caller never picks where the answer goes: it is derived from the
call or the ask.

```ts
// a part declares which calls need a person's yes (an example rule: which calls the coding tools gate is the tools
// plugin's choice, open in ERNDL-1281); the harness does the rest
gates: [{
  rule: "bash", version: 1,
  tools: ["bash"],
  needs: (call) => ({ why: `Run ${String(call.arguments.command)}` }),   // undefined: no approval
}]
```

1. **At the gate:** one dispatcher hook (a `HarnessPlugins` extension), always selected in every conversation of the
   session, runs after every other `beforeTool` hook. It takes the arguments as Durable will validate them after the
   last hook (same validation) and asks the rule. For a yes-needed call it creates an approval record through the
   worker's trusted path: session, the tool task's id (`HookApi.taskId`), the signal (`ApprovalAnswer`, token
   `harness.approval`, its version, key: the record's id), rule and version, normalized arguments, the workspace the
   call acts on, `why`. One active record per task and rule.
2. **The call parks** (`sleep` on that signal) and holds no invocation; a script's nested call too (for the script,
   see code mode below).
3. **The inbox** shows the record to the people who may answer: holders of Send on the session's agent thing. The
   session is labelled under the hidden-names rule (`useAgentName`).
4. **The answer goes to that worker:** the server records it with the responder's identity, holds the worker's
   `SessionInbox` (on `Session({ id: S })`, admitted for the server only) and calls `deliver({ approval })`; the worker
   calls `harness.signal(task, ApprovalAnswer, key, { ok, why })`. `duplicate` counts as delivered; `closed` or
   `not_found` (Stop, task ended) closes the record. A worker that is down gets it when it starts.
5. **On wake** the dispatcher checks the answer against the call as it stands. Other arguments, another rule version or
   a responder who lost the right supersede the record, and a new one (new id and key) is raised. A yes passes; a no
   blocks with `why`. Open records count even when the declaring part is gone: the call is blocked with "the approval
   rule is not installed", never run unapproved. Stop closes the record.

- **Answer type:** `{ ok: boolean; why?: string }`.
- **Gates apply everywhere** in the session: top-level conversations, subagents, nested calls.
- **"Waiting for approval"** (`RunState.waiting`, section 20) comes from the record, not Durable's sleeping slot.
- **Code mode:** a direct gated call sleeps durably. A script awaiting a parked nested call holds its own invocation:
  the worker may be killed and replays the script to the waiting call, but doesn't go idle by itself while it waits
  (earendil-works/pi#12026 item 1; #11981 closed, the work still open).
- **Not `terminate`:** it ends a run only when every call of the round asks for it, and code mode drops it.
- **Gates are for specific tool calls only.** Manage people and Manage ticks calls aren't gated: an agent holding those
  ticks uses them directly, through `people_manage` and `ticks_set` (namespace `things`) or any tool calling
  `Workspace`. Who may Send to it decides who can ask it to (section 11).
- **OPEN (Armin, [ERNDL-707 Inbox (questions, approvals, notices)](https://linear.app/earendil/issue/ERNDL-707)):** how
  approval items look in the inbox and whether they take claims (section 13).

---

## 13. Requests: "make me a thing" (the inbox)

A request asks people for a thing the asker can't make (an OAuth login needs a person). Anyone but a guest may ask; the
answer goes back where the ask came from.

```ts
// worker: a part's own tool; replies to the calling conversation
const { request } = await session.request({ kind: LoginKind, workspace: session.workspace, why: "No model is available" }, api, ctx);
// server: no reply; one open request per plugin and key, so a retry answers the open one
await requestThing(things, LoginKind, { workspace: coding, why: "Sign in to start", key: "first-login", by }, ctx);
// page: the asker follows it in their inbox list
await ws.requestThing({ kind: LoginKind.name, why }, ctx);
```

- **The shapes:** `session.request({ kind, familyMember?, workspace?, why }, api, ctx)` (`workspace` defaults to the
  session) and `requestThing(things, Kind, { familyMember?, workspace, why, key, by }, ctx)` answer
  `{ request, status }`. The wire method `Workspace.requestThing({ kind, familyMember?, why })` takes names;
  `requestThing` is on every present caller's reference but a guest's (section 8). The agent tool `thing_request` takes
  `{ kind, familyMember?, workspace?, why }` (by name, as its description lists the kinds that may be asked for) and
  answers `{ request, status: "waiting for a person" }`.
- **Who may ask where:** a person where present (not guests); an agent only in a workspace on its session's path where
  it is present (its session, or one above it was put into). The asker shows under the hidden-names rule.
- **The inbox:** the things plugin raises an item for the people present there with Make for that kind (and family
  member), wherever they are: a sheet over the open app, the inbox list, a push
  ([ERNDL-839 Push notifications](https://linear.app/earendil/issue/ERNDL-839)). It draws the kind's (or family
  member's) `Make` part, never in the transcript.
- **Completing is bound to the request:**
  `Workspace.completeRequest({ request, familyMember?, name, input }, ctx) → { thing }` makes the thing in the stored
  workspace, of the stored kind and (if named) family member, through `make`'s path: the responder present with Make
  for exactly that pair, the input checked, all again at the commit after `making`. The make's commit consumes the
  request. One winner: a second completion, or a retry after a restart, is refused ("already done") and makes nothing;
  its sign-in attempt is discarded. A request naming no family member is completed with one the person picks from
  `makes`, recorded with it.
- **Declining:** `Workspace.declineRequest({ request, why? }, ctx)`, with Make there for the stored kind and family
  member (any family member when none is named). A request closes when its session or workspace goes.
- **Answer:** `RequestOutcome` (`/v1`), `{ kind: "made"; request; thing } | { kind: "declined"; request; why? }`: what
  the reply carries and what the asker's inbox list shows.
- **The reply** is stored with the request in the completing commit and delivered until acknowledged: to a
  conversation as a notice with `SubmissionDraft.requestId` set to the request's id (repeats dropped), through the
  worker's `SessionInbox`. A request from server code gets no reply: the thing it asked for appears where it asked
  (the coding app's first-login prompt watches the logins there). A gone destination leaves the reply on the request,
  shown as not delivered; nothing is made again.
- **The agent's tool** (step 5) **answers at once** (`{ request, status: "waiting for a person" }`), in code mode too;
  it never parks, so people can keep talking to the agent while a person takes hours.
- **OPEN (Armin): claims.** A: none, the first to complete wins (two people may both start a sign-in; the second is
  refused). B: claims (open → claimed "Anna is on it" → done or declined), lapsing when the claimer closes it.

---

## 14. Lists: finding things

The same questions on the page and, where agents need them, on the worker, answered as the caller, live and paged.
Server code asks only the few questions it has (family members, nearest, the one here, roots):

| Question | Server | Page | Worker |
|---|---|---|---|
| family members of a family: server rows `{ familyMember, plugin, version, fingerprint, makers, defaultTicks?, part(thing) }` (installed; `installed` live, without the parts), page rows `{ familyMember, plugin, installed, version, makers, defaultTicks?, title?, Icon?, Make? }` (section 7) | `familyMembersOf(self, Kind)` | `useFamilyMembers(Kind)` | |
| things linked here or coming down (filter: `kind` as a token, `familyMember`, `from: "here" \| "above"`) | | `useThings(workspace, filter)` | `session.things(Kind)`: the held ones |
| things the caller may link here | | `useLinkable(workspace, filter)` | |
| everything here, bare rows too (the management listing) | | `useManagedThings(workspace, filter)` | |
| workspaces right below (filter: `familyMembers`, `archived`) | | `useChildren(workspace, filter)` | |
| the people here and coming down (persons, groups, agent parties) | | `useWorkspacePeople(workspace)` | |
| where one target sits, by id (a deep link) | | `useLocate({ workspace, thing?, person?, group?, under? })` | |
| the nearest of a kind at or above | `nearestOf(self, Kind, workspace)` *(reference)* | `useNearest(Kind, workspace)` | the held list, nearest last |
| the one here (fixed and `stacking: "nearest"` kinds) | `hereOf(self, Kind, workspace)` *(reference)* | `useHere(Kind, workspace)` | |
| one thing's reference | `self.get(Kind.contract, { workspace, thing })` (a workspace: `self.get(Workspace, { workspace })`) | `useThing(Kind, workspace, thing)` (loading, denied or ready, section 5), `useWorkspace(workspace)` (the same) | `HeldThing.ref` |
| the caller's topmost workspaces (filter: `archived`) | `rootsOf(self, caller)` *(reference)* | `useRoots(filter?)` | |
| what a workspace offers to make | `Workspace.makes` | `useWatch(ws.makes)` | `session.makes` |
| sessions in a subtree, with run state | | `useSessionRows(workspace, { archived, depth, since })` | |
| a given set of sessions (a sidebar's pins), paged | | `useSessionRowsOf(workspace, sessions)` | |

- **Children and things are separate questions.** A child workspace is listed where it sits, for whoever is present
  in it; a thing where it is linked or comes down, for whoever is let in on it (and as a bare row for managers).
- **Paging through the index:** presence, hides and links live in the things layer's access index, not a table, so lists
  page through it with a cursor and bookmarks the things layer keeps (step 1). Hooks answer
  `{ kind: "loading" } | { kind: "denied" } | { kind: "ready", rows, moreAfter, more }`, with `more(ctx)` a
  `Promise<null>` (nothing when nothing follows); `useSessionRows` answers `rows`, `shells`, `count`,
  `moreAfter: { list: boolean; shells: boolean }` (one end flag per list, so a list's "more" button shows only when its
  own flag is set), `more(list, ctx)` (`list`: `"list"` or `"shells"`) and
  `markRead(session, conversation, through, ctx)` (section 20). Each screen (`useScreenId()`) keeps its own
  bookmarks. Filters take kind tokens (`{ kind: LoginKind }`); the hook sends the name. Big trees expand on demand: each
  open node holds its own `useChildren` and `useThings`.
- **One visibility rule for every list:** hidden rows only for Hide holders there; guests see no other members; a row
  the caller isn't let in on leaves the server only in the management listing.
- **Thing row:** `{ thing, kind, familyMember, name, from: Origin, hidden, available, letIn: true, fixed }`;
  `available: false` when its family member's plugin isn't installed; `fixed: true` for a fixed seed (section 8), so a
  page offers no Remove, Delete or Move on it whatever its kind. **Child row:** `{ workspace, familyMember, name,
  archived, seeds }`: `archived` is `{ kind: "no" } | { kind: "here" } | { kind: "above" }` (its `info.archived` without
  `at` and `by`, so a list needs no people check per row), `seeds` its `info.seeds`. `useLocate`'s path rows are child
  rows.
- **Archived workspaces fold:** `useChildren(workspace, { archived: true })` lists the workspaces right below archived
  by their own mark, `{ archived: false }` (the default) the others; `useRoots({ archived })` the same for the roots.
  Each is paged with its own `more` and has **no count** (a count would walk every child, and count what the caller
  may not open). A workspace archived only from above (`archived.kind` is `"above"`) stays in the ordinary list,
  marked.
  Archiving changes no presence, link or tick; family members and apps decide what it means (the session family
  member stops its worker). A page showing a workspace that gets archived meanwhile keeps showing it, marked
  (section 21); nothing navigates away.
- **People here:** `useWorkspacePeople(workspace)` answers paged rows `{ party, label, from: Origin, hidden }` for
  persons, groups and agent parties put in here or coming down, under section 10's rules (a guest sees no other
  members; hidden rows only for Manage people holders), labels under the hidden-names rule. `WhoIsHere` and Super
  Admin's People group read it.
- **Locating a target by id.** Problem: a deep-linked or restored tab knows only ids, and paging through lists to
  find where it sits is unbounded. Rule: `useLocate({ workspace, thing?, person?, group?, under? })` (at most one of
  `thing`, `person`, `group`) is a keyed, live read as the caller, never a list scan and never a worker start. It
  answers `{ kind: "ready", path, row, placement }` or one identical `{ kind: "denied" }` for every case no list would
  show (not present, not let in without a management tick, hidden from a non-holder, gone, not under `under`), so it
  is no existence oracle:
  - `path`: child rows of the unbroken chain of workspaces the caller is present in ending at `workspace` (from the
    highest such workspace, or `under`); a presence gap starts the chain, so it never invents a parent; O(depth);
  - `row`: the thing's row under the lists' rules (hidden only for Hide holders, a bare row only in the management
    listing's terms), or the person's or group's `useWorkspacePeople` row as seen from `workspace`;
  - `placement`: `"here" | "above" | "hidden" | "people"`, where a list would show it.
  It follows live: a revoke turns it `denied`.
- **The management listing.** Problem: a manager must hide or set ticks on things they aren't let in on (coding tools,
  someone else's login). Rule: Hide, Link and Manage ticks holders in a workspace get a bare row for everything linked
  or coming down there: `{ thing, kind, familyMember, name, from, hidden, available, letIn: false, fixed }`, `from`
  under the hidden-names rule. Every management row also carries `onlyHere`: for Link holders, whether this is the
  thing's only link (so the page says Delete, not Remove from here), followed live; it says only that the thing is
  linked elsewhere, never where. It is its own read (`useManagedThings`); `useThings` never carries bare rows. Manage
  ticks holders are admitted to such a thing's `WhoMay { workspace, thing }` (its Who may table, opened from the row)
  and nothing else: no reference, Settings or private state. `Workspace.setTick` stays the only write.
- **Linkable:** let in on the thing where it is linked now, Link there (not hidden on the way), Link here. Bare rows
  never feed the link picker. `AddThing` offers linkable things with Link alone, without Make.
- **Nearest** answers `{ kind: "found", thing, from: Origin, ref } | { kind: "unavailable" } | { kind: "none" }`,
  evaluated on the server. It never falls back past a nearer thing: if the caller isn't let in on the nearest, it
  answers `unavailable` ("set nearer by someone else"), naming nothing. The harness holds the nearest the agent is let
  in on; a new session's defaults are read as the server.
- **One here:** a `stacking: "nearest"` kind allows one thing per workspace (a second make or link is refused in the
  store's commit), so two pages racing to "Override here" make one. `useHere` answers it or a fixed kind's:
  `{ kind: "loading" } | { kind: "none" } | { kind: "found", thing, ref }`. A `workspaces: "one"` kind may still have
  several here: use `useThings`.

Pickers use actor projections, not raw rows:
- **Model picker:** `SessionModels { session }`, the models the session's agent may use, overrides applied, for a caller
  `SessionAgent` lets in on the agent thing: `models`, one entry per login,
  `{ login, provider, providerName, models: { id, name, reasoning, contextWindow }[] }` (main's `LoginModels`), and
  `complete`. `<ModelPicker models value onChange? />` draws it; `useSessionModels(session)` and
  `useNewSessionModels(workspace)` answer the `models` array, `undefined` while loading or denied. A defaults screen
  asks `NewSessionModels { workspace }`: what a new session's agents there would get (the Agents party; no session yet).
  Making the session checks again (`requires`, section 9).
- **Machine picker:** `Machines { workspace }`: the machines the person may use there, as rows
  `{ machine, name, usable, agentsWork }` (`useMachines(workspace)`); machines they may only edit show as not usable.
  **The machine rule** (`machineAvailable`, `checkMachine`) is the same in the picker, Files (streamed transfers
  included), Terminals and a new session's start location (R41): a person needs Use, an agent Work; server code always
  may.

---

## 15. Secrets: the vault

A vault keeps credentials out of state, input and transcripts. Vaults are a family, `secrets.vault`; we build
`secrets.file` (sealed on disk), seeded in Pi as its `one` thing. A secret belongs to one thing, its owner, and goes
with it.

```ts
// server only, in the owner's `making`: the vault is the nearest one at or above where the owner is made
const secrets = await ctx.get(Secrets, {});
const token = await secrets.put({ value: credential, owner: thing, workspace }, ctx);
const value = await secrets.get({ token, owner: thing }, ctx);      // refused when the token isn't this owner's
await secrets.replace({ token, owner: thing, value: refreshed }, ctx);  // a refreshed credential, same token and vault
await secrets.remove({ token, owner: thing }, ctx);                  // the owner no longer needs it
```

`value` is a string (a key, or a provider's JSON credential as text).

- **The vault is chosen once, on `put`:** the nearest at or above the workspace the owner is made in. The token is
  bound to that vault and owner; `get` resolves by the binding, so relinking the owner or a new nearer vault changes
  nothing.
- **A vault in use stays.** `put` records the secret against its vault in the things store, in one transaction with
  the check that the vault exists, so `put` and the vault's removal are ordered. Unlinking or deleting a vault, or
  removing a subtree holding one, checks in its commit for secrets of owners that stay (linked elsewhere) and for
  reservations: an owner whose `making` did `put` but isn't made yet holds one until made, or until its cleanup after
  a refused make or a throw. Such a removal is refused with "vault in use", naming no owner (the caller may not see
  them). Owners going in the same removal go first, with their secrets; then the empty vault.
- **Gone with the owner:** secrets are removed after the owner's `deleted`, and with a make refused or whose `making`
  threw after `put`.
- **Never in plain state, input or archives:** the thing keeps the token in its plugin's store. A secret arrives through
  a one-time attempt handle (a finished sign-in), never in `input`, stored hook input or a request. For logins
  the handle is a finished sign-in attempt of the providers plugin: the login's `making` adopts it with the providers
  plugin's own `adopt({ attempt, thing })`, bound to the person who started the attempt and usable once, which answers
  `{ provider, credential }`; `making` refuses a `provider` other than its family member's (section 7) and puts the
  credential in the vault. A third-party
  family member with a secret has no such handle yet.
- **Agents never get the value.** A worker can't reach `Secrets`. A login gives the worker its request auth through
  `authorize` (Use, as on main), in memory, for model requests only; no tool result, environment variable, prompt or
  transcript holds it. Secrets as environment variables are not part of this rework.
- **OPEN (Caren, [ERNDL-1092 Settings: secrets](https://linear.app/earendil/issue/ERNDL-1092)): per-person vaults.**

---

## 16. Preferences

Preferences are per person and key, not things. A plugin declares one in shared code and registers it on the server:

```ts
// chrome/preferences.ts
export const Theme = definePreference("chrome.theme", {
  version: 1,
  schema: oneOf("system", "light", "dark"),
  default: "system",
});
// chrome/server.ts
self.contribute(Preferences, [Theme]);
// chrome/web.tsx
preferenceView(self, { preference: Theme, title: messages.message("theme"), View: ThemePicker });
function ThemePicker() {
  const [theme, setTheme] = usePreference(Theme);          // the signed-in person's value, live
  const action = useAction();
  return <Select value={theme} options={THEMES} onChange={(next) => action.run((ctx) => setTheme(next, ctx))} />;
}
```

- **The page** reads and writes through `MyPreferences`, a remote object for the signed-in person (from the principal,
  never an argument); writes are checked against the registered schema.
- **Values:** absent means the default; a key no plugin registers is kept and ignored, and counts again when the
  plugin returns.
- **`migrate(old, from)`** comes with the first change of meaning: version 2 of a preference declares it, and an older
  value goes through it when read. Version 1 has none.
- **`usePreference(P)`** answers `[value, set]`; `set(value, ctx)` returns a promise that rejects with the refusal (a
  value the schema refuses), so a form calls it through `useAction`.
- **Where:** `/me` → Preferences, built from `preferenceView` contributions (replaces `MeSections`).
- **Examples:** theme, language, Start in, the coding sidebar's arrangement and pins (`coding.sidebar`: order,
  collapsed groups, time windows, `pinned`; section 20; fixed defaults until step 5), `views` (per workspace, the view
  id the person chose: the order's "remembered choice" step, section 21; gone workspaces' entries dropped).
- **Start in applies only when a page load starts at `/`** (from step 5): the load's first route is replaced in place
  by that workspace's own address, so Back never lands on `/` and bounces. Navigating to `/` inside the page (the
  switcher's Home, closing the last tab at home, Back to a home entry) shows home (section 21). A Start in workspace the
  person is no longer present in is ignored, and home shows.
- **No worker part.**

---

## 17. Export and import (to be decided)

[ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238). Decided in its first version,
not in a step of this rework. Settled is the boundary: two `thingServer` hooks, both or neither (a TypeScript union):

```ts
exported(thing: string, out: ArchiveOut, ctx: Ctx): Promise<void>;                      // JSON parts and streamed entries
imported(thing: string, input: ArchiveIn, fromVersion: number, ctx: Ctx): Promise<void>;
```

- **Never copied:** secrets, sign-in attempts, grants and sources. The importer is the maker of what an import makes;
  `making` doesn't run for it.
- **References to other things** go through `out.ref(thing)` and `input.ref(ref)`: one in the same archive resolves to
  its new id (ids are given before references resolve); one that doesn't is dropped and shown.
- **Transfer over HTTP** (decision 158).
- **To decide** (section 25): who may export and import (an export policy, Make at the destination), what a workspace
  export holds, the manifest (family and family member versions), staging so a failed import leaves nothing visible,
  the endpoints.

---

## 18. Reusing built-ins

The components and hooks a plugin or app can reuse on the page (`/v1/web`). Server and worker entry points are in
section 2's table.

| Component | What |
|---|---|
| `Settings { target }` | the generic Settings view of a workspace or a thing (persons and groups have their own views). A workspace: **General** (name with Rename, Opens with, its archived state with Archive or Restore where the parent gives `archiveThing`), What is here, Who is here, Who may. A thing as seen from the workspace it is linked in or comes down to: its name; linked there, Rename, Opens with and, unless `fixed`, Remove or Delete by `onlyHere` (with `expect`); from above, only its Hide switch and `FromLabel`; then its kind's Settings part, then Who may |
| `ThingPart { workspace, thing, part: "Settings" \| view id }` | a kind's own part, embedded |
| `FamilyMemberMake { workspace, kind, familyMember, onReady }` *(reference)* | a family member's make step (its `Make`, given `MakeProps<Input>`) |
| `AddThing { workspace, kinds?, familyMembers?, onAdded, onClose }` | make (what `makes` offers) or link (what `useLinkable` offers) |
| `WhatIsHere { workspace, kinds? }` | things here and from above, with Hide switches and the workspace default "Show things from above" (`setShowsThings`); the management listing for Hide, Link and Manage ticks holders; paged, no counts |
| `WhoIsHere { workspace }` | people here and from above (`useWorkspacePeople`), with switches, Take out and the workspace default "Show people from above" (`setShowsPeople`) for Manage people holders; Invite, Make group |
| `Invite { workspace, onClose }` | the invite dialog |
| `ShareAndTicks { workspace, thing, layout?, ticks?, parties? }` | the Who may table (section 11) |
| `ManageDialog { workspace, part: "what" \| "share", thing?, onClose }` | What is here or the Share modal (the Who may table of `thing`) in a modal or a phone sheet |
| `ModelPicker { models, value, onChange? }` | picks a `ModelChoice` from `SessionModels`' or `NewSessionModels`' `models`; read-only without `onChange` |
| `FromLabel { origin }` | "from Coding" or "from above", an `Origin` under the hidden-names rule |
| `SettingsButton { workspace }` | opens **that** workspace's Settings: on the host's own target it switches the face to Settings, otherwise it asks the host (`useViewHost().openTarget({ kind: "workspace", workspace }, "settings")`): in Super Admin's Coding tab showing session S, S's gear opens S's tab on Settings; full page it navigates to `/w/<S>/settings` |
| `Transcript { session, conversation }` | a conversation's transcript, with tool cards |
| `FilesBrowser`, `Terminal` *(reference)* | the files' and terminals' views |
| `SessionMark { row }`, `markOf(row)` *(reference)* | a session's status mark (sessions' web contract, section 20) |
| `WorkspaceSwitcher`, `AppShell` *(reference)* | the chrome's switcher (the person's topmost workspaces and Home); a sidebar-and-main layout for apps |
| `PaneLayout` (`Components` token `layout.panes`) | the pane grid every view uses: splits and tab groups when wide, chips when narrow, chosen by its own width; nests (section 21) |
| `HostedView { target, view, piece, onPiece }` | shows a registered view as a hosted part: hands it its piece of the address and receives each change (section 21) |
| `TopBarSlot` | where the page's top view puts its own controls in the top bar (the phone's View sheet, "This tab") |

Every component that opens a sheet or dialog (`AddThing`, `Invite`, `ManageDialog`, confirms) opens it through
`useSheet`, so Back closes the topmost sheet first (section 21); each works at both widths, in the phone form below
48rem of its own container, and is replaceable through `Components`.

| Hook | What |
|---|---|
| `useWorkspace`, `useThing`, `useThings`, `useManagedThings`, `useLinkable`, `useChildren`, `useWorkspacePeople`, `useLocate`, `useFamilyMembers`, `useNearest`, `useHere`, `useRoots`, `useMakeIn` | sections 8, 14; `useThing` and `useWorkspace` answer `loading`, `denied` or `ready` with `ref` (section 5); a workspace reference's `info` is `{ workspace, name, familyMember, parent: Origin \| null, seeds, archived, app }` |
| `useSessionRows`, `useSessionRowsOf`, `useSessionModels`, `useNewSessionModels`, `useMachines` | sections 14, 20 |
| `useWhoMay`, `usePerson` *(reference)*, `useGroup`, `useMe`, `usePreference` | sections 10, 11, 16 |
| `useWatch`, `useEvents`, `useAction`, `useMessages`, `useErrorText` *(reference)*, `useMessageText` *(reference)*, `useNames`, `useAgentName` | reading, events, calls, texts and names |
| `useRegistry(Registry)` *(reference)*, `useOpenWorkspace()`, `useScreenId()` *(reference)* | a registry's value; leave for a workspace's own address (as Super Admin's Go to; inside an app, the app opens what it shows with `route.go`, section 20); the screen's id |
| `useHostedRoute(shape, piece, onPiece)`, `useViewHost()` (a `ViewHost`: `openTarget(target, face?)`), `ViewHostProvider`, `useInheritedApp(workspace)` | routes and view hosts (section 21): a component's typed route over a piece; ask the nearest view host to show another target (the page host navigates to its address); a view host providing its own (not Chord React's `useHost`/`HostProvider`, which `/v1/web` re-exports and which mean a Chord host); the inherited-app check (`loading`, `none`, or `app` with `view`, `familyMember`, `workspace`, `highest` and `shown`: whether the app's registry lists this family member and every one between), which the base's app route, the view order and the View menu use; an app never calls it to check its `open` |
| `useSheet()` | `open(id)`, `close()`, `finish(navigate)`, `isOpen(id)`: the one owner of sheet entries in the history (section 21). Ids are this hook's own: each `useSheet()` keys its entries apart, so `isOpen(id)` answers for this hook's sheets, and two components may both use `"new-session"` |

### Built-in kinds an app seeds

Imported from `/v1` (section 2), made with `makeThing` (server) or `makeIn` (page) where `makers` allows:

| Export | Kind | `makers` | `input` | Ticks | Default ticks |
|---|---|---|---|---|---|
| `InstructionsKind` | `prompt.instructions` | people | `{ text?: str({ max: 20_000 }), language?: "en" \| "de" \| "fr" }` (default `""`, `"en"`) | Read (people: `text`, `language`), Use (agents: `text`, `language`, so its prompt section), Edit (people: `text`, `language`, `set({ text, language })`) | Everyone here Read, agents Use |
| `SkillsKind` | `prompt.skills` | people | `{ folder?: str() }` (none: no skills) | Read (people: `skills`, `folder`), Use (agents: `skills`, `folder` and the method `readSkill`, a skill's text, behind the tool `skills_read`), Edit (people: `skills`, `folder`, `setFolder`) | Everyone here Read, agents Use |
| `SubagentsKind` | `subagents.subagents` | plugin | `{}` | Use (agents: the `subagent` tool) | agents Use |
| `CodingToolsKind` | `tools.coding` | plugin | `{}` | Read, Write, Edit, Bash (agents' ticks that give no member: Durable's tools) | agents all four |
| `SessionDefaultsKind` | `sessions.defaults` | people | `{ defaults }` | section 20 | section 20 |

Instructions' `text`, `language` and skills' `skills`, `folder` are given by each of the three ticks, so people present
see them through Read and agents through Use. A skill's text is the method `readSkill`, which only Use gives; it isn't
named `read`, so that name means only the people tick, in `withTicks` and in the Who may column alike. Coding tools
and subagents stack `nearest`; instructions and skills `all`.

### Tool cards

A tool call shows in the transcript as a card. Without a card of its own it gets the generic card (the tool's name, its
first short string argument; detail: arguments and output), also when the plugin is missing or the call lies outside
the loaded window. A plugin gives its tools cards from its page facet:

```tsx
// notes/web.tsx
toolCard(self, "notes_write", {
  describe: (call) => ({ label: { kind: "edit", verb: messages.message("cardWrote"),
    object: call.args.kind === "object" ? String(call.args.value.notebook) : undefined } }),
  summary: (count) => ({ message: messages.message("cardWroteNotes"), count }),
  Detail: ({ call }) => <NoteChange call={call} />,
});
```

```ts
type CallStatus = "pending" | "running" | "parked" | "done" | "error" | "interrupted" | "cancelled";
/** A call's arguments: whole, or only a cut text (a settled script keeps its nested calls' arguments cut). */
type CardArgs = { kind: "object"; value: JsonObject } | { kind: "cut"; text: string };
/** What describe, running and failure get, for a call and for a script's nested call alike. */
type CardCall = {
  name: string; args: CardArgs; status: CallStatus;
  session: string;                      // the session workspace's id: `useThing(Kind, call.session, id)` in a card
};                                      // no conversation: a card renders inside that conversation's transcript

type ToolCall = CardCall & {
  id: string;
  parked?: { why: "approval"; approval: string } | { why: "parked" };   // approval: from the approval record only
  output: string;                       // running output, then the result's text
  details?: JsonValue;                  // live details(), then the result's
  images: readonly ShownImage[];
  diagnostics: readonly ToolDiagnostic[];
  calls?: readonly NestedCall[];        // a script's nested calls
  durationMs?: number;
};
type NestedCall = CardCall & { id: string; depth: number; output?: string; error?: string; durationMs?: number };

type Label = { kind: "command" | "search" | "read" | "edit" | "script" | "agent" | "file" | "tool"; verb: MessageData; object?: string };

type ToolCard = {
  describe?(call: CardCall): { label: Label; description?: string };
  running?(call: CardCall): Label;
  failure?(call: CardCall): string | undefined;                     // a short word: "exit 1"
  summary?(count: number): { message: MessageData; count: number }; // "Wrote 2 notes"
  hasResult?(call: ToolCall): "after" | "inline" | false;
  Result?: ComponentType<{ call: ToolCall; inline: boolean }>;
  Detail?: ComponentType<{ call: ToolCall }>;
  CallInput?: ComponentType<{ call: NestedCall }>;                  // when a script calls it
  CallDetail?: ComponentType<{ call: NestedCall }>;
};
```

- **Where the fields come from:** live, from Durable's slots (`pending`, `running`, `sleeping` and `waiting` →
  `parked`, `done`) with their running output and `details()`; settled, from the result entry (its text, `details`,
  images, diagnostics; a model result stores no `structuredOutput`) and, for a script, its `details.calls` (cut
  arguments, ok, error or cancelled). A field the producer didn't keep stays absent.
- **States:** a parked call shows as parked; "waiting for approval" only when an approval record names it.
  `interrupted` (a restart cut it, not run again) counts as an error.
- **Code mode's card** ("Ran a script · 4 calls, 1 failed") shows the script and its nested calls; each nested call is
  described by its own tool's card (`describe`, `CallInput`, `CallDetail`).
- **Built-in cards:** read, write, edit, bash, terminal, subagent, code mode.
- **One card per tool name;** the first by plugin name wins, a second is reported.

---

## 19. Registries and extension points per host

The complete list. Each is a Chord registry on its host, and a facet contributes **one value per registry**: an array
when one facet brings several entries. The helpers (`thingPage`, `thingHarness`, `thingFamilyMemberServer`, `thingFamilyMemberHarness`,
`thingFamilyMemberPage`, `toolCard`,
`workspaceView`, `homeView`, `personView`, `groupView`, `preferenceView`) may be called several times in a facet; each
collects its calls into the facet's one contribution. `thingServer` takes the host instead and contributes each kind
from an object of its own (`<kind>.kind`, for the host's life): it serves the kind's contract, so a second plugin
serving the same kind fails to load (section 3); on the other registries a duplicate entry is reported and the first by
plugin name wins. **New** marks a registry this rework adds; the last column says
what happens to main's.

| Host | Registry or helper | What a plugin contributes | From main |
|---|---|---|---|
| server | `thingServer` (`things.kinds`, `things.kind-hooks`) | a kind's object for one caller and its hooks | replaces `serveThing` |
| server | `thingFamilyMemberServer(host, Member, part)` (`things.family-members.server`, shared by every family; one plugin serves a member name, a second fails to load) | a family's family members' server parts (new) | replaces `MachineTypes`, `providers.catalogs` (`LoginCatalogs`) |
| server | `Preferences` | preferences (new) | |
| server | `Http` (`chord.http`) | HTTP routes and CSP (terminal attach, file transfers) | kept |
| server | `MachineHosts` (`environments.hosts`) | a machine's connected host, read by Files and Terminals | kept, fed by the machine family members' `connect` |
| server | `TerminalHosts` (`environments.terminals`) | the terminal daemon's host | kept, private to environments and terminals |
| server | `SignInProviders` (`sign-in.providers`, the sign-in plugin's) | a sign-in provider: its name, title and routes under `/_p4/sign-in/<name>/` (new) | |
| server | `Authenticators` (`chord.http.authenticators`) | how a request is signed in; the sign-in plugin's reads its tokens | kept |
| server | `p4.server-commands`, `p4.link-opened`, `p4.worker-runners`, `WorkerRunnerWraps` | CLI commands and sockets, links opened, worker runners and their wraps; `p4 apply` and the owner's `control.plugins` (section 21) call the base's one apply path | kept |
| server, page | `Translations` | the plugin's messages in every language | kept |
| page | `thingPage` (views, Settings, Make), `personView` *(reference)*, `groupView` *(reference)* | a kind's views and parts; views of persons and groups | replace `ThingParts`, `Views` |
| page | `thingFamilyMemberPage(self, Member, part)` (`things.family-members.page`, shared) | family members' page parts: title, icon, Make, views (new) | |
| page | `workspaceView` | family-wide workspace views, on every workspace: `{ view, title, View, route?, nests?, area? }` (new; Super Admin is one, section 21) | |
| page | `homeView` | the view `/` shows over the person's topmost workspaces, `{ View, route }`, one per install: a second is reported and the first by plugin name wins (new; Super Admin, section 21) | |
| page | `pluginTitle` | the plugin's heading in the add dialog | replaces `PluginTitles` |
| page | `preferenceView` | parts in `/me` → Preferences (new) | replaces `MeSections` |
| page | `defineComponent` / `Components` *(reference)* | replaceable components (`Settings`, `AddThing`, `Invite`, `PaneLayout`, ...) | kept |
| page | `toolCard` | tools' transcript cards (new) | |
| worker | `thingHarness` | a kind's harness part | replaces `ThingHarnessParts` |
| worker | `HarnessPlugins` *(reference)* | extensions always installed, opened before resume (new, decision 135) | |
| worker | `HarnessSettings` (`harness.settings`) | Durable's run settings for the session (`RunSettings`: compaction, retries, ...), fixed or a watchable; each top-level field from the first contribution by plugin name that sets it, a second reported (an object field is one field, never merged); read at each use, so a change reaches the next decision without a commit (new) | |
| worker | `thingFamilyMemberHarness(self, Member, part)` (`things.family-members.worker`, shared; a held thing's own as `familyMemberPart`) | family members' worker parts: a login's request code, a machine's `env` (new) | replaces `LoginProviders` (`providers.providers`) |
| worker | `SessionHarness` (`harness.session`) | the open harness | kept, private to harness and transcript |
| any | an app's own registries | `defineRegistry` in the app's contract: the coding rail's rows from other plugins (as p2's sidebar has); on the page, the workspaces an app shows: an `AppRegistry<E>` named by its view's `shows`, entries extending `AppEntry = { familyMember }`, served by the app's page facet with `composeAppEntries` (section 20) | |

Base-internal, not for plugins: `things.access`, `things.sign-outs` (the sign-in plugin ends a removed person's
sign-ins through it, from the things store's `things.sign-out` job), `p4.server-runtime`, `p4.page-root`,
`p4.page-connection`, `p4.worker-runtime` (parts hold session-scoped objects through `session.hold` instead),
`p4.worker-busy`, `HeldThings` and `SessionSettings` (what the agent holds and what the session chose: the sessions
plugin contributes them, the harness reads them).

---

## 20. Writing an app: the coding app

An app is a workspace family member with an app view. The coding app is two family members in one plugin, with
sessions below:

```
Pi
└ Coding (coding.coding)       logins, base instructions, coding tools, subagents, skills, defaults
  ├ p3 (coding.project)        defaults (folder ~/p3-things), project rules
  │ ├ Deploy fix (sessions.session)   the agent thing (fixed); notes and terminals made while working
  │ └ ERNDL-1193 (sessions.session)
  └ pi-mono (coding.project)
    └ Hello world (sessions.session)
```

- **Shared things live in the coding workspace** and reach every session from above: one change applies everywhere.
  A session differs by hiding something from above or adding its own.
- **Instructions stack `all`** (base, then project rules); **session defaults stack `nearest`**: the whole nearest
  defaults thing applies (p3's folder and model, not a mix with Coding's).
- **The app view is Coding's** (`app: "coding.app"`, section 8). A project has no view of its own, and a session's own
  view (the transcript) comes after the inherited app in the order, so both open in the coding app where it shows them,
  with `open` naming them: `open` is the first segment of the app's piece of the address, which the base reads and
  checks for every app view (section 21), so the app takes it as given (an id the app no longer shows sends a reader
  present in Coding to its start and anyone else to that workspace's own address). The view gets as `workspace` the
  highest workspace the viewer is present in on the path from Coding down to `open` (`info.app.highest`): Coding itself
  when they are present there; a guest of one session gets that session, never a name above it; one present only in
  `open` gets `open` itself; a viewer present in none of them (`open` included) is not let in, and the view shows
  denied. Which view opens follows section 21's order. A failed build keeps the old code, so a reloading family member
  keeps its last good view; a family member that isn't registered at all opens the generic Settings view.
- **The app decides which workspaces it shows.** Its contract declares a registry of the family members it shows,
  `CodingWorkspaces` (`coding.workspaces`, an `AppRegistry`), named by its view's `shows`, and its page facet serves it:

  ```ts
  // coding/contract.web.tsx: one entry per family member the app shows (AppEntry: the base reads `familyMember`); its
  // entries carry components, so the token is page-only (section 2: per-host pieces in contract.<host>.tsx)
  export type CodingWorkspace = AppEntry & {
    readonly Pane: ComponentType<{ workspace: string; piece: readonly string[]; onPiece: OnPiece }>;   // its main area
    readonly children: boolean;                                    // whether the rail lists its children
  };
  export const CodingWorkspaces: AppRegistry<CodingWorkspace> = defineRegistry("coding.workspaces", { version: 1 });

  // coding/web.tsx: served by the page facet that registers the app view, with the base's one compose
  host.serve(CodingWorkspaces, { compose: composeAppEntries });
  ```

  `composeAppEntries` walks Chord's table in its order (plugin name, then contribution), flattens each contribution's
  array and keeps the first entry per `familyMember`; a later entry for the same family member (a third-party
  `sessions.session`) is left out and reported once (`registry_conflict`), as for `homeView` and tool cards. A
  contribution going away recomposes the value. `useRegistry(CodingWorkspaces)` answers `undefined` while the registry
  is loading: the app shows its loading state, and the base's check of `open` neither falls back nor replaces meanwhile.
  The coding plugin contributes `coding.project` (the project screen, `children: true`) and `sessions.session` (the
  session pane, `children: false`); another plugin may contribute its own family member, which gets a rail row and
  its `Pane` in the main area, never session behaviour (`SessionRows`, run marks and the agent thing stay
  `sessions.session`'s). A workspace whose family member the registry doesn't list doesn't appear in the app, and its
  own address opens its own view (a plain workspace made inside Coding opens in Settings).
- **The app's main area shows the entry's `Pane`** for the opened workspace, never a view picked by the order: Hello
  world, set to open with Settings, still opens as the session pane here. The `Pane` gets the piece after `open` and
  reports changes through `onPiece`, which the app maps onto `route.go(open, piece)` or `route.replace(open, piece)`; a
  `Pane` with segments of its own builds its typed route with `useHostedRoute`. The session pane is the app's header
  above `<HostedView target={{ kind: "workspace", workspace: session }} view="transcript.session" piece={piece}
  onPiece={onPiece} />`, so the session view keeps its own grid of the person's panes.
- **An app link names the app's own workspace,** the same for every reader: Deploy fix (no Opens with) has the invite
  link `/w/<deploy-fix>`; it is replaced in place with `/w/<coding>/<deploy-fix>?view=coding.app`, which opens for Anna
  with `workspace` Coding and for a guest of Deploy fix with `workspace` Deploy fix (section 21). In a Super Admin tab
  the app runs as it is, its rail and its grid nested in the tab (`/w.<coding>~v.coding.app/<deploy-fix>/<checklist>`).

### Session rows: what the rail shows

The sessions plugin serves `SessionRows`: live, paged lists of the sessions in a workspace's subtree that the caller is
present in. Readers never start a worker.

**Everything the rail reads is public API,** so any plugin can build its own sidebar: `SessionRows` and
`useSessionRows` (promised in `/v1` and `/v1/web`), `useChildren` for the workspace tree, `useManagedThings` for the
Context list, `SessionMark`/`markOf` for status marks, `markRead` on the rows, and `SessionRowsOf` for a set the sidebar
keeps (its pins). Nothing the coding app's rail uses is private to it; only its arrangement and pins (order, collapsed
groups, `pinned`) are the coding app's own preference, and a third-party sidebar keeps its own.

**The rail's admission rule.** Problem: being present in a session is not being let in on its agent thing, and a
rail that sorted or counted every session by activity would leak, through order and counts, the activity of sessions
the reader may not look into. Example: Leo is present in project p3, where Anna's session withholds Read and Send from
everyone. Leo sees its name as a shell row, but not its activity, run state or archive flag, and it moves neither his
sorted list nor its count. Rule: classify by admission on each session's agent thing first; only admitted sessions are
filtered, ordered, counted and paged; the rest are shells in a public order.

```ts
const RunState = union([
  obj({ kind: lit("busy"), work: opt(Work) }),          // Work: since, rounds, step (thinking | tools{names} | compacting | working)
  obj({ kind: lit("waiting"), why: lit("approval") }),  // from an open approval record (section 12)
  obj({ kind: lit("failed"), reason: str(), detail: opt(str()) }),
  obj({ kind: lit("stopped"), reason: opt(str()) }),
  obj({ kind: lit("idle") }),
]);

/** A session whose agent thing the caller is let in on. */
const SessionRow = obj({
  session: str(), name: str(),
  parent: Origin,                  // its workspace, under the hidden-names rule
  run: RunState,                   // the main conversation's, observed
  busy: int(),                     // conversations with work in the foreground
  unread: bool(),                  // a top-level conversation's newest answer is past this person's mark for it
  lastActivity: int(),             // its newest message; its creation time at first
  archived: bool(), model: ModelChoiceOrNull, location: LocationOrNull,   // from the sessions store
  agents: arr(obj({ conversation: ConversationKey, name: str(), run: RunState, model: ModelChoiceOrNull, location: LocationOrNull, lastActivity: int() })),
  moreAgents: int(),               // subagents beyond the 20 newest
});

/** A session the caller is present in but not let in on its agent thing: name and place only. */
const ShellRow = obj({ session: str(), name: str(), parent: Origin });

export const SessionRows = remote("sessions.rows", {
  version: 1,
  // archived: archived ones or live ones; depth: 1 only right in `workspace`, 0 the whole subtree;
  // since: a day bucket (0: no window), so the params don't change every minute
  params: { workspace: str(), view: str(), archived: bool(), depth: int({ min: 0 }), since: int({ min: 0 }) },
  hostAddress: () => Server(),
  admission: obj({}),                                    // anyone present in `workspace`
  state: { list: listOf(SessionRow), shells: listOf(ShellRow), count: int() },
  methods: {
    more: method(obj({ list: oneOf("list", "shells") })),  // the next page of that list
    markRead: method(obj({ session: str(), conversation: ConversationKey, through: int() })),
  },
});

/** A set of sessions the sidebar keeps (its pins), whatever their age, paged with `SessionRows`' order and admission. */
export const SessionRowsOf = remote("sessions.rows-of", {
  version: 1,
  params: { workspace: str(), view: str() },           // view: the screen's id, so each screen holds its own set
  hostAddress: () => Server(),
  admission: obj({}),                                    // anyone present in `workspace`
  state: { list: listOf(SessionRow), shells: listOf(ShellRow) },
  methods: {
    show: method(obj({ sessions: arr(str(), { max: 10_000 }) })),   // the set to read; replaces the one before
    more: method(obj({ list: oneOf("list", "shells") })),           // the next page of that list
  },
});
```

- **Classification:** one probe of the access index gives the session workspaces in the subtree the caller is present
  in (at most 30,000; past that the lists fail visibly), split at once by current admission on each agent thing. A
  change of admission moves a session between the lists even when no session row changed.
- **`list`:** the sessions store's named query `ofIds` over the admitted ids, filtered by `archived` and `since` on the
  server, ordered by `lastActivity`, then session id, paged with `self.list`. A sidebar with pins leaves its pinned ids
  out when it draws `list`.
- **`shells`:** sessions the caller sees but isn't let in on, by a public rule: sorted by name, the same in every
  filter, with no activity, state or archive flag; paged like `list` (`more({ list: "shells" })`).
- **`count`:** the filtered number of admitted sessions.
- **`markRead`** checks the named session now: in this subtree, the caller present there and let in on its agent
  thing, with Read on it.
- **Pins are each app's preference, not the sessions plugin's** (decision 167): the coding app keeps them in
  `coding.sidebar` (`pinned: string[]`), a third-party sidebar in its own preference. Chord's params are flat, so a set
  of ids is not a `SessionRows` param: `SessionRowsOf { workspace, view }` holds the ids the page sets with
  `show({ sessions })`, with no cap of its own (the wire input is bounded at 10,000) and no `archived` or `since`
  filter (a pin shows whatever its age). It classifies and pages like `SessionRows`: `list` for sessions the caller is
  let in on, ordered by `lastActivity`, then session id; `shells` for the others, sorted by name; both paged with
  `more({ list })`. Ids outside the subtree, or where the caller isn't present, are left out without a word.
  `useSessionRowsOf(workspace, sessions)` answers
  `loading | denied | ready { rows, shells, moreAfter: { list, shells }, more(list, ctx) }`, one end flag per list as
  `useSessionRows`, and calls `show` when `sessions` changes (compared id by id).
- **Page code marks read through the hook:** `useSessionRows`' ready answer carries
  `markRead(session, conversation, through, ctx)`, which calls the held `SessionRows` reference's `markRead`: the same
  method and server checks as the coding rail, so a third-party sidebar marks read exactly as it does. It returns
  `Promise<null>` and rejects with the refusal (a session outside the subtree, not let in, no Read), so a sidebar calls
  it through `useAction`. The mark shows in every `SessionRows` of that person live (`unread`), on every device.

```tsx
// a third-party sidebar's open handler
const rows = useSessionRows(project, { archived: false, depth: 0, since: 0 });
const action = useAction();
if (rows.kind !== "ready") return null;
const opened = (row: SessionRow, answer: number) =>
  action.run((ctx) => rows.markRead(row.session, MAIN_CONVERSATION, answer, ctx));   // the newest answer it shows
```
- **Observed vs configured:** run states, subagents and newest answers come from worker reports (fenced, section 9);
  model, location and archived from the sessions store. An offline session keeps its last good values.
- **Unread** uses per-person read marks per top-level conversation, in the sessions store, on every device. A
  conversation's transcript calls `markRead` with the newest answer it actually shows; a mark only moves forward, never
  past that conversation's reported newest answer.
- **Status marks** come from the sessions web contract: `markOf(row)` answers, in this priority, `failed` (red dot, the
  reason as tooltip), `waiting` (waiting for approval), `unread` (blue dot, bold name), `working` (pi's dots), `idle`;
  `<SessionMark row />` draws it.
- **Groups in the rail:** the rail follows the app's registry. Workspace rows come from `useChildren(level, {
  familyMembers, archived: false })` with the registry's family members but `sessions.session`, and a row whose entry
  has `children: true` expands the same way (a contributed family member shows and expands as a project does). The
  sessions right below the app's `workspace` and below each listed workspace whose entry has `children: true` come from
  one `useSessionRows(level, { depth: 1, archived: false })` each, so a session below a workspace the app doesn't show
  (which would fail the `between` check) never appears. Then Pinned (`useSessionRowsOf(coding, sidebar.pinned)`) and
  Archive (`archived: true`: its `count` and a list page, filtered on the page to rows whose path the registry shows).
  Each `useSessionRows` has its own bookmarks (`view`); run and read marks are for real sessions only.
- **The arrangement and pins** (section order, collapsed groups, time windows, `pinned: string[]`) use fixed defaults
  and local state in step 4 and become the person's preference `coding.sidebar` in step 5.
- **"+" per project** makes the session in that project.

### The view

`CodingView` (`FamilyMemberViewProps`: `{ workspace, route }`; `route.value` is `open`, a workspace id or none) draws
the rail beside what `open` names: its registry entry's `Pane`. With nothing opened (the app's start, which only a
reader present in Coding reaches) the main area is an empty state, "Pick a project or a session", with New session
when `makes` offers it and the `SettingsButton`, never a settings screen. A rail click is `route.go(id)` (a history
entry), so Back steps through the sessions clicked inside the app, in a tab as full page. The rail lists what the
registry shows (above) and keeps its arrangement in local state until the `coding.sidebar` preference (step 5). The
new-session form is a sheet (`useSheet`): making the session ends it with `sheet.finish(() => route.go(session))`, so
Back from the new session lands where the person was.

```tsx
// "+" on a project: shown only if mayMake(makes, WorkspaceKind, SessionWorkspace). The form prefills from the nearest
// defaults; what it leaves out the server fills the same way (section 9).
const { thing } = await makeIn(project, WorkspaceKind, { familyMember: SessionWorkspace, name: t("newSession"), input }, ctx);
sheet.finish(() => route.go(thing));            // pop the form's sheet, then open it inside the app (not useOpenWorkspace)

// the session header's model chip: what was chosen (desired), not what last ran
const here = useHere(AgentKind, session);                          // the fixed agent thing
const agent = here.kind === "found" ? here : undefined;
const settings = useWatch(agent?.ref.settings);                    // what was chosen (desired), not what last ran
const sessionModel = useWatch(agent?.ref.model);
const chosen = settings?.find((c) => c.conversation === MAIN_CONVERSATION)?.model;
const value = chosen !== undefined ? chosen : sessionModel;
const steer = agent && withTicks(agent.ref, "steer");             // absent without "Model & location"
<ModelPicker models={useSessionModels(session)} value={value}
  onChange={steer && ((model) => action.run((ctx) => steer.setModel({ conversation: MAIN_CONVERSATION, model }, ctx)))} />
// below it: <Transcript session={session} conversation={MAIN_CONVERSATION} />, and <SettingsButton workspace={session} />
```

### Session defaults

```ts
// sessions/contract.ts: what a new session starts with, the whole nearest thing (stacking "nearest")
// opensWith: the view a new session opens with (null: its family member's default view)
export const SessionDefaults = obj({ model: ModelChoiceOrNull, location: LocationOrNull, shared: bool(), opensWith: ViewOrNull });
export const SessionDefaultsKind = defineThing("sessions.defaults", {
  version: 1,
  makers: "people",
  stacking: "nearest",
  state: { defaults: SessionDefaults },
  methods: { set: method(obj({ defaults: SessionDefaults })) },
  ticks: {
    read: { label: m("tickRead"), for: "people", gives: ["defaults"] },
    use: { label: m("tickUse"), for: "agents", gives: ["defaults"] },    // the agent reads them (a coordinator making sessions)
    edit: { label: m("tickEdit"), for: "people", gives: ["defaults", "set"] },
  },
  defaultTicks: { everyone: ["read"], agents: ["use"] },          // edit: the maker and the owner only
  // A new session's start values are read as the server, whatever the Agents row says.
  input: obj({ defaults: SessionDefaults }),
  one: { name: "Defaults", input: { defaults: { model: null, location: null, shared: true, opensWith: null } } },
});
```

### Flat settings screens

The app shows one settings screen per level: Coding, a project, a session. Each control maps to a thing:
1. **Reading shows the effective value:** the nearest thing of that kind at or above, labelled by its `Origin` ("from
   Coding", or "from above"). When the nearest is one the person isn't let in on, the control says "set nearer by
   someone else" and offers nothing.
2. **Writing goes to the thing at the screen's level.** With none there, "Override here" opens the form prefilled with
   the values from above and makes one thing with all of them. "Use inherited" unlinks the one here.
3. **Session defaults are one whole thing,** fully specified or not saved: model, location, shared and opensWith are
   all set (null is a value each field defines). No per-field mixing.
4. **Switches on things from above are Hide switches** at that level. "Agent: off" is ✕ in the Agents row.
5. **Each control needs its tick:** editing needs the thing's `set`, "Override here" needs Make, "Use inherited" needs
   Link.

```tsx
// a project's session defaults row
const nearest = useNearest(SessionDefaultsKind, project);
if (nearest.kind === "unavailable") return <Row>{t("setNearerBySomeoneElse")}</Row>;      // rule 1
const here = nearest.kind === "found" && nearest.from.kind === "here" ? nearest : undefined;  // label others with <FromLabel origin={nearest.from} />
const set = here && withTicks(here.ref, "edit");                  // edit: set.set({ defaults }, ctx)
const override = !here && makes && mayMake(makes, SessionDefaultsKind);   // "Override here": makeIn(project, SessionDefaultsKind, { name, input: { defaults } }, ctx)
const held = useWorkspace(project);
const ws = held.kind === "ready" ? held.ref : undefined;           // the project's Workspace reference
const unlink = here && ws && withTicks(ws, "link");               // "Use inherited": unlink.unlinkThing({ thing: here.thing }, ctx), no expect

// a session's Context list: things from above, bare rows included (a Hide holder switches what they can't open)
const above = useManagedThings(session, { from: "above" });
const hide = ws && withTicks(ws, "hide");
<Switch label={row.name} checked={!row.hidden} disabled={hide === undefined}
  onCheckedChange={(shown) => action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))} />

// logins, made or linked from inside the app: login family members, then the family member's sign-in
<AddThing workspace={coding} kinds={[LoginKind]} onAdded={select} onClose={close} />
```

By default a screen is generic: the things at its level with their `Settings` parts embedded, the nearest-stacking
kinds with their `Origin` and "Override here", the Context list of things from above, People. An app imports a kind
only where it pulls a control out of that kind's form (the model chip in the session header).

### What the agent gets in Deploy fix

| Thing | From | Gives |
|---|---|---|
| coding tools | Coding | read, write, edit, bash (direct) |
| logins | Pi, Coding | model providers |
| this device | Pi | the execution environment |
| subagents | Coding | `subagent` (direct) |
| base instructions, project rules | Coding, p3 | prompt sections |
| notes made here | Deploy fix | `notes` namespace (code mode) |
| what it may make | `@make:*` (capped by `makers`) | `notes_create`, `checklist_create`, ... (code mode) |
| the things layer | always, from step 5 | `thing_request` (code mode) |

---

## 21. Views, routes and Super Admin

Which view a workspace opens in, the address every view owns a piece of, Back, home, the View menu, the pane grid,
and Super Admin: everyone's home, Pi's view and the developer's view (decision 175).

### Views

A workspace's views come from two places:
- **Family-wide views** register for the workspace family and are there on every workspace, of any family member, also
  of ones installed later: `workspaceView(self, { view, title, View, route?, nests?, area? })`. Super Admin is one.
- **A family member's views** register with its page part (`views`, section 8); its app view is declared as data
  (`app`), and an entry may name a family-wide view by id (`things.pi` names `things.admin`).

Every view gets `FamilyMemberViewProps<R>`, `{ workspace, route }` (thing, person and group views get `route` the same
way, section 5). **View ids** are typed by hand, the plugin's short name first (`coding.app`, `transcript.session`),
unique among one target's views, of the characters `^[a-z0-9][a-z0-9._-]{0,63}$` (they appear in addresses). `nests:
false` (Super Admin) means the view never runs inside a host (another view showing it, below): resolution inside a host
skips it at every step, and the hosts' View menus leave it out. `area` is `"main"` (the default, under the top bar) or
`"page"` (the whole page, with the corner button, decision 64).

### Which view opens

**Problem.** One workspace can be shown by several views, and by different ones in different places. Example: the
session Hello world (in pi-mono) has its Opens with set to Settings. Clicked in the coding rail it still opens as the
session pane (the app decides there); its own address `/w/<hello-world>` and its Super Admin tab open Settings (Opens
with comes before the inherited app); the pinned app address `/w/<coding>/<hello-world>?view=coding.app` opens the
coding app. Deploy fix has no Opens with, so its own address opens the coding app it inherits. **Rule,** at the page
level, first match wins:
- **the address's view:** a valid `?view=`;
- **the remembered choice:** the person's `views` preference for this workspace (with preferences, step 5; an id that
  no longer exists is ignored);
- **Opens with:** the workspace's own `setView`;
- **the inherited app:** `info.app` (section 8), only if the app's registry (`shows`) lists this family member and
  every one in `info.app.between`;
- **its own view:** its family member's first view;
- **Settings:** the generic Settings view, also for a family member that isn't registered at all (a failed build keeps
  the old code, so a reloading family member keeps its last good view).

- **Inside a Super Admin tab** (the only host that resolves by the order): the remembered choice (with preferences),
  Opens with, its own view, Settings. The inherited app is offered in the tab's View menu. A choice in a tab's View
  menu changes that tab only; with preferences, the menu's "Use as my default" is the only way a tab writes the `views`
  preference, for that tab's workspace.
- **An app's main area never resolves by the order:** it shows its registry entry's `Pane` for the opened workspace
  (section 20). So inside an app, navigation keeps the app's view; the View menu is the way out.
- **Only an address that lacks its view, or names one that isn't valid for this reader (not installed, not offered
  for this workspace, not let in), is resolved:** the resolved id is then written into it in place (below).

### The address: the base owns the front, each view its piece

**Problem.** Views nest: Super Admin shows views in tabs, the coding app shows a session's view, a session's view
shows its things in its own grid. Example: at home Anna has the coding app tab focused, Deploy fix open in it, its
checklist pane focused. The address must name all three, Back must step back through them, and the address pasted
into another browser must land on the same screen. If a view wrote the whole address, the coding app inside the tab
would overwrite Super Admin's. **Rule:** the base owns `/`, `/me`, `/w/<workspace>[/t/<thing> | /p/<person> |
/g/<group>][/settings]` and `?view=`. Everything after belongs to the view shown there, **its piece**. A view never
writes the address: it gets its piece and a way to change it from its **host** (the page, or the view showing it in a
tab or an app's main area; not a host as in section 1, where code runs), and declares the piece's shape. A view
that hosts others hands each the part after its own segments, through the same API, so a view doesn't know whether it
is the page's view or nested in a tab.

```ts
// /v1/web: what a view gets from its host, and how it declares its piece
type ViewRoute<R> = {
  readonly value: R;                                       // this view's own segments, parsed
  readonly inner: readonly string[];                       // what follows: the hosted view's piece
  go(value: R, inner?: readonly string[]): void;            // a history entry; `inner` omitted is []
  replace(value: R, inner?: readonly string[]): void;       // in place (a close, a resolution, a fallback)
};
type RouteShape<R> = {
  parse(segments: readonly string[]): { value: R; inner: readonly string[] } | undefined;   // [] is the view's start
  format(value: R): readonly string[];
  opens?(value: R): Target | undefined;                    // the target a value opens: the View menu's owner
};
type OnPiece = (piece: readonly string[], how: "push" | "replace") => void;
type FamilyMemberViewProps<R> = { readonly workspace: string; readonly route: ViewRoute<R> };
type AppEntry = { readonly familyMember: string };          // an app's registry entries extend it (section 20)
type AppRegistry<E extends AppEntry> = Registry<readonly E[], ReadonlyMap<string, E>>;   // a view entry's `shows`
function composeAppEntries<E extends AppEntry>(table: RegistryTable<readonly E[]>, context: ComposeContext): ReadonlyMap<string, E>;

<HostedView target={target} view={viewId} piece={piece} onPiece={onPiece} />   // host a registered view
const route = useHostedRoute(shape, piece, onPiece);                           // a typed route for a component
type ViewHost = { openTarget(target: Target, face?: "view" | "settings"): void };
const host = useViewHost();      // host.openTarget(target, face?): show another target where this host shows targets
```

- **Each host keeps the piece where it lives:** the page host gives the top view the address's piece and maps
  `onPiece` onto the address; Super Admin gives the focused tab its piece from the address and an unfocused tab its
  stored piece (a `go` from an unfocused tab focuses it and pushes; a `replace` only updates the stored piece); an app
  gives its opened workspace's `Pane` `route.inner` and maps a push onto `route.go(open, piece)`, a replace onto
  `route.replace(open, piece)`.
- **Another target:** `useViewHost().openTarget(target, face?)` asks the nearest view host; the page host's default
  navigates (a history entry) to the target's own address, Super Admin opens or focuses that target's tab.
  `HostedView` passes the host down, and a host that shows targets itself wraps its parts in `ViewHostProvider`.
  (Chord React's `useHost` and `HostProvider`, re-exported by `/v1/web`, keep their meaning: a Chord host.)
- **An ordinary view without `route`** gets `ViewRoute<undefined>`: segments the address carries for it are replaced
  away. (An app view declares none either, but its first segment is the base's: its `route.value` is the opened id.) A
  malformed piece (a parse that fails, an id of the wrong shape) falls back to the view's start with a replace; nothing
  throws.
- **Reserved first segments:** after `/w/<ws>` the base reads `t`, `p`, `g` and `settings`; a view's piece never
  starts with one of them.

The pieces of the built-in views:

| View | Its segments | Then |
|---|---|---|
| Super Admin (`things.admin`) | the focused tab's key: `w.<ws>`, `t.<ws>.<thing>`, `p.<ws>.<person>`, `g.<ws>.<group>` or `plugins`, with its view `~v.<viewId>` or `~settings`; on a phone a tree level `w.<ws>~tree`, `~above`, `~people`, `~archived`; none: no tab focused | the focused tab's view's piece |
| an app view (`coding.app`) | `open`: none (the app's start), or one workspace id; read by the base for every app view | the opened workspace's `Pane`'s piece |
| a session's view (`transcript.session`) | its focused pane: none (the transcript), or a thing's id | that pane's view's piece |

**A session's panes.** The session view's grid is the transcript plus the panes the person opened, per device. A pane
hosts its thing's first view (its kind's or family member's, else the generic Settings view) through `HostedView`, with
the rest of the piece; the address names the thing and that view's piece, never a face. One rule decides what may
render, for "Open beside", a tool card's thing name, a copied link and a live change alike: the thing's row (from
`useThings` or `useLocate`) has `letIn` and isn't hidden. A valid id that isn't open in this device's grid opens there
and takes the focus; an ineligible one (denied, gone, hidden, or a bare row, also for a manager) gets a neutral "Not
available" pane, naming nothing, until the person closes it; only an id of the wrong shape falls back to the
transcript with a replace.

**Addresses pin their view.** Every navigation writes the resolved view id: `?view=` on every page-level address of a
target shown by a view (not `/`, `/me`, home's pieces or the Settings face, `/w/<ws>/settings`), `~v.<viewId>` or
`~settings` in a tab key (a denied tab key has none). An address without it (typed, an old link, Go to's input) is
resolved by the order and replaced in place, no history step. So every history entry and every copied link names its
screen, whatever the reader's own preferences; a reader without that view (not installed, not let in, not shown by the
app) falls back by the order.

**App addresses.** Problem: an app's piece starts with the workspace it opens, but a guest of one session can't read
the app's workspace to learn which app it is. Example: Kim, a guest of Deploy fix only, opens
`/w/<coding>/<deploy-fix>?view=coding.app`. Rule: an app view declares no `route`; its piece is `open`, then the opened
workspace's `Pane`'s piece, read by the base without the app's code. Reading `/w/<F>/<piece>?view=<V>`, V an app
view, takes at most two keyed reads:
1. the piece names `open` = O and the reader may read O: `info.app(O)` decides. Its `view` is V and its `workspace`
   is F: the canonical form; the app runs at F with `workspace` = `info.app(O).highest` (Kim's: Deploy fix) without
   reading F;
2. otherwise the reader must be able to read F (else denied): if F's family member declares `app: V`, the address is
   taken as it is and O is checked (below), so a session of another Coding workspace shows this one's start, with a
   replace, never a rewrite;
3. if F only inherits V (`info.app(F).view` is V: chosen in the View menu on F, or resolved for `/w/<F>`), it is
   replaced in place with `/w/<info.app(F).workspace>/<F>/<piece>?view=V`, a piece already starting with F not
   repeated;
4. else V isn't a view of F: the order resolves it.

So an app link always names the app's own workspace, the same for every reader, and keeps working when the reader's
presence grows (ids above aren't secret, section 8). The reader must be present somewhere on the path from the app's
workspace down to `open`; present in none: denied. **The base checks the opened id** before the app renders, the same in
a Super Admin tab as full page: it is valid only if its `info.app` names this app's view and this app's workspace and
the app's registry lists its family member and every one in `between`. An invalid one is replaced, and the new address
is admitted before anything renders: a reader present in F gets the app's start (`/w/<F>?view=V`); one who isn't gets
O's own address, resolved by the order with its view id written (`/w/<O>?view=...`; the inherited-app step no longer
applies, since the app doesn't show O: a session opens its transcript, else Settings); only a reader who can't read O
either is denied. So a guest whose session the app stops showing keeps the session. The same holds for a cold link and
in a Super Admin tab. The base keeps following the check: a registry contribution going while its workspace is addressed
applies it again. So an app view gets only a valid `open`, or none, and never checks it itself.
`useInheritedApp(workspace)` is the same check made public, used by the base's app route, the order's inherited-app step
and the View menu.

| Shown | Address |
|---|---|
| home, nothing focused | `/` |
| home, the coding app tab, Deploy fix open, its checklist pane focused | `/w.<coding>~v.coding.app/<deploy-fix>/<checklist>` |
| home, the OpenAI login's tab on Settings | `/t.<pi>.<openai>~settings` |
| Super Admin opened on Coding, p3's tab on Settings | `/w/<coding>/w.<p3>~settings?view=things.admin` |
| the coding app full page, Deploy fix, its checklist | `/w/<coding>/<deploy-fix>/<checklist>?view=coding.app` |
| Kim's invite link `/w/<deploy-fix>` (Deploy fix has no Opens with), after its resolution | `/w/<coding>/<deploy-fix>?view=coding.app` |
| home, p3's tab with the coding app it inherits chosen in its View menu (still p3's one tab) | `/w.<p3>~v.coding.app/<p3>` |

### Back, reload, links

Back is the browser's history on every device (the browser's button, a phone's back gesture), so every Back step is an
address, desktop and phone alike:

| Action | History |
|---|---|
| open or focus a tab, switch View/Settings or the view, navigate inside an app, Go to, a phone chip switch | a step |
| open a thing beside the transcript (it takes the focus) | a step |
| close a tab or a pane (the focus goes to the next, else the host's start) | no step: replaced |
| resolve an address lacking its view, canonicalize an app link, fall back from a malformed piece | no step: replaced |
| open tree nodes, drag, resize, collapse the tree | nothing |
| open a phone tree level (`w.<ws>~tree`, `~above`, `~people`, `~archived`) | a step |
| a phone tree level's address opened at desktop width | replaced: Super Admin's address without a tab, that node opened and selected |
| a tab's or pane's target is revoked or gone | nothing: it shows "Not available" and stays until closed; Back to a closed tab reopens it |
| open a sheet or dialog | a step without a new address (below) |

- **Sheets** are the one exception: a modal sheet's entry has the same address and a marker in the history's state.
  `useSheet()` is the only code that pushes, pops or reads such entries (each hook's ids its own): `open(id)` pushes
  one, Back or `close()` closes the topmost (a second close meanwhile is ignored), `finish(navigate)` pops every sheet
  entry, waits for the popstate, then navigates, so no sheet entry outlives its sheet; landing on a sheet entry whose
  sheet isn't open (Forward, a reload) goes back to the base entry, so a reload never shows a stale dialog.
- **Only the focused path is in the address.** Which tabs are open and how grids are split is the person's, per device
  (below); each unfocused tab keeps its hosted piece there. A reload on the same device restores the grids and focuses
  what the address names; another device or person gets their own grids plus the named tab.
- **A deep-linked or restored tab knows only ids:** it finds its target with `useLocate` (section 14), never by paging
  lists: `path` opens and pins the tree's ancestors, `row` draws the tab.
- **Fewer ticks:** not present in the addressed workspace: denied, as any address (an app address is decided by its
  path rule above). Present but not let in on a tab's target: the tab is "Not available" with a lock and names
  nothing (title, chip and close label too): a denied target's name and kind never reach the DOM. The one exception is
  section 14's: a bare row opens a tab for a Manage ticks holder, showing its Who may only; a Hide or Link holder gets
  the row's actions, no tab. A tab of Super Admin opened on a workspace W locates its target under W (`under`).

### Home

`/` shows the base's **home view** over all the person's topmost workspaces (`useRoots()`; the owner's is Pi), for
everyone, with its piece after `/`. One per install, registered with `homeView(self, { View, route })` and given
`{ route }` without a workspace: Super Admin. Start in (section 16) redirects only a page load that starts at `/`;
navigating to `/` inside the page shows home.

### The View menu

The top bar's View menu belongs to the workspace the shown view shows: the page's top view's `RouteShape.opens(value)`
when it has one (an app's opened workspace: the coding app with Deploy fix open shows Deploy fix's menu), else the
page's workspace. Only the top view's `opens` counts; the chrome never parses a view's segments. It lists the
family-wide views, the family member's own views, the inherited app view if that app shows the workspace, and Settings,
each once; on Pi only the family-wide views and Settings; at home none. **Choosing** pushes the address with the chosen
view's id, never `setView`; with preferences it also writes `views` for that workspace (step 5). **Settings** is the
base's Settings face (`/w/<ws>/settings`, `~settings` in a tab) and stores nothing.

### The pane grid

`PaneLayout` (the layout plugin's `layout.panes`, section 18) is the one pane grid every view uses: splits and tab
groups when wide, chips when narrow, chosen by its own width (a grid in a 300 px tab shows chips). **Grids nest:** a
view in a tab keeps its own grid, the outer grid never absorbs a hosted view's panes, and a drag stays within its own
grid (drop targets are scoped to their layout). A pane has a header row (`Pane.header`); tabs close by ×, middle click
or a menu (Close others, to the right, all); an overflowing tab bar shows "+n"; a host may accept drops from outside
(`onExternalDrop`, a typed payload: Super Admin's tree nodes). On a phone a swipe acts on the innermost grid under the
finger only.

A grid's layout is the person's, per device and host: Super Admin's per workspace it is opened on (home its own), a
session's per session, in page state and one browser-storage record per grid (`p4.grid.<person>.<key>`,
`{ lastUse, tree }`). A record whose target is denied when met is dropped; on a quota failure the person's records are
evicted least recently used first until the write fits, and if it never fits they are written back and the grid stays
in page state.

### Super Admin

The full tree on the left, what you open on the right, in a pane grid. It is the home view, a family-wide view
(`things.admin`, `nests: false`) and Pi's own view; there is no launcher. It is also the developer's view: make a
workspace, open it with a plugin's view, change the plugin, apply, and watch the tab reload in place, without leaving
it. Opened on a workspace W (`/w/<W>?view=things.admin`) the tree starts at W; at home at the person's roots.

- **The tree** loads per open node (a closed node holds no list); every group pages with its own "more" and shows no
  count. An open workspace lists:
  - the workspaces right below the caller is present in (`useChildren(ws, { archived: false })`); a child archived from
    above stays, greyed, marked "archived", never naming the workspace above;
  - **Archived**, a fold: the children archived by their own mark (`useChildren(ws, { archived: true })`; at home
    `useRoots({ archived: true })`); a closed fold runs nothing;
  - the things linked here (`useThings`; for Hide, Link and Manage ticks holders the management listing, bare rows
    marked);
  - **From above** with **Hidden** folded inside (Hide holders only), one paged list: the management listing from above
    for Hide, Link and Manage ticks holders (so a Hide holder reaches an inherited thing they aren't let in on and hides
    it), else `useThings(ws, { from: "above" })`;
  - **People**: `useWorkspacePeople(ws)`. A session's named agent is a party row, not a thing: a click opens its
    session's tab when the reader is present there.

  Nodes the caller isn't present in are left out; fixed things carry a lock; the focused tab's node is highlighted, its
  path pinned from `useLocate` until its parents' pages load. The tree pane collapses to a rail.
- **Actions** (a node's ⋯ menu or right click; a sheet on long press on a phone) show only when the reference has the
  member their tick gives, so nothing is offered and then refused (the table below).
- **Tabs:** one per target in the grid, keyed by the target only (`w.<ws>`, `t.<ws>.<thing>`, `p.`, `g.`, `plugins`);
  its face and the last piece of each face are the tab's state, so a View | Settings switch keeps the tab and restores
  that face's piece. The focused tab's face and piece come from the address (Back and Forward render what the entry
  names), and its stored state follows the address; focusing a tab pushes its face and piece from storage; `openTarget`
  on an open tab with no face, or with the face it shows, keeps its face and piece. A click opens the target's tab or
  focuses it; Ctrl/⌘-click or the split button opens it to the side; tabs close only by hand. A tab's header has the
  target's name, **View | Settings**, and a View menu when the target has more than one view or inherits an app. A
  workspace's tab opens by the order inside a tab, a thing's its kind's or family member's view (a kind with none:
  Settings), a person's or group's its view, a bare row Who may only; an app view runs in its tab as it is, its rail and
  its grid nested. Choosing the inherited app keeps the tab the target's (`w.<p3>~v.coding.app/<p3>`). Super Admin wraps
  each tab in a `ViewHostProvider`, so a `SettingsButton` for session S inside Coding's tab opens S's tab on Settings.
  An archived workspace's tab shows an "Archived" or "Archived above" chip. No place crumb, author or agent badge.
- **A workspace archived while it is shown** stays shown: a page or a tab showing it, its own view full page and the
  workspace an app has opened (the coding app's session) alike, keeps it and its address, and the "Archived" chip
  appears live; the tree moves its node into the parent's Archived fold and the coding rail moves its row to Archive.
  Restore removes the chip. Example: Anna archives Deploy fix while Leo has it open in the coding app; Leo keeps
  reading it, marked "Archived". Archived changes no access, so nothing becomes unreadable (Mario).
- **Plugins (owner only):** a Plugins node at the top of the owner's tree and a Plugins tab: each plugin with its root
  and state (needs install, failed, changed, loaded: the first that applies, so a failed build Chord keeps dirty reads
  "failed · changed since"), Apply, the last apply's outcome per host (the server, each worker, the page build), each
  failure's lines as Chord gives them (`file:line:column: text` where the build located it), discovery's problems, and
  a banner when base code changed: "Restart needed" with the files (section 2). A top-bar chip ("2 plugins changed")
  opens the tab. A failed build keeps the old code, so every tab keeps its last good view; the owner sees the error
  above it. The data is the owner's remote object `control.plugins` (the control plugin's contract, admitted for the
  owner only): `plugins`, `problems`, `marks` (`dirty`, `install`, `set`, and `base`, the changed base files),
  `failedAtStart` (current failures on hosts that run), `lastApply` (recorded by the base's one apply path, which
  `apply()`, `p4 apply` and an agent's shell share, so it outlives its requester and a restart) and `apply()`.
- **Phone** (below 48rem): the tree is drill-down lists, one level per address (`w.<ws>~tree`, and From above, People
  and Archived as levels of their own); a tab fills the screen under one chip row of the open tabs, a hosted grid adds
  its own; View | Settings and the tab's View menu move into the top bar's View sheet ("This tab", filled through
  `TopBarSlot`, beside "This workspace", the page's menu); at most two chip rows sit above content.

Super Admin's actions:

| Action | On | Needs | Does |
|---|---|---|---|
| Open | anything | let in; a bare row: Manage ticks (its tab shows Who may only) | opens or focuses its tab |
| Open to the side | anything let in | let in | its tab in the other group |
| Go to | anything let in | let in | its own address, full page, keeping an open tab's hosted piece; Back returns |
| New | a workspace | Make (`makes` not empty) | `AddThing`: workspace family members first, then kinds |
| Add existing | a workspace | Link here | `AddThing`'s link side, `linkThing({ thing, without? })` |
| Rename | a thing linked here; a workspace right below | Rename (a workspace: in its parent) | `renameThing` |
| Move to | a thing linked here, not fixed, not a bare row | let in on it; Link here and at the destination | `moveThing` on the destination; Move here or Link here for a `workspaces: "many"` kind; also by drag and drop |
| Hide here / Show | a thing, person or group from above | Hide; Manage people | `hideThing`; `hideParty` |
| Delete, or Remove from here | a thing linked here, not fixed | Link here | Delete when `onlyHere`, else Remove; `unlinkThing({ thing, expect })` |
| Delete | a workspace right below | Link in its parent | `unlinkThing({ thing, expect: "delete" })` on the parent |
| Archive / Restore | a workspace right below | Link in its parent | `archiveThing({ thing, archived })` on the parent; no confirm |
| Who may | any thing, the workspace itself | Manage ticks (others let in: read-only; a bare row: Manage ticks only) | `ShareAndTicks` |
| Invite, Make group | a workspace | Manage people | `Invite`, `makeGroup` |
| Copy link | anything let in | let in | the tab's address in the home form |

Moving a workspace is not offered. Confirms name no counts (a count walks things the caller may not see): "Delete
“Kids' corner”? It goes with everything in it: the workspaces and sessions below, and every thing linked only there,
including ones you can't see. Things also linked elsewhere stay there. This can't be undone." A refusal is shown as the
server words it ("Vault in use: a secret in a vault below belongs to something that stays elsewhere.", section 15).

### The chrome

A shell around whatever view the address shows: the top bar (wordmark, breadcrumb, workspace switcher, View menu, the
owner's Plugins chip, connection, account menu), the corner button no view can hide (decision 64: on an `area: "page"`
view it carries the breadcrumb's way up, the View menu and the account menu), and the area the view draws in. The
breadcrumb is the View menu's workspace and its ancestors up to the person's topmost one, under the hidden-names rule
(hidden at home); each crumb and the switcher's entries navigate to the workspace's own address. The chrome knows
nothing of Super Admin or apps beyond the routes and views above.

---

## 22. Deleting a thing

What happens when a thing goes, and why a kind writes nothing special for it. This is the things layer's internal
mechanism; the API a kind uses (its `deleted` hook) doesn't change, and the mechanism can be improved later without
touching kinds ([ERNDL-1240 Things layer pass: deletion (late writes), performance at scale, simplification](https://linear.app/earendil/issue/ERNDL-1240)
holds the known limits, the measured alternatives and a later pass over the things layer).

### The problem

Two stores are involved: the things store says whether thing N exists; the kind's store holds N's data. They can't
commit together. A call on N that is still running when N is removed can write after the kind's `deleted` hook cleared
N's data, and that row would stay forever.

### What the things layer does

1. **Removal:** the commit that removes N also starts N's delete (`things.retire`, a persisted job of the things store
   keyed by the thing: Chord's intent, run and finish, §15 of its design).
2. **First run:** the job's run calls the kind's `deleted` hook (it clears N's data; it must be safe to repeat), once a
   plugin serves the kind; a hook that throws is tried again with backoff, and a run cut off by crashes waits for new
   code before it runs again.
3. **Running calls:** `thingServer` counts the calls currently running on each thing (every method of the thing's
   objects, for every caller; the things store counts its own hook calls the same way). If calls on N ran while the
   hook ran, the run runs the hook again when the last of them has ended, until a run had no call beside it. Then it
   finishes. A late write is therefore removed by the next run.
4. **Restart:** a run cut off by a restart is run again at the start (nothing from before a restart still runs).
5. **Server callers:** the server's admission on a thing denies once the thing's row is gone, so server code holding
   an old reference can't start new calls on a removed thing.

Cost: about 120 ns per method call for the counter; one small entry per thing while calls run; normally one hook run
per delete. The kinds' own gone tables (notes, checklist, canvas) go.

### Rules for kinds (`thing-practices.md`)

- **Await what you start** in a method: work started and not awaited isn't counted, so its write could land after the
  last run.
- **Background work only updates rows that still exist** (read the row in the transaction, update it if it's there).
  A put for a thing happens only in a call on the thing or in its hooks. Writes outside calls (a routine, a job, server
  code with a stored id) aren't counted; on main they all follow this rule (the credential refresh and worker reports
  update existing rows).
- A thing object's own routines write updates only, for the same reason.

---

## 23. Data

- **Until p4's first deploy, p4's contracts and tables change in place at version 1** (decision 144): stored data may
  be wiped, nobody writes migrations. p4's first deploy is p3-base switching from p3 to p4, once p4 can sign in and
  show its chrome; until then p3-base runs p3, and p4's data starts fresh at the switch.
- **From p4's first deploy** (decision 125): every change bumps its version: a table's with `evolveTable`; a kind's
  change, of its members or its ticks, is its next version (below); a contract's change, its `evolve`. The decisions
  that set a date for this (Monday 2026-11-30) keep their text as records of their time.
- **A thing's data lives as long as its thing:** `deleted` clears it, and runs again after calls still running at the
  delete have ended (section 22).

**A kind's next version.** A kind has one version, its Chord contract's. Its next version is written with
`Prev.evolve((e) => edits, data?)`, which returns the next kind: the edits are Chord's `evolve` edits on `Prev.contract`
(member edits, and tick edits: `addTick(name, { label, gives? })`, `removeTick(name)`, `renameTick(from, to)`,
`changeTick(name, { label })` or `changeTick(name, { gives, label? })`,
`splitTick(from, { to1: { label?, gives? }, ... })` (a kind's ticks carry a label; Chord's own `addTick` takes it
optional and refuses an empty `changeTick`), each the last word on its
tick in that version), and `data` is the things layer's own data that changes with it (`for` of a new or renamed tick,
`defaultTicks`, ...). The new kind's `contract` is `evolve(Prev.contract, edits)`; its plugin registers the newest kind
with `thingServer`. A family's next version is the same family: its member declarer made from the next kind, its
members declared (and checked) against the next version's ticks.

```ts
// canvas/contract.ts: version 2 drops the unused Export tick
export const CanvasKind = CanvasKindV1.evolve((e) => e.removeTick("export"));
```

- **Tick rows follow the history.** Each row records the kind's version it was written at. On load the access index
  reads an older row's tick through Chord's `tickMapping(Kind.contract, row.version)`: a renamed tick reads under its
  new name, a split tick gives each of its targets, a removed one counts for nothing; a tick name the row's version
  never had stays kept and ignored (decisions 82, 91); a version the history lacks (newer than the code, or before a
  new history base) fails closed (decision 177): a given row counts for nothing, a withheld row withholds every tick of
  the kind from its party there (a downgrade never lifts a ✕), each reported once. Rows are written back at the current
  version with their next write. While the index reads a thing's rows at another version than the registered kind's
  (its plugin just reloaded), callers are denied briefly, "catching up".
- **Older consumers.** A plugin pinned to an older version of a kind (section 2) still binds where the kind accepts
  that version: the provider computes that version's granted set from the current grant, and the consumer expands
  nothing.
- **A new history base** (a params change, a plain member becoming given or the reverse) is a new `defineThing` with
  an explicit version: tick rows written before it count for nothing (section 3: decide what each tick gives in
  version 1).

The tables this rework adds or changes in the things store (main's names style; columns as they serve the sections
named):

| Table | Key | Holds |
|---|---|---|
| `things.ticks` (`things.ticks` on main, renamed) | (as on main) | its `ticksVersion` column becomes `version`: the kind's version the row was written at (above) |
| `things.things` (changed) | `thing` | adds `familyMember` (its name), `version` and `fingerprint` (the family member's declaration its config was written under: its version and its config schema's fingerprint, `""` without a config; at the make, then by `writeConfig`) and `config` (JSON, the family member's readable config; `{}` for a `defineThing` kind and for a member whose make input brings none), section 7; and `linkCount` (the links it has in all workspaces, kept by the store in the same commit as each link, unlink and workspace clear: a fact that decides no access, decision 176) |
| `things.workspaces` (changed) | `workspace` | adds a workspace's own archived mark (section 8): `archivedBy` (who archived it, a `Source`, `null` when not archived: what tells the mark) and `archivedAt` (when, 0 when not) |
| `things.links` (changed) | (as on main) | adds the index `by_kind` (`workspace`, `of`): one `stacking: "nearest"` thing per workspace, checked by key at make, link and move |
| `things.seeds` | `workspace`, `kind`, `seed` | the seed key and its thing, or `removed` (section 8) |
| `things.requests` | `request` | workspace, kind, family member, `why`, the asker, the derived reply address, a server request's plugin and key (unique while open), the `RequestOutcome` and whether it was delivered (section 13) |
| `things.approvals` | `approval` | session, tool task, the signal's key, rule and version, normalized arguments, workspace, `why`, the answer and responder, whether it was delivered; one active per task and rule (section 12) |
| `things.secrets` | `token` | vault and owner; `reserved: true` while the owner isn't made yet (a vault reservation), section 15 |
| `things.preferences` | `person`, `key` | the value (JSON) and the preference version it was written at (section 16) |

What is due after a commit is a persisted job of the things store, never a table of its own: a removed thing's delete
(`things.retire`, section 22, carrying the family member, its version and fingerprint the thing was at: a delete waits
for a member that reads it, section 7), a cut workspace's removal (`things.remove`), the telling of a cleared
workspace's kinds (`things.gone`) and a removed person's sign-outs (`things.sign-out`); main's tables
`things.pending`, `things.removing`, `things.gone` and `things.sign-outs` go. A make is two jobs of the store (section
4), each only when a part has the hook: `things.making`, started in a commit of its own before the first `making` and
settled when the make commits or is undone (cut off by a crash or a stop, its finish starts `things.retire` for every
part with a `making` hook, in its own transaction, unless the thing committed); and `things.made`, started in the
make's commit with the thing's kind, family member, version and fingerprint, the resolved non-secret input and the
source, its attempts and last error in the run's state.

---

## 24. The notes plugin, end to end

Sections 3 to 6 show the kind, the store's members, the facets and the shape of `implement`. This section adds what
they don't: the store's tables and a named query, `implement` with the authors' names, and one tool.

The kind's types (`contract.ts`): `NoteText`, 1 to 10,000 characters; `Note { id, text, at, author }`, where `at` is
when it was written last (ms, unique in its notebook) and `Author` is a person with their name now, a session's agent,
or the server; `NotesOrder`, `"newest" | "oldest"`; `NotesPage { order, rows, next? }`, whose `next` goes into `after`.

### `notes/store.ts`: tables and a named query

```ts
/** A note as stored: the author as their admission said (a person's id, not their name). */
export const StoredNote = obj({ id: str(), text: str(), at: int(), author: Caller });

const Rows = defineTable("notes.rows", {
  version: 1,
  columns: { notebook: str(), id: str(), text: str(), at: int(), author: json(Caller, { version: 1 }) },
  key: ["notebook", "id"],
  indexes: { by_time: ["notebook", "at"] },
});
// Orders ("notes.orders"): { notebook, order }, keyed by notebook.

host.serve(NotesStore, (_params, self) => {
  const rows = self.table(Rows);
  return {
    notes: self.queries(rows, { map: ({ id, text, at, author }) => ({ id, text, at, author }), reads: ["id", "text", "at", "author"] }, {
      of: ({ notebook, order }) => query(Rows).where((n) => eq(n.notebook, notebook)).orderBy((n) => n.at, order === "newest" ? "desc" : "asc"),
    }),
    clear: ({ notebook }, ctx) => self.tx(async (tx) => {          // `deleted` calls it; safe to repeat (section 22)
      tx.deleteWhere(rows, (n) => eq(n.notebook, notebook));
      tx.delete(orders, { notebook });
      return null;
    }, ctx),
    ...
  };
});
```

- `add` and `edit` give the note an `at` of now, or just after the
  notebook's newest note, so `at` stays unique in a notebook (one row read through `by_time`). `edit` and `remove`
  refuse a note the notebook doesn't have (removed meanwhile, or another notebook's).
- `making` adds the first note when the make step gave `text`, with the author `callerOf(by)`: a person or an agent
  as itself; a thing, a sign-in provider or a plugin as the server. `deleted` calls `clear`.

### `notes/server.ts`: the list with its authors' names

```ts
const PAGE = 50;          // notes per page
const AUTHORS = 1_000;    // distinct authors of the loaded notes that get their names; past that a person shows by id

// in implement: `list: () => (loaded = notesList(self, store, people, thing)).value`, people = self.get(People, {})
/** A `listOf` member: it and every read declared here are followed only while the caller watches `list`. */
function notesList(self: Self, store: Reference<typeof NotesStore>, people: Reference<typeof People>, notebook: string): NotesList {
  const args = self.derive([orderOf(self, store, notebook)], ([order]) => ({ notebook, order }));   // a new order restarts at page one
  const list = self.list("notes", [[store.notes.of, args]], { first: PAGE });
  const ids = self.derive([list.value], ([{ rows }]) => ({ persons: personsOf(rows).slice(0, AUTHORS) }));   // each once, sorted
  const persons = self.liveQuery(people.persons.ofIds, ids, { first: AUTHORS });
  let naming = { names: [] as readonly PersonName[], map: namedBy([]) };          // a join: mapped again when the names change
  const value = self.derive([list.value, persons], ([{ rows, moreAfter }, found]) => {
    if (naming.names !== found.rows) naming = { names: found.rows, map: namedBy(found.rows) };
    return { rows: naming.map(rows), moreAfter };                               // `mapShared`: each note object named once
  });
  return { value, more: (ctx) => list.more(ctx) };
}
```

- **A change costs what it changed:** the list keeps an unchanged note's object, and `namedBy` (Chord's `mapShared`)
  names each note object once, so a note added builds one named note; the same authors are an equal value, so the
  names query keeps its arguments.

- **`order`** is the stored row, `"newest"` while none was set: an ordinary live read for a caller with Read, watched or
  not. The list and its names sleep while nobody watches `list`, and `more` then does nothing.
- **After `setOrder`** the Settings part shows the new order at once; the list follows on its next read, keeping the
  order it read its rows in.
- **`page`** is read now, not followed (what an agent's tool pages through), in the order stored now, with names read
  once. Its `next` names its order; an `after` of another order is refused ("the order changed; read again from the
  start").

### `notes/worker.ts`: one tool

```ts
const Change = union([
  obj({ kind: lit("add"), text: NoteText }),
  obj({ kind: lit("edit"), id: str(), text: NoteText }),
  obj({ kind: lit("remove"), id: str() }),
  obj({ kind: lit("order"), order: NotesOrder }),
]);

/** notes_write: add, edit or remove a note, or set the order, in a notebook the agent may write. */
function notesWrite(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_write",
    description: "Changes a notebook you may write (`notebook` from notes_list): `change` adds, edits or removes a note, or sets the order.",
    parameters: obj({ notebook: str(), change: Change }),
    structuredOutputSchema: obj({ id: opt(str()) }),
    execute: async ({ notebook, change }, _api, context) => {
      const write = withTicks(find(things, notebook, "write").ref, "write");   // read at the call
      if (write === undefined) throw forbidden(`notes: you may not write ${notebook}`);
      const result =
        change.kind === "add" ? { id: await write.add({ text: change.text }, context) }
        : change.kind === "edit" ? (await write.edit({ id: change.id, text: change.text }, context), {})
        : change.kind === "remove" ? (await write.remove({ id: change.id }, context), {})
        : (await write.setOrder({ order: change.order }, context), {});
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}
```

- **`find(things, id, may)`** looks among the notebooks the tool was offered for (those it may `read` or `write`, as
  published) and answers any other id as the model's mistake, an `invalid("args", ...)` naming what it may do there and
  pointing to `notes_list`.
- **The other tools:** `notes_list` (each notebook's `id`, `name`, may `read`, may `write`; `replay: "safe"`),
  `notes_read` (a page via `page`, checked at the call; `next` goes into `after`; `replay: "safe"`; output `NotesPage`),
  `notes_create` (`session.make(NotesKind, { name, input })`, optional first note `text`; output `{ id }`).
- **Page side:** the full `NotesView` (`notes-view.tsx`) also wires `more`, `edit`, `remove` and `action.error`;
  `NotesSettings` (`notes-settings.tsx`) shows nothing without Read, the order as text without `setOrder`, else an order
  picker.

---

## 25. Open points

What is still to decide, with whom, and the problem each decision solves.

1. **Request claims and approval items (Armin,
   [ERNDL-707 Inbox (questions, approvals, notices)](https://linear.app/earendil/issue/ERNDL-707); sections 12, 13).**
   Several people may answer one request: Anna and Leo both start the OpenAI sign-in a session asked for, and one of
   them wastes it. Claims would stop that, at the price of a claim nobody finishes.
2. **Per-person vaults (Caren, [ERNDL-1092 Settings: secrets](https://linear.app/earendil/issue/ERNDL-1092);
   section 15).** A vault is chosen by where a thing is made, so secrets follow workspaces, not people: Anna's GitHub
   token stored in the Family vault sits beside Leo's, and Anna can't keep hers in her own keychain.
3. **Export and import ([ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238); section
   17).** Only the hooks and the HTTP transport are settled: who may export, what a workspace export holds and how a
   failed import is staged are not. Moving the coding workspace to another Pi needs all three.
4. **A remote machine's worker part ([ERNDL-731 pi-env and devices](https://linear.app/earendil/issue/ERNDL-731);
   section 7).** A family member's worker part gets no config, since an agent holding a machine with Work only isn't
   granted it, so an SSH host's `env` on the worker can't reach the server's connection. Moving a conversation to a
   build box needs it.
5. **Which calls the coding tools gate
   ([ERNDL-1281 Approvals: gates before a tool runs](https://linear.app/earendil/issue/ERNDL-1281); section 12).**
   Section 12's rule gates every `bash` call as an example; gating all of them would make the agent ask for every
   `ls`, gating none leaves `rm -rf` unasked. The tools plugin's real rule is undecided.

---

## 26. What changes from main

| Main | Target |
|---|---|
| `defineThing` with `settings`, `defineWorkspace` | `defineThing` without settings; `defineThingFamily`; workspaces are family members of `things.workspace` |
| `serveThing` + a separate store object | `thingServer` + the plugin's store object (the store stays); members a tick gives as builders |
| `ThingParts`, `Views`, `PluginTitles`, `MeSections` contributions | `thingPage`, `thingFamilyMemberPage`, `pluginTitle`, `personView`, `groupView`, `preferenceView` |
| `thingHarnessPart` + `ThingHarnessParts` | `thingHarness`, with `namespace`, `gates` |
| no code mode in main's harness | code mode installed (`models: false`); kind tools deferred, `structuredOutputSchema` |
| `settings`, `configure` hook, `settingsOf`, `ThingSettingValues`, `Workspace.configure` | gone: state, methods and ticks; `Workspace.renameThing`, `setView` |
| `@open`, the Access column, `noAccessForAll` | gone: at least one tick lets in; workspaces let in by presence; each kind gives people the tick that means something (machines Use, logins Manage) |
| Configure, Manage access | Rename, Manage ticks (`setTick`); the owner's Manage ticks can't be withheld; agents holding Manage people or Manage ticks use them directly |
| cell click: given/withheld → reset | the cycle none → given → withheld, offered transitions only; `toggle` for switches |
| ✕ on Agents removes one route | ✕ on Agents vetoes every agent route |
| `MachineTypes`, `LoginProviders`, `LoginCatalogs` registries | family members of their families |
| machines: `everyone: []` with `@open` | people's Use, `everyone: ["use"]`; Work stays a tick that gives no member |
| session kind with Read/Send/Stop/Manage | session family member; the agent thing `harness.agent`, served on the server; the transcript stays on the worker; `Session({ id })` stays |
| worker-local `local("harness.agent")` | renamed `harness.runtime` |
| `HarnessSession.moveLocation`, `SessionFacts.moveLocation`, `configureAgent` writing the roster | the agent thing's `setModel`/`moveLocation` behind `steer`, on the server, for people and agents alike, also at spawn; `facts.moveLocation` retired |
| a session default applied on every submit | applied when a conversation starts |
| `harness.subagents`; queued subagent messages withdrawn when Use is withheld | `subagents.subagents`; queued messages are delivered whatever happens to the subagents thing; losing Use only stops offering the tool |
| `Workspace.make({ kind, private, defaults })`, `makes: string[]` | `make(Kind, { familyMember?, name, input, without? }) → { thing }` on each host (the wire method `Workspace.makeThing`), `makes: { kind, familyMembers }[]`, `making`'s `input`, `requires` and `without` |
| `Made.workspace` (the parent, for a workspace) | `made({ workspace /* the new one */, parent })`; seed keys; `fixed`; `info.seeds` |
| `putParty`/`removeParty`, `createInvite`, `makeGroup` spread over `ThingsStore`, `Workspace` | the page's verbs on `Workspace` and `Group` (`invite` with `role`); the server writes behind them internal to the things plugin |
| `thingsOfKind`, `WorkspaceChildren`, `WorkspaceContents`, `Roots`, `UsableMachines`, unpaged | `useThings`, `useLinkable`, `useManagedThings`, `useChildren`, `useRoots`, `useNearest`, `useHere`, `Machines`; paged through the index |
| `SessionRow` per session; pins in the sessions store | `SessionRows`: paged, filtered, live, projected by admission, unread marks per person; pins are each app's preference, read with `SessionRowsOf` |
| one generic tool call view | `toolCard`, a parked state, code mode's card |
| things with no people tick invisible to their managers | the management listing: bare rows for Hide, Link and Manage ticks holders, Who may for Manage ticks holders |
| `Views` registered per kind | family-wide workspace views (`workspaceView`) and each family member's; a View menu, the last choice remembered per person and workspace |
| the navigator; `/` opening the first topmost workspace | home (`/`) is Super Admin over the person's topmost workspaces: the tree and a nested pane grid; Start in only on a page load at `/` |
| a view reading `useRoute`'s `rest` and calling `navigate` with `targetPath`; one view per target in the address | each view's piece through its host (`ViewRoute`, `RouteShape`, `HostedView`; `navigate` for the base and hosts only); nested views, each address naming its view; an app view declared as data (`app: "<viewId>"`, `info.app`, its `shows` registry), `FamilyMemberViewProps` `{ workspace, route }` |
| groups a workspace manages, used anywhere | put in and given ticks only inside that workspace's subtree; its Manage people holders change the members |
| coding tools seeded in Pi | seeded in the coding workspace |
| relative imports into other plugins, "never through /v1/web" | everything through `/v1`, `/v1/server`, `/v1/web`, `/v1/worker` |
| a kind's `kind.ts`; another plugin's kind imported by path | `contract.ts`; built-in kinds through `/v1` (every one is promised), a third-party kind as a pinned dependency |
| `defineThing` generating Chord's `grantable(...)` members and `flags` from its ticks | the ticks are the Chord contract's own (`ticks`, giving members and ticks); `granted` holds ticks and the members they give |
| `ticksVersion` and `migrateTicks` beside the contract's `version` | one version; tick edits through `Kind.evolve`, tick rows read through `tickMapping` |
| `create.input`, the hook `create`, `ThingParts`' `Create` | make naming: `input` (and `resolved`), the hooks `making` (before the commit) and `made`, `makeThing`, the page part `Make` (`MakeProps`) |
| `Workspace.link`, `unlink`, `hide`, `rename`, `make` | `linkThing`, `unlinkThing` (with an optional `expect`, answering `removed` or `deleted`), `hideThing`, `renameThing`, `makeThing`, and the new `requestThing` and `moveThing` (method names differ from tick names) |
| the agent thing's Archive tick, `setArchived`, the sessions store's `archivedAt` | archived is a workspace's: `archiveThing({ thing, archived })` on the parent's `Workspace` behind Link, `info.archived` (`no`, `here`, `above`), `Things.archivedOf` (section 8) |
| the things store's `pending` table and its runners | persisted jobs of the things store: `things.retire`, `things.remove`, `things.gone`, `things.sign-out`, and a make's `things.making` and `things.made` (sections 4, 23) |
| no requests, approvals, vault, preferences | sections 12, 13, 15, 16 |

---

## 27. The rework order

0. **Chord:** `listOf` and `whileFollowed` (decisions 138, 141), with the reads declared in a followed member's builder
   followed only while it is watched; a base change answered as "restart needed" with the files (decision 139, its
   rebuild reversed by Mario, decision 174); ticks in remote contracts with `evolve` tick edits, `tickMapping` and
   `ticksOf` (decision 172); Chord's shared entries removed, third-party contracts as pinned dependencies (decision
   172).
1. **The things layer:**
   - families and family members (three shared registries, contributed with `thingFamilyMemberServer`,
     `thingFamilyMemberHarness` and `thingFamilyMemberPage`); the `things.pi`, `things.plain` and `sessions.session`
     family members;
   - the agent thing on the server with `SessionConfig` and `SessionAgent`, the worker's route checks and fenced
     `SessionFacts` reports;
   - workspace views and the View menu; presence rules; the tick rules of section 11 (the Who may table, the Share
     modal, management ticks for named agents only, the two warnings); the management listing;
   - private making, `resolved` and `requires`, seeds, `fixed`, `info.seeds`;
   - the lists of section 14 with paging through the index;
   - code mode in the harness; the agent tools `people_manage` and `ticks_set`;
   - every built-in kind promised in `/v1`; third-party kinds as pinned dependencies; `Kind.evolve` and tick rows
     through `tickMapping`;
   - `names.md` and `thing-practices.md` (renamed from `kind-pattern.md`, with the "Leo off" and "Send to a managing
     agent" footguns) follow the new words.
2. **The plugins** onto the new API: notes, checklist, canvas, prompt, providers (the login family), environments (the
   machine family), files, terminals, sessions, harness, subagents, transcript, tools, backup, layout, chrome, sign-in,
   people pages.
3. **Super Admin:** home and the admin view (a family-wide workspace view, `nests: false`) with its tree and nested pane
   grid, the routes and the View menu (section 21); no launcher.
4. **The coding app:** the `coding.coding` and `coding.project` family members, the flat settings screens,
   `SessionRows`, the rail with fixed arrangement defaults, tool cards.
5. **The inbox** (requests with `thing_request`, approval gates for specific tool calls), **the vault** (the `file`
   family member; logins move their credentials into it), **preferences** (replacing `MeSections`; the rail's
   arrangement becomes `coding.sidebar`). Until then logins keep their credentials as on main and `MeSections` stays.

Export and import have no step yet (section 17).
