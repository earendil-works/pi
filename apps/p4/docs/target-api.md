# Writing p4 plugins and apps: the target API (v3.5)

For plugin and app authors: the API p4 is built to. Everything here is to be built or changed; section 27 gives the
order, section 26 maps main's names to the new ones. **OPEN** marks a point still to decide, with whom. Code mode
follows [ERNDL-724 Code mode and tools](https://linear.app/earendil/issue/ERNDL-724).

**Area docs:** the docs in this folder ([README](https://github.com/earendil-works/pi/blob/main/apps/p4/docs/README.md)) describe what is built and send you
here by section; read this document by section, never whole.

**Marks.** A decided part not built yet is marked "(ERNDL-NNNN, planned)", naming the item that builds it; where
main's code still differs in a way a builder would trip on, the passage says what main has until then.

**Decisions:** this document follows `things-decisions.md` items 144 to 170 (162, 163, 165 and 166 win where they
differ; 168 is an agent's Make ceiling), 172 (a kind's ticks in its Chord contract, one version, `contract.ts`,
built-in kinds through `/v1`, third-party kinds pinned, make naming), 173 (member and tick names unique: the Workspace
methods `removeThing`, `moveThing`, `hideThing`, `setName`, `renameThing`, `makeThing`, `requestThing`, polls'
`castVote`), 174 (a base change answers "restart needed"; nothing is rebuilt live), 175 (the UI: the nested pane grid,
each view's piece of the address through its host, the view order with named steps, an app view declared as data, the
things layer's reads and writes the UI needs), 194 to 197 (sessions in lists, fixed things, the agent thing's data,
kinds without view ids), 207 (apps chosen by the address: the full-path address with `?app=` and `?view=`, home as an
app, workspace names on a reader's own path; no inherited app), 217 (the home app), 231 (no `appView` with a root
kind), 245 to 253 (a built-in plugin's API its contract files, bundled as copies; the things layer in the base; the
harness owning what a kind gives the agent; records bound to things with owners; `PersonsRemoved`; generic make
requirements; an app's `chrome`; the base's invite address; host packages). Numbers appear below only where a builder needs to look one up.

Contents:
1. The model in one page
2. A plugin: files, facets, imports
3. Things: `<plugin>Plugin.thing`
4. A thing's server side: `thingServer` and the plugin's store
5. A thing's page side: `thingPage`
6. A thing's harness part: `thingHarness`, behind code mode
7. Interfaces: one contract, many kinds
8. Workspaces and their workspace kinds
9. Sessions and the agent thing
10. People: persons, groups, invites
11. Ticks: who may
12. Approvals and policies: a plugin's hooks
13. Requests: "make me a thing" (the inbox)
14. Lists: finding things
15. Secrets: the vault
16. Preferences
17. Export and import (to be decided)
18. Reusing built-ins
19. Registries and extension points per host
20. Writing an app: the coding app
21. Views, apps and routes
22. Deleting a thing: options
23. Data
24. The notes plugin, end to end
25. Open points
26. What changes from main
27. The rework order

---

## 1. The model in one page

The words, the hosts, and the three rules everything else builds on. Roles decide access; there are no per-thing tick
rows.

| Word | What it is |
|---|---|
| **thing** | anything people and agents use: a document, a login, a machine, a session's agent, a workspace |
| **kind** | what a thing is: its state, methods and ticks, declared once with `<plugin>Plugin.thing`. Its members and ticks are one Chord contract (`Kind.contract`) with one version; the things layer adds whom each tick is for, the lowest role that has it, who may make one, and the make input |
| **interface** | a contract many kinds implement, each from its own plugin (`pi.environments.machine`: this device, an SSH host); a consumer holds a thing through the interface without naming its kind (section 7) |
| **workspace** | a place: it holds things (living in it), people (by their roles there) and, unless its workspace kind is a leaf, workspaces. Its **workspace kind** (`<plugin>Plugin.workspace`: a session, a project, the coding app) says what it is (section 8) |
| **place** | a thing lives in one workspace, its place (there are no links). What lives above shows below, unless hidden there; one thing for one outsider is a role on the thing |
| **party** | whom a role is given to: a person (an invited guest too), a group, a session's agents (`agent:S`: its main agent and subagents, one party). Always named |
| **role** | a party's rung at a place or on a thing: Viewer < Participant < Editor < Admin, or None (removed here). A row at a place holds there and below; a row on a thing holds for that thing. Plugin roles (a forum's Moderator) are extras on a row (section 11) |
| **tick** | one thing a kind grants: a permission or a contribution (section 3). Each names the lowest rung that has it (`atLeast`) and whom it can go to (`for`); it gives members (methods, state, events) and other ticks, or nothing (a tick of its own); declared in the kind's Chord contract. People never set ticks: they set roles |
| **reference** | a typed object through which code uses a thing, as the caller. Members the caller's ticks don't give are absent |
| **agent** | a party, not a thing. A session's agents live in its **agent thing** (section 9) and carry the session's id; they are Editor of their own session |

| Host | Facet file | Acts as |
|---|---|---|
| server | `server.ts` | trusted server code |
| page | `web.tsx` | the signed-in person |
| worker (one per session) | `worker.ts` | that session's agent |

Each host gets the same objects under the same names; the host decides what you may do. Three rules hold everywhere:
- **A role lets a party in.** A party with a rung at a workspace (from a row there or above) is present there and below:
  it sees the workspace, the workspaces below it, and every thing living there or coming down from above, with the
  ticks its rung has on each thing's kind. A role on one thing lets it in on that thing only; the thing's place shows
  as an inert crumb. Without a role the thing doesn't exist for it.
- **Ticks come from the rung.** A kind's tick names the lowest rung that has it, for people and agents alike or one
  each; Admin has every tick. The rung of a thing living at P, seen from S below P, is `none` without presence at S,
  or when the thing's own rows remove the party (a None row of theirs on it, nothing of theirs passing it), else
  `max(min(roleAt(S), Participant), roleAt(P))` (section 11): rows below a thing's place let a party use and change it,
  never configure it.
- **Every change goes through a reference or the workspace,** so the page, an app's UI and an agent's tool meet the
  same checks.

**Presence is a role.** Problem: giving someone "everything" in a project must give them everything in its sessions.
Example: (P, G, Editor) puts group G in project P and every session below it as Editor: they send to every session's
agent, stop it, configure it, make, move and rename there. To lower Kim in one session, (S1, Kim, Viewer); to keep
people from above out of a session, make it Private (an Admin from above still passes). Rule: one row per party and
place decides presence and what the party may do; the kinds' tables turn the rung into ticks.

---

## 2. A plugin: files, facets, imports

```
plugins/                the built-in plugins: one repository
  package.json          { "chord": { "plugins": ["*"] } }: every folder a plugin; their shared dependencies
  markdown-documents/   a plugin: no package.json of its own
    plugin.json         its manifest: name (its identity), title, description, icon; no version (p4's)
    README.md           what it does: a `# Title` line and a paragraph (CHANGELOG.md, docs/<topic>.md optional)
    plugin.ts           the plugin's maker, `markdownDocumentsPlugin = plugin("pi.markdown-documents")`: every name it
                        declares, the manifest's
    contract.ts         the kind: data only (its Chord contract with its ticks, and the things layer's data), imported
                        by every facet of the plugin; other plugins import it as
                        `@earendil-works/p4/v1/markdown-documents`
    store.ts            the plugin's store object: tables, named queries, writes (server only)
    server.ts           thingServer: the object for one caller, hooks
    web.tsx             thingPage: title, icon, views, Settings, Make; tool cards
    worker.ts           thingTools (the harness's contract): the agent's tools
    messages.ts         the plugin's texts (`markdownDocumentsPlugin.messages`), every language
    document-view.tsx   components, named after what they show
    test/               one test file per source file
```

A plugin is a folder of a repository in a plugin root (Chord's layout: `plugins.md` §1 shows each): a repository is
one plugin (its facet files at its top or in `src/`) or the folders its `package.json` lists in `chord.plugins`; a
plugin needs no `package.json` of its own, and its dependencies are those of the nearest `package.json` above it in
its repository (the repository's, or its own in npm workspaces). `plugin("<name>")` names it; Chord knows it by its
folder's path in its root (`markdown-documents`, `acme-suite/polls`), which the Plugins tab and reload reports show. **Everything a
plugin imports is its own copy, but the host packages** (the base's entry points `@earendil-works/p4/v1*`, React,
Elanor, below; a built-in plugin's contract is a copy too): a file of
another plugin imported by relative path, or a package bundled from its dependencies, is a second module instance, so
plugins meet only through what the base serves: component tokens, registries, named React contexts (`namedContext`)
and the contracts Chord binds by name and version. A plugin repository declares `@earendil-works/p4` as a peer and a dev dependency (its type check and tests),
never in `dependencies`: the running p4's instance is the one it gets.

Every facet is `export default defineFacet((host, self) => { ... })`. A plugin imports p4 through the base's entry
points and the built-in plugins' contracts, never relatively into another plugin or the base's `src/`; built-ins and
third-party plugins use the same API, with no internal tier. In the tables of sections 4, 6, 8, 14, 18 and 19,
*(reference)* marks an item no area doc teaches: it is part of the API, described here only.

**The base's entry points** hold the base's own names and the packages p4 pins, one instance per process (a plugin's
build leaves them out and each process passes its own in): `@earendil-works/p4/v1` for every host, `/v1/server`,
`/v1/worker` and `/v1/web` for one facet kind (and `/v1/web/kit` beside `/v1/web`: what only the base's component
implementations and the page host use), and `/v1/testing`, `/v1/testing/page` (page stand-ins) and
`/v1/testing/register` (the type-stripping hook) for tests. No entry point exports a plugin's name; the testing ones are
refused to every facet's build (`PLUGIN_API`: their registers install process-wide hooks). Beside the entry points, p4
ships the config bases of a plugin repository: `@earendil-works/p4/tsconfig.plugin.json` (p4's compiler options, the
stylesheet modules' types; no `customConditions`: types come from p4's `dist`) and `@earendil-works/p4/biome.plugin.json`
(p4's formatter and linter), which the repository's `tsconfig.json` and `biome.json` extend.

| Entry point | Holds |
|---|---|
| `@earendil-works/p4/v1` (shared) | every host: `plugin()` (the one way a plugin makes a name, "Names" below; no raw definer), `defineFacet` typed with p4's principals, the host kinds and typed ids, the things layer's shared names (kinds, interfaces, workspaces, roles and ticks, marks, Selections, the lists and objects it serves: sections 3 to 14), the page's sign-in constants and the base's addresses, the helpers for plugins (`withTicks` for server, worker and test code, never a page component, which reads `held.can`: `test/api-surface.test.ts`; `BACKGROUND_CONTEXT` likewise never in page code, which calls through `useAction`'s run: the same test, over every file a plugin's page facet reaches; `checkValue`, `described`, `contribute`, `until`, `reportError`, its context optional for page code; full paths by their machine's system, POSIX or Windows: `full-paths.ts`). Re-exported: Chord's root less its raw definers (`local`, `remote`, `defineRegistry`, `defineTable`, `defineDocument`, `defineJob`, `defineMessages`, `defineColumns`, `hostKind`), pi-schema's root whole (its `obj` in place of Chord's: `obj(fields)` closed, `obj(fields, { open: true })` open), pi-ai's provider and auth types, pi-ai's schemas of a model's configuration (models.json's parts: `ModelCostSchema`, `ModelInputLimitsSchema`, `ModelInputModalitySchema`, `ModelPromptCacheSchema`, `ProviderCompatSchema`, `ThinkingLevelMapSchema`, and its `openObject` builder), Durable's typed entry kinds. Its own names: `admin`, `advertisedKinds`, `agentKind`, `AgentPickRow`, `AgentsThing`, `agentTool`, `allOf`, `AllPeople`, `anyOf`, `appendedPath`, `AppliedHost`, `ApplyRecord`, `ArchivedList`, `ArchivedPlace`, `ArchivedRow`, `Artifact`, `AssistantEntry`, `ATTENTION`, `attention`, `awaitWithContext`, `BACKGROUND_CONTEXT`, `BaseComparison`, `Caller`, `CallerKey`, `callerKeyOf`, `changelogSince`, `checkValue`, `ChildPresence`, `ChildRow`, `collect`, `collectedByKey`, `collectedByPlugin`, `CompactionEntry`, `compareNames`, `CONFIG_LAYERS`, `ConfigFileReport`, `ConfigLayer`, `ConfigProblem`, `configReportLines`, `ConfigSource`, `configSourceText`, `contribute`, `covers`, `DefaultApp`, `defineSummary`, `described`, `editor`, `EpochMs`, `epochNow`, `epochOf`, `epochPlus`, `evolveInterface`, `FailedPlugin`, `fileUrlPath`, `FolderColumn`, `FolderPath`, `foldName`, `forgetSignIn`, `formatBytes`, `fromHome`, `FULL_PATH_PATTERN`, `Group`, `GroupId`, `GroupMember`, `GroupView`, `groupRosterPlugin`, `HostFailures`, `idOf`, `InheritedRole`, `INVITE_PATH`, `InviteAgents`, `InvitePreview`, `InviteUses`, `isFullPath`, `isPlainStep`, `ItemKey`, `KeptClaim`, `KeptFrom`, `KeptRemoval`, `KeyCap`, `KeyModifiers`, `KeyStep`, `KeySteps`, `keyText`, `KindName`, `kindNameOf`, `kindOfAgent`, `KindView`, `lastName`, `lastSeparator`, `LINK_PROTOCOL`, `LinkPerson`, `LinkRow`, `Locate`, `LocateAnswer`, `MadePlugin`, `MANIFEST_BOUNDS`, `ManagedBy`, `ManagedByKey`, `ManagedRow`, `ManagedThingsList`, `manifestFields`, `marked`, `matches`, `matchesWords`, `mayMake`, `Me`, `MovePreview`, `MoveReport`, `MyMarks`, `NAME_MAX`, `NamedThing`, `namedThing`, `NewPluginArgs`, `NO_GROUP`, `NO_KIND`, `NO_THING`, `NO_TIME`, `NOT_ASKED`, `OffPlugins`, `OpensWith`, `P4Principal`, `PAGE_SIGN_IN_STORAGE`, `pageBinding`, `parentPath`, `ParsedKey`, `parseKey`, `participant`, `Party`, `PartyInherited`, `PartyKey`, `partyKey`, `pathBelow`, `pathOf`, `PathParts`, `pathParts`, `PathRow`, `PathRules`, `pathSegments`, `Person`, `PersonGroup`, `PersonId`, `PersonRoleRow`, `PersonView`, `Pi`, `PI_WORKSPACE`, `PickerRow`, `PiGroupRow`, `PiLinkRow`, `PiPersonRow`, `PLACED_PATH_PATTERN`, `plugin`, `PluginInfo`, `PluginInfoRow`, `PluginManifest`, `PluginManifestFields`, `PluginMarks`, `PluginName`, `PluginOrigin`, `PluginPath`, `pluginPathOf`, `PluginRow`, `PluginSourceKey`, `PluginSwitch`, `PluginText`, `PluginVerdict`, `PreviewedThing`, `PrivateLeaving`, `Problem`, `ProblemRow`, `QUERY_MAX`, `reaches`, `reportError`, `RequiredWhy`, `ResetEntry`, `resolvedPath`, `Role`, `RolePlaceRow`, `RolePlaces`, `RoleValue`, `Rollout`, `Rung`, `RUNGS`, `RunningHost`, `segmentsPath`, `selectBinding`, `SelectionList`, `SelectionRow`, `SelectionRowKey`, `SelectionSpec`, `Server`, `ServerBase`, `Session`, `SessionId`, `sessionOf`, `ShadowedBy`, `ShareRow`, `ShareSetter`, `shownVersion`, `SIGN_IN_STORAGE`, `SIGN_OUT_PATH`, `SOURCE_TEXT_MAX`, `SignInId`, `Source`, `SourceKey`, `sourceKey`, `SourceLayer`, `SourceOutcome`, `stepText`, `SwitchLock`, `SystemEntry`, `ThingByKey`, `ThingId`, `ThingKindsView`, `ThingListRow`, `ThingOrWorkspaceId`, `ThingPlace`, `ThingsList`, `thingsMessages`, `TOKEN_PROTOCOL`, `toolOfAgent`, `ToolResultEntry`, `touchedWithin`, `TypedPath`, `UNINSTALLED`, `UnshownWhy`, `unread`, `until`, `UpdateCheck`, `UserEntry`, `VIEW_ID_PATTERN`, `viewer`, `ViewId`, `withAbortSignal`, `withCancel`, `withTicks`, `wordsOf`, `Workspace`, `WorkspaceId`, `WorkspacePath`. |
| `/v1/server` | server only: the things layer's server side (`thingServer`, `workspaceServer` and their hooks, `Things`, `People`, `OneThing`, `ThingRecords`, `ThingCleanups`, `PersonsRemoved`, `makeThing`, the owner check), the registries the base serves (`ServerRuntime`, `ServerCommands`, ...), the route to session workers (`SessionAccess`), the base's plugin state (read only, section 21), the runner's control messages, the token helpers, the one reader of a plugin's own files (`statPluginFile`, `readPluginFile`, `listPluginTopics`, `pluginTopicNames`: its README, CHANGELOG and `docs/` topics at a location the base gives, never a path), the base's docs agents read (`SHIPPED_DOCS`, `shownValue`, `statShippedDoc`, `readShippedDoc`: `pi:<topic>`, section 6), a plugin's own config file (`defineConfigFile`, `ConfigFiles`, `configFile`, `shownValue` and their types, section 28). Re-exported: Chord's HTTP surface whole, its sync layer, process locks and SQLite opener, Chord Delta's `assertValidOp` and `Op` as `assertDeltaOp` and `DeltaOp` (a store taking changes as ops: the HTML widgets' state); Durable's and pi-ai's roots whole (but pi-ai's `uuidv7`: `/v1`'s, Chord's, takes its place), Durable's environments; pi-env's and pi-mcp's clients; `ws`'s WebSocket. Its own names: `abortWhenLost`, `acceptHostKey`, `admitOwner`, `AppliedFolder` (a type), `AppliedIdentity` (a type), `attachTerminal`, `callerKey`, `callerOf`, `callerOfPrincipal`, `checkValue`, `closeTerminal`, `completeMcpSignIn`, `completeStaged`, `ConfigFiles`, `configFile`, `Connection`, `connectionFetch` (pi-env's `http` mode: a machine host's `fetch`), `createMcpAuthProvider`, `crossed`, `crossedReport`, `defineConfigFile`, `FileError`, `FileStat` (a type), `FileSyncStateStore`, `FileSystemSyncRemote`, `findEnvKeys`, `FlushScheduler`, `forgetHostKey`, `getBuiltinModelDataGeneratedAt`, `Gives`, `givesTo`, `hashToken`, `HasWorkspaceOfKind`, `isJsonValue`, `KeepSpec` (a type), `keepThingsFrom`, `KeptClaim`, `KeptDeclaration`, `KeptEntry` (a type), `keptEntry`, `KeptFrom`, `KeptRemoval`, `KeptRow`, `KeptState` (a type), `keyedThingId`, `LayerEntry` (a type), `LayerValue` (a type), `LinkOpened`, `listenForLoopbackSignIn`, `listPluginTopics`, `listTerminals`, `loadProvider`, `LocalExecutionEnv`, `LOG_START`, `makeThing`, `makeWorkspace`, `matchesHash`, `McpAuthRequiredError`, `McpClient`, `McpConnectionClosedError`, `McpError`, `McpHttpError`, `McpInitializeRejectedError`, `McpOAuthAuthorizationRequiredError`, `McpSessionExpiredError`, `McpSignInCancelledError`, `McpTimeoutError`, `mcpNamespace`, `NameScope` (a type), `NEW_AGENTS`, `newToken`, `NodeExecutionEnv`, `OAuthError`, `OneThing`, `openNodeSqliteDatabase`, `openProcess`, `openTerminal`, `OwnerAccess`, `parseWwwAuthenticate`, `People`, `personalizeOpenRouterCatalog`, `PersonsRemoved`, `piEnvDaemons`, `placedFolder`, `PluginFile` (a type), `PluginGroupSource` (a type), `PluginGroupSources`, `PluginLocation` (a type), `PluginRosterScope`, `PluginRows` (a type), `pluginTopicNames`, `processLock`, `pullSession`, `radiusGateway`, `readPluginFile`, `readShippedDoc`, `Redeemed`, `RefusalReason`, `RemoteExecutionEnv`, `RestoreId`, `runsAll`, `sameStart`, `scanHostKey`, `serveMarks`, `ServerCommands`, `ServerRuntime`, `serveSelections`, `serveThingReferences`, `SessionAccess`, `setRowFacts`, `SHIPPED_DOCS`, `ShippedDoc` (a type), `SignedOutPageScripts`, `Spent`, `sshArguments`, `sshConnection`, `stagedDir`, `staleConfig`, `startMcpSignIn`, `startSetOf`, `statPluginFile`, `statShippedDoc`, `STATELESS_PROTOCOL_VERSION`, `StdioTransport`, `StreamableHttpTransport`, `SYNC_PROTOCOL`, `thingAs`, `ThingCleanups`, `thingIdFor`, `thingInterface`, `ThingInterfaces`, `ThingKinds`, `ThingMaking`, `ThingRecordRow`, `ThingRecords`, `Things`, `thingServer`, `TopicEntry` (a type), `uncrossed`, `uncrossedReport`, `unmarkStaged`, `uploadSession`, `waitForLoopbackSignIn`, `WebSocket`, `workerControl`, `workerMessage`, `WorkerRunners`, `WorkerRunnerWraps`, `WorkspaceKindOf`, `workspaceServer`. |
| `/v1/worker` | worker only: the worker's process values (`WorkerRuntime`) and what keeps it alive (`WorkerBusy`), `chord` and `hold` (a tool's Chord scope, section 6), `admitBySessionAccess`, `loadProvider`, `piEnvDaemons`, `placedFolder` (the server's placing, for a worker's make that takes a placed folder). Re-exported: Durable's and pi-ai's roots whole (but pi-ai's `uuidv7`: `/v1`'s, Chord's, takes its place) with Durable's store storage, environments, image fitting and code mode, pi-codemode's sandbox, pi-env's client, pi-mcp's tool helpers, its client over a program's pipes and over HTTP (the servers of `mcp.json` files: a program, or an address reached through the machine's fetch with tokens from the server) and its check of an `mcpServers` entry, Chord's sync uploads, pi-ai's lazy request code of the APIs a compatible endpoint
speaks. Its own names: `admitBySessionAccess`, `anthropicMessagesApi`, `chord`, `CODEMODE_TOOL_NAME`, `CodemodeSandbox`, `Connection`, `connectionFetch`, `createCodemodeExtension`, `createCodingTools`, `createFitImagesExtension`, `createMcpResultSchema`, `createMcpToolName`, `FileSyncStateStore`, `fitImages`, `FlushScheduler`, `googleGenerativeAIApi`, `hold`, `imageLimits`, `isMcpServerOverride`, `loadProvider`, `LocalExecutionEnv`, `McpAuthRequiredError`, `McpClient`, `McpConnectionClosedError`, `McpError`, `McpHttpError`, `McpInitializeRejectedError`, `McpAuthProvider` (a type), `mcpNamespace`, `McpOAuthAuthorizationRequiredError`, `mcpServerSummary`, `McpSessionExpiredError`, `McpTimeoutError`, `mistralConversationsApi`, `namespacesOf`, `NodeExecutionEnv`, `normalizeMcpInputSchema`, `openAICompletionsApi`, `openAIResponsesApi`, `openProcess`, `piEnvDaemons`, `PipeTransport`, `placedFolder`, `RemoteExecutionEnv`, `sshConnection`, `STATELESS_PROTOCOL_VERSION`, `StoreStorage`, `StreamableHttpTransport`, `toCodemodeIdentifier`, `toMcpModelContent`, `uploadSession`, `validateMcpServerConfig`, `withChordHost`, `WorkerBusy`, `WorkerRuntime`. |
| `/v1/web` | page only, what a plugin's pages use (the page host's own parts are `/v1/web/kit`'s): component tokens (`plugin(...).component`, `Components`, `useComponent`), page slots (`plugin(...).pageSlot`, `usePageSlot`, `slotOf`), named contexts (`namedContext`: one context per name, whichever copy of a contract asks), the page's address (`homePath`, `navigate`, `ViewRoute`, `RouteShape`, ...), links and moves to a target (`useLinks`), the things layer's page side (`thingPage`, `workspacePage`, `appView` with `frame`, the view host, the hooks, the row components and sheets of section 18), sheets, popups (Elanor's `Menu`, `ContextMenu` and `Popover` with the page's rules), commands and their keys (section 21, "Commands and keys"), the viewport, code colored by its language and the icon set. Re-exported: Chord's React bindings a page uses (`useWatch`, `useEvents`, `useHost`, `useRegistry`, `useMessages`; no raw-reference hooks; their host provider is the base's own), React DOM's `createPortal`, the transcript's message types and Durable's client-side transcript (types). Its own names (icons left out): `Access`, `Action`, `ActionRow`, `AddThing`, `AppCannotShow`, `AppProps`, `Apps`, `appView`, `CheckRow`, `ChoiceRow`, `CodeColors`, `codeLanguage`, `CodeLines`, `CodeText`, `Command`, `command`, `CommandResult`, `CommandScope`, `componentOf`, `Components`, `ConfirmPopover`, `ConfirmSheet`, `ContextMenu`, `Destination`, `ErrorLine`, `GroupedRows`, `groupRows`, `groupView`, `GroupViewProps`, `Held`, `HereRows`, `Hold`, `homePath`, `HostedView`, `InputRow`, `InterfaceHeading`, `interfaceHeading`, `Invite`, `KeyBinding`, `KindGrouping`, `kindGrouping`, `LinkBase`, `Links`, `locatedThing`, `MakeElsewhere`, `MakeProps`, `MakeState`, `ManageDialog`, `Menu`, `messageOf`, `MoveDialog`, `MoveOfferArgs`, `MoveOption`, `moveOption`, `namedContext`, `Names`, `navigate`, `NotAvailable`, `OnPiece`, `OverriddenStart`, `overrideStateOf`, `Owned`, `PageConnection`, `PagedHold`, `pageHold`, `PageSlot`, `PageSlotOptions`, `PageView`, `PersonDetails`, `personView`, `PersonViewProps`, `PickerShell`, `PickRow`, `PiMark`, `PiSettings`, `PlainAccess`, `plugin`, `pluginTitle`, `Popover`, `Popup`, `PopupRootProps`, `PrivateChoice`, `Read`, `ReadData`, `Recommended`, `redirect`, `RegisteredApp`, `RegisteredApps`, `Result`, `RouteShape`, `RowHeading`, `RowList`, `RowNote`, `RowSheet`, `SearchField`, `Settings`, `SettingsManage`, `SettingsTarget`, `Share`, `Sheet`, `SheetFrame`, `ShownLines`, `SidePartToken`, `SlotHandle`, `slotOf`, `SlotStorage`, `SlotValue`, `StoredSlotValue`, `SwitchRow`, `Target`, `TargetNamesAnswer`, `TextRow`, `thingPage`, `ThingPart`, `ThingSettingsProps`, `ThingViewProps`, `TitleRow`, `useAction`, `useArchived`, `useCodeColors`, `useCommand`, `useCommandKeys`, `useCommandTakes`, `useComponent`, `useErrorText`, `useHeld`, `useHeldEach`, `useHostedRoute`, `useKeyMatch`, `useKindGrouping`, `useKindIcon`, `useLinkHref`, `useLinks`, `useLocate`, `useMakeIn`, `useMakeState`, `useManagedThings`, `useMe`, `useMessageText`, `useNames`, `useNarrowViewport`, `useOverriddenStart`, `usePageCommands`, `usePageSlot`, `usePageView`, `usePeople`, `usePerson`, `usePopup`, `useRolePlaces`, `useScreenId`, `useSelection`, `useSheet`, `useTargetNames`, `useThing`, `useThings`, `useWarmCodeColors`, `useWorkspace`, `ValueOf`, `ValueRow`, `ViewHost`, `ViewHostProvider`, `ViewRoute`, `WebPlugin`, `WholeHold`, `workspacePage`, `workspaceView`, `WorkspaceViewProps`. |
| `/v1/web/kit` | page only, beside `/v1/web` (one instance per page): what only the base's component implementations and the page host use (the things and chrome plugins, coding's Settings face, a third party replacing a token): the registries of kinds' pages, faces and headings, the page host's parts (`PageRoot`, `PageShown`, `usePageStep`, ...), the modal routes and their host's parts (`modalRouteView`, `useModalRouteView`, `useModalRouteHref`, `openModalRoute`, `closeModalRoute`), the view order, the pickers' and the owners' lists, the things plugin's own dialogs and moves. A plugin drawing its own pages never needs it. Its own names: `ActionRowProps`, `Added`, `AppChoice`, `appleDevice`, `Bindings`, `bindingsOf`, `BoundKey`, `CheckRowProps`, `ChoiceRowProps`, `closeModalRoute`, `CommandMenu`, `CommandMenuValue`, `Commands`, `commandsAt`, `CommandScopeMark`, `CommandScopeProvider`, `comparePersonRoles`, `ComponentEntry`, `ComponentToken`, `ConfirmPopoverProps`, `ConfirmSheetProps`, `DeclaredCommands`, `ElementCommandScope`, `EVERY_MANAGE`, `FromLabel`, `HandledCommand`, `Handler`, `headingOf`, `HostedViewProps`, `IndexedKey`, `InHostedView`, `InputRowProps`, `InterfaceHeadings`, `isConfiguration`, `isModifierKey`, `isTextField`, `KeyChange`, `KeyDecision`, `keyLabel`, `KeyLayer`, `KeyLog`, `KeyLogValue`, `KeyPress`, `KeyProblem`, `KeyRules`, `KeyRulesValue`, `KindGroup`, `KindMake`, `ListKind`, `MakeElsewhereEntry`, `ModalRouteProps`, `ModalRoutes`, `ModalRouteShown`, `modalRouteView`, `ModalRouteView`, `More`, `Move`, `MoveDialogProps`, `MoveOffer`, `MoveRead`, `NamedCommandScope`, `openModalRoute`, `PageContent`, `PageCurrent`, `PageHolds`, `pageOf`, `PageRoot`, `PageShown`, `Pending`, `PersonName`, `PickerShellProps`, `PickOption`, `PickRowProps`, `pluginRolesOf`, `PluginTitles`, `Pressed`, `pressedOf`, `pressedStep`, `recommendedAt`, `Refusal`, `RegisteredModalRoute`, `RegisteredModalRouteProps`, `Route`, `RowData`, `RowListProps`, `RowNoteProps`, `RowSheetProps`, `runCommand`, `Scope`, `ScopeKind`, `SearchFieldProps`, `SheetFrameProps`, `Shown`, `stepIndexKey`, `stepParts`, `StepParts`, `SwitchRowProps`, `takeResult`, `targetKey`, `TextRowProps`, `thingFaceOf`, `ThingFaceShown`, `ThingPages`, `TitleRowProps`, `useAgentsPicker`, `useAllGroups`, `useAllInviteLinks`, `useAllPeople`, `useCommandScopeMark`, `useCommandsVersion`, `useDefaultCommandScope`, `useDialog`, `useDrawingApp`, `useDrawnPage`, `useHostedView`, `useInviteLink`, `useInviteLinks`, `useKeyedCommandScopes`, `useMainCommandScope`, `useModalRouteHref`, `useModalRouteView`, `useMove`, `useMoveRead`, `useOpensWith`, `useOpenThing`, `useOverlayCommandScope`, `usePageStep`, `usePersonRoles`, `usePicker`, `usePlaceAt`, `usePrivatePreview`, `useRoute`, `useThingFaces`, `useViewChoices`, `useViewOrder`, `ValueRowProps`, `ViewChoice`, `ViewPick`, `workspaceFaceOf`, `WorkspaceFaceShown`, `WorkspacePages`. |
| `/v1/testing` | a plugin's tests (tests never reload, so this entry may run built-in plugins' code): `testPlugin`, `testServer`, `workerScripts`, `testHarness`, `testModelProvider` with `TEST_MODEL_PROVIDER`, `person`, `owner`, `openPage` with `Browser`, `ids`, `within` (a named wait), a kind's server tier (`kindServer` with `refused`, `runTool`, `toolNames`), the things layer as server code (`thingsStore`: `TestThings` and its rows), a page test's world (`pageWorld`), the places test plugin (`Place`, `TEST_PLACES`), another plugin's facet built as a Pi builds it (`pluginFacet`, `builtInPlugin`), and the contract test kits of the interfaces plugins implement (`machineConnectorCases`, `modelProviderCases`, `vaultBackendCases`: cases a plugin's test runs against its own implementation). Its own names: `Browser`, `BROWSER_SKIP`, `builtInPlugin`, `callAnswer`, `callsAnswer`, `DESKTOP`, `ids`, `kindServer`, `machineConnectorCases`, `modelProviderCases`, `openPage`, `owner`, `pageWorld`, `person`, `PHONE`, `Place`, `pluginFacet`, `refused`, `ROOT_CONVERSATION`, `runTool`, `SHOTS`, `TEST_MODEL_PROVIDER`, `TEST_PLACES`, `testHarness`, `testModelProvider`, `testPlugin`, `testServer`, `thingsStore`, `toolNames`, `vaultBackendCases`, `within`, `workerScripts`. |
| `/v1/testing/page` | a plugin's page tests, page stand-ins (`*.test.tsx`; the entry is loaded first, `node --import @earendil-works/p4/v1/testing/page`, its register making `.tsx` files, CSS modules and jsdom's window ready before React DOM loads): the plugin's own components and every `/v1/web` hook on a real page host in jsdom, under React's StrictMode (every component rendered twice, every mount replayed, the recorded renders one per commit; no opt-out), linked in memory to a stand-in server the test seeds and changes live (the things layer's objects from a seeded model, its people lists among them: a place's or a thing's parties, invite links, archive, the person's role places, the pickers, the Pi's people and groups for an owner, a person and a group; a kind's object and its lists' rows as the test serves them, a session's worker's objects on that session's stand-in worker host, `StandIn.session`; the page's holds of a contract failed with the test's words by `behavior.failHolds(Contract, words)`), with the history's moves, the calls, the frames the page sends (and a gate holding them back) and the renders recorded, and a size for the elements a test names (`sizes`, `ElementSize`). Re-exported: none; Testing Library and jsdom are p4's optional peers, the test's own. Its own names: `ElementSize`, `insertText`, `Move`, `PageStandIns`, `pageStandIns`, `PageStandInsOptions`, `PlaceTick`, `SentFrame`, `SentHold`, `StandIn`, `standIn`, `StandInAnswers`, `StandInBehavior`, `StandInCall`, `StandInAgent`, `StandInFacts`, `StandInFrames`, `StandInGroup`, `StandInLink`, `StandInList`, `StandInPiPerson`, `StandInPlace`, `StandInPreference`, `StandInRows`, `standInRows`, `StandInSelection`, `StandInShareRow`, `StandInThing`, `StandInThingArgs`, `StandInValue`, `standInValue`, `Standing` (the runtime ones `insertText`, `pageStandIns`, `standIn`, `standInRows`, `standInValue`; the rest types). |
| `/v1/testing/register` | a plugin's tests, loaded first (`node --import @earendil-works/p4/v1/testing/register --test …`; `/v1/testing/page` loads it too): a load hook that strips the types of an ESM TypeScript file under a `node_modules` folder (a `.mts`, or a `.ts` of a `type: module` package) with Node's `stripTypeScriptTypes`, which Node refuses there by itself, so a test can import another plugin's contract installed from npm (plugins ship as source). CommonJS TypeScript, JavaScript and files outside `node_modules` go to Node's loader unchanged. Re-exported: none. Its own names: none. |

`testServer` (`/v1/testing`) takes `bases?: "recorded" | "installed"`. A checkout records and compares base files by
default (`"recorded"`); `"installed"` skips that work for plugin-only applies, as a release always does. Plugin builds
and rollout are unchanged. A restart keeps the choice.

**A built-in plugin's API is its contract files** (`contract.ts`, `contract.server.ts`, `contract.worker.ts`,
`contract.web.ts`), reached through four patterns of `apps/p4/package.json`'s `exports`:
`@earendil-works/p4/v1/<plugin>` maps to `plugins/<plugin>/contract.ts` and `@earendil-works/p4/v1/<facet>/<plugin>` to
`contract.<facet>.ts`; a facet's contract holds only that facet's part (an importer takes the shared names from
`/v1/<plugin>`), and no plugin is named `server`, `worker`, `web`, `testing` or `kit` (`/v1/web/kit`, the page kit,
takes that name under `/v1/web/`). Nothing is generated. A plugin that imports another's contract gets it **bundled as a
copy**, like any dependency (Chord's build: an API subpath that is no host package resolves through the patterns and is
a tracked copy, so editing it rebuilds every importer): editing a built-in plugin, its contracts included, is a plugin
reload, never a restart. What must be one object on the page across copies is named, never a module's identity: a
contract's React context is a `namedContext(name, fallback)`, a registry is Chord's by name. `test/api-surface.test.ts`
keeps the boundaries: the entry points reach only `src/`; a plugin's production code imports nothing outside its folder
by path; the base imports no plugin (`/v1/testing`'s helpers excepted); the patterns are there and the contract files
are `.ts`. A test imports its own plugin's files, `/v1*` (`/v1/testing` among them) and the shared `test/` helpers,
which import no plugin's file. `test/entry-points.test.ts` pins the entry points' names.

**What goes in a contract:** what other plugins use: the plugin's kinds, interfaces, tokens and registries, the objects
others call, and what their shapes reach (a kind's input, a member's schema, a limit a member's doc names). Names only
the plugin's own facets share go in `own.ts` (`own.<facet>.ts` for one facet's, so a web facet never bundles server
code), which no pattern maps: they are not public, and another plugin's import of one fails the boundary test.

The contracts' names (each described in its section):

| Plugin | `/v1/<plugin>` (every host) | `/v1/server/<plugin>` | `/v1/worker/<plugin>` | `/v1/web/<plugin>` |
|---|---|---|---|---|
| auth | `Attempt`, `AttemptId`, `Chose`, `CredentialSignIn`, `Failure`, `FlowName`, `flowOf`, `LoginSource`, `messages`, `Notice`, `Prompt`, `PromptId`, `Said`, `SaidKey`, `SignInWay` | `Adopted`, `CredentialFlow`, `CredentialFlows`, `CredentialInteraction`, `CredentialMethod`, `CredentialSignIns`, `OAUTH_CALLBACK_PATH`, `OAuthReturn`, `OAuthReturnHandler`, `OAuthReturnReceiver` |  | `SignInForm`, `SignInFormProps`, `SignInForThing` |
| backup | `BackupId`, `BackupKind`, `BackupNow`, `BackupState`, `BackupStatus`, `BackupTargetId`, `ChosenTarget`, `Counts`, `messages`, `PiBackup`, `RestoreProgress`, `TargetChoice` | `CARRY_OVER_FILE`, `CarryOverFinish`, `CarryOverStage`, `carryOverPending`, `RestoreCarryOver`, `restoreCarryOver`, `RestoreCarryOvers` |  | `RestoreBackup` |
| canvas | `Arrowheads`, `BoardId`, `BoardKind`, `BoardViewer`, `CanvasSend`, `CanvasSendData`, `Coordinate`, `Extent`, `Fill`, `Item`, `ItemBody`, `ItemId`, `ITEMS_MAX`, `ITEMS_PER_CALL`, `ItemStyle`, `messages`, `Motion`, `NewItem`, `NOTE_MAX`, `Palette`, `Placement`, `Point`, `POINTS_MAX`, `Rect`, `Rotation`, `Selection`, `SendArgs`, `Sketch`, `Snapshot`, `SNAPSHOT_NAME_MAX`, `SnapshotId`, `SnapshotName`, `SnapshotRead`, `SNAPSHOTS_MAX`, `STROKE_POINTS_MAX`, `StrokeWidth`, `StylePatch`, `TabId`, `TEXT_MAX`, `Unit`, `Viewer` |  |  |  |
| chrome |  |  |  | `AppTiles`, `HostKeepsSignIn`, `messages`, `PersonInitial`, `PluginsPage`, `Theme`, `TitleBarItem`, `useChrome` |
| coding | `CodingApp`, `messages`, `Project`, `ProjectInput`, `ProjectView` |  |  | `CodingRailActions`, `CodingRailRow`, `CodingRailRows`, `CodingRailSection`, `CodingRailSections`, `RailAction`, `RailModel`, `RailRow`, `RailRowView`, `RailView` |
| control | `ControlPlugins`, `FailingOrder`, `FailingPlugin`, `messages`, `PluginDetails`, `PluginEntry`, `PluginEntryOrder`, `PluginEntryState`, `PluginFileRef`, `PluginRowKey`, `PluginsStatus`, `PluginState`, `ProblemOrder`, `TOPICS_PAGE`, `TopicRow` | `agentsHoldWork`, `EntryInputs` (a type), `entryState` |  |  |
| environments | `MachineFetch`, `MachineId`, `MachineRow`, `Machines`, `MachineStatus`, `MachineV1`, `messages`, `plainFetch`, `ThisDevice` | `checkMachine`, `KeptTerminals`, `keptTerminals`, `MachineAnswer`, `machineAnswer`, `machineAvailable`, `MachineConnection`, `MachineConnections`, `MachineConnector`, `MachineDenial`, `machineDenial`, `machineFetch`, `machineGone`, `machineHome`, `MachineHost`, `MachineHosts`, `MachineKeep`, `MachinePlatform`, `machineStatus`, `machineTick`, `placedLocation`, `reachMachine`, `reconnectMachine` | `MachineEnvironment`, `MachineEnvs`, `MachineFetcher`, `MachineFetches`, `MachineProcess`, `MachineProcesses`, `MachineProcessOptions`, `MachineProcessStarter` | `MachineSettingsExtras`, `MachineSettingsPart`, `MachineSettingsPartProps`, `MachineSettingsParts`, `MachinesHold`, `useMachines` |
| files | `DownloadLasts`, `FileContent`, `FileEntry`, `FileEntryKind`, `FileName`, `FilePath`, `Files`, `FILES_PAGE`, `FILES_TEXT_MAX`, `FILES_UPLOAD_MAX`, `FilesCompleted`, `FileShown`, `FilesFound`, `FileType`, `FileTypes`, `fileTypes`, `FolderEntry`, `FolderEntryOrder`, `FolderListing`, `FolderRead`, `FoundEntry`, `HomeRead`, `messages`, `ReadFailure`, `ShownEntry`, `UPLOADS_FOLDER` |  |  | `FileLinking`, `FileLinkingContext`, `FileLinks`, `FileLinksProps`, `FileLinksProvider`, `FilePane`, `FilePicker`, `FilePlace`, `FilePreview`, `FilesPane`, `FileViewer`, `fileViewer`, `FileViewerProps`, `FileViewers`, `FolderPicker`, `PickerProps`, `useFileLink`, `ViewedFile`, `ViewerStatus` |
| harness | `conversationId`, `ConversationKey`, `conversationKey`, `DrawnEntry`, `drawnInput`, `ExpandedInput`, `ExpandedMention`, `INPUT_ENTRY`, `InputAuthor`, `inputAuthor`, `inputDraft`, `inputMentions`, `Location`, `LocationInput`, `messages`, `ModelChoice`, `PlacedMention`, `saidParts`, `SentMention`, `ServerInput`, `SessionInputs`, `ShownThing`, `ShownThings`, `THINKING_LEVELS`, `ThinkingLevel`, `ToolsAllowlist` |  | `againWhen`, `answered`, `CodeModeReply`, `CodeModeTool`, `Deadline`, `defineTool`, `DirectTool`, `ExactPart`, `getThing`, `getThingWith`, `GivenAnswer`, `HarnessEffects`, `HarnessLocation`, `HarnessPart`, `HarnessPlugins`, `HarnessSettings`, `HarnessTool`, `HeldThing`, `HeldThings`, `Holding`, `inEffectAt`, `InterfaceHarness`, `InterfaceHarnessParts`, `InterfaceHeld`, `interfaceSlot`, `KindPart`, `KindTool`, `KindTools`, `KindToolsDeclaration`, `KindToolsEntry`, `KnownSettings`, `makeAsAgents`, `MAKER_NOTE`, `makeWorkspaceAsAgents`, `noPlace`, `OpenHarness`, `RunSettings`, `SessionHarness`, `SessionObjects`, `SessionSettings`, `shownText`, `Shows`, `ThingHarness`, `thingHarness`, `ThingHarnessParts`, `thingTools`, `topLevel`, `WORKSPACE_FROM`, `workspaceTools` |  |
| home | `HomeApp`, `messages` |  |  |  |
| html-widgets | `AskId`, `EDITS_MAX`, `ERROR_MAX`, `ErrorKind`, `ErrorReport`, `ErrorReports`, `ERRORS_MAX`, `FrameAnswer`, `FrameAsk`, `FrameId`, `FrameRow`, `FrameSeen`, `messages`, `PRESENCE_MAX`, `PresentRow`, `RUN_CODE_MAX`, `RUN_FIELDS`, `RUN_VALUE_MAX`, `RUN_WAIT_MAX_MS`, `RUN_WAIT_MS`, `RunAnswer`, `RunArgs`, `SEND_MAX`, `SendArgs`, `STATE_BYTES_MAX`, `STATE_OPS_MAX`, `StateOps`, `VersionRead`, `VersionRow`, `WIDGET_BYTES_MAX`, `WidgetEdit`, `WidgetEdits`, `WidgetError`, `WidgetErrors`, `WidgetFrame`, `WidgetHtml`, `WidgetId`, `WidgetKind`, `WidgetSend`, `WidgetSendData`, `WidgetState`, `WidgetStateValue`, `WidgetVersion`, `WidgetView` |  |  |  |
| layout |  |  |  | `activatePane`, `applyPaneEdit`, `closePanes`, `groupOf`, `groupsOf`, `keepPane`, `keepPanes`, `markPending`, `messages`, `openPane`, `openPending`, `Pane`, `PaneDrop`, `PaneDropAt`, `PaneEdge`, `PaneEdit`, `PaneFocus`, `PaneGroup`, `PaneGroupId`, `PaneId`, `PaneLayout`, `PaneLayoutProps`, `PaneNode`, `panesOf`, `PaneSplit`, `paneTree`, `parsePaneTree`, `replacePane`, `splitPane`, `startPaneDrag` |
| login-import | `messages` |  |  | `ImportLogins` |
| markdown-documents | `COMMENT_MAX`, `COMMENTS_MAX`, `DOCUMENT_BYTES_MAX`, `DocumentComment`, `DocumentComments`, `DocumentCommentsData`, `DocumentEdit`, `DocumentEdits`, `DocumentId`, `DocumentKind`, `DocumentMarkdown`, `DocumentVersion`, `DocumentView`, `EDITS_MAX`, `messages`, `QUOTE_MAX`, `SendArgs`, `SentComment`, `VersionRead`, `VersionRow` |  |  |  |
| mcp | `McpAlias`, `McpServerId`, `McpServerKey`, `McpServerInput`, `McpServerKind`, `McpStatus`, `McpTool`, `McpToolCall`, `McpTransport`, `McpTransportInput`, `McpUrl`, `messages` | `McpSignInSource`, `McpSignInSources` |  |  |
| mentions | `defineMentionType`, `LABEL_MAX`, `MentionAvailability`, `MentionPart`, `mentionPart`, `Mentions`, `MENTIONS_MAX`, `MentionScope`, `MentionType`, `MentionTypeName`, `MentionWhere`, `messages`, `PartyMention`, `PartySubject`, `rankLabel`, `thingMentionType`, `ThingSubject`, `WorkspaceMention`, `WorkspaceSubject` |  | `Availability`, `Budget`, `ExpandAt`, `Expanded`, `Expansion`, `mentionExpander`, `MentionExpanderEntry`, `MentionExpanders`, `MentionTypeWorker`, `Said`, `SlashRewrite`, `SlashRewrites`, `thingMention`, `ThingMentionWorker`, `ToolsAt` | `byRank`, `carriesMentions`, `ChipProps`, `ChipTooltipProps`, `DraggedMentions`, `DragFile`, `dragMentions`, `droppedMentions`, `Found`, `LookProps`, `MentionChip`, `MentionGroup`, `MentionLook`, `MentionOutcome`, `mentionType`, `MentionTypeEntry`, `MentionTypePage`, `MentionTypes`, `OpenAt`, `PathRead`, `PathReaderProps`, `PathSubject`, `SourceItem`, `SourceProps`, `thingMention`, `ThingMentionPage`, `useMentionSearch` |
| preferences | `messages`, `MyPreferences`, `PreferenceKey`, `readPreferenceValue` | `Preferences` |  | `ChoiceOption`, `PreferenceChoice`, `PreferenceChoiceProps`, `PreferenceControlProps`, `PreferenceSection`, `preferenceSection`, `PreferenceSectionProps`, `PreferenceSections`, `PreferenceView`, `preferenceView`, `PreferenceViews`, `usePreference` |
| prompt | `AgentsFilesId`, `AgentsFilesKind`, `AgentsFilesSwitches`, `InstructionsId`, `InstructionsKind`, `InstructionsText`, `messages`, `SkillsId`, `SkillsKind`, `SkillsSwitches`, `SomeSkillsSwitches`, `SomeSwitches`, `SomeTemplatesSwitches`, `TemplatesId`, `TemplatesKind`, `TemplatesSwitches` |  |  |  |
| providers | `BUILT_IN_MODEL_PROVIDERS`, `BUILT_IN_PROVIDERS`, `builtInKindOf`, `LoginSource`, `LoginSourceInfo`, `messages`, `ModelCost`, `ModelId`, `ModelInfo`, `ModelProviderInfo`, `ModelCatalog`, `ModelProviderInput`, `ModelProviderV1`, `ModelProviderV2`, `ModelProviderV3`, `ModelProviderV4`, `ModelProviderV5`, `ConfigRevision`, `ConnectionPatch`, `HeaderShown`, `ModelFields`, `ModelView`, `ProviderConfigView`, `RequestProblem`, `KeyProblem`, `COMPATIBLE_APIS`, `CompatibleApi`, `CompatibleKind`, `COMPATIBLE_TYPE`, `ModelsRefreshedAt`, `PromptCache`, `PromptCacheChange`, `PromptCacheRetention`, `PromptCacheTier`, `ModelProviderPromptCache`, `DEFAULT_PROMPT_CACHE`, `ProviderId`, `ProviderRows`, `ProviderTypeId`, `providerTypeOf`, `RequestAuth`, `SessionModels`, `ListedProvider`, `SignInMethod` | `AccountCatalog`, `authorizeStored`, `CheckSchedule`, `CredentialChange`, `CredentialRow`, `listOffers`, `ModelDefinitions`, `ModelDefinitionSource`, `modelDefinition`, `modelInfo`, `ModelProviderType`, `ModelProviderTypes`, `ModelRows`, `modelRows`, `piAiFlow`, `redactedAnswer`, `setPromptCache`, `settleStored`, `StoredCredential`, `usableModels` | `ModelProviderCode`, `ModelProviderRequests` | `ModelPicker`, `ModelPickerHandle`, `ModelPickerProps`, `ModelPickerVariant`, `ModelsRefreshedRow`, `ModelsRefreshedRowProps`, `ModelsRow`, `ModelsRowProps`, `PromptCacheSettings`, `PromptCacheSettingsProps`, `SessionModelsHold`, `useModelNotice`, `useSessionModels` |
| radius | `AccountState`, `Enrollment`, `InPi`, `ListedMachine`, `Listing`, `MachineFacts`, `messages`, `RadiusAccount`, `RadiusAccountId`, `RadiusMachine`, `RadiusMachineId`, `RadiusMachineInput`, `RadiusMachineRow`, `RadiusModels`, `RadiusServerId`, `RemoteStatus`, `SignInAgainWhy` | `RadiusAccess`, `RadiusAccessValue` |  | `RadiusSetup` |
| secrets | `FileVaultKind`, `messages`, `VaultRecovery`, `VaultV1` | `MAX_SECRET_VALUE_BYTES`, `SECRET_KEY_BYTES`, `Sealed`, `secretError`, `Secrets`, `valueDamaged`, `valueUnavailable`, `VaultBackend`, `VaultBackends`, `withSecret` |  | `RecoveryKeyRow` |
| shell-env |  | `ProgramOptions`, `ProgramOutput`, `ProgramTexts`, `runProgram`, `ShellEnv`, `ShellVariableFollower`, `ShellVariableFollowers` |  |  |
| sessions | `AddAgent`, `AddAgentInput`, `AgentConversation`, `AgentKind`, `AgentKindV1`, `AgentKindV2`, `AgentKindV3`, `AgentKindV4`, `AgentThingId`, `CompactionOrNull`, `CompactionSettings`, `ConversationChoice`, `ConversationInfo`, `ConversationSetting`, `DefaultsFields`, `EntriesPage`, `EntriesQuery`, `FIRST_DEFAULTS`, `FIRST_HERE`, `ImageRef`, `ImageReference`, `LocationInputOrNull`, `LocationOrNull`, `messages`, `ModelChoiceOrNull`, `PresentPerson`, `ReadAt`, `ReplySchema`, `Returned`, `RunState`, `SAID_MAX`, `Send`, `SendPart`, `SessionDefaults`, `SessionDefaultsId`, `SessionDefaultsKind`, `SessionHere`, `SessionMention`, `SessionPresence`, `SessionStart`, `SessionSubject`, `SessionSummary`, `SessionWorkspace`, `StartLocation`, `Step`, `SubagentRow`, `ViewOrNull`, `Withdraw`, `Withdrawal`, `Work` | `modelOfferedCheck`, `nearestDefaults` | `emptyQueue`, `PlaceInput`, `placeOf`, `stopConversation`, `StopsDoc` | `FirstLogin`, `LocationPicker`, `LocationPickerProps`, `markOf`, `RowStatus`, `SessionLocation`, `SessionMark`, `SessionMarkProps`, `SessionStatus`, `TimeAgo`, `useConversationLocation`, `useMainConversation`, `useNearestDefaults`, `useSessionAgent` |
| sign-in | `messages`, `MySignIn`, `MySignIns`, `PeopleSignIns`, `PersonSignIns`, `signInOf` | `SIGN_IN_PREFIX`, `SignInFlow`, `SignInProvider`, `SignInProviders`, `SignInRoute`, `SignIns`, `UrlTokenLasts` |  | `pageSignIn`, `signOut` |
| ssh | `KeyFacts`, `messages`, `SecretHandle`, `SignInChoice`, `SignInView`, `SshAddress`, `SshHost`, `SshHostId`, `SshHostInput`, `SshHostKey`, `SshHostKeys`, `SshHostName` |  |  |  |
| subagents | `messages`, `SubagentToolsId`, `SubagentToolsKind` |  |  | `SubagentsBar`, `SubagentTitle` |
| terminals | `messages`, `TerminalId` |  |  | `TerminalsPane` |
| things | `messages` |  |  |  |
| tools | `CODING_TOOLS`, `CodingTool`, `CodingToolsId`, `CodingToolsKind`, `Disabled`, `messages` |  |  |  |
| transcript | `messages`, `SessionView` |  |  | `ArrivedCall`, `Attach`, `AttachDrop`, `AttachDropProps`, `AttacherProps`, `AttachReport`, `AttachResult`, `CallStatus`, `CardArgs`, `CardCall`, `Composer`, `ComposerButtonProps`, `ComposerHandle`, `ComposerPart`, `composerPart`, `ComposerParts`, `ComposerProps`, `ComposerSegment`, `entryRenderer`, `EntryRendererEntry`, `EntryRendererProps`, `EntryRenderers`, `FilesAtSend`, `Label`, `MessageMention`, `MessageMentionProps`, `MessageSender`, `NestedCall`, `OpenConversation`, `OpenConversationProvider`, `PathChip`, `PathChipProps`, `Quote`, `SenderLine`, `SenderLineProps`, `SessionComposer`, `SessionComposerHandle`, `SessionComposerProps`, `SessionPart`, `SessionPartProps`, `SessionParts`, `SessionSide`, `SessionSideProvider`, `ShownImage`, `SideOpenOptions`, `SideOpens`, `sidePart`, `SidePartProps`, `SidePlacement`, `SideTabNameProps`, `TextItem`, `TextSourceProps`, `ToolCall`, `ToolCard`, `toolCard`, `ToolCardEntry`, `ToolCards`, `ToolDiagnostic`, `Transcript`, `TranscriptProps`, `useMarkRead`, `useOpenConversation`, `useSessionSide`, `WorkingMark`, `WorkingMarkProps` |

**Host packages.** Besides the API's entry points, a facet imports the packages its kind's process hands it (`KINDS` in
`apps/p4/src/app.ts`), one instance each; its build leaves them out. Server and worker facets get the API alone. A web
facet also gets React (`react`, `react/jsx-runtime`), React DOM (`react-dom`, `react-dom/client`), Elanor
(`@earendil-works/elanor-react`), Marked (`marked`, the markdown lexer), Elanor's Markdown
(`@earendil-works/elanor-markdown/react`, its components, drawing formulas, diagrams and code with the page's engines,
and `/core`, its parser) and the Base UI parts Elanor is built on, Elanor's own copy:
`@base-ui/react/accordion`, `button`, `collapsible`, `context-menu`, `popover` and `tooltip`. Base UI's `mergeProps`,
`useRender`, `CSPProvider` and `DirectionProvider` come from Elanor, which exports them from that copy. A plugin's own
copy of React DOM or Base UI would hold its own React contexts, which Elanor's components around it cannot reach (a Base
UI part from a second copy inside Elanor's collapsible finds no root); and a built-in plugin has no packages of its own.
Icons are no host package (the whole set would weigh 695 KB gzipped in every page): `/v1/web` offers its icon set by
name.

A plugin, a third party's too, uses the exact versions p4 pins, and their types come with the installed p4
(`@types/react`, `@types/react-dom`): it never declares a host package as its own dependency. One that does anyway still
gets the page's instance at run time (the build leaves the specifier to the page), but its type check then runs against
its own copy, which may not be what runs. The versions are the `dependencies` of the installed p4's `package.json`
(`node_modules/@earendil-works/p4/package.json`), which `npm ls --depth=1` lists under `@earendil-works/p4` where p4 is
installed; a p4 upgrade can move them. Another Base UI part (`@base-ui/react/menu`, the bare `@base-ui/react`) or
another entry point of React DOM is never a plugin's own dependency either: bundled, it would be a second copy, so a
build refuses it (`"@base-ui/react/menu": not a host package; the app shares ...`, wherever it is imported, a
dependency's file too), and the page offers it like the six on request, a base change. Any other package is the plugin's own dependency, bundled into
its facet.

**Typed ids.** Every id, key, registry name, time, path and view id has a brand: a type-only name on a `string` or
`number` (Chord's `Brand<B, N>`, its schema `str<T>()`, `int<T>()`, `num<T>()`), the same JSON, check and fingerprint
as the plain schema, refused by TypeScript where another brand belongs. Each is a type and a schema constant of one
name, in `/v1`:

| What | Type | Field name |
|---|---|---|
| a workspace, a session (a session's id passes as its workspace's, not the reverse), a person, a group | `WorkspaceId`, `SessionId`, `PersonId`, `GroupId` | `workspace`, `session`, `person`, `group` |
| any thing | `ThingId` | `thing` |
| a thing of one kind or interface | `IdOf<typeof Kind>` (a `ThingId` that also carries the kind's name and its interface's); aliases `<KindNoun>Id` (`AgentThingId`, `MachineId`, `ProviderId`, `DocumentId`, `CodingToolsId`) | `agentThing`, `machine`, `provider`, `document` |
| a thing or a workspace (a grant's target, a list row, a mark's or a row fact's row) | `ThingOrWorkspaceId` | `thing`, `row` |
| a key a key function makes | `PartyKey`, `CallerKey`, `SourceKey`, `ItemKey`, `ManagedByKey`, `ConversationKey` | `partyKey`, `callerKey`, ...; `conversation` (below) |
| a kind's name | `KindName` | `kind` (never `of`) |
| a time, epoch ms | `EpochMs` (`epochNow()`, `epochPlus(at, ms)`, `epochOf(ms)`, `NO_TIME`) | `<event>At` |
| a folder path on a machine, a workspace's path text, a view's or an app's id | `FolderPath`, `WorkspacePath`, `ViewId` | `folder`, `path`, `view` |
| a plugin's own id | `<Noun>Id` in its contract, `Brand<string, "<plugin>.<noun>">` | `note: NoteId`; a row's own id too, never a bare `id` |

- A field that names a role keeps its name with the brand (`parent`, `madeBy`, `redeemedBy`, `managedBy`, `through`,
  `from`); a generic one is named for what it holds.
- A field holding a key is `<noun>Key` where a `<noun>` field would hold the object itself (`partyKey`: `party` holds
  a `Party`); a key that is its noun's only identifier is named after the noun (`conversation: ConversationKey`).
- A plugin's own brand is named `<plugin>.<noun>` (`Brand<string, "acme.polls.vote">`), as kinds are:
  brands are told apart by name only, so two plugins' `"device"` ids would pass for each other. A convention: a brand
  is type-only and `plugin()` makes none ("Names" below).
- Tick names have no brand: `TickName<C>` (Chord's) where the kind is known, `string` in generic rows, field `tick`.
- **One place makes each:** the things layer's make (a `ThingId`, a workspace's `WorkspaceId`; `makeThing` answers
  `IdOf<typeof Kind>`; a session's workspace is a `SessionId` through `sessionOf`), the people writes (`PersonId`,
  `GroupId`), each key function (`partyKey`, `callerKeyOf`, `sourceKey`, `itemKey`, `managedByKey`, `conversationKey`)
  and its parser, `plugin(...)`'s `thing`, `workspace`, `interface` and `kindName` (`Kind.name`, a
  `KindName`), the page's address parser, `plugin(...)`'s `view` and `app` (`ViewId`), `epochNow()` (the clock;
  `epochPlus(at, ms)` a time and a span, `epochOf(ms)` an outside library's ms, rounded; `NO_TIME` none), `PI_WORKSPACE`
  (`""`: Pi, whatever its id: `Workspace { workspace: PI_WORKSPACE }`, `SelectionList { ..., workspace: PI_WORKSPACE }`,
  `ThingsList { workspace: PI_WORKSPACE, ... }`; never a thing's params, whose workspace a kind reads as an id),
  and in tests `ids` (`/v1/testing`). Everything read back (params, rows, arguments, answers) comes typed through its
  schema; `idOf(Kind, row)` narrows a mixed row (`{ thing, kind }`) to `IdOf<typeof Kind>` by its kind, else
  `undefined` (for a union of kinds, `IdOfEither<A | B>`: either kind's id, never both).
- **New UUID ids are UUIDv7s:** an id the base or a plugin mints as a UUID (a thing's, a workspace's, a person's, a
  group's, an invite's, a plugin's own row id such as a note's, a request id) is `uuidv7()` from `/v1`, Chord's
  generator (`/v1/server` and `/v1/worker` export the same function, in place of pi-ai's); one derived from a key is a
  UUIDv5 (`thingIdFor`, section 4, "Keyed things keep their id").
  - The ids one generator mints sort in the order it minted them, so new keys sit together in their index instead of
    anywhere in it. That is locality, not an order: older UUIDv4 rows and UUIDv5 keys stay where they sort, ids of
    different processes (the server, each session's worker, a restarted one) interleave by their milliseconds only,
    and a mint's order is not its commit's (a make mints its id before its hooks run).
  - An id of another format keeps it, as what carries it requires: a token's id (a sign-in's id is `newToken(12)`, the
    first half of its `<signIn>.<secret>` token; a backup copy's id is eight hex digits in a file's name) and a
    protocol's (a forward's id, `ForwardId`, is a DNS label at Radius).
  - Ids are opaque: stored UUIDv4s stay as they are, and nothing migrates them.
  - `randomUUID` stays where a value must be unguessable, which a UUIDv7 is not (its sequence is a counter): the login
    shell's marker (`shell-env`). Test code standing in for another service mints that service's ids (the fake Radius
    relay's channel ids are UUIDv4s, as `remote-protocol.ts` checks them). The page's own keys stay `randomUUID` too
    (a history entry's key, a send's request id, an editor's chip id): no store or other page reads or compares them,
    so a UUIDv7's index locality, the reason ids are made v7, never reaches them.
- Contract params stay generic (`THING_PARAMS = { workspace: WorkspaceId, thing: ThingId }`); the typed entry points
  narrow: `useThing(Kind, workspace, thing: IdOf<typeof Kind>, read)`, `thingAs`, a kind's `implement` and
  hooks (`thing: IdOf<typeof Kind>`).
- A brand changes no stored data (no version bump).

**Names.** Names written by hand with a prefix nothing checks (`notes.notes`, `coding.pinned`) would clash three ways
when two plugins declare one: Chord
refuses the second whole for a served name ("served twice": objects, kinds, Selections); a mark, a view or app id, a
component, a preference or a route silently goes to the first plugin by name; message namespaces merge. So every name a
plugin declares is its **plugin name**, a dot and a short name, and `plugin("<name>")` is the only way to make one. The
plugin name is plain: dot-separated kebab-case parts, each starting with a letter (`polls`, `acme.polls`, `my-tools`),
at most 128 characters (every name it makes is `<name>.<short>`, and a view id is at most 256), its author's to make
unique (dots namespace it, as a domain does); a `package.json` names nothing (its npm `name` plays no role, a scoped
`@acme/…` one included). The built-ins are `pi.<plugin>` (`pi.markdown-documents`, `pi.things`, `pi.sign-in`); the base's own names
are `pi.<short>` and no plugin is named `pi`. `pi.` is reserved for pi core (the base, the built-ins and Durable's own
names): other plugins never name anything `pi.…`, by convention (nothing checks it). A plugin keeps its maker in a
module of its own, `plugin.ts`, named `<plugin>Plugin`: `contract.ts` imports `messages.ts` for its ticks' labels, and
both name things with it.

```ts
// polls/plugin.ts
export const pollsPlugin = plugin("acme.polls");

// polls/contract.ts
export const PollsKind = pollsPlugin.thing("poll", { ... });         // "acme.polls.poll"
export const Voted = pollsPlugin.mark("voted", bool(), false);       // "acme.polls.voted"
export const PollsStore = pollsPlugin.local("store", { ... });       // "acme.polls.store"
pollsPlugin.name;                                                    // "acme.polls" (a PluginName)
pollsPlugin.id("poll");                                              // "acme.polls.poll"
```

| Method | Makes |
|---|---|
| `thing`, `workspace`, `interface` | a kind, a workspace kind, an interface (sections 3, 8, 7) |
| `thingValue(Kind, short, { version, schema, empty, migrate? })` | a value per thing of one of the plugin's own kinds, stored, versioned and retired with its thing by the base (section 4, "A value per thing") |
| `local`, `remote`, `registry`, `table`, `document`, `job`, `columns`, `hostKind` | Chord's contracts, registries, tables, documents, jobs, column sets (other plugins' conditions and joins read them), host kinds; `remote(short, declaration, { linger: false })` for a contract whose holding counts: a page's reference to it never lingers (section 18, `useHeld`) |
| `messages(catalog)`, `messages(catalog, short)` | the plugin's catalog, its namespace the plugin name; a second catalog of its own, `<plugin>.<short>` (the things layer keeps its page components' texts apart from those its base files read) |
| `mark`, `selection` | a mark, a Selection (section 14) |
| `preference` | a personal preference's declaration (section 16) |
| `view(name)`, `app(name)` | a view or app id (section 21), a `ViewId` keeping its name in the type: the token other plugins name it by (`Recommended`, "Opens with", section 8). A plugin exports its tokens from its `contract.ts` (`export const CodingApp = codingPlugin.app("app")`, `export const DocumentView = markdownDocumentsPlugin.view("document")`), other plugins import a built-in's from its contract (`import { CodingApp } from "@earendil-works/p4/v1/coding"`), and everything naming an app or view takes the token (`appView`'s `app`, a view's `view`, a `Face`, `offerDefaultApp`, a kind's `views`, `Recommended`): no id is written as text. A component drawing a view or app is named apart from its token (`DocumentScreen`, `CodingAppView`) |
| `modalRoute(name)` | a modal route's id (section 21, "Modal routes"), a `ModalRouteId`: a view id's characters, a brand of its own (it goes nowhere a view's or an app's id goes); the token a link to it and its registration take (`export const MeModalRoute = chromeWeb.modalRoute("me")` in the chrome's `contract.web.ts`) |
| `route(path)` | an HTTP route, `/x/<plugin>/<path>` |
| `entry(name)` | a Durable entry kind (what `defineEntry` takes) |
| `kindName(name)` | a kind's name (`KindName`) where no token names it (the things layer's `workspace` name for workspaces' own rows) |
| `role(name, { label })` | a plugin role (`PluginRole`): an extra on a role row, named in its kinds' ticks' `atLeast` (section 11) |
| `id(name)` | the name itself, for every other name in a space plugins share (below) |

`/v1/web`'s `plugin("<name>")` is the same with `component(name)`, a component token (section 18), which is a React
component and so stays out of `/v1`: a plugin's `contract.web.ts` declares its tokens with it
(`const pollsWeb = plugin("acme.polls"); export const PollChip = pollsWeb.component<Props>("chip")`). `plugin()` makes
names; facets register with `defineFacet`, the things layer's helpers (`thingServer`, `thingPage`) and the harness's
(`thingHarness`, `thingTools`), which take the names it made.

- **Only through `plugin()`.** `/v1` exports no raw definer: not `defineThing`, `defineWorkspace`, `defineInterface`,
  `local`, `remote`, `defineRegistry`, `defineTable`, `defineDocument`, `defineJob`, `defineMessages`, `defineColumns`,
  `hostKind`, `defineMark`, `defineSelection`, `defineEntry`, nor `/v1/web` `defineComponent`. The base keeps them for
  its own names, which start with `pi.`; its host kinds `server` and `session` keep the names Chord's app kit gives
  host kinds (no `pi.`). The things layer's `defineThing` and `defineInterface` (in the base, `src/things`) take Chord's
  `remote` from `plugin()`; no entry point exports `remote` or its types.
- **A short name** is kebab case starting with a letter, as every part of a plugin name: `[a-z][a-z0-9]*(-[a-z0-9]+)*`,
  lowercase words joined by single `-` (no `.`, `_`, `--`, no `-` at either end, no digit first); `plugin()` refuses
  anything else at declaration, and a view's or an app's id (`VIEW_ID_PATTERN`) is such parts. Why: agents see a kind's
  name as a JavaScript identifier, `.` written `__` and `-` written `_` (`pi.environments.this-device` as
  `pi__environments__this_device`), which converts back only when no name holds `_` or `--`, and is an identifier only
  when no part starts with a digit. So a name's plugin is everything before its last dot (`pluginOfName`, the things
  layer's: `acme.polls.poll` is `acme.polls`'s). Names not made through `plugin()` (ticks, members, columns, index names
  such as `by_time`, message keys, tool names) keep their own rules.
- **A name in a space plugins share is prefixed**, through `<plugin>Plugin.id(short)` where no method makes it: besides
  the declared names above, a `contribute` object's name, a `ThingReferences` name, a page-state or localStorage key, a
  list's screen id, a Durable extension's or signal's name, a store owner's name (the harness's Durable storage,
  `harnessPlugin.id("durable")`, whose tables are `<owner>:<table>` in the session's store), a telemetry counter's name,
  a `PluginError`'s code. A key composed of a name and other parts (a page-state key, a stored grid's record) joins them
  with `:`, which no name holds: `${pollsPlugin.id("grid")}:${workspace}`, never a `.`, which would read as another
  name. **Stays short** what one plugin's own object scopes, or the model sees: ticks, members and events (their
  contract's), table columns and index names (their table's), message keys (their namespace's), summary fields, the
  segments of a view's piece; direct tools' names, which model APIs limit to about `[a-zA-Z0-9_-]{1,64}` (`read`,
  `bash`), and other always-installed tools' `<noun>__<verb>` (`walk__wait`): the harness reports their clashes; and
  `ServerCommands` names, which people type (`p4 owner-link`): the registry reports a duplicate. A kind's tools and
  its code-mode namespace are not short: they are the kind's declared name, plugin prefix included, in agent form
  (`acme__tally__tally__add`, `pi__markdown_documents__document`, section 6). They are behind code mode, never declared to a model
  API, so no length limit applies.
- **No registration check.** Nothing checks that a plugin declares only its own plugin name's names: authors make their
  names unique, and a clash surfaces where it does harm, through Chord's "served twice" (a kind, an object, a
  Selection) and the registries' duplicate reports (a view, an app, a mark, a component: the first in plugin order
  wins and the second is reported).
- **Plugin order.** Wherever this document orders or picks across plugins "in plugin order" (a registry's first
  contribution winning a key, a target's views, apps and the first app home falls back to, a coding
  session's parts, the move dialog's options), it is Chord's plugin order: by `PluginPath`, each plugin's folder path in
  its root (the built-ins `admin`, `chrome`, ..., a third party's `acme-suite/polls`), not its declared name. A third
  party's plugin sorts by its folder, wherever it is installed under the same folder name.
- **Stored rows name a plugin by its declared name** (`madeBy`, `managedBy`, a cleanup's source: `{ kind: "plugin",
  plugin: "acme.polls" }`), taken from a kind's name (`pluginOfName`), never Chord's name of the plugin (its folder's
  path, `PluginPath`), which moves with a folder and is the host's alone.
- **In addresses** (section 21): a view or app id goes as it is, in a query value (`?view=pi.transcript.session`) and
  inside a path segment (an app's piece, a tab key: `~v.pi.transcript.session`), since no name holds `/` or `~`. A
  plugin's HTTP routes live under `/x/<plugin>/` (`/x/acme.polls/export`); the base's own stay under `/_p4/`
  (`route(path)` builds the path; sign-in serves `/_p4/sign-in/`, `/_p4/sign-out` and the invite page at
  `INVITE_PATH`, `/_p4/invite/`, base paths). No short aliases:
  they would bring the clashes back. `VIEW_ID_PATTERN` is a view's or an app's id: dot-separated kebab-case parts, each
  starting with a letter, at most 256 characters.
- **Chord's name characters have no `~`:** `[a-z0-9@/._-]` (Chord's `design.md`, "Names"), and p4's plugin names are
  narrower still. No name, view or app id holds `~` or `/`, so a host's `~` delimiter is safe by construction (an
  app's piece segments, `~settings`, `~plugins`).
- **Stored data carries the plugin's names** (`pi.markdown-documents.document`; plugin-own brands too, section 2 "Typed ids"):
  things-store rows naming a kind or a plugin, marks, Selection and preference names, Chord tables and documents (their
  names are SQL table names). A plugin renamed (another `plugin("<name>")`) renames its stored data (accepted).

Each entry point lists p4's own names here exhaustively, types included, and names what it re-exports, each surface
with its members or as a whole module. The base exports only what exists today (the base's names and the re-exports
above); the item that builds a name adds it. `apps/p4/test/entry-points.test.ts` pins each entry point's runtime names
(types leave no trace at run time: the type names are this table's promise, checked by the code and tests that import
them).

Facets are found by file name: `server.ts`, `web.tsx` and `worker.ts`, each with a default export from `defineFacet`; a
`package.json` above them only brings dependencies.

- **A plugin's own kind** lives in its `contract.ts` (Chord's convention for data every facet imports); pieces only one
  host needs go into `contract.<host>.ts` (`contract.server.ts`, `contract.worker.ts`, `contract.web.ts`: only that
  host's part, never the shared contract again; always `.ts`, a component token being no JSX). Its facets import it relatively.
- **A built-in kind** comes with its plugin's contract: other plugins import it as `@earendil-works/p4/v1/<plugin>`
  (`import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents"`), never from the plugin's other files. Every name a
  built-in's contract files export is its API, as `/v1*`'s are. The contract is
  bundled into each importer as a tracked copy, no input of the base: editing it (a kind's `contract.ts` too) rebuilds
  its importers, a reload; a consumer still on an old copy binds through `accepts` or waits `contract_mismatch` until
  its rebuild, never reads wrong data.
- **A third-party kind** is a dependency of its importer, pinned to a version (npm or git, as Chord's contracts are
  shared): `"@acme/polls": "1.2.0"` (the polls repository's npm name) in the importer's `package.json`, then `import {
  PollsKind } from "@acme/polls/contract"` (data, no server or page code), bundled into the importer from its
  `node_modules`: the contract is copied, and the polls plugin must be installed too for anything to serve it. Its holds
  carry the pinned contract version; the polls plugin serves older versions through its contract's history (`evolve`,
  `accepts`). The things layer reads a kind's things data (`for`, `atLeast`, `make`, input) only from the kind its
  own plugin registered with `thingServer`, never from an importer's copy, so a pinned copy only holds the thing at its
  version. Its components and server code come through registries (`<ThingPart>`, section 18).
- **An interface is imported as a kind is:** a built-in one (`MachineV1`) through its owner's contract
  (`@earendil-works/p4/v1/environments`), a third-party one as a pinned
  dependency on its owner's repository (`import { CameraV1 } from "@acme/cameras/contract"`), by its owner, by every
  kind implementing it and by every consumer. Each importer bundles its own copy, so copies are compared by identity
  (name, version, fingerprint), never with `===`; a copy that differs from the owner's at its version is refused, not
  cast (section 7).
- **An apply rebuilds the plugins whose files changed; a base change needs a restart** (things-decisions 139 and 174):
  an apply rebuilds every plugin whose build read a changed file, and looks at the plugin roots again, so a plugin added
  to or removed from a root since is loaded or dropped by that apply. A root the app marks installed (a release's
  shipped plugins) is never watched or read by an apply: it changes with an upgrade, which restarts. A change of what a
  base read (the page's, the session workers', the server's own: `src/`, the base's entry points and the things layer
  among it, and Chord; never a plugin's file, a built-in's contract included) is never applied live: the apply answers
  "restart needed" with the changed files, and the server's restart applies it (session workers resume through Durable,
  open pages reload on the new base). While a file the page's base read changed, an apply publishes no page scripts
  either: plugin scripts built against the new `/v1` would fail in pages running the base the server built, a page
  loaded fresh included; the page's step fails its host ("base code changed: restart first", then those files), its
  plugins stay changed, and the first apply after the restart publishes them. An apply that could not compare a base
  (its files would not resolve, as with a syntax error in a server file) never answers success silently: it says "base
  not compared" with why, and compares again at the next apply. A base's recording that hangs counts as not compared
  past a deadline (3 minutes, things-decisions 237), so the rollout goes on: a scan is ended, its process killed, and
  tried again at the next apply; the page's build is the web surface's and runs on (the page's publish fails meanwhile,
  its plugins kept for a later apply), and its record is added when it ends. A release compares no base: its base, as
  its shipped plugins, changes only with an upgrade. A third-party kind is part of its importer's build, as the version
  it pinned: it changes for that importer when the importer's dependency is bumped and installed.
- **UI texts are messages,** never literals: `messages.message("tickWrite")`, shown in the reader's language with
  `useMessages(messages).t`. Agent-facing text (tool descriptions, prompt sections) is plain English.

---

## 3. Things: `<plugin>Plugin.thing`

A kind is declared once, as data: its members, its ticks with the lowest role that has each, and who may make one
(`atLeast`, `make`, `seed`, `override`). Notes is the running example (all files in section 24): the notes plugin is
gone, taken over by Markdown documents (`pi.markdown-documents`), and its code here shows the pattern:

```ts
// notes/plugin.ts: the plugin's maker, in a module of its own that every file declaring a name imports (section 2)
export const notesPlugin = plugin("pi.notes");

// notes/contract.ts
export const NotesKind = notesPlugin.thing("notes", {                // "pi.notes.notes"
  version: 1,
  make: { atLeast: editor },                                           // people and agents with Editor at the place
  state: { order: NotesOrder, list: listOf(Note) },
  methods: {
    more: method(),
    page: method(obj({ after: opt(str()) }), NotesPage),
    add: method(obj({ text: NoteText }), NoteId),
    edit: method(obj({ note: NoteId, text: NoteText })),
    remove: method(obj({ note: NoteId })),
    setOrder: method(obj({ order: NotesOrder })),
  },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["order", "list", "more", "page"], atLeast: viewer },
    write: { label: messages.message("tickWrite"), gives: ["read", "add", "edit", "remove", "setOrder"],
             atLeast: participant },                                   // Write includes Read
  },
  input: obj({ text: opt(NoteText) }),
});
```

| Field | Meaning | Default |
|---|---|---|
| `implements` | the interface it implements (one at most), merged into its contract under the merge rules (section 7) | none |
| `version` | the kind's one version: its Chord contract's (members and ticks); every change of either bumps it (section 23) | required |
| `state`, `methods`, `events` | the members a reference has. `name` is on every reference and may not be declared: read live, never admitted, so a rename changes it on the same binding and re-admits nobody | none |
| `ticks` | each: `label` (a message), `for` (`"people"`, `"agents"`, `"all"`), `gives` (members and other ticks of the kind), `atLeast` (the lowest rung that has it: `viewer`, `participant`, `editor`, `admin`; or a list whose entries each mean "that role and above", a plugin role among them: `[admin, Moderator]`; or one each for people and a session's agents, `{ people: editor, agents: admin }`: a tick that changes what agents may do (configuring their tools, Defaults, instructions) puts agents at Admin, so a setup agent configures and a session's own agents, Editor of their session, don't; only on a tick `for: "all"`). Without `gives`, a tick that gives no member, granted by its own name. Without `atLeast`, Admin's | `for: "all"`, Admin's |
| `make` | who may make one: `{ atLeast, for? }`, the lowest rung at the place (one, or one each: `{ people: editor, agents: admin }`) and whom it may go to (`"people"`: a person makes it, an agent asks with `pi__things__workspace__request`, planned with ERNDL-1280). Without it only its plugin's server code makes one | none |
| `override` | a nearer one overrides those above: one per place, and at a place the nearest one shown applies (coding tools, AGENTS.md files, skills, templates, session defaults: a place that wants it different makes its own, Override here, section 20). A second make or a move into a place with one is refused ("This place already has one: edit it"; "+ New" offers none there, `makes` leaving the kind out). Hiding one from above at a place (`hideThing` `shown: false`, Disable here) hides every one of the kind from above there and below, as a quiet place does for that kind: none applies there (no fallback to one further up), the kind's own "nothing" holds (no coding tools, no AGENTS.md files, the first session defaults; its words: `thingPage`'s `hiddenLine`, section 5) until one is made there (Override here) or shown again; a quiet place (`showsThings: false`) hides it with everything from above; `shown: true` brings a chosen one back (the nearest shown applies). Left `false`, the kind adds up: any number per place, every one from Pi down applying (instructions: each place's, the nearest place last), each hideable one by one at a place below (Disable here keeps that one from the place and everything below it, as a session hides the rules of its project it doesn't want), all hidden by a quiet place | `false` |
| `appliesOnlyBelow` | its things only shape workspaces made below the place they live in (session defaults: read when a session is made below), so none lives in a workspace that holds no workspaces (a leaf, a session; one whose kind no plugin registers now): `makes` leaves the kind out there (no Override here, no "+ New" row), and a make there (server code's too, at the commit), a workspace made with one there (a leaf's fixed or starter things) and a move there are refused (`appliesOnlyBelow`: "This only applies to workspaces made below it, and this place holds none."; section 8). One from above still shows in such a place, read only, and can be disabled there. `KindView` carries it, so an agent's refusal says why. Use it only for a kind whose things are read when something is made below them | `false` |
| `input` | schema of what the make step hands over; an object, `{}` when nothing is asked. Never a secret: that comes as a one-time attempt handle (section 15) | `obj({})` |
| `seed` | `{ name, input }`: the plugin seeds one in Pi when the kind registers and none exists, a fixed thing of Pi (no Delete or Move, for every caller; section 8); with no `make`, the only one | none |

**A kind declares no view ids:** which views a kind has is its `thingPage` registration alone (section 5), the first
its default; nothing on the server reads view ids, and `ThingPart` takes any view id (section 18).

Kind names are `<plugin>.<name>`, made by `<plugin>Plugin.thing(name)` (section 2, "Names"); thing kinds, workspace
kinds and interfaces share one name space (each serves `<name>.kind`, so Chord refuses a second at load). One plugin
serves a kind: a second plugin serving the same kind fails to load (its error names the kind and the plugin serving it),
and the first keeps working. A duplicate kind is two plugins claiming one contract, an author's error, so it is refused,
not resolved; "the first in plugin order wins, the second is reported" holds for entries of registries (tool cards,
`appView`, an app's own registries), not for kinds, workspace kinds or interfaces. No registration checks whose name an
entry declares (section 2, "Names"): a name two plugins declare surfaces as "served twice" for a kind and as the
registry's duplicate report for an entry.

**The kind holds a Chord contract.** `<plugin>Plugin.thing` (the things layer's `defineThing`) passes the members and
each tick's `label` and `gives` to Chord's `remote()`, with the things layer's params `{ workspace, thing }`
(`THING_PARAMS`: a `WorkspaceId` and a `ThingId`), its host address and its admission (who calls; `granted` the ticks;
never the thing's name, which is read live); `NotesKind.contract` is that contract (a reference is
`self.get(NotesKind.contract, { workspace, thing })`, section 14). Chord fingerprints and versions members and ticks
together, so a kind has one version. `for`, `atLeast`, `make`, `override`, `appliesOnlyBelow`, `input` and `seed` are
the things layer's own data, read live from the kind its plugin registered (changing them needs no version). When a kind
is declared, the things layer computes its table once: for each rung and audience, the ticks it has (every tick whose
`atLeast` the rung reaches, with what they give), and for each plugin role the ticks it adds; an admission looks the
caller's rung up there (section 11), and each registration records it (section 23). Kind APIs take the kind
(`useThing(NotesKind, ...)`, `makeAsAgents(here, workspace, NotesKind, ...)`, `mayMake(makes, NotesKind)`); Chord APIs
take `NotesKind.contract`. The things layer reads a kind's ticks, labels and gives from the contract
(`ticksOf(NotesKind.contract)`), never from a copy.

**A kind's next version** is `Kind.evolve(edit, data?)`: Chord's member and tick edits on its contract (`name` kept),
its things data carried over and overridden by `data` (a new `input` the next version's), checked as a declaration is;
`{ implements: NextInterfaceVersion }` in `data` moves it to a later version of its interface (section 7). The kind
keeps every version's contract handle (`Kind.info.versions`), what holders of older versions bind and what
`thingServer`'s `accepts` maps them through (section 4).

**Permission or contribution.** Problem: some ticks guard something, others hand the party something, and both come
from the party's role. Example: a document's Write lets a party write it, Send lets it write to a session's agents, Make
and Share let it work on a workspace (permissions). Instructions' Read, held by an agent, puts their text in its
prompt, the coding tools' Use puts the tools switched on in its hands, a login's Use lets its models answer the agent
(contributions). Rule: both are ordinary ticks, handled the same way. **A switch is no tick**:
which of a thing's features are on (the coding tools' Bash, an MCP server's tools) is the thing's state, edited with
its Edit (people at Editor, agents at Admin); a place that wants it different makes its own nearer one (Override here,
section 20), which replaces the one from above whole.

Rules:
- **Every thing has a `name`** from the things layer; renaming is the workspace's Rename (section 8). A thing a plugin
  makes (a seeded thing, a fixed thing) has a name that is data (people rename it), not a message.
- **A member no tick gives is there for everyone let in.** Forgetting to put a member under a tick is the author's
  mistake; the guide warns, the API doesn't guard.
- **Each kind gives people the tick that means something to them, at the rung that expects it** (the table per kind:
  [ERNDL-1534 Audit every tick against the roles model](https://linear.app/earendil/issue/ERNDL-1534)): reading at
  Viewer, using and changing content at Participant, configuring at Editor, people and roles at Admin:
  - a machine: Read (Viewer: people see it, its status), Use ("may start sessions here", Participant) and the agents'
    Work (Viewer);
  - a login: Read (Viewer: people see it, its account line and models), Manage (sign in again), Admin's: its maker is
    Admin of what they made; removing a login is removing it (Move);
  - session defaults: Read (Viewer, people and agents) and Edit (`{ people: editor, agents: admin }`);
  - a kind with little for people (coding tools): Read (Viewer: which tools are on) and Edit (its switches, `{ people:
    editor, agents: admin }`). Settings sections and lists show what applies to someone who can't edit it, so every
    built-in kind people meet has a people tick at Viewer. A kind with no people tick lets no person in, the owner
    included (no reference, Settings or state); Hide and Move holders see its rows in the management listing (section
    14).
- **No Open tick.** A kind that wants a read-only level declares Read, as Markdown documents does.
- **No settings.** A setting is state plus a method behind a tick (`setOrder`); the Settings part (section 5) and tools
  (section 6) call that method.
- **Events** are fire-and-forget members, declared as a schema per event (`events: { voted: Vote }`): a tick gives one
  like any member (`gives: ["voted"]`), and one no tick gives reaches everyone let in. Nothing is stored; a caller not
  listening misses it. Serving one: section 4; listening: sections 5 and 6.
- **What `granted` holds.** A caller's `granted` (in `implement`, on a reference, on a held thing) is Chord's one set:
  the ticks granted, the ticks those give, and the members they give. So `granted.has("write")` and
  `granted.has("add")` both answer, and a tick that gives no member (a machine's agents' Work) is read the same way:
  `granted.has("work")`. An answer read as data (`things.answerOf`, `givesTo`, `SessionAccess`) lists the same ticks:
  the ticks given and every tick they give (section 14).
- **A tick may give ticks.** `moderate: { gives: ["history", "export"] }` with `export` a tick of its own: granting
  Moderate grants Export too (Chord takes the closure; a cycle is refused at declaration). A tick's `atLeast` is never
  above that of a tick that gives it (Moderate at Editor giving Export at Admin is refused): a rung's ticks are closed.
- **An editing tick gives the reading one.** Problem: a party given Write but not Read could change a document it
  can't see. Rule: a kind's editing tick lists its reading tick in `gives` (a document's `write: { gives: ["read",
  "writeVersion", ...] }`),
  never Read's members again (one list, no drift). Writing without reading (a drop box) is a tick of its own
  (`drop: { label, gives: ["add"] }`) at its own rung.
- **Names are unique.** A name is one member or one tick, never both, over the kind's whole history (a tick is never
  named like a member ever declared, and the reverse), because one `granted` set holds both. Ticks are verbs; a
  method that would collide takes another name (polls' `castVote`, the workspace's `moveThing`,
  section 8).
- **Decide what each tick gives in version 1.** Whether a member is given by a tick or plain is fixed over a history:
  making a plain member given, or removing the last tick that gives one, starts a new history base (section 23).
- **Audience.** A tick may `give` only ticks whose `for` covers its own (a people tick no agents-only tick, a
  `for: "all"` tick only `"all"` ticks); the declaration refuses anything else. A person's rung never gives an
  agents-only tick, an agent's never a people-only one.
- **The maker is Admin of what they made:** the things layer writes `(T, maker, Admin)` with the thing (a person, or a
  session's agents), so a login's maker keeps its Manage while only Editor of the place. The owner is Admin of Pi, a row
  written with the owner flag (section 10).

---

## 4. A thing's server side: `thingServer` and the plugin's store

The plugin's **store object** (a `local` with empty params) owns its tables, declares named queries with schemas, and
does each write in its own transaction. `thingServer` serves the kind's object for one caller on top of it. A kind
whose data is one value per thing needs no store: a thing value (below, "A value per thing").

```ts
// notes/store.ts (the running example of section 3: the notes plugin, taken over by Markdown documents)
export const NotesStore = notesPlugin.local("store", {               // "pi.notes.store"
  version: 1,
  params: {},
  members: {
    notes: queries(StoredNote, { ofNotebook: obj({ notebook: NotebookId, order: NotesOrder }) }),
    orders: queries(obj({ order: NotesOrder }), { ofNotebook: obj({ notebook: NotebookId }) }),
    add: method(obj({ notebook: NotebookId, text: NoteText, author: Caller }), NoteId),
    edit: method(obj({ notebook: NotebookId, note: NoteId, text: NoteText, author: Caller })),
    remove: method(obj({ notebook: NotebookId, note: NoteId })),
    setOrder: method(obj({ notebook: NotebookId, order: NotesOrder })),
    clear: method(obj({ notebook: NotebookId })),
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
| `implement` | `{ thing, workspace, caller, granted, self }` | one thing's members for one caller, those of its interface included (section 7). `workspace`: where the caller holds it; `granted`: the ticks granted and the members they give (section 3). The kind's own data is in its own store, keyed by thing |
| `making` | `{ thing, workspace, input, by }`, `ctx` | before the commit that makes the thing: prepares its contents. `workspace`: where it is made (a workspace kind gets `{ workspace: the new id, parent }`, section 8). A throw makes nothing. May answer `{ view }` (its own default view). Written down first (a `pi.things.making` job, section 23), so a make that doesn't stand runs `deleted` and retires the secrets it wrote; a workspace kind's `making` without a `deleted` is not (the things the workspace is made with still are, each by its own kind). Prepares only what the thing's own `deleted` clears (rows keyed by the thing), never a workspace-only row left to `workspaceGone` (section 22) |
| `made` | the same, `ctx` (a workspace kind's gets `{ workspace /* the new one */, parent, by }` and no input, section 8) | after the commit; waits while no plugin serves the kind, or while the code registered can't read the stored input; a throw is tried again with backoff (1 s doubling to 60 s) until it succeeds; ends when the thing is removed; writes rows keyed by the thing, and per-workspace rows only as updates of rows still there (section 22) |
| `deleted` | `thing`, `ctx` | after the thing went (section 22), also when a make was refused after `making` wrote; retried, and run again after calls on the thing that ran beside it; safe to repeat |
| `workspaceGone` *(reference)* | `workspace`, `ctx` | clears what the kind kept per workspace; retried, and run again after calls on things held in the workspace that ran beside it |
| `exported`, `imported` | section 17 | both or neither; to be decided |
| `accepts` | Chord's `accepts` over the kind's contract, keyed by older version | how holders of an older version are served (below) |
| `values` | the kind's thing values (`<plugin>Plugin.thingValue`) | serves each value's owner; a thing's values are retired with it, after `deleted` (below, "A value per thing") |

- **Older holders through `accepts`.** A kind's older versions stay served for holders built against them: for each
  older version, `accepts` maps what changed since (state, results and changed events current to old, method arguments
  old to current, a removed method's replacement `call`), as Chord's `accepts` does; `"refuse"` cuts that version off
  for every holder of it (refusals are static per version). Checked once per load: mappings that don't fit fail the
  load. For a kind implementing an interface, the interface's steps bring their own mappings, composed by the things
  layer; the kind writes only its own members' and what the interface left to it (section 7). This holds for every kind:
  `"refuse"`, version stability and old-version holds are documented here once.
- **Context last:** required arguments, then `ctx`, then optional ones; several values go in one object.
- **Members a tick gives are built only for granted callers.** Such a state member is a builder, run only if a
  granted tick gives it, so its reads are declared only then: a caller granted only ticks that don't give it (a drop
  box's Drop) opens no read.
- **A `listOf` member is followed only while followed** (a hold naming it, `follow`, section 5; a watch), with every
  read declared in its builder (`whileFollowed`, step 0). A member beside the list that reads the same sources (notes'
  `order`) is either an ordinary live member, as here, or marked `whileFollowed` so it sleeps with the list
  (things-decisions 138): a notebook held but not shown reads only its order. `more` on an unwatched list does nothing
  and answers `null`;
  on a watched one it loads the next page.
- **`self.get` only in the factory.** A method uses a reference the factory declared, or `ctx.get`.
- **Hooks are idempotent; a failed make cleans up.** A make is two persisted jobs of the things store, each only when a
  part has the hook (section 23): `pi.things.making`, one per part with a `making` hook and something to clear if the
  make doesn't stand (its kind has a `deleted`, or it is a thing, whose `making` may write secrets that its retirement
  clears; a workspace kind's `making` without a `deleted` only computes its answer, so the workspace part has none,
  while the things it is made with keep theirs), from a commit of its own before that part's `making` until the make
  commits, and `pi.things.made`, one per part with a `made` hook, started in the make's commit with the new id,
  workspace and kind, a thing's non-secret input (a workspace's make stores none) and the source, its attempts and last
  error in the run's state. When `making` throws, or the commit is refused afterwards (the caller lost Make while
  `making` awaited, the parent or a workspace above it went, the kind's registration (its hooks) changed, even by a
  reload or by uninstall and reinstall under the same name), it runs the `deleted` of every part whose `making` started,
  also after an uninstall (it waits for the kind). A crash or a stop of the store during `making` runs the kind's
  `deleted` if it has a `making` hook (whether it started is unknown then), unless the make committed; a crash after the
  commit runs `made` again at the next start.
- **A pending make's input meets new code as stored.** A thing kind's `made` gets the input as stored, and it runs only
  on code that reads it: the kind's `input` must accept the stored value. An upgrade that changed it leaves the make
  waiting, reported, until code that can read it is registered (a fix, or a rollback); there is no input adapter.
  Change `input` so it still accepts what pending makes stored (new fields optional). A workspace kind's make stores
  no input: its `made` reads what it needs from the kind's own store (section 8).
- **Things kept in step with the world outside** (the Radius plugin's machines, following the owner's machines at
  Radius): server code deletes, renames and names a thing wherever it lives through `Things` (`remove({ thing })`,
  safe to repeat, its kind's `deleted` running as for any delete; `rename({ thing, name })`; `nameOf({ thing })`,
  `null` once gone), and makes one for the machine's owner (`owner({})`, the owner's `PersonId`, as `by`). Trusted,
  server code only (`Things` version 2).
- **Keyed things keep their id:** `makeThing(things, Kind, { …, key }, ctx)` derives the thing's id from
  `key` (`thingIdFor(pi, Kind, key)`, `/v1/server`: a UUIDv5 of Pi's id, the kind's name and the key), so a thing a
  plugin deletes and makes again (a switch off and on, a machine gone from a listing and back) comes back under the same
  id, and every stored choice naming it (a model choice's `provider`, a location's machine) works again. A live thing of
  the id is answered and nothing is made; an archived one refuses (`keptArchived`); a make waits until the id's earlier
  `making`, `made` and `retire` runs settled, so never await one inside the same thing's `deleted`. Grants and
  placement go with a delete as always. Only `Things.make` takes a key, never a make over the wire (`Things` version
  5). Things people make get new ids (UUIDv7s: section 2, "Typed ids"). A keyed thing a plugin keeps in step with a
  config file is a kept thing (below).
- **Kept things: things kept from a config file** (`Things` version 8). A plugin (the thing's keeper) that keeps
  things in step with the entries of a config file (the mcp plugin's servers from `mcp.json`) makes each with `key`
  (the entry's name) and `kept: { keeper, layer, file, generation }` (`KeptClaim`, `/v1`): its keeper's name, the
  config layer of the entry (`admin`, `organization`, `pi`), the file's name and the generation of the file's state
  the keeper decided from. Only server code, only in Pi, only with a key and not `fixed` (else `invalid`).
  - **Kept from its first commit, never marked later:** the make writes `keptBy`, `keptLayer` and `keptFile` in its
    first commit, which commits only while `generation` is the file's current one (checked before the kind's `making`
    and again at the commit; else `staleConfig`, and what `making` prepared is undone). The kind's `making` gets
    `kept` (`ThingMaking`: `null` for every other make, a workspace's made-with things included), which only server code
    sets, so a kind may trust it (a provider's make without a sign-in).
  - **A live thing of the id:** one kept by the same keeper from the same file in Pi gets the claim's layer, written
    only when it differs (one fenced write; an unchanged one writes nothing); any other (a plain keyed thing, one moved
    out of Pi, a fixed one) refuses (`keptOtherwise`). One deleted meanwhile is made again, under the same id.
  - **Removed only by server code:** `Things.remove({ thing, kept: { keeper, file, generation } })` (`KeptRemoval`)
    removes it in one write in Pi, only while it is still kept by `keeper` from `file` at the commit (else
    `keptChanged`, a thing gone meanwhile included) and `generation` is the file's current one (else `staleConfig`);
    either refusal removes nothing. Only its keeper removes it, by convention (the store can't tell plugins' server code
    apart).
  - **Reads:** `Things.kept.ofKeeper({ keeper, file })` lists a keeper's kept things from one file (`KeptRow`:
    `{ thing, kind, kept }`, paged as every query); `Things.keptOf({ thing })` answers who keeps it from where
    (`KeptFrom`), `null` for a thing nobody keeps or one gone (one keyed read); `Things.restoring` follows whether a
    restore is under way (a keeper writes nothing meanwhile and passes again when it turns false).
  - What people and agents may do with it: section 8, "Kept things".
  - **The keeper's loop:** `keepThingsFrom(self, File, spec)` (`/v1/server`), in a local object's factory, keeps one
    kept thing per entry of a config file (`defineConfigFile`, section 28) in step with it: `spec` names the keeper
    (`keeper`, `reporter`), the kinds it keeps (their registration wakes it), its other `dependencies` (JSON
    watchables: This device's id for the mcp plugin), who makes (`by`), each read layer's raw entries by file key
    (`rawEntries`, pure) and their checked preparation (`entries`: per key an `entry` built by `keptEntry(Kind, ...)`
    with its make's `input`, its `prepared` value and an `update` for a live thing, or `disabled`, `refused` or
    `waiting` with a value-free reason). One serialized pass per wake (the file's generation, the kinds, a restore,
    the dependencies); a different wake cancels a running pass, the same one never. A pass decides one verdict per key
    and per row the keeper keeps from the file (`Things.kept.ofKeeper`) before it writes anything, the layers from the
    strongest: an `unreadable` layer holds (no takeover, no removal), an entry keeps (a live thing's `update` first,
    then the kept make, its layer written only when it changed), a refused or waiting entry holds, an entry off
    removes, and a key no layer names is removed only when every layer was read whole or is absent. Every write is
    fenced by the generation it was decided from; a restore under way holds every key. Each pass ends in one
    `file.report(...)` with one record per key (the winning layer, `rule: "strongest"`, a weaker layer's entry named as
    overridden in its text). It answers `{ declarations, settled }`: the declarations in force (`KeptDeclaration`:
    `{ keeper, kind, key, layer, prepared, file, generation }`, the generation provenance, never a fence), withdrawn
    per id in the change that brings a state where its entry no longer wins as it was prepared, and never published
    from a pass a newer state overtook; and the ids whose entry is in force and whose writes succeeded (`settled`).
- **Things named by key** (`ThingByKey`, `/v1`): a config file names a thing as `{ "thing": "<kind>:<key>" }` (a keyed
  thing, kept or not: `pi.mcp.server:linear`, Radius's `pi.mcp.server:pi.radius.mcp`) or `{ "thing": "<kind>" }`
  (the kind's seeded thing). `namedThing(byKey)` reads it: `{ kind: "keyed", thingKind, key }`, `{ kind: "seeded",
  thingKind }`, or `{ kind: "invalid", reason }` (value-free; the kind checked by `plugin()`'s rule, `kindNameOf`, the
  key 1 to 200 characters). A keyed thing's id is `keyedThingId(pi, named)` (`/v1/server`), known before the thing
  exists; a seeded thing's is read once where the value is applied (`OneThing`'s `thing`, `""` while not made yet).
  Read once, at the moment of use: nothing is followed. Which value fields take one is their reader's schema's.
- **Store writes need no gone check:** the things layer removes what a late write through a call leaves (section 22).
  Background work only updates rows that still exist.
- **Shared connections stay shared** (a machine's host, a provider's catalog loop): in the plugin's store or a
  host-lifetime object, never per caller.
- **Refusals:** `invalid("args", text, { message })` or `forbidden(text, { message })`; the text for logs and agents,
  the message for people. A party that may not do something already lacks the method, so kinds rarely refuse
  themselves.
- **Calls naming another thing** (Files and Terminals name a machine) check the caller's ticks there with
  `givesTo(self, workspace, caller)` (live) or `things.answerOf(...)` (now). A stream that must end when the caller
  loses a tick holds `abortWhenLost(ref, member, controller, ctx)`.
- **Check access through a reference's `granted`;** an answer read as data (`things.answerOf`, `givesTo`,
  `SessionAccess`) is already complete: its `ticks` are the ticks given with every tick they give, as `granted` holds
  them. Documents with Write given answer `["read", "write"]`, so `answer.ticks.includes("read")` holds for a Write holder
  and nobody expands the set by hand.
- **Events** come from one source every caller's object shares, as main's canvas motion (`BoardMotion`) does: a
  `local` per thing declares the member with Chord's `event(Vote)`, its server object makes the source with
  `self.events<Vote>()` and emits with `.emit(value)`; each caller's object hands out that reference's member
  (`voted: shared.voted`), so admission still decides who gets it. A method that changes state emits after its write
  committed.

### A value per thing

A kind whose data is one value per thing (a counter's count, a switch, a text) needs no store object, table, query or
write method of its own: `<plugin>Plugin.thingValue` declares the value, `thingServer`'s `values` serves it, and the
base retires it with its thing.

```ts
// counter/server.ts
const Count = counterPlugin.thingValue(CounterKind, "count", { version: 1, schema: int(), empty: 0 }); // "acme.counter.count"

thingServer(host, CounterKind, {
  values: [Count],                                     // its owner served here; retired with the thing
  implement: ({ thing, self }) => {
    const count = Count.at(self, thing);               // in the factory: pinned, loaded before the object goes live
    return {
      count: () => count.value,                        // live; `empty` until the first update
      increment: (ctx) => count.update((n) => n + 1, ctx),
    };
  },
});
```

- **The owner.** Each value has its owner, a host-lifetime `local` named after it (`acme.counter.count`) that
  `thingServer` serves: one persisted keyed document, its key the thing's id, its root `{ value }`. The owner checks
  no caller: who reaches `update` is decided by the kind's ticks, as for a store. `Value.at(self, thing)` is
  factory-only, as `self.get` and Chord's `at(key)` are: it pins the thing's key through the owner's keyed member, so the
  value is loaded before the object goes live and stays loaded while it lives.
- **`update(fn, ctx)`** runs `fn` in one transaction of the owner, on its line, and answers `null`: concurrent updates
  run one after another, each on the value the one before left. `fn` gets the current value (an object value as the
  transaction's draft) and returns the new one: `current` changed in place, or a new value; no I/O, nothing kept past
  its return. A contract can't carry a function, so the owner hands its writer to the kind's objects through a
  registry of the things layer that no plugin reads, with the contract it serves: a method still running across a
  reload is refused `contract_mismatch` when the value's version changed (its function never meets the new version's
  value) and `released` when the reload removed the value (refused at once, holding up no drain).
- **Deletion.** When a thing goes (section 22), its kind's own `deleted` runs first (a kind may have one beside its
  values), then each value's key of the thing is retired, in the same retried retirement. A kind with only values
  writes no `deleted`.
- **Versions.** `version` is the stored value's: a schema change is a higher version with `migrate(old, from)`
  ([data.md](data.md)); the owner's contract takes the same version.
- **Own kinds only.** A value is declared for one of the plugin's own kinds (another plugin's kind is refused at
  declaration) and served only by that kind's `thingServer` (a type error, and another kind's refuses it at load). A
  value's short name is one of the plugin's names: unique among its values, locals and documents.
- **A store instead** for anything that reads across things (a list, an order, a sum, a search), several rows per
  thing, or a write that commits with another table: a value is read by its thing's key only.

### Device policy: a kind an admin may restrict

An admin's `pi.json` (the device policy, read before the server starts; later the organization's) restricts what
people, agents and plugins make or connect to, per kind or per interface; the Pi's own `pi.json` never restricts:

```jsonc
"kinds": {
  "pi.providers.model-provider": { "make": "none" },      // an interface: every kind implementing it
  "pi.providers.radius":         { "make": "kind" },      // ... but this one, as its own `make` says
  "pi.mcp.server": { "allow": [{ "url": "https://mcp.acme.internal/" }], "deny": [{ "command": "npx" }] }
}
```

A kind opts in with its policy part in `thingServer` (its `value` and `lock` are a seeded kind's: [ERNDL-1844
Policy: values and locks](https://linear.app/earendil/issue/ERNDL-1844)):

```ts
thingServer(host, McpServerKind, {
  policy: { restrict: { runs: {
    prepared: McpPrepared,                                          // what a make's input resolves to, as stored
    prepare: async (input, { workspace, by }, ctx) => placed(input, workspace, by, ctx), // once, after the caller's Make
    runsOf: ({ transport }) => transport.kind === "http"            // pure: what a prepared value runs
      ? { kind: "url", url: transport.url }
      : { kind: "command", command: transport.command, args: transport.args, folder: transport.folder ?? null },
    recover: (thing, ctx) => ...,                                   // settles a thing's fact under the owner's line
  } } },
  implement: ...,
});
// `policy: { restrict: {} }`: only `make` restricts the kind (a model provider, an SSH machine).
```

- **The rules.** `make`: `"kind"` (the kind's own `make`), `"listed"` (only what a keeper's file of that layer or a
  stronger one lists: [ERNDL-1841 Things kept from files](https://linear.app/earendil/issue/ERNDL-1841)), `"none"`; the strictest layer wins. `allow` (every layer's must admit)
  and `deny` (any layer's refuses) match what a thing runs: a URL at or below a prefix of the same origin (path names
  compared at their boundaries, unreserved escapes decoded), or a program with its arguments when given and its folder
  at or below a folder (none: the server's home). A kind's own entry needs its `restrict`; an interface's entry binds
  every kind implementing it, declared or not. A seeded kind is never restricted (This device exists whatever the
  policy on machines); a workspace kind or a kind without `restrict` gets its own entry reported, never applied.
  `allow` or `deny` on a kind whose things run nothing, a matcher that doesn't parse, or a restricting layer that
  can't be read with nothing held blocks the kinds it could govern whole (fail closed).
- **A blocked thing gives no answer.** No ticks, not even Read, in every answer (`Gives`, `answerOf`, a make's
  requirement, the agents' answers); its id still locates (`placedOf`). Server code is denied too (`admitThing`),
  except for a lock's blocks. A thing of a kind no plugin registers is held back from use while anything is
  restricted, listed as unavailable as before.
- **What a thing runs** is a fact of its row (`runsState`, `runs`, `runsMark`; section 23). A make of a runs kind
  prepares its input (`prepare`), judges `runsOf(prepared)` at `making`'s boundary and again at the commit, and writes
  the fact with the thing; `making` gets the prepared value. A server make may hand a keeper's placed value
  (`makeThing`'s `prepared`, checked against the kind's `prepared` schema) instead of running `prepare`. A change after the make is the owner's one write: mark, write, settle.

  ```ts
  const { token } = await things.markRuns({ thing }, work);            // closed for everyone, server code included
  try {
    await self.tx(async (tx) => {
      tx.check(() => {                                                // the policy at the write's turn
        const block = writeBlock(policyNow(policy), facts, row, runs, writer);
        if (block !== undefined) throw policyRefusal(Kind.name, block);
      });
      ...                                                              // the document's write
    }, ctx);
  } finally {
    await things.settleRuns({ thing, token, current }, work);           // `SET` with the committed value
  }
  ```

  `work` is `storeWork(ctx, live)`: the call's chain with the store object's lifetime signal, so a cancelled caller
  still settles what committed. A second mark replaces a leftover one (the row never reopens); a settle of an older
  token is dropped; `Things.judgedRow` reads the row as the judgements do. Rows a crash or an older version left
  unjudged are handed to the kind's `recover` by the things store's pass, as it goes live, on each kinds change and at
  a restore's end.
- **Live gates.** `ThingBlocks { thing, kind }` (`/v1/server`) is a thing's judgement, live: `{ block, runs }`, `gone`
  without a live row. A connection holds it and runs an attempt only while `runBlock(judged, captured)` admits what
  the attempt captured; a change ends a denied attempt.
- **The snapshot.** `policySnapshot(self)` (a factory's) is the installed policy, read synchronously anywhere, a
  transaction's check included; `policyNow(handle)` refuses `unavailable` while the things store isn't open. A
  listener follows `PolicySnapshots` and compares `policySlice(now, facts)` with `sameSlice`.
- **Kept on by a lock.** A thing a locked switch keeps (`LockedKeeps`: Radius's MCP server while its `tools` switch is
  locked on) refuses its removal for everyone, and a caller's removal or archive of a workspace holding it.
- **What people see.** A kind the policy refuses to make is off "+ New" with the reason (`ThingKindsView.policies`);
  owners read the restrictions and every problem in `PolicyReportView`, and `p4 config` in `pi.json`'s report. A
  manager's list shows a blocked thing as a bare row with the reason and Delete (ERNDL-1845, planned).

---

## 5. A thing's page side: `thingPage`

`thingPage` tells the page how to name, show and make things of a kind.

```tsx
// notes/web.tsx (shape; the running example of section 3: the notes plugin, taken over by Markdown documents)
export default defineFacet((_host, self) => {
  // the add dialog's heading, keyed by the plugin's declared name (its maker's `name`)
  pluginTitle(self, { plugin: notesPlugin.name, title: messages.message("plugin"), icon: DescriptionIcon });
  thingPage(self, NotesKind, {
    title: messages.message("kindTitle"),
    icon: DescriptionIcon,
    views: [{ id: NotesView, title: messages.message("view"), area: "main", component: NotesScreen, read: ["list"] }],
    settings: { component: NotesSettings },                     // its order: Read's, watched through held.can.read
  });
  self.contribute(Translations, messages.translations);
});

function NotesScreen({ held }: ThingViewProps<typeof NotesKind, readonly ["list"]>) {
  const { list } = held.data;                                   // there: the first answer carries it
  const write = held.can.write;                                 // undefined without Write
  const action = useAction(held);
  return <NoteList rows={list.rows} onAdd={write && ((text) => action.run((ctx) => write.add({ text }, ctx)))} ... />;
}
```

Every page registration names its parts one way: ids are `id`, components `component`, icons `icon`, and a part's
`read` sits beside its component. Tokens keep their JSX names (`<Settings target />`).

| Field | Meaning |
|---|---|
| `title`, `icon` | how the page names and shows the kind (never by its id); `icon` is any React component |
| `views` | `{ id, title, area, component, route?, read?, keepMounted? }`, the kind's views in order: this registration is its one list (section 3); `area` `"main"` (beside the navigation) or `"page"` (whole page); `route` its piece of the address (section 21); `read` the kind's state members the view reads (below); `keepMounted: true` for a view whose state lives only in the page (an HTML widget's frame): a pane grid keeps it mounted, hidden, while its pane is open and another pane shows, at the cost of what it costs while hidden (section 21, "The pane grid"). The first is the default |
| `settings` | `{ component, read? }`, its part in the thing's Settings view, `read` the members every reader of it has (a member only some readers have is watched through `held.can.<tick>?.member`); its props are `ThingSettingsProps`: a view's, `readOnly` (section 18, `ThingPart`) and `kept` (who keeps the thing from which config file, `null`: nobody; a kept thing's part shows the fields its file declares read only, its other controls, a sign-in, as for any thing: section 8, "Kept things"); optional |
| `status` | `{ component, read? }`, a one-line status under the thing's name on its Settings face ("Signed in", "Last backup 5 min ago"); optional |
| `hiddenLine` | an `override` kind's words for what hiding one from above means at a place (none of the kind applies there and below, section 3), the note of a from-above row's sheet: coding tools "Disabled here: agents here and below get no coding tools.", AGENTS.md files "Disabled here: no AGENTS.md files are read here and below.", session defaults "Disabled here: new sessions here start from the built-in defaults (no model chosen, your home folder, shared)."; left out, the things layer's "Disabled here: none of these apply here and below."; optional |
| `configuration` | `true` for a configuration kind: one that shapes how the places below work (coding tools, instructions, AGENTS.md files, skills, templates, session defaults, a model provider, a machine, MCP servers, ports, backup, the agent thing), against content people open and work in (documents; left out: content). Its own field, never read from its views (a content kind may have no view of its own yet). `isConfiguration(page)` (`/v1/web/kit`) reads it (a kind no plugin registers on the page counts as configuration); Share's default derives from it (`face` below) and a session's "+ New" folds such kinds (`workspacePage`'s `configuration`, section 8); optional |
| `face` | what its Settings face shows around its parts (`ThingFace`, `{ share?, manage? }`): `share`, its Share section (its parties, invites; and whether the invite sheet offers it as a target); `manage`, the Manage rows that make sense for the kind (`"move"`, `"delete"`). Left out, its interface's (`interfaceHeading`'s `face`, section 7), else derived: Share for a content kind (a document, a guestbook; a configuration kind, `configuration: true`, `isConfiguration(page)` (`/v1/web/kit`), is shared through its place), Manage `["delete"]` for an `override` kind (one is made where it applies: moving it makes no sense), else Move and Delete. A kind's own wins, part by part. What a reader sees is the face, the host's `manage` (section 18 `Settings`) and the ticks, intersected; `thingFaceOf(page, heading)` (`/v1/web/kit`) decides it, `useThingFaces()` per kind on the page; optional |
| `make` | `{ component }`, its make form when the input needs one (a sign-in): `MakeProps<Input>`, `{ workspace, overrides?, blocked, onState(state: MakeState<Input>) }`, typed by `input`. The add sheet's make step is the thing's Settings face before it exists: the frame draws the kind's icon, the name as the title (prefilled with the kind's title, renamed in place: pressed, a text field; Enter or leaving it keeps it, Escape takes it back), where it will live, and at the bottom the one Make with one muted line saying what is missing; the form draws only the kind's rows (the settings rows of section 18, as its Settings part) and tells the frame at each change how it stands, with `useMakeState(onState, () => state, deps)` (`/v1/web`: in the commit of the change, so a Make pressed right after it sends it; told again when one of `deps`, what the state is made of, changes): `{ kind: "ready", input }` (Make sends it), `{ kind: "missing", line }` (Make held, the line under it), or `{ kind: "waiting" }` (Make held while what the form reads loads), each with an optional `name`, the name the form proposes from its fields (an SSH host's `user@host`): the step's name shows it until the person edits the name, `""` or none the kind's title. A blank name holds Make with "Give it a name."; `blocked`: a make is out or done. A kind without a form asks nothing but its name: the add sheet makes it at once, named by its kind's title, and opens it (its first view, else its Settings face). `overrides` is the thing from above it overrides (Override here): the form starts from its values through `useOverriddenStart(Kind, workspace, overrides, read, pick, first)` (`/v1/web`): the hold reads the members `read` names, so its first answer carries them, and `pick(held.data)` is the form's value of them; the first value picked stays its start, also once the thing can't be read any more; where it can't be read from the start (unavailable: denied, gone, or a member the reader's grant doesn't give; or its hold failed), `first` (the kind's own first values), never a blank form |

Views and parts get `ThingViewProps<K, R, P>`: `{ workspace, thing, held, route }`, `held` the thing as the person
reads it with the members its registration's `read` names (`R`), `route` the view's piece of the address (section 21;
a view without `route` gets one with no segments). Every view gets what its host holds, so none holds its target again
(section 21): a workspace's view `held` (the workspace with what its registration's `read` names), a person's or a
group's view `located` (where `Locate` placed them among the place's people, or a group at its home), each with its
`route` the same way. `thingPage` holds the thing, keys the view by its target (another thing is another mount, so no
state of the view's reaches it) and draws loading (nothing), unavailable ("Not available") and failed (its words)
itself, so a view renders only once its hold is ready.
- **A hold answers a `Hold`:** `{ kind: "loading" }`, `{ kind: "unavailable", why }` (denied, revoked, gone; `why` the
  refusal's words where the host gave some), `{ kind: "failed", error }`, or `{ kind: "ready", held }` (also while the
  link is down or the object rebinds: `held` is the last one, calls wait). One answer object per change of its state,
  its grant or a member it reads, so it may be a memo's key; a link drop and its reconnect alone answer none (the
  page's connection is `PageConnection`'s: the agents picker refetches its first page when it is `connected` again).
- **`read` names the state members the holder shows**, typed by the kind (a method, an unknown name: a type error).
  The hold follows the followed ones among them (`listOf`, `whileFollowed`) from its start, so its first answer carries
  them, one round trip instead of two, and `held.data` has each one's value whenever the hold is ready: no loading
  branch for them. `held.data` promises only what is surely read (`ReadData`): a literal read set's members; a
  conditional read's, what each alternative reads; a widened read's (`string[]`) or a slot that may be one of several
  names, those members as optional. A view whose component reads a member its registration doesn't name is a type
  error. A member
  `read` names that the reader's grant doesn't give makes the hold `unavailable`; one that failed on its own makes it
  `failed`. A member only some readers have stays out of `read`: watch it through its tick,
  `useWatch(held.can.read?.member)`. The page's reference follows every member its holders named until it is released,
  also while it lingers after its last reader left (`useHeld`'s linger, section 18), so Back shows it with no message.
- **`held.can.<tick>` is a snapshot per grant:** the tick's members (watchables, events) and its methods bound to the
  reference, never the reference itself; `undefined` without the tick, typed by what the tick gives. `held.plain` has
  what no tick gives. A snapshot carries state, method and event members only, and its type says so: a local contract's
  keyed, `queries`, ordered and cached members are its implementation's, never on a snapshot. A grant change makes new
  snapshots and a new `held`, so a `memo` child given `held` or `held.can.write` renders again when Write goes; a method
  taken from a snapshot reaches the reference's binding at its call, so the server refuses it once the tick is
  withdrawn. Narrowing Read and Write apart gives a reader the list and no add box. A tick that gives no member reads as
  `held.can.send !== undefined`.
- **A member left out of `read` is a watchable:** `useWatch(held.can.read?.order)` gives its value and re-renders on
  change; `useWatch(undefined)` is `undefined` (no tick, nothing shown). Outside React, a watchable's current value
  is `.value` (`ref.name.value` in a tool).
- **Events:** `useEvents(held.can.vote?.voted, ({ value, at }) => ...)` calls the latest listener for each event while
  the component is mounted; it re-renders nothing by itself, and an `undefined` member does nothing.
- **One thing by id:** `useThing(Kind, workspace, thing, read)`, and `useWorkspace(workspace, read)` for a workspace,
  answer a `Hold` (`thing` or `workspace` `undefined`: nothing held, `loading`), so a tool card can tell "loading" from
  "you can't open this".
- **A kind with no look of its own** registers with `thingPage(self, Kind)`, no parts: the page knows its data and
  version chain, the generic Settings view shows it. A kind implementing an interface registers on the page so (or
  with parts), as on every host.
- **Calls:** `useAction(held).run((ctx) => write.add({ text }, ctx))` from an event handler or an effect, never during
  render. Every method takes `ctx`. `run` answers the call's `Result<T>`: `{ kind: "done", value }`, `{ kind: "failed",
  error }` (the refusal's words, words of its own for an error with no text), or `{ kind: "busy" }`. It never throws or
  rejects, a call that throws before its first `await` included, and it resolves once the answering host's commits
  reached the page.
  - **`run` takes one call at a time:** a second call while one is out answers `busy` at once and runs nothing (two
    presses in one turn too), so a deliberate single write (Save, Delete, Archive, Make) pressed twice writes once. A
    control disables itself on `action.pending` for looks only.
  - **`overlap(call)`** runs a call that is meant to overlap, and is never refused. Use it where each call counts or the
    latest wins: a send while the one before is out, picks (a model, an order, a location), a search or a save as the
    person types, a mark that only rises, an optimistic removal whose row hides at the press. It answers `done` or
    `failed`. A `run` while an `overlap` call is out is busy. It allows calls to overlap and doesn't order them: where
    only the latest may count, a guard by request on the page, an abort of the one before, or an order on the server
    says so (page.md).
  - **One action per independent control:** rows that stay on screen while their call is out (each note's Delete)
    each call `useAction` in the row, so one row's call never makes another's busy.
  - `action.error` is the last refusal's words, cleared by the next call. `action.pending` holds while any call this
    visit started is out (overlapping calls: until the last ends).
  - **Whose:** `useAction` takes any snapshot of the object its calls act on: `held`, `held.can.<tick>` (a child that
    only calls methods takes the tick, `useAction(manage)`), `held.plain`, or a spread copy of one (they name the same
    object, typed `Owned`: a component that saves for its parent takes `of: Owned`); `held.data` names none (a type
    error). Pass the snapshot whose method the call runs. With none, the calls are the component's own and keep nothing,
    also not an object a call closes over: `useAction()` is for calls on no held object (a callback handed down, a
    list's `more`, signing out).
  - **Visits:** the calls belong to the object shown now. A component shown for another target starts clean, and back
    on the first one (A, B, A) nothing of the earlier visit shows. A call of an earlier visit (a saved callback, a late
    continuation) still runs and answers its caller, but never sets what shows now.
  - **A call out keeps its object:** while a call is out, the page keeps its object held, also after its view is gone
    and past the linger and its cap (`useHeld`, section 18), so leaving a screen never cancels a save. Once the call
    settled, the object lingers as any. A reload still ends it.
  - Optimistic UI: React's `useOptimistic` set in `startTransition` before the first `await`, then `await
    action.run(call)` (page.md).
- **Names:** `useNames()` gives `{ kind(name), thing(kind, name), place(kind, name) }` (`place`: a workspace by its
  name, the root by its kind's title, "Global", never its stored name: names.md "The root on the page"); an agent
  author shows by its session's name where `useTargetNames({ workspaces: sessions })` (section 14, "Names by id")
  names that session with the reader present there, else as "an agent" (the hidden-names rule, section 8: an inert
  crumb of the session names the place, never its agent as an author): one call for every author a view shows, never a
  hold per author (as the notes plugin's view did; Markdown documents took it over).
- **Times** show with `formatTime(at, options)`, in the reader's language (a message may take it, as the notes
  plugin's `written` did); **sizes in bytes** with `formatBytes(bytes)` ("21 bytes", "1 byte", "1.5 kB": `Intl`'s units, the
  largest keeping the number at least 1, at most one decimal, bytes in words and the larger units short), in a message
  too so it follows the reader's language (the files plugin's `size` and `sentOf`, the composer's pending chip's
  `fileSize`).
- **Texts from another plugin:** a plugin translates another's messages by contributing a catalog for that namespace,
  `self.contribute(Translations, [{ namespace: "pi.markdown-documents", locale: "de", messages: { tickRead: "Lesen" }
  }])`; missing keys fall back to the first catalog.
- Persons, groups and preferences take views too (`personView`, `groupView`, `preferenceView`, section 16); tool cards
  come from `toolCard` (section 18).

---

## 6. A kind and the agent: `thingTools` (acting) and `thingHarness` (shaping), behind code mode

Both come from the harness plugin's worker contract (`@earendil-works/p4/v1/worker/harness`), with `SessionObjects`,
`defineTool`, `getThing` and the agents' make helpers below; the things layer in the base holds no harness code (agents
are parties to it, section 9).

A session's agent works with things in two ways. An **acting** kind gives the agent tools to act on its things (documents,
session defaults, the session and project workspace kinds, coding tools' make/read/switch): nothing is held for
it; each tool opens what it acts on for its call (`getThingWith`, below) and the server decides at the call what the
agents may do. A **shaping** kind changes what the agent is (its tool list, prompt, models, where its tools run: coding
tools' Durable tools, machines, model providers): its part is given the things of the kind the agent holds.

```ts
// notes/worker.ts: an acting kind (target §24; the notes plugin, taken over by Markdown documents)
export default defineFacet((_host, self) => {
  thingTools(self, NotesKind, {
    description: "Notebooks: lists of notes everyone here sees.",
    tools: ({ here }) => [make(here), read(), add(), edit(), remove(), order()],
  });
});

/** `pi__notes__notes__add`: a note added, as the agents, Write checked at the call. */
function add() {
  return defineTool({
    name: "add",                                   // the verb: installed as `pi__notes__notes__add`
    description: `Adds a note to a notebook you may write (${NOTEBOOK_FROM}). Answers \`{ note }\`.`,
    parameters: obj({ notebook: NotebookId, text: NoteText }),
    structuredOutputSchema: obj({ note: NoteId }),
    execute: async ({ notebook, text }, _api, context) =>
      answered({
        note: await chord(
          async (ctx) => (await getThingWith(NotesKind, notebook, "write", ctx)).add({ text }, ctx),
          context,
        ),
      }),
  });
}
// NOTEBOOK_FROM: "`notebook` from pi__things__workspace__things or a make's answer": every id names its source
```

- **`thingTools(self, Kind, declaration)` / `workspaceTools(self, WorkspaceKind, declaration)`**
  (`/v1/worker/harness`) give the kind's tools:
  `{ description, instructions?, tools: (objects) => KindTool[], hooks? }`, one registry (`KindTools`, by kind name;
  the first in plugin order wins a kind, a second is reported). The harness installs them as one extension per kind,
  named after the kind, from the first applied holding on, whether or not a thing of the kind is in the session;
  the declaration's hooks (a gate on `add`) with them, always. A kind with a part and tools (coding tools) gets one
  extension, the part's tools first. `tools(objects)` is called once per session's objects.
- **A tool's name is its verb** (kebab case); the harness installs it under the kind's agent form:
  `pi.markdown-documents.document` reads `pi__markdown_documents__document` ("." written "__", "-" written "_"), its
  tools `pi__markdown_documents__document__edit`; a script calls `tools.pi__markdown_documents__document__edit({...})`
  or, dotted, `tools.pi.markdown_documents.document.edit({...})`. `agentKind`, `kindOfAgent`,
  `agentTool`, `toolOfAgent` (`/v1`) convert both ways (names start with a letter: no two agent forms meet in one
  script identifier). Every installed name is checked (a fixed point of code mode's identifier rule, a kebab verb, a
  part's own tools under its kind's form) and one that fails is left out and reported once; the first extension with a
  tool name keeps it. A tool takes its ids from `pi__things__workspace__things`, `__workspaces` or a make's answer,
  and its description names that source for every id parameter (harness.md "Tools", the table): there is no list tool
  per kind. Arguments arrive as parsed JSON: one left out is absent, never `undefined`, so a make passes its input on
  by rest-spread (`({ workspace, name, ...input })`).
- **The namespace** of a kind's extension is the harness's: `{ name: agentKind(kind), description, instructions? }`
  from the declaration, else from its part (`HarnessPart.description`, `instructions`). The `codemode` section lists
  each namespace on one line; a script looks its tools up with `api(kind)`.
- **`getThing(Kind, thing, ctx)`** (`/v1/worker/harness`): a thing for this call scope, as the session's agents. Opened
  through the session (where it lives in it or comes down to it; rule (c), section 11), else at its place
  (`ThingPlace`, section 14), where the agents' role there holds. The things layer's no-access denial at a step goes on
  to the next; every other failure (`catchingUp`, a deadline, a cancellation) is thrown as it came. Unreachable is one
  refusal whatever the cause, naming no place. A thing the holding holds shares its wire hold. Known limit: a thing
  coming down to a third place where the agents have a role is not opened there by id. **`getThingWith(Kind, thing,
  tick, ctx)`** is what a tool acting on a thing calls: `getThing`, then the tick, typed with what it gives, or the
  refusal with what the agents may do and the fix ("you may read n_rp but not write it (ask a person for a role
  there)").
- **Making as the agents:** `makeAsAgents(here, workspace, Kind, { name, input }, ctx)` and
  `makeWorkspaceAsAgents(here, workspace, Kind, { name, input }, ctx)` (`/v1/worker/harness`; `ctx` the tool's call
  scope, `chord`, so another place's `Workspace` is held for the call and released with it) make through the place's
  `Workspace` held as the agents (`here` for the session; `workspace` may be left out for a thing), checked at the
  commit as the caller. A place without a role (absent, unseen or inert) is one refusal, `noPlace(workspace)` ("w9 is no
  place you have a role in (pi__things__workspace__workspaces lists them)"); a kind its `makes` lacks is refused from
  the kind's own `make` ("making it needs Admin there (agents)", "people only: ask a person", "s1 is a session, which
  holds no workspaces", for an `appliesOnlyBelow` kind (section 3) with ": it shapes only workspaces made below its
  place" after it), and for an `override` kind (one per place) "if one lives there already, change that one (find it
  with pi__things__workspace__things; api("<kind>") lists its tools)"; the maker is Admin of what it makes (`MAKER_NOTE`
  ends every make tool's description; `WORKSPACE_FROM` says where a `workspace` comes from). `inEffectAt(here,
  workspace, Kind, ctx)` opens the thing in effect at a place (an Override here's prefill: the values left out are those
  in effect there, the first values where none is). `answered(value)` is a tool's answer (its text and its structured
  output).
- **A partial change is the kind's method, applied in its store's commit:** a tool that changes one field or one switch
  calls a method that merges it there (Session defaults' `setFields`, coding tools' `switchTool`), never a whole value
  built from what it read: a script runs its calls in parallel, and two whole-value writes from one snapshot undo each
  other (plugins.md §2, "A method changes what it names, nothing else").

A shaping kind's part (`thingHarness`):

```ts
// providers/worker.ts (section 7): an interface-wide part, given the model providers the agent holds
const tools = [modelsTool(inUse)];                 // built once: an unchanged give installs nothing again
thingHarness(object, ModelProviderV5, (things, objects) => {
  const usable = things.filter((held) => held.granted.has("use") && code.value.has(held.kind));
  inUse.keep(usable);
  return {
    description: "The models this session's agents may use, with each one's provider and id.",
    tools,                                         // `pi__providers__model_provider__models`
    providers: usable.map((held) => inUse.provider(held)),
    again: (refresh) => inUse.listen(refresh),
    effect: async (_h, context) => inUse.attach(objects, context),   // the session's objects, for its effect
    ready: (context) => inUse.ready(usable, context),
  };
});
```

- **A kind with no tools of its own** registers with `thingHarness(self, Kind)`, no part (a kind implementing an
  interface registers on every host). `thingHarness(self, Interface, part)` gives one part over every kind implementing
  the interface (section 7).
- **Called with every held thing of the kind and the session's objects,** nearest last (by depth, then id), again
  whenever that list or a grant changes, and also with none (the part checks for itself). A `HeldThing`
  is `{ thing, workspace, depth, kind, implements, ref, granted }`; `kind` names the thing's kind, `implements` the
  interface it implements (`""`: none). An interface-wide part (`thingHarness(self, Interface, part)`, section 7) is
  called with `InterfaceHeld<I>[]`: the same, its `ref` typed as the interface.
- **The session's objects** (`SessionObjects`, the part's second argument and a tool builder's): `here`, the
  session's `Workspace` held as its worker (`here.info`, `here.makes`); `agent`, its agent thing (a session's own
  agents are Editor of their session, so they have `configure` on it, section 9); `given(Kind, thing, ctx)`, which
  resolves once the harness installed a give of `Kind` holding `thing`: `"last"` (in effect), `"not-last"` (a nearer
  one after it) or `"not-given"` (the bound passed, the holding withdrawn, `ctx` ended).
- **The open harness** (`OpenHarness`, `SessionHarness`) gives the same objects as `objects` (`undefined` while no
  holding is applied: before the first, once withdrawn), and `ready(ctx)`, the wait a submit does (a holding applied,
  its parts ready, the settings applied; at most `READY_MS`), so work done as the agents outside a part (the mentions
  plugin's expansion and check, "Mentions" below) runs with the session's objects and the grants that apply now.
- **The pair's transitions** (`plugins/harness/pair.ts`): parts and kind tools are given the objects only while both
  references are live. One only `loading` (a reload on the server, a link coming back) keeps what is installed for up
  to `LOADING_MS` (5 s), calling no part, starting no effect and building no tools until it is live; one denied,
  failed or ended, or loading past the bound, withdraws every part and kind tool at once. A new pair (a hand-over to a
  new holding) builds the kinds' tools again and ends each effect, which runs again with the new objects, also when
  the part function and its held list are unchanged. A part that throws gives its kind no part; a kind with tools of
  its own keeps its declaration's tools.
- **No tick, not held:** a thing whose kind gives the agents' rung no tick for agents is not in the list (a session made
  private with nothing living there for agents; coding tools hidden in the session).
- **A grant is checked twice:** `HeldThing.granted` (as published) decides which tools to install; the reference
  decides at the call (`withTicks(ref, ...)` in `execute`), so a tick taken back after the offer refuses the call. A
  denied or ended reference keeps its last grant (plugins.md §7, "References go away"): a call on it rejects, and an
  action a flag tick gates, which is no call on the reference, waits out `loading` and runs only while the reference is
  `live` and grants the tick (`tools/worker.ts`).
- **Tool names:** a part's own tools behind code mode carry their full names under the kind's agent form
  (`pi__providers__model_provider__models`); direct tools keep theirs (`read`, `bash`); other always-installed tools
  are `<noun>__<verb>` (names.md). The one exception: a code-mode tool may give a namespace of its own (`namespace`,
  Durable's `ToolNamespace`, with `thing`, the thing whose tools it holds) and is then named under it; that namespace
  must be an MCP server's, `mcp__<server>`: the MCP server kind's part names its servers' tools as pi names MCP tools,
  `mcp__<server>__<tool>` (names.md), those of the MCP server things (`<server>` their alias, the thing's name unless
  set) and of the servers of `mcp.json` files (the MCP files kind, below; their name in the file) in one naming. A direct tool's `namespace` is not checked: give one only to code-mode
  tools.
- **Tasks are always installed,** with or without tools: stored work survives a lost tick.
- **Images are fitted before they are stored:** the harness installs Durable's `fit-images` in every conversation,
  after every part and `HarnessPlugins` extension (moved back to the end whenever one is appended), with the worker's
  one image processor (`WorkerRuntime.images`), so a tool result's image (a part's tool, code mode's, a part's or an
  always-installed extension's `afterTool` hook) is fitted to the conversation model's limits whichever tool returned
  it.
- **Events on the worker:** `await ref.voted.on(listener, ctx)` listens until `ctx` is aborted (a part's own
  `again`, or a tool waiting for a vote with a bound).

What a part may return (all optional):

| Field | Meaning |
|---|---|
| `description`, `instructions` | the kind's namespace line and its longer how-to (`describeNamespace`); the harness names the namespace (`agentKind`) |
| `tools` | tools (`defineTool`), each with `direct?`, `scope?: "main"`, and `structuredOutputSchema` (its value answered on every success) unless direct (code mode, below) |
| `namespaces` | namespaces declared besides the tools' (Durable's `ToolNamespace`, an MCP server's): one marked `pending` lets a script call its tools before they are listed, the call waiting for them |
| `prompt` | prompt sections, a list (Durable's `PromptSection`s, `{ key, render }`, rendered at each request in order) |
| `hooks` | Durable hooks (`hook(ToolTask, { beforeTool })`, ...), in the kind's extension only while a thing of the kind is held (a part called with none installs none), compared by identity like the tools: approvals and policies, section 12 |
| `tasks` *(reference)* | Durable task definitions, always installed |
| `effect(h: HarnessEffects, ctx)` *(reference)* | runs once after install, before work resumes and before the part's new tasks are installed; `h` commits and reads, never submits or waits. Real use: moving a plugin's stored data once (the subagents plugin's stored subagents after its rename) |
| `again(refresh)` | follows live state that isn't a grant; `refresh` calls the part again; answers the stop. Real uses: the coding tools' switches (below), an MCP server's tool list. Written with `againWhen` (below), never by hand |
| `env(location, ctx)` | the execution environment at a location (the machine kinds'); the first installed kind that gives one wins, asked in order among the parts given when the lookup started |
| `providers` | model providers, one per thing, each registered under its thing's id, the id a `ModelChoice`'s `provider` names (the model provider kinds) |
| `ready(ctx)` | resolves once what it gives is complete (the session's models): called once per give, in a context that ends with the give, and shared by every resume and submit that waits for it, each waiting at most 10 s in all (`READY_MS`: a part that never gets ready can't stop the agent) |

`HarnessEffects` is Durable's `Pick<Harness, "commit" | "snapshot" | "inspect">` plus
`submission(id, ctx)` (a submission's `id`, `status` and `abort`: a queued one may be aborted) and
`agent(id: ConversationId, ctx): Promise<Agent | undefined>`; nothing that asks for progress (`wait`, `submit`).

`againWhen(watchables, decides)` (`/v1/worker/harness`) builds `again`: it watches each watchable, calls `decides` on
each value, and calls `refresh` when one of those results changes (compared with `===`); it answers the stop, so a
change the part's answer doesn't depend on gives nothing again. The coding tools part follows its switches, the thing's
state (section 3, "A switch is no tick"):

```ts
// tools/worker.ts
let nearestNow: CodingToolsId | undefined;                            // the nearest the part was last given
const inEffect = (thing: CodingToolsId) => thing === nearestNow;
thingHarness(self, CodingToolsKind, (things) => {
  const nearest = things.at(-1);                                      // override: the nearest applies
  nearestNow = nearest?.thing;                                        // what a tool built before checks at its call
  const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
  if (nearest === undefined || use === undefined) return {};
  const disabled = use.disabled.value;
  return {
    tools: durable.filter((tool) => !disabled.some((name) => name === tool.name))
      .map((tool) => codingTool(tool, nearest, inEffect)),
    // a switch flips: the part again (the tools off as one string in the kind's order)
    again: againWhen([use.disabled], (off) => CODING_TOOLS.filter((tool) => off.includes(tool)).join(",")),
  };
});
// each tool's execute checks again at the call that its thing is still the nearest the part was given, and takes Use
// and `disabled` from its reference: a call the model emitted before the refresh, or before a nearer thing applied, is
// refused
```

`switchTool({ tool: "bash", on: false })` on S1's coding tools commits (the one switch flipped in the store's commit,
the others as stored then), `disabled` changes on every worker holding the thing, the
decision differs, the part is called again and the harness installs the tools without `bash`; a rename changes no
decision. Overriding in S1 instead (a nearer coding tools thing) changes the held list, which calls the part again by
itself; Pi's reference may stay live (held further up), so the tools built from it refuse their calls from then on.
`disabled` holds only the tools the kind knows (`CodingTool`, one of `CODING_TOOLS`), so one set of switches has one
spelling.

A part that needs a session-scoped object (the model providers' part needs its session's `SessionModels { workspace,
agents: "own" }`, whose `definition` and `list` only the session's worker is granted) holds it with
`hold(SessionModels, { workspace, agents: "own" }, ctx)`
(`/v1/worker`), passing its give's `ready` context or its `effect` context: a plain reference, held as the session's
worker, released when that context ends (a `ready` context with the give; an `effect` context with the part function)
or when the harness closes. Chord shares one wire hold among a host's references to one object, so two parts holding
the same object cost one hold. A tool that needs an object for one call uses the call scope instead: `chord(async (ctx)
=> (await ctx.get(Contract, params)).method(...), context)` (`/v1/worker`) runs as the session's worker and releases
every reference it took when it settles. A tool's `ToolExecutionApi` (`api.conversationId`, `api.taskId`,
`api.models`) is the per-call side.

### What the agent can reach: the harness's things tools

The harness plugin's extension `pi.harness.things` (`plugins/harness/agent-tools.ts`, over the things layer's lists and
objects: `Locate`, `ThingsList`, `RolePlaces`, `Workspace`), installed in every conversation, its namespace
`pi__things__workspace`, the `Workspace` contract's agent form ("What you can reach: things here and from
above, and the workspaces you have a role in; showing a thing to the people viewing the session; renaming the session, a place
or a thing; removing a place or a thing."):

- **`pi__things__workspace__things({ workspace?, kind? })`**: things living at `workspace` (the session by default)
  and coming down to it, nearest last, each `{ thing, name, kind (its agent form), toolsIn?, from: "here" | "above",
  home: { workspace, name }, may, hidden?, inEffect?, overrides? }`; for an override kind, among its rows not hidden
  the last is in effect and overrides the one before it. **`toolsIn`** is the code-mode namespace of the tools the
  calling conversation's scripts can call for the thing: its own (an MCP server's, `mcp__<server>`, its tools naming
  it), else its kind's (its agent form), else the interface's the kind implements (every model provider's is
  `pi__providers__model_provider`), else absent: a namespace, not a promise that
  any of its tools takes this thing's id (a selection may leave only `make`; their parameters say which take the id).
  It is read from the agent the call's own task phase resolved (Durable's `api.agent()`, `namespacesOf` over its
  `callable`): what `api()` shows for that same agent; a change of the tool selection while a script runs can reach
  this nested call before the script's own lookups (no synchronization: each task phase resolves its agent). **`may`**
  is the agents' ticks as seen from the queried place (for a hidden row, what showing it again would give); a tool
  checks access again when it opens the thing (through the session, else where it lives), which can differ.
  `kind` takes a kind's or an interface's agent form (`pi__environments__machine`: every machine); one naming none is
  refused with its fix; a place the agents have no role in is one refusal whether it exists or not. The list and the
  path that names each row's home (on the queried place's path) are two reads: a home off the path by then (a move
  in between) fails the call with "a place on w1's path moved while it was read: try again", never a row without its
  name.
- **`pi__things__workspace__workspaces({ under?, kind? })`**: the workspaces where the agents have a role
  (`RolePlaces` with `activity`, section 14), each `{ workspace, name, kind, role, path, madeAt, touchedAt,
  attention }` with their effective role there, its path from Pi and its activity (when it was made, its last input or
  answer, `working` while a run goes on: what "older than an hour and idle" is decided by), sorted by path (a parent before its children); without `kind` also every ancestor of those places, at
  or below `under`, where the agents have no rung, as an inert row `{ workspace, name, inert: true, path }` (no kind,
  no role: named only, `things` refuses it and nothing is made there, as people see inert names on their own path,
  section 8; no children, no siblings). Each row's path is walked up from its parent to the first step listed already
  or `under`, so a subtree of rows costs one step per row. A session's agents right below Pi get Pi, inert, and their
  session; agents Admin of a project in a team where they have no role also get the team, inert. `kind` takes a
  workspace kind's agent form ("… is no workspace kind here" otherwise) and answers only places of that kind. It
  reads only `RolePlaces`, and the kinds view only for `kind`.
- **`pi__things__workspace__open({ thing })`**: shows a thing to every page viewing the session, whichever conversation
  it shows (a subagent's too). It checks the agents
  are let in on the thing at its own place (`ThingPlace`, then a `Locate` there), else as `things` lists it (a `Locate`
  from the session: coming down to it); a hidden row counts at neither (it says what a Hide holder would get were it
  shown, no way in), and the page's card and the session's area place a thing by the same rule (section 18); every
  other case is one refusal naming no place. It answers `{ opened: true }` and, before that, writes its details
  `{ thing }`, so the call's live slot has them (where the thing lives is the reader's to find: the card locates it as
  the reader), then emits `{ thing }` on the worker's `Shows` (`/v1/worker/harness`), which `ShownThings { session }`
  (`/v1/harness`, on the session's worker, its one tick Read, `admitBySessionAccess`) re-exposes as its event `shown`:
  every session area showing the session holds it and opens the thing beside its transcript without the focus (the
  coding app's session frame, `useShownThings`). An event, never kept: a page opening the session later has only the
  call's card (section 18, "Tool cards": `standalone`, with Open). Nothing else is stored.
- **`pi__things__workspace__rename({ name, workspace?, thing? })`**: renames, as the agents, the session itself
  (neither given), a place (`workspace`: its `Workspace.setName`) or a thing living at a place (`thing`:
  `Workspace.renameThing` there; `workspace` defaults to the session), so their role there decides (the Rename tick) and
  the name rule is the methods' (1 to 200 characters). A place they aren't present at, existing or not, is one refusal
  ("… is no place you have a role in"); a place where their role gives no Rename is refused as such; a thing not
  living at the place or not reachable there (a `Locate` from it) is one refusal. Answers `{ name }`, the name stored.
  Its description says renaming the session updates the `where` line (on some models the next request then reads the
  whole conversation again): name it once, when its topic is clear. A session named from its first message (section 9)
  keeps a name the agents gave first: that naming renames only while the name is still its stand-in. Its card is the
  transcript's normal one: "Renamed to “Release plan”".
- **`pi__things__workspace__remove({ thing?, workspace? })`**: deletes for good, as the agents (`archive` keeps a
  workspace to restore): a thing living at a place (`thing`; `workspace` where it lives, the session by default) through that
  place's `Workspace.removeThing`, or a workspace with everything in it (`workspace` alone) through its parent's
  `Workspace.removeWorkspace`. Their role decides (the Move tick, as a person's Delete), so a thing a person made goes
  where their role allows it. Never the agents' own session or a place on its path ("you can't remove your own
  session or a place above it"); a thing not living at the place or not reachable there (one coming down from above
  included) is one refusal, a workspace they aren't present at another, each naming no place beyond the id given; a
  place where their role gives no Move is refused as such; a call naming nothing is invalid. Answers
  `{ removed: true }`; the name, read before the remove, is the call's details (`{ name, removed: "thing" |
  "workspace" }`). Its card is the transcript's normal one: "Removed a thing" or "Removed a place".
- **`pi__things__workspace__archive({ workspace })`** and **`__restore({ workspace })`**: archive a workspace with
  everything in it, and bring an archived one back, as the agents, each through the parent's
  `Workspace.archiveWorkspace` (section 8). Their role decides (the Move tick in the parent, as a person's Archive and
  Restore). Archiving never takes the agents' own session or a place on its path ("you can't archive your own session
  or a place above it": their own work would end); a workspace they aren't present at is one refusal, naming no place
  beyond the id given; a parent where their role gives no Move is refused as such. An archived workspace is no place
  anyone can read, so a restore takes its id alone and finds its parent through `ArchivedPlace` (section 14): only where
  an archive list would show it to the agents; one refusal ("… is no archived workspace you can restore") for one that
  is live, inside an archived one (its archive brings it back), gone or never theirs. Answer `{ archived: true }` and
  `{ restored: true }`; the name, read before the write, is the call's details (`{ name }`). Their cards are the
  transcript's normal ones: "Archived a place", "Restored a place".
- **Every field is described where the model reads it:** both tools' parameters and rows carry a description per
  field in their schemas (`described(schema, text)`, `/v1`), which code mode renders beside each field's type in the
  declaration `api()` shows (`role: … /* Your effective role at this workspace */`).
- **The `where` section:** `You are in session "Fix deploy" (s1), in project "webshop" (w1).` (`right below Pi` at the
  top), then the make tools the model may use there: `You may make things here with pi__markdown_documents__document__make.`: of
  the kinds the session's `makes` offers, each whose `<agent form>__make` the request offers the model directly, or
  that its scripts can call while the model is offered code mode; sorted; no such sentence when there are none (a
  conversation offered no tools hears of none). It reads a `Locate` of the session the extension holds for the
  worker's life, and the session's `Workspace` from the open harness's objects (`SessionHarness`, `objects.here`;
  none while no holding is applied): it changes on a rename or a move of the session or its parent, a change of what
  the agents may make there (a role, a plugin installed or removed, an `override` thing made there) and a make tool
  offered or withdrawn, each a prompt cache cost once (a document made changes nothing). Until that `Locate` is live (a
  cold worker's first request) it keeps the text the model read last (`shownText` of `/v1/worker/harness`), none at a
  conversation's very first request: a section that disappears and comes back makes Durable send the whole prompt
  again. Things in reach stay out of the prompt (they would change it at every
  make): the rows' `toolsIn` answers for them.
- Each tool reads its lists once in its call scope: nothing stays followed after the call (`replay: "safe"`). Asking
  people for a thing (`pi__things__workspace__request`, section 13, ERNDL-1280) and for a role (`__ask_role`,
  ERNDL-1551) join this namespace (planned).

### The control plugin's tools: apply and restart

Problem: a person tells the agent of a session in p4 to change a plugin ("make the document view show the date"), and the
agent edits its files; the change must reach what runs, and an edit of Pi's own code needs a restart, without the person
leaving for a shell. Rule: the agents get what `p4 apply` and `p4 restart` do from a shell on the server's machine, with
the same power: only while the session's agents hold Work on This device, that machine. Installed in every conversation,
behind code mode, the namespace `pi__control__plugins` ("Apply your edits of Pi's plugins … and restart the server …"):

```ts
// a script, after the agent edited plugins/markdown-documents/document-view.tsx
const applied = await tools.pi__control__plugins__apply({});
// { kind: "applied", plugins: ["markdown-documents"], record } (record.restartNeeded names a base file edited)
if (applied.kind === "applied" && applied.record.restartNeeded.length > 0)
  await tools.pi__control__plugins__restart({});   // answers { restarted: true } after the restart
```

- **`pi__control__plugins__apply({})`**: the base's one apply path (as `p4 apply`; section 21), answering `{ kind:
  "applied", plugins, record }`: the plugins it added, changed or removed on some host (sorted; none when nothing
  changed) and the apply's record (`ApplyRecord`: each step's hosts with what failed there and Chord's
  `file:line:column: text` lines, the step that stopped it, `restartNeeded` with the changed base files, whether every
  base was compared; the page's step publishes the new web scripts and runs none, so it lists the web facets that failed
  to load in the owner's pages, reported by them and not published anew since; while a file of the page's base changed
  it publishes nothing and fails "base code changed: restart first", then those files). Its text is "Applied: 1 plugin
  (markdown-documents)", then the record's lines as `p4 apply` prints them (one formatter, `applyAnswer(record, restartBy)`), a
  restart needed naming `pi__control__plugins__restart`; a plugin failing, a host failing or the apply stopped makes it
  an error result, its value still the record (a script's call resolves with it). The apply reloads every running
  worker, the calling one too: its call goes on (the call runs in the harness's objects, which a worker plugin's reload
  leaves alone). Not replay safe: an apply cut off by a crash is not run again (its record is in the Plugins page).
- **Known limit: an apply that reloads the control plugin's own server code** replaces the object the call waits on;
  if its rollout takes longer than the old object's drain (Chord's reload drain bound, 5 s), the call's answer is lost
  (the owner's `apply()` has the same limit). A rollout that already started goes on to its end under the base's own
  context; an apply still queued behind it is cancelled with the object, so the call can't tell which happened to its
  own. The tool says only what it knows, as no failure, `{ kind: "replaced" }`: "The control object was replaced
  before this call returned. A rollout that already started continues; check the Plugins page for the latest record
  and pending changes." It neither retries the apply nor claims a record it didn't get.
- **`pi__control__plugins__restart({})`**: restarts the server (section 21, "Plugins": the supervisor starts it again at
  once), which loads the changed base files; the session's worker goes down with it and comes back, and the run goes on
  after the restart, which its description says. The call answers only after the restart: once the server took the
  restart it waits for its worker's end (Chord's `sleep`, at most 2 minutes, then it fails saying the server did not
  restart), which cuts it off; it is replay safe, so the next worker runs it again, finds a server started later than
  the one it memoized before asking (`started`, below) and answers `{ restarted: true }` without asking again. A call
  that answered at once would let the run go on into the closing server: its next model request fails on the closed
  link. Refused, saying why, where no supervisor runs the server (`p4 server`: a restart would only stop it), and where
  the server would not start on the checkout as it is now (`ServerRuntime.startCheck`, section 21 "Plugins": its
  packages not installed as `package-lock.json` says, a built file its bases load older than its source, or its code
  not loading): the server keeps running, and the error names each problem and what to run (`npm ci --ignore-scripts`,
  `npm run build`). Its answer after a restart whose new server only served after its supervisor started it again
  says how many starts died before it served, their exits and the server's log ("The server restarted, but 2 starts
  died before it served (exit 1 at …) and its supervisor started it again; the server's log says why: …").
- **`pi__control__plugins__config({ check? })`**: the server's config files as `p4 config` prints them (section 28):
  per file its layers and sources, the parts its display lets show (the rest `(set)`), its problems and each owner's
  entries; `check: true` reads every file again first and waits for every owner's report (`checked`). Its text is
  `configReportLines`; nothing of a credential reaches the transcript. Not standalone on its card: it changes nothing.
- **Who may:** the session's agents while they hold Work on This device (the machine rule, section 14: their answer on
  the one This device thing at their session), asked at each call, so a role taken back or This device hidden in the
  session refuses the next call: "control: applying and restarting need Work on This device (the server's machine) for
  this session's agents: ask a person for that role". No person's approval per call: an agent with Work on the server's
  machine has a shell there already.
- **On the server** the tools call `pi.control.agent-plugins { session }` (the control plugin's, not in its contract),
  admitted
  for that session's own worker only: `started` (when the server process started, one value across a plugin reload),
  `failedStarts` and `log` (`ServerRuntime`'s), `apply()` answering `{ plugins, record }`, `restart()` answering `{}`
  before the server closes (the control plugin's one restart rule with the owner's: refused where no supervisor runs
  the server or where the checkout would not start, else the restart after the answer).
  The owner's `pi.control.plugins` (section 21) stays the owner's: it streams the whole plugin view.
- **`pi__control__plugins__new({ folder, name, description, title? })`** (ERNDL-1667, planned): writes a plugin
  repository into a new folder on the server's machine (a full path or `~/…`; an existing target, and one inside any
  plugin root, refused before anything is written; staged in the parent and published by one rename, all or nothing),
  then adds it as a folder source through the sources' one add path. Its answer `{ kind: "made", folder, files,
  install, lines, failed }` names the made folder whatever the install answered (`not_known` when the install's answer
  was lost); never retried. The same as `p4 plugin new` (section 21, "Plugins"), whose running Pi sends the control
  plugin's server command `plugin-new`; its arguments `NewPluginArgs` and the made repository `MadePlugin` are `/v1`'s
  (built: the schemas and the scaffold, `src/plugin-kit/`).
  Who may: as apply.
- **Cards** (the control plugin's web facet, section 18 "Tool cards"): both `standalone`, so an apply or a restart is a
  row of its own after the script that made it: "Applied plugin changes" or "Apply failed", "Restarted the server" or
  "Restart failed", with the lines while its script runs and the error once it settled (a settled script keeps no
  output of its calls).
- **Turning plugins off and on** ([ERNDL-1666 Turn any plugin off and on in Pi's
  Settings](https://linear.app/earendil/issue/ERNDL-1666), planned): `pi__control__plugins__list({})` answers `{ plugins:
  AgentPluginRow[] }` (name, title, description, origin, switch, state, `requires`, `needs`: what `p4 plugin list
  --json` prints) and `pi__control__plugins__switch({ plugins, on, others? })` answers a `ChangeAnswer` (section 21,
  "On and off"), under the same Work on This device rule. A refusal is an error result with the refusals as its value,
  its text what to send ("pi.files is needed by pi.coding, pi.markdown-documents: switch them too, or send others: \"leave\""). Not
  replay safe: a call cut off is never run again and claims nothing (`list` says where the change stands); turning off
  a plugin the session runs on ends the session's run. Its card: "Turned off SSH hosts", "Turned off 3 plugins",
  "Switched SSH hosts off, not removed everywhere yet", "Switch refused".

### Who the agent is, and the docs

Problem: an agent in a Pi doesn't know what it is or where Pi Roam's docs are; asked to build a plugin, models read
built-in sources with bash instead. Rule: the docs plugin (`pi.docs`, `plugins/docs/`) installs one always-installed
extension (`HarnessPlugins`) in every conversation:

- **The `identity` section**, fixed English text (about 110 tokens, so one system entry for the conversation): "You
  are Pi, the agent of Pi Roam, an experimental agentic operating system and platform by Earendil Inc. …"; it says to
  read the docs (`docs` namespace, start with `pi:pi-roam`) instead of guessing.
- **The `docs` namespace**, behind code mode, with instructions under code mode's 400 characters:

```ts
const listed = await tools.docs__list({});         // { base: DocRow[], plugins: { plugin, title, description, state, folder?, docs }[] }
const outline = await tools.docs__read({ doc: "pi:recipes", outline: true });   // { headings: [{ key, level, title, own, span }], page, pages }
const { text } = await tools.docs__read({ doc: "pi:recipes", section: "h12" }); // a section by key or heading text
const piece = await tools.docs__read({ doc: "pi:recipes", part: 1 });           // { text, part, parts, chars }
```

- **Docs and ids:** the base's shipped docs are `pi:<topic>` (`SHIPPED_DOCS`, `/v1/server`: the overview
  `pi:pi-roam`, the plugin guides, the guides they link, and `pi:things`, `pi:sessions`, `pi:target-api` read by section
  only, their title's key answering only their introduction); a plugin's `README.md` is its name and each
  `docs/<topic>.md` `<name>:<topic>`, listed with its manifest's title, description and the Plugins page's state
  (`entryState`, `/v1/server/control`), on or off; `prefix` narrows the plugins. Refused and shadowed folders aren't
  listed: they hold no name. A plugin's README row takes its manifest's title and description; a topic's its head.
- **Reading:** text, lossless: whole within the plugin-file reader's 1 MiB bound, or one section (a key `h<n>`, the
  heading's index, or a heading's exact text; to the next heading of its level); `part` cuts any of them into pieces of
  at most 30,000 characters, at line breaks, that joined are the text exactly (a script's answer is cut past 40,000
  characters); the outline is paged by 30,000 characters of JSON. Read at each call, nothing cached; every file through
  the base's plugin-file reader.
- **Who may:** any session's worker (`pi.docs.docs`, the plugin's own remote object, admitted for workers only); a
  file's path on This device only for a session whose agents hold Work there (`agentsHoldWork`,
  `/v1/server/control`, the check the control plugin's tools use), asked at each call.

### Code mode

The harness installs Durable's `createCodemodeExtension({ sandbox, models: false })` itself, as its first own
extension, before the `HarnessPlugins` ones and every kind's part (installs never reorder but image fitting, so the
`codemode` prompt section leads the prompt and never moves; the harness's `senders` section comes second, "Who sent an
input" below). `models: false`: no `models.*` catalog, classifier or image tools; models come only through the
session's logins. No `tool_search` is installed.

- **Where scripts run:** pi-codemode's `CodemodeSandbox`, a worker thread with a QuickJS VM of its own per script,
  so a computing script never blocks the session worker's thread (its other conversations, its Chord host);
  Stop terminates the script's thread at once. The sandbox is made at the first script (a session that never runs one
  starts no thread and loads no wasm); the release ships the threads' entry, `dist/codemode-worker.js`
  (`WorkerRuntime.codemode`), and pi-codemode finds the QuickJS wasm in the installed `quickjs-wasi`.
- **Limits:** each VM's heap is capped at 64 MiB (`CODEMODE_HEAP_BYTES`); past it the script fails with
  `InternalError: out of memory`, the worker goes on. There is no CPU limit beyond the script's own `timeout_ms`: a
  script without one that computes forever runs until Stop.
- **The fingerprint:** the heap cap is part of the VM's fingerprint, which Durable records when a script starts. A
  changed cap, or a pi-codemode upgrade that changes its engine or prelude, ends every script a restart interrupted
  with "the sandbox changed" instead of resuming it.
- **Restarts:** a script survives a restart by replay (Durable's journal): it runs again from its start data with the
  results it got before, finished calls are not run again, a call cut off follows its own `replay`.
- **Waiting:** a script whose calls without a result are all parked, by a hook or by the tool itself, parks too
  (Durable's code mode, its spec §7.6 "Parking"; earendil-works/pi#12026): its VM and thread stop, no invocation is
  left, and the worker may stop (section 9); an answer wakes the call, which replays the script and goes on. A script
  with a call that runs, a model call or a global without a result keeps running. A script with `timeout_ms` parks
  beside a timer at its deadline,
  which keeps the worker up until then (`wake().at`, section 9).
- **Subagents:** which subagents get code mode is the subagents plugin's rule.
- **Tools are behind code mode by default:** the harness installs every tool it is given, a kind part's or an
  always-installed (`HarnessPlugins`) extension's, with Durable's `deferred: true` and `callers: ["tools"]` unless it
  says `direct: true`; the harness owns `deferred` and `callers` for every tool, so a tool gives neither (`HarnessTool`
  refuses them, and the harness drops them from a direct tool that gives them anyway). The model looks such tools up
  with `api()` and calls them from scripts (`await tools.pi__markdown_documents__document__read({ document })`,
  or dotted, `tools.pi.markdown_documents.document.read(...)`).
- **Each kind is its own namespace** (`Extension.namespace`: `{ name: agentKind(kind), description, instructions? }`,
  the harness's), listed in the `codemode` prompt section on one line while the kind's extension is installed, also
  before it has tools.
- **`direct: true`** also offers a tool to the model (read, write, edit, bash, subagent); scripts may call it too.
  `createCodingTools()` answers Durable's tools as they are; the coding tools part (`plugins/tools`) keeps those the
  nearest coding tools thing doesn't switch off (its `disabled`, read through the agents' Use), marks them `direct:
  true`, and refuses a call once that thing's reference stops granting Use or switches the tool off (a call already
  running finishes).
- **Values for scripts:** a tool behind code mode must declare `structuredOutputSchema` and return `structuredOutput`
  on every success (`answered(value)` gives both). The types hold both: `defineTool` infers the value's type from the
  schema and its `execute` answers a `CodeModeReply` (`/v1/worker/harness`): a success carries that value, an error
  result (`isError: true`) may (Durable checks one it carries against the schema), a park (`{ kind: "sleep" }`,
  `{ kind: "wait" }`) carries none. A success without it, or with a value of another shape, fails the type check:

  ```ts
  structuredOutputSchema: obj({ note: NoteId }),
  execute: async () => answered({ note }),                               // ok, as is { structuredOutput: { note } }
  execute: async () => ({ output: [{ type: "text", text: "added" }] }),  // fails the check: no value
  execute: async () => ({ output: [...], isError: true }),               // ok: an error result
  ```

  `answered` keeps a literal (a tag: `answered({ kind: "missing" })`); a plain object needs `as const` for one. An
  adapter generic over the value builds a `CodeModeTool` itself, its own parameters typed by the schema (harness.md,
  "Values for scripts").

  At run time Durable checks the value against the schema (what the types let through fails there: an extra field
  of a closed `obj`, an object nested in the value given a scalar); a successful answer without it makes the script's
  call reject ("Tool … returned no structuredOutput"), for a write, after its effect has happened. So a script gets
  the tool's answer as a value (`pi__markdown_documents__document__edit`: `{ version }`); `output` stays the model's text. A tool whose
  answer is text declares `str()` and returns its text as `structuredOutput` on success; an error result may leave
  `structuredOutput` out, so the script's call rejects with the result's text (with a value, a schema tool's error
  result resolves, as `bash`'s `{ exitCode }` does). An MCP server's tool declares its result schema
  (`createMcpResultSchema`, the server's output schema typing `structuredContent`; any JSON in the types) and answers
  the server's whole result (its `_meta` left out) as its value on success and on error alike, so a script's call to
  a failing MCP tool resolves with that result (`isError: true`) rather than rejecting.
  A direct tool may leave the schema out. One exception, stated: `HarnessPlugins` takes Durable's
  `Extension` (so a pre-built or Durable-made extension, `createFitImagesExtension(...)`, needs no type argument), so a
  tool an always-installed extension gives without `defineTool` is outside this type check. It is installed by the same
  rules (`direct`, `scope`, `deferred` and `callers`); behind code mode without a schema, a script's call resolves as
  its text, as Durable does for any schema-less tool.
- **Replay:** reads (`pi__things__workspace__things`, a kind's `__read`) set `replay: "safe"`; writes keep Durable's
  default `"unsafe"`.
- **`scope: "main"`** (top-level conversations only) holds for nested calls: a script in a subagent can't call a
  main-only tool. The tool refuses when it runs, after the call's `beforeTool` hooks (section 12).
- `defineTool` from `/v1/worker/harness` is the harness's: Durable's, typed with p4's `direct?` and `scope?`
  (`HarnessTool`), and, behind code mode, with its result typed by its output schema (`CodeModeReply`).

### Who sent an input

Problem: several people and agents write into one session (Anna and Leo, a subagent's report), and the agent must tell
whose request it answers, as every transcript line must show who it came from. Rule: every input the harness places
records its sender in its entry and tells the model. The open harness's `submit(conversation, { text, requestId, author,
whenBusy?, mentions? }, ctx)` (`SessionHarness`, base-internal: the transcript's Send, section 9) places the input as
Durable's
input entry `pi.harness.input` (`INPUT_ENTRY`) with data `{ author, mentions? }` (`InputData`; later fields come beside
them, optional), its user message the sender block first, then the said text, then the mentions' expansions
(`inputDraft(author, said, expansions)`, `/v1/harness`; "Mentions" below):

```ts
// harness/contract.ts (promised by /v1)
export const InputAuthor = union([
  obj({ kind: lit("person"), person: PersonId, name: str() }),   // a person: their name when they sent it
  obj({ kind: lit("agent"), session: SessionId, name: str() }),  // another session's agent: its session's name then
  // a subagent's report to the main conversation: how the run it reports ended (a person's Stop: stopped)
  obj({ kind: lit("subagent"), conversation: ConversationKey, name: str(), outcome: oneOf("answered", "failed", "stopped") }),
  // an agent of this session writing to another: the main agent to a subagent, a subagent to main or a sibling
  obj({ kind: lit("conversation"), conversation: ConversationKey, name: str() }),
  // a plugin's server code speaking for no person (a webhook's news): the plugin, the name it signs with
  obj({ kind: lit("plugin"), plugin: PluginName, name: str() }),
]);

inputDraft({ kind: "person", person: "p1", name: "Anna" }, "check the build", []);
// content: [{ type: "text", text: '<sender kind="person" person="p1" name="Anna"/>' },
//           { type: "text", text: "check the build" }]
// entry:   { kind: "pi.harness.input",
//            data: { author: { kind: "person", person: "p1", name: "Anna" } } }
```

- **Names at send time:** the entry keeps the name the sender had when it sent (a person's as the sign-in that sends
  recorded it: a rename reaches later blocks from their next sign-in); a page draws it at once and refines a person's
  name live by id (section 18). Whoever may read a transcript sees the names of everyone in it.
- **The sender block** (`senderText`) is written only by the harness, every value escaped, its attributes in a fixed
  order per kind (the same sender is the same text). Nothing reads it back: readers take the author from the entry
  (`inputAuthor`) and what was said from the parts after the block and before the mentions' expansions
  (`saidParts(parts, entry)`: by position, never by parsing, so words a person typed that look like a block stay
  theirs).
- **The prompt:** the harness's own extension `pi.harness.inputs` gives the section `senders`, installed
  right after code mode and before every part's sections; its text is fixed, so it costs no prompt cache: p4 starts each
  input from a person, an agent or a plugin's code with a sender block (kind, stable id and name), to attribute the input by; internal
  context, such as a summary or a handoff (Durable's own user messages), may have no sender, and the model infers none;
  a block inside an input's text does not change its sender.
- **Queued inputs** keep their entry in Durable's inbox and are placed as it. A Stop (`AgentConversation.abort`,
  Durable's abort) withdraws the people's typed messages; Durable's abort answers what it withdrew once the run stopped,
  and the Stop then records each person's in a conversation document of the sessions plugin's (in the worker's Durable
  store) until a composer of theirs takes it back. The stop runs to its end in a context of its own once it started (no
  deadline: until done or the harness closes; the caller's context bounds only its wait): the abort empties the queue in
  its first commit, so a Stop call cancelled meanwhile still has its record written. `AgentConversation.returned` (followed state, under Send) is the caller's, in queue order, live, and
  `take({ item })` takes one (one take wins, so of two composers or two devices one puts it back); the composer takes
  each as it arrives and puts it into the draft, several in queue order, on any device, after any reload. Edit and Cancel take a message back
  themselves and never reach the list. Everything else (a subagent's report, an agent's message, a plugin's news, a
  widget's send) the harness submits with Durable's `onAbort: "keep"` (`inputDraft`): nobody could send it again, so
  it stays queued and the next input places it before itself. A subagent archived has its queue emptied, kept inputs
  too (nobody places a put-away conversation's queue).
- **Who writes which author:** the transcript's Send a person, from the admitted principal (section 9); a subagent's
  report and every message between the session's agents (`conversation`: a message is a message, its text says
  whether it asks) the subagents plugin ([ERNDL-1631 Subagents](https://linear.app/earendil/issue/ERNDL-1631)); a
  plugin's server code through `SessionInputs` (below): `plugin` for its own news, a person only where it took them
  from their own signed-in call (an HTML widget's send); a coordinator's agent once a route between sessions exists (none
  does, section 9). A `pi.user` entry is Durable's own (a hook's continuation).
- **Drawn inputs:** `submit`'s `entry: { kind, data }` places the input as another plugin's entry kind instead of
  `pi.harness.input`, the model's message the same (the sender block, then the text), no mentions (refused with
  `mentions`: the types take one or the other), none of the kinds the transcript draws itself (Durable's own,
  `pi.harness.input`: refused). Its stored data is `{ harness: "drawn", author, drawn }`: the harness's mark (no other
  plugin's data passes for one by its shape), the plugin's data beside the author, so `inputAuthor` reads its author as
  for any input and `drawnInput(entry)` (`/v1/harness`) its author and the plugin's data; the transcript draws it as
  its author's message, its body by the kind's `entryRenderer` (section 18), committed and queued:

  ```ts
  inputDraft(anna, '<widget-send widget="w1" name="Pick" version="1">{"picked":["a"]}</widget-send>', [],
    { kind: "pi.html-widgets.send", data: { widget: "w1", name: "Pick", version: 1, json: '{"picked":["a"]}' } });
  // entry: { kind: "pi.html-widgets.send", data: { harness: "drawn", author: anna, drawn: { widget: "w1", … } } }
  ```
- **Inputs from server code** (`SessionInputs { session }`, the harness's, `/v1/harness`): served on the session's
  worker for the server alone, its `submit(ServerInput)` (`{ conversation?, text, author, entry?, requestId,
  whenBusy? }`; the main conversation when left out, `followUp` by default) is `SessionHarness.submit`: it waits for
  ready, is refused once the session's work ended, and writes the sender block from `author`. A webhook:

  ```ts
  await runtime.value.host.root(async (root) =>          // ServerRuntime's host: as the server
    (await root.get(SessionInputs, { session })).submit({
      text: `CI ${run.status}: ${run.url}`,
      author: { kind: "plugin", plugin: "acme.ci", name: "CI" },
      entry: { kind: CiRun.kind, data: run },              // drawn by acme.ci's entryRenderer
      requestId: run.deliveryId,                           // a retried webhook is placed once
      whenBusy: "steer",
    }, root), ctx);
  ```

### Mentions

Problem: a message points at things ("@Release checklist is out of date, compare it with @deploy.md"), but from the
words alone the model has to guess what they name, and a transcript can only show them as text. Rule: an input
stores its mentions as data, positions into its said text; the session's worker expands each as the agent, at send, and
places the expansions after the said text; pages draw chips from the data, never from the words.

- **A mention type** is declared once, as data, by its owner (`defineMentionType(<plugin>Plugin.id(short), subject)`,
  `/v1/mentions`: its name and the schema of what a mention of it names, its `subject`); its page side (`mentionType`,
  section 18) and its worker side (`mentionExpander`, `/v1/worker/mentions`) register against the declaration by name,
  as a kind's
  `thingPage` and `thingHarness` do. The mentions plugin (`pi.mentions`) owns both registries (`MentionTypes` on the
  page, `MentionExpanders` on the worker: by type name, the first in plugin order keeps a name), the worker's
  `Expansion` and `Mentions`, and its own types: people and agents (`PartyMention`: a person by id, the session's own
  agent by its session; always readable, expanded to who it names) and workspaces (`WorkspaceMention`, below). A subject
  schema is a stored format: it only grows
  by optional fields, a breaking change is a new type name; a stored mention whose subject fails its check shows as
  its words.
- **A thing kind opts in** with `thingMention(self, Kind, …)` on the page (its title and icon: its things join the
  "Things here" group) and on the worker (its `expand(ref, budget, ctx)`, else the generic one: no content, the thing's
  id and kind). Nothing is held for a mentionable kind: as a kind's tool does, the check and the expansion open the
  mentioned thing for their call with `getThing` (as the session's agents: through the session, else at its place;
  1 round trip for a thing in or coming down to the session, 3 elsewhere, released when the call settles), so a mention
  reads exactly what a tool could and a kind may be mentionable and nothing else. A thing is readable while it opens
  with a tick granted; `getThing`'s refusal (gone, of another kind, no role where it is) is unavailable, not an error.
  The kind's `expand` gets the reference opened for the call and its call scope `ctx`, and answers
  `{ kind: "expanded", content, cut? }`, or `{ kind: "unavailable" }` when the tick it reads with is not on it
  (`withTicks`): the block keeps the thing's kind and id, no content reaches the model.
- **Workspaces** (the mentions plugin's own `workspace` type, `pi.mentions.workspace`, `WorkspaceMention`; its subject
  `{ workspace }`): a place, so a message names where to work ("work in @webshop"). Its source lists the workspaces the
  person has a role in anywhere (`RolePlaces` under Pi, held whole once per page, asked only for the workspace kinds
  that hold workspaces, so never a session), the composer's own place left out, each labelled by its place name (the
  root "Global") with the path above it, the root left out, as its hint; a bare `@` lists them (the first by label), a
  typed query only those it matches by a word, a prefix or a substring (`rankLabel` 50 or more). Its chip is the generic
  one, a click opens the workspace, and a chip adds the workspace to the composer's scopes (`scope`: `{ workspace }`,
  its own settings' location; section 18). On the worker it is readable while the session's agents have a role there
  (its `Locate` as them is ready): `<mention n type="pi__mentions__workspace" workspace kind name path label>` (the
  kind in agent form, the path the stored names from the root joined by ` › `), its content the session defaults in
  effect there (`inEffectAt`: the location's folder and machine, by its name where the agents are let in on it there,
  and the model), how to work in its folder (`pi__sessions__session__edit({ location: { machine, folder } })`) and where
  its things are listed; else unavailable, its block its id and no name, its `reason` that the agents have no role
  there and a person can give them one. A mention moves nothing: the agent's own edit does, when asked.
- **Sessions** (the sessions plugin's `session` type, `pi.sessions.session`, `SessionMention`; its subject
  `{ session }`): another session, so a message names one ("as in @Fix login"). Its source lists the sessions right
  below the place it looks in (`useSessionsHere`, Switch session's list: a session's siblings, a place's own, so a
  workspace chip's scope lists that place's), named ones the person is present in, the composer's own session left out,
  each labelled by its name; a bare `@` lists them newest first, a typed query only those it matches by a word, a prefix
  or a substring, the newest first among equal matches; never for cmd+K (Switch session lists them). Every session of
  the Pi needs a server search (ERNDL-1634). Its chip is the generic one, a click opens the session, dragged out it is
  the session's address. On the worker it is readable while the session's agents have a role there (its `Locate` as
  them is ready and names a session): `<mention n type="pi__sessions__session" session name path label>`, its content
  the session's name and id, the place it is in and where its things are listed; else unavailable, its block its id
  and no name, its `reason` that the agents have no role in that session and a person can give them one.
- **Files** (the files plugin's `file` type, `pi.files.file`): a file or a folder by its machine and full
  path, as its system joins one (POSIX's `/…`; Windows' `C:\…` or `\\server\share\…`, `\` alone between names).
  Its source looks in each place the composer's completions look in (§18, "Scopes"; an item two places find
  once, keyed by its machine and path), in a session as on the start screen before one exists: below where work
  happens there, with `Files { workspace, machine }` held at the place's workspace (the composer's own place in a
  session: where its conversation works; a place with a location: that, `null` This device's home; any other: the
  nearest session defaults' location there, else This device's home), through `Files.search({ folder, query })` on the
  server: the machine's daemon
  search (`openFileSearch`: pi-env's daemon walks the folder once into memory, what git ignores and `node_modules`
  left out, and ranks each query there) where it has one, one walk
  kept per `Files` object (which lingers a minute) and walked again in the background once stale; else a listing per
  query: the machine's `listFiles` (hidden files listed, what git ignores skipped, `node_modules` left out) where it
  has one, else a breadth-first walk over `openDirReader`; one cancellable
  deadline of 2 s for the whole listing and 20,000 entries counted as read (skipped ones too), a cut by either
  `partial`; the caller's cancellation stops it; ranked with `rankLabel` on the path relative to the folder. Either
  way the best 20, dotted paths (a dotfile, anything in a dot folder) after the rest unless the query is dotted, each
  scored on the composer's one scale in that order (its `rankLabel`, at least 1, never above the one before), so the
  page orders the finds of several places together (an exact match in one place above another's loose ones). Two
  places of one composer searching two folders of one machine share its `Files`: a walk put aside stays open until
  the searches reading it ended. A path-shaped query (it is full, `/…` or `C:\…`, starts with `~/` or `../`, or holds
  a `/`) completes one folder at a time instead, as a shell does: the folder up to its last `/` (a typed Windows
  path's `\` too; from the root, the machine's home folder, or the working folder), read once on the server
  (`Files.complete({ folder, prefix })`, answering the folder placed, which the items' paths are built from: at most
  5,000 entries and a 2 s deadline, which also bounds entries the machine skips itself; the best links resolved, one to
  a folder offered as a folder, one leading nowhere left out, each with its target placed, the chip's subject and key:
  `./linked` and `./linked/`'s "Mention this folder" are one folder), its
  entries matching the name begun (`rankLabel`), dotted names last unless the name begun is dotted, then by rank,
  folders first among equals, the best 20, and "Mention this folder" (the folder listed: first where nothing is typed
  after its `/`, so Enter mentions the folder just gone into and the arrows reach its entries; else last; other
  sources find nothing for a query holding a `/`); a step's group shows 12 (6 on a phone). Tab on a folder, from a step
  or a search, or a press on its row's arrow, goes on inside it (`SourceItem.continueWith`: the query becomes its path
  and a `/`, no chip yet) unless its name holds what ends the `@` match (a space, `,;:!?"`): then it is mentioned.
  Enter or a press on the row mentions what it names, a folder too. The folder a step lists is also mentioned by a
  space typed after its text (`@../notes/ `: each step item's `typed` is its text as typed), and a folder by its text
  without the slash (`@../notes `). Labels are relative in the working folder, else `~/…` in home only where the query
  starts `~/` (never for a home at the root: `@/Users/` lists `/Users/anna/`), else full; a folder's ends in a slash.
  That is the composer's own place's; another scope's items
  are said `~/…` or full, never relative to the composer's folder, beside the scope's place's name when it is another
  workspace, a folder found there mentioned rather than gone into, and a path-shaped query finds nothing there (a path
  is read in the composer's own place only, so `~/` never means two machines' homes at once). A folder's chip adds
  its folder as a scope (`scope`: `{ workspace, location: { machine, folder } }`, a folder's label ending in a
  slash). Home is asked for only by a query that needs it, kept once found. A step's refusal other than "no such
  folder" (an unreachable machine) says why in the list. A subject's machine is one plain segment and its path
  absolute without `.`, `..` or empty names, so a click on a sent one opens the File pane's pending tab beside the
  conversation at exactly it, a folder's chip (its label ending in a slash; an answer's path its reader found a folder
  is labelled so, `PathSubject.label`) the Files pane there (`OpenAt`'s `side`). On the worker it reads as the
  conversation's tools would, through `ExpandAt.tools`: the
  conversation's location read once and the environment the installed parts give at exactly that place
  (`OpenHarness.env(location)`: a machine held with Work, its reference live); a mention of another machine than the
  conversation's is read through the agents' environment there (`ExpandAt.envAt` at the path's folder: a machine they
  hold with Work now), its block's `note` saying it lives on another machine than where the conversation's tools run
  and to move there with `pi__sessions__session__edit` to use them; else it is unavailable (its block its machine and
  path, no content), its `reason` a machine the
  agents may not work on (a person can give them Work there) or no machine at all to read with. Its path is resolved
  on that machine first (a link to a folder is the folder, to a file the file); a folder is its entries (folders
  first, 200), an image (PNG, JPEG, GIF, WebP by its bytes, whatever its name, at most 20 MB) one image block the
  harness fits, a text file its start within the budget saying where it stopped and to read on with `read`, a binary
  file its size (the opened file's), a path not found `failed`.
- **Models and thinking levels** (the providers plugin's `model` and `thinking` types, `pi.providers.model` and
  `pi.providers.thinking`): a model by its model provider (the thing's id) and its id there, and a thinking level, so a
  message names a model choice ("switch to @Claude Opus 4.5 with @thinking high") and the agent reads the ids a
  `ModelChoice` takes. The models' source lists, in each place the composer's completions look in (§18, "Scopes"; a
  model two places offer once, keyed by its provider and id), those the agents working there may use
  (`SessionModels`' rows of the place's workspace: the session's own agents' in its own workspace, a new session's
  anywhere else, as a chip never names a session; held once per page with the composer's model picker); the levels'
  source lists Durable's levels, labelled `thinking <level>` (the same in every language: the label is what the
  message says). A bare `@` lists every model in the picker's order
  before anything is typed (the nearest provider first, its models by name; the first 20) and every level in Durable's
  order: the categories show without typing. A typed query lists only what it matches by a word, a prefix or a
  substring (`rankLabel` 50 or more), never letters merely in order, so they never bury people, things and files: a
  model by its name, its id, or its provider's name with its name, the newest first among equal matches (a group shows
  only its first few), labelled by its name with its provider's own name as the hint (`ProviderRows`' `name`, "Personal
  Radius": two logins
  of one provider told apart; matched by it and by the pi-ai provider's name). cmd+K opens neither, and their chips
  are the generic ones: a model's opens its provider's Settings face at the composer's place (`where.workspace`, the
  provider as the session's agents see it there; `open` gives `{ kind: "target", target: { kind: "thing", workspace,
  thing: provider }, face: { kind: "settings" } }`), a thinking level's nothing. On the worker a model is readable while
  the session's model providers offer it to the agents
  (`SessionModels.definition`, held for the call as the session's worker, asked once its list is complete; the
  composer's check of one takes at most 5 s, then marks it unreadable; a Use taken back while the block is made leaves
  it unavailable): `<mention n type="pi.providers.model" provider model name providerName label/>`, each name cut to
  200 characters, no content; else unavailable, its tag its provider and model, no names, saying why (`reason`: not
  offered to the session's agents, and
  that a person can give them a model provider that offers it). A level is always readable (the harness clamps it to the
  model): `<mention n type="pi.providers.thinking" level label/>`. A mention switches nothing: the agent's own
  `pi__sessions__session__edit` does, when asked (section 9, "Models and locations: one writer").
- **Skills** (the prompt plugin's `skill` type, `pi.prompt.skill`): a skill by its name, as the skills found where the
  agent works name it, so a message asks for one ("@commit the staged files"). Its source looks in the composer's own
  place only (`base`; cmd+K opens none) and lists the skills an agent there gets (section 18, the skills paragraph after
  the built-in kinds' table): whole, from the server's `SkillsList`, ranked by name and by a description's word or
  part, never letters merely in order. On the worker it is readable while the conversation has a machine for its tools
  and the skills thing the agents hold offers a skill of that name there (its switches, one per name, as `@` offered
  it): `<mention n type="pi.prompt.skill" name path label>` around pi's skill
  block (`<skill name location>`, the folder its references are relative to, the file's text without frontmatter),
  read through the tools' environment; else unavailable, saying why.
- **What a send carries:** `Send.parts`, words and `MentionPart`s (`{ kind: "mention", type, subject, label }`); the
  said text is the words with each mention as `@<label>` (what Copy gives and a page without the type shows).
  `AgentConversation.submit` builds it, asks `Expansion` (only when there are mentions, or its text starts with `/`),
  then `SessionHarness.submit`.
- **A slash rewrite** (prompt templates, section 18): a said text starting with `/` at its very first character may be
  replaced whole before the mentions expand. One plugin gives it (`SlashRewrites`, the mentions plugin's registry, a
  second reported): `SlashRewrite(said, at, ctx)` (`Said`: the text and its mentions at their places), run as the
  agents in a call scope of its own as an `expand` is, answers the text that takes the send's place with every mention
  placed in it exactly once, in its order (the mentions then expand and are numbered there), or `undefined`: sent as
  typed. A rewrite that fails (reported) or is not done by the send's deadline leaves the send as typed too; a send is
  never refused for it. It lives with the mentions because it moves them: their places are the mentions plugin's to
  keep, and the harness only places the text it is given.
- **What the input stores:** `InputData.mentions`, one `SentMention` per mention: `type`, `subject` (as its schema
  checked it; `null` for a type the worker doesn't have: nothing checked it), `label`, `at`/`end` (UTF-16 offsets of
  `@<label>` in the said text block), `blocks` (the content blocks its expansion added) and `outcome` (`expanded`,
  `cut`, `unavailable`, `failed`, `over`). The content is `[sender][said text][mention 1's blocks][mention 2's
  blocks]…`: expansions last, so the said text and the user's own images keep their places; `inputMentions(entry)` reads
  the mentions, `saidParts(parts, entry)` drops the expansions by count.
- **When:** at send, inside `SessionHarness.submit`: it takes the send's one deadline (`READY_MS`, 10 s, from the
  submit's start), waits for its one `ready` (the agent's grants now decide), then calls its `mentions` callback with
  the deadline, which `AgentConversation` points at `Expansion` (`{ conversation, text, mentions, deadline }`, when the
  send has mentions or its text starts with `/`), answering `ExpandedInput`: the said text, rewritten when a slash
  rewrite gave one, and the mentions with their expansions at their places in it; the harness places that text:
  readiness, the rewrite and the expansion share the one bound. While no holding is applied `OpenHarness.objects` (the
  session's objects) is
  `undefined`; a send whose holding never came places each mention `failed` ("the session was not ready to read it").
  Never inside a Durable commit; a queued input carries the snapshot of its send; a retry with one request id may expand
  again, Durable places it once. The model reads a snapshot and the ids to read it again with its tools.
- **Its ids on every block:** a type's `ids(subject)` gives the ids naming its subject with their kind, as the agents'
  tools take them (`workspace`; `kind` and `thing`; `machine` and `path`), from the subject alone, no read. Every block
  of a mention carries them, read or not (unavailable, failed, `over`): the person who mentioned it passes on what it
  names, and an id opens nothing by itself (every tool checks its ticks when it opens what it names), so the agent can
  hand it to someone who may read it, or read it once it may. Only a type the worker doesn't have gives none.
- **As the agents, never as the sender:** `available(subject, at, ctx)` (no content: the composer's marks) and
  `expand(subject, at, budget, ctx)` (`at`: the session's objects, `SessionObjects`, and the conversation; `ctx`: a call
  scope of the session's worker of its own per mention, its references released when it settles; `Expanded`: `expanded`
  with `attributes` (what was read of the subject past its ids, a name or a path, and a fixed `note` where the model
  needs one), `content` and `cut`, or
  `unavailable` with an optional `reason`, or `failed` with a reason) read only what the session's agents may read. A
  type's `forbidden` (a tick gone meanwhile) places it unavailable; any other
  error is reported and placed `failed` with a fixed reason ("it could not be read"; "it took too long to read" past the
  deadline): the model never reads an error's words. A mention the agent can't read is placed as `<mention n="1"
  type="…" thing="…" label="Q3 plan" available="false" reason="…"/>`: its ids and no content, and the fallback the
  agent acts on: its label and why it can't read it with what would change that (the type's `reason`: fixed words, such
  as "on a machine this session's agents may not work on"; else the plugin's "this session's
  agents may not read it; a person can give them a role where it is"). There is no sender check: Send already lets a
  person
  ask the agent for anything it holds, and the transcript's tool cards show what it read; a later limit on what the
  agent may read for a person limits tools and mentions alike.
- **The block:** `<mention n type …ids …attributes label …>` (attributes in a fixed order, every value escaped), the content,
  `</mention>`; without content one self-closing block; `cut="…"`, `available="false"`, `failed="…"`, `over="…"` say
  how it went. The mentions plugin's fixed prompt section `mentions` says how to read them, and how to name a file, a
  person or a thing in an answer so the transcript draws its chip (a path in backticks, `@` and a label as given:
  section 18, "An answer's mentions"). Names in it are in agent
  form, as in every listing the agents read (`agentKind`): `type="pi__markdown_documents__document"`, a thing
  mention's `kind="pi__markdown_documents__document"` (its tools' namespace) and a missing type's reason; the stored `SentMention.type` keeps
  the declared name.
- **Bounds:** a send carries at most `MENTIONS_MAX` (100) mentions (`/v1/mentions`; `Send` refuses more, and so does the
  composer's check). The first 20 are read; each read mention's budget is 2,000 lines, one image and its share of the
  input's text, `min(50 KB, 200 KB / mentions read)`, so the types' work is the input's budget (the type cuts and says
  what is left in `cut`; the plugin cuts past the budget as a backstop, never inside a character). The input's 200 KB
  and four images are shared in order, the blocks' own text counted (a label or reason in a block is cut to 200
  characters); a read mention that finds the bytes spent is `cut` with its ids and no content. A mention past the
  first 20 is `over`, without ids: it was not read. A mention not done by the send's deadline is `failed`, the rest go
  on. The harness fits each image to the conversation's model before it is stored (Durable's `fitImages` with the
  model's `imageLimits`, as a tool result's): one it can't fit is left out with a note after it. The counters
  `pi.mentions.expansions` (the types' expansions run) and `pi.mentions.cut` (mentions placed cut) count the work.
- **Checking while composing:** `Mentions { session, conversation }` on the worker, admitted with
  `admitBySessionAccess` (`send` gives `check`; a person's only), answers per mention `readable` or `unavailable` from
  each type's `available` (a type the worker doesn't have, or a subject its schema refuses: `unavailable`). The
  session's composer holds it beside the feed it holds already, so a check never starts a worker. It asks 300 ms after
  its set of mention chips changed, about the subjects it has no answer for yet (the answers are kept by subject while
  the subject is in the draft: a fifth chip costs one thing opened, not five; typing asks nothing; a chip deleted or the
  draft sent drops its answer, so the next draft asks again), and about every chip again when it gets the focus from
  outside or its `check` arrives or changes (a grant may have changed meanwhile). The send checks again on the worker.
- **The feed** (section 9) sends each expansion block as an empty text block in its place (committed entries, earlier
  pages, the inbox): a page draws chips, never expansions, and a window of inputs carries none of their text.

---

## 7. Interfaces: one contract, many kinds

Problem: a session needs "a machine", but machines differ (this device; an SSH host from another plugin), each with its
own connection code and its own settings, while the harness, Files and Share shouldn't care which. Example:
the interface `pi.environments.machine` declares `status`, Use and Work once; the environments plugin's
kind `pi.environments.this-device` and the ssh plugin's kind `pi.ssh.host` each
implement it, with their own store, `Settings` and Make. A consumer holds a machine through the interface and never
names a kind. An interface is a contract many kinds implement; each implementing kind is an ordinary kind (section 3),
its contract the interface's members merged with its own (things-decisions 184).

```ts
// environments/contract.ts: the interface (promised through /v1 for a built-in one, as built-in kinds are)
export const MachineV1 = environmentsPlugin.interface("machine", {   // "pi.environments.machine"
  version: 1,
  state:   { status: oneOf("ready", "unavailable") },                // plain: everyone let in sees it
  ticks: {
    read: { label: messages.message("tickRead"), for: "people", atLeast: viewer },        // sees it (no member: lets people in)
    use:  { label: messages.message("tickUse"),  for: "people", gives: ["read"], atLeast: participant },   // may start sessions here
    work: { label: messages.message("tickWork"), for: "agents", atLeast: viewer },        // the agents run commands there
  },
});
thingInterface(host, MachineV1);   // environments/server.ts: the owner registers its history

// ssh/contract.ts: a kind implementing it, with members and a tick of its own
export const SshHost = sshPlugin.thing("host", {                   // sshPlugin: plugin("pi.ssh")
  implements: MachineV1,
  version: 1,
  make: { atLeast: editor, for: "people" },
  state:   { address: SshAddress, publicKey: str() },
  methods: { setAddress: method(obj({ address: SshAddress, hostKeys: SshHostKeys })) },
  ticks:   { edit: { label: messages.message("tickEdit"), for: "people", gives: ["address", "publicKey", "setAddress"],
                     atLeast: editor } },
  input:   SshHostInput,                                             // the address and the host keys the maker trusted
});
// SshHost.contract: Machine v1's members and ticks (their labels and rungs too) + address, publicKey, setAddress, Edit

// a consumer (a factory on the server): names only the interface
const asMachine = thingAs(self, MachineV1);
const box = await asMachine({ workspace: "pi", thing: "build-box" }, ctx);   // InterfaceRef<typeof MachineV1>
if (box.status.value === "ready" && box.granted.has("work")) { /* the caller's agents may run commands there */ }
```

### An interface and its owner

- **Data, not a served contract.** `<plugin>Plugin.interface(short, { version, state?, methods?, events?, ticks })`
  declares members and ticks (labels, audiences, what each gives, the lowest rung that has each). Keyed, `queries` and
  ordered members are refused at declaration (they exist only in `local` contracts; a kind's contract is remote), and so
  is `name` (every kind has it). Every version is materialized at declaration.
- **Its identity** is name, version and fingerprint: Chord's fingerprint of the version's contract (its members and
  ticks with what they give) combined with each tick's audience (`for`). Labels and each tick's `atLeast` are not part
  of it: no consumer relies on them (a rung is the things layer's live data, read from the kind its plugin registered,
  as a kind's `for` is). Each importer bundles its own copy of an interface (section 2's import rule), so copies are
  compared by identity, never with `===`; two copies of one wire shape whose ticks' audiences differ are two identities.
- **One owner per interface.** `thingInterface(host, Interface)` (`/v1/server`) serves one host-lifetime object,
  `<name>.kind`, the name `thingServer` and `workspaceServer` give a kind's object: Chord refuses a second serve of a
  name at load, naming the first, so a second owner, or a kind or workspace kind of the interface's name, fails to
  load. The object contributes the interface's history (each version's identity) to `ThingInterfaces`;
  `ThingKindsView` carries it to workers and pages as `interfaces[name]: { plugin, versions }`. Kinds don't need the
  owner installed: each works on its own copy.
- **Its contract has a test kit** where third parties implement it: a case set in `/v1/testing` that an implementing
  kind's test calls with a setup, the cases every implementation must pass (`machineConnectorCases` for a machine
  kind's connector, `modelProviderCases` for `ModelProviderV5`, `vaultBackendCases` for a vault's key custody, `VaultV1`).

### A kind implements one interface: merged

`<plugin>Plugin.thing(short, { implements: Interface, ... })` merges the interface's members and ticks into the kind's
contract, checked in the types and again at runtime, in the declaration and in every `Kind.evolve`:

- **Inherited names are reserved** in every category: no kind member or tick reuses an interface member's or tick's
  name.
- **Two tick rules, and nothing else.** A plain interface member stays plain: no kind tick names it, directly or
  through the ticks it gives (in Chord a member any tick names is given, present only to its grantees, which would break
  every consumer's `ref.status`). A kind adds no members of its own to an interface tick (`work` also giving `address`):
  when the interface splits or renames that tick, nothing would say where the kind's members go; the kind declares its
  own tick. Everything else is the kind's own access choice: a kind tick may give a given interface member or an
  interface tick (Edit including Use). An interface's ticks guarantee a minimum, not exclusivity.
- **A kind's own edits never touch the interface's part:** `Kind.evolve` refuses an edit of an interface member or
  tick; only its `implements` step changes them (below).
- **Rungs:** the interface's ticks keep the interface's `atLeast` and `for` in every kind; the kind declares them only
  for its own ticks.
- **Everything else is an ordinary kind:** `thingServer` with its `implement`, hooks and `accepts`, its own store keyed
  by thing (as Markdown documents has); `thingPage` with its views, `settings` and `make`; `thingHarness` with its part; its own
  `make`; one plugin per kind name. A kind's own data lives in its own store, and its
  `Settings` view shows some or all of it.
- **What a kind implements is its current declaration**, read from the kinds registry (`KindInfo.interface`); nothing is
  stored per thing. A row keeps `kind` (`pi.ssh.host`); answers, list rows, `AgentThings` and
  `HeldThing` carry `kind` and `implements` (`""` for a kind implementing none). `Kind.evolve` replays only its own
  interface's later steps, so taking another interface is a new kind name.
- **A kind implementing an interface registers on every host:** `thingServer` (server), `thingHarness(self, SshHost,
  part?)` (worker) and `thingPage(self, SshHost, parts?)` (page), each entry with the kind's data and version chain.
  Without a part or a look they only register it, for a kind with no tools or UI of its own; a host that holds the
  thing through the interface needs the registration (`pi.things.not-on-this-host` without it).

### Holding through the interface

`thingAs` runs these steps on each host:

1. **The kind, from an authority, never from the caller:** on the server the caller's answer for the thing (for the
   server itself, which sees every thing, the store's row when no plugin registers its kind, so that absence is told);
   on a worker `HeldThing.kind` or its `AgentThings` row; on the page `useLocate`. A list row's kind is only a hint.
2. **The interface identity** of the requested token.
3. **The kind's registration on this host**, from the plugin `ThingKindsView` names as the kind's server provider.
4. **A binding selected by identities.** A binding identity is (kind version, concrete contract fingerprint, implemented
   interface identity). The candidates are the versions the server binds (`ThingKindsView.kinds[kind].served`: the
   current version and each older one its `accepts` serves), those in this host's chain (on the server, its chain is the
   served one), and those implementing exactly the requested identity; the newest is selected, by its own contract
   handle. None: the hold is refused, never cast and never left waiting. The installed owner must not declare the
   requested version otherwise (that version with another fingerprint: `pi.things.interface-mismatch`);
   a version the owner doesn't know yet contradicts nothing.
5. **The hold:** `ctx.get(version.contract, { workspace, thing })`, the real object, admitted by the kind's own ticks,
   typed as `InterfaceRef<I>`. No facade, no forwarding, no second admission; at the kind's current version the hold is
   shared with direct holders.

- **Server:** `const asMachine = thingAs(self, MachineV1)` in an object factory (the kinds' and interfaces' registries
  and `Things` are its declared dependencies), `await asMachine({ workspace, thing }, ctx)` per hold, in call scope:
  it selects per call.
- **Page:** a page holds a thing of its own kind (`useThing`); no page hook holds a thing through an interface (one
  with interface-wide views would have no user). Page code that needs an interface's data reads it from server code
  that holds through it (the binding selection, `pageBinding`, serves the sessions plugin's holdings).
- **Worker:** the holding holds each thing whose kind or interface has a part there, keyed by thing and selected
  binding: the kind's part and every interface part selecting the same binding share one reference, and a part built
  against an older interface copy gets its own hold at the binding selected for it.
- **An existing hold** keeps its version while the server binds it; when the server stops binding it (an upgrade that
  refuses it, a rollback below it), Chord unbinds it and the page's and worker's holds select again. When the server's
  advertised metadata changes without an unbind (an owner or kind re-registered with the same wire shape), they re-run
  the selection on the held binding; no match withdraws the reference and reports.
- **`InterfaceRef<I>`:** the interface version's members, each present only while the caller's grant gives it, as on
  any reference. `granted` iterates every granted name (a kind tick like Edit may be among them); `has` is typed by the
  interface's names. `withTicks(ref, "work")` narrows it by the interface's ticks.

### Interface-wide consumers

- **Worker:** `thingHarness(self, MachineV1, part)` gives one part over the held things of every kind implementing the
  interface, as `InterfaceHeld<I>[]`: one tool set over all machines, one `pi__providers__model_provider` namespace (its
  tool `models`) over every model provider.
  Any plugin may register one: one entry per plugin per interface (`pi.harness.interface-parts`),
  all applied, a plugin's second for one interface reported. A kind keeps one part per kind. When a kind goes away its
  things leave every part's list.
- **Page:** the group's heading in the add dialog comes only from the owner, `interfaceHeading(self, MachineV1, { title,
  icon, face? })` (another plugin's is left out; `headingOf` picks the owner's by `ThingKindsView.interfaces`); its
  `face` (`ThingFace`, section 5) is the Settings face of every kind implementing the interface that declares none
  (machines and model providers: `{ share: false }`, configuration shared through its place; a plugin's own provider or
  machine kind inherits it). The same heading groups the interface's kinds on a place's Settings face and the coding
  rail (`groupRows`, section 18 `HereRows`). A thing's views are its kind's (`thingPage`); an interface offers none of
  its own.
- **Server native code goes through the owner's domain registry when an interface has multiple implementations:**
  `MachineHosts` takes each machine kind's connector (`{ kind, connect(machine, ctx) }`, contributed by its server
  facet; `connect` answers a `MachineConnection`, `{ host, close }`, ready to use). The owner's keeper keeps one
  connection per machine, made through its kind's connector at the first reach under a context no caller cancels,
  shared by every caller (a caller's cancel ends only its own wait); a failed connect, also a connector that throws at
  once, is not kept. It closes a connection on `machineGone(machine, ctx)` (an author rule: every machine kind's
  `deleted` calls it; nothing checks one that forgets), on `reconnectMachine(machine, ctx)` (a kind's data changed: an
  SSH host's new address), when its kind's connector changes (reloaded, uninstalled, replaced: each composition
  compared by identity, in order) and at its own end; its waiting callers are refused at the drop, and a connect that
  resolves after it is closed, never kept. A machine's `status` is the keeper's last connect outcome
  (`machineStatus(self, machine)` in a kind's `implement`: `unavailable` after a failed connect until one succeeds). The
  keeper's side is the registry `MachineConnections` (`MachineKeep`), and `reachMachine(things, keep, workspace,
  machine, ctx)` finds a machine's native `MachineHost` through it (`env`, its files and commands; `home`, the folder
  `~` names there, a full path: the home of the account its connection runs as, This device's the server option
  `home`; `hidden`, Pi's own data folder, which the backup's folder target refuses (Files goes anywhere the
  machine rule lets the person reach, that folder too);
  `platform`, `MachinePlatform`: `posix` or `windows`, as its connector
  knows it; `fetch`, `MachineFetch`: a standard fetch whose requests leave from the machine, This device's the plain
  fetch, a machine reached through pi-env sending them through `pi-env http` on its connection, one program per
  connection opened at the first request and again after it ended or a request was refused as lost
  (pi-env's `connectionFetch`; an older daemon refuses them `not_supported`)) by the kind of the server's answer there (the backup's folder target, Files and Terminals use it; a host's
  `terminals`, `KeptTerminals`, are the machine's kept terminals, absent where it has no pi-env daemon).
  Server code that has only a `ctx` (a workspace kind's `making`) reads a
  machine's home with `machineHome(workspace, machine, ctx)` (the keeper's object `MachineKeeper` answers it through
  the same reach; `null` when it is no machine there), and places a typed location with `placedLocation(workspace,
  location, ctx)` (below). A host is valid until the keeper drops its connection (a
  closed pi-env connection never works again): reach again for each use, never keep one. This device runs on Node by
  default, for speed (`LocalExecutionEnv`: `listFiles` through this machine's pi-env daemon where `piEnvDaemons` finds
  one, else `NodeExecutionEnv` without it), and wholly through the daemon with `P4_LOCAL_PI_ENV=1`
  (`RemoteExecutionEnv`, on the server and on the worker, so tests run the remote machines' path anywhere); the flag
  without a daemon throws in the environments plugin's setup, so the server refuses to start. The providers plugin
  similarly has per-kind sign-in and model code. Secrets resolves Pi's primary `VaultV1` thing through its kind's
  server-only `VaultBackends` contribution. Installing a vault does not select it (section 15). Native handles and
  secrets never enter the remote interface. An uninstalled kind's contribution goes with its plugin, so the lookup
  answers none, as the hold does.
- **Worker native code too:** `MachineEnvs` (`pi.environments.envs`, `/v1/worker/environments`) holds each machine
  kind's `{ kind,
  env(thing, workspace, location, ctx), process(thing, workspace, location, options, ctx), fetch(thing, workspace,
  input, init, ctx) }` (`workspace`: where the
  agent holds the machine, so a kind's own server objects can admit it there), contributed by its worker facet; the
  owner's interface-wide part asks the entry of a held machine's kind for `env` (offered while the published grant has
  Work; the machine's reference, live with Work, decides at the call), so it never names a kind, and a kind without an
  entry on the worker gives no environment. The first in plugin order keeps a kind; the second is reported. `process`
  starts a program with plain pipes in the location's folder on the machine (`MachineProcess`: pi-env's `openProcess` on
  the kind's own connection, killed with it; This device without a daemon on Node, in a process group of its own,
which a watchdog kills when the worker dies without its close; on Windows only with the daemon), for a
  program that speaks a protocol on stdin and stdout (a stdio MCP server). Plugins start one through `MachineProcesses`
  (`/v1/worker/environments`, the owner's one starter): `start(env, options, ctx)` runs it where `env`, an
  environment the harness
  gave (`OpenHarness.env`, asked just before), runs, while its machine's reference is live with Work; an environment the
  part did not give, or a machine that lost Work, is refused, so no other plugin checks the machine rule or names a
  kind. Requests leave from such a machine the same way: `MachineFetches` (the owner's one fetcher) answers
  `fetch(env, ctx)`, a `MachineFetch` whose every request goes through the machine kind's entry while the machine's
  reference is live with Work, refused otherwise (the MCP servers of `mcp.json` files named by URL).
- **mcp.json** (`pi.mcp.files`, the mcp plugin; an `override` kind seeded in Pi, its title and the seeded thing
  "mcp.json"; version 2): while the agents hold one with Read, the servers of two `mcp.json` files run at each location
  the session's conversations work at, on the session's worker: the machine's own `~/.config/pi/mcp.json` (`machineFile`,
  on unless set) and the project's `.pi/mcp.json` in the working folder (`projectFile`, off unless set: a folder's file
  starts programs as soon as a session works there). A stdio entry runs as a program started through
  `MachineProcesses`; an entry by URL (`url`) speaks Streamable HTTP through `MachineFetches` at the location, so its
  requests leave from the location's machine (no port forwarding). The files are untrusted: credentials (`auth`,
  `oauth`, `headers`: a file doesn't choose where a credential goes), placement (`runOn`, `shared`) and `${NAME}` (but
  `"NAME": "${NAME}"` under `env`, the machine's own variable inherited) are refused with their reason; the project's
  file may turn a server of the machine's on or off, never redefine it. A server's key is pi's, `<namespace>|<url>`
  (`mcpNamespace(alias)|String(new URL(url))`, its alias its name in the file, an MCP server thing's its alias), so one
  address can be several servers; a loopback address (`localhost`, `127.0.0.0/8`, `::1`) is another server on every
  machine, so its key also names the machine it is reached from. An entry by URL whose key an MCP server thing on the
  session's path has (held by the agents or not, but not disabled there) doesn't run: the Settings server is used, for
  the agents it gives its tools to (the worker follows those keys, `pi.mcp.settings-servers`, and starts no entry by
  URL before it first knows them). An address carrying credentials (`user:password@`) is refused without repeating
  them. Its sign-in is the MCP files thing in effect's, in its Secrets under the key (Pi's
  seeded one serves every project, a nearer one has its own): a person with Edit signs in from the server's row in a
  session's Settings part (`startSignIn({ method, alias, url, machine })`, the machine rule asked of them for that
  machine there; Auth's flow, the browser returning to Pi's callback or the address pasted, every request of the
  sign-in through that machine's fetch; `signIn({ attempt })` keeps it, `signOut({ key })` drops it; `signIns`, Read's:
  key to revision). The worker asks `pi.mcp.file-auth` on the server for each request's access token, refreshed there
  through the machine's fetch, and after a 401 for a refreshed one or "sign in": the refresh token is never stored
  outside the server, but every request (the token requests and refreshes too) leaves from the location's machine, so
  TLS ends there and that machine handles both tokens in transit; a sign-in keyed by a public address is shared by every
  machine the sessions reach it from. A sign-in kept or dropped for its key starts the server over. An MCP server
  thing's alias names its tools only: its sign-in stays the thing's. A server restarts when its entry changes,
  stops when it goes, the location is left, the thing stops being held or the machine gives no environment there
  (Work withdrawn), and starts again after a pause when its program ends or its connection fails (1 s doubling to 60
  s). Read (Viewer) gives the switches and the sign-ins' keys; Edit (`set`, the sign-in methods), a person's at
  Editor, the agents' at Admin (who never sign in). A session's `pi.mcp.file-status` (on the server, admitted like
  `SessionPresence`) shows each location's files (one that is there while its switch is off too), the entries they
  left out ("Not loaded", with the reason), the entries by URL a Settings server replaces, and each server's status
  and tools (one by URL with its address and key), as the session's worker reports them to `pi.mcp.file-report`
  (section 9, "Reaching the worker"); `null` while no worker reports. So showing the Settings part never starts a
  worker nor keeps one up; it says the session isn't running instead.
- **The SSH host** (`pi.ssh.host`, the ssh plugin; version 3, older holders refused): its address (`{ host, port?,
  user? }`) and its sign-in in its own store, given with the trusted keys' fingerprints (a list, one row per key type),
  the last connection problem (one from a connection prepared before the host changed is dropped), `setAddress` and
  `setSignIn` by its Edit tick (people). A sign-in is a password, Pi's key, a pasted private key
  (OpenSSH or PEM, with an optional passphrase), or the server machine's own SSH setup (owners only). Every secret
  (password, key, passphrase) reaches the server staged in the person's own `SshDraft { workspace, machine }` (a make's,
  `machine` `""`, or one host's Settings') under a one-time handle (target §15's rule: never in a make's input), one per
  use of the draft (staging again replaces it; Pi's key is handed out again while it waits), and goes into the vault
  at the make or `setSignIn` that takes it. `SshDraft.test` runs Test connection on the server, each step live (reach:
  DNS and TCP; host key: new, matching the server user's `~/.ssh/known_hosts`, or changed, never trusted silently;
  sign-in: the methods the host offers on a refusal; Pi on the host: system, home, round trip), for a person who may
  make the host there (a make) or holds Edit on it (its Settings); its `run` (passed only through Pi on the host,
  checked for the host key alone), `steps` and `presented` keys (lists) are the person's last test while it was asked
  through that draft. Only the person's current test reports: one a newer test ended never replaces it. One
  writer on the server runs a host's makes, saves, connection preparations and delete one at a time, and pins trusted
  keys at the make or save that brings them (only the server writes Pi's known-hosts file). A saved password or pasted
  key stays bound to its destination: a new host, port or host key comes with the sign-in again, and a test of the saved
  sign-in runs only at its own host, port and keys. Every sign-in but the owner's own setup goes by a configuration
  holding only the host's name, port and user (no jump host, proxy command, include or match of the server user's
  configuration; a host reached only through one is refused). A key is loaded from the vault into Pi's private
  `ssh-agent` over stdin (a passphrase through the server's askpass broker), and connections use `IdentityAgent` with
  the public key file; a password host is signed in once by the server's master connection (`ControlMaster`, kept in the
  foreground whatever the configuration says, ready once it answers `-O check`; a refused password isn't tried again
  until the sign-in or address changes), which the workers' connections run over (`controlPath`, `ControlMaster=no`,
  every sign-in method off, so without the master they fail), so no worker ever gets a password or a key (workers run as
  the same OS user: the sockets are no boundary between sessions; Windows' OpenSSH keeps no masters, so a Windows server
  refuses password hosts). A failed connection or test step says in plain words what went wrong and what to do, ssh's
  own words as details. pi-env turns off every other source of trust and pin updates. Its connector deploys the daemon
  of the system pi-env detects on the host (`piEnvDaemons().for(system)`); its worker entry makes the worker's own
  connection from `SshTargets { workspace, machine }`, admitted for the session's agent with Work there, and replaces it
  when the target changed (an address, a route, a master, or its revision, raised by each change of trust or sign-in).
- **The Radius machine** (`pi.radius.machine`, the Radius plugin; version 1): a machine running
  `pi-env agent`, enrolled with the Radius this Pi is signed in to (`RadiusAccess`, `/v1/server/radius`) and reached
  through it. It has no make: the plugin's sync makes them. While the Pi is signed in and the sync is on (the switch
  "Show my Radius machines in Pi" in Settings → Radius, on until an owner turns it off),
  the server lists the owner's machines at Radius (at the sign-in,
  about once a minute, right after an enrollment or a removal) and makes one in Pi for each machine new at Radius (by
  the owner, named as Radius names it), deletes the thing of one gone from Radius, and renames one renamed at Radius
  unless it was renamed in Pi since. Signed out, or with the sync off, nothing in Pi changes; a sign-in to another
  organization leaves the first one's. A thing deleted by hand isn't made again until an owner adds it back from
  Settings → Radius, which list the machines with their state and where each is in Pi, and offer "Add a machine"
  (a one-time code with the `sh` and PowerShell install commands). A machine's thing is made with its Radius server id
  as its key (section 4, "Keyed things keep their id"): made again (back in the listing, added back), it
  has the same id, and sessions working on it keep their location. Edit gives `machine` (its Radius id) and `problem`
  (each channel's last outcome, whatever the keeper's status: in plain words, a status or fixed reason as details, never
  Radius's body). The Radius thing (`RadiusAccount`, Manage) shows the owner's machines (kind `env`) as the sync last
  listed them (a list read whole, and the listing's state) and enrolls one for an owner (`enroll`: a code with the
  install commands, beside `addMachine`); the owners' `RadiusMachines` (a machine's Settings: the same listing) removes
  one at Radius (with the sync on, its thing goes too); deleting the thing leaves the machine enrolled. Every channel
  (`/v1/servers/<id>/connect`, `pi-server.client.v2`, the head `{ type: "pi-env", token }`, then pi-env's bytes) opens
  on the server, through its relay socket (`<ticket> <token>` per connection): the connector's and each worker's
  (`RadiusTargets { workspace, machine }`, for the session's agent with Work there, answers the socket and its ticket),
  so workers never get the bearer. A refused upgrade says why from its own status (signed out, the session ended, the
  machine offline or removed). An agent's Work is checked at each channel and followed: its loss closes the agent's
  channels; a delete closes the machine's, a sign-out every one.
- **Machine paths: one spelling, the machine's.** A path a person, an agent or a program typed (`C:/Users/ANNA/work/`,
  NFC `한글` where the disk keeps NFD, a link, an 8.3 name) is not the machine's spelling, and two spellings of one folder
  compared as text are two folders; case folding in JavaScript is not NTFS's either (`ς` and `σ`). So the machine
  decides: every path p4 stores or compares is **placed** first, by `placedFolder(env, path, context)` (`/v1/server`,
  the one minting point of `FolderPath`): the machine's `env.canonicalPath` (its realpath: links resolved, the on-disk
  case and long names on Windows, the on-disk Unicode form on macOS), a folder there, joined as its system joins one;
  refused `not_found`, `not_directory` or `invalid` (no full path). No path is `.normalize()`d. A request takes a
  `TypedPath` (any full path; `LocationInput`, `McpTransportInput`), a stored row or an answer a `FolderPath` (a strict
  schema, `PLACED_PATH_PATTERN`: a tripwire for a path that skipped the machine; a column stores `FolderColumn`, no
  pattern), and the writers place at the write: `placedLocation(workspace, location, ctx)` for server code with a `ctx`
  (the keeper's `place`: refused in words when the machine isn't there or can't be reached, the folder is missing or a
  file), `placedFolder(host.env, …)` with a host. The writers: the agent thing's `moveLocation` and `addAgent`, a
  session's start, a project's make (placed in its parent: its fixed Defaults, made in the same commit, can't reach a
  machine from the new project), session defaults' `setFields` (a Defaults' make takes placed values: the page's form
  gets them from `Files.folder` and `Files.home`, the agents' `make` places its location first with `placedFolder`
  (`/v1/worker`, the same function) through the environment they get on its machine, then makes once, so a location that
  can't be placed makes nothing), a terminal's open (the agents' `cwd` too), an MCP stdio server's folder (on This
  device), the backup folder target's choice, the SSH and Radius connectors' `home` (once per connect), and Files'
  `home`, `folder` and `complete` (its answer's `folder`: what the `@` completion's chips and keys are built from).
  Equality is then `===` everywhere (no comparison key). The page and the plugins take a path apart by `full-paths.ts`,
  never `node:path` in a page or worker facet; `npm run check:machine-paths` (part of `npm run check`) holds p4's own
  code to it, matching syntax nodes TypeScript's own parser gives, and a plugin's author runs it on their own folders
  (`plugins.md` §7, "Store only placed paths").
- **A machine's folders on the page** are the files plugin's: `Files { workspace, machine }` (held by a person with Use
  on the machine there) reaches them, and the folder and file pickers (section 18) browse through it: any folder its
  connection reaches, Pi's own data folder too. Its followed `home` (version 6) is the host's `home`, placed, and
  `folder({ path })` (version 7) a folder placed (what the location page stores for a path typed or found), so `~` names one folder
  for Files, the pickers and a new session's start (This device's is the server option `home`). `search({ folder,
  query, only: "folders" })` (version 8) answers folders alone, ranked on their own paths (through the daemon: the
  folders among its matches and those above them, as it ranks folders by a name's start only): the location page's
  search. A folder's entries are a
  list of their own, `FolderListing { workspace, machine, path, folders, hidden, screen }` (`entries`: folders first,
  then by name, `FILES_PAGE` at first, `more` widening it; `folders`: only its folders; `hidden` (version 3): hidden
  entries too, else left out on the server, so a page never pages through them: a dotted name but a project's own
  dotfiles (`.gitignore`, `.env*`, `.github`, a tool's settings) and a desktop's junk (`Thumbs.db`); the Files pane and
  the pickers ask for them once the person picks "Show hidden files" in the "…" menu at their crumbs, one choice per
  device for all of them), the
  folder read once by the server
  while followed (shared by every screen of it) and again after an upload landed in it or at `refresh`; what a shown
  path names is `FileShown { workspace, machine, path }` (`entry`, followed, read again when an upload lands on it). A
  followed read that fails answers why as its value (`ReadFailure`: `home`, `entry`, a listing's `status`), so a holder
  shows the failure and its Retry (`refresh`), never an empty folder or a load that doesn't end. A file attached to a
  message from the browser lands in the workspace's uploads folder in that home, `~/.pi/p4/uploads/<workspace>/`,
  outside any project (`Files.attach({ name })`, version 5: the folder made when missing, the file named
  `<8 hex>-<name>` so two of one name never meet, its path and a single-use upload address answered; section 18, "The
  composer's parts").
- **Lists:** `thingsSourceOf(self, { workspace, callerKey, kind: MachineV1 })` (ERNDL-1427, planned) lists the things of
  every kind implementing the interface, `{ kind: SshHost }` one kind's; list filters take `kind` the same way (section
  14). The access rules are a list's usual ones; no global walk, no list per kind.
- **Make:** each kind's own `make` decides who may make one; "+ New" groups the kinds implementing an interface under
  it (section 18).

### Versioning: concrete chains, `accepts` per version, one direction

```ts
export const MachineV2 = evolveInterface(MachineV1, (e) =>
  e.state("status", MachineStatusV2).addState("info", MachineInfo).renameTick("work", "run"),
  { 1: { state: { status: (now: Static<typeof MachineStatusV2>) => now.kind } } });   // the step's accepts, by the version before

export const SshHostV2 = SshHost.evolve((e) => e.addState("label", str()), { implements: MachineV2 });
```

- **An interface's next version** is `evolveInterface(previous, edit, mappings, data?)`: Chord's own edits (state,
  method, event and tick edits; `name` stays), with the step's mappings in the shape of Chord's `accepts`, keyed by the
  version before (state, results and changed events map current to old, method arguments old to current). `data` gives
  the `for` and `atLeast` of new ticks (`InterfaceStepData`); a renamed or split tick keeps its `for`. A mapping's
  parameter is annotated (`now: Static<...>`): the step's mappings are type-checked against the edit's result.
- **A kind moves to the next interface version in its own `evolve`** (`{ implements: MachineV2 }`): the interface's
  steps are applied as Chord edits before the kind's own, in one version; a skipped version applies each step. A later
  interface member colliding with a kind member is refused (the kind renames its own first). A kind tick giving a
  renamed interface tick gives its new name at runtime (Chord's rewrite).
- **`thingServer` takes `accepts`:** the kind's own mappings over its merged contract. For each older kind version the
  things layer gives Chord one table: the interface's mappings for interface members changed since, composed step by
  step down to the version it implemented; the kind's own for its own members; and the kind's for what the interface
  left to its kinds (checked at load: a gap fails the load naming the member; the types leave the interface's members
  optional).
- **Removing an interface method is the one interface-specific case:** a step may supply a shared replacement itself
  (`{ 1: { methods: { ping: { call } } } }`); where its owner can't write one for every kind and leaves the removed
  method unmapped, each implementing kind supplies the replacement `call` for older holders in its `accepts`, checked
  at load.
- **Everything else is general versioning, the same as for any kind** (section 4): a version whose table refuses
  anything (`"refuse"`, a kind-only member's too) is refused to every holder of that version, which cuts off every
  consumer of the interface version it implemented unless an older bindable version implements the same one; older
  holders keep working through `accepts`; a kind's contract changes only with its version.
- **Choose an interface's ticks carefully before publishing:** renaming or splitting an interface tick in a later
  version means every kind tick that includes it should be updated by its author (or callers use the new tick name
  with `withTicks`). The types keep a kind tick's `gives` as declared; the runtime has Chord's exact rewrite.
- **A shared replacement reads only members later versions keep unchanged:** a step's replacement of a removed method
  (`call(args, ctx, current)`) is written against its step's version, but it gets the object's current members, and
  nothing maps them down for it. So for as long as it is served, later versions keep every member it reads as it was.
- **Served and known.** Known is this host's chain; served is what the server binds (`ThingKindsView`'s `served`).
  Selection intersects identities, never version numbers: a server rolled back to K4 while a worker knows K5 binds K4;
  the server's and the page's K5 built separately (different fingerprints) bind their shared K4; two copies of one wire
  shape with different audiences don't bind. An old consumer (Machine v1) of a new kind (on v2) binds an older served
  version through `accepts`; a new consumer of an old kind finds no version:
  `pi.things.interface-version`.
- **Reports.** At use: each holder reports `pi.things.interface-version` and `pi.things.interface-mismatch` once per
  registration of the kind (a reload of its plugin is told again); `pi.things.uninstalled` isn't reported (its things
  show unavailable where they are listed). At load, from what the layer has: as the owner or a kind registers, a kind
  implementing only an older version than the owner's newest ("`pi.ssh.host` implements pi.environments.machine v1; v2
  consumers can't use it: update the pi.ssh plugin"), and a kind whose implemented version the owner declares otherwise
  (that version with another fingerprint), which is not listed as implementing: `ThingKindsView`, the answers
  (`implements: ""`) and "+ New"'s group of the interface (it is not listed under it) say the same, following
  the owner's registration; its things are unavailable through the interface, direct holds and its own `make`
  unaffected. Each told once per pair of registrations.

### Errors

`thingAs` throws, and the page's binding (`pageBinding`) answers, a `PluginError` with details and a message naming the
party to update, a plugin by its declared name (its kind's or interface's name before the last dot), on the server and
the page alike:

```ts
throw new PluginError("pi.things.interface-version",
  "things: pi.ssh.host implements pi.environments.machine v1 on this server; " +
    "this code needs v2: update the pi.ssh plugin",
  { kind: "pi.ssh.host", has: [1], wants: 2, plugin: "pi.ssh" });
```

- `pi.things.not-on-this-host`: the kind's registration is missing on this host (its plugin's facet for
  this host not loaded or not written); the message names the plugin and the facet. Page and worker only.
- `pi.things.uninstalled`: the server's registry lacks the kind.
- `pi.things.interface-version`: no served version implements the requested interface version (a version
  the owner doesn't have either is this case too, never a mismatch).
- `pi.things.interface-mismatch`: the same version with another identity: a served version implements it
  with another fingerprint, or the installed owner declares it with another one.

### An uninstalled kind

Its things stay: their rows, ticks and the plugin's store data. Holders wait (`not_served`). Its things drop out of
interface lists (they can't be used) and stay as unavailable rows in plain lists, shown only to callers who may see
them. Who may see them is answered as while the kind was registered: at each registration the things store records
the kind's table (whom each tick is for, its `atLeast`, the ticks each gives, whether it overrides) beside its
summary's form, and answers the kind's things by that record while no plugin registers the kind, also across
restarts; a kind never registered on the store has no record, and its things are answered for nobody. A delete
meanwhile waits for the kind's `deleted` hook. Reinstalling restores everything. A plugin turned off
([ERNDL-1666 Turn any plugin off and on in Pi's Settings](https://linear.app/earendil/issue/ERNDL-1666), planned)
leaves its kinds as uninstalled ones; turning it on brings them back.

| Interface | Kinds | What each kind supplies |
|---|---|---|
| `pi.environments.machine` | `pi.environments.this-device`, `pi.ssh.host` (the ssh plugin), `pi.radius.machine` (the Radius plugin) | server: its `MachineHosts` connector; worker: its execution environment (`MachineEnvs`); page: title, icon, Settings, Make (none for a Radius machine: the sync makes them) ([ERNDL-1261 p4: environments reimplemented](https://linear.app/earendil/issue/ERNDL-1261)) |
| `pi.providers.model-provider` | one per pi-ai built-in provider (`pi.providers.<id>`, `BUILT_IN_MODEL_PROVIDERS`), `pi.radius.models` (the Radius plugin: Radius's models over the Pi's sign-in to Radius, section 15), a compatible endpoint (`pi.providers.compatible`, `CompatibleKind`: below) | server: its sign-in flow (`CredentialFlows`; none for Radius's models) and its models' definitions (`ModelDefinitions`); worker: the provider's request code (`ModelProviderCode`); page: the sign-in form as Make (none for Radius's models: the plugin makes them), Settings ([ERNDL-1260 p4: providers reimplemented](https://linear.app/earendil/issue/ERNDL-1260)) |
| `pi.secrets.vault` | `pi.secrets.file`, its one thing fixed in Pi | server: its built-in file key custody ([ERNDL-1282 p4: The vault](https://linear.app/earendil/issue/ERNDL-1282)) |

`VaultV1` identifies the built-in key-custodian role so Things can record `pi.secrets.file`; it is not
an extension mechanism in the MVP. Vault kind and backend registration are not public APIs. A future custodian must
preserve the single-vault and migration guarantees of [ERNDL-1521](https://linear.app/earendil/issue/ERNDL-1521), rather
than becoming eligible merely by implementing the interface.

**The model provider interface** (`pi.providers.model-provider`, `ModelProviderV5`, `/v1/providers`): `info` plain
(`ModelProviderInfo { providerType, providerName, method: "api_key" | "oauth", status: "signedIn" | "signInAgain",
catalog }`: `providerType` pi-ai's provider id, a `ProviderTypeId`; `catalog`, a `ModelCatalog`: `{ kind: "listed" }`, or
`{ kind: "failed", message, details }` while its models can't be listed (its provider's module won't load, say: its
words, and the error's own text as `details`), its `models` empty while so: a failure is told as data, never as a list that doesn't
answer, so a session's list never waits for it; the Settings parts show the words), and `models` plain, a list read
whole (`listOf(ModelInfo)`: the account's models as summaries, by name then id, `ModelRows`' order, the interface's
promise, which its kit checks; each change sent as the rows it changes, an unchanged model keeping its row, and nothing
drawn again for a reader of `info` alone, such as a status line); Use,
for agents, gives `authorize` (one request's `RequestAuth`, refreshed on the server when it expired, one refresh at a
time per model provider); Manage, for people, gives `signInAgain({ attempt })` (the caller's finished sign-in of the
kind's flow replaces the credential); Use at Viewer (agents use a login that comes down at any rung), Manage Admin's
(its maker is Admin of it). One kind per pi-ai built-in provider (`pi.providers.<id>`, `make: { atLeast: editor, for:
"people" }`, input `{ attempt }`, no ticks of its own; version 2 adds one plain member, `source`, `LoginSourceInfo`:
`{ kind: "stored" }`, or `{ kind: "env", variable, followed }` for a login whose API key follows environment variable
`variable` of the login shell, `followed` false while its changes are not picked up: the shell environment plugin's
last read failed, until a read succeeds, or its watch failed twice, until that plugin's object starts again, a reload or
the server's start; Settings show the login "not followed" meanwhile), made with the maker's own
finished sign-in (section 15). Version 3 adds a link to the Pi's Radius sign-in (`{ kind: "radius" }`, a make input
`{ source: "radius" }`); version 4 drops it again (version 3's holders are refused, a page holding version 3 reloads):
the Radius plugin's models are a kind of its own, `pi.radius.models` (section 15), and the providers plugin knows no
Radius; version 5 implements `ModelProviderV2`, version 6 `ModelProviderV3`, version 7 `ModelProviderV4`, version 8
`ModelProviderV5` (below). **Version 2 of the interface** takes
the models out of `info` into their own list
(`evolveInterface(ModelProviderV1, (e) => e.state("info", ModelProviderInfo).addState("models", listOf(ModelInfo)),
…)`): a kind born on version 1 keeps `implements: ModelProviderV1` in its first declaration and
moves on with `evolve(…, { implements: ModelProviderV2 })`; the step's mapping can't give version 1's `info.models` from
`info` alone, so a holder of a kind version implementing version 1 (a page loaded on version 1) sees no models until it
reloads. **Version 3 of the interface** (`ModelProviderV3`) adds `modelsRefreshedAt`, plain (`ModelsRefreshedAt`:
`{ kind: "none" }` for models without a live catalog, whose Settings part shows no row and no Refresh; `{ kind: "never"
}`, shown "Not yet"; `{ kind: "refreshed", at }`), and `refreshModels({})` under Manage (a refresh now, whatever the last
one's time; refused for models without a live catalog, and with its words when the refresh fails): version 2's holders
get neither. The built-in kinds implement it (version 6), as `pi.radius.models` (version 3: the gateway's list, `none`
while the Pi has no usable Radius sign-in, section 15) and the test kind `pi.test-model-provider.faux` (version 2,
`none`) do. **Version 4 of the interface** (`ModelProviderV4`) adds the
prompt cache settings, `promptCache`, plain (`PromptCache { retention: "short" | "long", warm }`, pi's defaults
`DEFAULT_PROMPT_CACHE` `{ retention: "short", warm: true }` until changed), and `setPromptCache({ retention?, warm? })`
under Manage (the fields given, the others kept; answers the settings committed): version 3's holders get neither.
**Version 5 of the interface** (`ModelProviderV5`) lets `authorize` name the model a request is for and the revision of
its definition (`authorize({ model?, revision? })`, both or neither; version 4's `{}` maps to itself): a kind whose
definitions depend on a configuration (the providers plugin's) answers only for the model and revision the request was
built from (another revision: `pi.providers.stale`; a model it no longer offers: `pi.providers.not-offered`; a
configured provider asked with neither, as a version 4 holder asks: `pi.providers.needs-model`, never paired with
another configuration's auth); a kind without one ignores both (`pi.radius.models` version 5, the test kind version 4).
A kind implements version 5 to be offered to agents: a session's worker, `SessionModels` and the model lists
(`ModelProviderModels`) hold version 5, so a kind that stops at an older one is refused there (`interface_version`,
reported once per holder and registration) and its models are listed nowhere, until its plugin moves it on with
`evolve(…, { implements: ModelProviderV5 })`; a new kind is born on version 5 (`implements: ModelProviderV5`), with no
older history.
**The built-in kinds' version 8** implements version 5 and is configurable: a configuration is pi's `models.json`
provider entry less its key (connection `baseUrl`, `api`, `compat`, `authHeader`; custom `models`; `modelOverrides` by
model) plus headers, one per thing, checked whole on every write (`checkConfig`: pi's provider schema, a Radius
address never overridable, a custom model's API its provider's own or one a compatible endpoint speaks, model headers
plain). Two ticks, both Admin's: **Configure** (for all: its maker, owners, an agent a person gave Admin) gives
`config` (`ProviderConfigView`: the connection, `headers` as `HeaderShown`, an owner's value without its text, the
custom models and overrides, `problems` of a stored configuration that no longer fits pi-ai's schema, `revision`),
`model({ model })` (`ModelView`: effective and catalog values) and the setters `setConnection`, `setHeader` (plain
values only), `setModel`, `setOverride` (`null` per field removes it) and `replaceConfig({ config, revision })`, each
answering the committed view under a new revision; **Sign in** (people) gives `signInAt({ attempt, revision })`, a
sign-in for the route the configuration at `revision` gives. A provider whose key or a header is an owner's value
(`"$NAME"`/`"!command"`), or whose key follows a variable, takes configuration changes from owners only
(`pi.providers.owners-only`). `source` (`LoginSourceInfo`) adds `{ kind: "config-value", where, variables, command }`
(an owner's key value: the variables it reads and whether it runs a command, never its text) and `{ kind: "none" }`
(a route change cleared the stored credential: sign in again); versions 2 to 7 show both as `stored`. `problem`
(`RequestProblem`, plain) says what the last request met resolving its key or a header (a variable missing, a command
failed, the login shell not read now), while the configuration it met is the current one. `status` is `signInAgain`
also for a stored credential signed in for another route. The make's `attempt` is optional only for a provider kept
from a file (ERNDL-1422, planned). Its models are its account's catalog composed with the configuration in pi's order
(the account's `ProviderSetup`, `compose.ts`): an untouched model keeps its catalog definition, and each composed
model has a revision a request binds to.
**The compatible kind** (`CompatibleKind`, `pi.providers.compatible`, version 1, on `ModelProviderV5`) is a model
provider for any server speaking one of `COMPATIBLE_APIS` (`openai-completions`, `openai-responses`,
`anthropic-messages`, `google-generative-ai`, `mistral-conversations`) at an address: a local Ollama or vLLM, a
company gateway. It has the built-in kinds' version 8 members and ticks; its models are its configuration's alone (no
catalog: `modelsRefreshedAt` `none`, `refreshModels` refused), its `info.providerName` "Compatible endpoint" (its address
only in `config`, Configure's), its `providerType` `COMPATIBLE_TYPE` (no pi-ai provider has that id). A person makes one
with `{ connection: { api, baseUrl }, attempt }` (an http(s) address; the sign-in of its own flow, one method, a typed
key, which a local server takes whatever it is) and adds its models in Settings: until then it offers none, and a model
that inherits the connection keeps the key (no route change). Its key is plain key auth (no refresh); its requests go
through pi-ai's lazy request code of the model's API (`/v1/worker`'s `openAICompletionsApi`, `openAIResponsesApi`,
`anthropicMessagesApi`, `googleGenerativeAIApi`, `mistralConversationsApi`), as does a built-in kind's custom model on
one of those APIs its provider doesn't stream. `signInAgain` signs in for the configuration's address now.
`retention` (`PromptCacheRetention`) is the pi-ai retention tier the agents' requests ask for, `short` or `long`; how
long each lasts is the model's (pi-ai's `model.promptCache`, seconds per tier); what a request asking for it sends is
pi-ai's, per API, also on a model without that tier. A request that asks for its own (a compaction's `none`) keeps it. `warm` has a session's worker keep a conversation's
entry warm (below). The built-in kinds keep the settings on their store's row (version 7), `pi.radius.models` (version
4) and the test kind (version 3) as a thing value; `setPromptCache(value, change, ctx)` (`/v1/server/providers`)
applies a change to a kind's thing value. Which tiers a provider's models have is read on the server, never named by
provider: `ModelProviderPromptCache { provider }` (`/v1/providers`, any signed-in person) has `tiers`, each
`PromptCacheTier { retention, seconds }` its models offer, once, read from each listed model's definition through its
kind's `ModelDefinitions` entry (whatever the kind) and again at each change of its models or their refresh time
(a refresh may change their tiers alone); none while no model has
tiers, while they are read, and while a definition can't be read (reported). Its own object, so the model lists'
holders never read definitions. Any kind's Settings part shows the settings with `PromptCacheSettings { provider,
promptCache, set }` (`/v1/web/providers`), which holds those tiers and shows nothing without one: a heading, "Cache
retention  Short (5 minutes) ›" (each tier named as pi-ai names it, with the lifetimes its models give it) and the
"Keep cache warm" switch, changed at once with Manage; the built-in kinds' part and Radius's render it. A built-in kind's live catalog is its pi-ai provider's
(`ProviderCatalog { providerType }`, the providers plugin's own, `plugins/providers/provider-catalog.ts`, shared by
every account of the provider): pi-ai's shipped models with pi.dev's catalog of the provider over them
(`/api/models/providers/<id>` at `ServerRuntime.modelCatalogOrigin`, `?types=` and pi-ai's `?pi-version=`), used only
when it is newer than the shipped models (its `Last-Modified` after pi-ai's `getBuiltinModelDataGeneratedAt()`), saved
in `<cacheDir>/models/<providerType>.json` (pi-ai's `ModelsStoreEntry`; written by rename, the server the only writer;
an unreadable file counts as missing) and read from there when the object activates. It is checked once its last
refresh is older than 4 h, then every 4 h while held (nothing refreshes a provider nobody holds), and at once by a
Refresh: a new catalog (an empty list is one with no models), or its absence (404, 501), replaces the models at once;
the time moves once the file holds the answer; a failed check (an error, a body that is no list or a non-empty list
with no usable model, pi.dev not reached, a file not written) keeps the file and the time and is tried again after a
quarter of an hour while there is no catalog at all, else after 4 h, a background one reported. Models p4 can't use (no
id, no summary: `ModelInfo`'s fields) are left out of pi.dev's answer and of the file, each id listed once. A provider
that cuts an account's models (`filterModels`, Copilot's) cuts them from the live catalog at sign-in and at a token's
rotation. Radius's provider has no pi.dev catalog (its gateway lists its models); with `modelCatalogOrigin` `null` no
pi.dev catalog is fetched or refreshed, the models are the shipped ones and the saved catalog (a login's own list
below is fetched still). An OpenRouter or Radius login has a catalog of its
own (`plugins/providers/account-catalog.ts`, on its account), saved in the store's table `account-catalogs` (one row
per login: the secret it was fetched with and an `AccountCatalog`; never read with the login's row, which a request's
auth reads) and shown instead of its provider's once it has one: OpenRouter's is its key's list (`/models/user`
through pi-ai's `personalizeOpenRouterCatalog`, at the request auth's `baseUrl` or OpenRouter's own) over the
provider's live catalog, Radius's its gateway's (`/v1/config`, a fresh pi-ai Radius provider's `refreshModels`; one of
another gateway is not shown). It belongs to the secret the login selects: saved only while the login still selects
the one it was fetched with, and shown only while it does, so after a sign-in again or a followed variable's new key
the login has none and fetches at once (a row left behind goes as the store opens, and with its login); a rotation
keeps it. Fetched while the account is held: at once without one, 4 h after
its last check, at once when OpenRouter's catalog is another than the one it was built from (`catalogAt`,
`ProviderCatalog.catalogAt`), and by a Refresh (OpenRouter: pi.dev's catalog first, then the key's list whatever pi.dev
answered); paused while the login must sign in again (its list kept and shown, `modelsRefreshedAt` `none`, Refresh
refused; until its own list was fetched once, `modelsRefreshedAt` is `never`, its provider's catalog shown meanwhile).
The credential comes through the store's `authorize`; a fetch's request has up to 30 s from its credential on
(OpenRouter's `/models/user` pi-ai's own 15 s), its save not included; a Refresh's steps run under the account's life,
not its caller's; a failed one keeps the list and is tried again after a quarter of an hour while the row selects the
same secret (one under a secret no longer selected is no failure); models p4 can't use are left out
(`usableModels`), a non-empty list with none usable is a failed fetch. Server code hands a finished sign-in with a source (`CredentialSignIns.hold({ flow,
credential, source })`, `LoginSource`: `stored` or `{ kind: "env", variable }`, a variable never empty (the store's column for a key used as stored): the login
import's keys from a variable of the login shell); a sign-in again makes it `stored`. A sign-in is selected only over
the key source it read before it was saved (a sign-in or an owner's key value that landed meanwhile refuses it,
`pi.providers.changed-meanwhile`), and only for the route the provider's configuration gives then (its address and
API, `signedFor`): a change of the route clears the stored credential, so it never goes to another destination. Besides
Secrets, a provider's key can be an owner's key value, `"$NAME"` or `"!command"` as pi's `models.json` writes it, kept
as its text and resolved per request on the server (a command run once per request with the server's environment in
the server user's home folder, 10 s at most; a variable read from the login shell), every wait of one request within
15 s; what failed is the provider's problem until its inputs change or a request works, never a cooldown of its login
(ERNDL-1422; the configuration's setters on the kinds and the request bound to a model's definition are planned). The
providers plugin follows the variables of its logins, owners' key values and header values itself, from each login's commit on (a login removed or signed in again stops it when it was
the variable's last), through the shell environment plugin (`ShellEnv`, `ShellVariableFollowers`,
`/v1/server/shell-env`), which reads the login shell (`$SHELL -l -i -c`, Windows' registry) and reads again when a
startup file it traced changes (it tells its followers when a read fails and when values can be trusted again, never
handing a follower added meanwhile an older value; it runs programs through its one runner, `runProgram(file, args, {
env, cwd, timeoutMs, maxBytes, signal?, texts })`, exported for other server code that reads what a program prints: the
program's input closed, both outputs bounded, its own process group killed at the deadline or the signal, rejecting
with the caller's texts only): every login following a variable that holds another key takes its new value as a new
secret, selected only while the login still selects the one it compared, so a sign-in again meanwhile keeps its own (a
new secret, unlike a rotation: the login's own model list, if it has one, is fetched again with the new key); one whose
stored key can't be read (a restored Pi's) takes it the same way and works again; a value that failed for a login (the vault) is tried again;
keys are compared on the server, never logged. On a session's
worker the providers plugin's one interface-wide part gives a provider per held model provider with Use whose kind has request
code, registered under the thing's id (two model providers of one pi-ai provider are two providers; a `ModelChoice`'s
`provider` names the thing), holding only the models in use, each fetched as its definition (`SessionModels.definition`,
section 14) and given to the provider before the harness configures a conversation with it; the
`pi__providers__model_provider` namespace's `models` tool; and `ready` (the session's models complete and the models in
use defined). The part holds the interface at version 4: each request asks for its thing's `promptCache.retention`, and
prompt cache warming (`plugins/providers/cache-warming.ts`, its policy pi-ai's) is the part's Durable hooks. A response
(`afterResponse`) of a provider whose `promptCache.warm` is on starts its conversation's run, unless a refresh would not
pay off even while the conversation's run goes on (pi-ai's `evaluateCacheWarming`, streaming); the conversation's next
request (`beforeRequest`, after Durable marked it in `pi.live`) and its compaction (`beforeCompact`, before its summary,
a request of the same model) end it, aborting a refresh in flight. A refresh sends the conversation's last request
again with a one-token cap through `Models` (the thing's `authorize` at that moment), at pi-ai's delay after the entry
was written (the request's send, then each answered refresh's), never past the entry's safe deadline (half the margin
pi-ai leaves before its end, for a late timer), while no request or compaction of the conversation is under way, its
model is the request's and its context starts with the request's messages (compared whole), its run is under way or it
is a top-level conversation's, at most an hour after the request (half an hour once its run settled), and it pays off;
these are checked after the reads, right before the send. After the request's auth, right before its request code
sends it, the held provider also rechecks the run, the deadlines and the current model definition (its lifetime the
entry's, still replayable, and the refresh still wanted by its prices in the run's phase); a refresh that fails that is
not sent and ends its run. A run ends at the earlier of its entry's end and its
phase's limit whatever is under way then (a refresh in flight aborted, the worker let go); a refresh that fails ends it
(no retry after the entry may have expired). What a refresh answered is added to the conversation's usage (Durable's
`recordUsage`), errors, aborts and late answers too, in the harness it started in while that is the session's. When
the run that answered ends (Durable's `onRunEnd`: answered, aborted, failed or reset alike, reported before any hook of
the conversation's next run, also one a queued input started in the same commit), a conversation that isn't top-level
(a subagent's) stops warming, nobody answers it; a top-level one goes idle for good (a later run ends it at its first request), stopping at once when its next refresh
would come past the half hour after its request. An armed run keeps the worker alive (`WorkerBusy`). Turning "Keep
cache warm" off, Use taken back, and the harness closing end the runs they concern at once. Nothing of it is durable: a
reload or the worker's stop ends every run; the next response starts warming again.

**A kind's own credential and models.** A kind keeping its own pi-ai credential refreshes it as the built-in kinds do:
`authorizeStored(stored, pi, row, ctx)` (`/v1/server/providers`; `pi` the pi-ai provider) gives one request's auth from
a credential in Secrets that a row of its owner's store selects (`StoredCredential`), refreshed under that row's lease,
so a refresh token a provider rotated is never sent twice, also across the owner's reloads. The owner gives one
transactional step on its row (`CredentialRow.step`) and `settleLater` (its object's `settle` member, which runs
`settleStored`); the rules live in the providers plugin: a change (`CredentialChange`) counts only while the row still
selects the token it was made for. `modelInfo` and `modelDefinition` make pi-ai's models a kind's summaries and
definitions; a kind gives its `models` list over an ordered member of its own, `ModelRows` (by name, then id), which
`modelRows(self, models)` implements over its models as they change (each change told as the rows it changes): `const
Rows = acmePlugin.local("model-rows", { version: 1, params: {}, members: { rows: ModelRows } })`, served as `{ rows:
modelRows(self, models) }`, and the kind's `models: self.list("models", self.get(Rows, {}).rows).value` (Chord reads an
ordered member only through a reference). A kind's Settings part shows its models with `ModelsRow { models, providerName }` (`/v1/web/providers`,
"Models 16 ›" opening the list in a sheet), and when they were last refreshed with `ModelsRefreshedRow { refreshedAt,
refresh? }` ("Models last refreshed" with Refresh for Manage, `refresh` its `run` and `pending`; nothing for `none`;
the part runs the refresh in an action of its own and shows its failure where it says). `usableModels(models, source)`
(`/v1/server/providers`) is the check a catalog's models pass (each one p4 can use, each id once). `AccountCatalog`
(`/v1/server/providers`) is the stored shape of a login's catalog (`{ models, checkedAt, catalogAt?, source? }`,
`checkedAt` p4's clock at the save, 0 for never), p4's own: an adapter copies pi-ai's `ModelsStoreEntry` into it field
by field.
`CheckSchedule` (`/v1/server/providers`) is a background check's timer: `dueAt(at)`, `dueIn(ms)`, `pause()`,
`resume()` and `run(check, ctx)`, the loop that runs `check` whenever it is due and not paused, woken when either
changes, until `ctx` ends; its owner keeps when a check is due, what it does and that one runs at a time (pi.dev's
catalogs, a login's own catalog and Radius's models use it). `redactedAnswer(text, key)` (`/v1/server/providers`) is
a provider's answer as a log or an error may show it: without the key (whole) and without the value of any `Bearer …`
or `authorization` field it echoed, also one cut off inside the key; a bare key echoed elsewhere and cut off by pi-ai's
truncation is not caught. The Radius plugin's credential and `RadiusModels` use them (section 15).

**External sign-ins** (`pi.auth`). MCP, Providers and Radius contribute flows and own their grants. Auth keeps pending
attempts and unadopted credentials in memory; it does not make Things or grant access to Pi. A kind's sign-in is its
flow in `CredentialFlows` (`/v1/server/auth`; named as the kind, `flowOf`): `{ flow, methods, failures?,
run(interaction, { method, thing, browserOrigin?, target? }, ctx) }`, its methods each with a label (a browser login, a device
code, an API key), `run` asking and telling the person through `interaction` (pi-ai's prompts and events: a question, a
secret, an address to open, a device code, progress) and answering the credential. A flow over a pi-ai provider's own
login is `piAiFlow(flow, { oauth?, apiKey?, deviceCode? }, load)` (`/v1/server/providers`: the labels of the methods it
offers, OAuth first, the provider loaded when a sign-in starts, pi-ai's failures), each model provider kind's and the
Pi's Radius sign-in's (the page's form and the `radius-login` command run the same flow). `thing` is the thing this
attempt signs in for (an MCP server's sign-in, its OAuth at the server's address), else `null`. A page starts a sign-in
one way, over its link: one for no thing through `CredentialSignIn.start({ flow, method, way? })` (a person only), one for a
thing through the thing, whose kind's server code starts it behind the thing's own tick (`CredentialSignIns.start({
flow, method, thing, target? })`: the MCP server's `startSignIn`, Edit), so a flow checks no person. `target` is what
inside the thing the sign-in is for, as that server code chose it: its `key` (the attempt's `target`; the thing's form
resumes only an attempt of its own, `SignInForThing.target`) and its `value`, JSON Auth never reads, which `run` gets
(an MCP files thing's server: its key, and its alias, address and machine); the flow carries the value back in its
credential, and whoever adopts it checks it there. Either passes the origin
Chord admitted the page's link from (the call's `ctx.admittedOrigin`: `http://127.0.0.1:<port>` or
`http://localhost:<port>` on Pi's machine, `https://<host>` for an allowed host, a relay's verified origin) as the
attempt's `browserOrigin`, never an origin from the page's input; an attempt no page started has none. An attempt is
adopted with the flow and thing it must be (`adopt({ attempt, flow, thing })`: another is refused and left in place).
The attempt makes nothing: whoever adopts it checks (a make's Make, a tick). A flow its plugin replaced or removed (a
reload) interrupts its running attempt and drops its unadopted result. Another plugin's page shows the sign-in with
`SignInForm` (`/v1/web/auth`; `methods` narrows the methods it offers, the Pi's Radius connection's OAuth only; `label`
and `press` its press: a button, the methods as choice rows above it, or a row among rows with its `Icon`, a Settings
part's sign-in in place, whose press with several methods shows them, each starting its own; `forThing` starts it
through the thing). Nothing starts until the person presses Sign in: the press starts the attempt and, for a method whose sign-in starts at the provider's page
(`CredentialMethod.browser`), opens that page in a new tab (a blank tab opened in the click, pointed at the address when
it comes, closed when the flow shows anything else first; the address's link row stays for a browser that refuses the
tab). The flow's choice of way (pi-ai's `select` prompt, its `default` a browser login over a headless one) is answered on
the server as the flow asks it, by the start's `way` (`SignInWay`: `default`, the choice's default, also when left out;
`option`, that option where the choice offers it; `ask`, shown to the person), so no page answers it however many show
the attempt; the attempt's `chose` says how it was answered (the option, the default, the other options), wherever. Once the sign-in waits in the browser, the form asks whether this browser comes back
to the address the flow waits on (the redirect address its pasted-code question gives as placeholder;
`plugins/auth/browser-return.ts`, the redirect catcher's rule): an address on the page's own origin, or a loopback one
(`localhost`, `127.0.0.1`) from a page on a loopback origin, the browser being on Pi's machine. Where it does, the
return finishes the sign-in in one step ("Waiting for you to sign in…"). Where it can't (a loopback-only flow,
Anthropic's among them, on a phone or another computer reaching Pi's public address: the browser lands on its own
`localhost`, a page that can't load), pasting that page's address is step 2 from the start, saying which page to copy it
from, with Sign in. What is pasted for an address (the address, its query, `code#state`, a bare code) goes to the flow
as that address, which checks its state. "Doesn't work?" unfolds in place, under the steps: the address the browser ended on, pasted (where
it isn't a step already), and the choice's other way in the person's words ("Use a code on another device", "Paste a
code instead": the attempt started again on it, its pasted code then asked in place). The form starts with one way: its
default after the press, the way asked for after "Doesn't work?", and after a failure what the failure allows: Try
again repeats the ended attempt's `chose` where the same way may work again (an old or wrong paste, time running out),
Sign in another way beside it, which, as Try again after any other failure, asks the person the way.
The first in plugin order wins a flow, so a plugin adds its own or stands in for a built-in kind's (a test's scripted
flow, `test/plugins/flows-probe`). A flow that throws ends the attempt; its `failures` says whose words the error's text
is. `"own"` (the MCP server's): written for the person, it is the person's message as it is ("Signing in failed." when
it has none). `"pi-ai"`, the default (the model providers' flows): pi-ai's login's, written for a terminal and possibly
holding what a provider's server answered (a token endpoint's body may hold tokens), so Auth's server passes on only
what its table of pi-ai's failures keeps (`plugins/auth/pi-ai-texts.ts`: pi-ai's words and at most a status or an OAuth
error code; every failure pi-ai's OAuth flows make pinned to a rule by its test), and a failure no rule takes (a
request's, a parser's, a text of pi-ai's no rule has yet) as "Signing in to <provider> failed." with at most its HTTP
status. The default fails closed: a flow that doesn't say loses its wording, never leaks a provider's answer. Auth's
server says each of a flow's texts as it tells the attempt (`Said`): pi-ai's questions, choices, notes and failures as
Auth's messages in the person's words (`known`, a key the page renders with the provider's name it has), a note that
only repeats a step not told, any other flow's words as it wrote them (`theirs`); an ended attempt carries its
`failure`: what it says, pi-ai's kept text below it, and what Try again does. No English of pi-ai's reaches the page.

`saveSignInCredential` (`/v1/server/auth`) takes a finished attempt and writes a candidate credential through Secrets.
The consumer must first authorize the destination. For Connect before Make, keep the attempt ID and call the helper
from the authorized `making` hook with the Thing ID it receives. Secrets accepts that pending make, not a destination
that doesn't exist yet. Calling earlier can spend the attempt without saving it.

The caller names the person, expected flow, and whether the attempt was unbound (a model provider Make or Manage) or
bound to the destination Thing (managed MCP's Edit). A mismatch writes nothing and leaves the attempt alone. A trusted
server callback prepares the JSON to vault and the non-secret facts needed for selection. The helper returns the opaque
token, those facts, and the held login source, not the plaintext. Once taken, the attempt is spent even if the write
fails. The consumer still checks its own rules when committing the selection (for example, MCP's address must still
match), cleans up unselected tokens, and handles refresh. A failed call is not always a refused selection: the writer
reconciles interrupted writes against the token it actually selected.

`OAuthReturnReceiver` (`/v1/server/auth`) holds pending browser returns for the server. It matches a reply by state
and exact return origin and path, and delivers it once. Auth serves the one callback route (`OAUTH_CALLBACK_PATH`,
`GET /x/pi.auth/callback`) that delivers them; a flow returning the browser to Pi names that route on its attempt's
`browserOrigin`, expects the return, exchanges the code, and its consumer checks who can keep the resulting credential.
No return is saved across reload.

**The redirect catcher.** An attempt that knows the page's origin (`browserOrigin`) gives its flow pi-ai's optional
`catchRedirect` on the login interaction (`CredentialInteraction`; pi-ai's `AuthRedirectRequest`, `AuthRedirect` and
`AuthRedirectAccepts`, re-exported by `/v1`), so pi-ai's browser flows return the browser to Pi itself instead of
listening on a loopback port of their own. Its address is Auth's callback on that origin (`GET /x/pi.auth/callback`); it
catches only where the provider accepts that address: a `loopback` flow on a loopback `http:` origin with an explicit
port (`localhost`, `127.0.0.1`: every page of a Pi a browser signs in from on this machine) and that path when the flow
names one, an `any` flow there or on an `https:` origin, an `exact` address never (it is the flow's own; a desktop app's
catcher is planned, [ERNDL-1689 OAuth redirects back to a remote Pi](https://linear.app/earendil/issue/ERNDL-1689)), and
a flow sending no `state` never (the return is routed by it); else it answers undefined and the flow listens itself,
pasting the address working either way. The callback is public (another site's navigation, never signed in) and answers
a static page, no links, `no-store`, saying Pi received the reply (not that it signed in: the flow's exchange is still
ahead and may fail) or that it couldn't finish: it hands the matching return (`OAuthReturnReceiver`, by state, origin
and path) to its still-running attempt once, as the address the browser reached; a denial ends the attempt; the flow's
abort, the attempt's end or a reload of Auth closes it.

**MCP OAuth in Settings.** The page starts it through the MCP server Thing's Edit method (`startSignIn`), which passes
the origin Chord admitted the page's link from as the attempt's `browserOrigin`. On an `https:` origin the flow uses
Auth's callback there as its return address for dynamic client registration and authorization (it can't run pi-ai's
catcher: its state is made after the address). The return needs no Pi sign-in: Auth delivers it only to the matching
pending attempt. The flow exchanges the code with PKCE; the Settings tab adopts the result through Edit. A relay still
applies its own access rules before forwarding. The HTTP page uses a local return address, and an HTTPS page can choose
one if a provider refuses HTTPS registration. Pasting the return address works with either method.

Workspaces are no interface: they are workspace kinds (section 8).

---

## 8. Workspaces and their workspace kinds

Every workspace has one contract, `Workspace`, implemented by the things layer, with the same workspace ticks. A
session, a project and the coding app differ only in their **workspace kind** (`<plugin>Plugin.workspace`, below): data,
hooks and a look, no contract of its own. A reference is `self.get(Workspace, { workspace })`, not the `{ workspace,
thing }` form of a thing's kind. Workspaces are not things: they live in `pi.things.workspaces` (section
23), never in `pi.things.things`, and their kinds are no thing kinds (things-decisions 185).

### Who is let in, and what the ticks give

Roles decide (section 11): a party with a rung at a workspace is present there and below, and the
`Workspace` contract's ticks name the lowest rung that has them, the same table for every workspace kind (a workspace
kind declares no ticks and no rungs). They hold below: Editor at P makes, moves,
removes and renames in every session below P.

| Tick | Rung | Gives (on `Workspace`) |
|---|---|---|
| **Present** (`present`) | Viewer | `makes` and `activity`, through the internal tick `present`, granted to everyone present (things-decisions 173); `info` and `children` are plain members, an inert holder's too ("Inert ancestors", below) |
| **Request** (`request`) | Participant | `requestThing` (section 13; the tick comes with its methods: [ERNDL-1280 Inbox: requests](https://linear.app/earendil/issue/ERNDL-1280), planned) |
| **Make** (`make`) | each kind's `make` | `makeThing`, `makeWorkspace`, through the contract's internal tick `make`, granted while `makes` offers anything (things-decisions 173): each kind's `make` decides who may make it (Editor for most built-ins; a forum thread's Participant) |
| **Move** (`move`) | Editor | `removeThing({ thing })` (a thing living here: removing deletes it), `moveThing` (below), and for a workspace right below `removeWorkspace({ workspace })` (removes it with its subtree), `archiveWorkspace({ workspace, archived })` (archives it with its subtree, or restores one: below), and `moveWorkspace({ workspace, to })` (moves it with its subtree, Move here and at `to`; what it would take first: `MovePreview`; "Moving a workspace", below). There is no linking: every thing lives in one place |
| **Rename** (`rename`) | Editor | `setName({ name })` and `setOpensWith({ opensWith })` of the workspace itself (its "Opens with": a view, or an app, holding below), `renameThing({ thing, name })` and `setView({ thing, view })` (a thing's "Opens with") for things living here |
| **Hide** (`hide`) | `{ people: editor, agents: admin }` (a session's own agents don't hide what comes down to it) | `hideThing({ thing, shown })` for things from above (one that doesn't come down here from the workspace above, living here, gone or of another place, is refused with one message, `fromAboveOnly`): hiding (`shown: false`) a thing of an `override` kind hides every one of its kind from above there and below, but one shown there by its own switch (none falls back to one further up; things-decisions 235), showing one brings it back (in a quiet place, or one hidden with its kind: among the override things shown there the nearest applies); `setShowsThings` (the default for things from above: shown, or all hidden, override kinds' too, until switched; Settings' "Inherit things" switch); hidden rows in lists |
| **Share** (`share`) | Admin | `roles` (the plugin roles offered here, below), `setRole`, `unsetRole`, `setPrivate`, `invite` (what a link would give, per thing: `InvitePreview`, section 10), `revokeInvite`, `makeGroup`, `removeGroup` (section 10); the picker (`usePicker`, section 14) |

- **`info`, `children`, `makes` and `activity`** are for everyone present. `info` (`WorkspaceInfo`) is tagged by
  `present`: present, `{ present: true, workspace, name, kind, parent, opensWith, private, showsThings }` (`kind`: its
  workspace kind; `parent` the parent's id, `null` for Pi, named through its own hold; `opensWith` the view or app it
  opens with, `null`: none; `private` whether rows from above stop here; `showsThings` whether things from above show
  here by default), live from the same hold (a rename, a move); inert, `{ present: false, workspace, name, kind, parent,
  opensWith }` ("Inert ancestors", below). `activity` (`WorkspaceActivity`, `{ touchedAt, attention, summary }`) is its
  row's facts (section 14), live, apart from `info` and followed only while followed (`whileFollowed`): a session's turn
  changes them, so a reader of its name never renders for them, and only what draws them reads them (the session
  header's status mark: `useWorkspace(session, ["activity"])`); an inert holder has none. `children` is the workspaces
  right below the caller is present in or on their way through, whole and live (`ChildRow`, section 14), followed only
  while followed: a hold reading it (`useWorkspace(node, ["children"])`, section 5) or a watch is expanding the node, so
  which nodes are open is page state, and a level nobody follows costs nothing. `useWorkspace(PI_WORKSPACE, read)` holds
  Pi (`Workspace { workspace: "" }`, whatever Pi's id): a page's topmost places are Pi's children.
  `useWorkspace(undefined, read)` holds nothing (a place that may not exist, as a row's place above), never Pi.
- **`roles`** (given by `share`) are the plugin roles Share's "More roles" offers here: those the kinds of every thing
  living here or coming down name in a tick (hidden ones too, whoever reads: one answer per workspace), for people and
  for a session's agents apart (`{ people, agents }`, each a list of `{ name, label }` by name, each role once), live as
  a thing is made, moved, removed or hidden here or above and as a kind is installed or uninstalled; `setRole` checks
  `extras` against the same answer (section 11). A thing's Share offers its own kind's roles (its `KindView`).
- **Renaming is the workspace's own:** Rename at W renames W (`ws.setName`: a method can't share its tick's name,
  things-decisions 173), so an Editor of a session renames it; Move on the parent removes, archives and moves it.
- **Removing is deleting**: `removeThing({ thing })` on the `Workspace` where the thing lives
  deletes it (its kind's `deleted` runs, section 22); a thing from above is hidden here instead (Hide), never removed.
  A fixed thing is never removed (`fixedStays`).
- **Moving is one commit:** `moveThing({ thing, from })`, on the destination's `Workspace`, given by its Move tick,
  moves the thing from `from`, where it lives, to here. The commit checks Move at both ends, the caller let in on the
  thing at `from`, the thing not hidden on the way, not fixed, one per workspace for an `override` kind, none of an
  `appliesOnlyBelow` kind into a workspace that holds no workspaces (`appliesOnlyBelow`, section 3), and no row on it
  naming a group a workspace manages outside whose subtree it would go (`groupOutsideSubtree`, section 10); no `deleted`
  hook runs; a refusal leaves it where it was. The mover must be let in on the thing: a thing they manage but aren't let
  in on (a bare row, section 14) can be deleted, hidden or shared, never moved, else a None row on it is undone by
  moving it to a place where they are Admin (an Admin row anywhere on its walk passes None). On the page, `MoveDialog {
  moving: "thing", from, thing, name }` picks the destination level by level (any workspace with Move there, a session
  too, but where it lives now) and calls it; the thing's Settings and the rail's Move to open it, and a page showing the
  thing follows it to its new path.
- **Moving a workspace** is its own method, `moveWorkspace` on the parent ("Moving a workspace", below).
- **Method names differ from tick names** (section 3, "Names are unique"): the Move, Hide and Rename ticks are `move`,
  `hide`, `rename`; the methods they give are `removeThing`, `moveThing`, `hideThing`, `renameThing` for things, a
  workspace's own `setName` and `setOpensWith`, and for a workspace right below `removeWorkspace`, `archiveWorkspace`
  and `moveWorkspace`; `make` and `request` give `makeThing`, `makeWorkspace` and `requestThing`.
- **Hidden rows** show only to Hide holders there, in every list.
- **Things come down** unless hidden; people come down unless the place is Private or a None row removes them
  (section 11). Below, a workspace adds its own things and rows; things from above only get fewer.

**Hidden names.** Problem: saying where something is can leak a name. Example: Kim, a guest in one session, sees an
agent named after a session she isn't in, "Acme acquisition", and learns a deal exists. Rule: the names a reader sees
are those of the workspaces on their own paths (present there, or inert on their way to where they are, below): crumbs,
inert levels and a thing's "from" (a thing listed at a workspace comes from it or an ancestor, on the reader's own path)
name them; nothing names a workspace off those paths, and a row says where it comes from only by an id the page names
through its own hold or `useTargetNames` (section 14, "Names by id": the same admission). Agents: a session's agent
shows by the session's name only to people present in that session, else as "an agent". This guide calls it the
**hidden-names rule**. It hides names, not ids: an address carries the id of every workspace above its
target, the whole path from Pi, and `Locate`'s path rows and an app's path rows name its inert rows
(things-decisions 207).

### Inert ancestors

Problem: Kim, a guest of Deploy fix (Pi › Team › webshop › Deploy fix), needs crumbs and a tree that lead there, but she
is present in none of the workspaces above it. Rule: a workspace on a path from Pi to somewhere the reader is present,
where they aren't present themselves, is held **inert**: the `Workspace` admission grants it no tick, so the reference
has the inert `info` (`{ present: false, workspace, name, kind, parent, opensWith }`), no `activity`, and `children`
limited to the workspaces that lead toward the reader's presence (each a `ChildRow` with `presence: { kind: "inert" }`,
or her present Deploy fix with its facts), and nothing else: no `makes`, no method, no thing lists (`useThings(team)` is
denied).

```ts
// Kim, a guest of Deploy fix (Pi › Team › webshop › Deploy fix)
useWorkspace(PI_WORKSPACE, ["info", "children"]) // Pi, inert: info { present: false, workspace: pi, name: "Root",
                                               //   kind: "pi.things.pi", parent: null }
                                               //   children: [{ workspace: team, name: "Team", presence: { kind: "inert" } }]
useWorkspace(webshop, ["children"])   // inert: children [{ workspace: deployFix, name: "Deploy fix", presence: { kind: "present" } }]
useWorkspace(deployFix, ["info", "makes", "children"]) // present: full info, makes, children
```

- **What decides it:** per reader (a person or a session's agent), the World keeps the workspaces on their paths to
  presence: every workspace at or above one where a role row of their parties (the person, their groups; a session's
  agents) makes them present, O(rows × depth) to build, kept live through the commit's apply as presence changes (a
  role set or unset, a group membership, a workspace made private, removed or moved). A
  hold of a workspace on that set where the reader isn't present is admitted inert; one that leaves it is denied in that
  commit (Kim's row in Deploy fix unset: her holds of webshop, Team and Pi are denied unless another presence keeps them
  on a path), and a workspace off every path is refused as a missing one is (no existence oracle).
- **An inert target opens nothing:** a page addressed at an inert workspace shows it not available (no view, no app);
  an inert ancestor's Opens with still picks the app for a present target below it (section 21).
- **An owner is present wherever a workspace exists:** Admin of Pi, passing every Private place; nothing is inert for
  them.

### `makes` and `make`

```ts
type Makes = readonly string[];   // the names of the thing kinds and workspace kinds the caller may make here

/** Whether `makes` offers Kind (a thing kind or a workspace kind). */
function mayMake(makes: Makes, Kind: { readonly name: string }): boolean;
```

`makes` is what the caller may make here: every installed thing kind and workspace kind whose `make` the caller's rung
here reaches (`make.atLeast`) and whose `make.for` covers the caller (a person, or a session's agents), without
workspace kinds in a leaf, nor there kinds whose things only shape workspaces made below (`appliesOnlyBelow`, section 3:
session defaults in a session would shape nothing), without kinds with no `make` (only their plugin makes them: This
device, `pi.things.pi`), and without an `override` kind that has one here already ("Override here" offers one only where
one comes from above and `makes` offers the kind, section 18). For an agent, `makes` also holds only kinds that give
agents at least one tick (a tick `for: "agents"` or `"all"`): an agent never makes a thing it couldn't
hold. A kind installed later is in `makes` wherever its `make` allows, with nothing to set. A thing kind, a workspace
kind and an interface never share a name (Chord refuses the second `<name>.kind` at load).

```ts
DocumentKind   = markdownDocumentsPlugin.thing("document", { make: { atLeast: editor }, ... });   // people and agents
AnthropicKind  = providersPlugin.thing("anthropic", { make: { atLeast: editor, for: "people" }, ... });   // a person signs in
ThreadKind     = forumsPlugin.thing("thread", { make: { atLeast: participant }, ... });   // Participants start threads
ThisDevice     = environmentsPlugin.thing("this-device", { seed: { name: "This device", input: {} } });  // no make: only seeded
```

A make, on any host (below), accepts only a kind `makes` offers at its commit, as the caller (a person, or a session's
agents: `make` and the agents' rung decide at `Workspace.makeThing` as for a person), and checks the input against its
schema on the server. After `making` awaited, the commit checks again: for a caller over the wire, the caller's rung
still reaching the kind's `make`; for every caller, the parent and every workspace above it still there, the kind's
registration (its hooks) the one the make started with (a reload, an uninstall or a reinstall of their plugin refuses
it; another plugin's reload doesn't), and the tree's rules (a leaf holds no workspaces nor a thing of an
`appliesOnlyBelow` kind, refused `appliesOnlyBelow`, also among the things a new leaf is made with, checked before their
`making`; one `override` thing per workspace). No part's `making` starts once its registration changed. The maker
becomes Admin of what they made (a row in the same commit, section 11), so the agents may act on what they made wherever
the kind gives agents a tick. One shape on the server and the page:

```ts
make(Kind, { name, input }, ctx)   // a thing kind; a workspace kind is made with makeWorkspace, the same way
  → { thing }                      // the worker's makeAsAgents answers the id alone; nothing is held (section 6)
```

| Host | Call |
|---|---|
| server | `makeThing(things, Kind, { workspace, name, input, by }, ctx)`, calling the local `Things.make` with names (a local contract takes data, not tokens); `makeWorkspace(things, WorkspaceKind, { workspace, name, input, by }, ctx)` makes a workspace right below `workspace`, answering `{ workspace }`. Trusted (section 10). `makeThing` takes `fixed: true` only in Pi and without `key` ("Things a workspace is made with", below) |
| page | `makeIn(workspace, Kind, args, ctx)` from `useMakeIn()`, typed by the kind's input, for any workspace; calls the wire method `Workspace.makeThing({ kind, name, input })`; a workspace kind's make step calls `Workspace.makeWorkspace({ kind, name, input })` |
| worker | `makeAsAgents(here, workspace?, Kind, args, ctx)` and `makeWorkspaceAsAgents(here, workspace, Kind, args, ctx)`: as the session's agents, in the session or at a place where they have a role (section 6) |

A make request names no things to come with the workspace: what a workspace starts with is its kind's `making`'s
("Things a workspace is made with", below); anything else is made in it after, with "+ New".

### Archived workspaces

Archiving takes a workspace below the root out of everyone's reach until it is restored. `archiveWorkspace({ workspace,
archived: true })` on the parent's `Workspace`, given by Move there, archives a workspace right below with everything
live in its subtree, in one commit: its lines, the things living there, its switches and its role rows there (and
those on its things), the role rows other workspaces hold for its sessions' agents, and everyone's marks on what it
takes. Each row keeps the value of the archive that took it, one value
per archive, and the rows stay stored. No confirm; an archived workspace archived again, or a live one restored, changes
nothing; a write racing an archive is refused at its turn; an archive is refused while a make in the subtree has not run
its `made` yet ("still being set up"), since its hook would make things in a workspace nobody holds.

- **Archived is unreadable until restored.** An archived workspace is no workspace of anyone's: every holder at or
  below it (its `Workspace`, its things, a session's worker objects) is denied in the archive's commit, a new hold is
  refused as for a workspace that doesn't exist (no existence oracle), and no list shows it but the archive list of a
  workspace above it (`useArchived(workspace)`: every archived workspace below it that a restore brings back, section
  14), read from the store.
  Example: Anna archives Deploy fix while Leo has it open; Leo's tab shows it not available; Anna restores it from
  the coding rail's Archive ("Deploy fix · in Project"), and Leo's tab shows it again.
- **Restore** is `archiveWorkspace({ workspace, archived: false })` on the nearest live workspace above it (Move there):
  one commit bringing back exactly what that archive took, so a session archived before by an archive of its own stays
  archived. One restored inside an archived workspace brings each archived workspace between back with what is at it
  (its line, its things' places, role rows, switches, marks), not their other children: a live workspace's ancestors are
  live. Archiving such a workspace again takes only what is live in it.
- **A row's stamp is the archive that holds it out.** A row has the workspace it sits in, and a row about a session's
  agent also that session: archiving either takes it, and it comes back only when both are live. Restoring one of the
  two while the other stays archived gives the row the other's value, so that one's restore brings it back exactly.
  Example: Deploy fix's agents given a role in Ops; Deploy fix archived, then Ops; Deploy fix restored: the agent's row
  in Ops stays out with Ops, and comes back with it. A restore is one computation over this rule: a row of an archive it
  involves (its target's, those of the workspaces between) comes back exactly when every workspace it names is live
  after it, else it takes the stamp of one it names that stays archived; so one archive of a parent restored one child
  at a time brings a row naming two children back with the second. It reads everything it changes first, then writes,
  its work growing with the rows it brings back and those they name.
- **Removal:** a workspace's removal clears its archived descendants as the live ones; `removeWorkspace` removes an
  archived workspace right below as a live one (Delete on its row in an archive list: the coding rail's Archive).
- **Only archive, restore and removal write archived rows** of the calls a person or agent makes (renaming or opening
  an archived workspace is refused as for none; an unset of a role row an archive holds out, one naming an archived
  session's agents, leaves it as for none): they ask the archive lists they change after their commit.
- **Server code** reads it for many workspaces at once with `Things.archivedOf({ workspaces })` (`[{ workspace,
  archived: boolean }]`): two keyed reads (the lines, then their ancestors), never the World; ids of no workspace, and
  workspaces below a removed one, are left out. A session's archived is its workspace's (section 9).

### Moving a workspace

Problem: Anna made Kids under Family and later wants it under Work, to share Work's logins and tools; remaking it
would change every id, transcript and tick. Rule: `moveWorkspace({ workspace, to })` on the `Workspace` of its parent,
given by Move there, moves a live workspace right below with its whole subtree to right below `to`, in one commit:

```ts
// what moving Kids from Family to Work would take: held (Move at Family), live, nothing written
const report = (await ctx.get(MovePreview, { parent: familyId, workspace: kids, to: work })).report.value;
// `family`: Family's Workspace reference; Move there gives the move, the commit checks Move at `to` too
await family.moveWorkspace({ workspace: kids, to: work }, ctx);                 // → { members, ticks, invites }
```

- **One commit, checked at its turn.** The line's parent is set and the path text of its line and of every line below
  it, archived ones included, is rewritten by one statement; no other row stores a path (a line's path from the root
  is read from its path text). Checked in the commit: Move here and at `to` (a wire caller), the workspace live and
  right below here (never Pi), `to` live, neither it nor below it, and holding workspaces. One right below `to` already
  changes nothing.
- **Races are decided by that check:** an archive or removal of the workspace, of one above it or of `to` committed
  first leaves no live line, and the move is refused as for none; one below it is carried by the same statement, and a
  removal under way below it sweeps what is left by parent (a removal keeps no path); a make below it reads its parent's
  path in its own commit; a role change at either end, or a cycle another move made, is read by the check; a hold
  opening meanwhile reads the World before or after the commit, which asks it in the commit.
- **Groups used outside their manager's subtree go with the move:** the role rows and invites at or below the
  workspace naming a group managed by a workspace it leaves (one above it that is neither `to` nor above `to`) are
  removed in the same commit (a group a workspace manages is usable only at or below it, section 10); the answer counts
  them.
- **What stays:** ids, places, role rows and switches written in the subtree, fixed things (living in their workspace,
  they move with it), archived rows (restored later at the new place), marks. **What changes, by design:** roles,
  things and hides that came down from the old place stop and the new place's start (people present only
  through the old parent lose the workspace in the commit; its holds below are asked again, a running worker's holding
  given again), and the address (below).
- **Stored choices naming what stopped coming** (a session's location on a machine of the old place, its model of a
  login there, a Defaults naming either) are not rewritten: they read as unavailable until re-picked, as when someone
  removes that machine today. A running turn finishes its request; its next one meets what the session holds then.
- **The pre-move report** (`MovePreview`'s `report`, refused exactly as the move would be, so it reveals nothing the
  move wouldn't): `MoveReport { things, unseenThings, parties, unseenParties, groupUses, choices, archivedLeftOut }`, compared at the
  workspace itself (what it hides from above is no loss). `things`: what the workspace's agents get from above at it now
  and wouldn't at `to`, not living in it (what lives there moves with it; the agents' answers at both; a thing of an
  `override` kind is left out where they get another of its kind at `to`: replaced, not lost), named where the caller is
  let in on them at the parent, else counted; `parties`: who is present at the workspace now and not at `to`, with no
  entry of their own in it (never an owner: present wherever a workspace exists), named where the caller's people list
  at the parent shows them, else counted; `groupUses`: what the move would remove; `choices`: each plugin's stored
  choices naming a lost thing in the live sessions below and in the things living there (the sessions plugin's: each
  session's location and model and its conversations' own, and the Defaults living in the subtree), counted through its
  own index (`ThingReferences`, section 19, `{ thing, what: MessageData, count }`); archived sessions are left out of
  the counts and `archivedLeftOut` says so. A failed read of a plugin's choices fails the report. The contributions get
  one snapshot of the subtree taken at the report's turn (`Subtree`: its live workspaces and the things living
  in them, as sets), so an ancestor's move while they read changes no count. Cost: three answers of the World, the
  snapshot (the subtree's lines and their links in the World's caches), and the cheaper of each plugin's two reads (its
  choices by the thing, or what the subtree holds by key), decided by reading no more index entries than the subtree has
  workspaces.
  It is an object, `MovePreview { parent, workspace, to }` (`/v1`; admitted while the caller holds Move at `parent`,
  refused in words while the moved workspace's kind is not registered, since every destination would be; the store's
  check refusing the rest as the move would), held while it shows: its `report` read again whole, the stored
  choices with it, at each change that can touch it (presence, names, what comes down at the workspace or at `to`, a thing or workspace
  coming or going below it, an invite or an archived place's removal below), one read out at a time; a read a change
  overtook is dropped and read again, so the report is never a mix of two moments, and an unchanged report is not sent
  again; a refusal is the member's failure until the next report. The move dialog holds it per destination
  (`useMoveRead(moved, to)`, `/v1/web/kit`'s: the report with the kinds' options' offers read once per choice of a
  destination, ready only with both, so A, B, A never shows A's earlier offers).
- **The page:** `MoveDialog` (a token; `moving: "workspace"`, a thing's is above; a destination picked level by level
  from the parent's level, the level shown held (`useWorkspace(level, ["info", "children"])`, its rows the ready
  `held.data.children`), a row enabled where it holds workspaces (its `leaf`), the reader is present there, and it
  isn't where the workspace is now nor the moved workspace or below it, nothing held per row; Move at the destination read once one is
  chosen, through the move's report, refused as the move would be; the report; the kinds' options; Move). An app offers
  it from a row's Move to where the reader has Move on the parent, on a desktop and a phone alike; there is no
  drag-and-drop of workspaces. A workspace kind's plugin adds a line of its own with
  `moveOption(self, { kinds, offer })`: `offer({ workspace, kind, to, host }, ctx)` answers `{ label, byDefault,
  run(ctx) }` or nothing; chosen lines run after the move. The sessions plugin's: a moved session
  works in its new project's folder (its nearest Defaults' location), through the agent thing's `moveLocation` for the
  session and its main conversation, each checked as any move of a location; offered, on at first, only where the
  session works elsewhere and the mover may make the choice (Configure on the agent thing, the machine usable at the
  destination to them and to the agents).
- **Cost:** the commit is one statement over the subtree's lines (the proof's largest project, 10,188 sessions:
  about 0.4 s, against 3.4 s to archive it); the World's part asks only what the move reaches (section 14).

### A workspace kind

```ts
// coding/contract.ts
export const Project = codingPlugin.workspace("project", {          // "pi.coding.project"
  leaf: false,
  make: { atLeast: editor },                                           // anywhere an Editor makes; Recommended in the coding app
  // its Defaults: the start folder (a full path as typed, `TypedPath`: placed on its machine when the make stores it),
  // the machine, the model
  input: obj({ folder: TypedPath, machine: opt(str()), model: opt(ModelChoiceOrNull) }),
  showsThings: true,
});

// coding/server.ts: what a project comes with, made in its own make commit: its Session defaults, fixed, and nothing
// else. Instructions and other defaults are made in Settings (people at Editor, a setup agent at Admin); the
// coding tools are seeded in Pi (section 18). A thing whose kind isn't registered refuses the make, so each entry comes
// with its kind.
// a project's make input becomes its fixed Defaults, the start folder of every session made in it (ERNDL-1275,
// planned); fields left out are copied from the nearest defaults above, read as the server
workspaceServer(host, Project, {
  making: async ({ parent, input, by }, ctx) => {
    const above = await nearestDefaults(parent, ctx);             // the sessions plugin's, shared with the session kind
    const machine = input.machine ?? (await thisDevice(ctx));       // OneThing { kind: ThisDevice.name }; none refuses
    const caller = callerOf(by);
    if (caller.kind !== "server")
      checkMachine(machine, caller, await machineAnswer(things, parent, machine, caller, ctx));
    const tick = machineTick(caller);                               // Use of a person, Work of an agent
    const model = input.model !== undefined ? input.model : above.model;
    return {
      requires: [...(tick === undefined ? [] : [{ kind: "answer", workspace: parent, thing: machine, caller, tick }]),
        ...(model === null ? [] : [modelOfferedCheck(parent, model)])],   // the sessions plugin's check
      things: [{ kind: SessionDefaultsKind, name: "Session defaults", fixed: true, input: { defaults: {
        model, location: { machine, folder: input.folder }, shared: above.shared, opensWith: above.opensWith } } }],
    };
  },
});

// coding/web.tsx: the project kind's look and make step; the coding app, a global app Pi opens with (sections 20, 21)
workspacePage(self, Project, { title: messages.message("project"), icon: FolderIcon, make: { component: ProjectMake } });
appView(self, { id: CodingApp, title: messages.message("app"), icon: CodeIcon, component: CodingAppView });
// coding/plugin.ts, beside the maker, exported by contract.ts (`/v1/coding`): export const CodingApp = codingPlugin.app("app") (a token)
```

`<plugin>Plugin.workspace(short, {...})` is data only, with no version: nothing versions a workspace kind's data. Its
hooks come with `workspaceServer(host, Kind, hooks)` (`/v1/server`; served as `<name>.kind`, one plugin per workspace
kind name, as for thing kinds), its look with `workspacePage(self, Kind, { title, icon, make?: { component },
fixedLine?, face?, configuration?, views? })` (`/v1/web`; `fixedLine`: the line its fixed things' Settings show, "Things
a workspace is made with" below; `face`: what its Settings face shows, `WorkspaceFace`, `{ share?, manage? }`, `manage`
among `"opensWith"`, `"inheritThings"`, `"move"`, `"archive"`, `"delete"`; left out, Share and every row,
`workspaceFaceOf`; a game lab that must keep its app names `["archive", "delete"]`; `configuration: "folded"`
(`WorkspaceConfiguration`): its "+ New" folds the configuration kinds (`thingPage`'s `configuration`, `isConfiguration`,
section 5) under one row, where they work but rarely belong: the session kind's, whose sessions get them from the places
above (section 18 `AddThing`); left out, listed with the rest). A workspace kind's custom state lives in fixed things
inside it (as the session's agent thing), ordinary thing kinds with their own contracts and stores; members on the
workspace object itself stay possible later. Thing kinds and workspace kinds share one hooks registry (`KindHooks`), one
name space and one `makes` list; otherwise they are separate (declarations, tables, verbs, data registries). A workspace
kind has one `input` schema and no `resolved`; its `making` names the things it is made with and may answer `requires`
and `private` (private creation in one commit, below); its `made` runs after the commit. It declares no view ids: its
`workspacePage` registration is the one list of its views.

| Field | Meaning |
|---|---|
| `leaf` | `true`: holds things and people, never workspaces (a session) |
| `agent` | `true`: the workspace has a session's agents (the session workspace kind); the things layer writes their row `(S, agent:S, Editor)` in the make's commit |
| `make` | `{ atLeast, for? }`, as a thing kind's (section 3); without it only its plugin makes one (Pi) |
| `input` | the make step's input, its one schema: `making` resolves what it needs inside itself and the make stores no pending input |
| `showsThings` | whether things from above show at first (`false`: every thing from above hidden, override kinds' too, so the place has only what it makes (its fixed things, Override here) until a switch shows one again) |
| `summary` | its rows' summary (`defineSummary`), what every list shows of its workspaces (`SessionSummary`, section 9; section 14) |
| `making` (server) | before the commit; gets `{ workspace /* the new id */, parent, name /* the make's own */, input, by }`; may answer `{ requires, private, showsThings, opensWith, things }` (below). Without a `deleted` it has nothing to clear when the make doesn't stand, so the workspace part has no `pi.things.making` job (a project's, answering `private` from its input, makes in one commit); with one, it is written down first (section 4). The things it is made with keep their own jobs by their kinds (a session's agent thing, a project's Defaults), and the workspace and its things show together in the make's one commit |
| `made` (server) | after the commit: work that must come after it; gets `{ workspace /* the new id */, parent, by }`, no input (the make stores none: it reads what it needs from the kind's own store); retried with backoff until it succeeds, rerun after a crash, waits while the kind's plugin is away; the workspace's removal ends it at its cut (a running hook's abort signal fires before the removal answers, which never waits for the hook to settle, and none starts for a workspace no longer on a live path): a hook heeds its signal before any side effect, since no abort takes back a call already sent; safe to repeat. An archive of its subtree waits for it ("still being set up") |
| `views` (page) | its views in order, the one list of them (no ids declared in `<plugin>Plugin.workspace`), `{ id, title, component, route?, read?, area?, nests? }`, each `component` given `WorkspaceViewProps<R, P>` (`{ workspace, held, route }`, section 21; `R` from `read` alone, which is required where the component reads members). The first is its own view (the default); all-workspace views (`workspaceView`) are offered after them, on every workspace of every workspace kind (kinds installed later included) or, with `kinds`, on those workspace kinds only (section 21). An entry `{ id: "<plugin>.<view>" }` without `component` names an all-workspace view as this workspace kind's own. `route` declares the view's piece of the address. `area`: `"main"` (default) or `"page"`, as for thing views (section 5) |

`making` resolves its one `input` inside itself (the nearest defaults, a start location: section 9) and never answers an
`input`; the make stores no pending input. Its answer is written in the make's commit: `private`, `showsThings`,
`opensWith`, the things it is made with (`things`, "Things a workspace is made with" below), and `requires`, rechecked
after `making`'s await, any failure refusing the make: `{ kind: "answer", workspace, thing, caller, tick? }` (`caller` a
`Caller`, the new session's agents among them; without `tick`, any answer; `tick` checked against the answer's closure)
in the make's commit (`forbidden`, `requirementLost`), for every caller; `{ kind: "check", check }` just before it, as
the server: the workspace kind's own question about what no commit can read, its throw refusing the make and running
the parts' `deleted`; the things layer knows nothing of what it checks. The sessions plugin's `modelOfferedCheck(
workspace, model)` (`/v1/server/sessions`) is one: the providers plugin's `SessionModels { workspace, agents: "new" }` held until it
is complete (bounded by the make's context), its model provider listed and offering the model, else `forbidden`,
`modelNotOfferedHere`; the thinking level is not checked (the harness clamps it at use). The types (`WorkspaceHooks`, `WorkspaceMade`, `WorkspaceMakingAnswer`,
`WorkspaceThing`, `Requirement`) come from `/v1/server`.

**A workspace kind and the apps.** Every app is global (section 21): a place picks its app with Opens with (`{ kind:
"app", app }`, holding below), and a workspace kind whose workspaces should open in an app answers it from its
`making` (the people there may change it in Settings), written in the make's commit:

```ts
workspaceServer(host, Hub, { making: async () => ({ opensWith: { kind: "app", app: HubApp } }) });
```

The declaration names no app; the page reads the apps (`Apps`), the server none. A workspace whose Opens with names an
app makes that app the path's app (section 21, "Which app draws").

**The maker of a workspace** is Admin of it: the things layer writes `(W, maker, Admin)` in the make's commit (a
person, or a session's agents making as themselves: `makeAsAgents`, section 6). An agent maker's rows outside its
session stay after its role there is taken back, as a person's do; the session stays Private while one exists
([ERNDL-1551 Agents ask for a role](https://linear.app/earendil/issue/ERNDL-1551)'s Take back lists them).

**A private make is one commit:** `making` answers `private: true` (a session made unshared; a project whose make
input asks `private: true`, its form's Private, `PrivateChoice`), and the workspace, its
maker's row, the agents' row and the things it is made with are written together: there is no commit in which people
from above see a private workspace or its things.

### Things a workspace is made with

Problem: some workspaces come with things. Example: a session can't work without its agent thing, which must exist from
the session's first commit and can never be removed or moved; a project's sessions start in its folder, from the
Session defaults it is made with. Rule: a workspace kind's `making` names the things the workspace
is made with, each fixed or not, and they are made in the workspace's own make commit:

```ts
// sessions/session.ts: the agent thing comes with the session, in one commit, fixed
making: async ({ workspace, parent, name, input, by }, ctx) => ({ ...,   // model, location, shared, standIn resolved in here
  private: !shared,                                                     // people from above don't see an unshared session
  things: [{ kind: AgentKind, name: "Agent", input: { model, location, standIn }, fixed: true }] }),
```

- **One commit:** each thing's input is checked against its kind's on the server and its kind's `making` runs before the
  commit (after the workspace kind's), each written down as its own part; the workspace, its maker's row and every thing
  (its one link here, its row marked `fixed` when it is fixed) are written together. A refused commit runs the `deleted`
  of every part whose `making` started; nothing is retried, since nothing runs after the commit to make them. A thing's
  kind's `made`, if it has one, runs after the commit as for any thing. A thing whose kind isn't registered refuses the
  make; two of one kind are refused, and so is an input its kind refuses (`invalid`, before any of their `making`
  starts). Each part's registration is read with its input's check, before the first `making`, so a reload of any part's
  plugin while the make waits refuses it (before that part's `making`, or at the commit), as for the workspace kind's.
- **Starter things** (`fixed: false`) are ordinary things from then on: Editors there rename, remove or move them, as
  any thing living there.
- **Fixed things** (`fixed: true`) are fixed for good: never removed (no Delete) and never moved, for every caller,
  server code included: remove and move are refused with `fixedStays` (also while its kind's plugin is away). It goes
  with the workspace. An archive keeps the mark: remove is still refused with `fixedStays` (it reads the thing's own
  row), while move sees no live thing (`notHere`); a restore brings the same fixed thing back, still fixed. Lists mark
  it `fixed` (section 14), so a page offers no Delete or Move on it; the page shows a lock on its row (a place's
  Settings, the management listing) and one line under its name in its Settings, worded by its workspace kind:
  `workspacePage`'s `fixedLine` ("Part of this session: it can't be removed or moved."), else the things layer's "Part
  of this workspace: ...".
- **Kept things** (section 4, "Kept things": kept from a config file by a plugin, its keeper) live only in Pi: nobody
  moves them (`keptStays`, server code included), and people and agents never remove them (`Workspace.removeThing`:
  `keptStays`, after the Move check and `notHere`, so a caller with Move elsewhere learns nothing more than of a
  missing one); only server code does (`Things.remove`, its keeper by convention). Rename, Share, roles, Disable here
  below Pi and a sign-in work as for any thing. No archive or workspace removal touches them (Pi is neither). Lists
  carry `kept` (section 14), so a page offers no Delete or Move; a kept row's Settings shows Rename and one lock line
  saying where it is set, by its layer: "Set in this Pi's mcp.json. Edit the file to change or remove it." (`pi`),
  "Set by this machine's administrator in mcp.json." (`admin`); its kind's Settings part gets `kept`
  (`ThingSettingsProps`, section 5) and shows the fields its file declares read only. With its plugin away, its rows
  are unavailable as for any kind, still without Delete or Move.
- **A session's agent thing has the session's id** ([ERNDL-1484](https://linear.app/earendil/issue/ERNDL-1484),
  planned): the session kind's `making` gives its fixed agent thing the session's own id, so a page or server code that
  knows the session holds its agent in one step, `useThing(AgentKind, session, session, read)` (server:
  `self.get(AgentKind.contract, { workspace: session, thing: session })`), with no list read to find it; thing ids and
  workspace ids never share a key anywhere (lists, rows, marks, indexes), so the same id names both.
- **Fixed creation:** only a workspace kind's `making`, a kind's seed in Pi (below), or a server make can fix a thing
  from its first commit. A server make (`makeThing` or `Things.make`, version 6) takes `fixed: true` only directly in Pi
  and without a `key`. The wire's makes do not take it. Secrets fixes each new destination of its private vault migration,
  even when returning to the same backend kind. A destination stays fixed after cutover, cancellation, or a lost creation
  reply before Secrets records it.
- **Fixed things in the target:** a
  session's agent thing, a project's Defaults ([ERNDL-1275 The coding and project workspace kinds and the app
  view](https://linear.app/earendil/issue/ERNDL-1275)); Pi's coding tools are a seeded thing (below), and its subagents
  come with ERNDL-1266 (planned).
- **Work after the commit** is the workspace kind's `made` (the table above): it gets the new workspace, its parent and
  its maker, no input, and runs as a thing kind's `made` does (a persisted `pi.things.made` job, retried
  until it succeeds, rerun after a crash, ended at the workspace's removal's cut). What the workspace must have from its
  first commit comes in `things`, never from `made`.

**A kind's seeded thing** (`seed`) is made in Pi when the kind registers and none exists (also for a plugin installed
later), found as the one thing of its kind its plugin made. It is a fixed thing of Pi: no caller deletes, removes or
moves it (`fixedStays`), its row is marked `fixed` (the page offers none of those and shows the lock and the things
layer's line), and it goes only with its plugin's data; so a kind that is the Pi's own setting (the backup, Pi's session
Defaults, This device, the file vault) never invites grants and moves that make no sense for it, while its ticks still
say who may use or edit it. With no `make` it is the only one; with `make` (Pi's Defaults, `override`) people make more
below, each overriding it there. A kind implementing an interface has its own `seed` (this device's). Server code finds
it with `OneThing { kind }` (`/v1/server`): its `thing` is the id, `""` until it is made.

### The built-in workspace kinds

| Workspace kind | Leaf | The things it is made with | Views (and the app drawing it, section 21) |
|---|---|---|---|
| `pi.things.pi` (the root, never made) | no | none (kinds seed their things) | none: by the view order (its Settings), like any workspace; the coding app draws it (section 21) |
| `pi.coding.project` | no | its Session defaults, from its make input (the start folder), fixed; nothing else | its own view, `ProjectView`; under Pi's Opens with (the coding app, set by the coding plugin's starter pass), the coding app draws it and hosts that view |
| `pi.sessions.session` | yes | the agent thing | the transcript (with `?view=`, or where no app holds from above); under Pi's Opens with, the coding app |

There is no Coding workspace kind: the coding tools are seeded in Pi (section 18) and the coding app is a global app Pi
opens with (section 20).

**No generic workspace kind.** Pi, projects and sessions are all the built-ins have: p4 has no kind that is only "a
place to hold things". A plugin that wants one declares its own workspace kind with its look and hooks, as the coding
app has its projects and the recipes have their team and hub (`docs/recipes/rc-team`).

**A workspace kind no plugin registers** (its plugin uninstalled, or the kind dropped from it) leaves its workspaces
in place: their lines, things, roles and the workspaces below them stay readable. Such a workspace holds no
new workspaces (unregistered, it may have been a leaf: a make below it is refused, `leafHoldsNoWorkspaces`, and the
agents are told so whatever their role) and does not move (`notMovedHere`; the page's move dialog offers it no
destination); things are still made in it, and it is renamed, archived and removed as any workspace (a
removal's commit goes through; its kind's `deleted` waits for the kind, as an uninstalled thing kind's does, section
7). The page names its kind as any kind no plugin registers, "A thing" with the generic icon, and draws it by the
all-workspace views, else the generic Settings view. A plugin registering the kind again brings everything back.

---

## 9. Sessions and the agent thing

A session S is a workspace of workspace kind `pi.sessions.session`. Its agents live in its **agent
thing** A (`pi.sessions.agent`), a fixed thing made in the session's own make commit (section 8), one
per session. A also owns the session's data.

The sessions plugin (`plugins/sessions/`) serves it, A made as a fixed thing (section 8). The harness plugin declares
the conversation keys, the base `SessionAccess`; the main conversation is A's (`main`, "Who is main" below).

**Why an agent thing.** Problem: people need per-session rights over the agents (read the transcripts, write to the
agents, stop a run), but agents are a party, not a thing, and the `Workspace` contract's ticks only manage the place.
Example: who may talk to a robot session is who has Send on its A: Participants of the session and above.
Rule: those rights are ticks on A, and A keeps the session's data in its kind's own store: what
people and agents chose, what the worker reported, the report fence, and each person's recent folders.

```ts
// sessions/contract.ts: declared and served by the sessions plugin
export const AgentKindV1 = sessionsPlugin.thing("agent", {          // "pi.sessions.agent"
  version: 1,
  // no make: made with its session, fixed there
  // S's resolved start values; version 1's start location had a third case, `{ kind: "ownFolder", machine }`
  input: obj({ model: ModelChoiceOrNull, location: union([obj({ kind: lit("at"), location: Location }),
    obj({ kind: lit("ownFolder"), machine: MachineId }), obj({ kind: lit("nowhere") })]) }),
  state: {
    conversations: listOf(ConversationInfo),   // observed: the main conversation, the subagents', newest first, whole
    subagents: listOf(SubagentRow),        // observed (version 5): the registered subagents not archived, newest first
    archivedSubagents: listOf(SubagentRow), // observed (version 5): the archived ones (the fold), newest first
    model: ModelChoiceOrNull,          // desired: new top-level conversations are made with it
    location: LocationOrNull,          // desired: where new top-level conversations work (null: nowhere)
    settings: listOf(ConversationSetting), // desired, per conversation, whole; an entry goes when its conversation ends
    main: union([ConversationKey, nul()]), // desired (version 4): the main conversation ("Who is main"); null: row not read
  },
  methods: {
    archiveAgent: method(obj({ conversation: ConversationKey, archived: bool() })),   // version 4, from here on
    setMain: method(obj({ conversation: ConversationKey })),                         // "Who is main"
    addAgent: method(AddAgentInput),   // a spawned subagent with its name and first choices, one write (Spawn)
    setTools: method(obj({ conversation: ConversationKey, tools: union([ToolsAllowlist, nul()]) })),   // Spawn
    // the main conversation's (A's `main`, read in the write) sets the session's default too, in the one write
    setModel: method(obj({ conversation: opt(ConversationKey), model: ModelChoiceOrNull })),
    // as typed (`LocationInputOrNull`), placed once for every write; a move of the main conversation (A's `main`, read
    // in the write) moves the session's default too; answers what it wrote
    moveLocation: method(obj({ conversation: opt(ConversationKey), location: LocationInputOrNull }), LocationOrNull),
    setCompaction: method(obj({ conversation: ConversationKey, compaction: union([CompactionSettings, nul()]) })),
  },
  ticks: {
    read: { label: m("tickRead"), for: "all", atLeast: viewer },                     // see the transcripts (gives no member)
    send: { label: m("tickSend"), for: "people", gives: ["read"], atLeast: participant },   // write to the agents
    stop: { label: m("tickStop"), for: "people", gives: ["read"], atLeast: participant },   // stop a run
    configure: { label: m("tickConfigure"), for: "all", gives: ["read", "setModel", "moveLocation", "setCompaction",
                 "setMain"], atLeast: editor },
    archive: { label: m("tickArchive"), for: "all", gives: ["read", "archiveAgent"], atLeast: participant },
    spawn: { label: m("tickSpawn"), for: "agents", gives: ["read", "addAgent", "setTools"], atLeast: editor },
  },
});
// Version 2: only the input changed (a start location is `at` or `nowhere`); served with `accepts: { 1: {} }`, so a
// holder built against version 1 binds. Version 1 stored no input (it had no `made`), so nothing migrates; from
// version 2 on, A's `made` stores its input with each pending make, so a later change to the input must accept stored
// ones.
export const AgentKindV2 = AgentKindV1.evolve((e) => e, { input: obj({ model: ModelChoiceOrNull, location: StartLocation }) });
// Version 3: the input's stand-in name ("A session's name"), optional so version 2's stored inputs still pass; served
// with `accepts: { 1: {}, 2: {} }`.
export const AgentKindV3 = AgentKindV2.evolve((e) => e,
  { input: obj({ model: ModelChoiceOrNull, location: StartLocation, standIn: opt(str({ max: 200 })) }) });
// Version 4: `main` with `setMain` ("Who is main"), and the subagents' members (archivedConversations, setTools,
// addAgent in Configure, archiveAgent with the Archive tick: "Subagents").
export const AgentKindV4 = AgentKindV3.evolve((e) => e.addState("main", union([ConversationKey, nul()])) /* ... */);
// Version 5: the subagents as lists of their own (`subagents`, `archivedSubagents`: no page joins the conversations
// with the registry), `archivedConversations` gone (a version 4 holder reads it from `archivedSubagents`), and the
// tick Spawn, the agents' only, taking `addAgent` and `setTools` from Configure; served with
// `accepts: { 1: {}, 2: {}, 3: {}, 4: { state: { archivedConversations: … } } }`.
export const AgentKind = AgentKindV4.evolve((e) => e.addState("subagents", listOf(SubagentRow)) /* ... */,
  { for: { spawn: "agents" }, atLeast: { spawn: editor } });
export const ConversationInfo = obj({ conversation: ConversationKey, name: str(), model: ModelChoiceOrNull,
  location: LocationOrNull, run: RunState, lastActivityAt: EpochMs });
// a registered subagent: its conversation as reported (its registry name) and whether it was forked from main
export const SubagentRow = obj({ ...ConversationInfo's fields, forked: bool() });
export const ConversationSetting = obj({ conversation: ConversationKey, model: opt(ModelChoiceOrNull),
  location: opt(LocationOrNull), compaction: opt(union([CompactionSettings, nul()])) });   // absent: never set; null: cleared

/** A conversation's run, from Durable's committed `pi.live`, as the worker's reporter maps it. */
export const RunState = union([
  obj({ kind: lit("busy"), work: opt(Work) }),          // Work: startedAt, rounds, step (thinking | tools{names} | compacting | working)
  obj({ kind: lit("failed"), reason: str(), detail: opt(str()) }),
  obj({ kind: lit("stopped"), reason: opt(str()) }),    // Stop
  obj({ kind: lit("idle") }),
]);
```

- **Send is every message:** a turn, a steering message during a run, a queued follow-up all need Send, and Send
  includes Read (an editing tick includes the reading one, section 3): nobody writes to agents whose transcripts they
  can't see. Stop includes Read the same way.
- **Configure (`configure`) gives the session's settings and includes Read:** the methods that choose models,
  locations and a conversation's compaction, and Read, as an editing tick includes the reading one (section 3). A
  session's own agents are Editor of it, so they hold it to switch their own model or move; another session's agents
  read its transcripts only with a role there (a setup agent's, section 11).
- **Spawn (`spawn`) is the agents' only** (Editor, as Configure): registering a subagent (`addAgent`) and choosing its
  tools (`setTools`) are the main agent's: a person's Configure offers neither.
- **The conversations, the subagents and their choices are whole lists:** a screen shows a session's conversations
  whole, so `conversations`, `subagents`, `archivedSubagents` and `settings` come whole and live, with no `more`: A's server object reads each with
  `self.list(name, source)` without options (Chord's list read whole), followed only while watched.
- **Archiving the session itself is the parent's** (section 8), never a tick on A.
- **Archive subagents (`archive`)** gives `archiveAgent`: an archived subagent leaves
  `subagents` for the fold `archivedSubagents` and stops its work on the worker (its queued inputs withdrawn, kept ones
  too: nobody places a put-away conversation's queue; queued writes stay); a
  send to it restores it; the main conversation can't be archived. Participant and above, Stop's level (archiving stops
  work); the session's own agents through their Editor role.
- `RunState`, `ModelChoiceOrNull`, `LocationOrNull` and `StartLocation` are declared here and promised in `/v1/sessions`;
  `ConversationKey`, `Location` and `ModelChoice` are the harness
  plugin's shared names. `Location` is `{ machine, folder }`: a machine thing's id and a placed folder on it
  (`FolderPath`: as the machine spells it, POSIX's `/…`, Windows' `C:\…` or `\\server\share\…`), as every location is
  stored and answered. A request names one as `LocationInput` (`folder`: a `TypedPath`, any full path of either
  system: `c:/work/`, `/a/./b`), and the server places it on its machine before the write (`placedLocation`, "Machine
  paths: one spelling, the machine's" in section 7): a move (`moveLocation`, which answers the location written; a
  subagent's `addAgent`), a session's make input (`LocationInputOrNull`), a project's folder, session defaults'
  `setFields`, a terminal's open. A missing folder, or a machine that can't be reached, refuses the write in words. So
  two locations are one place exactly when their fields are `===`.

```ts
// sessions/contract.ts: the session workspace kind
/** Where a new session starts: a checked location (asked, the defaults' preset, or This device's home), or nowhere. */
export const StartLocation = union([obj({ kind: lit("at"), location: Location }), obj({ kind: lit("nowhere") })]);

export const SessionWorkspace = sessionsPlugin.workspace("session", {
  leaf: true,
  agent: true,                                       // its own agent is present in it
  make: { atLeast: editor },                         // people, and agents with Editor at the parent
  // What the form may set; a field left out comes from the nearest defaults. location null: This device's home.
  // nameFromFirstMessage: the make's name is a stand-in the session's first message replaces ("A session's name").
  input: obj({ shared: opt(bool()), model: opt(ModelChoiceOrNull), location: opt(LocationInputOrNull), opensWith: opt(ViewOrNull),
               nameFromFirstMessage: opt(bool()) }),
  summary: SessionSummary,                           // what every list shows of a session (below)
});

// sessions/session.ts: S writes no data of its own; A's `making` does, before the one commit of S and A
workspaceServer(host, SessionWorkspace, {
  making: async ({ parent, name, input, by }, ctx) => {
    const defaults = await nearestDefaults(parent, ctx);                  // read as the server
    const model = input.model === undefined ? defaults.model : input.model; // shared and opensWith likewise
    const start = await startLocation({ parent, asked: input.location, preset: defaults.location, by }, ctx);   // R41
    return {
      // the maker's Use (person) or Work (agent) on the start machine; a model the new session's agents are offered
      requires: model === null ? start.requires : [...start.requires, modelOfferedCheck(parent, model)],
      private: !shared,                              // rows from above stop here; Admins from above still pass
      ...(opensWith === null ? {} : { opensWith: { kind: "view", view: opensWith } }),   // the form names a view
      things: [{ kind: AgentKind, name: "Agent", fixed: true,
        input: { model, location: start.location, standIn: input.nameFromFirstMessage === true ? name : "" } }],
    };
  },
});
```

How `making` resolves the input:
- **Each field the form left out comes from the nearest session defaults,** read as the server (the last row of
  the server's `ThingsList` of the kind, nearest last, that isn't hidden there).
  A form's prefill is never trusted, and an explicit `null` never becomes "inherit".
- **A model** is a `check` requirement the sessions plugin supplies (`modelOfferedCheck(parent, model)`, section 8):
  a new session's agents in the parent must be offered it (`SessionModels` of the parent's new agents,
  `agents: "new"`, through `listOffers`), checked as the
  server just before the make's commit, else `modelNotOfferedHere`. The maker's Use (a person) or Work (an agent) on the
  start machine is an `answer` requirement, checked in the commit. A refused make undoes A's `making` (A's `deleted`
  runs).
- **A private session** (`shared: false`) is made Private: rows from above stop at it (an Admin from above still
  passes); its maker (Admin) and its own agents (Editor) are in it from its first commit.
- **What it resolved reaches A as A's input** (through `things`), never as an `input` answer: S's make stores no
  pending input (section 8; A's input is stored with its `made` job). A's `made` (after the commit, which a refused
  make never reaches) only records the make in its maker's recent folders (a person's make; below): nothing the
  session needs comes after its commit.
- **The start location** follows **R41**: where a new session starts, either an explicit location, a permitted preset,
  This device's home, or nowhere (`startLocation`, the cases of `sessions/session.ts:startsAt`).
  "May use" (usable) is the machine rule (section 14: `checkMachine`, `machineAvailable` over the maker's answer in the
  parent, `machineAnswer`; a thing that is no machine is not usable). The home is the machine's own
  (`MachineHost.home`, section 7: This device's is the server option `home`, `os.homedir()` unless given), resolved at
  the make through the keeper (`machineHome(workspace, machine, ctx)`, `/v1/server/environments`); a connect that fails refuses the
  make, never a session working nowhere (This device's kind with no connector on the server has no home to reach:
  `nowhere`, as with no machine). A `null` location (asked, or a session defaults' stored one) means This
  device's home.

| Asked | Starts |
|---|---|
| a location | `at` it, if the maker may use its machine; else the make is refused |
| `null` | `at` This device's home, if the maker may use This device; else `nowhere` |
| left out; the defaults name a location on a machine that still exists and the maker may use | `at` it (a permitted preset) |
| left out, otherwise (no preset, a `null` one, or its machine not usable) | `at` This device's home, if the maker may use This device; else `nowhere` |
| server code making it (a plugin) | the given location as it is; else the preset if its machine still exists; else `at` This device's home |

### Agents, ids and data

- **The agents** are the main agent and its subagents, each with its own conversation (transcript), model and location.
  The party "this session's agents" (`agent:S`, `{ kind: "agent", session: S }`) stands for all of them. The things
  layer writes `(S, agent:S, Editor)` for every workspace whose workspace kind declares `agent: true`, in the make's
  commit, so it holds S's providers, tools and machines from the start. Agents follow people's rules: elsewhere they
  have only the roles an Admin gives `agent:S` (a setup agent: `(P, agent:Setup, Admin)`, section 11).
- **One id, the session's** (a `SessionId`, which passes as S's `WorkspaceId`; A's id an `AgentThingId`, `IdOf<typeof
  AgentKind>`, beside the kind and in `/v1/sessions`): parties, authors, the worker principal (`worker:<S>`), the data folder and
  the worker's address (`Session({ session: S })`) carry S. A is found by `(S, AgentKind)`.
- **A owns the session's data,** in its kind's own store (`AgentStore`, private, SQL only: nothing cached), keyed by
  thing with the session as an indexed column: A's row (desired `model` and `location`, the report fence, the observed
  run, busy count, newest message and answer, next wake, the session's stand-in name), one settings row per conversation
  with its own choice, one row per conversation the worker reported (its observed name, model, location, run and
  activity, and the `archived` flag `archiveAgent` writes, which a report keeps), and each person's recent folders
  (below). A subagent's settings row is the session's registry of subagents: its `name` (unique in the session), the
  entry a fork read up to, its tools allowlist and whether it is archived, beside its model and location ("Subagents"
  below).
  A's `making` writes A's row at the location S's `making` resolved (nothing is made on disk) before the one commit of S
  and A; its `deleted` (A goes with S, or S's make was refused after A's `making`) first stops the worker and deletes
  its data through the runner the route uses (`ServerRuntime.runner`, the wraps composed over it), then removes A's
  rows: a failure keeps the rows, so the hook's retry finds the session again, and with no runner (its plugin reloading)
  the sweep deletes the data later. S writes nothing of its own and has no `deleted` hook. There is no `SessionConfig`
  and no separate sessions store.
- **A person's recent folders** (the folder picker's Recent, section 18): the folders of the sessions a person made or
  moved, per machine, newest first, at most five per person and machine (what the picker shows; a use past them drops
  the oldest), in A's store (table `pi.sessions.recent`). A make's is written by A's `made`, after the commit (a refused
  make writes none), from the make's own values: its maker (`by`), the location it started at (A's input) and its time
  (A's `createdAt`), so a move before `made` ran, or `made` run again, changes nothing; a use no newer than the folder's
  kept one, or older than all five kept, writes nothing. A person's move writes in the move's transaction, at its
  time. Uses in the same millisecond tie and order by folder (the later name first).
  The sessions plugin's `RecentFolders { machine }` answers the person's own (`folders`, a list, whole), for a person only: no
  folder of another person's session ever leaves the server. A session made by an agent or by server code writes none.
- **The session's own agent always runs its conversations.** Its ticks on A only gate the methods: with `configure`
  (Editor), it may switch its model or move itself, through the same methods and checks.
- **Subagents' tools are their own kind** (`subagents.tools`, a toolset like `pi.tools.coding`). Its Use
  gives the `subagent` tool, so subagents can be switched on for a whole workspace from above; it configures a
  subagent's tool list only. Messages already queued for a subagent are delivered whatever happens to the subagent tools
  thing (hidden, removed); losing Use only stops offering the tool.
- **Inviting into a session** is Share, as for any workspace (Admin): an invite with a role. A Viewer reads the
  transcripts, a Participant sends and stops, an Editor configures (section 11).

### A is served on the server

Problem: session headers read every session's model and run state; if that woke workers, opening the coding app would
start dozens. Rule: the sessions plugin serves A on the server with `thingServer` over its own store; its ticks are
checked there, for people and agents alike. Reading A never starts the worker.

```ts
// sessions/agent-thing.ts: A's state is given by no tick, so the factory returns watchables, not builders
implement: ({ thing, workspace, caller, self }) => {               // A's one workspace is S
  const store = self.get(AgentStore, {});
  const runtime = self.registry(ServerRuntime);
  // the desired columns alone (`reads`): a report, which writes the observed ones, runs it not again
  const row = self.liveQuery(store.desired.one, { agentThing: thing }, { first: 1 });
  return {
    conversations: self.list("conversations", [[store.conversations.ofAgentThing, { agentThing: thing }]]).value, // whole
    subagents: self.list("subagents", [[store.subagents.of, { agentThing: thing, archived: false }]]).value,     // whole
    settings: self.list("settings", [[store.settings.ofAgentThing, { agentThing: thing }]]).value,                // whole
    model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),   // location likewise
    setModel: async (args, ctx) => {                                   // moveLocation likewise (`placedMove`)
      if (args.model !== null) await checkModel(runtime.value.host, workspace, args.model, ctx);   // offered to S
      return store.setModel({ agentThing: thing, ...args }, ctx);
    },
  };
},
```

- **Desired and observed stay apart.** `settings`, `model`, `location` are what people and agents chose, on the server.
  `conversations` is what the worker reported (run states, the model each conversation actually used). A report never
  writes a setting (nor the `archived` flag); the worker follows the settings.
- **Reports** go through `OwnAgent { session }`, an object admitted for worker S only:
  `report({ kind: "whole", ... })` or `report({ kind: "changes", ... })`, carrying run states, the conversations,
  the newest message's and newest final answer's times (`lastMessageAt`, an input or a final answer, never a run's
  step; `answeredAt`: both only forward) and the next wake
  (`wakeAt`), sent on transitions only, one at a time. The fence is decided in the report's transaction: A's row keeps
  the incarnation (Chord's `ctx.incarnation` of the reporting worker, never from input) and `seq` of the last applied
  report; an incarnation other than the one the base records for S's current worker is refused (`stale`), a new
  incarnation must start with a `whole` report (`sendWhole` otherwise), the same one applies only the next `seq`; no A
  row answers `gone`. The `seq` is the server's: the current worker's report at or below the stored `seq` answers
  `behind` with it, and the reporter goes on after it with a whole report. That covers a reporter restarted on the same
  worker (a reload of the sessions facet: the same incarnation, counting from 1 again) and one whose answer was lost; a
  report whose answer didn't arrive (applied or not: unknown) makes the next report whole. A report the old reporter
  still had under way then arrives behind, so the restarted reporter's whole report is the last applied. The rail's last
  activity is `lastMessageAt`, never the time a report arrived. The reporter also follows the session's settings: a move
  changes only them, and the next report reads each conversation's location again.
- **Conversations:** the main conversation (A's `main`) is known from the start. A new conversation can be configured
  once the worker reported it, which `spawn` does before it returns.
- **Conversation keys:** the agent thing, `OwnAgent` and `SessionSettings` name a conversation by its
  `ConversationKey` (`str<ConversationKey>({ max: 20, pattern: "^[1-9][0-9]*$" })`, branded; a table's
  column stores it as `str<ConversationKey>()`, the pattern checked at the wire): Durable's `ConversationId` as decimal
  text, its one spelling. `conversationKey(id)` (`/v1/harness`) turns one into the other (the agent's `location__move` tool,
  ERNDL-1417, planned: `conversationKey(api.conversationId)`).

### Who is main

Problem: a switch of the session's tree or an edit and resend (not built yet:
[ERNDL-1632 Forks and the session tree](https://linear.app/earendil/issue/ERNDL-1632)) makes a Durable fork of the main conversation, which gets
a new id, so "main" moves off conversation 1. Rule: the main conversation is a choice on the agent thing, like a
conversation's model or location: A's `main` (stored on A's row, the server the one writer; Durable's root at the
session's make, and for sessions stored without it), changed with `setMain` (Configure; the tree's switch of ERNDL-1632 is to call it).
Nothing stores another id for it, and nothing reads conversation 1 as main.

```ts
agent.main.value                                      // the server, a tool (A's `main`; `null` while A's row isn't read)
useMainConversation(session)                          // a page: `undefined` until A answers it (`/v1/web/sessions`)
settings.main                                         // the worker: `SessionSettings.main`, followed from A
await topLevel(api, context)                          // "is the caller a subagent": its record's owner, never its id
```

- **On the worker** the sessions plugin publishes A's `main` in `SessionSettings`, as it publishes the conversations'
  models and locations: a send without a conversation goes to it, the session's model goes into it while it has none,
  the session's location is its, the reporter follows and reports it, and the session is named from its first input.
- **On the server and the page** a choice for the main conversation is taken before any report names it, a move of it
  moves the session's default and a model for it is the session's default too (the store decides, by A's `main` in the
  write, one write for both), and the session's views draw it
  (`useMainConversation`; their loading rows until A answers, so no other conversation's transcript is ever drawn in its
  place).
- **Top-level by its record:** what only the session's top-level conversations may do (`scope: "main"`, the session's
  own fields of `pi__sessions__session__edit`) checks the calling conversation's record (`owner` unset), never its id.
- A fork of the main conversation gets a new id, its own inbox, `pi.usage` and `pi.provider`, and Durable copies no
  task: the subagents' anchors and carriers stay where they were made, and their reports go to the main conversation
  A names when they deliver. A whole-session fork (a new session) takes no subagents with it.

### Subagents

Problem: a session's agent often needs helpers working beside it (a review, a parallel audit) that it can message
again, stop and drop, and a person must see what they do. Rule: a subagent is a conversation of the session, owned in
Durable by a background anchor task of the conversation that spawned it, and registered on A (its per-conversation
row: its name, unique among the session's subagents not archived, its model, location and tools allowlist, a fork's
entry, a one-shot's reply schema).
Whether it is archived is its conversations row's `archived`, the one place: A's lists split by it (`conversations`,
index `by_archived`; `subagents` and `archivedSubagents`, index `by_subagents` over the row's `subagent` flag, which
`addAgent` writes with it), and the worker gets the archived ones' keys in its settings. A's rows of the main
conversation and of a registered subagent are the server's: no worker report removes them (a report sent before it saw
a registration or a move of main included); `setMain` refuses a subagent. The main agent manages them through one direct tool, `subagent`, in every conversation
(the subagents plugin, `pi.subagents`; its kind `SubagentToolsKind`, `pi.subagents.tools`, seeded in Pi: Use gives the
tool), each action checking who calls it:

```ts
subagent({ action: "spawn", name, task, context: "fresh" | "fork", model, location: { machine, folder }, tools, wait | once, schema })   // wait, once, schema: a script's
subagent({ action: "send", to: "reviewer" | "main", message, wait })   // main → subagent (restores an archived one); a steer
subagent({ action: "answer", name })   // now, never waiting: { state: working | idle | failed | stopped, text?, result? }
subagent({ action: "configure", name, model, location, tools })          // main only; null: inherited again
subagent({ action: "stop", name, archive })                               // main only; no report of its own stop
subagent({ action: "list", archived })       // { agents, tools }: tools the main agent may give, one line each
```

- **Spawn, in order:** in one Durable commit the conversation (made, or forked at the entry before the caller's
  current run's first, `pi.live.run.first`) with its anchor, idle, and the anchor's carrier task carrying the task;
  then `A.addAgent` (one write: the name and the first choices, each checked as its own method checks it; agents only;
  a refusal aborts the anchor, its conversation and carrier with it); once the worker applied them, the task is
  submitted (by the call, and by the carrier: one request id, admitted once, so a restart in between still delivers
  it; a script's waiting spawn leaves it to the carrier). A model the session's model providers don't offer is refused
  by `addAgent` (at `configure`, by `setModel`): "model … is not offered to session …". One they offer that the session
  hasn't used yet needs nothing more: once A's row names it, the worker fetches its definition, as for any model its
  settings name, and readiness waits for it. A subagent never runs on another model than the one asked for: a model
  still missing on the worker once it is ready (a kind without request code there) is never submitted; the spawn
  answers "It never ran: … the task was not sent." and the carrier reports it, as after a restart. A spawn cut off
  before A's row leaves an anchor no row
  names: the worker ends it, its carrier with it, when the harness opens. Names are unique among the subagents not
  archived (A's `addAgent` refuses a name one of those holds; a restore of an archived one whose name another took
  is refused too).
- **Reports:** each message an agent sends a subagent (a spawn's task, the main agent's send, a sibling's) is carried
  by a carrier, a background task of the sender's conversation (a spawn's, of its anchor): it submits the message (a
  steer, `onAbort: "keep"`) and parks on the submission's settlement (`notify`). Sent without `wait`, its answer comes
  back to whoever sent the message: the carrier reports what it came to, as a steer, `onAbort: "keep"`, to the sender
  (the main agent's message: to the main conversation A names then), in the commit that ends it (a replay after a
  restart reports nothing twice), as an input by the subagent (`<sender kind="subagent" …
  outcome="answered|failed|stopped"/>`). An archived sender gets it written into its transcript, starting no run and
  not restoring it: its model reads it with its next input. A message to the main agent needs no carrier. An answered
  run reaches each sender of its messages once however many of them it took (main's message and a sibling's in one run:
  both hear it): the subagent's conversation keeps the newest answer delivered to each sender (a Durable document,
  `pi.subagents.delivered`, by sender: `main`, or the subagent's conversation), and only a newer answer is reported,
  verbatim. A failed input reports what ended its run
  in full (the settlement's reason and detail; a missing model's name from `pi.live`), each input of a failed run for
  itself. A person's Stop (and an archive's) is reported to each sender once ("The user stopped this subagent."),
  however many inputs it ended: p4 counts each such stop in the conversation's `pi.sessions.stops` before Durable's
  abort (`stopConversation`), and the subagent's `pi.subagents.delivered` keeps the count reported to each. An input withdrawn
  before it ran says nothing, nor does the main agent's own stop: it quiets every carrier of the run it stops, and only
  what its abort ended (an answer that lands first is reported). A tool's error never ends a run, so it is never
  reported; a spawn's task not sent (its model not on this worker after a restart) says so instead. A person's message
  gets no carrier.
- **Waiting (scripts):** `wait: true` on spawn or send, in a code-mode script (a nested call; a model's own call with
  `wait`, `once` or `schema` is refused: its answers come to it as messages; `once` on a send is refused: "once is for
  spawn"), makes its carrier answer instead of report: the call waits for the carrier and resolves with `{ text }`,
  `{ result }` (a spawn with `schema`) or `{ error }` (what ended the run); the carrier marks the answer delivered, so
  no report repeats it; the subagent stays. A subagent can't wait for itself (refused before anything is sent: its
  message would wait behind the run that waits for it). `answer` reads the latest answer now, in one commit: working
  while a run is under way, never a tool step's words as its answer. A subagent's final answer is its report: the fixed `senders` section tells it so, and
  that `send` is for questions and notes while it works, never the result.
- **Messages between agents** are inputs with the author `{ kind: "conversation", conversation, name, main? }`
  (`main: true` when the sender was the main conversation as it wrote, whatever is main later: what the page shows whole
  in a subagent's transcript, as written):
  a message is a message (its text says whether it asks). Every one is a steer (`whenBusy: "steer"`), the main
  agent's, a subagent's and a report alike: it reaches a busy receiver at its run's next step, never waiting for the
  run to end (a person's message keeps the composer's choice). A subagent's message to an archived sibling is refused; only the main
  agent's send restores one (and a person's, below). `main` names the main agent in a send: no subagent takes it.
- **Tools:** a subagent's allowlist (`setTools`, the main agent's only: people are refused) is its Durable tools filter,
  made by the harness from the tools installed now: the direct tools it names, a named namespace's tools, code mode
  (its tool and section) only when it names `codemode` or a namespace (`["read"]`: read and subagent;
  `["read", "codemode"]`: those and code mode; `["read", "pi__markdown_documents__document"]`: read, subagent, code mode and the
  namespace), `subagent` (and a one-shot's `reply`) always; `[]` leaves `subagent` alone; none: everything the main
  agent has. Namespaces are granted whole: a member's own name grants nothing (an exact name matches only a tool the
  model calls). `spawn` and `configure` store only the names that select something the main agent offers, so what
  they answer is what applies: exactly what each subagent got (`tools: ["read", "subagent"]`), as `list` says it to
  the main agent, and `list` offers `codemode` among the tools to give; a subagent's `list` says each allowlist as
  given (`null`: none, everything the main agent has). A subagent changes its own model, thinking and location
  (`pi__sessions__session__edit`), never its tools.
- **One-shot:** `once: true` on a script's spawn waits as `wait` does, and its carrier archives the subagent once it
  answered (with a schema, after the last ask), or once it ended without sending the task (its model gone after a
  restart), which frees its name, whether or not the script still waits. `schema` (a JSON Schema of an object), on a spawn with `wait` or `once` only ("schema needs
  wait or once (from a script)"; a send's is refused: "schema is for spawn"), gives it a direct `reply` tool of its own
  whose parameters are the schema (Durable checks them as for every tool); the run ends after the round in which a call
  passed (whatever else that round called: an `afterTools` hook's task ends it) and the call resolves with
  `{ result }`; a run without it is asked once more. Without `schema` there is no `reply` and no second ask: the
  answer is its final text.
- **Settings:** `configure({ model: null })` drops the subagent's own model: it takes its owner conversation's model
  again, as at its spawn.
- **Archive** stops a subagent's work as a person's Stop does (`stopConversation` on the worker), then withdraws what
  stays queued, kept inputs too (`emptyQueue`: nobody places a put-away conversation's queue; queued writes stay); Durable's
  Stop of the main conversation never reaches a subagent (the background anchor is a boundary). No cap: subagents run
  on the session's one worker and share its budget; people see and stop them.
- **On the page**, all read from A on the server (never waking the worker), in the session's own
  view and the coding app's frame alike, each of which places the subagents plugin's tokens and provides its
  conversation opener (section 18, `OpenConversationProvider`):
  - **The bar** (`SubagentsBar { session, conversation }`), one line in the transcript's dock right above the composer
    of the conversation shown, the main one's and a subagent's alike, hanging with the composer's field, while the
    session has subagents, archived ones too (nothing in a session that never had one): in a subagent's view "Main"
    first (Elanor's soft chip; its press goes back to the main conversation, as ‹ does), then one summary chip (Elanor's
    soft chip). While any subagent runs, the agents' working mark (`WorkingMark`, section 18) runs and it counts them
    ("Subagents · 3 running"); at rest the same mark, still, its six dots alike, and how many there are ("Subagents ·
    8", the title muted); failed ones counted in either ("· 1 failed", the negative colour); one subagent by its name
    (at rest its name alone); with every one archived "Subagents · all archived", the list's archived fold open. A run
    that ends keeps the running look 1.5 s, so a subagent steered on at once never flickers it; a start shows at once.
    It reads A's `subagents`, `archivedSubagents` and `main` alone, so the main conversation's activity renders none of
    it. Its press opens the list.
  - **The list**, in Elanor's popover over the conversation at every width (as the model picker's lists, `usePopup`:
    Escape, a press outside and Back close it, the focus back on the chip): as wide as the composer's field, above the
    chip as far as the chip is from the field, at most about nine rows high (a title and eight rows of a finger's
    height: 9 × `size.x-large`) and never more than the room above, scrolling past them; never moving the transcript or
    the composer. Every line starts where the composer's words do (the composer's text inset) and ends as far from the
    popover's other edge. Its title names it ("Subagents"); in a subagent's view Main first, the way back (its time and
    what it does); then the subagents grouped by what their runs came to: Failed, Running (busy, or starting before its
    worker first reported it), Done (answered or stopped), each group under its label, running first then by last
    activity, newest first; a group alone drops its label unless it has an action. A row is two lines with no mark
    before the name: the name (a fork's icon after it when forked, `CallSplitIcon`) and its time at its end (while it
    runs the working mark and how long its run has gone on, counting each second; else `TimeAgo`); then what it does
    (its step and step count: thinking, running its tools, compacting; starting; answered; stopped; failed with
    Durable's reason in the negative colour) and its model where it differs from the main one's. The shown
    conversation's row is selected (`aria-current`, the selected fill). Its press closes the list and opens it: in a
    tab of the session's area beside the conversation shown where the host has one (the coding app's frame:
    `SubagentPane`, below), else in place; Open in full view (on hover and keyboard focus beside Archive, always where
    there is no hover; where a press opens a tab) and Main open it in place.
    Archive (A's Archive tick) shows in its time's place on hover and keyboard focus, always where there is no hover;
    Archive all for Done with two or more (not while a name filter is typed). Past eight a name filter on top. The
    archived ones are one more section at the end, its label a fold (`archivedSubagents`, read whole, as the bar holds
    it), open from the start while every subagent is archived, each with Restore. Stopping is the subagent's own composer's, as for the main one. Not in the rail.
  - **A subagent's tab** (`SubagentPane`, the subagents plugin's side entry, `opens: "open"`, a tab per subagent:
    `~side/pi.subagents.pane/<conversation>`): its transcript over its composer beside the conversation the area
    shows, so the person watches it work and writes to it without leaving where they are; named by the subagent's
    name (its `tabName`, from A's `subagents` and `archivedSubagents`). The summary's list, a call's chip and a
    report's sender line open it (`OpenConversation`'s `"beside"`). Its answers mark nothing read.
  - **A subagent's view** is the session view bound to its conversation: the address's piece `~c/<conversation>` (a
    history step; Back, or ‹, returns to the main one), its area's own views after it (`~c/7/~side/pi.files.pane/…`).
    In the coding app's frame its header names it with a breadcrumb (`SubagentTitle`: ‹, the session's name (a press
    goes back to the main one too) and the subagent's, not editable; ⋯ Archive, or Restore once archived; its name and
    whether it is archived from its `ConversationChoice`), then where it works (`SessionLocation` with
    its `conversation`: the folder picker with Configure), then the same header items and "+" menus as the main
    one's, each given the conversation (`SessionPartProps`, `SidePartProps`), so Files opens at its folder (its run's,
    else its chosen one, also once archived); its area (panes and tabs) is its own, stored per person, device, session
    and conversation, so going to a subagent and back shows each one's layout again. The session's own view (no
    header) shows the breadcrumb and its location on a line above the transcript. Its composer ("Message reviewer…",
    its model picker for its conversation, from its `ConversationChoice`; an archived one's says "Sending restores this subagent" to a reader with
    Archive, whose send restores it first; a reader without Archive gets no composer there). Only the main
    conversation's answers mark the session read.
  - **Their messages in the main transcript** are messages under their sender line (a press on it opens the
    subagent's view, an archived one's too), their words agent output: drawn as Markdown, as an answer's, cut at
    about four lines under Show more; the main agent's messages to a subagent show
    as written in its transcript (by the author's `main`, as written). The `subagent` tool's card says what a call did to which subagent, its verb and
    the subagent's chip (a robot and its name: "Messaged [helper]"); the chip opens the transcript of the conversation
    the call resolved.

### The session's row facts

Lists never read A: they read the session as a row of the things layer's World (the session's `touchedAt`,
`attention` and summary; section 14), which A's kind publishes after its own commits:

```ts
// sessions/contract.ts: what every list shows of a session, to anyone who sees its row (nothing a tick guards)
export const SessionSummary = defineSummary({
  version: 1,
  schema: obj({
    run: oneOf("idle", "busy", "failed", "stopped"),              // the main conversation's RunState kind
    reason: opt(str({ max: 200 })),                              // a failure's or a stop's reason, never its detail
    busy: int({ min: 0 }),                                       // conversations with work in the foreground
    answeredAt: int({ min: 0 }),                                 // the newest final answer's time over the top-level
                                                                 // conversations (no tool call, words or thinking)
  }),
  fields: ["run", "busy", "answeredAt"],
});
// the facts, from A's row
touchedAt = lastMessageAt || createdAt
attention = run.kind === "failed" ? "failed" : busy > 0 ? "working" : "none"
```

The World's `attention` keeps `"needs-you"` as a value; a session sets it nowhere until a design gives it a producer.

- **Published after A's commit, by one publisher** (`FactsPublisher`): an applied report asks it before it answers. A
  session's publications run one at a time, each reading A's row as committed and the World's facts of the session
  (`Things.factsOf`, keyed reads of the World's cached lines, no SQL) at its own turn, and writing (`setRowFacts`,
  `Things.setFacts`) only when they differ. So the last publication always shows the newest committed row, a refused one
  is made by the next (it still differs), and a change the World already shows writes nothing. A new session shows no
  summary until its first report or the next start pass.
- **Healed at start:** once the sessions plugin's server part is live, one pass over A's rows compares each with the
  World's row and asks the publisher only where they differ (the publisher reads the row again at its turn), so a crash
  between a report's commit and its publication leaves no stale row.

### A session's name

Problem: a person starting a session doesn't know its name yet; naming it from its first message saves them choosing
one. Example: Ann makes a session from the add sheet, which asks no name, and sends "Fix the login bug on Safari": the
rail shows that, not "Session". Rule: a session made with `nameFromFirstMessage` keeps the make's name as
its **stand-in** on A's row (`standIn`); its main conversation's first input renames it while it still has that name.
A name someone chose (the agents' make tool, server code, a person's rename after the make) is never replaced.

- **The make:** the session's `making` gets the make's own name (`WorkspaceMaking.name`, section 8) and hands it to A
  as `standIn` (`""` without the flag); A's `making` writes it with A's row.
- **The worker** follows the main conversation (the one follow its readers share) while `OwnAgent.naming` is true and
  finds its first input in Durable (`pi.harness.input`, reading entries oldest first, each once), whoever sent it and
  however; an input committed before a crash names the session at the next start. It calls
  `OwnAgent.name({ name })`: the said text (mentions as their words), each run of whitespace and control characters
  one space (a name is stored text, which refuses NUL), trimmed, its first 100 characters, never half a surrogate pair
  (`""`: it gives none, and the stand-in stays).
- **The server** (`OwnAgent.name`) renames S, as the server, if its name is still the stand-in, then clears `standIn`
  either way (`naming` turns false). A person's rename before the first message, or the agents' own
  (`pi__things__workspace__rename`, section 6), differs from the stand-in and stays. Safe to repeat. The read of the
  name and the rename are two steps: a rename landing between them is replaced (accepted; closing it needs a rename that
  checks the name it replaces).
- **Sessions stored at version 1** have no stand-in (`pi.sessions.agents` version 2 adds `standIn` with `""`) and are
  never renamed.

### Archived

Archiving S is the parent's `Workspace` (section 8; archived means unreadable until restored).
What the session does with it:
- **Its work freezes once S is not held:** `OwnAgent` admits worker S only while S is a workspace of the World
  (the server's `Gives { S, server }` answer, which an archived or removed workspace doesn't have); when S is archived
  (or removed) it is denied, the worker's settings publish `SessionSettings.ended`, and the harness closes Durable and
  stops the worker. Durable's close starts nothing (an abort would enable scheduling first, so a harness not resumed yet
  would start work at the end): once it resolved, no invocation runs; the tasks it stopped are written back as pending,
  with no outcome, and queued inputs stay queued. Background work (subagents) freezes the same way. A send
  is refused from the end on, also one whose conversation lookup returns after it. The end is the worker's own,
  irreversible: whoever sees it first calls `WorkerRuntime.end` (the sessions plugin's follower as it publishes `ended`;
  the harness too), and from that call the worker is `ending`: it takes no plugin reload or apply, a restore erases
  nothing, and the harness starts nothing (no part, effect or resume; a harness opening then closes what it opened). The
  end runs the steps registered with `atEnd` (the harness's close of its parts' watches and effects, its wakeups and
  Durable, the join owed; registered before its open starts and taken back only once that close settled, so an end at
  any point waits for it; the close, a failed open's included, runs under no caller's context, whose cancellation ends
  only that caller's wait) under the worker's own context, which no reload or object's end cancels, then stops the
  worker. A restore reaches a new worker.
- **Nobody reaches an archived session:** no hold reaches it and no route starts its worker; its transcript is read
  again once it is restored. A's rows stay in A's store; its World rows leave with S and come back on Restore.
- **A restored session** gets a worker at its next send, when it is opened, or at the next start pass (below); it
  opens Durable and resumes where the work was, as after any worker stop: a run goes on (a replay-safe tool call runs
  again, an unsafe one is answered as interrupted, a generation is retried), then the queued inputs. A session that
  should come back idle is a later, explicit abort after the reopen.

### Models and locations: one writer

- **Every explicit choice goes through A's `setModel` or `moveLocation`,** spawn included. Agents get `configure` on
  their own A (they are Editor of their session), so choosing a subagent's model and moving a conversation (where
  Work allows) work as on main. There is no worker-side config write.
- **Scope:** with `conversation`, that conversation (it wins over the default; `location: null` undoes a move, so it
  follows its owner again); without, the session's default for new top-level conversations. A new top-level
  conversation is made with the default as it is then, so a changed default reaches the conversations made after it
  (and a main conversation that has no model yet), never one that has a model; nothing is resolved at a submit.
- **The agents read and edit their own session** with `pi__sessions__session__read({})` and
  `pi__sessions__session__edit({ name?, model?, thinking?, location?, shared?, opensWith? })` (the sessions plugin's
  tools on the session kind, behind code mode): the fields Session defaults have (what a session starts with is what
  it then has), plus its `name` and a `thinking` level alone. `edit` changes only the fields given, each through the
  method that owns it, as the agents: `model` and `location` through A's `setModel` and `moveLocation` (Configure);
  `name` and `opensWith` through the session's `Workspace`'s `setName` and `setOpensWith` (Rename); `shared` through
  `setPrivate` (Share, Admin). The main agent changes the session: its `model` and `location` are the session's default
  for new top-level conversations and the main conversation's own, as a person's pick in the header does; a subagent
  changes only its own model and location, and is refused the session's other settings. `location` is `{ folder,
  machine? }`: `folder` a full path, `machine` a machine's id or a name exactly one machine of the session has (left
  out: the one the conversation works on), so a Session defaults' `{ machine, folder }` passes as it is; `null`:
  nowhere. Every tick is checked before the first write, so a field the agents may not change refuses the call with
  nothing written; each field is its own commit, the server's checks first (a model the providers don't offer, the
  machine rule and Work there). A model choice is one value (plugins.md §2's exception): `thinking` alone keeps the
  model the calling conversation runs on now (Durable's `agent()`, which follows A's row once the worker applied it), as
  the composer's picker writes the whole choice from A's row and its pick in flight; of two changes at once the last
  commit wins, so the tool asks for model and level in one call. `model` takes a model mention's `provider` and `model`
  with a level, `thinking` a level. It answers the settings as written and `note`, when they apply: a model and a
  location from the conversation's next tool call or request, later calls of the same script too (a move "You work in
  <folder> on <machine> from your next tool call or request."); an agent's move records no recent folder (a person's does). `read` and `edit` give
  `model` and `location` as the calling conversation's own, else the main conversation's, else the session's. No
  transcript entry is written for a model change: each answer records the model that gave it; a move's card says the
  folder.
- **Spawn with an explicit model** creates the conversation, reports its id, and commits `A.setModel` for it before its
  first message is dispatched. A refused or interrupted setup refuses the whole spawn, so a subagent never starts on
  the inherited model.
- **The worker follows the choices** through the sessions plugin's `SessionSettings` (base-internal, section 19,
  contributed from `OwnAgent`'s `settings`, the session's model and location, and `choices`, each conversation's own,
  a whole list the worker follows; a change of the defaults alone keeps the choices' map, so no conversation's entry
  is applied again): it makes each conversation's agent in Durable match them with Durable's
  `configure`, which applies from the conversation's next request, also in a run under way. A model is written only
  once the session's providers offer it (Durable ends a run whose model it doesn't know with `no_model`; it doesn't
  wait), and until then the conversation keeps the model it has. A conversation's own compaction is written as chosen:
  `null` clears it (back to the run settings), an absent one leaves the agent's (a subagent keeps the one it
  inherited). A conversation with its own entry follows it: change it through A, as a change made in Durable directly
  is overwritten. A submit or a resume configures nothing; each waits, as for the holding, until the worker has applied
  the current settings.
- **A move applies at once:** the harness reads the conversation's location from the settings at each call for its
  environment (Durable's `env`: each tool call, each request's sections), so a move, by a person or by the agent,
  applies from the conversation's next tool call or request, also in a run under way; a call already running keeps the
  environment it got. A script's later calls take the new place too: an agent that removes its worktree and moves back
  runs its next command in the folder it moved to. A subagent with no location of its own follows its owner's the same
  way. The worker's settings have the move before the move's call answers (Chord: a call's answer follows its state),
  so the agent's own next call sees it. The changed `machine` section reaches the model at its next request.
  `OpenHarness.location` answers the same, so the reporter's `conversations` row shows it.
- **The agents move themselves** with `pi__sessions__session__edit`'s `location` (above): the main agent moves the
  session, a subagent only itself, from the conversation's next tool call or request.
- **Checks:** A's admission gives the method (`configure`, `archive`); A's writes check the rest,
  before their transaction (`choice-checks.ts`): a model the session's model providers offer (`SessionModels`, held as
  the server, through `listOffers`; `null` always); a conversation of S (A's `main`, or one the worker
  reported); for a move, the machine rule (section 14, `checkMachine` over `machineAnswer`) for the caller, and Work
  there for S's agents. A coordinator
  moving another session's agent needs its own `configure` on that A and that session's agents' Work.

### Reaching the worker

- **`SessionAccess { session, callerKey }`** (flat params, a server projection the base declares and the sessions plugin
  serves) resolves S → A: it finds S's fixed agent thing, checks that S is a `pi.sessions.session` and A
  an `AgentKind`, and answers `null` or `{ agentThing, ticks }` (an `AgentThingId`) from `callerKey`'s answer on A (the
  ticks with every tick they give: Send alone answers `["read", "send"]`). The route to the worker, the worker's
  method-by-method checks and the admission of `SessionModels { workspace, agents: "own" }` use it; a worker object
  admits from it with `admitBySessionAccess` (`/v1/worker`). Neither it nor a restore wakes the worker. The worker's own
  catalog and the start pass need no tick on A and stay separate.
- **`callerKey` never comes from input.** Trusted admission code fills it from the principal of the hold being decided
  (the person behind a Transcript call, the page caller at the route). The server enforces main's asking rule
  (`things/answer.ts:mayAsk`): a person asks only about themselves, worker S only about subjects in S, the server about
  the routed subject.
- **The worker's objects stay on the worker,** as on main: the sessions plugin's `AgentConversation { session,
  conversation }` (`pi.sessions.agent-conversation`, drawn by the transcript plugin; one conversation: Durable's
  conversation view, earlier pages, an image's bytes, `submit`, `withdraw`, `returned`, `take` and `abort`) and the conversation objects
  check their caller's ticks on A (`read`, `send`, `stop`) through `SessionAccess`: `host.serve(AgentConversation,
  factory, { admit: admitBySessionAccess(AgentConversation) })` grants each of its ticks, named like A's (`read` gives
  `view`, `entries` and `image`; `send` gives `submit`, `withdraw`, `returned` and `take`; `stop` gives `abort`), when the caller's answer
  carries it (every tick on A includes Read, above, so every holder reads). Behind it one local object per conversation
  follows Durable's view once (`self.follow(harness, ...)` across the harnesses the worker opens), however many people
  read it, and maps it once to images as references (`ImageReference`: the type, where its bytes are, `ImageRef`, and
  its size; `image(ref)` answers the bytes) and with each input's mentions' expansion blocks emptied in place (section
  6, "Mentions"); a key of no conversation of S answers `view: null` and refuses the methods. `submit({ parts, whenBusy,
  requestId })` (`Send`: words and mentions, at most `MENTIONS_MAX` mentions, the said text they make at most `SAID_MAX`
  characters and not blank; `whenBusy` (`WhenBusy`) how it reaches a conversation that works, Durable's: `steer` at its
  next step, `followUp` once its run ended) records its caller as the input's author (a person by id and name, section
  6, "Who sent an input"), has the mentions plugin's `Expansion` expand its mentions as the agent inside the harness's
  submit, after its one `ready` and by its one deadline (section 6, "Mentions"), its request id that person's own; it
  and `withdraw` are the methods `admitBySessionAccess`'s grant to the session's own worker and the server doesn't open:
  Send is the people's tick, so they refuse them (`forbidden`), and their code submits through `SessionHarness` with an
  author of its own. `withdraw({ item })` (`Withdraw`: a queued item's id in Durable's `pi.inbox`) takes back a queued
  input, only its sender's (the item's author is the caller, by person), never a Stop holder's (Stop withdraws every
  person's typed queued message at once, each kept for its sender's composer to take back, `returned` and `take`, and
  keeps a widget's send queued; one person's message is theirs alone), through
  Durable's abort of a queued submission:
  `withdrawn`, or `gone` when it is not queued (the run took it, or a Stop withdrew it), nothing changed. The worker
  follows its settings through the sessions plugin's `SessionSettings`, contributed from `OwnAgent` (above).
- **A worker's live state, without waking it:** a page's hold on a worker object starts the worker and keeps it up.
  State a page only shows while the worker runs (the mcp.json Settings part's servers) goes the other way: the worker
  holds an object on the server for its whole life and reports to it; the server keeps the last report in memory with
  the reporting worker's incarnation (`ctx.incarnation`) and shows it only while `host.references` lists that worker's
  hold (Chord's presence: an idle stop or a killed worker's dropped link removes it in that batch), else `null`. A
  `missing` member on the reporting object tells the worker to report again (a reload of the plugin on the server lost
  the report). Pages hold only the server's object (the mcp plugin's `file-board.ts`).
- **Routes are checked before any wake:** a page caller needs an answer on A, so a visitor present in S without a tick
  on A can't wake its worker. The server's own paths (the start pass, inbox deliveries) are separate. A route from one
  session's worker to another's is refused.
- **The rail never starts a worker:** it reads Selections (section 20).

- **Other plugins' server code finds the sessions there are through a Selection** (section 14), held as the server: the
  backup registers `LiveSessions` (`kinds: [SessionWorkspace], depth: "everything", sort: []`: every live session, in id
  order) and its catch-up walks it a page at a time (`SelectionList { screen: "pi.backup.catch-up",
  selection, workspace: PI_WORKSPACE }`, then `more`); an archived session is no row. Whether a session exists, archived
  or not, is `Things.archivedOf({ workspaces: [session] })` (the backup checks a session's first report with it).
  Neither starts a worker. Starting one is holding `SessionStart { session }` as the server, as the start pass does
  (below).

### Who is here

A session shows who else has it open now (the coding app's header, section 20). It is Chord's presence (Chord's
design §19), in two objects the sessions plugin serves on the server, so a join sends every viewer a number, never the
list:

```ts
// sessions/contract.ts
export const SessionPresence = sessionsPlugin.remote("presence", {        // held by every page showing the session
  version: 2, params: { session: SessionId }, hostAddress: () => Server(), admission: obj({}),
  state: { count: int({ min: 0 }), first: arr(PresentPerson, { max: FIRST_HERE }) },   // FIRST_HERE = 4
}, { linger: false });                                                    // a page that leaves is gone at once
export const SessionHere = sessionsPlugin.remote("here", {                // held only while a list of them shows
  version: 2, params: { session: SessionId }, hostAddress: () => Server(), admission: obj({}),
  state: { list: listOf(PresentPerson) },                                 // everyone by name, one whole list
}, { linger: false });
// a page: holding the presence is being here
const presence = useHeld(SessionPresence, { session }, ["count"]);
const others = presence.kind === "ready" ? presence.held.data.count - 1 : 0;
```

- **Who is listed:** the host's list of the references to `SessionPresence` objects (`host.references`): one entry per
  tab from its hold's first allow until it is released, its link drops (a closed tab, a lost connection) or its
  admission turns to a denial. Each person once however many tabs, by name (`PresentPerson { person, name }`, the
  name as signed in). Nothing is stored, sent to say so or timed; a phone switching networks leaves and comes back.
  A page's reference never lingers (`linger: false`): a reader who stops showing the session (its view gone, another
  screen) leaves at once, and the session's own view outside the coding app holds it as the app's frame does.
- **What a holder gets:** `SessionPresence` says how many (`count`) and the first four by name (`first`: an indicator's
  three faces of others besides the reader, who may be one of them; the page leaves the reader out); `first` stays
  the same array while the first ones are the same, so a join further down sends its holders only the count.
  `SessionHere` lists everyone by name, whole (the people here are at most the people let in, and its one screen shows
  them all), live, over an ordered member of the session's people that tells a join or a leave as that row alone
  (`sortedSplices`): held only while someone looks at it (the Share sheet's people here now, marked in its one list).
- **Who may hold them:** anyone let in on the session's agent thing (`SessionAccess`'s answer, live), so a revoked
  invite or a removal (Remove from here) denies the person's holds and takes them out for everyone; the server too,
  never a session's worker. Holding the presence is the only way to be here: the list can't name someone who isn't.
- **Cost:** one host-wide object groups the references by session once per change (bind or release); each session's
  views read their session's row, kept as the same array while its people are unchanged, so a change in another
  session tells their holders nothing. 300 people joining one session one after another: 45,450 messages from the
  server to their tabs (each join tells everyone already there), 0.9 MB in all (7.3 MB when every holder got the
  whole list).

### Keeping a session's work going: the start pass, the sweep, the folder

Problem: a session's agent may be mid-run when the server restarts, or may sleep until later (a retry's backoff, a
scheduled turn: Durable's sleeps), and nobody may be watching it. Example: Deploy fix's agent sleeps for 20 minutes
before it retries a request; nobody has the session open. Rule: the worker keeps itself up while it has work, and the
server starts it once when it could have lost it. There is no waker on the server.

- **The worker stays up while it has work:** while Durable has a task that can run or runs (`wake().active`) or a sleep
  with a deadline (`wake().at`), the harness counts the worker busy (`WorkerBusy`), and its own timer, armed for the
  earliest sleep, wakes the sleep when it is due. A conversation whose run is busy but whose work is all parked (a call
  a gate holds for an answer, a script waiting on such calls) is not work: Durable reports neither, and the worker
  stops after its idle time (5 minutes), as for any idle worker, with the run still busy in its transcript and its
  row; delivering the answer holds the worker, which starts it again. The cost: a session that
  sleeps until a far time keeps its worker up until then. The reporter hands each change of the earliest sleep's
  deadline to A's row (`wakeAt`).
- **One start pass when the runner the route uses changes** (a runner appears: the server's start, the runner plugin's
  reload; or a wrap over it changes): first the sweep, then every session whose A row reports work (a conversation
  working) or a wake set (A's `pending` index column), each once, archived ones skipped (`Things.archivedOf`), at most
  four starts at once; each worker arms its own sleeps again. Starting is holding the sessions plugin's worker object
  `SessionStart { session }` until it answers. The pass reads A's own rows, never the World's `attention` (a projection
  published after A's commit, without `wakeAt`).
- **One pass at a time, for the runner now:** a change of the runner or the wraps abandons the pass under way. Every
  runner call takes the pass's context (`WorkerRunner.stored(context)`, `remove(id, context)`: an abort lets its caller
  go at once, the work goes on, and nothing is deleted after the abort), so a replaced runner's call holds up nothing.
  A pass that fails runs again after its routine's backoff.
- **No order between a start and a sweep is kept across passes, and none is needed:** the sweep deletes a session's
  data only when it has no A row, and every start (a pass's, or the route's for a caller) is of a session with one, its
  row written by A's `making` before the commit that made S. A start the route retries on a new runner before that
  runner's sweep loses nothing (one extra hold, at a runner change); a start of a page read before a removal leaves data
  with no row, which the next sweep deletes.
- **The sweep:** worker data the runner keeps for a session with no A row is deleted, each reported.
- **The folder** is the session's location, never made and never deleted with the session: This device's home unless
  a folder was asked or preset.
- **Later, a waker on the server** ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them
  (takes over Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414), planned): the server takes over
  sleeping sessions' wakes (Durable's `onWake`), so a sleeping worker stops when idle and is started again when its
  sleep is due.

---

## 10. People: persons, groups, invites

People change persons, groups and roles on the page, as themselves, through `Workspace` and `Group`; the checks are the
things layer's, by roles. The server-side writes behind them
(`People.makePerson`, `makeGroup`, `addToGroup`, `removeFromGroup`, `Things.setRole`, `unsetRole`, `setPrivate`,
`invite`) are internal to the things layer. Server code of other plugins reads names
through `People`'s named query `persons.ofIds({ persons }) → { person, name }` (a list's authors). A sign-in provider can
also enroll Pi people from a verified roster through `SignInFlow.syncPeople`, without issuing sign-ins or granting
roles. The things layer records scope membership with the enrolled person in one write; sign-in associates the
verified subject with that person. Removing a local person clears every enrollment naming them in the same commit.
The existing people picker and `Workspace.setRole` work with those local people.

Radius syncs the connected organization's complete roster when the connection starts and about once a minute
thereafter (`plugins/radius/roster-sync.ts`). The connecting account is excluded. Members are keyed by Radius user
ID, not email; another deployment of Radius has its own identity namespace. A member can be enrolled by more than
one organization. A successfully verified roster can remove an enrollment; only people made by the enrolling
plugin, and no longer enrolled anywhere, are then removed by the usual person cleanup. Owners can revoke their roles
but cannot remove them directly or make them owners. A failed fetch, disconnect or switch to another org is not a
removal; the old people and their direct roles stay while their org is not being checked.

The same refresh syncs Radius's groups, including empty groups and the built-in role groups, as ordinary Pi groups.
The group's key includes its deployment, organization and Radius group ID, so a rename keeps Pi's grants and the
same ID in another organization cannot inherit them. The owner can give a new role through the existing picker only
while the group is verified. Existing grants remain editable, but only Radius changes membership. A complete snapshot
removes deleted groups and their grants through normal group cleanup. A roster plugin publishes its scope as connected
through `PluginGroupSources`, applies the validated groups through `People.syncPluginGroups`, then marks that scope
verified. A failed refresh, logout, organization switch or server restart suspends group membership until Radius verifies
it again; the group and its grants stay. If the people are valid but their membership fields are not, Pi can still enroll
people, but suspends groups without applying a group list. People and direct grants are unaffected by suspending a
group. Remote participant sign-in is separate.

```tsx
// page, as the person: Share's Invite link and role menu (Admin in Family)
const held = useWorkspace(family, []);                                // loading | unavailable | failed | ready { held }
const share = held.kind === "ready" ? held.held.can.share : undefined; // absent below Admin
action.run(async (ctx) => setUrl((await share.invite({ note: "for Kim", role: "viewer", uses: 1 }, ctx)).url));
action.run((ctx) => share.setRole({ party: { kind: "person", person: kim }, role: "participant" }, ctx));

// a group's page: members, and changes for whoever passes the manager check
// a Hold: info { group, name, managedBy }, members listOf({ person, name, source }), whole
const group = useHeld(Group, { group: kids }, ["info", "members"]); // its members come with the hold: held.data.members
const change = group.kind === "ready" ? group.held.can.change : undefined;
action.run((ctx) => change.addMember({ person: leo }, ctx));
action.run((ctx) => change.renameGroup({ name: "Children" }, ctx));
action.run((ctx) => share.removeGroup({ group: kids }, ctx));    // on the managing workspace (Family's Share)

// a person as themself and the owners hold them: info { person, name, owner }, groups listOf({ group, name,
// managedBy, home, source })
const leoHeld = usePerson(leo, ["groups"]);                         // useHeld(Person, { person: leo }, ["groups"])
const rename = leoHeld.kind === "ready" ? leoHeld.held.can.rename : undefined; // Leo's own hold only
action.run((ctx) => rename.renamePerson({ name: "Leonardo" }, ctx));
```

- **`Workspace.invite({ target?, role, uses, expires?, note?, group? })`** (Share) answers `{ url }`, the base's invite
  address (`INVITE_PATH`, `/_p4/invite/`, `/v1`) with the link's secret after `#` (kept only hashed; the page adds its
  origin); `target` is `{ thing }` for a role on one thing living or coming down here (left out: this workspace); `role`
  a rung (`"viewer"`, `"participant"`, `"editor"`, `"admin"`: an Admin link may be used more than once too, and everyone
  who opens it becomes an Admin there, so such a link is shared with care); `uses` a count (1 by default) or
  `"unlimited"`; `expires` in ms (7 days when left out; between a minute and 90 days, the wire's bound); `note` is the
  inviter's own ("for Kim", 1 to 200 characters): the newcomer picks their name on the link's page, which offers the
  note. **`InvitePreview { workspace, thing, role, group }`** (`/v1`; `""`, `NO_THING` and `NO_GROUP`: no thing, no group; Share there, a link the
  caller may not make, as `invite` checks it with the group's manager check, previewing nothing; nothing written) is
  held while the sheet shows a link: `things`, `listOf({ thing, ticks })`, what a newcomer coming in by such a link would
  get, per thing the people tick names, live (the walk asked again at any presence or name change and at changes at its
  workspace: a group's role, a thing made here), by the same who-wins walk and rule (c) as their answers once they come
  in, over the link's row and the rows of the group it joins (a link to one
  thing without a group is read by key, that thing alone; with a group every thing here, where the group's rows reach
  them); it names only things the caller is let in on, so a thing an Admin has their own None row on is left out though
  the newcomer would see it. **`InviteAgents { workspace, agentsOn }`** (`/v1`; Share there) is `agents`, `listOf({
  thing })`, the things implementing `agentsOn` (an interface's name) this place's own agents work on now (a tick there):
  a session's (its agent's machines on Share's invite sheet), none elsewhere; it doesn't depend on the link, so a sheet
  holds it once, live. `Workspace.revokeInvite({ invite, removePeople })` (Share) ends a link at once (its newcomer mid-sign-in included) and, with `removePeople`, takes back the rows it
  wrote and the memberships it added. Making a group is `Workspace.makeGroup({ name })` (Share), managed by that
  workspace; removing one is `Workspace.removeGroup({ group })` (Share), checked at the write's turn: Share there and
  the group's manager check (Share at a workspace-managed group's managing workspace, an owner for a people-managed
  one). The removal takes the group's memberships, every role row naming it and the invite links joining it with its
  row, in one commit; its members stay persons, and every hold of the group is denied. It is on `Workspace`, not
  `Group`, for the reason `removePerson` is on `AllPeople`: a removal ends every hold of the group, so a call over one
  could not answer.
- **`Group`** has `info` (`{ group, name, managedBy }`), `members` (a list of `{ person, name, source }` in the one row
  shape, one row per source that put the person in, whole: a group is at most an organization's size) for those who may
  see them, and for its manager, each given by the tick `change`: `addMember({ person })`, `removeMember({ person })`
  and `renameGroup({ name })` (1 to 200 characters as sent; the page trims); `removeMember` takes every row of the
  person's but a provider's and a thing's (`takenByRemoveMember`, the same rule the group page offers Remove by). Each
  is checked again at the write's turn: the manager check and the group's row (`addMember` also the picker offering the
  person), so a manager who lost Share between the call and the write is refused and nothing changes. A group goes with
  its manager too (a workspace-managed group with its workspace). Its admission follows the World's group view
  (`GroupAccess`), one judgement for every principal (`AccessRules.groupAccess`, which `Locate`'s route through a group
  uses too, section 14): `change` for the server and its manager, `see` for a member, an owner or one it is present for
  (looked for only where the group's lines and the caller's meet, the deeper of each pair on one path) who sees people
  there, else nothing (an agent that doesn't manage it included), live as roles are set and unset, while the group's row
  exists; `info` is that row read live (its manager never changes), from the row the first admission read, keeping the
  last row read until a removal's denial lands (never info no row had), so a group removed while held denies its holders
  and fails nothing. A rename decides nobody's access: as a person's, the World patches the group's label by key in
  every list and `Locate` showing it, and `Person.groups` follows the row as live queries do.
- **`Person { person }`** (`/v1`, `usePerson` on the page) is what the person themself and the owners hold of a person:
  `info` (`{ person, name, owner }`, the row read live) and `groups` (a list of `{ group, name, managedBy, home,
  source }`, the group's id, name, manager and home (its managing workspace, else Pi's id: where its page opens,
  section 14, `Locate`'s `"group"`; Pi's id comes with the row, as a member present nowhere could read it nowhere
  else), one row per source, whole), and `renamePerson({ name })` (1 to 200 characters as
  sent; the page trims) behind the tick `rename`, granted to the person themself only. Owners hold it without `rename`;
  anyone else, a session's agent and the server are denied; a removed person denies every holder. A person renames only
  themself (no one renames another person; an owner removes a person or ends their sign-ins through
  `AllPeople`, below, not through `Person`: the removal ends every hold of the person, so a call over one could not
  answer). A rename decides nobody's access:
  the World patches the person's label by key in every list and `Locate` showing them (things-decisions 208), and `Me`,
  `Group.members` and `People`'s `persons.ofIds` follow the row as live queries do. What anyone else sees of a person is
  their row in the people lists (`usePeople`, `Locate`); an owner's row says they are an owner, to everyone who reads
  the list (section 14).
- **The person and group pages** are the things plugin's views `pi.things.person` and `pi.things.group` (`personView`,
  `groupView`; another plugin's view of persons or groups registered first in plugin order comes first). A person's
  page: their row from the workspace (name, their role and where it comes from, the group they are here through, "Owner"
  for an owner, "You" on their own), then `PersonDetails { person }` (`/v1/web`) for themself and the owners (their name
  with Rename for themself, their groups with who manages each and how they came in, each opening the group's page at
  its home), on their own page their account rows (Profile, Preferences) and their sign-ins, each their own modal
  route at that section, over the page.
  A group's page: its row (name, from, who manages it), its members (one row per person, each name opening their page
  through the view host where `Locate` places them from there), Remove and Add member (the people picker's persons, one
  pick at a time) for its manager; for its manager too, its name renamed in place, Invite link (Share's invite sheet at
  the place that invites into it, the managing workspace or, for a people-managed group, the place it is seen from, with
  the group and its role there chosen to begin with) with that place's open links joining the group under it (each with
  Revoke), Used in (its role at the place it is seen from, a pick for a Share holder there; "No role" at its home
  without one, a normal state; left out for a reader not present there), and Delete… under Manage, asking first, then
  the Settings of the place it was seen from; a reader the group's row shows to but its admission refuses reads that
  they can't see its members. **Every group's page opens at its home** (`/w/<path>/g/<group>` at its managing workspace,
  or at Pi for a group the people, a sign-in provider or a plugin manage; read-only where p4 can't change it) for its
  manager, its members and the owners, with a role anywhere or not (section 14, `Locate`'s `"group"`): Make group, All
  groups and a person's groups open it there; from a place where it has a role it opens as that place's people row.
  The person's own modal route (`pi.chrome.me`, section 21 "Modal routes") shows their profile as rows (their name,
  typed in place, their role, Owner for an owner, their groups). Share's person and group names open their pages, but
  the reader's own: their party sheet's Your account opens their own modal route at Profile, the one place a person
  edits themself.
- **Groups** are managed by `people` (the owners), a workspace, a sign-in provider or a plugin. One manager check
  decides every change of members, direct or through an invite: for a workspace-managed group, Share (Admin) in that
  managing workspace (a person, or a setup agent holding it), not where the group is merely used; for a
  people-managed group, the owners (until manager edits are designed, things-decisions 178); a sign-in provider's
  group changes only through the provider (company groups from SAML or Radius, built with [ERNDL-706 Sign-in and
  identity](https://linear.app/earendil/issue/ERNDL-706)). The manager renames and removes the group too; its
  managers never change.
- **Sources, and what a cleanup takes back** (things-decisions 182): every row a write puts records its source: `manual`
  for a role set by hand (a person or a session's agents: no one's to take back), the system (a maker's, the owner's, a
  session's own agents'), or the invite link it came through. Beside it, `by` names who set the row, for Share's "Why?"
  only: no cleanup reads it, and a removed person's name there reads "someone removed". Removing a person (an owner's
  `AllPeople.removePerson`, below) removes the rows naming them, never the rows they set for others (the kids they gave
  roles in Family keep them), and deleting a session never unsets the roles its setup agent set. An automated source (a
  sign-in provider, a plugin) is cleaned up when it goes, in its own commit (`deleteEverythingFrom`, typed to automated
  sources only): the rows it wrote, the groups it manages with all naming them, and the persons it made whom nothing
  else names (a role row at a live place, a membership in another group: a role at an archived place keeps no one and
  goes with them, so restoring the place brings it back without them); what such a person made keeps no one. A revoked
  link with `removePeople` takes the people it brought out of what it gave them: the role rows it wrote and the group
  memberships it added (each has the link as its source); and, in the same commit, the persons the link itself made (a
  newcomer's person is made by the link: its `madeBy`) of whom nothing else is left by the same rule, their sign-ins
  ended. A person who came through it but existed before, or whom someone else gave a role or a membership, keeps their
  account.
- **A workspace-managed group stays in its subtree:** it may be given roles only there, on a thing only when the thing
  lives there (wherever its row is set from), and a thing with such a row moves only within that subtree (`moveThing`
  refuses with `groupOutsideSubtree`). The things store enforces this in `setRole` and `moveThing`, not only in the
  picker.
- **Invites** carry a target (the workspace, or one thing there), a role, a number of uses (or unlimited) and an expiry,
  optionally joining a group. Creating and redeeming both check that the inviter has Share (Admin) at the workspace, and
  for an invite to a thing Admin on that thing as seen from there (rule (c): no one hands out more on a thing than they
  hold), the manager check for a group, and that a workspace-managed group's subtree holds the invite's workspace. A
  redemption does all the link says or nothing: a person (made, or the signed-in one) gets the link's role at its
  target, a row whose source is the link (a row they have there already is kept when it is higher), and joins its group.
  A guest is such a person: no flag, no cap; they see the people list wherever they have a role, like anyone with a role
  there. A link whose group is gone is refused, and a group's removal takes the links naming it. A refused redemption
  names its reason, and the link's page words it: `invalid` (no such link, a wrong secret, used up or revoked: a spent
  link leaves no row), `expired` (an expired link stays until the sweep at the next new link, so it keeps saying so),
  `gone` (its workspace removed or archived: the link is cleared, so a second visit says `invalid`; or its thing not
  available at the link's workspace, moved away, archived or hidden there: the link stays and redeems again once the
  thing is back), `inviter` (its maker lacks Share there), `groupGone`. A redeemed link opens its workspace, or,
  for a link to a thing, the thing at the workspace it lives in (`/w/<path>/t/<thing>`), wherever the link was made: a
  newcomer whose only role is their row on the thing is let in on it there, the workspaces of its path inert crumbs
  (`Locate` places it for them at its home only). Share lists a workspace's open links, each opening the people who came
  through it (section 18): `InviteLinks { workspace }`, whole and live, admitted for Share holders (Admin) there; the
  owners' overview of every place's is `AllInviteLinks {}` (whole and live, admitted for owners only: rows `PiLinkRow {
  invite, link, workspace, place }`, each link as its workspace's Share shows it to an owner, with where it was made;
  one list for the Pi, asked again by any change of links, role rows, groups, names or workspaces, and at its earliest
  link's expiry), and of every group `AllGroups {}` (the same way: rows `PiGroupRow { group, name, managedBy, place,
  members }`, `place` the managing workspace's name, `members` the persons in it); rows `LinkRow { invite, note, role,
  target, uses, used, group, expiresAt, by }` (`target` `null` for the workspace, else the thing with its name); a link
  to a thing not available there (moved away, archived, hidden) is left out until it is back. One open link's people
  are an object of their own, held by its sheet (Share's, Group's, All invite links') and its Revoke: `InviteLink {
  workspace, invite }` (`useInviteLink(workspace, invite)`, `/v1/web/kit`'s; Share there, an owner everywhere through
  Pi's Admin row; none for a link not open there), `people: listOf({ person, name, opens, goes })` by person, whole
  and live: the persons whose role rows or group memberships the link wrote, and the persons it made (also one whose row
  the link wrote is removed), what `removePeople` takes (one who kept a higher row of their own and only joined
  its group is among them); `opens` as a share row's; `goes` when such a revoke removes them from the Pi by the
  cleanup's rule (only a live place's role keeps them), asked again by a role row of theirs anywhere (one leaving with
  its place too, archived or cut) and at the link's expiry. Revoke asks once the people are known, never guessing none
  while they load. A source's cleanup takes the links it made and the rows they wrote (found by who set them, so a link
  spent or expired too), a removed person's go with them, and a removed workspace's or thing's go with it.
- **The owners' people:** `AllPeople {}` (`/v1`, `useAllPeople()` on the page, `/v1/web/kit`'s; whole and live,
  admitted for owners only, one of the World's Pi-wide lists as `AllGroups` is) lists every person in the Pi, rows
  `PiPersonRow { person, name, owner, machineOwner, firstRole, roleCount }` (`machineOwner`: the machine's owner, whom
  the owner link signs in as, who stays an owner): a summary of the role rows naming them at a live place, the first by
  place name, then thing name (`null`: none; `comparePersonRoles`, `/v1/web/kit`'s: folded names, no locale, the order the
  person's sheet lists them in), and how many; asked again by any change of role rows, presence, names
  (persons made, renamed or gone) or workspaces. A person's every row is `PersonRoles { person }`
  (`usePersonRoles(person)`, `/v1/web/kit`'s; owners only), held for the one person whose sheet or page shows them:
  `roles: listOf(PersonRoleRow { at, workspace, place, thing, role, extras })`, keyed by `at` (the workspace the row is
  set at, or the thing it is set on), `workspace` the workspace or the thing's place, with that place's name, `role` a
  rung or None, at a live place only (not below a removed workspace), live; their groups are `Person.groups`. Their sign-ins are the sign-in plugin's: `PeopleSignIns {}`
  (`/v1/sign-in`, owners only) answers `people`, a whole list of one `PersonSignIns { person, count, lastUsedAt }` per
  person with sign-ins, by person id (counted over the sign-ins kept in memory, a Pi's people's devices: a sign-in used,
  made or ended recounts its person's row alone), and the page joins the two by person.
  `AllPeople`'s methods are the owners' acts on a person, each refused at the write's turn unless the caller is an
  owner (`ownersOnly`) and the person exists. **`setOwner({ person, owner })`** makes them an owner (`owner: true`) or
  removes them as one, in one commit with their row at Pi (section 11): on, `(Pi, person, Admin)` written by the system
  as the owner, replacing any row of theirs there; off, that row goes, every other row of theirs stays; one already so
  writes nothing. Taking it from the machine's owner is refused (`machineOwnerStays`): the owner link signs in as them,
  and since no owner is removed from the Pi, there is always one. The owner's powers come and go with it at once: the
  flag is read live everywhere it is asked (`OwnerAccess`, `Me`, the picker, the people lists), and presence everywhere
  comes from the row. `removePerson({ person })`, refused also for an owner (`ownerNotRemoved`: an owner, the caller
  included, is never removed here, first removed as owner; one's own sign-ins end in their own modal route), removes
  them in one commit (their row, every role row and group membership naming them, their marks and the invite links they
  made, revoked; after it the plugins' steps for removed persons run, `PersonsRemoved`: the sign-in plugin ends their
  sign-ins, their links closed), while the rows they set for others, the things and sessions they made (reached by the
  owners from Pi) and whom they brought in stay. End sign-ins is the sign-in plugin's: `PeopleSignIns.endSignIns({
  person })` (owners only, never an owner's: `ownerNotSignedOut`) ends every sign-in of theirs and keeps them (an invite
  link signs them in again). The removal is `AllPeople`'s, not `Person`'s: a removal ends
  every hold of the person, so a call over one could not answer. This Pi's **All people** (section 20) lists them
  (name; roles and sign-ins in a line); a person's sheet shows their roles by place (each removed there through that
  place's Share), their groups (opening the group's page), their sign-ins, Make owner or Remove as owner, End sign-ins
  and Remove from this Pi, each through its question (Make owner's says owners can do everything on the machine,
  its sign-ins and keys included; Remove as owner's that the Admin role in Pi goes with it, their roles in places stay);
  none on the reader's own row (an owner steps down through another owner), and on the machine's owner's a line saying
  they stay one; the person page shows an owner the same roles and acts around the person's groups.
- **What people see of people** (picker, Share, group members) is checked on the server before search, sort and
  serialization: the picker offers the parties with a role where the caller sees people (and the groups the workspace
  manages); a group's members show to its managers and to members present where it has a role (the same readers
  `Group`'s members show to, so a member's page is located for them by id: section 14, `Locate`'s `through`).
- **Agents set roles only with Share:** a setup agent with Admin above its session (`(P, agent:Setup, Admin)`) uses it
  directly, through `Workspace`'s methods (as tools: [ERNDL-1253 Agents' Share and Admin tools: roles and invites, hide,
  move, rename, Opens with, instructions and AGENTS.md files](https://linear.app/earendil/issue/ERNDL-1253), planned);
  its session goes Private when it gets that role (section 11).
- **Owner-only objects:** an object only owners hold (the control plugin's `pi.control.plugins`)
  declares `admission: obj({})` and is served with `{ admit: admitOwner }` (`/v1/server`): it admits a caller while they
  have the owner flag (`OwnerAccess({ callerKey })`, read live from the things store), and denies every other person, a
  guest, an agent and the server.
- **Signing in:** the owner link signs in the machine's owner (the person made at the first start, who stays an owner:
  `setOwner`); an invite link makes a person (or adds a signed-in one)
  and signs them in. The invite page (at `INVITE_PATH`, which the sign-in plugin serves; its `invite` provider keeps
  only its title and routes nothing under `/_p4/sign-in/`) posts the fragment's token, with the browser's own sign-in as
  a bearer token when it keeps one: a browser signed in as a person who exists gets the role as that person and keeps
  its sign-in (so a signed-in person lured to a link gets its role as themself: a link always comes from someone with
  Share here); an anonymous one is asked its name first: posted without one, the link is checked as a redemption would
  be and the answer asks, offering the inviter's note, nothing written; the page shows "Your name" and posts again with
  what was typed (trimmed, 1 to 200 characters, else 400). Then it gets a new person of that name, made and given the
  link's role in one commit, then signed in (`SignInFlow.identify` and `complete` with `makes: "none"`), then a one-use
  link is spent. Until then the link stays marked with its new person, so a failed sign-in spends nothing and the next
  post signs the same person in; of two completions racing, only the one that spends the link keeps its sign-in (the
  other's is revoked, as is one whose spend fails). A several-use link marks no one: a redemption whose sign-in failed
  leaves its person without a sign-in, and a retry is a new redemption, a new person (several uses make distinct people
  by design). Any link is revoked from Share (`revokeInvite`). Both link pages (the owner link's too) post with the
  browser's own sign-in as a bearer token when it keeps one: a refused link in a browser still signed in as a person who
  exists answers that person's name (as they are named now) beside its reason, and the page says "You're already signed
  in as <name>.", "Next time, open Pi at <its address>: this browser stays signed in." and offers Continue to Pi (`/`),
  so nobody asks for a fresh link they don't need. It names only whom the request proved to be and grants nothing; a
  valid link is still used first, whoever is signed in. A person sees and ends their own sign-ins in their own modal
  route's sign-ins (section 21, "Modal routes") through `MySignIns` (`/v1/sign-in`, the page's object beside the
  server's `SignIns`: `list`, all their sign-ins, the latest used first (`rows.ofPersonByLastUse`, paged by `more`),
  each with its label, its provider and that provider's title as people read it (`via`, from the providers there now);
  and `revoke({ signIn })`, which ends one of theirs and closes its links). It is one object per person, held by all
  their devices, so it says nothing of one device's: a page knows its own sign-in by the token it started with
  (`pageSignIn()`, `/v1/web/sign-in`, beside `signOut`: the id of the token `<id>.<secret>` this tab keeps, read with
  the server's own parse). A browser's sign-in is labelled at the sign-in by its browser and system, read from the
  request's `User-Agent` as product names ("Chrome · Android"; empty when it names neither, and the modal route says "A
  browser" in the reader's language). The modal route lists them one row each: the page's own first under "This
  browser", wherever the server's order puts it (nearly always first: the device in use is the one used last), then
  the others under "Other sign-ins" in the server's order ("No other browser or device is signed in as you." when
  none is). A row shows the name and its facts under it ("Last used <time> · Signed in <day> with <provider>"; this
  browser's "Signed in <day> with <provider>"), one a line on a phone, and ends with Sign out, an icon button named
  "Sign out <name>" ("Sign out of this browser"), which asks in place (`ConfirmPopover`, section 18): this browser's
  signs the page out (`signOut`), another's `revoke`s it; its row goes, the focus moves to the next row's Sign out
  (else to the section's heading) and the page announces "Signed out <name>". No row has a sheet. Where the page's
  host keeps its sign-in (`HostKeepsSignIn`, `/v1/web/chrome`: the macOS and Windows apps and the Radius shell, which
  sign the page in again whenever it shows signed out) the page offers no Sign out of its own sign-in: not in this
  browser's row, not in the modal route, not as a command; the other rows keep theirs. **Signing out** is `signOut(ctx)` (`/v1/web/sign-in`): a `POST` to
  `SIGN_OUT_PATH` (`/_p4/sign-out`), authenticated as every route that needs a principal is (Chord's 401 without one),
  ends the sign-in it is authenticated as and answers 204 (also when a request just before ended it); then the page
  forgets its token, only while it is still the one stored, and loads again: signed out, or, when another tab stored
  another sign-in meanwhile, signed in with that one (whoever it signs in, another person included). The sign-in it ends
  is the one the page started with (its link's; the page keeps that token in this tab's `sessionStorage`), never
  whatever the origin's storage holds at the click: another tab may have stored another token, or none. It goes over
  HTTP, not the page's link: ending the sign-in closes that link, so an answer sent over it would be lost. The route
  ends only sign-ins the sign-in plugin's own authenticator made, whatever a token looks like: it marks the principals
  it signs requests in as, a mark a reload of the plugin keeps and an object spread, `Object.assign`, JSON and a
  structured clone drop. A request another authenticator signed in is refused (403), and `signOut` rejects with Chord's
  `forbidden`; a server that can't be reached or fails rejects with an error; either way the page stays signed in. A 401
  (a sign-in the server doesn't know) counts as ended: the page forgets its token and loads signed out.
- **The sign-in plugin** (`plugins/sign-in`) brings the server's sign-ins. `SignIns` keeps one row per sign-in (its
  secret's hash, provider and subject, label, kind, the person), read by key for each request in the transaction that
  writes its last use (at most once a minute; nothing of the table is kept in memory): a page sends its token as its
  link's second subprotocol (`["p4", "pi.token.<token>"]`, the server answers the first), HTTP as a bearer token, and a
  navigation that carries no header (a download, a terminal attach) a URL token (`urlToken({ signIn, path, lasts? })`,
  only for that path, asked by the server code serving that person, ended with its sign-in: by default single-use
  within 60 s, with `lasts: "hour"` or `"day"` any request within an hour or a day, as an audio or video element's
  ranged reads need; `Files.download` passes its own `lasts` on, `Files.page` asks for an hour, as a frame loads its
  page again when the layout moves it); no cookie is ever set. `issue({ person, name,
  provider, subject, label, kind })` makes one. The page keeps its token in `localStorage`
  (origin-scoped); once `/_p4/signed-in` refuses it, the page forgets the token only while it is still the one kept
  (another tab may have kept a new one) and loads again, as Sign out does: every signed-out page is one started without
  a token, where no plugin runs and the plugins' `SignedOutPageScripts` (section 2) speak for it (the host bridge's
  tells its host). The page's head reads the token once and runs those scripts by that read; the page's
  entry follows it (shown signed out when the head read none; loaded again when the token went since), so another tab
  signing in or out meanwhile never leaves the two apart. `rows.ofPersonByLastUse` lists a person's sign-ins by their
  last use, the latest first, then by sign-in (index `by_person_last_used`); `rows.ofIdentity` an identity's; `rows.all`
  every one. A sign-in unused for 400 days ends: at its next use, or by the plugin's idle routine, which follows the
  earliest sign-in (a live query of its index) and ends those due with their links closed, at once when the plugin
  starts (a reload keeps the base's links) and then while the server runs (one wait at a time: until there is a sign-in,
  then a timer until its end). The person principal carries its sign-in (`signIn`), so the base records each link under
  it before any hook sees it, and a revoke (`revoke`, `revokeOf`, a removed person's step through `PersonsRemoved`)
  closes exactly that sign-in's links; the plugin's link check judges a link by the token it carries, so a reload of the
  plugin between a link's authentication and its open changes nothing. Every host keys principals by `callerKey`, so one
  person is one caller on every device. `SignInFlow` is what a provider calls once someone proved who they are:
  `complete({ provider, subject, name, makes, groups?, label, kind })` maps the identity to its person (making one for a
  new subject when `makes` is `"person"`), replaces the provider's groups of that person, and issues a sign-in, ended
  again when a removal took the person meanwhile; `identify` maps an identity to a person the provider knows (the
  owner's), `revokeIdentity` ends its sign-ins. `SignInProviders` holds one value per provider (its name, title and
  routes), served under `/_p4/sign-in/<name>/` (a base path, as `/_p4/sign-out` is), public. The `owner` provider is
  built in: `p4` asks the server for a one-time owner link (10 minutes, a fresh one drops the previous) over the data
  directory's socket, which any process of the owner's OS user may ask (a stated non-goal: Pi trusts that user); the
  link's page posts the fragment's token, which never reaches a server log.

---

## 11. Roles: who may

Who may do what, as roles.

### Parties, rows, rungs

| Party | Who | As data (`Party`, `/v1`) |
|---|---|---|
| Person | one person (an invited guest too) | `{ kind: "person", person: PersonId }` |
| Group | its members | `{ kind: "group", group: GroupId }` |
| A session's agents | that session's main agent and subagents, one party (`agent:S`) | `{ kind: "agent", session: SessionId }` |

Its key a `PartyKey` from `partyKey(party)` only. `Source` and `Caller` name persons and sessions the same way, keyed by
`sourceKey` (`SourceKey`) and `callerKeyOf` (`CallerKey`).

A **row** is `(place or thing, party, rung, extras?)`: `viewer`, `participant`, `editor`, `admin`, or `none` (removed
here); `extras` are plugin roles (below). A row at a place holds there and below; a row on a thing holds for that thing
only (its place shows as an inert crumb). One row per party and place or thing. **Private** on a place stops rows from
above at it; an Admin row from above still passes. **The system writes:** `(Pi, owner, Admin)` with the owner flag
(locked: only the flag changes it; `AllPeople.setOwner` writes it with the flag and removes it with the flag, section
10, so an owner's presence everywhere comes and goes with being one; Share and `Locate` show an owner by this row,
section 14, whatever nearer Admin row of theirs gives the same rung), `(W, maker, Admin)` for a workspace's maker,
`(T, maker, Admin)` for a thing's maker, `(S, agent:S, Editor)` when session S is made.

### Who wins

Your own row decides over group rows farther up; a nearer group row can raise you, never lower you below your own row.

```
roleAt(Kim, X):
  walk up from X to Pi; above a Private place only Admin rows count
  own   = Kim's nearest own row (her person row; for an agent, agent:S's)
  group = for each of Kim's groups its nearest row (a group's None ends that group there and above);
          of those, the nearest place's highest row, if it is below `own` (anywhere, without `own`)
  no own → group;  own and no nearer group → own;  own and a nearer group → the higher of the two
  an Admin row (own or a group's) anywhere on the walk → Admin
  (X, Kim, None): Kim is out of X and below, group rows below it included, unless her own row below it says otherwise
```

| Case | Rows | roleAt(Kim, S1) | Why |
|---|---|---|---|
| lower one person | (P, G, Editor) (S1, Kim, Viewer) | Viewer | her own row decides over G above it |
| remove a group | (P, Kim, Editor) (S1, G, None) | Editor | a group's None never lowers her own row |
| invited, then given a group | (Pi, Kim, Viewer) (P, G, Admin) | Admin | a nearer group row raises her |
| a nearer, lower group row | (P, Kim, Editor) (S1, G, Viewer) | Editor | a nearer group row never lowers her own |
| two groups, one place | (P, G, Editor) (P, H, Viewer) | Editor | the highest at that place |
| a group's None, another group above | (P, G, Editor) (P, H, Viewer) (S1, G, None) | Viewer | G ends at S1; H still holds |
| a nearer group below a farther one | (P, H, Editor) (S1, G, Viewer), no own row | Viewer | between groups the nearest decides |
| a person removed, a group below | (P, Kim, None) (S1, G, Editor) | none | a person's None removes her below |
| Admin from above | (Pi, Kim, Admin) (S1, Kim, None), S1 Private | Admin | an Admin from above passes None and Private |
| Private | (P, Kim, Editor), S1 Private | none | rows from above stop at S1 |

**A thing from above**. A thing lives in one place (it is never linked elsewhere). A thing living at L,
opened through X below L, has for a party:

```
X = L:        roleAt(L)
X below L:    thingNone ? none : roleAt(X) = none ? none : max(min(roleAt(X), Participant), roleAt(L))
a row on the thing itself counts on the roleAt(L) side (an invite to one thing isn't capped by where it is opened)
```

`thingNone`: the thing's own rows decide None for the party (its own None row on the thing, or a group's None there
with nothing else of theirs deciding): a None row on a thing takes the party out from every side, through a place below
too, as `(X, Kim, None)` does at X and below; an Admin row from above still passes it, as at places.

Rows below a thing's place let a party use and change it (Participant's ticks: write documents, send to agents, use a
machine), never configure it (Editor's: project rules, Defaults, switches), which stays with whoever has a role where it
lives; without presence at X (X Private, or removed there) nothing comes through X, whatever the role at L. The same for
persons, guests and agents. "Different here" is Override here: make a nearer one of an `override` kind (section 20);
hiding one thing of an `override` kind hides its kind from above at the place and below (none of it applies there, no
fallback to one further up), a quiet place (`showsThings: false`) hides it with everything from above, and showing a
chosen one brings it back (the nearest shown applies); other things from above are hidden at the place one by one
(Hide). Instructions add up (`override: false`): a session's own rules come beside the project's. An agent
may `request` at a place above its session (section 13). The rule lives in one function of the things layer.

### What a rung gives

A kind's tick names the lowest rung that has it (`atLeast`, section 3), for people and agents alike or one each; Admin
has every tick; `for` says whether a person's or an agents' rung gives it. **Per-party rungs**: a
tick that changes what agents may do (configuring their tools, Defaults, instructions; hiding what comes down) is
`{ people: editor, agents: admin }`, so a setup agent (Admin at P) configures and a session's own agents (Editor of
it) don't. The `Workspace` contract's ticks are the same for every workspace (section 8).
The matrix for every built-in kind is the table on [ERNDL-1534 Audit every tick against the roles
model](https://linear.app/earendil/issue/ERNDL-1534); in short:

| Rung | Places | Things |
|---|---|---|
| Viewer | see it, its things, its people | read; agents use what comes down (tools switched on, logins, machines, Defaults) |
| Participant | request a thing (ERNDL-1280, planned) | change content (write documents), send to a session's agents and stop them, start sessions on a machine |
| Editor | make, move, remove, rename, Opens with, hide (agents: Admin); archive, move and remove a workspace below | configure (a session's model and folder; Defaults, instructions, switches: agents at Admin) |
| Admin | Share: roles, Private, invites, groups | everything, a login's Manage, the backup |

A session's own agents are Editor of their session: they make, move, remove and rename there, and configure their agent
thing; hiding and configuring what changes agents (switches, Defaults, instructions) are Admin's for agents. Elsewhere
agents have the roles an Admin gives `agent:S`.

### Plugin roles

```ts
export const Moderator = forumsPlugin.role("moderator", { label: messages.message("roleModerator") });
ThreadKind = forumsPlugin.thing("thread", { ticks: {
  read: { atLeast: viewer }, post: { atLeast: participant },
  lock: { gives: ["post"], atLeast: [admin, Moderator] } } });       // each entry: that role and above
// (F, Leo, Participant, [Moderator]) → Leo posts and locks in forum F and below
```

Every row has a rung; extras only add, and only kinds naming them read them. Share offers a plugin role under "More
roles": on a thing of a kind that names it in a tick, and at a place where a kind of the things there or from above
does, a person's row the roles people's ticks name and a session's agents' row the roles agents' ticks name. Its label
comes with the kind's data (`ThingKindsView`'s `KindView.roles`: `{ name, label }`, taken from the declaration; a
tick's reach names roles by name only), so the page names it without loading the plugin.

### A setup agent

`(P, agent:Setup, Admin)` lets Setup's agents see the sessions in P, make sessions there and manage roles (sending to
those sessions comes with [ERNDL-726 Agent-to-agent](https://linear.app/earendil/issue/ERNDL-726): Send and Stop are
people's ticks today). Whoever may send to Setup could act through that role, so a row giving `agent:S` a role outside S
(at another place, or on a thing living elsewhere; a make's maker row too) makes S Private in the same commit, as do
moving a thing `agent:S` has a row on out of S and a restore bringing such a row back. S stays Private while such a row
stands: `setPrivate({ private: false })` is refused (`staysPrivate`) until the row is gone, after which opening S is its
Share holders' choice (a row going opens nothing by itself). An agent maker's rows outside its session stay after its
role there is taken back (agent makers stay Admin of what they made, as people do), so S stays Private while one exists;
[ERNDL-1551 Agents ask for a role](https://linear.app/earendil/issue/ERNDL-1551)'s Take back lists them and offers to
take them too. Setup's agents find the places they reach with `pi__things__workspace__workspaces` (P and every place
below it, Admin) and act through the kinds' tools there (section 6). Talking without power is the conversations thing
([ERNDL-726 Agent-to-agent](https://linear.app/earendil/issue/ERNDL-726)). Agents holding Send and Stop on other
sessions comes with [ERNDL-726 Agent-to-agent](https://linear.app/earendil/issue/ERNDL-726) too: in this build Send
and Stop are people's ticks.

### Writes and reads

```ts
ws.setRole({ party, role, extras?, thing? }, ctx)   // Share (Admin) here, or on the thing; one row, replaced
ws.unsetRole({ party, thing? }, ctx)                // "Use inherited": the row here goes
ws.setPrivate({ private }, ctx)                     // Share
ShareList { workspace, thing? } → whole, one row per party with a row on the path:
  { party, name, role, extras, from: place | null, by, ... }   // a party's inherited role: PartyInherited (section 14)
```

- `setRole` refuses a workspace-managed group outside its subtree and any change of an owner's Pi row (only
  `AllPeople.setOwner` writes and removes it, section 10), and `extras` naming a role twice or one that `Workspace.roles`
  doesn't offer the party's audience there (on a thing: its kind's) unless the party's row there holds it already
  (`roleUnknown`: a rung change keeps a role whose kind was removed or uninstalled since). `role: "none"`
  is "Remove from here". It writes the whole row: Share's role menu sends the rung and the plugin roles (`extras`)
  together, so two people changing one row at once keep the last write ([ERNDL-1579 Share's role menu changes only
  what it names](https://linear.app/earendil/issue/ERNDL-1579), planned: `setRung` and `setExtra`, each changing only
  what it names).
- `ShareList` is one hold, whole (a place's rows are few: a group is one row), computed by the World from the rows on
  the place's path, kept live as rows change; the page sorts it. `by` names who set the row ("Participant, set at S1 by
  Badlogic"), under the hidden-names rule for agents.
- Server code of other plugins reads, never writes: `things.answerOf({ workspace, thing, callerKey }, ctx)`, whose
  `ticks` are what the caller's rung gives on the thing there with every tick they give (Write: `["read", "write"]`), as
  a reference's `granted` counts them (section 4).
- **The World** stores one row per party and place or thing, and the private switches. A check walks the 3 to 5 places
  to the deciding row, `roleAt` memoized per place and commit, then the kind's table. A row changed at P drops those
  parties' memos under P and re-admits only holders whose rung changed.

### Keeping someone out

| Goal | How |
|---|---|
| Kim off one session | `(S1, Kim, None)` (Remove from here) |
| a group out below a place | `(S1, G, None)` (it never lowers a member's own row) |
| everyone from above out of a session | Private (Admins from above still pass) |
| a thing gone from one session for everyone | Hide it in that session |
| one feature off in one place | Override here: a nearer thing with the switch off (section 20) |

---

## 12. Approvals and policies: a plugin's hooks

**Problem.** Some calls should not run on the agent's word alone, and some should not run at all here, while the agent
keeps the tool for every other call. Example: Leo wants to see each risky `bash` command in Deploy fix before it runs
and say yes or no from his phone, even an hour later. **Rule:** the base has no approvals machinery. A plugin that wants
approvals, or a policy, gives the harness Durable hooks: `beforeTool` sees each call and passes it, blocks it, or parks
it (`sleep`) until an answer comes, and the plugin brings its own way of asking a person and handing the answer back,
for example a Durable signal the parked call sleeps on. The hooks come from three places: an acting kind's tools'
declaration (`KindToolsDeclaration.hooks`, section 6), installed with its tools whether or not a thing is held; a
shaping kind's part (`hooks`, section 6), applied only while a thing of the kind is held; or an always-installed
extension (`HarnessPlugins`), in every conversation of every session. A gate matches a kind's tool by its installed
name, `agentTool(Kind.name, verb)` (`acme__tally__tally__add`), never the bare verb.

```ts
// approvals/worker.ts: a plugin's gate on risky bash calls (Durable's README, "Gates before a tool runs")
const Approval = defineSignal({ name: approvalsPlugin.id("decision"), version: 1, schema: obj({ allow: bool() }) });
// isRisky (which commands need a yes) and digest (a hash of the arguments) are the plugin's own helpers
self.contribute(HarnessPlugins, [defineExtension({ name: approvalsPlugin.id("gate"), hooks: [hook(ToolTask, {
  beforeTool: async (call, api, context) => {
    if (call.name !== "bash" || !isRisky(call.arguments)) return undefined;   // every other call passes
    const key = digest(call.arguments);                                       // other arguments, another question
    const answer = await api.readSignal(Approval, key, context);
    if (answer === undefined) return { sleep: { signals: [Approval.key(key)] } };   // parked until answered
    return answer.kind === "value" && answer.value.allow ? undefined : { block: "Not approved" };
  },
})] })]);
```

The same gate as a kind's part applies only while the agent holds a deploy target: `APPROVALS` is the `hook(ToolTask,
{ beforeTool })` array above, built once, so a part given again with the same objects installs nothing.

```ts
// deploy/worker.ts: the gate while a deploy target is held
thingHarness(self, DeployKind, (things) => ({ tools: deployTools(things), hooks: APPROVALS }));
```

An acting kind's gate is installed with its tools, always (`KindToolsDeclaration.hooks`): `thingTools(self,
DeployKind, { description, tools: (objects) => deployTools(objects), hooks: APPROVALS })` gates the risky `bash`
calls `APPROVALS` names whether or not a deploy target is held (the tally recipe's big-count gate on
`acme__tally__tally__add` is one on the kind's own tool).

- **Only while held:** a part called with no thing of its kind installs none of its hooks. A call parked by a kind's
  gate is woken when the kind's last thing is let go (every install or removal wakes parked calls) and checked again
  from the top without that gate: it runs if its tool is still offered and every other `beforeTool` passes; a part
  that gives its tool only while held takes it with the gate, and the call ends `tool_unavailable`.
- **Order:** hooks run in install order: code mode, the `HarnessPlugins` extensions present at open, then every
  extension added later in the order added (each kind's, a `HarnessPlugins` extension contributed after open, a kind
  whose part went and came back); one given again or reloaded keeps its place; image fitting always last. Nothing
  reorders extensions, so a gate can't rely on its place: a kind's argument rewrite runs after an always-installed gate
  present at open saw the arguments, a late plugin's rewrite after a kind's gate, and either can run arguments nobody
  approved.
- **A throwing hook:** a throwing `beforeTool` blocks the call, its text the model's tool result, and nothing reports it
  (Durable turns the throw into the block); any other throwing hook is reported naming its extension (the kind's name)
  and skipped.
- **Every wake asks again:** an answer, an extension installed or removed, and a reopened harness wake a parked call,
  and its `beforeTool` hooks run again from the top, so a gate keys its question by the arguments (a yes never applies
  to another command) and keeps its side effects idempotent.
- **The plugin's own:** how the question reaches a person (an inbox item, a notification, a sheet in the plugin's own
  view), who may answer (for example the holders of Send on the session's agent thing, through `SessionAccess`), and
  how the answer reaches the parked task (Durable's `harness.signal()` with the slot's task id).
- **While a call is parked** its slot is `sleeping`: the tool card shows it parked (section 18). Nothing in the base
  tells a person's yes apart from any other sleep, so a session's run state has no "waiting for approval".
- **Code mode:** a direct call parked by a hook sleeps durably, and so does a script awaiting parked nested calls: once
  every call without a result is parked, the code mode call parks on them and its VM stops (section 6, "Code mode"), so
  the worker can stop while the person decides; the answer wakes the script, which replays and goes on
  (earendil-works/pi#12026).
- **Not `terminate`:** it ends a run only when every call of the round asks for it, and code mode drops it; a gate parks
  or blocks.
- **Management calls go straight through:** an agent with Share (a setup agent, Admin above its session) uses it
  directly through any tool calling `Workspace`; whoever may send to its session can ask it to, so its session goes
  Private when it gets that role (section 11).

---

## 13. Requests: "make me a thing" (the inbox)

A request asks people for a thing the asker can't make (an OAuth login needs a person). Participants and above may
ask (ERNDL-1280, planned: the `request` tick comes with its methods); the answer goes back where the ask came from.

```ts
// worker: through the session's Workspace (`here`), as the agents (planned, ERNDL-1280)
const { request } = await here.requestThing({ kind: ModelProviderV2.name, why: "No model is available" }, ctx);
// server: no reply; one open request per plugin and key, so a retry answers the open one
await requestThing(things, ModelProviderV2, { workspace: lab, why: "For nightly runs", key: "nightly", by }, ctx);
// page: the asker follows it in their inbox list
await ws.requestThing({ kind: ModelProviderV2.name, why }, ctx);
```

- **The shapes:** `here.requestThing({ kind, why }, ctx)` (the session's, or another place's `Workspace` held as the
  agents) and `requestThing(things, Kind, { workspace, why, key, by }, ctx)` answer `{ request, status }`; `kind` names
  a kind or an interface (any kind implementing it will do: "a model provider"). The wire method
  `Workspace.requestThing({ kind, why })` takes names; `requestThing` is on the reference of a caller with Participant
  or above (section 8). The agent tool `pi__things__workspace__request` (planned, ERNDL-1280) takes `{ kind, workspace?,
  why }` (by name, as its description lists the kinds that may be asked for) and answers `{ request, status: "waiting
  for a person" }`.
- **Who may ask where:** a person where they are Participant or above; an agent in its session (where it is Editor), at
  any place above its session (proposing upward: what comes from above it can't change, it may ask for there),
  and where an Admin gave `agent:S` a role. The asker shows under the hidden-names rule.
- **The inbox:** the things layer raises an item for the people there whose rung reaches that kind's `make` (or a kind
  implementing that interface), wherever they are: a sheet over the open app, the inbox list, a push
  ([ERNDL-839 Push notifications](https://linear.app/earendil/issue/ERNDL-839)). It draws the kind's `Make` part (for
  an interface, the person picks a kind implementing it first), never in the transcript.
- **Completing is bound to the request:** `Workspace.completeRequest({ request, kind, name, input }, ctx) → { thing }`
  makes the thing in the stored workspace, of the stored kind (or, for a stored interface, the kind given, which must
  implement it), through `make`'s path: the responder present with Make for exactly that kind, the input checked, all
  again at the commit after `making`. The make's commit consumes the request. One winner: a second completion, or a
  retry after a restart, is refused ("already done") and makes nothing; its sign-in attempt is discarded. A request
  naming an interface records the kind it was completed with.
- **Declining:** `Workspace.declineRequest({ request, why? }, ctx)`, with Make there for the stored kind (for an
  interface, for any kind implementing it). A request closes when its session or workspace goes.
- **Answer:** `RequestOutcome` (`/v1`), `{ kind: "made"; request; thing } | { kind: "declined"; request; why? }`: what
  the reply carries and what the asker's inbox list shows.
- **The reply** is stored with the request in the completing commit and delivered until acknowledged: to a conversation
  as a notice with `SubmissionDraft.requestId` set to the request's id (repeats dropped), through the worker's
  `SessionInbox`. A request from server code gets no reply: the thing it asked for appears where it asked (the asking
  plugin watches for it there; the coding app's first-login ask is the page's, section 25). A gone destination leaves
  the reply on the request, shown as not delivered; nothing is made again.
- **The agent's tool** (step 5) **answers at once** (`{ request, status: "waiting for a person" }`), in code mode too;
  it never parks, so people can keep talking to the agent while a person takes hours.
- **OPEN (Armin): claims.** A: none, the first to complete wins (two people may both start a sign-in; the second is
  refused). B: claims (open → claimed "Anna is on it" → done or declined), lapsing when the claimer closes it.

---

## 14. Lists: finding things

The same questions on the page and, where agents need them, on the worker, answered as the caller and live. Server
code asks only the few questions it has (a caller's things of a kind or interface, nearest, the one here, a level):

| Question | Server | Page | Worker |
|---|---|---|---|
| the installed kinds and workspace kinds (each with its plugin, what it implements and the versions the server binds) and every installed interface's owner and history (section 7) | the registries `ThingKinds`, `WorkspaceKinds`, `ThingInterfaces` | `ThingKindsView` | `ThingKindsView` |
| a caller's things of a kind or of an interface, for another plugin's server code | `thingsSourceOf(self, { workspace, callerKey, kind })` *(reference)* (ERNDL-1427, planned) | | |
| one thing held as an interface | `thingAs(self, Interface)` (section 7) | | an interface part's `InterfaceHeld` |
| things living here or coming down, nearest last (filter: `kind`, a kind or an interface token; `from: "here" \| "above"`) | `ThingsList { workspace, kind, from }` | `useThings(workspace, filter)` (Pi's: `useThings(PI_WORKSPACE, filter)`, with the page's first holds) | a shaping part's held list; a tool: `pi__things__workspace__things` (section 6) |
| everything here, bare rows too (the management listing) | | `useManagedThings(workspace, filter)` | |
| the workspaces right below, and Pi's (the caller's topmost places: Pi's children toward their presence) | `Workspace.children` | `useWorkspace(workspace, ["children"])`, `useWorkspace(PI_WORKSPACE, ["children"])` (Pi), its `held.data.children` | |
| the archived workspaces below that a restore brings back (the archive list) | | `useArchived(workspace)` | |
| the people with a role here, and on a thing (persons, groups, agent parties; Share's list) | `ShareList` | `usePeople(workspace, { thing? })` | |
| a workspace's open invite links, each with the people it brought (Share's links list, for its Admins) | | `InviteLinks { workspace }`, held with `useHeld` | |
| one open link's people (Share's link sheet and Revoke, for its Admins) | | `useInviteLink(workspace, invite)` (`InviteLink`, `/v1/web/kit`) | |
| every open invite link in the Pi, by the workspace it was made in (This Pi's All invite links, owners only) | `AllInviteLinks {}` | `useAllInviteLinks()` | |
| every group in the Pi, with who manages it and its members' count (This Pi's All groups, owners only) | `AllGroups {}` | `useAllGroups()` | |
| every person in the Pi, with a summary of their roles (This Pi's All people, owners only; their sign-ins counted: `PeopleSignIns {}`) | `AllPeople {}` | `useAllPeople()` | |
| one person's role rows (owners only) | | `usePersonRoles(person)` (`PersonRoles`, `/v1/web/kit`) | |
| whom the caller may give a role here (persons and groups), the groups an invite from here may join | | `usePicker(workspace, { purpose: "people" \| "inviteGroup" })` | |
| the sessions' agents the caller may give a role here, searched | | `useAgentsPicker(workspace, { query })` (`AgentsPicker`, a paged live view) | |
| where one target sits, by id (a deep link) | | `useLocate(target)` (a `Target`) | |
| where one thing lives, for a caller let in on it there | `ThingPlace { thing }` | | `getThing`'s second step (section 6) |
| where one archived workspace would come back, for a caller an archive list shows it to | `ArchivedPlace { workspace }` | | `pi__things__workspace__restore` (section 6) |
| the workspaces where the caller has a role, each with its role and path | `RolePlaces { under, kind, containers, makes, activity }` | `useRolePlaces(under, { containers?, makes? })` | `pi__things__workspace__workspaces` (section 6) |
| the workspaces and things of ids a page keeps in its own rows, named (a backup's sessions, a sidebar's places) | | `useTargetNames({ workspaces?, things?, at? })` (`TargetNames`, a chunk of up to 50 ids each, stable membership) | |
| the nearest of a kind at or above, the one here | `ThingsList`'s last row not hidden (below) | `useThings(workspace, { kind })`'s last row not hidden (below) | the held list, nearest last |
| one thing's reference | `self.get(Kind.contract, { workspace, thing })` (a workspace: `self.get(Workspace, { workspace })`) | `useThing(Kind, workspace, thing, read)` (a `Hold`, section 5), `useWorkspace(workspace, read)` (the same) | `HeldThing.ref`; a tool: `getThing(Kind, thing, ctx)`, with a tick `getThingWith(Kind, thing, tick, ctx)` (section 6) |
| what a workspace offers to make | `Workspace.makes` | `useWorkspace(workspace, ["makes"])`'s `held.data.makes` | `here.makes` (the session's), a make tool through `makeAsAgents` (section 6) |
| rows across a subtree as a registered Selection (a sidebar's sessions, its pins, every session for a backup) | `SelectionList { screen, selection, workspace }` held as the server (every row, no marks) | `useSelection(Selection, { workspace, screen? })` (sessions: section 20) | |

The pickers' and the owners' list hooks (`usePicker`, `useAgentsPicker`, `useAllPeople`, `useAllGroups`,
`useAllInviteLinks`, `useInviteLinks`, `useInviteLink`, `usePersonRoles`, `usePrivatePreview`) are `/v1/web/kit`'s: Share and This Pi, the things plugin's, draw them. The
other page hooks above are `/v1/web`'s.

- **A thing's row carries the caller's ticks** (`ThingListRow.ticks`, `ManagedRow.ticks`): sorted, each with every
  tick it gives, taken from the answer that lets the caller in (no second evaluation); a Hide holder's hidden row the
  ticks it would have shown; none on a bare row (`letIn: false`).
- **`ThingPlace { thing }`** answers the workspace a thing lives in, for a caller let in on it there (their rung at its
  place by rule (c), or a row on the thing alone, giving a tick on its kind): one keyed live answer, one denial for
  every other case (gone, archived, no role, a None row on it, no tick of its kind), so no existence oracle; a move to a
  place where the caller isn't let in denies them without the new id ever being sent. The frame that denies carries
  `workspace: ""` (no place, never passed on).
- **`ArchivedPlace { workspace }`** answers an archived workspace's `parent` (where `archiveWorkspace` restores it) and
  `name`, for a caller an archive list at or above that parent would show it to (the archive list's rule below, over
  its one line read by key): one live answer, read from the store as the archive list is, one denial for every other
  case (gone, live, inside an archived workspace, no role once restored), so no existence oracle; a restore denies its
  holders. The frame that denies carries `parent: ""` and `name: ""` (never passed on). A session's agents hold it as a
  person does; the server is no party.
- **`RolePlaces { under, kind, containers, makes, activity }`** answers every live workspace at or below `under` (`PI_WORKSPACE`:
  Pi) where the caller has a rung, of workspace kind `kind` (`""`: any; the worker's `workspaces({ kind })`), with
  `containers` only those of a registered kind holding workspaces (decided from the server's catalog, live: a kind
  uninstalled takes its places out, its return brings them back; a mention's places, Start's Where), and with `makes`
  (a kind's name; `""`: none) only those where they may make that kind (its make rule over their role there, inherited or their own; the one-here check is the make's
  own), each `{ workspace, kind, name, role, path }` (`path` from Pi, named), for a caller present or inert at `under`;
  with `activity` each also with `activity: { madeAt, touchedAt, attention }` (when it was made, its row facts' last
  activity and attention: `working` while a session's run goes on), patched by key as a listed row's facts change, so
  only a reader that wants it is told every turn of the sessions below (the agents' `workspaces`; a page asks none).
  Whole and live, ordered by key like every whole list (a reader sorts by path). Found from the caller's own role rows,
  never by a walk from Pi: the root is `under` when the caller has a role there, else the topmost of their places
  strictly below it; each root's subtree from the cached lines. Its cost is counted in three parts (grants read, subtree
  lines, path elements); rebuilding only a changed subtree inside a kept root is [ERNDL-1563 RolePlaces: rebuild only
  the changed subtree, reach only the views a change touches](https://linear.app/earendil/issue/ERNDL-1563) (planned).
- **Names by id: `useTargetNames({ workspaces?, things?, at? })`.** Problem: a page that keeps ids in its own rows (a
  backup's sessions, a sidebar's places it doesn't list, a plugin's stored thing ids) needs each one's name, icon and
  link, and a `Workspace` hold or a `Locate` per row only for that costs an object, its admission and its frames per
  row. Rule: one remote, `TargetNames { workspaces, things, at }`, names exactly the ids asked, as the caller may hold them,
  whole and live (a rename, a role given or taken, a move, an archive or a restore changes the rows of the ids it
  touches, patched by key; a commit that reaches none of them asks nothing):
  - `TargetWorkspace { workspace, kind, name, present }` where an ordinary `Workspace` hold admits the caller, by the
    very rules its admission reads: present (their role on the workspace itself, what `Gives` answers on it), or inert
    (`present: false`: on their way to where they are present, named, never opened, section 8); `kind` gives the icon
    and the root's word (`useNames().place(kind, name)`);
  - `TargetThing { thing, workspace, kind, name }` where `ThingPlace` admits the caller (section above): at the place it
    lives now, so a link to it (`{ kind: "thing", workspace, thing }`) follows a move; a thing that only comes down to
    where the caller is, from a home they aren't let in at, has none (as `ThingPlace`), unless asked with that place as
    `at` (`""`: none): then it is named at `at` where the caller's `Locate` there lets them in on it, not hidden (a
    session guest's things: the home first, the session only as the fallback, the open card's rule), its `workspace`
    `at`, live as what comes down to `at` changes (a switch, a thing made, moved or removed, or a place showing things
    from above or not, at `at` or above it);
  - every other id has no row, one way for every case (missing, archived, below a cut line, not let in): no existence
    oracle. No path (one target's breadcrumb is `Locate`'s), no ticks (they come with the target's own hold).
  Chord's params are flat values, so each side's ids travel as one text: sorted, deduped, joined by `,`. The hook holds
  each side in chunks of up to `TARGET_NAMES_CHUNK` (50, the paged lists' page), one `TargetNames` each (`useHeldEach`),
  by **stable membership** (`target-chunks.ts`: pure values; the hook keeps as React state the chunks a commit showed,
  for its page's host, so a render React abandons leaves nothing and another host starts from none): an id keeps its
  chunk until it leaves; new ids fill the chunks' free room first, smallest chunk first, then open new chunks; the order
  ids come in means nothing (a reorder builds nothing); while there are more than `ceil(n / 50) + 1` chunks for n ids,
  the smallest is dissolved into the others' room, so the count stays bounded. A chunk whose ids change is a new object,
  held **make-before-break**: its old object is kept until the new one has settled (answered, or been refused), and its
  ids keep their names from the old one meanwhile, a live, access-checked hold; then the old one is given back. So a
  More, an id leaving or joining never makes a name blink, and the chunks a change doesn't touch keep their objects.
  Equal chunks share one object across components; two components with the same ids may cut them differently (membership
  follows each one's history). An id holding a `,` names no stored target (the layer's ids are UUIDs) and is left out.
  50 is the bound of one object's work (a row costs keyed reads, O(depth): a workspace's line and those above it, never
  what it holds) and of its params' text, `TARGET_NAMES_TEXT` (50 UUIDs and their separators): a longer text fails the
  params check (`invalid`), and more than 50 ids within it are refused (`targetNamesTooMany`). It answers `{ loading,
  workspaces, things }`, each a `ReadonlyMap` by id, the same object while what it shows is the same (each id's row
  object and `loading`; a handover's release changes nothing shown); a caller may pass a new array each render (the ids
  are compared one by one); an id it has no row for is the page's to word (a backup's "A session"). For a person or a
  session's agents; server code has `Things` and `People`.
- **Children and things are separate questions.** A child workspace is listed where it sits, for whoever is present
  in it or on their way to where they are (inert, section 8); a thing where it lives or comes down, for whoever is
  let in on it (and as a bare row for managers).
- **Answers read as data are complete.** A caller's answer on a thing, however it is read (`thingsSourceOf`,
  `things.answerOf`, `givesTo`, `SessionAccess`, the Agents party's), lists the ticks given and every tick they give,
  the same ticks a reference to the thing is granted for that caller (section 3): documents with Write given answer
  `["read", "write"]`. Check access through a reference's `granted`; code reading an answer expands nothing.
- **Whole lists.** A workspace's things, its management listing, its people, the people and groups picker and a level of
  the tree are small (a workspace holds tens of things and children, a team a few hundred persons and groups) and come
  **whole**: each is one Chord list read whole (`self.list` without a first page) over an ordered source the World keeps
  current at every commit from its cached tables (presence, hides, places: the things store's `self.cache` tables, read
  synchronously), its rows told whole once and then as row diffs. One list object per question and caller, shared by
  every component and screen asking it: no screen id, no window, no `more`. Each list hook holds one list object of
  `/v1` (`ThingsList`, `ManagedThingsList`, `ShareList`, `PickerList`; their params the filters as names, `""` for none)
  and answers a `WholeHold`, in a hold's words: `{ kind: "loading" } | { kind: "unavailable", why } | { kind: "failed",
  error } | { kind: "ready", rows }` (`unavailable`: not present there, for the pickers no Share there; `failed`: the
  host refused the hold itself, its params refused, `error` in the reader's words; the page goes on). Filters take a
  kind or interface token (`{ kind: ModelProviderV2 }`); the hook sends the name. The page sorts a whole list for
  display and filters it by words itself, with `compareNames` (the folded name, the row's own key breaking ties) and
  `matchesWords` (each folded word of the query starts a word of the name) from `/v1`, the same folding the server's
  searches use.
- **The rows' order** is the one `/v1` declares with them: the things lists (`ThingRowOrder`, `ManagedRowOrder`) by
  each row's `level`, then its `thing`: nearest last (below); every other whole list by its key (its own id field).
- **Paged lists** are the ones that can grow without bound: a registered Selection (below), the archive list
  (`ArchivedList`) and the agents picker. A Selection and the archive list are each a Chord list over an ordered
  source, paged by the end Chord keeps for each window, one list object per screen (`screen`, the screen's id:
  `useScreenId()`, the history entry's key), answered as a `PagedHold`: a `WholeHold` whose ready state also has
  `moreAfter` and `more(ctx)` (a `Promise<null>`, nothing when nothing follows). Back to an entry gives its lists the
  id they had, so `useHeld` holds them again within its linger with no fetch; two entries of one address are two
  screens; an address replaced in place (`redirect`: a fallback, a closed tab, a view id written in) stays the same
  screen; each document's first entry gets a key of its own as the page starts (two browser tabs of one person, a link
  opened cold, are two screens; a reload keeps it). A page-wide caller names its own screen instead (`{ screen }`): its
  list is the page's, one hold across navigations. A window's end is a position, so rows sorted past it leave the
  window (Chord's window, as designed): every row of a list ordered by place does when a container above them is
  renamed or moved, and the window is told no row while more follow; the paged hooks then ask the next page
  themselves, answering `loading` meanwhile, so no empty state is drawn before the rows come.
- **Big trees expand on demand:** each open node holds its own `useWorkspace(node, ["children"])` (whose
  `children` is followed only while followed: holding it so is expanding the node) and `useThings`.
- **Each list hook's hold reads its list** (`read`, section 5): the first answer carries the rows, one round trip.
- **One visibility rule for every list:** hidden rows only for Hide holders there; a session's agents see lists by
  their role exactly as persons do; a row the caller isn't let in on leaves the server only in the management listing.
- **One row shape.** Every row has its own id (`thing`, `workspace`, `partyKey`, ...) and its `name`; where it comes
  from or sits is a workspace id, named by the page by id (from a path it located, or `FromLabel { from }`, section
  18, through `useTargetNames`), never by a name the server put on the row.
- **Thing row** (`ThingListRow`): `{ thing, kind, implements, name, view, from, level, hidden, available, letIn: true,
  fixed, kept, shares }`; `kept` who keeps it from which config file (`KeptFrom`: `{ keeper, layer, file }`, `null`:
  nobody; section 8, "Kept things"); `shares` whether the reader may share it here (Share here and Admin on it as seen from here, the
  check `Workspace.setRole` and `invite` make: a page offers Share, Add people and an invite to it exactly there);
  `view` its Opens with (`null`: none); `from` `null` for a thing living here, else the id of the workspace above it
  comes from, on the caller's own path (present or inert there: its name is theirs to see); `level` that workspace's
  depth on the path (Pi 0, the list's own workspace the deepest); `available: false` when its kind's plugin isn't
  installed (such a thing stays in plain lists, marked, and drops out of a list filtered by an interface: it can't be
  used); `fixed: true` for a fixed thing (section 8), so a page offers no Remove, Delete or Move on it whatever its
  kind.
- **Child row** (`ChildRow`, `Workspace.children`): `{ workspace, kind, name, leaf, presence }`, `leaf` whether it holds
  no workspaces (a leaf kind's, or one no plugin registers now: a move takes nothing into it), decided from the server's
  catalog, live as a workspace kind is installed or uninstalled; `presence` tagged: `{ kind:
  "present", touchedAt, attention, summary, marks }` (its facts, below, and the marks the caller has stored on it) or
  `{ kind: "inert" }` (a workspace on the caller's way to where they are present: its id, kind and name only, section
  8). A level lists every live workspace right below that the caller is present in or on their way through, of a
  registered kind or not (a workspace whose kind's plugin is gone keeps its place, the way to what is below it).
  Whether it is archived is the archive list's (a workspace anyone holds is live). The caller's topmost places are
  Pi's children: `useWorkspace(PI_WORKSPACE, ["children"])` holds Pi (`Workspace { workspace: "" }`, whatever its id),
  and a page lists its present children and, in place of each inert one, the places below it.
- **Archive list:** `useArchived(workspace)` (`ArchivedList { workspace, screen }`, rows `ArchivedRow { workspace,
  kind, name, parent, archivedAt }`, the newest archived first: by `archivedAt`, then the id, both descending) lists
  every archived workspace anywhere below `workspace` that a restore brings back (its parent live: one inside an
  archived workspace comes back with it), for a caller present or inert at `workspace`. A row is listed where the
  caller would be present in it once restored and is present or inert at its parent now: the union of what each live
  workspace at or below `workspace` would show of its archived children, so the parent is on the caller's path and a
  page names it through its own hold ("Fix deploy · in pi-mono"; `useWorkspace(row.parent, ["info"])`), where Restore and Delete
  are asked for a Move holder (section 8). `archivedAt` is the value of the archive holding the row out (when it was
  archived; rows a restore leaves archived below a workspace it brings back keep their archive's). Archived rows are
  no rows of the World's: the list's source holds the visible rows, read from the store at the store's turn and judged
  by the same access rules over the live access, the row's Private flag as its restore would leave it (a row naming
  its agents that comes back live outside it makes a session Private, section 11: the rows naming the rows' agents are
  read too, and a workspace or a thing's place where one sits made, archived, restored, removed or moved asks the list
  again, never its rename or facts). The archived lines are read in path order from the index of archived lines by
  path, a few dozen a seek; in path order a line's subtree is one range right after it, so once a row (or a removed
  line, its subtree still being cleared) is met, the next seek starts past its subtree: the lines read are the rows
  and at most one seek's worth per archived or removed subtree, however much each holds; then one statement for the
  caller's parties' role rows at the rows, and the rows naming their agents a page at a time (pages of at least a
  hundred). It is read when the list opens, after each archive, restore or removal of an archived workspace at or
  below `workspace` (an archive's lines leave the World; a restore and such a removal ask the lists at and above the
  parent they changed), for a role row of the caller's parties at, above or below `workspace` (one whose place went in
  the commit: always), for a line moved, gone or made Private at, above or below it, and when the caller's groups
  change; a closed list reads nothing, and an open one reads once per write that changes it. A row's facts, a rename,
  a thing's switch, another party's role never read it again. It is paged with its own `more` and has **no count** (a
  count would read every row, and count what the caller may not open). One inside an archived workspace is reached by
  restoring that one, or by id through the nearest live workspace above. A page showing a workspace that gets archived
  meanwhile shows it not available (section 21); nothing navigates away.
- **People here**: `usePeople(workspace, { thing? })` holds `ShareList { workspace, thing? }`, the people list and
  Share's (section 11): the whole list of `ShareRow { partyKey, party, name, unnamed, role, extras, from, by, set,
  rowHere, opens, extrasHere, owner }`, one per party with a row on the path from Pi to `workspace` (and on
  `thing`, when given) that is present here, for anyone present (a guest too: they see the people list like anyone with
  a role there; on a thing, for anyone let in on it, and for one who may share it there, so a thing whose kind lets no
  person in, the coding tools, shows its people to its Share holders): `role` the party's rung here (`roleAt`), `from`
  `null` for a row here, else the workspace above it was set at; `set` the rung its deciding row was set to (above
  `role` where a thing from above caps it: "Editor, set at Team, limited to Participant here"); `rowHere` whether the
  party has its own row on the list's target (what "Use inherited" removes), `extrasHere` the plugin roles that row
  adds (none without one: a role choice written there keeps those and the roles offered there, never one `extras` has
  from elsewhere that `setRole` would refuse); `opens` whether the party's page opens for the
  reader from here (`Locate`'s rule: a row of its own on the path, a person seen through a group whose members the
  reader may see, or a group at its home for its manager, a member or an owner; never a session's agents); `by` who set the row that decides (`ShareBy`: its setter, `ShareSetter`: a
  person, a session's agents, the system as the owner flag, a maker or a session's own agents, a plugin, or someone
  removed after setting it; or, for a row an invite link wrote, `{ kind: "link", maker }`, the link and the setter who
  made it),
  under the hidden-names rule. Names under the hidden-names rule: an agent the reader may not name has `name: ""` and
  `unnamed: true`, worded by the page. **The owners are listed for every reader** (things-decisions 219): each is a row
  with `owner: true` and its locked Admin row at Pi (its `from` and `by` that row's, whatever nearer Admin row of
  theirs, a maker's or a group's, gives the same rung); the page marks it "Owner" and offers no role menu on it. The World
  computes it from the rows on the place's path (a group is one row), kept live as rows, groups and Private change; a
  person's rename patches by key the rows showing their name, theirs and the ones they set (`by`), in each list (and in
  `Locate`), asking no list again (section 10). A role row asks again only the lists of things whose reader counts as
  its party, and every list of parties at and below its place. Share reads it. A move's report (section 8) keeps its
  party row without `extrasHere` and `owner` (a lost party has no row of its own at the workspace, and no owner is lost).
  Share's two Admin facts per party are objects of their own (Share there, live), held only while they show, so no
  other reader of the list pays their walks: the Private confirm's `PrivatePreview { workspace }`
  (`usePrivatePreview(workspace)`, `/v1/web/kit`'s; `leaving: listOf(PrivateLeaving { partyKey, party, name, unnamed,
  role })`, the parties with a role there whose role would be none were it Private: the World's walk with rows from
  above stopping there, an Admin row passing; the question waits for it, never saying "nobody" before it came) and the
  editable party sheet's `PartyInherited { workspace, thing, party }` (`/v1`; `thing` `""` for the workspace;
  `inherited: InheritedRole`, `{ role, from } | null`, what the party would have without its own row on that target,
  "Use inherited (Editor from P)", `from` the workspace whose row decides, `null` for a row on the thing itself, a
  group's; held only for a party with its own row there).
- **The pickers.** `usePicker(workspace, { purpose })` holds `PickerList { workspace, purpose }` for a Share holder
  (Admin) there: `"people"` the persons and groups they may give a role here, `"inviteGroup"` the groups an invite
  from here may join; whole and live (the World asks it again at every change of who has a role anywhere), the page
  filtering by words (`wordsOf`, `matches`) and sorting by name. Rows are `PickerRow { partyKey, party,
  name, unnamed, rosterPlugin?, members? }`. The optional `rosterPlugin` names the plugin syncing an external group.
  The distinct member count is shown where the caller may see a group's members. A pick not offered is refused by its `setRole`. The sessions' agents
  are never a whole list on the wire (an agent for every session the caller sees people in: tens of thousands in a team):
  `useAgentsPicker(workspace, { query, screen?, parent? })` (`/v1/web/kit`'s; its object, `AgentsPicker { workspace, screen, parent }`,
  one per screen, Share there, is the things plugin's own, no `/v1` export) holds a paged window (`more`, 50 a page)
  over the server's live view of the agents offered (rows `AgentPickRow { partyKey, party, name, unnamed, rank, sort,
  madeAt?, place? }`), newest first (`rank` the session's activity negated). Creation time and workspace appear only
  for sessions the caller may name. The `parent` filter narrows the offer to those sessions directly in one workspace.
  A query matches a session title prefix and, without a parent filter, a workspace name prefix. Matching rows sort by
  session name (`sort`). A new query starts the window
  again from its first page. The server keeps the view per caller, workspace, screen and query: one sorted array of the
  offered agents (O(offered sessions) pointers while a picker is open), found from the agents' rows on the workspaces
  on the caller's places' paths from Pi and below them (never by walking every session, never a role row on a thing),
  all offered at once over those rows (no walk per place of the caller's, nor of an agent's other rows: `offers`' rule
  computed for all of them). It is asked again whole at a presence change (a
  session made or removed is one, its agents' row with it; a session renamed too); a session's activity moves its
  agent's row by key in the views newest first that show it, its offer not walked again, and changes no view by name.
  The hook sends each query (and again once the page's connection is up) and answers a `PagedHold`. Share's Add people
  uses `"people"` and the agents picker.
- **Locating a target by id.** Problem: a deep-linked or restored tab knows only ids, an address must name its target's
  whole path, and paging through lists to find where it sits is unbounded. Rule: `useLocate(target)`, of a `Target`
  (a workspace, or a thing, a person or a group as seen from its workspace; `Locate`'s `under` is for server code), is
  a keyed, live read as the caller, never a list scan and never a worker start. It answers `{ kind: "ready", placement,
  path, row }` (`LocateAnswer`, tagged by `placement`), or in a hold's words `{ kind: "unavailable", why: undefined }`
  (`Locate`'s one identical denial, the wire's `denied`) for every case no list would show (not present, not let in on
  it and no bare row for them, hidden from a non-holder, gone, not under `under`), so it is no existence oracle, and
  `{ kind: "failed", error }` where its hold itself failed:
  - `path`: the path rows of every workspace from Pi down to `workspace`, `PathRow` `{ workspace, kind, name, present
    }`, `present: false` for an inert ancestor (one the caller isn't present in), named all the same (workspace names on
    a reader's own paths, section 8); the caller is present at least at `workspace`, but for a thing they are let in on
    by a row on it alone (an invite to the thing): located at the workspace it lives in only, every row of its path
    inert as they are; and for a group at its home (`"group"` below), whose rows are inert where they aren't present (a
    member present nowhere there); `under`, when given, must be a present row of it (else denied); O(depth), keyed
    reads of the World's lines. It is what an address names (section 21: a path that isn't it is not available) and
    what an app gets (its `path`; the end name a page shows is the row's `name`, none for a workspace);
  - `placement` `"here" | "above" | "hidden"` with `row` the thing's management row (`ManagedRow`;
    hidden only for Hide holders, a bare row only in the management listing's terms); `"people"` with the person's or
    group's `usePeople` row as seen from `workspace`, and `through`: `null` for a party present there by its own row,
    else the id of the group it is present through. A person with no row of their own there who is a member of a group
    with a role there (the person not removed there) is located for a reader who sees that group's row
    there and may see its members (section 10's rule, the one judgement `Group`'s admission uses: the server always, a
    present agent only where it manages the group): their row with `through` the group's id and `from` where that group
    has its row (of several such groups, the one with the nearest row, then by key), that group's role and setter, and
    the person's own `rowHere` (false) and `opens`, so a group's page opens its members'
    pages; it follows live (leaving the group, the group's row unset or set to None, turns it `unavailable`). It costs
    O(groups × depth). `"group"` with the group's own info (`{ group, name, managedBy }`, as `Group` has it) where a
    group has no people row there for the caller (no row of its own on the path, a None row, or the caller not
    present there) and `workspace` is its **home**: its managing workspace, or Pi for a group the people, a sign-in
    provider or a plugin manage. Every group's page opens there, a role anywhere or not (made without one, its last
    role taken away, the place it had it in deleted), for whoever its admission lets see it as its manager, a member
    or an owner (`AccessRules.groupAccess` with no meeting; one who sees it only by being present where it is present
    reaches it from that place's people list), the path's rows inert where the caller isn't present (a member at its
    home); "no role here" is a normal state, nothing missing. It follows live: a row there turns it `"people"`, a None
    row or none back to `"group"`, a rename patches it, the group's removal or the caller's leaving it (as manager or
    member) turns it `unavailable`. `"workspace"` (no thing, person or group asked) with the workspace's own `PathRow`
    (the path's last).
  It follows live: a revoke turns it `unavailable`; a rename of any workspace on the path, inert ones too, or a presence
  change at one, reaches the answer.
- **The management listing.** Problem: a manager must hide, delete or share things they aren't let in on (one with their
  own None row on it, which takes them out of it from every side; a kind that lets no person in at any rung). Rule:
  every thing a reader sees opens for them in some way, so a bare row exists only where they have an action on the thing
  there: Delete (Move here, and it lives here, not fixed; never moving it: section 8), Hide (it comes from above: hiding
  a shown one, any kind, or showing a hidden one) or Share (as `Workspace.setRole` on the thing accepts it: Share in the
  workspace, and Admin on the thing as seen from there): `{ thing, kind, implements, name, view, from, level, hidden,
  available, letIn: false, fixed, shares }` (no `onlyHere`: removing is deleting), which opens the thing's Settings face
  with exactly those actions; no "no access" mark. A thing they can neither open nor manage is in no list of theirs (no
  row, no count), and a kind with no tick at all (the secrets plugin's file vault) is listed to nobody. It is its own
  read (`useManagedThings`, nearest last like `useThings`); `useThings` never carries bare rows, and nothing else of
  such a thing: no reference or private state.
- **The nearest and the one here come from `useThings`** (no helper hooks for them): its rows, and `ThingsList`'s,
  always come nearest last by their declared order (`level`, then the thing's id), the same direction as the harness's
  held things and the prompt's sections (general first, specific last): from the top of the path down, the things living
  here last, ties by key; a page sorts them by name for display.

  ```ts
  const listed = useThings(project, { kind: SessionDefaultsKind });                     // whole, live, nearest last
  const rows = listed.kind === "ready" ? listed.rows : [];
  const nearest = rows.findLast((row) => !row.hidden);                                // hidden rows: Hide holders'
  const here = nearest?.from === null ? nearest : undefined;                          // the one living here
  ```

  The nearest is the last row **not hidden** there: a Hide holder's list carries the rows hidden
  there, which apply to nobody, so the page skips them as the server's resolution does.

  Server code reads the same list object (`ThingsList { workspace, kind, from }`, what `useThings` holds); the harness
  holds the nearest the agent is let in on. The known limit: a nearer thing the reader isn't let in on doesn't show (the
  list holds only what the reader is let in on), so the page shows the next one up; the server's own resolution (a
  session make's defaults, read as the server) is unaffected.
- **One here:** an `override` kind allows one thing per workspace (a second make or move is refused in the store's
  commit), so two pages racing to "Override here" make one. Any other kind adds up, any number per workspace.
- **Which override is in effect:** for an `override` kind a list shows every one the reader reaches, nearest last; the
  one in effect is the last row not hidden, and it overrides those above it; a place hiding one of the kind from above
  hides them all there (section 3), so their rows read hidden and the one in effect is the one living there, or none.
  What none means is the kind's to say, as the note of a from-above row's sheet beside Disable here (`thingPage`'s
  `hiddenLine`, section 5): coding tools "Disabled here: agents here and below get no coding tools.", AGENTS.md files
  "Disabled here: no AGENTS.md files are read here and below.", session defaults "Disabled here: new sessions here start
  from the built-in defaults (no model chosen, your home folder, shared)."; any other override kind "Disabled here: none
  of these apply here and below.". The agents' `pi__things__workspace__things` marks them (`inEffect`,
  `overrides`, section 6) from this order, so the agent sees which one applies before it acts.

### Row facts, summaries and marks

Lists show more of a row than its name: when a session was last active, whether it waits for someone, its last
answer, whether this person pinned it. Three kinds of facts carry that, each stored with the row in the things store
and read by every list and Selection (below) from memory:

```ts
// shared (/v1): a kind declares its rows' summary, typed by its schema, with the fields lists may filter and sort by
const SessionSummary = defineSummary({ version: 1, schema: obj({ answeredAt: opt(int()), title: opt(str()) }),
  fields: ["answeredAt", "title"] });
export const SessionWorkspace = sessionsPlugin.workspace("session", { ..., summary: SessionSummary });
// server (/v1/server): the kind's plugin publishes a row's facts after its own commit
await setRowFacts(things, SessionWorkspace, { row: session, touchedAt: Date.now(), attention: "working",
  summary: { answeredAt, title } }, ctx);
// shared: a mark a plugin declares (name, schema, the value of a row with none stored); server: registered
export const Pinned = codingPlugin.mark("pinned", bool(), false);   // "pi.coding.pinned"
serveMarks(host, [Pinned]);
// page: the person's own marks, set through MyMarks
const marks = useHeld(MyMarks, {}, []); // ready: marks.held.plain.set({ workspace, row, mark: Pinned.name, value: true }, ctx)
```

- **`touchedAt` and `attention` are generic:** every thing and workspace row has them. `touchedAt` is when it was last
  active (milliseconds; a session's last turn), `attention` what it asks of its viewers: `"none"`, `"working"`,
  `"needs-you"` or `"failed"`. Anyone who sees the row sees them. A workspace's own facts, with its summary, are also
  its `Workspace.activity` for a present holder (section 8), apart from its `info`.
- **A summary is the kind's own:** a small typed value per row (a session's last answer, its title), declared with the
  kind (`summary: defineSummary(...)` on `<plugin>Plugin.thing` or `.workspace`), checked as strict JSON of its schema
  when written, held in memory for every row of its kind (the kind keeps it small; no bound is enforced). Anyone who
  sees the row sees it, so it holds nothing a tick guards. Lists filter and sort by its declared `fields` only
  (numbers and texts at its top level, `Summary.field(name)` in a Selection; a text field sorts ascending, folded
  as names are, and a field that is a text in one selected kind and a number in another sorts no view).
- **Summary versions:** a new shape is a higher `version` with a pure `migrate(old, from)` from every version before.
  Stored summaries are read through it, never migrated by a job, and a row is stored in the new shape when its summary
  is next written. The store records each kind's summary form (its version and its schema's fingerprint) at every
  registration: a lower version, or another shape at the same version, is refused and reported, and the form in use
  before stays. A kind no plugin registers has no summary in use; back with the same form, its stored summaries show
  again.
- **Facts are published after the commit, never in it:** `setRowFacts(things, Kind, { row, touchedAt?, attention?,
  summary? }, ctx)` (`Things.setFacts`) is its own commit after the kind's (two objects, two transactions). A field
  left out stays. It is the kind's plugin's server code's, for rows of that kind only; a row of another kind is
  refused. It is idempotent, so a kind publishes again at its start the facts of the rows it reconciles, and a crash
  between the two commits leaves the old facts only until then. The write is checked at its turn against the summary
  in use (a registration between the call and the commit refuses it).
- **Marks are a person's own facts about a row** (pinned, read up to): an open set each plugin declares,
  `<plugin>Plugin.mark(short, schema, fallback)`, a flag, a number or a text, never content. `serveMarks(host,
  marks)` registers them while the plugin is installed (a fallback that is no value of the schema fails the plugin's
  load). One table keeps every set mark; a row at its fallback has none stored. A mark has no versions: a new shape is
  a new name. An uninstalled plugin's marks stay stored, and no list can name a mark nobody declares now.
- **A number mark may only rise:** `<plugin>Plugin.mark(short, schema, fallback, { rises: true })` on a number schema
  (`int()` or `num()`; a read-at: the sessions plugin's `ReadAt`), so a stale device can't move it back. A set below the
  stored value (its fallback when none is stored) is refused at the write's turn as `invalid` with the message key
  `markBelow` (`messageOf(error)?.key` on the page), which tells it from a value the schema refuses without matching
  text; a set of the stored value writes nothing. `rises` on any other schema throws at the declaration.
- **Marks are private to their person.** Only the person sets their own, through `MyMarks` (a person's object; anyone
  else is refused): `set({ workspace, row, mark, value })` stores a value its schema accepts on a row the person is let
  in on in `workspace` (a workspace's own row: itself); the fallback deletes the stored one; a mark nobody declares, a
  value its schema refuses and a row they aren't let in on (or that doesn't exist: no existence oracle) are refused.
  Only that person's lists read them: a row's `marks` and a Selection's `marked`, `unread` and `sort: { by: "mark" }`
  are the viewer's own marks, never anyone else's.
- **Archived rows** keep their facts and marks; marks follow their row out of memory and back (section 8).

### Selections

A screen that lists rows across a subtree (the coding rail's sessions, a sidebar's pins, an owner's Everything) asks
the things layer's World for a Selection: which rows (kinds as tokens, the kinds implementing an interface, or all),
where (`depth`: right in the workspace, anywhere below but inside sessions, everything), which of them (`where`: the
rows' facts, their summaries' declared fields, the viewer's marks, time windows), in which order (`sort`, then
`group`). A plugin registers each Selection it shows by name on the server, and a page or server code names it: no
caller sends a spec.

```ts
// shared (/v1): a Selection, written with tokens and helpers, checked at definition (its schema, the sort rule)
export const OtherSessions = codingPlugin.selection("other-sessions", {
  kinds: [SessionWorkspace], depth: "here",
  where: anyOf(
    touchedWithin(7 * DAY),
    attention("working", "needs-you"),
    unread(ReadAt, SessionSummary.field("answeredAt")),
  ),
  sort: [{ by: "touchedAt", dir: "desc" }],
});
// server: registered while the plugin is installed (`Selections`, the first in plugin order wins a name)
serveSelections(host, [OtherSessions]);
// page: one list object per screen (`SelectionList { screen, selection, workspace }`), the viewer the caller
const rows = useSelection(OtherSessions, { workspace: project });   // PagedHold<SelectionRow<WorkspaceId>>
// server code: the same list object, held as the server (the backup's catch-up, section 9)
const list = await ctx.get(SelectionList,
  { screen: backupPlugin.id("catch-up"), selection: LiveSessions.name, workspace: PI_WORKSPACE });
```

- **The helpers** build the spec's `where` as data: `touchedWithin(ms, field?)` (the field, `touchedAt` when left
  out, within the last `ms` milliseconds: after `now - ms`), `attention(...values)`, `unread(Mark, field)` (the
  viewer's number mark, a read-at, before the field), `marked(Mark, value)` (the viewer's mark has the value, its
  fallback when none is stored), `anyOf(...)` and `allOf(...)` (one level). A summary field is named through its
  summary, `Summary.field(name)`, typed to the fields it declares; `kinds` takes kind tokens, `{ implementing:
  Interface }` or `"all"`.
- **`SelectionList`'s params:** `workspace` is the root of the subtree the Selection runs under (`depth` counts from
  it; `PI_WORKSPACE`, `""`: Pi, whatever its id, as `Workspace` takes it); `screen` is whose paging window it is (the
  page's `useScreenId()` or its own `screen`, server code a name of its own). It never names the viewer: that is always
  the hold's principal (a page sending `screen: "server"` still sees as itself).
- **Who holds one:** a person present in `workspace`; or the server, for any workspace id (one of no workspace is an
  empty view), which sees every row (lines and things) and has no marks (a `marked` or `unread` condition and a mark
  sort read every mark at its fallback). A Selection of a name no plugin registers is denied (`selectionUnknown`), for
  the server too until a plugin registers it; one whose kinds may select thing kinds is denied for anyone but an owner
  or the server (`selectionOwners`: anyone else's things are a workspace's lists).
- **A time window ages out:** a row passes `touchedWithin(ms, field)` while its field is after `now - ms`, so "the last
  7 days" moves with time: the World takes a row out when its field ages past the window (an ordinary row removal its
  windows are told), checking its whole `where` again then (a row another condition of an `or` keeps stays). Time only
  turns a window false, so only a row a view holds through one is checked again: one timer queue per World (a heap of
  the rows due, one timer for the earliest), entries only for views with a window. Nothing about time is stored: a
  view built after a restart measures from its own now. The list's params never move with time: screens with equal
  params share the World's view of that key. There is no list of kept ids: a screen that also shows rows it has open
  (a session's tab) merges them with the Selection's rows itself.
- **A row** (`SelectionRow`) is `{ row, kind, name, parent, touchedAt, attention, summary, marks, g, m1, n1, s1, m2, n2,
  s2, t }`: its key `row` (a workspace's id or a thing's, a `SelectionRowKey`: the ids share one space; typed by the
  Selection's kinds, `SelectionRow<WorkspaceId>` over workspace kinds only, `SelectionRow<ThingId>` over thing kinds
  only, either over both, an interface or every kind), its kind and name, the workspace it sits in (`parent`), its
  facts, its summary in its kind's current shape, the marks the viewer has stored on it, and its place in the order as
  fields of its own (`SelectionRowOrder`: `g`, `m1`, `n1`, `s1`, `m2`, `n2`, `s2`, `t`, `row`), so a list's kept end is
  restored exactly after a restart: `g` the group, each fact, summary or mark key three fields (`m` true when missing,
  so a missing one sorts last both ways; `n` a number's value, negated when descending; `s` a text summary field's value
  folded as names are), `t` the text key. A place (`group: "where"`, a sort by where) is named by the folded names of
  the workspaces the viewer is present in and by the id of one above them they aren't: no hidden name leaves the server.
- **A registration changed** (the plugin reloaded with another spec, or uninstalled) builds that name's views again
  with the new spec, their screens told their rows whole; one whose name is unregistered holds nothing (reported).
- **A move reaches the views near it:** the views scoped at
  or below the moved workspace are built again; one scoped at a workspace on its old or new path takes the child of its
  scope on that path (a `here` view) or the moved subtree's rows (a deep view, built again when it orders by place);
  every other view is untouched. Place keys are read anew at and below it and for its two parents.
- **A mark or a fact reaches only the views that can hold its row:** routed by where the row sits (a workspace's
  parent and the workspaces above it, each thing's place and those above), to the views of the mark's person that
  select its kind.

Pickers use actor projections, not raw rows:
- **Model picker:** the model lists are split per model provider, and the worker gets one model's full definition only
  when it uses it.
  - `ModelProviderModels { provider }`: one model provider's summary rows, `{ providerName, refreshedAt, models:
    listOf(ModelInfo) }` (`refreshedAt` the thing's `modelsRefreshedAt`: a refresh may change the models' definitions,
    their prompt cache tiers say, and no row, so a worker fetches the models it uses again and the prompt cache tiers
    are read again)
    (`ModelInfo { model, name, reasoning, contextWindow, cost }`, `model` a `ModelId`; a list read whole, by name, so an
    unchanged model keeps its row and sends nothing; the thing's own `models` list as the server reads it, in its order,
    followed only while this list is read, the value after a failure told whole; none while its thing is removed or its
    place archived, as the thing's `ThingPlace` held as the server says, also when that came before the list was read,
    and its models again once the thing is restored or remade under its id), one object per model
    provider thing shared by every session and page, followed only while followed (the model picker's holds name
    `models`). Any signed-in person, session workers and the server are admitted: its rows carry no secret and no
    workspace or thing name (`providerName` is the provider's, "Anthropic").
  - `SessionModels { workspace, agents }` (version 4), small: `providers` (the model provider things some agents in the
    workspace may Use, nearest last, as every list ordered by nearness: the server's and the worker's), `listed` (a list
    of them, each `ListedProvider { provider, name, at }`: its name as people know it there, its thing's, "Personal
    Radius", else its provider's for a thing with none, read from the agents' answers, so a reader present there sees
    the names they would see in the place's things; `at` its place, nearest last; what a page reads) and `complete` (the answers are in and every listed
    provider's rows arrived; a provider is never listed before its rows, and one whose object can't be made or whose
    name or rows fail is left out, never waited for, until they work again). `agents` names which: `own`, the session
    `workspace`'s own agents (`agent:S`), for a caller `SessionAccess` lets in on the agent thing; `new`, a new session's
    agents there (`NEW_AGENTS`: Editor of their session, so Participant on things from above, section 11), for anyone
    present there. The caller knows which (a session's composer, picker and worker `own`; the start screen, the
    new-session and project forms, a defaults screen and the things layer's `model` requirement `new`; the mentions'
    model source `own` for the session's own workspace, else `new`), so the server reads no workspace's kind and each
    list is one computation over exactly one view of the agents' answers (`SessionModelSet`); `own` of a workspace that
    is no session lists none. Its `worker` tick (the server, and a session's own worker of its `own` list) gives
    `definition({ provider, model })`, one pi-ai `Model` fetched when a conversation is configured with it (the worker
    keeps only the models in use; the thing's kind defines it through the server registry `ModelDefinitions`, keyed by
    kind; a model the provider doesn't offer is refused with its own code, `NOT_OFFERED`, which the worker tells from a failure to answer, tried again), and `list({ query? })`,
    the merged rows filtered on the server (the agent's `pi__providers__model_provider__models`; each word of the query
    a prefix of a word of the folded provider names, its own and its pi-ai provider's, or model name, as names fold).
  - `useSessionModels(workspace, agents)` holds the provider list and each listed provider's
    `ModelProviderModels` through `useHeld` (one hold per provider for the page, shared across sessions) and answer
    `ProviderRows[]` (`{ provider, name, providerName, models }`, `provider` the model provider's thing id, a
    `ProviderId`, a `ModelChoice`'s `provider`; `name` its name as people know it there, `SessionModels`' `listed`, what
    pickers and the `@` hints show, so two logins of one provider, "Radius" and "Personal Radius", are told apart;
    `providerName` its pi-ai provider's, "Radius") in the session's order, as a hold's states: `loading` (also while
    not complete), `unavailable` with why (the host's words, else the plugin's), `failed` with its words, `ready` with
    the rows (`useHeldEach`, `/v1/web`: the page's holds for a list of params that changes); every reader says a refusal
    or a failure instead of waiting for good (the start screen then makes its session without a model). `useModelNotice(models, choice)` answers what
    a host says above its field when no model can answer (no model offered there, or the choice not offered there, and
    that messages get no answer until that changes), `undefined` while either loads or while the choice is offered or
    one can be chosen; the picker's toolbar look draws by the same rule. `<ModelPicker models value onChange?
    returnFocus? variant? />` draws them (section 18): the model provider in use first, then those the person chose last
    on the device, then the nearest first, and searches on the page by the same word rule, ranking what matches. Making
    the session checks again (`requires`, section 9).
- **Machine picker:** `Machines { workspace }`: the machines the person may use there, as rows `MachineRow { machine,
  name, sortName, usable, agentsWork, status }` (`machine` the machine thing's, a `MachineId`; `sortName` the name folded,
  `foldName`; `status` the machine's as the keeper last saw it, `unavailable` offline after a failed connect: the folder
  picker greys it; `Machines` is at version 4: `status` from version 2, `machines` a list from version 4); machines
  they may only edit show as not usable. `machines` is a whole list, live, by folded name, then id, over a private
  ordered source per (workspace, caller): one derive over the caller's and the Agents party's `givesTo` answers
  there, keeping the things whose kind
  implements the machine interface (an uninstalled kind implements nothing: its things drop out), no query of its own,
  and each machine's status from the keeper apart from it (a keeper change visits the machines alone); each change is
  told as the splices of the rows that changed, so a change no row shows sends nothing and one machine's change tells
  its row alone. Server code reading it once follows the list for the look (`watch`, then `stop`); the attach socket
  follows it for its whole connection. It admits a person or an agent present in the workspace (an answer on its own
  row), else denied with `notHere`. `useMachines(workspace)` answers the hold's states: `loading`, `unavailable`
  (`why`), `failed` (`error`), or `ready` with the rows (`MachinesHold`). **The machine rule** (`machineTick`, `machineAvailable`,
  `machineDenial`, `checkMachine`; `/v1/server/environments`) is the same in the picker, Files (its listings and the folder and file
  pickers; streamed transfers included), Terminals, a new session's start location (R41) and a move: a person needs Use,
  an agent Work; server code always may. `checkMachine` refuses with the message the person or agent reads: not
  available here (no answer), no Use (a person let in by another tick, an SSH host's Edit), no Work (an agent);
  `machineDenial` answers the same words as data, for an admission over the rule (`Files`, which admits a person with
  Use on the machine in the workspace, live, and denies with them).

---

## 15. Secrets: the vault

A vault keeps one immutable encryption key, never secret values. `Secrets` keeps each authenticated encrypted value in
its own Chord store. Pi starts with a fixed `pi.secrets.file` thing whose key is in a protected file outside Pi's data
directory. On a macOS server, the owner can migrate to `pi.secrets.macos-keychain`, which keeps its key in the server
user's Keychain. Both kinds implement the marker interface `pi.secrets.vault` (`VaultV1`, section 7). A secret belongs
to one ordinary thing and goes with it.

```ts
// Server only, including during the thing's `making`: every secret uses Pi's active vault.
const secrets = await ctx.get(Secrets, {});
const token = await secrets.put({ value: credential, thing }, ctx);
const value = await secrets.get({ token, thing }, ctx); // Refused when it is not this thing's.
await secrets.replace({ token, thing, value: refreshed }, ctx);
await secrets.remove({ token, thing }, ctx);
```

`value` is a bounded byte array, such as a provider's serialized credential. `withSecret` reads it for one callback
and clears the returned buffer in `finally`; a caller that uses `get` directly clears its own copy.

- **One active vault:** `put` requires Pi's seeded `pi.secrets.file` thing and uses the active custodian.
  Plugins' value calls take no vault or workspace selector. The owner's Secrets settings can switch custody for the
  whole Pi. A migration makes a new vault Thing and encryption key, switches new writes to it, and re-encrypts the
  existing values. Choosing the current kind rotates the key. An interrupted migration can resume from its saved phase.
- **Key-only custody:** the custodian receives only the vault id and its registered key fingerprint. It returns a
  fresh 32-byte key copy only on a match, for reads and writes; Secrets clears it. It never receives a token,
  thing-controlled text, plaintext, nonce, tag or ciphertext. Missing, unsafe or wrong key material fails closed with a
  finite `secrets.*` error.
- **Safe public errors:** the stable codes are `pi.secrets.access-denied`,
  `pi.secrets.item-missing`,
  `pi.secrets.key-missing` and `pi.secrets.vault-failed`. Each carries translated
  person-facing `MessageData`; filesystem, custodian, Provider, key-fingerprint, ciphertext, path, payload and
  internal-storage diagnostics do not cross the public Secrets API.
- **Split storage:** the things store's records plugins bind to things (`ThingRecords` in `/v1/server`, the table
  `pi.things.secrets`, version 3: its stored name kept though records have owners) keep the server-only `token`, the
  ordinary `thing`, a `committed` flag and the `owner` plugin; the secrets plugin's are those of owner `pi.secrets`, its
  own name. The things layer knows nothing of what a record stands for.
  Secrets' private `pi.secrets.encrypted-values` table keeps the same association plus vault, nonce, ciphertext and tag.
  AES-256-GCM authenticates the token, thing and vault. The persisted `pi.secrets.vault-custody` document records the
  active vault id and its expected key fingerprint before the vault Thing commits; a retried make keeps that custody.
- **A recoverable write:** `put` first reserves a record (`ThingRecords.reserve`) with `committed: false`, then encrypts and
  inserts the provisional value, then atomically sets `committed: true` while the ordinary thing is still live or still
  making (a thing's `making` is written down as a `pi.things.making` job, so a make that doesn't stand retires what it
  wrote). The promotion is the successful write's linearization point. Before a Secrets object goes live, it removes
  pending writes and their exact provisional ciphertext and sweeps encrypted rows with no committed Things record. Chord
  seals any previous Secrets attempt before this cleanup.
- **Gone with the thing:** `pi.things.retire` runs the kind's idempotent `deleted` hook and, for each owner of a
  record bound to the thing, that owner's step (`ThingCleanups`, waited for until its plugin contributes it: the
  secrets plugin's removes the thing's values) in one retrying attempt. Removal deletes the Things record before ciphertext and needs no key or
  working custodian. Interrupted deletion leaves unbound ciphertext for startup recovery. A make refused or abandoned
  after `put` follows the same retirement path; owner retirement wins over an in-flight pending secret write.
- **Stable token:** replacement uses the same token and thing, with a fresh nonce under the primary vault. The calling plugin
  coordinates concurrent replacements.
- **Only the current secrets of a thing:** `Secrets.keepOnly({ thing, tokens? })` removes every secret of `thing` but
  `tokens` (none given: every one), without a key lookup, once the puts already queued on the things store landed; a
  plugin keeping its current secrets per thing (an MCP server's sign-in, a model provider's credential, a machine's
  sign-in with its retired ones still leaving) runs it as it starts, for the secrets it replaced or a sign-in
  cancelled meanwhile left.
- **Providers cross the boundary safely:** a model provider serializes its adopted credential into a temporary byte
  buffer, puts it in Secrets, clears the buffer, and stores only the opaque token and safe account metadata.
  Signing in again commits a new token and its metadata together, then removes the displaced secret. A model
  provider Thing owns only its credentials. Before its store goes live, Providers waits for earlier Things
  transactions and removes any committed secret of a recorded provider that it does not select. This needs no
  vault key; a cleanup failure delays activation. A refresh replaces its leased secret;
  metadata and lease updates apply only while that token is selected. An interruption between rotation and metadata
  can leave the previous model list until a successful rotation or sign-in. The public provider row exposes no token.
- **Agents never get the stored value:** a worker cannot hold `Secrets`. Provider server code resolves the credential
  only to construct request-scoped authorization; no stored credential, token, ciphertext or key reaches a
  page, worker store, tool result, prompt, transcript or model context.
- **The Pi's sign-in to Radius** (the Radius plugin): the one fixed thing in Global (`pi.radius.account`, version 5,
  Settings → Radius) owns the credential. Manage is an Admin's; only an owner signs in, signs out or changes a switch.
  Settings and Home use the same `SignInForm` for pi-ai's Radius login (OAuth only, browser or device code).
  Its Auth flow is named `pi.radius.account`, not `pi.providers.radius`, so Home never resumes or adopts an
  attempt meant for a Radius model provider with its own sign-in. The owner hands the finished attempt to `signIn`.
  The plugin checks the gateway and reads the principal, organization and name at `/v1/context` before selecting the
  credential.
  `saveSignInCredential` stores it in Secrets under the fixed thing,
  not a model provider. The plugin's own store selects and refreshes it (`credential.ts`, its table `credential`) through
  the same pi-ai code and refresh lease as a model provider's (`authorizeStored`, section 7). It works even with no model
  provider. Each choice takes a generation so a late approval cannot overwrite a newer choice. Each selected sign-in
  gets a fresh id: its identity and credential must name the same sign-in. `signOut` drops the global credential, not
  the switches or any model provider with its own sign-in. No model provider becomes the global sign-in, and a
  credential the providers plugin holds is not carried over to the plugin's own: the owner signs in once after each
  change.
  Server code uses `RadiusAccess` (`/v1/server/radius`, section 19). Concurrent callers share one request for a fresh
  bearer. Each new bearer (compared by hash) must match both the principal and organization at `/v1/context` before
  use. A changed identity, an ended session or another gateway asks for a fresh sign-in (`account`, `AccountState`,
  `SignInAgainWhy`). The plugin and pi-ai share `radiusGateway` (`/v1/server`: `P4_RADIUS_GATEWAY`'s origin, `https:`
  or a loopback `http:`, else Radius's own). `P4_MODEL_CATALOG` names, by the same rule, where the server fetches live
  model catalogs (`ServerRuntime.modelCatalogOrigin`, pi.dev otherwise; a bad value is reported, naming the variable,
  and turns them off instead of stopping the server). A credential is bound to the gateway that issued it: pi-ai refuses a
  different one before request auth, credential refresh or catalog refresh. A non-default gateway lists Radius's models
  once its `/v1/config` answered (below: pi-ai ships Radius's models for Radius's own gateway only).
  The owner's commands are `radius-status`, `radius-login` (the same pi-ai OAuth flow by device code, held with
  `CredentialSignIns.hold`) and `radius-logout`. Signing in on the page or signing out ends a pending command sign-in.
- **Add Radius models to Pi** (`models`, `setModels`, on by default) keeps one thing of Radius's models in Pi
  (`RadiusModels`, `pi.radius.models`, a kind of the plugin's implementing `ModelProviderV5`, version 5: version 1
  implements `ModelProviderV1`, version 2 `ModelProviderV2`, version 3 `ModelProviderV3`, version 4
  `ModelProviderV4`; its prompt cache settings a thing value; no make),
  named "Radius", made by the plugin in Global at sign-in with the key `models`. It owns no secret: `models` lists
  Radius's models (`providerType` `radius`, OAuth) while the Pi is signed in, none otherwise (`info.catalog` failed while
  pi-ai's Radius provider can't be read, tried again a quarter of an hour later); Use's `authorize` gives the
  global sign-in's fresh, verified bearer; `signInAgain` is refused (sign in under Global → Radius). Its worker request
  code is pi-ai's Radius provider (`ModelProviderCode`), its models' definitions the plugin's `ModelDefinitions` entry,
  both from the list shown (the gateway's `baseUrl` in each definition).
  **The list** is the gateway's for the sign-in's organization (`RadiusModelsOffered`, `radius-models.ts`, over
  `GatewayModels`, `gateway-models.ts`): pi-ai's Radius provider's `refreshModels` (the gateway's `/v1/config`), run
  through a private pi-ai `Models` whose `ModelsStore` is the sign-in's row and whose credential is the sign-in's fresh
  bearer from `RadiusAccountSignIn.token`, handed to pi-ai as an API key (the bearer's rotation stays the plugin's); a
  fresh pi-ai provider per run, as pi-ai's keeps its last list in memory. Until the sign-in has a list, pi-ai's shipped
  Radius list (none off Radius's own gateway). The lists are a table of the plugin's own (`models-lists`,
  `models-lists.ts`, owned by `RadiusModelsOffered`, keyed by the sign-in's `signIn`, holding an `AccountCatalog`
  (version 2; version 1 held pi-ai's `ModelsStoreEntry`): only the models that pass `usableModels` are saved, the rest
  left out, and a list none of whose models passes fails the check, nothing saved; a check shows the list as saved,
  never pi-ai's copy of the gateway's answer), not a column of the credential's row: the Radius thing, the credential and the models are
  three objects. Only the current sign-in's row is shown; the others are deleted when the sign-in changes and as the
  object opens (also a start signed out), and a run's writes land only under the sign-in it started with (a sign-in
  again, a sign-out or the object's end aborts it). The saved list is restored as the object opens (a restart shows
  it, offline too); while the object is held the gateway is checked at sign-in, then every four hours (a saved list
  older than four hours is checked as it activates, a newer one at its four-hour mark), only while the Pi's sign-in is
  usable (the timer, a `CheckSchedule`, is paused while it must sign in again, the list kept); a check has 30 s, its save included (one cut
  off during its save can leave the saved list newer than the one shown until the next check, Refresh or restart); a
  failed check is tried again after a quarter of an hour, the list kept and the failure reported (`radius: Radius's
  models were not refreshed`, the gateway's answer with the bearer redacted). `modelsRefreshedAt` is when the
  gateway's list was last fetched (`never` until then), `none` while the Pi has no usable sign-in (signed out, or
  asked to sign in again for any reason); `refreshModels` (Manage)
  fetches it now and runs to its end whether or not its caller still waits; it is refused without a usable sign-in
  (`notSignedIn`), with the gateway's words when it fails (the providers plugin's `refreshFailed`), and when the
  sign-in changed meanwhile (`signedInAgain`).
  Its Settings shows its models, "Models last refreshed" with Refresh for Manage (`ModelsRefreshedRow`; neither without
  a usable sign-in), its
  prompt cache settings, and "Open Global → Radius" instead of Sign in again. It can be moved and shared as
  usual. While signed out it stays but offers no models or auth. Turning the switch off removes only this provider (a
  removal the things layer refuses, its place archived, leaves it and the switch on, the call failing with the reason;
  one that didn't finish is done by the next pass); deleting it by hand turns the switch off. Turning it back on
  recreates it with the same id, so saved model choices work again. The switch's document (version 2) turns version
  1's `pi.providers.radius` provider over the sign-in into one being deleted, so the next pass replaces it, also one
  whose make a stop interrupted (deleted by its key as the object opens); a saved model choice naming it needs one new
  pick. A Radius model provider made through + New → Model provider → Radius signs in with its own OAuth or API key and
  is independent of the switch.
- **Add Radius tools to Pi** (`tools`, `setTools`, on by default) keeps one MCP server in Pi (the mcp plugin's
  kind), named "radius", made by the plugin at the
  gateway's `/mcp` with the key `pi.radius.mcp` (the kind is the mcp plugin's, so the key names the plugin), signed in
  through the plugin's sign-in source (`McpSignInSources`, `/v1/server/mcp`: the Pi's sign-in to Radius, its token
  fresh at each request, for that address only; only the source's maker makes such a server, and nobody changes its
  address or signs it in otherwise): made while signed in, deleted when turned off; deleted by hand, the switch turns
  off. Agents get its tools as any MCP server's (`mcp__radius__<tool>`), through Use where it lives: Pi, so every
  session there by default; its Share narrows it.
- **Remote access through Radius** (the Radius plugin, `remote.ts`): the switch "Remote access" in Settings
  → Radius (`remote`, `setRemote`; off until an owner turns it on: it opens the Pi to the owner's Radius account)
  keeps, while the Pi is signed in, one host link to Radius's relay (`wss://<gateway>/v1/servers/<server id>/connect`,
  `pi-server.host.v5`, the sign-in's bearer fresh at each connect, `name` the machine's host name (p4 has no Pi name
  yet, so no rename is sent), `bridge=pi-host`, `replace=1` unless another host replaced it); the thing shows how it
  stands (`remoteStatus`, `RemoteStatus`: off, connecting, online with the Pi's page in the Radius shell, offline and
  trying again, and why). The server id is a UUID kept in the plugin's store, new only when another account or gateway
  signs in (the sign-in's verified
  principal and organization, `RadiusAccess`; Radius derives the Pi's origin from them). Channels go to p4 on loopback, marked as relayed by the plugin's `HttpRelay` (a per-process secret,
  the public origin, the shell from cortex's `x-radius-shell-origin` when it is the gateway's own: `P4_RADIUS_SHELL`
  for another gateway): HTTP ones on the host socket with credit, WebSocket ones on a socket of their own. Only the
  owner's channels (principal id and organization) to p4's own page are opened; members, guests, streams and Pi
  clients' channels are refused (1008). A channel naming one of This device's forwards (the ports plugin's, below)
  goes to its program on `localhost:<port>` as pi-env's forward proxy sends a Radius machine's (never p4's own port):
  the owner's to any forward, no principal's only to a public one, anything else answered as unknown (404, 1008). The
  relay's upgrade answer names the forward origins' templates (`x-radius-forward-origin`,
  `x-radius-public-forward-origin`, a literal `{forward}`), which p4 fills with a forward's id. The `radius` sign-in provider (`/_p4/sign-in/radius/`, where the shell
  sends a signed-out frame) checks the relayed principal against the registration and issues a sign-in directly for
  the machine's owner (`SignIns.issue`, provider `pi.radius.remote-owner`). It does not map that principal to a person
  in the roster. Previously issued sign-ins still work. When a verified roster includes the subject again, it can
  repair an old owner mapping without replacing the enrolled person. Turning the switch off, signing out or another
  account's sign-in closes the link; Radius has no way for a Pi to remove its registration (it drops a Pi offline for
  30 days).
- **Backup separation:** ordinary Chord backup carries records, recovery metadata, authenticated ciphertext and key
  fingerprints, but no keys. Restoring saved secrets requires the original keys. Keep a file vault's recovery key or
  keep the original Keychain items readable by the macOS account that runs the restored Pi. A backup during migration
  can need both the source and destination keys. Migration does not delete old keys. Keychain access uses macOS's
  `security` helper for each load; Pi does not keep a key cache.
- **Sealed values:** `Secrets.seal({ value })` encrypts bytes with the primary vault's key for a caller that keeps them
  outside the table (`Sealed`: the vault, its key's fingerprint, nonce, ciphertext and tag; AES-256-GCM authenticates
  the vault, apart from any row); `Secrets.unseal({ sealed })` opens one with the exact key it names, also a vault no
  thing here records (the file vault's key path, as for a seed interrupted before its thing). Nothing is stored.
- **A restore's carry-over** (the backup plugin's `RestoreCarryOvers`, section 19): a restore replaces the new Pi whole
  and restarts into it; what the new Pi's first start set up would be gone. A carry-over is made with
  `restoreCarryOver(schema, { name, stage, exported, refreshed?, apply })`: its record's schema types every part.
  As the restore's first step, before anything is pulled, each contributed carry-over exports its record (`null`:
  nothing to carry), under the restore's cancellation (its Cancel or a reload stops a blocked export; the page shows the
  restore under way meanwhile). A carry-over with an empty name or a stage of none of these is refused before any export
  runs. A record must be JSON and of its schema once through JSON; one that isn't refuses the restore, reported with the
  carry-over's name and a fixed reason, never where in the record (its keys may be secrets). Once the pull is done, a
  carry-over with `refreshed` that exported a record reads it again (a refreshing token the pull may have made stale):
  its record, checked the same way, replaces the exported one (`null` keeps that). Each record's JSON is sealed with the
  new Pi's key in chunks of at most `MAX_SECRET_VALUE_BYTES` (a record has no size bound) into
  `restore-carry-over.json` in the staging folder (any of these throwing refuses the restore, nothing marked); the start
  moves it into the data directory with the stores (never uploaded: a backup sends stores only). Each write of the file
  is a temporary file renamed over it; a failed write removes the temporary file and leaves the file as it was.
- - **Applying the carry-over:** once live, the restored Pi applies the records in stage order: `browser` (the owner's
  browser sign-ins, first so the owner is signed in again as early as possible), `vault`, `sign-ins`, `machines`. Each
  is opened with `unseal` (the new Pi's key lives outside the data directory and survives), its chunks put together,
  checked once against its carry-over's schema (the file is the trust boundary: `apply` gets the typed record), and
  dropped from the file once applied, the file with the last. A record whose carry-over is not contributed yet waits,
  the ones after it with it, until the registry changes; one whose apply throws stays for the next pass, as does one
  whose key isn't here (`key-missing`); one damaged (`item-unreadable`, not JSON) or failing its schema is reported by a
  fixed reason and dropped; a damaged file is dropped. `apply` matches what the restored Pi has first (the model
  provider of the same type and account, the host at the same address) and changes it, adding only what has no match, so
  a rerun after a crash ends the same. Nothing waits for anyone after the restart. A carry-over may clean up after every
  record applied (`finish`, a `CarryOverFinish`): until then its record stays in the file marked `applied` (a file
  written without the mark reads as not applied; `carryOverPending` no longer counts it); then, in one durable write
  (the folder synced), every finishing record is replaced by its `checkpoint` (no secret: no key is needed to read it),
  in reverse stage order, and each cleanup `run`s from its checkpoint, which leaves the file once it ran: a throw or a
  crash runs it again, so `run` gives the same result twice.
- **The vault over a restore:** the secrets plugin's own record, at `vault`, is the new Pi's vault selection. The new
  Pi must use a file vault with no migration in progress: its key is looked up by vault id after the stores are replaced,
  when the new Pi's vault Thing no longer exists. The old Pi's file key is decided once, at the restore: the restore card takes the old Pi's recovery key (optional, hidden as a
  credential's field is) before Restore (`BackupKind.restore`'s `key`), and after the pull, before the restore is
  marked, the secrets plugin checks it (`Secrets.stageRecoveryKey`) on the staged server store, read-only: the key must
  be its primary vault's (its fingerprint the staged vault selection's, read through Chord's document reads; a
  migration's source vault's key is refused, as only one key is typed), and one of that vault's values must authenticate
  with it (AES-GCM with the row's binding; each tried until one opens, so a damaged row is no refusal). A key that is
  not, or opens none, refuses the restore ("That key doesn't open this backup's logins"), nothing staged; a staged Pi
  with no value (no table, or an empty one) checks nothing. As the restore's last step before its mark, the decision is
  staged beside the restored stores (`secrets-restore-key.json`: the vault, its fingerprint, and the restore attempt, a
  fresh id the vault's carried record holds, exported before the pull; no secret), which the start moves into the data
  directory with them, and then the key is written as that vault's key beside the data directory (the file vault's
  `restoreKey`, which removes a key it published if its write fails after, and clears what an earlier write cut off
  left; a key already there is kept as it is, only those leftovers cleared); a restore that fails or is cancelled before
  the mark removes the key file it wrote with what it staged (`Secrets.unstageRecoveryKey`); a stuck one keeps it, as
  its next start may take the staged Pi. After the restart nothing waits. The restored primary file vault is kept only
  for the key this restore was given (the staged decision names it and this attempt, so one a cut-off attempt left, even
  for a keyless retry of the same backup, is no decision; checked before anything else, also when the restored vault is
  the carried one's own); given it but its key gone, the record fails and stays for the next pass, the old values kept;
  a vault that keeps its own key is kept whenever it is readable; what the later carry-overs store goes into the kept
  vault. A server without macOS Keychain cannot keep Keychain-backed values. On macOS, Keychain can report a failed
  search as a missing item, so the record waits for the key without dropping the values. This rule applies to the
  primary vault and to the source of a migration. When the source key is definitively absent in a kept vault, the
  restore drops those source values and ends the migration (`EncryptedValueStore.dropSource`). Otherwise a key file of the restored vault left here
  (a restore cut off after writing it) is removed first (a failed removal is tried again at the next pass), then the new
  Pi's vault is adopted (no migration), every value of another vault dropped, unreadable here anyway, so their things
  see `item-missing` and ask to sign in again: a file's presence is no decision. A backup taken after a vault
  migration's switch and before its `finish` holds values of two vaults; adopting keeps the migration's source, its
  values with it, when that key is here (`EncryptedValueStore.adopt({ primary, source })`), for `finish` to move to the
  adopted vault. A plugin tells whether a secret can't be had here with the secrets contract's `valueUnavailable(error)`
  (`item-missing`, `item-unreadable`, `key-missing`, `access-denied`); `vault-failed` passes on. Its `finish` removes
  the staged decision and the new Pi's key file once no vault uses it (the restored vault kept): no backup needs it, as
  a new Pi uploads none before its restore, and the old key was checked at the restore, the one place it is entered. A
  key's removal checks its folder without following a link (one swapped for a link or junction is refused, nothing
  removed; a real one goes whoever owns it and whatever its mode, as those rules are for reading the key), unlinks its
  file and what a write cut off left by the writers' exact names (`<folder>.tmp-` and six characters beside it, `.key-`
  and twelve hex digits in it), and its folder only when nothing else is in it. The recovery key is the built-in file
  vault's 32 key bytes in Crockford base32, groups of four joined by `-` (separators, spaces and case ignored as typed,
  I and L read as 1, O as 0). The owner can show it in Backup Settings while backups are on (`RecoveryKeyRow`,
  `VaultRecovery.recoveryKey`) or temporarily after switching to or rotating a file vault. A vault that keeps its own
  key, or no vault, has no recovery key (`no-recovery-key`).
- **Secrets settings:** Settings → This Pi → Secrets shows things with committed secret bindings, grouped by their
  plugin, and the active vault. It offers compatible `VaultBackends` registered by their vault kinds' owners. The
  backend can supply the display label and the Thing's make input. The inventory reads metadata without decrypting values.

---

## 16. Preferences

The preferences plugin owns the shared infrastructure; Chrome's theme and language use it.
The host bridge reads the same theme preference in hosted pages, sending the raw System/Light/Dark choice in its
`hello` and reporting changes with `appearance`. It greets at once with the theme this browser saw last (the
chrome's `rememberedTheme`, System when none), which the chrome also draws until the preference answers, so the host
uncovers the page before its connection is up; it follows the saved choice when it arrives. Signed-out pages greet
with System.
Start in, Home app, the coding sidebar and remembered workspace views remain planned.

Preferences are per person and key, not things. A plugin declares one in shared code and registers it on the server:

```ts
// chrome/preferences.ts
export const Theme = chromePlugin.preference<"system" | "light" | "dark">("theme", { // "pi.chrome.theme"
  version: 1,
  schema: oneOf("system", "light", "dark"),
  default: "system",
});
// chrome/server.ts
self.contribute(Preferences, [Theme]);
// chrome/web.tsx
preferenceView(self, { preference: Theme, title: messages.message("theme"), component: ThemePicker });
function ThemePicker(named: PreferenceControlProps) {         // the ids of its row's label and line
  const [theme, setTheme] = usePreference(Theme);          // the signed-in person's value, live
  return <PreferenceChoice value={theme} options={THEMES} onPick={setTheme} {...named} />;
}
```

- **The page** reads and writes through `MyPreferences` (the preferences plugin's, `/v1/preferences`), a remote object
  for one preference key and the signed-in person (from the principal, never an argument). Plugin code declares a
  preference with its maker from `/v1` (`<plugin>Plugin.preference`), and imports `Preferences` from
  `/v1/server/preferences` and the page hooks and editor helper (`usePreference`, `preferenceView`) from
  `/v1/web/preferences`. Writes are checked against the
  registered schema and version, replacing one person's whole value for that key.
- **Values:** absent means the default; a key no plugin registers is kept and ignored, and counts again when the
  plugin returns.
- **`migrate(old, from)`** comes with the first change of meaning: version 2 of a preference declares it, and an older
  value goes through it when read. Version 1 has none.
- **`usePreference(P)`** answers `[value, set]`; `set(value, ctx)` returns a promise that rejects with the refusal (a
  value the schema refuses), so a form calls it through `useAction`.
- **Where:** the person's own modal route (section 21, "Modal routes"), its Preferences section
  (`?modal=pi.chrome.me/preferences`): a row per `preferenceView` contribution, under its `group`'s heading (groups
  by their text as read, in the order they first come, the rows of none last), titled by its `title`, its
  `description` a muted line under it. The modal route owns the row, on Elanor's grid of four columns: the title and
  its line over the first two, a column of room, the control in the last at the row's end (below 40rem of the grid's
  width it stacks under the title). The contribution's `component` draws only the control, named by the row
  (`PreferenceControlProps`: `labelledBy`, the id of the row's title for `aria-labelledby`; `describedBy`, its line's
  for `aria-describedby`, `undefined` without one): a choice among values is `PreferenceChoice` (a token: Elanor's
  `Dropdown` named by the row, the chosen value checked, closed by Back, a pick other than the value saved at once
  through an action whose picks overlap, the latest winning, a refusal under it), any other editor the plugin's own
  control, its failure under it; a failing one leaves the rest (its row shows the failure across the grid). An editor
  is optional.
- **A section of its own:** an editor too big for a row (the keys editor) is a section of the modal route,
  contributed with `preferenceSection(self, { name, title, icon, component })` (`PreferenceSections`, one per name, in
  plugin order): listed under "Your preferences" after Preferences, its `name` its piece of the address
  (`?modal=pi.chrome.me/keys`, kebab case, none of the modal route's own sections' names), its component drawn in the
  section's pane under its title, given the segments after its name (`piece`) and how they change (`onPiece`, in place
  as every change inside the modal route is), read with a shape of its own through `useHostedRoute`
  (`?modal=pi.chrome.me/keys/<command>`: the keys editor showing one command). A name no plugin adds shows "Not
  available" in the pane. A group of preferences grown long may become a section of its own the same way.

```ts
preferenceView(self, {
  preference: DetailLevel,
  title: messages.message("detail"),            // "Detail level"
  group: messages.message("detailGroup"),       // "Transcript"
  description: messages.message("detailHint"), // "How much of each turn the transcript shows"
  component: DetailPicker,                      // (named) => <PreferenceChoice value={detail} options={…} onPick={set} {...named} />
});
preferenceSection(self, { name: "keys", title: messages.message("editorTitle"), icon: KeyboardIcon, component: KeysSection });
```
- **Theme:** System (the default) follows the device; Light and Dark override it throughout the signed-in web page.
  Changes follow the person live across sign-ins and survive a reload.
- **Language:** Browser language (`null`, the default), or a language tag from the page's `Translations` registry.
  The chrome plugin serves Chord's `LocaleChoice` (the page's language) from its `Language` preference
  (`language-preference.ts`), and the page follows it through Chord's active language; the base reads no preference.
  Both the kit's contract and the modal route's language section read and write `pi.chrome.language` in the same store.
  The `chord.locale.picks` document has no built-in editor and is not migrated: picks other plugins stored there
  through that contract are not carried over: the preference starts from its default.
  Chord resolves the saved choice, the browser's languages, then English. A saved language whose catalog is
  unavailable is retained so it can take effect when the plugin returns. All signed-in pages of the person update
  live; the signed-out base page still uses English. The built-in `translations-de` web plugin contributes German
  catalogs for the built-in plugins; `npm run check:translations` in `apps/p4` lists untranslated German keys.
  Other languages can be contributed the same way, without a change to the language preference.
- **Further examples (planned):** Start in, the coding sidebar's arrangement (`pi.coding.sidebar`: order,
  collapsed groups, time windows; section 20; fixed defaults until step 5; its pins are the coding app's mark
  `pi.coding.pinned`, not a preference: section 20), `views` (per workspace, the view id the person
  chose: the order's "remembered choice" step, section 21; gone workspaces' entries dropped; and the home view the
  person chose, home's own remembered choice, before the install's default).
- **Start in applies only when a page load starts at `/`** (from step 5): the load's first route is replaced in place
  by that workspace's own address, so Back never lands on `/` and bounces. Navigating to `/` inside the page (⌘K's
  Home, closing the last tab at home, Back to a home entry) shows home (section 21: its view by home's
  order). A Start in workspace the person is not present in is ignored, and home shows.
- **No worker part.**

---

## 17. Export and import (to be decided)

[ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238). It is decided in its first
version, outside p4's current steps. Settled is the boundary: two `thingServer` hooks, both or neither (a TypeScript union):

```ts
exported(thing: string, out: ArchiveOut, ctx: Ctx): Promise<void>;                      // JSON parts and streamed entries
imported(thing: string, input: ArchiveIn, fromVersion: number, ctx: Ctx): Promise<void>;
```

- **Never copied:** secrets, sign-in attempts, grants and sources. The importer is the maker of what an import makes;
  `making` doesn't run for it.
- **References to other things** go through `out.ref(thing)` and `input.ref(ref)`: one in the same archive resolves to
  its new id (ids are given before references resolve); one that doesn't is dropped and shown.
- **Transfer over HTTP** (things-decisions 158).
- **To decide** (section 25): who may export and import (an export policy, Make at the destination), what a workspace
  export holds, the manifest (kind versions), staging so a failed import leaves nothing visible,
  the endpoints.

---

## 18. Reusing built-ins

The components and hooks a plugin or app can reuse on the page: the base's from `/v1/web`, a plugin's from its web
contract (`/v1/web/<plugin>`: the transcript's `Transcript`, the providers' `ModelPicker`, ...); section 2's tables say
which. What only the base's component implementations and the page host use (the page host's parts, the registries of
kinds' pages, the view order, the tokens' props types) is `/v1/web/kit`'s; a plugin drawing its own pages needs none of
it. Server and worker entry points are there too. Where several plugins contribute, "in plugin order" is Chord's plugin
order (section 2, "Names": by `PluginPath`, the folder path).

| Component | What |
|---|---|
| `Settings { target, titled?, manage? }` | the Settings face of a workspace or a thing (persons and groups have their own views), one list of the settings rows, every control applying at once; `titled: "host"`: the host names it (a session's pane, by its tab), the face draws no head and no Rename row. `manage` (`SettingsManage[]`, among `"opensWith"`, `"inheritThings"`, `"move"`, `"archive"`, `"delete"`): the Manage rows the host offers, an app with its own Move, Archive and Delete elsewhere leaving them out (the coding app: a place's `["opensWith", "inheritThings"]`, its rail row's ⋯ having them, a thing's `["opensWith", "move", "delete"]`, `codingManage`; apps.md "Settings screens"); left out, every one. What a face shows around its parts is the kind's `face` (section 5; a workspace kind's, section 8), the host's `manage` and the reader's ticks, intersected; never a Manage heading over nothing. At its top one way up (not a breadcrumb: one step, a tertiary compact button with ‹): on a thing "‹ <place> Settings", the place it is seen from, on a workspace "‹ <parent> Settings" (the root "Global"), none at Pi; it opens that Settings face through the view host, one history step. A workspace (section 20, "A place's Settings"): its name renamed in place (`setName`, its `rename` tick; the root plain "Global", never renamed: names.md "The root on the page") and "<kind> · in <parent>"; at Pi for a person You (their account rows, `AccountRows`: Profile with their name and Preferences, each opening their own modal route at that section over the face, so the one ⚙ reaches both kinds of settings); Things (local and inherited together by kind, rows alphabetically by displayed name, the kinds implementing an interface whose owner gives a heading as one group under it, as the add sheet groups them: "Model provider", "Machines"; a group with more than one thing one row named by the kind or heading as is ("Model provider") with its icon, their count and ▾ at its end ("2 ▾"), folding open in place (▴, no count) to its things a step in below it, by name, each with its kind's icon and, in an interface's group, its kind's title at its end where the name isn't that title (no sheet, no search; which groups are open is the face's own state, never stored or in the address); inherited things labelled `(from <place>)` individually, never on a group, of an `override` kind only the one in effect; a thing's row opens its Settings face through the view host (one history step), also one the reader isn't let in on, its ⋯ its row sheet (no Settings row there), the ⋯ shown on a row the reader is let in on and on any other only where its sheet holds an action for them (Delete, Override here, Disable here: none over an empty sheet, as on Global's Subagents, which only agents are let in on); + New here), then Inherit things (`setShowsThings`, with Hide, below Pi, where its face and the host offer it), then Disabled here with its count and Enable; at Pi for its owners This Pi (Start app, `PiSettings` rows); Share as rows (Private, not at Pi) where its face shows it; Manage, each row where its face and the host offer it (Opens with: Default or "Inherited: <app>", its views and the listed apps, `setOpensWith`; Move…, Archive and Delete… where the parent gives `move`); at Pi a 🔒 line, no Manage heading over it alone. It reads the place's management listing whole (`useManagedThings`) and groups, counts and filters it on the page. A thing as seen from the workspace it lives in or comes down to: its head (the kind's icon, its name renamed in place with Rename, "<kind> · in/from <place>", the kind's `Status` part); from above the lines over the part: "From Global · read only here" with Override here for a shown one of an `override` kind the reader's `makes` offers there, and for a Hide holder the Disable switch, any kind ("From Global · Disable here", "Disable here" under the override line; one of an `override` kind hides its kind from above there), then "Edit where it lives ›", opening its Settings face at its place (through the view host: in the app drawing the page, one history step), shown where the reader may see it there; a fixed thing living here its one 🔒 line right under the head (after the status line when the host titles it), saying why it can't be removed or moved (its workspace kind's `fixedLine`, section 8), no Manage heading; its kind's Settings part (read only from above: its values shown, nothing to change); Share as rows where the kind's face shows it; Manage for one living here and not fixed: Rename (let in, the workspace's Rename, while the face's head shows its renamable name: it starts that name's edit in place, never a second rename; none in a face its host names, as a session's pane), then each row where the host offers it and the kind's face allows it: Opens with (only with two views or more: with one, Default and that view mean the same), Move… (`MoveDialog`), Delete (`removeThing`, a confirm); a thing the reader isn't let in on: the head, the 🔒 line of a fixed one, Share and Manage where they apply, never a "no access" mark. The face shows whole once its part, status line and Share list drew (at most 400 ms) |
| `ThingPart { workspace, thing, part, readOnly? }` | a kind's own part, embedded: its Settings part or one of its views, as its plugin registered it, holding the thing as the person; the thing's kind found where it sits (`useLocate`), never from the caller; nothing while it loads (a placeholder the size of the loading part, with page holds that linger: [ERNDL-1562 Parts never push the page: placeholders the size of a loading part, and holds that linger](https://linear.app/earendil/issue/ERNDL-1562), planned), for a bare row, or for a part the kind doesn't have. `part` is `"Settings"`, `"Status"` (its status line) or a view id the kind's `thingPage` registers (`<ThingPart part="pi.markdown-documents.document" ... />`); an id it doesn't register renders nothing, as a typo does. `readOnly`: the Settings part shows its values and offers no write, where a screen shows a thing it doesn't write to (a level's settings screen showing a thing from above, section 20); the part gets it as `ThingSettingsProps`' `readOnly` (`ThingViewProps`, `readOnly` and `kept`: who keeps the thing from which config file, read from its located row, section 8 "Kept things"), and a part that writes honours it: it shows what it shows where it isn't read only, with its controls drawn read only or left out, never nothing |
| `KindMake { kind, ...MakeProps }` *(reference)* (`/v1/web/kit`) | a kind's or workspace kind's make form (its `make` component, given `MakeProps<Input>`: `workspace`, `overrides?`, `blocked`, `onState`), `kind` by name; nothing for a kind without one (the add sheet makes that one at once) |
| `AddThing { workspace, kind?, start?, opens?, onAdded, onClose }` (`kind`: a kind or an interface, as list filters take it; no link part: the sheet makes, it never links) | the add sheet, one history entry (Back closes it whatever step it shows): **Recommended here** first (what `Recommended` names for this place's workspace kind and the app drawing the page, `useDrawingApp()`, filtered by `makes`: never greyed), then **More**: everything `makes` offers, Places (workspace kinds) and Things apart, things by interface under the owner's heading, each row naming its plugin; where the place's workspace kind folds configuration (`workspacePage`'s `configuration`, section 8: a session), the configuration kinds (`thingPage`'s `configuration`, `isConfiguration`) not recommended there leave Things for one row after it, "Configuration" with the muted line "Usually set on a place above, so everything below gets it", their count and ▾, opened in place (▴) to their rows (an interface's row there where all its kinds are configuration; the fold is the sheet's own state, kept across its steps, never stored or in the address), a sheet narrowed by `kind` folding nothing; one search over both, ignoring the fold (a configuration kind matching shows in Things, its end "Configuration · <plugin>"); an `override` kind with one from above applying here reads "<Kind> · Override here", its form starting from that one (where every one above is hidden here, a quiet place, the row reads the kind's name alone and its form starts from the kind's defaults: a hidden one is never read). A pick shows the kind's make step in the same sheet (the head with the name renamed in place, the kind's `KindMake` rows, one Make with what is missing; a kind without a form is made at once, named by its kind, and opens), its back control "All kinds" returning to the list; `start: { kind, overrides? }` opens on one kind's form (no list; its back control is Cancel); a refusal shows its text with the form keeping what was typed. Done, with `opens` what was made opens through the view host while the sheet is open (the page takes the sheet's entry: Back from it lands where the person was; a make answered after Back opens nothing), then `onAdded(added)` gets it; without, the sheet closes and `onAdded` gets it: `{ kind: "thing", thing }` or `{ kind: "workspace", workspace }` (made right below) |
| `HereRows { workspace, rows, tap? }` | the things living at a place grouped as in Settings (`rows`: its management rows living there, as the caller picks them): by kind (the kinds implementing an interface with a heading as one group under it), the override kinds first, then by title (the one rule, pure over plain data in `/v1/web`: `kindGrouping({ kinds, headingOf, kindTitle, kindIcon, text })` and `groupRows(rows, kindOf, grouping)`, `useKindGrouping()` the page's; the coding rail groups by it too); a group with one thing its row, one with more a row named by the kind or heading folding open in place to its things, as on Settings; a thing's row opens its Settings face (`tap: "settings"`, the default: Settings' rule, let in or not; its ⋯ only where its sheet holds an action for the reader), or with `tap: "open"` (a list for opening things: the coding app's Things · N) the thing, either through the view host (`useLinks().open`, so a host providing its own, `ViewHostProvider`, opens it where it shows things: the session's area), and its ⋯ its one sheet. Rows only, placed in a `RowList` |
| `Share { workspace, thing?, here?, inSheet? }` | **People with access** lists the parties with a role here (`usePeople`, section 14), one row per party (owners first, then by role, Admin, Editor, Participant, Viewer, then by name, unnamed agents last: the things plugin's `shareOrder`; with `here`, people who have the place open now come first with a "here now" dot, and the reader's row is named "(you)"). Past eight parties a filter by name sits above the independently scrolling list. A row shows its role and origin. Where the reader can open the party's page, its name opens that page through the view host. "Why?" names the deciding row and who set it ("Participant, set at Webshop by Badlogic"; a row an invite link wrote: "through an invite link from Ann"). For a Share holder (Admin) the role menu offers the four rungs, plugin roles under "More roles", Use inherited (its rung from above), and Remove from here; a row from above is changed by writing one here. Each owner is marked Owner, locked. Owners can Make owner or Remove as owner in a person's sheet (`AllPeople.setOwner` through its question, section 10). **Add access** sits beside the list heading and replaces that view when the host passes `inSheet`. People, Groups and Agents each have their own searchable tab. Agents lists sessions directly when there are no named workspaces. Otherwise it offers a workspace browse step and search across workspaces. A session's creation time helps identify it. Choosing a recipient opens the role step in the same sheet. A single Back control returns to the preceding step and a successful grant returns to People with access. In inline Share, Add access opens its own sheet. A session's agents given a row outside their session warn that the session goes Private unless already Private, and Add waits while that is unknown. **Sharing options** below the list contains Make group (for workspaces), Invite link (`Invite`), Private (with `PrivatePreview`'s rows), and open links with the people who joined through them and Revoke (asking whether to remove them too). A table on a desktop, a card per party on a phone, role menus for existing rows as sheets there |
| `PersonDetails { person }` | a person's details for themself and the owners (section 10): their name with Rename for themself (the Settings view's field: a save's answer keeps text typed after Save), their groups (one row per group: who manages it, how they came in); nothing for anyone else (it holds `Person` only for the person themself or an owner). The person page (`pi.things.person`) shows it |
| `PersonName { person }` (`/v1/web/kit`) | `PersonDetails`' name part alone: the person's name with Rename, for themself; nothing for anyone else. The person page's head draws it |
| `RailView { model }`, `RailRowView { row, model }` | the coding app's views of its rail over its headless model (section 20), replaceable like any token |
| `Invite { workspace, thing?, onClose }` | the invite sheet: role (any rung, Admin too; an Admin link of more than one use says that everyone who opens it becomes an Admin here), target (this place, or one thing living here or coming down that the reader may share, its row's `shares`, a thing they manage without being let in on included, whose kind's face shows Share (section 5: never a login or a machine), by name; `thing` to begin with; a chosen thing that leaves the list, or one the list hasn't loaded yet, is never this place in its stead: it shows as not available, and the preview and the link wait until the person chooses again), uses (one, a number, unlimited), how long it is valid (an hour to 90 days, 7 days at first), an optional group (`usePicker`'s `inviteGroup`), a note; a preview, read-only, of what the person would get, in words per thing ("Document: Read, Write"; "Defaults: Read": a thing from above at most Participant's, rule (c) for a newcomer with no row where it lives), the World's answer (`InvitePreview { workspace, thing, role, group }`, held for the link as it stands, live: the link's rung and the rows of the group it joins, by the same rules as their answers once they come in; a link to one thing without a group read by key, with one every thing here), named by the kinds' tick labels (`ThingKindsView`); for a session, apart, the machines its own agents work on now (`InviteAgents { workspace, agentsOn: MachineV1 }`, held once per sheet); the link to copy (`Workspace.invite`) |
| `ManageDialog { workspace, thing?, onClose }` | Share (of the workspace, or of `thing`) in a modal or a phone sheet |
| `ModelPicker { models, value, onChange?, returnFocus?, variant? }` | picks a `ModelChoice` (a model and its thinking level) from the `ProviderRows[]` that `useSessionModels` answers; the one picker wherever a model is chosen (the composer's footer, the new-session and project forms, session defaults), on Elanor's `SearchableDropdown` and `Dropdown` as they are. Two triggers, each naming itself and as wide as its value: the model ("Claude Sonnet (Anthropic)": its name, its provider's own name in brackets in the secondary text colour, `ProviderRows`' `name`: "Claude Sonnet 5.5 (Personal Radius)") and, for a reasoning model or one not offered, the thinking level. `variant` `"field"` (the default: Elanor's field triggers in a group named "Model", a `fieldset`, which a caller captions with a legend and never wraps as a field's one control) or `"ghost"` (the composer's footer, Max's Composer spec: compact ghost triggers in the secondary text, 14px/20px, with no chevron and no group, the footer's own controls; in a composer up to 40rem wide the provider is left out, the model's name is cut first, then the thinking level). The model's list: a popover at every width, a search field at its top that takes the focus as it opens (not on a touch screen, where it would raise the keyboard), over the models grouped by model provider, each group headed by the provider's own name (two logins of one provider apart) (the one in use first, then those the person chose last on this device, then by nearness; in a group by name); typing ranks one list (the name starting with what is typed first), each model with its provider, Enter taking the first; nothing matching says "No models found." where the first result would be. The thinking level's: a popover of the levels. A check at the end of the chosen row. Back closes an open list as the page goes back (no history entry of its own). A model picked keeps the thinking level (`medium` without one), a level keeps the model; the choice there is, picked again, changes nothing (no `onChange`). While `models` is `undefined`: both triggers in place, nothing to open, each with a skeleton (a ghost trigger's for its text, as the spec shows; a field trigger's over the whole trigger, whose fill would hide a text's). Read-only without `onChange`: the choice as plain text, "No model chosen" for `null` (a toolbar's in its secondary text, standing where a trigger's text would). With `onChange`, `null` reads "Choose a model". A chosen model not offered: in a form marked "Not available here", also with no models at all (then plain text, nothing to open); in a toolbar plain, its composer saying why above the field (`useModelNotice`). No models and no choice: the no-models line in a form, nothing in a toolbar. `returnFocus`: where the focus goes when a list closes (a pick, Escape, its trigger) instead of the trigger, the new value announced from the trigger (the composer gives its text, not on a touch screen) |
| `FilePreview { session, path }`, `FilePane` (the files plugin's) | a path a tool card names (full, or relative to the session's location; a tool's spelling: `@`, `file://`), placed on the session's start machine. Its chip, opening the file in the File pane's pending tab, is the transcript's `PathChip` (section 18, "An answer's mentions"). `FilePreview`: the file shown in place by its viewers, in a `FileCard` cut to the card's height with Show more, only for a file a registered viewer that previews lists (`FileViewer.previews`: a picture, a sound, a video, a PDF, a page; a file only the text viewer shows, or Markdown rendered, has its text in the card already), nothing for a reader without Use on the machine, a path that can't be placed or names no file. The File pane (`FilePane`, a side entry opened only by `open`, placed `grouped`, a tab per file titled by its name; piece `<machine>/<path…>`: the path's names, a Windows path's root first as a segment of its own, `C:` or `\\server\share`, each with a `\` as `%5C` and a `%` as `%25`): one file by its viewers, flat, its media whole, a foot of one height (its size and type, its viewers' menu, Download), a text numbered by line; a folder there says so and offers the Files pane at it. The Files pane opens a file tapped in it there as the pending tab, a double-clicked one kept, the file its tree's current row. A picture, in place or in the File pane, opens full screen at a press (Elanor's `ImageViewer`, the transcript's look, as a sheet Back closes), with Download, and in place with Open in tab (the File pane's pending tab, once the sheet closed). The tab is the file's alone: a line asked for it (below) changes no tab and no address |
| `FileLinks { session, children }`, `useFileLink(path)`, `FileLinking`, `FileLinkingContext`, `FileLinksProvider` (the files plugin's) | links to a session's files for what `FileLinks` holds: `useFileLink(path)` (a path as a tool names it, placed as `FilePreview` places it) answers its opening, `(line?) => void`, once the machine said (`Files.info`, as the reader, once per path per `FileLinks`) it names a file, `undefined` while it is asked, where it names a folder or nothing, outside `FileLinks` and where the session shows without an area. The opening opens the file the machine named in the File pane's pending tab, and a `line` (1-based) is asked for it first (page state, `AskedLines`): its viewers mark it (`FileViewerProps.line`; the text viewer a band behind it in the gutter and the text, `[data-files-line-mark]`), a file shown otherwise (a page, Markdown rendered) shows its text for it, and the pane brings the mark into sight once. `FileLinks` places its token, `FileLinksProvider`, and keeps what it holds as it is while no page facet implements it. The coding tools' steps link through it (section 18, "Tool cards") |
| `FileTypes`, `fileTypes(self, types)` (the files plugin's, `/v1/files`) | the MIME types file names say, any plugin's, on each host from its facets there (the server's and the page's): `FileType { extension, type }` (`extension` lower case without the dot), by extension in plugin order (the first by plugin name keeping one, a second reported); the files plugin's own are the extensions it knows, from its one table (`file-type.ts`: each with its type and how Pi treats it: media an element shows, an HTML page, or only named), on both. The download route types a file by the server's (a name none says: `application/octet-stream`), the File pane's foot says the page's. A download is an attachment with `nosniff`, never shown on Pi's origin, so no type makes a file run there; how a file shows is its viewers' (an HTML file's page in a sandboxed frame of the page route) |
| `FolderPicker { workspace, machine, start?, onPick, onClose, frame? }`, `FilePicker { … }` (the files plugin's) | the pickers: one machine browsed through `Files { workspace, machine }` (the machine rule judged in `workspace`), at `start` resolved through `info` (a link, a trailing `/`, `..`), else at the machine's home; in their own sheet (`SheetFrame`, `frame` `"sheet"`, the default: the caller opens it with its own `useSheet` and renders it while open; Back closes it with the sheets under it, one stack, one entry; its close button only it) or, with `frame` `"inline"`, drawn inside the caller's own popover or sheet (`onClose` never called). The look: the path as crumbs (`~ › code` below the machine's home, else `/ › srv`, on Windows `C:\ › srv`), each a tap back up; a filter over the names loaded (`matchesWords`); in the folder picker first the row "Use ~/code", picking the folder shown; then the entries as `ChoiceRow`s (a folder with its ›, a link, a file), More while the list goes on (the folder's `FolderListing`); loading, an empty folder and a failure with Retry (the folder read again) as muted notes; a "…" menu at the crumbs with
"Show hidden files" (the Files pane's choice too: `FolderListing`'s `hidden`). Moving between folders is the picker's own state, no history step. The folder picker lists only folders (its listing's `folders`; a link sorts with the files: a linked folder is not offered); the file picker lists folders and files and picks a file by a tap (a link resolved first: to a folder it opens). `onPick(path)` gets a full path, resolved; an answer that comes after the folder, the machine or the open picker changed is dropped; a person without Use on the machine, or whose Use ends while it is open, sees the refusal in the picker. |
| `FileViewers`, `fileViewer(self, viewer)` (the files plugin's) | the ways files show, any plugin's: `FileViewer { viewer, title, extensions, holds, previews, component }` (`viewer` `<plugin>.<short>`, the first by plugin name keeping one; `title` its tab's words; `extensions` lower case without the dot; `holds` `"text"` or `"bytes"`; `previews` whether a tool card's file shows in place by it, `FilePreview`: not where the card holds its text already). A file shows by every viewer listing its extension, in plugin order, then by the text viewer unless one holds `bytes`; a file none lists by the text viewer alone; several are its choices (a segmented control in a card's header, a menu at the File pane's foot), the first shown at the start. `component` gets `FileViewerProps { file, place, onStatus, line? }`: `file` a `ViewedFile` (`name`, `path`, `size`, `text(ctx)` (`Files.read`'s text, `undefined` past it), `url(lasts, ctx)` (`Files.download`), `page(ctx)` (`Files.page`)), `place` `"pane"` or `"inline"`, and `onStatus` taking `{ kind: "loading" \| "shown" }` or `{ kind: "failed", text }` (the card's placeholder, its media, or the text in its place); it is mounted while loading and on failure too; `line`, a line asked for the file (`FileLinks`), which a viewer that shows lines marks. The files plugin's own: text (read-only, the code typeface, colored in the language its name says where it shows: `CodeText`, `codeLanguage`), picture (a blob URL of its bytes), sound and video (their element from an address lasting a day), PDF (the browser's own viewer in a frame of a blob URL typed `application/pdf`; where the browser has none, `navigator.pdfViewerEnabled` false as on Chrome for Android, it says to download it), page (an HTML file in a sandboxed frame of the page route: its inline styles and `data:` pictures, no scripts, nothing loaded from elsewhere). A Markdown viewer (rendered) is not built yet (ERNDL-1659) |
| `LocationPicker { workspace, value, onChange?, empty?, look }` | where a session works, the one folder picker wherever a machine and folder are chosen (a project's make step, session defaults, the coding app's start composer in its sentence, its pick for one session's make only: it never changes the Defaults it starts from, where backups go): its words as the trigger, `look` `"pill"` (a ghost pill, machine first: "🖥 This device · ~/code/pi ▾") or `"phrase"` (the same pill in a sentence at its type, folder first by its name, "Home" for a home: "pi on 🖥 build-box ▾", the start composer's "Start a session in webshop that works in …"; the folder's full path its tooltip and its description, read-only too) or `"row"` (a settings row's value, folder first: "~/code/pi · This device ›") or `"line"` (a session header's line, machine first, on This device the folder alone: `SessionLocation`'s); a folder below the machine's home as `~` or `~/…` once `Files`' followed `home` is in, a machine no row names said so; `null` is This device's home ("~"), or `empty`'s words where `null` is nothing chosen yet (a project's "Choose", no Home marked current). A press opens the command menu on the location page (`useOpenCommandMenu`, its chip "Change location"; Change location… and Change default location… answer the same page): the machine a chip in the field (the value's machine while usable and online, else This device, else the first online; Backspace in the empty field takes it away, listing the machines the person may use there (`useMachines`: This device first, then by name; an offline one shown, not picked), a pick of one its chip again); below an empty query Home with its full path, the person's recent folders there (`RecentFolders`, up to five, newest first), Browse… (the query set to the current folder's path: its subfolders) and the other machines; words rank the recent folders and search the machine's folders below its home (`Files.search` with `only: "folders"`); a path typed (`~/code/`, `/srv/x`, one holding a separator: read in the home) lists the subfolders of the folder it names starting with the name after its last separator (`Files.complete`) under "Use <path>"; Tab on a folder, a press on Browse… or a machine goes on (the folder's path typed with a separator after it). A pick of a folder hands its `Location` to `onChange` and closes the menu, a path typed or found placed by the machine first (`Files.folder`; a refusal shows as the menu's failure notice). Read-only without `onChange`, or while the commands plugin is off: the words as text |
| `SessionLocation { session, conversation? }` | where a session runs, the line beside its title in the coding app's session header on a desktop (under it on a phone): its main conversation's chosen location (its own, else the session's; live, whoever moved it), or with `conversation` a subagent's (its own, else the main conversation's: a subagent's view, section 9 "Subagents"), in the folder picker's words ("slayer · ~/code/webshop"; on This device the folder alone), one line. With Configure on the agent thing it is the folder picker (`LocationPicker` with `look: "line"`): a pick moves the session's default and its main conversation (`moveLocation`, its checks; a person's recent folder), from the agent's next tool call or request (section 9). Without Configure a press opens it whole, read only, in the picker's look (a popover on a desktop, a sheet on a phone that Back closes): the machine and the folder as settings rows, the full path under them; nothing while it loads, for a session working nowhere, or a reader not let in on its agent thing |
| `FromLabel { from }` (`/v1/web/kit`) | where a row comes from in words: "Set here" for `null`, else "from Team" ("from Global" for the root), naming the workspace `from` (an id on the reader's own path) through `useTargetNames`, "inherited" while it loads; a screen that located the path already names it from there |
| `Transcript { session, conversation, onShown?, onQuote? }` | a conversation's transcript (the rows only, newest at the bottom), with tool cards and entry renderers, in a virtual list (only the rows near the viewport in the DOM, their heights kept for the 8 conversations shown last, following the end, earlier pages loaded as the reader nears the start). `onShown(answeredAt)` reports the newest answer shown (its row on screen while the page is visible), at most once per answer; whoever hosts the transcript writes the read mark, never the transcript (the session's own view, `pi.transcript.session`, writes the reader's `ReadAt` as the coding app's frame does). With `onQuote`, each finished answer has a Quote action that hands it to the host (which quotes it into its composer through the handle). `SessionComposer { session, conversation, ref? }` (the composer wired to the conversation's `submit` and `abort`, with `ModelPicker` (`variant="ghost"`) in its footer: its conversation's choice (its own, else the session's model for the main conversation and a subagent's reported model for another: `ConversationChoice { session, conversation }`, `/v1/sessions`, on the server by key, with the subagent's name and whether it is archived, held by a person let in on the session's agent thing (never a worker), so another conversation's activity renders the composer not), set with `setModel({ conversation })` on the session's agent thing by a holder of Configure (the main conversation's model is the session's default too), plain text for anyone else, a pick shown at once and a refused one back with its reason above the field; an archived subagent's says "Sending restores this subagent" above the field to a holder of Archive, whose send restores it first (`archiveAgent`), and is none for a reader without Archive (section 9, "Subagents"); the models' hold refused or failed said above the field in its words; no model to answer said above the field as a state, a warning without a ×, announced only when it starts while the person watches (no model offered here, "Messages get no answer until one does"; the chosen model not offered, messages getting no answer until another is chosen; none chosen while some is offered, "No model is chosen"), with Choose model for a holder of Configure while some model is offered, which opens the footer's picker (on a touch screen taking the focus out of the text first, the picker's search not focused); all three in the composer's `header`, one at a time (the archived subagent's first); a pick and a send go out at once, unordered (the settings reach the worker eventually: a send right after a pick may go to the previous model); nothing for a reader without Send; `ref` receives the composer's handle, `SessionComposerHandle`: the field's `ComposerHandle` and `pickModel()`, which opens the footer's model list as a press of its trigger does (on a touch screen as a tap does, its search not focused), nothing while the reader can't change the choice (the session's view calls it from a run that ended for want of a model, its Pick a model)) and `Composer { draft, where, location?, slots?, send, stop?, check?, notice?, header?, footer?, placeholder?, ref? }` (the field, on Elanor's `Composer`; `placeholder` its empty words, "Message Pi…" by default, a subagent's "Message reviewer…": words and chips (mentions of every mention type, a paste of more than ten lines, a quoted long answer) in one field, sent as parts (`send(parts, whenBusy, context, files?)`: words and mentions, a paste and a quote as their text; Send and Enter steer, Alt+Enter queues a follow-up, and in a session Send's menu, a right click or a long press on Send, offers Steer and Queue with their keys, Max's Composer spec); `where` (`MentionWhere`) is where it writes and its completions look, with `location` where work happens there when its host chose it (the start composer's pill), and in the places its chips add (`MentionTypePage.scope`, read from the draft at each change, the same places while they stay the same: section 18, "Scopes"); given `check` (the session's composer gives `Mentions.check`), a mention the agent can't read shows the warning look and "Pi can't read this", asked about its first `MENTIONS_MAX` mentions 300 ms after the set of mentions changes, on a focus from outside the composer and when `check` comes or changes (a restored draft); `slots` the slots of `ComposerParts` it takes (by default all; an app's own composer picks); `header` is what the placing view shows above the field, in Elanor's `Composer.Header` before the composer's own notices (its notices among it, Elanor's `Notice`s: the session's composer's state, a warning without a ×, with its action), `notice` (an event from the placing view, a refused model pick, with a ×) after it; a press on a control in either keeps the focus in the text (a phone's keyboard stays up); `header` and `footer` memoized by the placing view (a new element renders the composer's root again); the composer's parts from `ComposerParts` below; Enter sends and Shift+Enter adds a line, on a touch screen Enter adds a line and only Send sends; a refusal comes back before what was written since with its reason above the field, several in the order they were sent; a send not yet answered lives only in the page (a page load or a closed tab before then loses it); Stop while the agent works for a holder with Stop and only while the field is empty, and Escape under the same rule; the draft per person and `draft` key, kept across page loads; `ComposerHandle.quote(Quote)` inserts a quote, a long answer as a chip, once per answer; `ComposerHandle.attach(files)`, there while the composer can attach, attaches files at the caret as a paste of them does; `ComposerHandle.insert(value)` inserts words and mention chips at the caret as a composer button's `insert` does, spaced, and focuses the text after them but on a touch screen: mentions dropped on the view) are tokens of their own, so an app swaps each alone; all three hold the conversation's `AgentConversation` through `useHeld`, one reference per page. A host that shows the session's conversations (the session's own view, the coding app's frame) provides its opener (`OpenConversationProvider`, `OpenConversation(conversation, where?)`: a subagent's transcript in place of the main one, a step; the main conversation, back; with `"beside"`, a subagent beside the conversation shown where the host has an area, its tab there (the subagents plugin's `SubagentPane`: the coding app's frame), else in place as without), which `useOpenConversation` gives what it shows (the subagent tool's card and a report's sender line open `beside`; the subagents' list's rows too, its Open in full view and Main in place; `undefined` elsewhere). `WorkingMark { working }` is the sign of a working agent (pi's braille comet, a six-dot cell whose head runs while `working`; at rest the same six dots, alike and still, so starting and stopping moves nothing; decorative), a token so every place drawing an agent's work draws it alike: a running line's start, the subagents' summary and list. `SenderLine { sender }` (`MessageSender`: a person by name, a subagent with its conversation and, for a report, its outcome (a press opens it where the host opens conversations), another agent; drawn as Elanor's `Message.Sender`, a robot before an agent's name) is a token as well, so every transcript names senders alike. Who sent a message is the input entry's author (section 6, "Who sent an input"), never its text: the reader's own message sits at the end side, named "You", with room for the status before its time; anyone else's at the start side with the transcript's rows placing `SenderLine` first in it (a person by their name now, looked up by id in the session's people list, held once per page; one not in it by the name the entry stored; a subagent's report after a robot, "· failed" for a failure; another session's agent by its session's name; Durable's own `pi.user` as "Agent"; another plugin's message without a renderer as "Someone"); another agent's message of the session (a subagent's report or message) drawn as Markdown, as an answer's, cut at about four lines under Show more, the main agent's messages as written in a subagent's transcript; every reader sees the names; a run of queued messages carries its one "Queued" note on the last of one sender's run queued the same way; the reader's own queued messages, for a holder of Send, have Edit and Cancel (Max's Message spec: quiet icons beside the bubble on a desktop, on a phone a menu a tap on the bubble opens below it), both taking it back through `withdraw`: Edit then puts its words and mentions back into the composer's draft before what is written there and gives the field the focus, Cancel drops it; one already out of the queue stays, and the composer says so above the field. A person's message shows its quotes as short references in plain text (`Message.Quote`), its own words as written, and its mentions as their types' chips, cut from the said text at the places the input stored (never found in the words: `@Anna` typed by hand stays words); a chip whose type gives somewhere to go opens it on a click (`OpenAt`, through `useLinks().open`) |
| the transcript's extension points | what renders inside any transcript: **entry renderers**, `entryRenderer(self, Entry, Render)` drawing another plugin's entry kind (`EntryRendererProps<D>`: `entry` its kind and its data typed by Durable's `plugin(...).entry<D>(name)`, never checked at run time, `committed` the entry as Durable placed it, `undefined` while a drawn input is queued, `session`, `conversation`), one per entry kind, the first in plugin order winning and a second reported, a kind with none rendering its model message or nothing; a drawn input of the kind (section 6, "Who sent an input": placed by the harness with its author) is its author's message, the transcript's bubble, sender line and time, the renderer drawing its body with the plugin's data (`drawnInput`), committed and queued (faded, its note; its sender may cancel it, not edit it), and without a renderer its words by its author; a renderer names a thing or a file with **`MessageMention { type, subject, label }`** (a `/v1/web/transcript` token): the chip a sent message's words draw, opening what it names, its words (`@<label>`) outside a transcript; **tool cards** (`toolCard`, below); **the composer's parts** (`composerPart(self, part)`, `ComposerParts`, by part name in plugin order, a second of a name reported): `{ slot: "controls" | "footer", part, button }` (a button beside Send, or in the row below the field: `ComposerButtonProps { where, insert(value), focus() }`; every entry in plugin order, a phone showing two of a row and the rest in a More popover; a press on a button, or on More and its rows, keeps the composer's focus and caret: mouse down kept from moving it; the More popover takes no focus and closes on a pick) and `{ slot: "suggestions", part, trigger, completes }` (Elanor's trigger; `completes` `{ kind: "mentions", types: "all" | names }`, a pick inserting a mention chip, or `{ kind: "text", title, source }`, a plain completion inserting its text: `TextSourceProps { query, where, scope, report }` (`report` takes `Found`'s `{ query, done, error? }` with `TextItem`s: a failed search says why instead of "Nothing found"), `scope` the composer's own place (on a start screen, where the new session will work), and `TextItem`; the prompt plugin's templates are one, at `{ character: "/", position: "start" }`, below, "Built-in kinds an app makes") and `{ slot: "attach", part, attacher }` (how files from the browser attach, Max's Composer spec "Files"; `attacher` is rendered while the composer shows, given `AttacherProps { where, report }`, and reports an `AttachReport`: `{ kind: "attach", attach }`, an `Attach` `{ upload(file, progress, signal) }` answering an `AttachResult`, `{ kind: "landed", mention }` or `{ kind: "failed", why }` in the reader's words; `{ kind: "none", why }` where nothing attaches (outside a session, no machine, no Use), in the reader's words; or `{ kind: "loading" }` while it doesn't know yet; the composer takes the first part in plugin order that attaches, and with none it takes no files. The files plugin's uploads into the uploads folder of the session, the workspace its `Files` are held from (`~/.pi/p4/uploads/<session>/`, "Files" above), on the machine its conversation works on, `Files.attach`; never before a session exists (a new-session screen's files are held until its send, below); the landed file a `pi.files.file` mention labelled by the person's name of it. Given an `Attach`, the composer shows Attach (Elanor's `Composer.Attach`, the browser's picker, the first of the controls) and takes files pasted, dropped on the field, picked or given to `ComposerHandle.attach`: each over 25 MB left out, said in one warning notice with a × until closed or the next send; each other goes in as an upload chip at the caret (several in order, a space between), "Upload › name", the name secondary over a bar filling at its foot while it uploads, and becomes its mention in place once landed; a failed one turns negative, why in its tooltip, with a negative notice "<name> didn't upload: <why>." holding Retry (every failed one) and a ×; Backspace selects an upload, a second removes it and cancels it. A send holding a failed upload sends nothing (its notice shows again); one holding uploads under way leaves the field at once and is sent once they landed, a failure putting it back with its chips; while a send waits on its files, an information notice above the field says so with how far they went together ("Sending once 2 files have uploaded", "40%"; the spec's waiting message in the transcript is not built: until then the message lives only in the page). Upload chips are never stored: a page load drops them with their uploads; a landed one is a mention and is kept as any chip. **Outside a session** (a new-session screen: the coding app's start composer), the composer holds files as pending chips while any `attach` part is there, "Upload › name 1.2 MB" (the size its own label), "Uploads when you send" in the tooltip, nothing uploaded (the place and the location may still change); a send holding them gives the host's `send` a fourth argument, `files: FilesAtSend` (`{ upload(where, context) }`): once the send has made its session, `files.upload({ workspace, session, conversation }, context)` renders the `attach` parts there until the send settles (a later call, the host trying another session, cancels the one before; the context's end ends it; each attempt one cancellation scope from the report's wait through the files landing, its uploads aborted at once), uploads the files with the first that attaches (the files plugin's: into that session's uploads folder, `~/.pi/p4/uploads/<session>/`, on the machine it works on), and answers the parts to send, each file as its mention; it throws as soon as one failed (the others aborted) or nothing attaches there (`none`'s why on the chips). Any failure of such a send puts the message back with its files pending again (a failed one negative, why in its tooltip and the notice, whose Retry sends again), so the next send uploads them where it goes. A failed upload or held file whose `File` the running code never had (a plugin reload since) says to attach it again by its name, with no Retry (closing that notice hides only the files it named); a held-files send under way when the composer's code is replaced comes back with those words (its upload aborted), and what the notices and the waiting line say is read by the running code from the draft's upload data, each file's name kept there, never from the draft itself). One `useSuggestionMatch` matches every contributed trigger; the entries of one character merge into one list when their triggers match alike (Elanor's defaults filled in: `{ character: "@" }` is `{ character: "@", position: "word-start", spaces: false }`), and one whose character an earlier entry took with a trigger matching otherwise is reported where the registry composes and left out. The mentions plugin contributes `@` for every mention type ("Mentions on the page", below), its query holding two single spaces (`{ character: "@", spaces: 2 }`: "@Anna Smith", "@Claude Opus 5.5"); a query holding a space shows neither "Searching…" nor "Nothing found", and no list once it answered with nothing, so words typed on after an `@` nobody picked from keep no list open. A composer takes the slots in `ComposerProps.slots`: by default every slot, in a session and on a new-session screen alike (each part decides from `where` whether it works there, and draws or reports nothing where it doesn't; outside a session the `attach` slot holds files until the send, above); an app's own composer picks. **`AttachDrop { to, children }`** (a `/v1/web` token, `AttachDropProps`): a conversation's view (its transcript and composer) as a drop zone for files, Max's "Files dragged over the view": while files (not text) are dragged over it and the composer `to` names (its handle's `attach`) can attach, a scrim with a dashed outline in the information colour, an upload icon and "Drop files to attach", fading in and out; a drop hands the files to that composer (one dropped on the field is Elanor's own). Mentions dragged from a part of the page's own origin (`dragMentions`, section 18, "Mentions on the page": a file's row in the Files pane, a row of the coding rail) show "Drop to mention" with a link icon the same way, also where the composer attaches nothing, and go in as chips at its caret (`ComposerHandle.insert`), dropped on the field too (the zone takes their drop while it is captured, before Elanor's field would insert the drag's text). The session's own view and the coding app's session frame wrap their conversation in it, the coding app's start composer itself (its mark, heading, pickers and field). Which transcript and composer a session view shows is `Components`' (a plugin replaces either everywhere with `componentOf(Transcript, Terse, { replaces: true })`, below); what a plugin adds around a session's conversation is `SessionParts` (next row); other layouts of a transcript (reshuffling and merging its entries) are [ERNDL-1393 p4: transcript layouts: reshuffle and merge visible entries into a component](https://linear.app/earendil/issue/ERNDL-1393), whether another session view suffices still open |
| `SessionParts`, `sidePart`, `useSessionSide` | what any plugin adds to a session view, slots named after their preferred placement; each app that shows a session picks from it as it decides. Entries (`SessionPart`, the registry the transcript plugin's, every plugin's entries in plugin order, a `part` contributed twice keeping the first, the second reported): `{ slot: "header", part, component }` (an item for the session's header, `component` given `SessionPartProps`, `{ session, conversation }`: the conversation the view is bound to, the main one or a subagent's, which the item acts on) and side entries. **A side entry has a token**, declared once in its plugin's `contract.web.ts` with `/v1/web`'s `plugin(...).sidePart<V>(short)` (a `SidePartToken<V>`: its `part`, `<plugin>.<short>`, which the address carries, and by type the value `V` its piece holds), e.g. `export const FilesPane = filesWeb.sidePart<FilesSpot \| undefined>("pane")`; the plugin registers it with `sidePart({ token, title, icon, component, route?, placement?, opens?, tabs?, tabTitle? })` (`component` given `SidePartProps<V>`, `{ session, conversation, route: ViewRoute<V> }`, its route parsed and formatted by `route`, a `RouteShape<V>` of the token's `V`; without `route`, `V` is `undefined`; `placement`, a `SidePlacement`, where it opens the first time: `"beside"`, the default, `"below"` or `"grouped"`; `opens`, a `SideOpens`, how: `"menu"`, the default, from the "+" menu of the session's area, or `"open"`, only by `useSessionSide().open`, as the File pane, which the menu would open at nothing; `tabs`, a `SideTabs`: `"one"`, the default, its piece moving in its one tab, or `"each"`, a tab per piece, as the File pane's per file, each titled by `tabTitle(value)` where it gives one, or by `tabName`, a component given `SideTabNameProps<V>`, `{ session, value, onName }`, that reports a name from what the page holds as it changes (a subagent's tab, from the session's agent thing), drawing nothing, mounted beside the tab while it is open, over `tabTitle` once it reports). The entry `sidePart` makes hosts the pair itself: its `component` takes `{ session, conversation, piece, onPiece }` and parses `piece` with the entry's shape, and its `pieceOf(value)` formats a value of the token's type, so a host passes segments, never a value. A session frame another app places (`SessionFrame`) shows every header item in its own header row (no gear: a session's Settings are its rail row's ⋯); the coding app's own session screen has no header and shows none; the coding app's frame shows a "+" menu at each of the area's tab groups offering the side entries `opens: "menu"` (one with one tab only while it isn't open), and every opened entry or thing as a view of the session's area (section 20, "The session frame"); the session's own view (`pi.transcript.session`) shows none of them. `useSessionSide()` answers the session area around the caller (`SessionSide`), `undefined` outside one (the session's own view, a hosted view); a frame drawing an area provides it with `SessionSideProvider`. Its `area` is the area's key, made by its host once per area (the coding app's frame: `useId()`), by which page state of one area keys (the steps marker). It opens a view there: `open(token, value?, { focus, pending }?)` a side entry at `value` (left out: where it was, else its start), `open(thing, { focus }?)` a thing by its id (seen where it lives, `ThingPlace`, where the reader's `Locate` there lets them in; else from the session where its `Locate` does, a thing coming down to it for a guest of the session; a hidden row never counts: the agent's `open`, a card's Open, Things · N). A view open already stays where it is; else an entry placed `"below"` (the terminals) goes into a new pane split under the transcript's, the transcript keeping 65 % of the height, never as a tab into the pane that last took a view; one placed `"grouped"` (the File pane) as a tab into the pane holding its entry's other tabs, else into a new pane split off right beside the transcript's (the Files pane stays in sight), a pane later views don't join; any other goes as a tab into the pane that last took a view other than the transcript, else beside the transcript (the first time a split to its right, the transcript keeping 60 %). An entry the person picks from a pane's "+" menu opens from that pane by its placement: `"below"` in a pane split under it, `"beside"` as a tab of the pane right of it, else in a pane split off to its right, `"grouped"` as a tab of it. Where the person moves a view afterwards is kept. `focus` (the default) makes it the focused view, named by the address (a step); `focus: false` (the agent's `open`) moves neither focus nor address: the view is active only in a pane other than the focused one, and unseen (a dot) until first shown; `pending: true` opens it as its pane's pending tab (its title in italics, as a code editor's preview tab): the next pending open into that pane takes its tab, in place while it is shown, until the person keeps it (a double-click on its tab, a double tap on its chip) or it is opened without `pending` |
| `FilesBrowser`, `Terminal` *(reference)* | the files' and terminals' views |
| `SessionMark { status, reason? }`, `markOf(row)`, `reasonOf(row)` with `RowStatus`, `SessionStatus`, `SessionMarkProps` | a session's status mark drawing a status and a failure's reason, `markOf` and `reasonOf` reading them from a row's facts, summary and marks (`RowStatus`: a Selection's row, or a level's child's presence when present), page functions with no data hook (sessions' web contract, section 20) |
| `AppShell` *(reference)* | a sidebar-and-main layout for apps |
| `PiMark { size }` | the Pi mark, the pixel π, decorative (its control names it): Home in the corner button's menu and the apps sheet, and the coding app's start |
| `AppTiles` | every listed app of the page the chrome's frame draws (`ShownPage`: while the next address loads, the page still drawn) as a list, in plugin order, each row a link to the shown place in that app (`?app=`, the path kept) with Launch at its end, but for the app drawing the page (at home the app home resolves to), a search above it past six apps (a launcher's: the home app, section 21, "Home"; `AppCannotShow`'s ways on) |
| `PersonInitial { name }` | a person drawn small: the first character of `name`, upper-cased, in a soft circle (who else is in a session, home's welcome); decorative (hidden from assistive technology): whoever places it names the people |
| `AppCannotShow { target, app }` | what an app renders in its main area for a place it can't show (section 21, "An app that can't show a place"): "<App> can't show <place>.", **Open with its default** (the target's own view by the order, a replace) and the other apps as `AppTiles` |
| `PaneLayout` (`Components` token `pi.layout.panes`) | the pane grid every view uses: splits and tab groups on a wide viewport, chips on a phone; nests (section 21). The host hands its whole tree and its panes (`Pane`: `pane`, `title`, `icon?`, `closable`, `unseen?`, `header?`, `content`, `keepMounted?`), the grid hides what it isn't given, and every change comes back as an edit by ids (`onChange(edit: PaneEdit)`) the host applies to its whole tree with `applyPaneEdit`. A press on a control inside a pane (a link, a button, a select, a summary, a button-like or check input, an element with a control's role: `button`, `link`, `treeitem`, `tab`, `menuitem`, `option`, `checkbox`, `switch`, `radio`) is that control's act alone, its pane not focused first, so an open's step is the only one and Back returns to what was shown; a press elsewhere in the pane (its text, a field) focuses it. An open made by something else (a plain element with a click handler) keeps the press's focus: its replace comes first, and Back from what it opened skips the view shown before |
| `HostedView { target, view?, piece, onPiece }` | shows a registered view as a hosted part: hands it its piece of the address and receives each change (section 21); without `view`, the one the view order picks in a tab, else the target's generic Settings face where the order ends there (a workspace's or a thing's); a view not offered to this reader shows "Not available", naming nothing; it never applies an app (apps draw the page's main area only). It renders the view inside `InHostedView`, so `useHostedView()` answers `true` there (`false` in the page's top view); a replacement of `HostedView` does the same |
| `PageView { page, current }` | the page host: draws the page it's given; a frame gives it what still draws, `useDrawnPage(usePageView())` (the chrome's frame calls them once, so it knows the view's `area` before it renders), with `current` required: `false` while that is a page only still drawn, `true` for the decided page (a frame drawing only that one, as a page test's, passes `current`) (its piece's replaces then leave the address alone, and it draws the page inside `<PageCurrent current>`, so each hosted route below asks its correction again once it turns current; a replacement of `PageView` does the same, its pieces' changes mapped to the address by `usePageStep(page, current)`, which pushes and replaces only while `current`; section 21, "While the next address loads") |
| `TitleBarItem { children }` | a control an app puts into the window's one title bar, which the chrome draws at both widths, its own items (the statuses and the account) at the end (section 21, "The chrome"); the bar has no title and names nothing; the built-in apps put only what must stay in reach there (the coding app's ☰ on a phone): an item renders where it is declared (it keeps its context) and shows at the row's start; the bar shows the items in tree order (an app frame's before its screen's, a part deeper in the screen after both) and, when they don't fit, folds them into ⋯ (a popover; a sheet on a phone) from the end: the deepest and last declared first, a folded item's own content shown there. One control per item: the item is what folds; controls that must stay together (a segmented control) share one and fold as one. No slot, order or priority: the same rule at both widths, the app giving the same items. A page hold's item (`pageHold`) shows on every page, after the app's and the screen's items, folding first. Only the page's top view fills the bar: inside a hosted view (`useHostedView()`) items render nothing; with no bar (a whole-page view, the chrome hidden) neither |
| `SheetFrame { title, onClose, children }` | the frame of every sheet and dialog: Elanor's modal from 48rem of the viewport (40rem wide, growing with its content), a full-screen drawer below (a sheet covers the page, so the viewport decides, not the container); each dismissal (Escape, the close button, the backdrop, a swipe) calls `onClose`, the owner's `sheet.close()`, and the owner renders it while its sheet is open |
| `ConfirmPopover { trigger, title, text, act, onConfirm, data? }` | a row's act asked in place (a sign-in's Sign out): a popover beside the row's act button (`trigger`, which opens it), at the button's start at every width (it covers its own row's words, never another row's act), its title, what happens in words, a refusal as the server words it, Cancel (focused as it opens) and the act in the danger colour at its end; Escape, a press outside, Cancel and Back close it. While `onConfirm` is out only its outcome closes it (Cancel waits, Escape and a press outside are refused); Back still does and aborts the act's context, as `ConfirmSheet`'s; refused, it stays open saying why; done, it closes. Closed, the focus goes back to the trigger, unless the act took the row away or the owner moved the focus on (the next row's act, else a heading): then it is the owner's. Each opening asks afresh. An act with no row to anchor to asks in `ConfirmSheet` |
| `ConfirmSheet { title, text, act, danger?, onConfirm, onClose, children?, data? }` | the confirm of an act with no row to anchor to (a row's act asks in place: `ConfirmPopover`), a question before it: its title, what happens in words (no counts), optional rows (a `CheckRow`), Cancel at the start and the act at the end (the danger colour unless `danger: false`), a refusal above them as the server words it; a small sheet under a drag handle on a phone, a small modal on a wide viewport; it opens as it mounts and is its own history entry (Back closes it), closes once `onConfirm` is done, then calls `onClose`: the owner renders it while it asks |
| `RowSheet { Icon, title, line, onClose, children, note?, onRename?, rename?, data? }` | a row's sheet, one rule for every row (section 20): tapping a row opens it, every action for the row in one place (`ActionRow`s, given `{ close, rename }`), its removal last in the danger colour, `note` the muted line saying what the removal does; with `onRename` the head's name becomes a field in place when the rows call `rename()` (Enter or leaving it saves, Escape cancels, a refusal under it); `rename: "only"` (a desktop menu's Rename) opens with the name a focused field and closes once it is saved or cancelled. A bottom sheet sized to its content on a phone, a small modal on a wide viewport, its own history entry |
| `RowList`, `RowHeading`, `RowNote`, `SwitchRow`, `CheckRow`, `ValueRow`, `PickRow`, `InputRow`, `TextRow`, `ActionRow`, `ChoiceRow` | the settings rows, on one grid (the icon column, the label at the start, the end; 48 px tall on a phone, a separator under each): a list and its heading, a muted line (with `end`, an inherited part's Override here or Hide), a switch (`description` a muted line under the label; read only without `onChange`), a checkbox, a label and its value (`onChoose`: the whole row a button with ›, `href` its link; `control`: a control of the caller's at the end), a pick among values (a menu on a wide viewport, a small sheet of choices on a phone; `onPick` applies one at once), a text field in place (`secret`, `onSubmit` on Enter), up to two lines of text opening its editor (`whole`: all of it, as a path that must not be cut; a long word breaks anywhere), an action (`danger`, `plain`; `href` a link), and a choice among others in a `RowList` (`href` a link, `current`, `depth`, a muted `end`). A pressed row is a link (`href`) or an action (`onChoose`, held by `disabled`), never both: the props are a union, so a link carries neither a press nor `disabled`; a value row or a choice with neither is inert, an action row has one. A thing's Settings face and every kind's Settings part draw only these; no Save buttons: a row applies on change |
| `SearchField { placeholder, value, onChange, autoFocus?, clearLabel?, data? }` | the one search above a list (the add sheet's, a picker's, a long list's): full width, its placeholder its name, bounded by `QUERY_MAX`, focused on open where a keyboard is (not on a phone, whose keyboard would cover the list), never with `autoFocus: false` (a filter inside a section opened for something else: Share's). With `clearLabel` it draws an Elanor search box and shows a named clear button when it holds text. Pressing the button or Escape clears the text and focuses the field, with Escape left to the input method while composing |
| `PickerShell { trigger, title, align?, data?, children }` | the one frame of a picker a trigger opens (Where, the folder picker, where a session runs): a popover from the trigger on a wide viewport, a sheet titled `title` on a phone (its own history entry), the same choices (`children(close)`) in both; each opening starts afresh |
| `TitleRow { mark?, name, title?, line?, actions?, level, data? }` | the title row of a screen drawn in a pane's content, where no title bar names it (a placed session frame's header): the title block (`mark`, the name or `title` in its place, `line` beside it on a desktop, giving way before the title so the row stays one line, and under it on a phone), then `actions`; the title truncates first, every button keeps its size |
| `ErrorLine { text? }` | the one failure line, under the control whose act failed: its words (`text`: a refused call's, as `useAction` gives them, or a hold's or a list's `error`, already in the reader's language), whole, wrapping, in the negative colour, announced as an alert; nothing without words |
| `NotAvailable {}` | the neutral "Not available" state with its lock, naming nothing of the target (section 21, "Fewer ticks") |

Every component that opens a sheet or dialog (`AddThing`, `Invite`, `ManageDialog`, confirms) opens it through
`useSheet`, so Back closes the open sheets first (section 21), and draws it in `SheetFrame`; each works at both widths
and is replaceable through `Components`. **The phone form is the viewport's**: below 48rem of the
viewport (`useNarrowViewport()`, `matchMedia("(width < 48rem)")`), for the chrome, the sheets, these components and the
pane grid alike. It is known before a component's first render, so nothing is drawn by a guess and nothing is measured:
the Settings view opens only General on a phone and every section on a desktop, Share draws cards or the table, its
role menus a sheet or a popover. An open sheet follows the viewport as drawer or modal until it closes, so Back finds it
shown. The cost: a narrow pane on a desktop (a Settings view in a 300 px tab) shows the desktop form; where
only the look should follow the pane (a row that wraps), a CSS container query reflows it (each pane's body is the query
container of the view in it, section 21), never a form chosen by measuring.

**A component's token is a component.** Each component above is a token its plugin makes with `<plugin>Web.component`
(`/v1/web`'s `plugin`), and the token renders as written: `<Settings target={{ kind: "workspace", workspace }} />`
renders the implementation `Components` has for it, and nothing while none does: per token, the first implementation
contributed with `componentOf(token, component, { replaces: true })` in plugin order, else the first plain one (the
things plugin's). A replacement beside the plain one reports nothing, whatever its place in plugin order; a second
replacement, or a second plain one, is reported, the first kept; the replacing plugin removed, the plain one applies
again. `useComponent(Settings)` still gives the
implementation itself (a layout that needs the component type). A token's props are `ComponentProps<typeof Settings>`
(React's); the named props types (`HostedViewProps`, `RowSheetProps`, ...) are `/v1/web/kit`'s, for an implementation.
The tokens are names (the base's in `/v1/web`, a plugin's in its web contract, the same token in every copy of it),
the implementations in their plugin, so a live apply of the plugin changes them on every open page.

| Hook | What |
|---|---|
| `useWorkspace`, `useThing`, `useThings`, `useManagedThings`, `usePeople`, `usePicker`, `useAgentsPicker`, `useArchived`, `useLocate`, `useSelection`, `useMakeIn` | sections 8, 14 (the nearest and the one here: `useThings`' last row; `usePicker` and `useAgentsPicker` the kit's); `useThing` and `useWorkspace` take a `read` and answer a `Hold` (section 5), `useWorkspace(PI_WORKSPACE, read)` holds Pi and `useWorkspace(undefined, read)` holds nothing; a workspace reference's `info` is a `WorkspaceInfo`, tagged by `present` (section 8), its `activity` its row's facts (followed only while read), its `children` the level below (section 14) |
| `useSessionModels`, `useModelNotice`, `useMachines` | sections 14, 18, 20 (no `useSessionRows` or `useSessionRowsOf`: a sidebar reads Selections, section 20) |
| `usePerson(person, read)`, `useMe`, `usePreference` | sections 10, 11, 16 (`usePerson`: the person themself's and the owners' `Person`, held while live) |
| `useWatch`, `useEvents`, `useAction(of?)` (section 5: `of` any snapshot of the object, `held` or `held.can.<tick>`; `run` answers a `Result`, one call at a time, `overlap` never busy), `useMessages`, `useErrorText` *(reference)*, `useMessageText` *(reference)*, `useNames`, `useTargetNames` | reading, events, calls, texts and names; page code calls a method only through `useAction`'s `run` or `overlap`, never under `BACKGROUND_CONTEXT` (`test/api-surface.test.ts`, over every file a plugin's page facet reaches; the base's own hooks excepted) |
| `useNarrowViewport()` | whether the viewport is a phone's (below 48rem), following it: the one rule the page's phone and desktop forms take (above) |
| `CodeText { code, language }`, `codeLanguage(name)`; `useCodeColors(code, language, shown?)`, `CodeLines { lines, colors, onShown, line? }`; `useWarmCodeColors()` | code colored by its language (a Shiki id or alias, any case) with the page's Shiki in Elanor's code theme, the one Markdown's code blocks use (light and dark alike), inside the caller's `<pre>` or `<code>`: plain until Shiki and the grammar load, in a language Shiki doesn't color, without one, after a failed load (reported; the next use loads again) and outside the page's provider. Only the lines on screen are colored: the lines go in blocks of 64, each colored once it shows (the first until an observer tells), its text as it is (carriage returns kept); getting there tokenizes the lines above in about 10 ms of each page task, shared by all code on the page, with the grammar's state kept every block, so a megabyte of code never blocks the page (a whole one as spans would weigh about 480 MB of DOM). Code new to it whose grammar is loaded colors its first block before it paints (another window of the same code takes the shared time); a block scrolled away keeps none of the colors it showed; a block holding an end of the selection stays as drawn until the selection moves (a line past Shiki's length limit too); a grammar rebuilt by loading a language it embeds starts the coloring over, the colors shown staying until the new ones. `useWarmCodeColors()`, called by a view that shows code as it mounts (the transcript), loads Shiki and JavaScript's, TypeScript's and JSON's grammars at an idle moment once per page, so the code of a step opened later colors on its first paint. `codeLanguage` reads a file's language from its name (its extension as Shiki names it, a few whole names: `Dockerfile`, `Makefile`; a Windows path too; `undefined` for a name without an extension that names none). `useCodeColors` answers `CodeColors { from, lines }`, the colors of lines `shown` (`ShownLines { from, to }`; the first block while `undefined`) as far as they came, and `CodeLines` draws lines with colors a caller gathers (a diff's two sides), telling `onShown` (the latest one given: an inline callback is fine) the lines on screen; `line` draws a line in an element of its own (a diff's sign and fill) |
| `useRegistry(Registry)` *(reference)*, `useScreenId()` *(reference)* | a registry's value; the screen's id (the history entry's key, section 14) |
| `usePageView()`, `useViewOrder(target, { where, asked? })` (the kit's), `useViewChoices(target, where)` (the kit's), `useLocate(target)`, `useRegistry(Apps)` | the page host and the view order (section 21): what the page shows for its address (`me`, `unknown`, `loading`, `unavailable` (also an address naming another path than its target's real one), `failed`, `nothing` (home with no app), an `app` with its root, path rows, focus and piece, or a `target` with its path rows, its face and its `area`), the address replaced in place where it doesn't name what draws it; which view a target opens in when no app draws (`ViewPick`), `where` `"page"` or `"tab"` (a host resolving by the order); a target's views (`ViewChoice`: a view or Settings); a target's path rows (`useLocate(target)`: loading, unavailable, failed with its words, or ready with the wire's `path` from Pi, `placement` and `row`, the end's name read from `row`), the one place the page reads them; the registered apps (`RegisteredApps`: by id, and the first by plugin name) |
| `startPaneDrag(drop, title, event)`, `applyPaneEdit(tree, edit)`, `closePanes(tree, closed, focused)` | the pane grid's helpers (section 21): a drag from outside any layout (a tree node) that a layout with `onExternalDrop` takes; an edit the grid handed, applied to the host's whole tree (the tree itself where it doesn't fit); closing panes, with where the focus goes |
| `useHostedRoute(shape, piece, onPiece)`, `ViewHostProvider` (a `ViewHost`: `open(target, to?)`) | routes and view hosts (section 21): a component's typed route over a piece; a view host showing targets in its own parts (an app's panes) provides its own, which `useLinks().open` and `replace` ask (not Chord React's `useHost`, which `/v1/web` re-exports and which means a Chord host) |
| `useDrawingApp()` (the kit's) | the app drawing the page (`?app=`, or an Opens with on the path naming it, as the page host picked it; `undefined` where none draws): what `Recommended` entries naming an app are read against and an app's links name; inside the app its own id in the render it draws |
| `useDrawnPage(page)` (the kit's) | what the page still draws for `page` (the answer is `page` itself exactly when `page` draws, so `drawn === page` tells a page only still drawn) (section 21, "While the next address loads"): the page drawn last while the next address loads, an app only while its plugin registers it; a page's frame follows it, for its bar and for what it gives `PageView`, which draws the page it's given |
| `useLinks()` (a `Links`: `href(target, to?)`, `open(target, to?)`, `replace(target, to?)`; `to` a `Destination`: `{ kind: "piece", piece }`, `{ kind: "settings" }`, `{ kind: "app", app, piece? }`, `{ kind: "view", view, piece? }`, `{ kind: "default" }`) | links and moves to a target by its ids (section 21, "Links to a target"): `href` the target's arrival address (`/at/w/<ws>…`) under the link base, made in the app drawing the page, reading nothing (fifty rows: fifty strings, no hold); `open` a move through the nearest view host (the page's: straight to the full address where the target's workspace is on the shown path, else to the arrival address, which the page resolves in place by the target's `Locate`); `replace` the same in place of the current entry (under a provider: the provider's `open`). Left out, `to` goes to a workspace's own app, else the drawing app; a piece pins the drawing app (dropped with no app drawing); Settings the drawing app's declared Settings piece, else the generic face; an app or a view outright; `default` the target's defaults. One object while the drawing app, the link base and the nearest view host stay |
| `overrideStateOf(rows, kind, makes, may)` | the one rule set of an `override` kind at a place (pure, over its management listing, nearest last): the one in effect (a row the reader is let in on, not hidden there), here or from above, what Override here starts from (`overrides`: the one in effect above, never a hidden one), the ones from above disabled there (Enable), Override here, Use the inherited one again and what applies `after`. A place's Settings reads it |
| `useKindIcon()`, `useDialog(onClose)` (the kit's) | a kind's icon (its page entry's); a dialog's sheet open from its mount, `onClose` once it ended |
| `RailModel`, `RowMenu`, `MenuItem`, `RailDialog`, `RowLook`, `OpensInApp`, `LevelModel`, `LevelThings` (types) | the coding app's rail model's types (section 20): what a replacement view gets as its `model` prop; the models and their fixtures stay the coding plugin's (a coding rule or text edit reloads with it) |
| `useHeldEach(Type, params[], read)` | one `Hold` per params of a list that changes (one model provider's rows per provider a session lists, each reading `models`), each shared with `useHeld`'s readers, given back when it leaves the list; the same array while every answer is |
| `useHeld(Type, params, read)` (a `Hold`, section 5), `HELD_LINGER_MS`, `HELD_LINGER_CAP` | the page's one reference to `Type(params)`, shared by every component of every plugin, following from its hold the followed members `read` names (section 5: the first answer carries them, `held.data` their values), the union of what its holders named until it is released (`loading` while `params` is `undefined`; a hold the host refuses is reported once, whoever shows it, and answers `failed`; the readers that come while one reads a refusal share it, one attempt and one report, and once none reads it the next reader attempts anew: nothing negative is kept); an ended reference (revoked, its host closed) leaves the page's store at once and its holders answer `unavailable`; a reference no component uses lingers 30 s, still following every member its holders named, so Back, Forward and switching tabs or screens within that time reopen what was shown with no message; at most 32 linger after each synchronous burst: one queued microtask releases the oldest still unused first (a burst that gives references back and takes them again, StrictMode's replayed mount, takes them from the linger), and one in use never counts; a contract declared `plugin(name).remote(short, declaration, { linger: false })`, one whose holding counts (a session's `SessionPresence` and `SessionHere`: holding it is being here), never lingers: given back at the turn's end unless taken again in it (a return asks anew). The read set is its members once each, in any order one set; a reference keeps one `held` per read set its readers read now. The things layer's page hooks (`useThing`, `useWorkspace`, `usePerson`, `useLocate`, the list hooks, `useMe`) hold through it. The raw reference never reaches page code: `held` gives the read values, `can` and `plain` snapshots. Each hook call's ready `held` is its own (one per answer, values, `can` and `plain` the shared ones): its `data` records the members got, and at its component's unmount, or when the page hides, each member read and never got is reported once per component and member (`reportWarning`, `/v1`: "p4: <component> reads "<member>" but never uses it: …"), the component named by its registration or by the hook's call site; a page hold's hooks (`pageHold`) are never tracked: it keeps a follow set for later readers by design |
| `pageSlot(short, { initial, stored? })` (on the plugin's web maker), `usePageSlot(slot, part?)`, `slotOf(host, slot, part?)` | state that outlives a component, across a plugin reload too: a typed slot holding data only (no functions: what acts on it is a module function of the code running now), its value per part kept by the base for the page's life; `usePageSlot` answers `useState`'s pair (its setter answers nothing), `slotOf` the same outside React (`read`, `set`, `subscribe`, `remove`); `stored: { version, schema }` (or `parse`; JSON values only, `StoredSlotValue`, `null` for absence; the compiler refuses it for a slot whose whole type isn't one) keeps it in browser storage too, per person and device, read back through its schema (another version or a refused value: `initial`), written through at each set before the readers are told (`set` answers whether storage kept it; before the page knows its person `true` means queued, `false` where storage is known absent), the person's least recently used records going first on a full storage (`evict: "last"`: only once no other is left, for the person's own words: a draft), what never fits kept in page state; a part's live value is bound to the stored version, declarations ordered as made: a newer declaration of another version starts each part over from its record or `initial`, every older declaration's handles reading their `initial` and writing nothing for good (a rollback too); every piece of browser state is a page slot (page.md says the four that stay outside, and why) |
| `useSheet()` | `open(id, { ended }?)`, `close()`, `isOpen(id)`: the one owner of the history entry of the open sheets, one for the whole stack (section 21); the first sheet pushes it and shows once that push was made, a sheet above pushes nothing; an inner sheet's `close()` closes only it, the last one's leaves the entry, Back closes the whole stack; `ended` runs once when that open's sheet ends (closed, cancelled before it showed, the open ignored while another first sheet waited to open, or never made); a navigation from inside a sheet is a plain `navigate` or `route.go` while the sheet is open (not from `ended`): its page takes the stack's entry; a component unmounted takes all its sheets with it: at once when it leaves the page, at the end of the turn when it is still mounted (StrictMode's replayed mount, a hidden `Activity`) unless it connects again first. Ids are this hook's own: each `useSheet()` keys its entries apart, so `isOpen(id)` answers for this hook's sheets, and two components may both use `"new-session"` |
| `usePopup()` (a `Popup`: `open`, `onOpenChange`) | a menu's open state, spread on its root (the popup wrappers' `Menu.Root`, `ContextMenu.Root` and `Popover.Root` take it themselves, `/v1/web`; the project switcher's): the menu closes when the page traverses (the browser's Back or Forward), which Base UI's menus don't do themselves, and while open it is one of the page's open overlays, so the view under it gets no commands (section 21, "Commands and keys"); an item navigates with a plain `navigate(path)`; a link item is an `href` from `useLinkHref()` and nothing else: the base follows a plain pick on it and leaves a Ctrl, Cmd, Shift, Alt or middle click to the browser (section 21, "Back, reload, links") |
| `useLinkHref()` (a function: `href(path)`) | a link's `href` for an address of the Pi's own (`path`, as `navigate` takes it): under the link base a framing host gives (the Radius shell's page of that address, `LinkBase`), else `path` itself, so what a person copies is what a Ctrl or middle click opens; the link has no click handler: the base follows a plain click on it (section 21, "Back, reload, links"). The function stays the same while the link base does, and reads the base in the first render: call it where the links are drawn, or pass the function to memoized rows, which draw again only when the base changed (section 21, "The chrome") |
| `useModalRouteHref()` (`/v1/web/kit`, a function: `href(modalRoute, piece?)`) | a link's `href` opening modal route `modalRoute` at `piece` over the page the address shows (its page's part, the modal route's field last), under the link base as `useLinkHref`'s; a plain click on it is a step that keeps the page's screen (section 21, "Modal routes"). One function while the page's part of the address and the link base stay |

### HTML widgets: what the agents make for a person

The HTML widgets plugin's kind (`WidgetKind`, `pi.html-widgets.widget`, `/v1/html-widgets`): one whole HTML document the
agents make for a person (a chart, a form, a small tool), every version kept, run in a sandboxed frame of its own route
(an opaque origin: none of the Pi's sign-in, storage or objects; https resources load). Its state (`pi.state`, below) is
one JSON object per widget, kept on the server and shared live between everyone who has it open and the agents; live Pi
data, files or machines, or more than one JSON object, are a plugin's kind with a view of its own.

| Tick (`atLeast`) | Gives |
|---|---|
| Read (Viewer) | `newest`, `errors`, `frame` (a one-time address of a version, a person's sign-in only), `report` (what an open frame hit), `send`, `widgetState`, `changeState`, `present` |
| Source (agents, Viewer) | `readVersion`: the HTML as text |
| Write (Participant) | Read, `writeVersion`, `edit`, `frames`, `run` |

- **State (`pi.state`):** one keyed Chord document per widget in the plugin's store (`{ value, revision }`, `{}` at 0
  until first changed; across its versions; gone with the widget), at most 1 MiB of JSON (checked on what the change's
  own commit makes, so changes landing together never pass it). `widgetState` is it live (a
  pin of the store's keyed member: holders get Chord's deltas); `changeState({ ops })` applies Chord Delta's ops (`["s",
  path, value]`, `["d", path]`, `["p", path, at, remove, items]`, …; paths from the value's root; checked by Delta's
  validator, no whole replacement) in one step through the document's draft, so the store keeps and sends deltas, and
  answers the revision that holds them; an op whose path leads to nothing (a missing parent, an element past an array's
  end) refuses the whole change. In the frame:

  ```js
  pi.state.watch((state, { pending }) => draw(state)); // at once and after every change: anyone's, the agents'
  await pi.state.change((draft) => { draft[`done:${id}`] = true; }); // a Delta draft, drawn before it returns
  pi.state.value; await pi.state.get();
  ```

  The frame keeps the server's value with its own unconfirmed changes on top: a change shows at once, stays on top of
  the values the server pushes until one is at least the revision the server answered for it, and is taken back when
  refused (the promise rejects); one that doesn't apply over a pushed value is not drawn there, and only its own answer
  settles it (the server applies it to its own state, which may take it).
  Chord sends the value holding a change before the change's answer, so while one of a frame's changes is out the view
  holds new values, and posts `changed` first, then the latest value. `pi.state`'s module (`state-bridge.ts`: Chord Delta's `track`, 40 KB) comes with the
  plugin's web bundle: the view posts its code into the frame once the bridge listens (the frame's opaque origin makes a
  script from the Pi's route another site's request, which Chord serves no bytes), and the inline bridge queues what
  the widget asks of `pi.state` until then. Two people changing one key: the last change wins. Collections are keyed
  by id, never arrays changed by index, and never made inside a change: flat top-level keys (`draft["done:" + id]`), or
  an object the agent makes once with `change-state` right after the widget (`["s", ["done"], {}]`) that frames fill
  (`draft.done[id] = true`). A change that makes a shared object (`draft.done ??= {}`) records a set of the whole
  object, so two frames making it at once each overwrite the other's entry. The agents' `state` and `change-state`
  tools read and change it; the instructions teach this.
- **Presence (`pi.presence`):** who has the widget open now, for its readers (`present`: the listed frames, each with
  the live value it set last) and in its frames: `pi.presence.watch((people) => …)` (called once the view posted who is
  there, then at each change; each `{ frame, name, person, me,
  since, visible, value }`, `me` this frame, `visible` whether it is in front: a kept pane behind another is open but
  away) and `pi.presence.set(value)` (JSON, at most 4 KB, sent at most every 100 ms, the
  latest winning; `null` clears it). The frame hub keeps the values in memory beside what frames said of themselves,
  one object per widget; they go with the frame (closed, or its hold ended) and are never saved. A frame sets its
  value through its `WidgetFrame` hold (`present`, only once its first report claimed the frame): the page keeps the
  last value set and sends it once a report of the frame succeeded, and again after each report anew (the connection
  back), so a value set early or while the link was down is not lost.
- **Open frames:** each frame the view loads holds a `WidgetFrame { workspace, widget, version, frame }` (a new `frame`
  id per address loaded) while it shows, admitted for a person who may read the widget. It reports its size and
  whether it is in front (its tab and its pane: a kept pane hidden behind another is not), and says `closed` as it
  unmounts. `frames` lists each from its first report until it closes or its hold ends (Chord's presence), nothing
  guessed before; the agents' `frames` tool reads it. The first report claims the frame id for the
  widget and the person whose hold made it: another hold of that id gets no asks and can't report, answer or close it.
  When the page's connection comes back the frame reports again (the server may have lost it meanwhile: a restart, a
  reload of the plugin).
- **`run({ frame, code, waitMs? })`:** runs `code`, the body of an async function, in that frame, on that person's
  screen only; answers `{ ok: true, value }` (what it returned, through JSON, at most 1 MiB) or `{ ok: false, error }`
  (what it threw, a frame not listed, no answer within `waitMs`, 10 s by default, at most 60 s, or a frame that closed
  or whose hold ended meanwhile, answered at once). Write alone gates it: whoever may write a widget runs code in every
  frame of it anyway.
- **`pi.send(value)`** in a widget's script: the value as JSON (at most 64 KB, refused in the frame past it) goes through
  the view to the widget's `send`, by the person whose signed-in tab it is (never anything the widget says; a retried
  send with the same id is taken once per widget), to the main
  agent of the session the widget lives in (refused for one living in no session, and for a person without Send on that
  session's agents). The server places it through the harness's `SessionInputs` as a drawn input of `WidgetSend`
  (`pi.html-widgets.send`, data `{ widget, name, version, json }`), the model reading the person's sender block, then
  `<widget-send widget="…" name="…" version="…">` with the value; the transcript draws it as their message: the
  widget's chip (`MessageMention`), its version, the value as JSON laid out. The promise settles when it was delivered;
  a Stop keeps it queued (`onAbort: "keep"`: a widget's send has no words to take back), so the next run reads it.
- **The view** keeps its frame mounted while another pane shows (`keepMounted`, section 21); moving its pane to another
  group reloads the frame (an iframe moved in the document reloads), a known limit.
- **Errors** an open frame hits (its console's errors, uncaught ones, blocked resources) are kept for the newest version,
  each text once, the first 20, with who reported them, and reach the agents' next request; a new version clears them.

### Markdown documents: what the agents and people write

The Markdown documents plugin's kind (`DocumentKind`, `pi.markdown-documents.document`, `/v1/markdown-documents`): one
Markdown document (a plan, a report, notes), every version kept, written by the agents and by people. People read it
as text, rendered without raw HTML, so Read gives the Markdown itself (an HTML widget's Source tick has no counterpart
here). Version 2 of the kind: version 1's `writeVersion` took `base` as optional and had no `saveUrl`; its holders are
accepted from no one (no released Pi had it).

| Tick (`atLeast`) | Gives |
|---|---|
| Read (Viewer) | `newest`, `readVersion` (a version whole, the newest when left out), `send` |
| Write (Participant) | Read, `writeVersion`, `edit`, `saveUrl` |

- **Versions** are written once and never changed (`DocumentsStore`, keyed by the document); a make writes the first,
  empty when its input gives none; 2 MiB of UTF-8 per version, checked in the store; line breaks stored as `\n` (the
  page's renderer reads `\r\n` as `\n`, and a comment's place is an offset in what it read).
- **`writeVersion({ markdown, base })`** writes the next version whole from `base`, the version the writer started from,
  refused (`notNewest`) unless `base` is the newest, checked in the write's transaction: a person's save never undoes a
  version written meanwhile. `base` is required: unlike a widget (written by agents alone), a document is written by
  people and agents at once. A whole-text write is allowed (plugins.md §2, "A method changes what it names, nothing
  else") because `base` turns a second writer's change into a refusal instead of a loss. **`edit({ edits })`** applies
  exact replacements to the newest, each `old` once, all or nothing.
- **`saveUrl({ base })` and the save route** (`save.ts`, `page-save.ts`): a version is up to 2 MiB, past the 1 MiB one
  message carries over the page's link, so a person's page saves through `PUT /x/pi.markdown-documents/save/<workspace>/
  <document>/<base>` with the Markdown as the body, as Files' uploads do: `saveUrl` answers the address signed in as
  the person for one use (refused to an agent), the route holds the document as that person and calls `writeVersion`;
  `{ version }`, or 409 with the refusal's details (its words for people), 403 without Write (also Write withdrawn
  while the body comes or the version is written: nothing is written), 400 for a body that is no UTF-8, 413 past the
  size; a leading U+FEFF is kept as the Markdown's own.
- **`send({ version, comments, requestId })`**: a person's comments on a version, each `{ start, end, text }` (a stretch
  of its Markdown in UTF-16 code units, and what they say), go to the main agent of the session the document lives in,
  by the person whose signed-in call it is (never anything the request says). Refused, each with words for people, for
  anyone but a person, a document living in no session (or seen there from above), a person without Send on that
  session's agents (also once Send goes, or the document leaves the session, while the input waits: both held through
  the delivery, as a widget's send holds Send), a
  version it doesn't have, a stretch outside its text or splitting a character, and comments whose escaped text is past
  an input's bound. The server reads each quote from the version itself (cut at 2,000 code units, never inside a
  surrogate pair), so a comment can't put words in the document's mouth, and places one input through the harness's
  `SessionInputs` as a drawn input of `DocumentComments` (`pi.markdown-documents.comments`, data
  `{ document, name, version, comments }`, each comment with its `quote`), `whenBusy: "followUp"`, its request id
  `<document>:<requestId>` (a retry is placed once per document). The model reads the person's sender block, then
  `<document-comments document="…" name="…" version="…">` with a `<comment start end>` holding `<quote>` and `<text>`
  each, every word escaped.
- **The agents' tools** (`pi__markdown_documents__document__*`, `worker.ts`): `make` (in the session or a place, its
  first version optional), `read` (a version whole, answering the `version` a `write` passes as `base`), `write` (whole,
  from a `base`), `edit` (exact replacements); showing and removing are the things tools' `open` and `remove`, which the
  namespace's line and `make`'s description name. No prompt section: nothing comes back on its own, comments arrive as
  inputs. A mentioned document expands to its newest version's Markdown, its "Version N:" line counted in the mention's
  budget, the rest named in `cut` with `read`. No transcript cards for its calls, as widgets: the `open` row is the
  trace a document shown leaves.
- **The view** (`DocumentView`, `document-view.tsx`): a version rendered with Elanor's Markdown blocks (keyed by the
  version, so what Elanor keeps per text, a task's tick, is that version's) under a bar that sticks at the scroller's
  top and steps through the versions (its piece: none for the newest, else the version's number, so Back steps back).
  Each version shown is read once (`readVersion`), a read no longer wanted aborted: a version never changes, so its text
  can't go stale, and the newest's number is followed (`newest`). While the next version is read the text read last
  stays, named by its own number; the reader's place, noted as the next version starts loading, is put back once it is
  drawn (the block at the top of the nearest scroller, by its tag and text, else the heading above it:
  `reading-place.ts`). For a writer on the newest version, Edit opens its Markdown in a text area: a stored page slot
  per document (`DocumentDraft`, `evict: "last"`), so a switch of tabs or a reload finds it; Save writes from the
  edit's `base` through the save route, a refusal keeping the text with its words, a save answering after a new edit
  began clearing nothing; Cancel drops it. A document is made at once from "+ New" (empty), and is mentionable (`@`).
- **Comments on the page** (`comments.tsx`): text selected in the version shown gets Comment, made on the version it
  was started on. Each of Elanor's blocks is drawn after a hidden marker with its place in the Markdown
  (`source-range.ts`), so a selection's blocks are known exactly, and inside them the selected words are found in the
  source with the inline markup the reader doesn't see skipped, never starting in what the source holds and the reader
  doesn't see (a link's address, an image's alt text, a fence's info string, a reference definition, a list item's
  mark), the match the selection is (as many passed over, overlapping ones too, as the reader's words show before it),
  a search examining at most 2 million characters; found, the comment's `start` and `end`
  cover just them, else the blocks whole (the server reads the quote, so a misread quotes too much, never words that
  aren't there). The comments not sent yet are a stored page slot per document, on one version at a time, with the
  request id their send goes with, made anew when they change, and whether that send is out (`CommentDrafts`,
  `evict: "last"`): while it is, here or before a reload, they don't change (Send again is the same send, placed once),
  and a comment that can't be added keeps its form and words; listed above the
  document with their words highlighted (one CSS custom highlight per page, `pi-markdown-documents-comments`, each
  view adding and taking back its own ranges); Send calls `send` with them all and clears only those it sent; a refusal
  keeps them with its words. Send shows for every reader: whether the person may send to the session's agent is the
  server's answer. The transcript draws the input (`entryRenderer`): the document's chip, the version, each quote with
  its words.

### Canvas: boards people and agents sketch on together

The canvas plugin's kind (`BoardKind`, `pi.canvas.board`, `/v1/canvas`): a shared board, live for everyone who has it
open, people and agents alike. Its items are rows; who has it open is Chord's presence; what moves travels as events,
never stored.

| Tick (`atLeast`) | Gives |
|---|---|
| Read (Viewer) | `items`, `here`, `motion`, `point`, `send`, `snapshots`, `readSnapshot` |
| Draw (Participant) | Read, `add`, `transform`, `restyle`, `retext`, `reorder`, `erase`, `sketch` |
| Wipe (people, Admin's) | Read, `clear` |
| Snapshot (Admin's) | Read, `takeSnapshot`, `removeSnapshot` |

- **Items** (`CanvasStore`, keyed by the board): each `{ id, z, author, x, y, w, h, rotation, style, body }`, a box in
  board units (x right, y down, no edge) rotated in radians about its centre; `style` a palette name (drawn per theme,
  never hex), a stroke and a fill; `body` a pencil stroke (its points in units of the box, so a resize scales it), a
  rectangle, an ellipse, a line with its arrowheads, or a text wrapped at the box's width. The caller mints an item's id
  (`uuidv7()`): a retried add is taken once, and an item being drawn shares its id with its row. `z` is the board's own
  counter, never a clock. A board holds 5,000 items and 200,000 pencil points (a stroke 2,000), an add past either
  refused whole: the view reads a board whole (`items`, one list without pages), and the bounds keep that list small.
- **Changes** name what they change, on the rows as stored in the store's transaction, and answer what they applied:
  `add`, `transform` (a box), `restyle` (only the look's fields given), `retext` (a text's words), `reorder` (to the
  front or the back, in the order given), `erase` (anyone's: a shared sketch), `clear`; an item erased meanwhile is
  skipped, never a failure of the rest. Two people working on one board never undo each other.
- **Snapshots:** copies of the board kept at a moment people want to remember, read only, never restored onto it.
  `takeSnapshot({ name })` copies the items as they are into one row (their ids, by `z`), `removeSnapshot` drops one;
  `snapshots` lists them whole, the oldest first, without their items (50 a board at most: one more is refused until
  one is removed, none dropped behind the keepers' back); `readSnapshot` reads one whole. A clear keeps them; they go
  with the board.
- **Who has it open** (`here`): one `BoardViewer { workspace, board, tab }` per open view (a page's mount, an agent's
  tool), admitted for a person or a session's agents with Read; its holds, through `host.references`, are the rows, so
  a closed tab or a dropped link leaves at once, with no timer. A view is listed from its first `look({ viewport, cursor
  })` (at most a few a second) and says `leave` as it unmounts. A row carries the view's last cursor only so that
  someone opening the board draws everyone's at once; a person's last cursor on a board is kept in memory after their
  view goes, so their next view starts there (a server restart forgets it). Per workspace: a board linked in two shows
  each workspace's people only to that workspace's.
- **What moves** (`motion`, about 30 a second, one person each): `point` (a cursor) and `sketch` (a stroke's points
  added since the last, a shape as it stands, its end or cancel, items being moved, resized or rotated), each stamped
  by the server with who sent it, through one `BoardMotion { workspace, board }` local whose events every holder's
  object hands out. Every presence change rebuilds the rows for every holder, so fast motion never goes through it.
- **`send({ selection, note?, requestId })`**: a person's selection (items, or a region) and a note go to the main
  agent of the session the board lives in, as a widget's send and a document's comments do: refused, each with words
  for people, for anyone but a person, a board living in no session (or seen there from above), a person without Send
  on that session's agents (held through the delivery), and items none of which is on the board any more (the rest are
  dropped). Placed through `SessionInputs` as a drawn input of `CanvasSend` (`pi.canvas.send`, data `{ board, name,
  selection, note }`), its request id `<board>:<requestId>`; the model reads `<canvas-send board="…" name="…">` with
  `<items>` or `<region>` and `<note>`, escaped.
- The agents' tools, the board's mention and its image (ERNDL-1864, planned); the view (ERNDL-1865, planned); cursors,
  live drawing, follow and the send's row (ERNDL-1866, planned).

### Built-in kinds an app makes

Imported from their plugin's contract (`@earendil-works/p4/v1/<plugin>`, section 2), made with `makeThing` (server) or `makeIn` (page) where `make` allows
(rungs as on [ERNDL-1534](https://linear.app/earendil/issue/ERNDL-1534), open):

| Export | Kind | `make` | `input` | Ticks (`atLeast`) | Placement |
|---|---|---|---|---|---|
| `InstructionsKind` (ids `InstructionsId`) | `pi.prompt.instructions` | `{ people: editor, agents: admin }` | `{ text?: str() }` (default `""`; no limit) | Read (people and agents: `text`, so an agent's prompt section), Viewer; Edit (people and agents: Read and `set({ text })`), `{ people: editor, agents: admin }` | adds up, any number per place: every one from Pi down reaches a session's agents (each place's by name, the nearest place last) but one hidden at a place on the way (Disable here: a session keeps only the rules of its project it wants) |
| `AgentsFilesKind` (the prompt plugin's, `/v1/prompt`) | `pi.prompt.agents-files` | `{ people: editor, agents: admin }` (Override here) | `{ serverGlobal?: bool(), machineGlobal?: bool(), workingFolder?: bool() }` (each left out: on) | Read (people and agents: the three switches, so an agent's prompt section), Viewer; Edit (people and agents: Read and `set` of some switches, the others staying), `{ people: editor, agents: admin }` | `override`, seeded in Pi ("AGENTS.md files", every switch on) |
| `SkillsKind` (the prompt plugin's, `/v1/prompt`) | `pi.prompt.skills` | `{ people: editor, agents: admin }` (Override here) | `{ user?: bool(), project?: bool() }` (each left out: on) | Read (people and agents: the two switches, so an agent's prompt section), Viewer; Edit (people and agents: Read and `set` of some switches, the other staying), `{ people: editor, agents: admin }` | `override`, seeded in Pi ("Skills", both switches on) |
| `TemplatesKind` (the prompt plugin's, `/v1/prompt`) | `pi.prompt.templates` | `{ people: editor, agents: admin }` (Override here) | `{ user?: bool(), project?: bool() }` (each left out: on) | Read (people and agents: the two switches; never in the agents' prompt), Viewer; Edit (people and agents: Read and `set` of some switches, the other staying), `{ people: editor, agents: admin }` | `override`, seeded in Pi ("Prompt templates", both switches on) |
| `SubagentToolsKind` | `pi.subagents.tools` | none (its plugin) | `{}` | Use (agents: the `subagent` tool), Viewer | `override`, seeded in Pi |
| `CodingToolsKind` | `pi.tools.coding` | `{ people: editor, agents: admin }` (Override here) | `{ disabled }` | Read (all: `disabled`), Viewer; Use (agents: the tools not in `disabled`), Viewer; Edit (all: Read and `switchTool`: one switch, in the store's commit, the Settings switches and the agents' `switch` alike; no whole-list setter), `{ people: editor, agents: admin }` | `override`, seeded in Pi (every tool on) |
| `SessionDefaultsKind` | `pi.sessions.defaults` | `{ people: editor, agents: admin }` | `{ defaults }` | Read (people and agents: `defaults`), Viewer; Edit (people and agents: Read and `setFields`: only the fields given, in the store's commit, the Settings form's save (the fields the person changed) and the agents' `edit` alike; no whole-value setter), `{ people: editor, agents: admin }` (section 20) | `override`, `appliesOnlyBelow` (never in a session), seeded in Pi |

Instructions' `text` is given by their one Read tick (`for: "all"`), so people present read it in the kind's Settings
part (its only page part: no views) and an agent holding Read gets it in its prompt. The prompt plugin's worker gives
one section, key `workspace_instructions` (Durable reserves `instructions`): the line "Project specific instructions:",
then each non-empty text as `<instructions id="<thing id>" name="<name, escaped>">…</instructions>`, the farthest
place's first, each place's by name (`compareNames`: the folded name, the id breaking ties), ordered at each request so
a rename reorders at the next one; one hidden at a place on the way is never held there; with no text left (none held
too) the section is left out, as pi sends nothing without instructions. A thing that goes away keeps its last text
there until the harness gives the part again without it. AGENTS.md files' switches are given by their Read tick too: people see them in
the kind's Settings part (a short note and the switches, each turn saved at once with Edit; no views), and the nearest
one an agent holds gives a heading section (`project_context`) and one section per file, keyed by the file's full path
(`tag: false`; a file read on another machine than the server's keyed `<machine name>:<path>`, the name the agents'
held machine has, as two machines may have a file at one path; a rename changes the keys), so
an edit or a new file sends only that file's section, its files kept per location by the
worker (the prompt plugin's loads, `loads.ts`: one load per place a conversation works at now, `OpenHarness.locations`,
opened as a place appears (a move warms it) and closed as it goes; each watches the candidate files before it reads,
reads once, again at once in the background after its watcher reported a change (every switch on; one read at a time,
one more when a report came during it), so a file created or removed changes the sections before the next request,
and at a request whose switches differ from the last read's; where the
environment can't watch, at every request; a request with no environment at its place (Work withdrawn, the machine gone)
gets only the server's file, the load letting the place's watchers and read go until a request has one again), in this
order, by its switches: `serverGlobal`, the file of the server's machine's `~/.config/pi` (the worker reads it directly);
`machineGlobal`, the same folder's on the hands' machine through the request's environment, only when the hands are
another machine (on This device it is the server's file, which `serverGlobal` alone decides); `workingFolder`, from `/`
down to the working folder, each folder's file. A folder's file is the first that reads of pi's names, in pi's order:
`AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` (a `CLAUDE.md` where no `AGENTS.md` is). The
text is pi's own: the line "Project-specific instructions and guidelines:", then each file as `<project_instructions
path="…">…</project_instructions>`, globals first, nearest last, no size limit; a folder reached twice is read once. The
heading section holds the heading line; with no file for the conversation it is left out too, so nothing about
AGENTS.md is sent, as pi does. The part has a section for every file the loads know at any place (`AgentsLoads.keys`, merged in prompt order: a
read with every switch on, as the warming read is, gives a place's files anew, one with fewer adds what it found), and
is given again when that set changes; a conversation's request renders the sections of its own files and leaves the
others out. The part is ready once the places' files are read, so a session's first request has a section for each of
its files.
At every place, the AGENTS.md files' Settings part also shows, in one row under the switches (`TextRow` with
`whole`), the files an agent there gets, one full path a line (as the prompt names them), in prompt order, each path
whole: in a session, its main conversation's agent, where it works now (its run's place while it runs), under
"This session's agent gets:"; at a project or Global, a new session's, where new sessions there start (the nearest
Session defaults' location, else This device's home), under "New sessions here get:". One line under the switches
instead for "Reading…", "The AGENTS.md files could not be read." (the machine can't be reached), "No AGENTS.md files
apply here." (none found, or every one's switch off), "A nearer AGENTS.md files setting applies here." (the thing in
effect at the place, as the reader sees it, is another: the place's things of the kind, the last let in on and not
disabled there), "The AGENTS.md files on this machine can't be shown." (the machine isn't given to the reader there),
"This session works on no machine.". The list comes from the server, never the worker (completion and UI data never
wait on a session's worker): the page holds the prompt plugin's `AgentsFilesList { workspace, machine, folder }`
(`pi.prompt.agents-files-list`, not in the prompt plugin's contract; `folder` `""` for the machine's home), admitted by the machine rule (a
person with Use on the machine at `workspace`; agents not), with the machine's kind as its admission. It answers
(version 2) `status` (`reading`, `failed`: no rows, `found`) and `files`, a list of every file any switch could give,
each with its place in prompt order, its full path, its switch and which candidates are one file (a folder reached
twice: the machine's global folder again by the walk, or through a link); the page keeps those the shown thing's
switches turn on, then the first of each file, as the prompt reads them. Behind it one server-local object per location
(`AgentsFilesAt { machine, kind, folder }`) serves every holder: it reaches the machine through the keeper
(`MachineConnections`) and the server's own machine directly, watches the candidates (each of pi's five names in the
global folders and every folder from `/` down) before it looks, looks again at each watcher report and each change of
the keeper's machines, watches anew when the keeper gave a new host (a dropped connection), and lingers a minute after
its last holder. It never reads a file: a folder's file is the first of the names that is a file (a link followed),
counted when its size is above zero; it differs from the prompt's read only for a file that can't be read and one
holding only a byte-order mark, both listed. Only an absence (not found, no folder, no permission) means no file: any
other failure (a lost connection) shows the list as "could not be read", never as fewer files. Nothing is stored, and holding it wakes no worker (things-decisions 247).
Skills' two switches (`user`, `project`) are given by their Read tick, as AGENTS.md files' are: people see them in the
kind's Settings part (a note and the switches, each turn saved at once with Edit; no views), and the nearest one an
agent holds gives one untagged section, `skills`, listing the skills found where the request's conversation works that
its switches turn on, less those whose file says `disable-model-invocation: true`; with none it is left out, as pi
sends nothing. The text is pi's (`formatSkillsForPrompt` with the read tool): "The following skills provide specialized
instructions for specific tasks.", "Use the read tool to load a skill's file when the task matches its description.",
the line on relative paths, then `<available_skills>` with each skill's `name`, `description` and `location` (its
`SKILL.md`'s full path); the agent loads a skill with `read`, no tool of its own. Skills come only from the machine the
conversation works on (never the server's, unless that is the machine): user skills from `~/.config/pi/skills` and
`~/.agents/skills` there; project skills from the working folder's `.pi/skills`, and `.agents/skills` in the working
folder and each folder above it up to the git root (the nearest folder holding `.git`), else up to `/` (the home's
`.agents/skills` counting as the user's only); in pi's order, project ones first. The server lists every one, also
several of one name; whoever holds the list applies the switches first, then keeps the first of each name, a later one
left out, its name taken by the kept one's file (`offered.ts`): so with the project switch off a user skill of a
project skill's name is offered. In each folder pi's discovery: a folder holding a `SKILL.md`
is a skill (nothing below it looked at); others are looked into, entries starting with `.` and `node_modules` skipped,
links followed; a loose `.md` file counts right in a `.pi` skills folder and below the top of an `.agents` one. The
frontmatter gives `name` (else the folder's name), `description` (a `SKILL.md` without one is left out, saying so) and
`disable-model-invocation`. Not read: pi's `~/.pi/agent/skills`, settings' paths, packages, ignore files; no trust is
asked. The list comes from the server (things-decisions 248): the worker holds the prompt plugin's `SkillsList {
workspace, machine, folder }` (`pi.prompt.skills-list`, not in `/v1`; `folder` `""` for the machine's home) for each
place a conversation works at now (`OpenHarness.locations`), as the session's agents, in the part's effect context. It
is admitted by the machine rule (a person with Use, a session's agents with Work on the machine at `workspace`), with
the machine's kind as its admission (version 2): `status` (`reading`, `failed`: no rows, `found`), `skills` a list of
each skill (its place in the order found, name, description, full path, source `user` or `project`,
`disableModelInvocation`) and `skipped` a list of each `SKILL.md` left out for having no description (place, path,
source); a skill's change sends that row. Behind it one server-local `SkillsAt { machine, kind, folder }`
per location serves every holder, as `AgentsFilesAt` does: the machine reached through the keeper, its skills folders
watched whole (where the machine can) before a look, with each folder's `.git` from the working folder up (one made or
removed moves the git root) and the targets of the links a look followed, a look again at each report (and at a
keeper's change only when the location's machine was reached anew or its last look failed: another machine's status
says nothing about this one), lingering a minute after its last holder; only an absence means nothing there; each look
is counted (`pi.prompt.location-looks`). The part is ready once each
place's list had its first look. At every place the skills' Settings part lists under the switches the skills an agent
there gets, as the AGENTS.md files' part does (in a session its main conversation's agent, "This session's agent
gets:"; at a project or Global a new session's, "New sessions here get:"; the same one-line states): one row per skill,
its name, description and file (one the agent gets only when mentioned says so), then "Left out:" with each file left
out and why (no description, a name taken, a name too long for a mention to take). A mention type `pi.prompt.skill`
(subject `{ name }`) names a skill in a message: the composer's `@` lists, in its own place only, the skills where that
place's agent works (in a session where the composer's conversation works; before one, on the start screen, where the
scope says: its location, `null` This device's home, none the nearest Session defaults' location, else This device's
home), from `SkillsList` held as the person and kept by the switches of the skills thing in effect there, those kept
from the model's list too (never one whose name no mention takes), ranked by name and by a description's words (one
score's in the order found); a list or a switch that can't be read ends the search saying why. The session's worker expands it as the agents
to pi's skill block (`<skill name="…" location="…">`, "References are relative to <folder>.", the file's text without
its frontmatter, `</skill>`), read through the environment the conversation's tools get; the name is looked up in what
the skills thing the agents hold offers there (its switches, one per name: the skill `@` offered); a name not offered
there (no skills thing held too) is unavailable, saying so. Prompt templates' two switches (`user`, `project`) are given by their Read tick, as skills'
are, and turned in their Settings part the same way; a template is a person's to pick, so no section reaches the
agents' prompt. Templates come only from the machine the conversation works on: user templates from `~/.config/pi/prompts`
there, project templates from the working folder's `.pi/prompts`; in each only the folder's direct `.md` files (pi's
rule), links followed; the name is the file's less `.md`, the frontmatter gives `description` (else the body's first
non-empty line, cut to 60 characters with `...`, as pi) and `argument-hint`, read by the frontmatter reader skills share
(`frontmatter.ts`). Project ones come first; a name clash is settled after the switches, as for skills (the
project's kept, the user's left out naming its file; with the project switch off the user's is offered). pi's `~/.pi/agent/prompts`, settings' paths and packages are not read. The list comes from the server
as the skills' does: `TemplatesList { workspace, machine, folder }` (`pi.prompt.templates-list`, not in `/v1`), admitted
by the machine rule for people (Use) and a session's agents (Work), version 2: `status` as the skills' and `templates`
a list of each template (its place, name, description, argument hint when given, full path, source), several of one
name too; never a template's text, which is read from its file when a send fills it in. A name `/` can't type (a
space in it, or none: `review all.md`) is never offered, and Settings lists it under "Left out:".
Behind it one server-local `TemplatesAt { machine, kind, folder }` per location, following it as `SkillsAt` does, the
two folders watched (their entries, not below), and the files their links reach. The session's worker holds no list of templates; a send holds the
one it needs (below). At
every place the templates' Settings part lists under the switches the templates offered there ("This session offers:"
in a session, "New sessions here offer:" at a project or Global; the skills' one-line states): one row per template,
its name, description, argument hint and file, then "Left out:". On the page templates are no chips: a `/` typed at the
very start of a message (`{ character: "/", position: "start" }`, a plain completion of the composer's parts, above;
a `/` after text or a leading space offers nothing) lists the templates an agent of the composer gets, where the
skills' `@` looks (`template-completion.tsx`: its own place, the start screen's new session's location before a
session; from `TemplatesList`, kept by the switches of the templates thing in effect, none in effect: none), ranked as
skills are, each its name, hinted by its argument hint and description; a pick inserts `/review ` as plain text, the
caret after it, and the arguments are typed after it. At a send whose said text starts with `/` at its first character, the session's worker fills a
template in as the agents (`template-fill.ts`, the slash rewrite of section 6, "Mentions"), as pi's
`expandPromptTemplate`: `/name` and the arguments after it. The templates thing in effect (the nearest the agents
hold; none, or none they may read: no templates) and its switches decide. The worker holds the `TemplatesList` of the
location the conversation's tools work at for that send only (its first look awaited, released when the send's call
settles; the page's menu has usually warmed the server's look) and looks the name up in what the switches offer (one
per name, after them). The file is read through the conversation's tools' environment at every send (a change on disk reaches the
next one) and its body filled in by pi's argument rules (`template-args.ts`), replacing the whole text; the model, the
transcript and a session named from its first message take the filled text. Beyond pi, the
arguments no placeholder uses (`$N`, `${N:-…}`, `$@`, `$ARGUMENTS`, `${@:N}`, `${@:N:L}` use theirs) follow on a line
of their own, in the order typed, joined by spaces, where pi drops them; and a chip in the arguments is its `@label`
words inside one argument, never split or read for quotes, and moves with its argument to where it first lands (a
later copy is plain text), or into that line: it stays a stored mention, expanded as usual, exactly once. No template
of the name, no machine for the tools, no Work there, or a file that can't be read: the text is sent as typed, as pi
sends a name it doesn't know. Coding tools, subagents, AGENTS.md files, skills and prompt templates `override`; instructions add up. Which
coding tools are on is the coding tools thing's state (`disabled`, the tool names switched off; absent: on),
switched with Edit (people at Editor, agents at Admin): a tool Durable adds later is on until someone switches it off.
The kind knows its tools' names (`CODING_TOOLS`, pinned to Durable's by a test) and has no view: its Settings part shows
one switch per tool, switching it at once for an Edit holder, read only without Edit or from above, and opening one
shows its Settings face; its make form ("Override here") starts from the switches of the one it overrides
(`MakeProps.overrides`), so a place turning one more tool off keeps those above off.

Each built-in kind or workspace kind with an input to ask has its own make form (`Make`, given `MakeProps`, section 5),
drawn by the add sheet as rows under the frame's name and over its one Make (a new session has none: it starts on
the coding app's start screen at the place, `MakeElsewhere`, which sends the model it shows, never leaving it to the
server's nearest defaults, which may be ones the person can't read; and its privacy by the rule "never shared against
any Defaults": `shared: false` when the nearest defaults the person reads keep sessions Private, else no `shared` at
all, so the server takes the real nearest defaults' (the page never sends `shared: true`: defaults it can't read, a
refused or failed read, or defaults changed before the make never turn a session shared); a place it can't reach, one
whose `makes` lacks the session kind, or failed defaults refuse at once and say why under Where; its first message
names it, section 9 "A session's name"): a project's (`ProjectMake`: the Folder row, the
folder picker `LocationPicker` for the machine and the folder, "Choose" until one is picked, the model rows prefilled
from the nearest defaults the person reads, Private; missing a
folder until one is picked), the session defaults' (`DefaultsMake`: the Settings
part's rows, No model in the model's list, from the thing it overrides, else the nearest defaults, else the first
ones), a model provider's (its sign-in as rows, in the order the flow sends its steps, numbered as they come; missing
until the sign-in is done), coding tools' (its switches under the Settings note), AGENTS.md files' (`AgentsFilesMake`:
its switches under the note, from the thing it overrides, else all on). Document and Instructions have none: made at
once, the document opens its view, the instructions their Settings face with the editor open.

### Tool cards

A tool call shows in the transcript as a step of its run's line, as a step of the steps view, and with what it made
for the reader as a result; its card says how. The registry (`ToolCards`, `toolCard`), the types below and the generic
card are the transcript plugin's; each tool's card is its own plugin's. Without a card of its own a call gets the
generic card (the tool's name and its first short string argument, that in the code typeface; input: its arguments as
JSON; output: its text), also when the plugin is missing. A result whose call lies outside the loaded window gets the generic card too, never its tool's card (which
would get no arguments), and counts in the activity row's generic words, until a page brings the call. A plugin gives
its tools cards from its page facet:

```tsx
// rc-tally/web.tsx (the tally recipe): ADD_TOOL = agentTool(TallyKind.name, "add"), the installed name calls carry
toolCard(self, ADD_TOOL, {
  describe: (call) => ({ kind: "edit", verb: messages.message("cardCounted"),
    object: call.args.kind === "object" ? String(call.args.value.tally) : undefined }),
  summary: (count) => ({ message: messages.message("cardCountedTimes", count), count }),   // "Counted 3 times"
  hasResult: (call) => (call.status === "done" ? "after" : false),
  result: ({ call }) => <p>{call.output}</p>,
});
```

```ts
type CallStatus = "pending" | "running" | "parked" | "done" | "error" | "interrupted" | "cancelled";
/** A call's arguments: whole, or only a cut text (a settled script keeps its nested calls' arguments cut). */
type CardArgs = { kind: "object"; value: JsonObject } | { kind: "cut"; text: string };
/** What describe, running and failure get, for a call and for a script's nested call alike. */
type CardCall = {
  name: string; args: CardArgs; status: CallStatus;
  session: SessionId;                   // the session's id: `useThing(Kind, call.session, thing, read)` in a card
  subject?: JsonObject | null;          // a settled script's call: what it acted on, its tool's subject() (write:
};                                      // { path }), over args (the request); null: its list kept none

type ToolCall = CardCall & {
  toolCall: string;                     // the model's tool call id (pi-ai's)
  parked?: true;                        // its slot sleeps: a hook's `sleep`, a durable wait
  output: string;                       // running output, then the result's text: the tool's own, without the
                                        // diagnostics Durable appends for the model (they are `diagnostics`)
  details?: JsonValue;                  // live details(), then the result's
  images: readonly ShownImage[];
  diagnostics: readonly ToolDiagnostic[];
  calls?: readonly NestedCall[];        // a script's nested calls
  durationMs?: number;
};
type NestedCall = CardCall & {
  toolCall: string; depth: number; output?: string; error?: string; durationMs?: number;
  details?: JsonValue;                  // live details() while its script runs; a settled script keeps none
};

// kind: its icon; object: a command or a search in the code typeface, else words; extra: quiet, after a middle dot
type Label = {
  kind: "command" | "search" | "read" | "edit" | "script" | "agent" | "file" | "tool";
  verb: MessageData; object?: string; extra?: MessageData;
};
type StepCode = { code: string; language?: string };                 // `bash`, `javascript`, `json`: colored

type ToolCard = {
  describe?(call: CardCall): Label;                                 // "Ran npm test"
  running?(call: CardCall): Label;                                  // "Running npm test"
  description?(call: ToolCall): MessageData | string | undefined;  // its step's second line: what came of it (a
                                                                    // string as it is, a message translated)
  failure?(call: ToolCall): MessageData | undefined;                // a short word: "exit 1"
  file?(call: ToolCall): string | undefined;                        // the file it acted on, as the tool was given it
                                                                    // (a read's, an edit's): its step's chip; its
                                                                    // images that file's
  summary?(count: number): { message: MessageData; count: number }; // "Wrote 2 notes"
  hasResult?(call: ToolCall): "after" | "inline" | false;
  result?: ComponentType<{ call: ToolCall; inline: boolean }>;
  input?(call: ToolCall): StepCode | null;                          // its step's input; null: none to show (not asked
                                                                    // for cut arguments: their text shows)
  outputLanguage?(call: ToolCall): string | undefined;              // the language its text output is in (a read's:
                                                                    // its file's), colored; never a failure's error
  detail?: ComponentType<{ call: ToolCall }>;                       // its step's part in place of the output; also a
                                                                    // script's call's (whole arguments, no callDetail):
                                                                    // no diagnostics, its error as its output
  callDetail?: ComponentType<{ call: NestedCall }>;                 // a script's call's part in place of its output
  standalone?: true;                                                // its calls are rows of their own
  arrived?(call: ArrivedCall, at: { side: SessionSide | undefined }): void;
};
// A call that ended while its transcript was shown: its arguments, its last details as seen.
type ArrivedCall = { name: string; session: SessionId; args: JsonObject; details: JsonValue | undefined };
```

- **Where the fields come from:** live, from Durable's slots (`pending`, `running`, `sleeping` and `waiting` →
  `parked`, `done`) with their running output and `details()`; settled, from the result entry (its text without the
  diagnostics Durable appends to it, `details`, images, diagnostics, the time it ran; a model result stores no
  `structuredOutput`) and, for a script, its `details.calls` (cut
  arguments, ok, error or cancelled). A field the producer didn't keep stays absent.
- **States:** a parked call shows as parked. `interrupted` (a restart cut it, not run again) counts as an error. A
  settled call's state is its result's: its last diagnostic's code (`interrupted`; `aborted` and `abandoned` as
  `cancelled`), else its error flag; a call with neither result nor slot is `pending` while its run goes on and
  `interrupted` after.
- **A turn's calls are one row:** consecutive calls with no text between them show as one activity row (a run's line,
  Max's Ticker spec) with each tool's `summary` for its calls in the order the tools came ("Ran 4 commands, edited 2
  files"; a summary message without parameters is given the count as its one), a tool without a summary by its name
  and count ("used web_fetch 3 times"). Its steps are never rows of the transcript: pressed, the line shows the run in
  the steps view.
- **The steps view** (`StepsPane`, the transcript plugin's own side entry of `SessionParts`): one run on a timeline,
  each step its words (`running` while it runs, else `describe`), its title line ending, never cut, with how it failed
  (its card's `failure` word, "exit 1", else Failed or Interrupted, as a step row says it) and, once it ran, how long it
  took ("exit 1 · 2.3s"), and its `description` (left out: why it failed, else the first line of the card's `input`),
  opening to its `input` (left out: the arguments as JSON) and its output (its text, in the card's `outputLanguage`
  when it gives one, or for a failure without text its error diagnostics' words; `detail` in its place where the card
  has one; an image result as its images), as code with a copy button, its lines
  wrapped where too long from 48rem of the viewport, whole below it (a long one scrolls sideways inside the block: wrapped
  code is unreadable on a phone), the first 12 of longer code until Show more, code
  in a language colored where it shows (`CodeText`; a failure's error and a command's output plain); under them
  Durable's warnings ("Output truncated…") and a read cut short ("Showing lines 1-2000 of 5000", an info note coded
  `truncated`, its hint to the model left out), each a quiet line, its other info notes left out. A step whose card
  names its `file` opens with the file's chip first, once the conversation's path reader found it (`PathChip`, the
  steps view reading paths as the transcript does). A picture (a result's, a message's) opens the transcript's viewer
  (Elanor's `ImageViewer`) as a sheet, Back closing it, stepping through all of that result's or message's pictures: a
  quick look, whatever the picture. A result's pictures that are its card's `file` (a read of a picture) save under the
  file's name and offer Open in tab, which closes the viewer, then opens the file where its chip opens it (the File
  pane's pending tab); a picture with no file (a message's, an MCP tool's screenshot, code mode's `image()`) has no tab
  to open. Its piece names the conversation, the run by its first step's id and the step
  opened; a press on the line opens it at the step in front, at its end from the newest step or the summary, and the
  line keeps its pressed look while its own area's view shows its run (`SessionSide.area`: two areas showing different
  runs each press only their own line). Where a session shows without an area (its own view) the
  line only turns.
- **Results** (Max's Transcript spec, "Result"): a call whose card's `hasResult` says `after` shows its `result` after
  its turn's answer (once the turn is over), the turn's results one below the other under a quiet heading in their
  cards' summary words, as a run's line words its calls ("Wrote 2 files"; "Wrote 2 files, made 1 chart"); `inline`
  right after the call, the run's line split around it, no heading. A card with a `result` and no `hasResult` is
  `after`. Never inside the run's line. A settled script's calls show theirs too, at the script's place in the turn's
  results, in its calls' order, counted under their own tools in the heading: each call whose tool's card has a
  `result` and whose `hasResult`, given the call as a call of the run, says anything but `false` (in place counts as
  after: a script's call has no place of its own in the list; a `standalone` tool's calls are rows of their own
  already). A card names what such a call acted on from its `subject` (Durable's `subject()`, from the call's recorded
  final arguments: `write` and `edit` keep `{ path }`), never from its listed arguments, which are the script's
  request, perhaps cut; a script stored without subjects lists none (`null`), and its writes show no file. The
  write tool's result is its file's chip (`PathChip`, below) over the file shown in place when a viewer shows it
  (`FilePreview`), only for a write that is done (one that failed, never ran or has no result, as a stopped answer's,
  stays a step), whatever its script did; its words name a script's write by its subject's path ("Wrote from-script.txt").
- **Code mode's card** (the transcript plugin's): "Ran a script" ("Running a script" while it runs), summary "Ran 2
  scripts", its description why it failed (the first line of code mode's error) for a failed script, else its first line
  when it is a comment; its input the script (JavaScript); its detail the calls under their count and failures ("4
  calls, 1 failed"), each a step of its own on one line: its own tool's card's icon and words (the generic words for a
  tool without one) and at the line's end, never cut, a failure's or a stop's word and the time it took ("Read
  secrets.json · Failed"). A call opens to what a call of the run shows: its card's `description` (in the opened part,
  so its line stays one line; not when it failed), its `input`, `callDetail` in place of its output
  (nothing after it), else while its arguments are whole its `detail` (a command's terminal, a write's content, an
  edit's changes), else its error or output (arguments kept only cut show as their text). A waiting call says it waits,
  whatever draws it; Durable keeps a call's output only while the call runs, so a call over without one says it isn't
  kept, under its `detail` or the output part (never under a `callDetail`). A script's command that exited nonzero is
  named by its code from the error code mode keeps ("exit 42"). Then the script's output, without the header code mode
  writes for the model ("Script completed", the wall time, "Output:"), and its images.
- **Built-in cards:** code mode's; read, write, edit and bash come with their tools' plugin (`plugins/tools`,
  `coding-cards.tsx`): their words by verb and file name ("Read build.mjs", "Ran npm test"), a file tool's failure in
  its words with the path it named ("No such file: server/secrets.json"); bash's step one terminal block (`$ command`
  once, the output's last 10 lines as written until "Show all N lines", why it failed when its exit code doesn't say it,
  a spilled output's file in a quiet line; its word "exit 1", "timed out" or "aborted"); edit's step its Changes (once
  done Durable's `details.diff`, else the replacements it asked for, read as Durable's edit reads its arguments),
  write's its Content in the file's language, never the tool's sentence of success; a read's output in its file's
  language (`outputLanguage`); a diff's added and removed lines marked, their code colored in the file's language, each
  side of the file (the old, the new) tokenized apart; a closed block draws only the lines it shows; a written file's
  link and preview as the result after the answer. Each step's file is its card's `file` (read, write, edit). Inside
  the session's file links (`FileLinks`, the files plugin's): a Durable diff's line numbers open the edited file at that
  line as it is now (an old number moved by the lines added and removed before it), and plain code (a command's output,
  an error) links the paths it names at a line as compilers, test runners, stack traces and `grep -n` write them
  (`src/app.ts:12:5`, `src/app.ts(12,5)`), each once its machine says it names a file. The terminal tools' come with the terminals plugin and subagent (the
  subagents plugin's: its words by action, the subagent's name opening its transcript).
- **`standalone`:** a call people should see without opening anything. A script's call of such a tool is also a row of
  its own right after the script's (the script's activity row ends there), drawn by its card's `callDetail` (its words
  without one): while the script runs from its live nested slot, settled from the script's `details.calls` (cut
  arguments, no details), both keyed `n:<call id>` so the list keeps the row. A top-level call of one is a card row of
  its own outside its turn's activity row.
- **`arrived`:** called once for each call of the tool, top-level or a script's, that ends without error in a
  top-level call the transcript saw running (its slot not done yet): a top-level call ends with its result entry (its
  details); a script's call when it first shows ended (its summary), or, when it never showed (a script's calls take
  milliseconds and the live slices keep a frame's newest state only), with its line in the script's result (its
  arguments the cut text, its details the last seen, if any). What had ended when the transcript came is never told:
  a top-level call already over, and the calls of a script running then that had ended by then, so a reload tells
  nothing. `side` is the session area around the transcript.
  What it keeps is bounded by the calls running.
- **The agents' `open`** (the harness's card, `plugins/harness/open-card.tsx`): an item card, Elanor's `FileCard`
  (as the File pane's): the kind's icon, "Release checklist" (its press opens it), "shown", **Open**; a script's several
  shown things a list of such cards, one row each. The thing named by the reader's own `Locate` where it lives
  (`ThingPlace`), where that lets them in; else from the session where its `Locate` does (a guest of the session sees a
  thing coming down to it, though they have no role where it lives); a hidden row never counts (what a Hide holder
  would get were it shown); the session's area places a thing so too (section 20). Open and the name's link go to it
  where it was located; a reader not let in sees "Showed
  something", "Not available" and no Open. Open opens it in the session area
  (`useSessionSide().open(thing)`, focused), else through the view host. `standalone`, no `arrived`: the thing opens
  without the focus in every session area showing the session when the agents show it (`ShownThings`' event, section
  6, "Looking around"), whichever conversation it shows; whoever comes later gets the card.
- **One card per tool name;** the first in plugin order wins, a second is reported.

### Mentions on the page

A mention type's page side (`mentionType(self, Type, page)`, `MentionTypes`, the mentions plugin's; section 6,
"Mentions"): what the composer's `@` and cmd+K find, how a chip of it looks, where a click goes, and
which path an answer wrote names one of its subjects.

```ts
// MentionTypePage<R>
{ title: MessageData;                                  // its group's heading
  icon: ComponentType;
  source?: ComponentType<SourceProps<R>>;              // none: never suggested
  chip?: ComponentType<ChipProps<R>>;                  // none: the generic chip (icon, label, `describe` in the tooltip)
  open?: (subject: R, label: string, where: MentionWhere) => OpenAt | undefined;  // { kind: "target", target, face? } | { kind: "side", show }
  look?: MentionLook<R>;                               // a quick look a press shows instead (a picture file's); none: open
  describe?: (subject: R) => MessageData;              // what a screen reader says it is; none: the title
  dragText?: (subject: R, label: string) => string;    // a sent chip dragged out, for other targets; none: its address, else @label
  dragFile?: (subject: R, label: string, from: WorkspaceId) => DragFile | undefined;  // the file it is, in the apps
  scope?: (subject: R, label: string, where: MentionWhere) => MentionScope | undefined;  // the place a chip adds
  pathReader?: ComponentType<PathReaderProps<R>> }     // reads answers' paths; none: the type takes no path
// SourceProps<R>: { query, where, scope, base, purpose: "insert" | "open", report(found: { query, items, done }) }
//                 scope: the place this rendering looks in (MentionScope); base: it is the composer's own
// SourceItem<R>:  { key, subject, label, hint?, icon?, score, continueWith?, typed? }   // score on rankLabel's scale;
//                 continueWith: Tab, or a press on its row's arrow, replaces the query with it, the list kept open,
//                 no chip (a folder gone into); Enter or a press on the row inserts its chip;
//                 typed: the text naming it where that is not its label (a path typed `../x/`, said in full)
// Found<R>:       { query, items, done, step?, error? }   // step: a path's step, its group shown longer (12, 6 on a
//                 phone); error: why a search failed, said instead of "Nothing found" (useMentionSearch's on a refusal)
// MentionLook<R>: { shows(subject, label): boolean, component: ComponentType<LookProps<R>> }
// LookProps<R>:   { subject, label, where, origin, open, ended(how: "closed" | "failed") }   // open: where the chip
//                 opens otherwise (the look's Open in tab), undefined where nothing; failed: the chip then opens so
// ChipProps<R>:   { subject, label, where, place: "composer" | "transcript", outcome?, WithTooltip }
//                 WithTooltip: the list's one tooltip, ChipTooltipProps { render, tooltip, children? }
// PathReaderProps<R>: { where, report(read: PathRead<R> | undefined) }   // rendered once per shown conversation
// PathRead<R>:    (path) => Promise<PathSubject<R> | undefined>  // path as written, without `file://` or a line
//                 after it (`:12`, `#L12`); undefined: names nothing (stays words); a rejection: asked again later
// PathSubject<R>: { subject, label(written) }   // its chip's label from the words that wrote it (a folder's: a slash
//                 at its end, as a folder's mention is labelled, which says where a click on it goes)
```

- **Scopes: where a source looks.** The composer's completions look in places (`MentionScope`, `/v1`: `{ workspace,
  location? }`, `location` a machine and folder, `null` This device's home, left out what the workspace's own settings
  say: a session's location, else the nearest session defaults' there): its own place first (`where.workspace`, at the
  composer's `location` when its host gives one: the start composer's pill), then each place a chip adds, in the
  draft's order (`MentionTypePage.scope`: a workspace chip adds the workspace, a folder chip its folder), each once by
  workspace and location. The list renders each mention type's `source` once per place (`SourceProps.scope`, `base`
  for the composer's own) and shows an item two places found once, by its key (so a type keys items by what they
  name). It is the same in a running session and on the start screen before a session exists: "work in @webshop, look
  at @" lists webshop's models and files beside the composer's own. A chip naming another place moves nothing: the
  agent moves itself when asked. People and agents, thinking levels, workspaces and skills look only in the composer's
  own place (`base`).
- **A source is a component that reports per query,** never returns: one over a whole list (people, things here) holds
  it once (`useHeld`) and filters at each keystroke, no request, and reports nothing while the page's list loads (a
  moment), so its group takes its fixed place; one over a server search uses
  `useMentionSearch(props, search)`: `done: false` at once, the search after a 10 ms pause, its context cancelled when
  the query changes, the list closes or the source unmounts; a source reports at most 20.
- **The list** offers, for the current query, each source's items reported for it, never another query's: a report for
  another query (a late answer) or from a source no longer rendered (one a reload replaced) is dropped, and what a
  source no longer rendered reported leaves the list at once. A source is its key and the component rendered for it
  (`ListSource`), and lives as React's instance of it does: made anew with both while every render holds them (its group
  computed again: another language, a registry that changed elsewhere) it keeps what it told; once another component
  stands under its key, or the key is rendered no more (a conversation working elsewhere), it is gone for good, and one
  rendered under the key later starts with nothing, whatever the gone one still reports. The groups that stay keep the
  order shown. The list answers once every source reported for the query (keeping the last list, stale, until then),
  "Searching…" while one still searches and no list is there to keep, "Nothing found" once all are done. **A report of
  nothing found yet** (no item, `done: false`: what `useMentionSearch` reports at once, before the page paints, also
  when its `search` changes: a conversation working in another folder) **answers nothing:** what its source found before
  stays, stale (in its group after the `ShownGroup.found` items found for the query), until the source answers. A stale
  item is shown and never picked: only its source knows whether it matches what is typed now (a search's own syntax, a
  path's step, a place that changed). **Until an item is found for the query** the last list's groups stay as they are
  while a source still searches, stale whole (the list still answers the earlier query, `ShownList.asked`; its failures
  are the current query's alone): typing on never shrinks the list to the sources that answer at once, nor to
  "Searching…". In the composer that is Elanor's stale list, so Enter waits up to a second for the answer and picks its
  first item; `ReportedList.empty` says the query has nothing to show so far, on which a query holding a space closes
  its list instead. **From then on** a group shows what was found for the query first, by score, then label (`byRank`),
  then, in the room its limit leaves (5 per group, 3 on a phone), the stale items of its sources still searching, each a
  disabled row. A stale row keeps its look until its answer is 300 ms late, then fades. Groups in a fixed order: people
  and agents, things here (every kind opted in with `thingMention`, one group), then each other type in plugin order;
  the order shown is kept (the list is made from what the sources told and the list last shown, once per render: reports
  taken in one batch never order it by a list nobody saw), so a group arriving late for the query, or one that left the
  list and comes back, joins below the groups showing what was found (above those still stale) and never moves what
  Enter picks. Enter and Tab pick alike, but on an item that goes on (`continueWith`): Tab goes on, Enter inserts it.
- **Text becomes its chip:** a mention left as words becomes its chip once a space is typed right after them, and at a
  send while they are still the words at the open trigger, when exactly one mention item reported while the trigger
  was typed (for any query, late answers too) is named by them (its label, `@Leo`, its `typed` text, or a folder's
  either without its slash) and, at a space, no item goes on past it (`@Anna` stays words while "Anna Smith" is
  offered); at a space the chip and the space replace the words, the caret after them. Words typed in one go, past a
  space no list answered, stay words. A caret moved away leaves them words: Elanor's insert would move it back.
- **`rankLabel(query, label)`:** exact 100, prefix 80, every query word starting a word (`matchesWords`) 60 (only for a
  query with a letter or digit), substring 50, characters in order 1 to 20, else 0 (left out); folded; lengths in
  UTF-16 code units; a query holding a `/` (a path) matches only labels holding one. A server ranks on the same
  scale.
- **Things here** (`thingMention` on the page): a thing's hint is its kind's title and, for one coming down from above,
  the workspace it comes from ("Document · from Team"). A source's `purpose: "open"` (cmd+K) is not built yet
  ([ERNDL-1000 Going places from the command menu](https://linear.app/earendil/issue/ERNDL-1000)): the things source
  looks only where the composer is.
- **Where a click goes** (`OpenAt`): a target, opened through the view host (`useLinks().open`), or an entry of the
  session view's side pane at its piece of the address (`{ kind: "side", show }`, through `useSessionSide()`: a
  file opens in the File pane's pending tab, a folder's chip, its label ending in a slash, in the Files pane); where the session shows without a side pane (its own view) such a chip opens nothing.
  A type's `look` goes first where it `shows` for the mention: a press shows the quick look instead (a picture file's
  chip: the picture full screen, the files plugin's sheet, Back closing it), mounted by the transcript's chips beside
  its rows (`ChipsProvider`), so a row the list lets go takes no look with it; its Open in tab goes where `open` says,
  once the look closed. A look that can't show (the machine refused, the file gone, bytes no picture) ends `failed`
  and the chip opens as `open` says, where the reason shows. A chip with a look is a button also where `open` gives
  nothing (the session's own view).
- **Mentions on a drag** (`dragMentions`, `carriesMentions`, `droppedMentions`: the mentions plugin's page contract;
  `mentionPart`, `thingMentionType`: its shared one): a part a person drags something from puts mentions of it on the
  drag in `dragstart`, each a `MentionPart` as a send carries it (`mentionPart(type, subject, label)`, the subject typed
  by its type; a thing kind's type `thingMentionType(Kind)`, its subject `{ workspace, thing }`), at most
  `MENTIONS_MAX`, as the page's own type `application/x-pi-mentions+json` naming the page's origin, beside a text for
  every other target (a file's full path, a thing's address: a field, a terminal, another app); the drag copies, and a
  source may add types of its own. Each mention type on it is a type of its own too, so a target taking only some
  (a folder taking files) asks `carriesMentions(data, types)` while the drag is over it (only a drag's types can be
  read then; without `types`: any mention), and reads them at the drop (`droppedMentions`), keeping those it takes:
  none from another origin (another Pi's page, which Chromium shows a page's own type to) or that don't fit, each
  subject checked against its type's schema where it is used, as a draft's chips are. The Files pane's tree drags a
  file's or a folder's row as its `pi.files.file` mention, labelled by its name (a folder's ending in a slash); the
  coding rail drags a row's link as the row's mention (`RailModel.mentionOf`), labelled by its name, from the row's
  workspace, its text and `text/uri-list` the row's full address: a place's `WorkspaceMention`, a session's
  `SessionMention`, a thing's its kind's (`thingMentionType`) where the kind registered a page side (`MentionTypes`;
  else the link drags as a plain link); every
  sent chip in a transcript drags as its mention, its text the type's `dragText` (a file's full path), else the address
  a click on it opens, else `@<label>` (the composer's chips are Elanor's to drag); `AttachDrop` takes any mention into
  the composer (section 18, the transcript's extension points). A mention dragged out of a browser is its text there
  (Chromium's `DownloadURL` for a file's bytes is not built); in the apps a type's `dragFile` (a file's mention:
  `{ name, url }`, read in the workspace the drag started in, `DraggedMentions.from`) makes the drag carry the file
  itself, through the host bridge's `fileDrag` (`plugins/host-bridge/spec/README.md`).
- **Chips** (the transcript's): the type's `chip` or the generic one; in a sent message a chip with `open` is a button
  named by the said words, what it is and the warning ("@Leo, person"), taking at most three quarters of the message's
  width (a chip inside takes the button's). A chip's text, as copied and read aloud, is `@<label>` (the generic chip's
  `@` is there, not seen). The chips of one transcript or composer read the registry once and share one tooltip
  (`ChipProps.WithTooltip`). In the composer a chip's root sits right in Elanor's chip place, unwrapped, which bounds
  it. A mention of a type the page doesn't have, or whose subject its schema refuses, shows as its words and opens
  nothing; the composer checks a draft's subject the same way before a type's `describe`.
- **People and agents** (`PartyMention`): the session's own agent first as `pi` (the same handle in every language),
  then the people with a role there, with a name, from the session's people list (`usePeople`, held once per page);
  the chip Elanor's `Mention` (`@name`, its tooltip the name and "person" or "agent"); a person's chip opens their page.
  Backspace turns a mention's chip (of any type) back into its words, the list open on them (Max's chip spec: "a
  reference turns back into its text"); a paste or a quote is selected first.
- **Workspaces** (`WorkspaceMention`, section 6): a group of their own, the places the person has a role in (sessions
  and the composer's own place left out), labelled by their place names, hinted by their paths; a bare `@` lists them.
  The generic chip; a click opens the workspace; a chip's `scope` adds the workspace to where the composer's sources
  look, so on a start screen at Global "@webshop" lets the models and files sources look at webshop too.
- **Sessions** (`SessionMention`, the sessions plugin's, section 6): a group of their own, the named sessions below the
  place each scope names, the composer's own left out, newest first; the generic chip; a click opens the session.
- **`sentValue(entry)`:** an input entry's said text back as a composer value, each mention a chip again, by the stored
  places: the inverse of a send (for recalling a message:
  [ERNDL-1569 Recall or resend a sent message with its mentions](https://linear.app/earendil/issue/ERNDL-1569)).
- **An answer's mentions** (`transcript/answer-mentions.ts`, `answer-chips.tsx`): an answer stores no mentions, so the
  transcript reads the forms agents write by themselves, which the `mentions` prompt section asks for, and draws a
  chip only for what is known to be one, never a guess. `@` and a label, at a word's start and end (`@Anna Lee` before
  `@Anna`), or a code span holding a label (with or without its `@`): the mention of that label the conversation's
  inputs carry (the newest), else the session's person of that name (`PartyMention`). A path: a code span (`src/a.ts`,
  `src/a.ts:12`, `deploy.md`), a link's target (`[notes](docs/notes.md)`, `file:///…`), or a full, `~/` or `file://`
  path at a word's start in the text; it is read by the first type in plugin order with a `pathReader`, rendered once
  per shown conversation (what it holds to read is held once, never per path), its `read` asked once per path while
  it stays the reader, each chip following its own path's answer alone (`transcript/path-mentions.ts`). The files
  plugin's places a path where the conversation works (relative in its folder, `~/` in the machine's home) and asks
  `Files.info` as the reader: a path naming nothing, or on a machine the reader may not use, stays as written.
  Everything else stays as written. The answer is Elanor's Markdown with GitHub's HTML (`githubTags`; a picture, in
  HTML too, a link to it, never loaded): each of its parts that holds text reads its text
  as one run (the `@` names Elanor reads included, so a label goes on past them), a code span and a link's target their
  own (`transcript/answer-markdown.tsx`). The block still being written in a streaming answer shows its mentions as
  written until it settles (a mention still being typed at the text's very end shows with the next character: Elanor's
  Markdown holds it back); a part follows the known labels only when its text holds an `@`, and a code span always, so
  the people list arriving draws no other part again. `PathChip { path, label? }` (a token of the transcript's) draws
  a path the same way for what other plugins draw in a transcript (the write tool's result): the chip of what the
  path reader finds it names, a press opening it as an answer's does; its words (`label`, else the path) as plain text
  while it is read, where it names nothing and outside a transcript.
- **Testing a source or a type:** on page stand-ins (`/v1/testing/page`, testing.md "The page, stand-ins") the composer
  (`Composer`, `/v1/web/transcript`) runs in jsdom with the plugin's page facet and the lists its sources hold served by
  the test; text goes in by `insertText(field, text)` at the caret a click put in the field (`page.user.click(field)`
  first), a whole chunk at once as a browser's input method writes it (`user.keyboard` types a key at a time, and a
  list answering a prefix makes a chip at the next space); a pick is a click on the item. Keys in the list (Escape,
  arrows, Enter, Tab), IME and edits around chips are a browser case's (the stand-ins in `mentions/test/web.stand-ins.test.tsx`,
  the browser cases in `web.test.ts`).

---

## 19. Registries and extension points per host

The complete list. Each is a Chord registry on its host, and a facet contributes **one value per registry**: an array
when one facet brings several entries. The helpers (`thingPage`, `workspacePage`, `thingHarness`, `interfaceHeading`,
`toolCard`, `workspaceView`, `appView`, `personView`, `groupView`, `preferenceView`) may be called
several times in a facet; each collects its calls into the facet's one contribution. `thingServer`, `workspaceServer`
and `thingInterface` take the host instead and contribute each kind, workspace kind or interface from an object of its
own (`<name>.kind`, for the host's life), so a second plugin serving the same name fails to load (section 3); on the
other registries a duplicate entry is reported and the first in plugin order wins (Chord's order of its plugins, by
their folders' paths; no registration checks whose name it declares: section 2, "Names").
**New** marks a registry this rework adds; the last column says what happens to main's.

| Host | Registry or helper | What a plugin contributes | From main |
|---|---|---|---|
| server | `thingServer` (`pi.things.kinds`, `pi.things.kind-hooks`) | a kind's object for one caller, its data with the versions it binds, and its hooks | replaces `serveThing` |
| server | `workspaceServer` (`pi.things.workspace-kinds`, `pi.things.kind-hooks`) | a workspace kind's data and hooks (new) | |
| server | `thingInterface` (`pi.things.interfaces`) | an interface's owner: its history (new) | |
| server | `ThingCleanups` (`pi.things.thing-cleanups`) | the step of a plugin owning records bound to things (`ThingRecords`) once such a thing is deleted, keyed by owner: the things store's retirement runs each owner's after the kind's `deleted`, waiting for an owner's entry until its plugin contributes it (contributor: the secrets plugin; section 15) | |
| server | `PersonsRemoved` (`pi.things.persons-removed`) | a plugin's step for persons removed from the Pi, run by the things store's job after the commit that removed them: the step of every contributor there once at least one is, each looked up as it is called. With none (the sign-in plugin off) the job waits; a plugin contributing only after a removal ran gets no call for it (contributor: the sign-in plugin, ending their sign-ins; section 10). Apart from `ThingCleanups`: no stored row names whose step a removed person needs | replaces `SignOuts` |
| server | `VaultBackends` (`pi.secrets.backends`, the secrets plugin's) | a vault kind's key custody (`VaultBackend`: `provisionKey`, `loadKey`), by kind and plugin; `vaultBackendCases` (`/v1/testing`) checks one (section 15) | |
| server | an interface owner's domain registry, keyed by kind (`MachineHosts`, Auth's `CredentialFlows`, Providers' `ModelDefinitions`) | each implementing kind's native code for the owner (section 7) | replaces `MachineTypes`, `providers.catalogs` (`LoginCatalogs`) |
| server | `Preferences` | preferences (new) | |
| server | `serveSelections` (`pi.things.selections`) | the Selections a plugin's screens show, by name (section 14) (new) | |
| server | `serveThingReferences` (`pi.things.thing-references`) | a plugin's stored choices naming things (a location's machine, a model's login), counted for a move's report (section 8) (new) | |
| server | `Http` (`chord.http`) | HTTP routes and CSP (terminal attach, file transfers); a plugin's routes under `/x/<plugin>/` | kept |
| server | `MachineHosts` (`pi.environments.hosts`) | a machine kind's connector to a machine's host (`{ kind, connect }`, answering `{ host, close }`), read only by the keeper | kept, fed by each machine kind's connector |
| server | `MachineConnections` (`pi.environments.connections`) | the environments plugin's keeper alone (`MachineKeep`: a machine's kept host, its status), read through `reachMachine` by the backup's folder target, Files and Terminals, and through `machineStatus` by machine kinds (new) | |
| server | `BackupTargets` (`pi.backup.targets`, the backup plugin's) | a backup target type: its name, its settings' schema, how to open a target with them, and whether two settings name the same place (another place is another target, its sessions uploaded whole); the folder first (its choice stores the folder placed, so a link to it and the folder are one place), one Pi's alone (two Pis never share a backup folder: a folder is on a machine's own disk, and a Pi restored on a new machine backs up to its own); the first in plugin order wins a name (not in the backup plugin's contract yet: a `contract.server.ts` exports it with its first other contributor) | kept |
| server | `RestoreCarryOvers` (`pi.backup.restore-carry-overs`, the backup plugin's, `/v1/server/backup`) | what a plugin's first-start step set up, carried over a restore: its name, its stage (`browser`, `vault`, `sign-ins`, `machines`), its record's schema (checked once by the backup plugin; `restoreCarryOver` types both halves by it), `exported` (on the new Pi before the restore is staged, under its cancellation; a throw refuses the restore), `refreshed` (optional: read again once the pull is done, for a record the pull can make stale) `apply` (on the restored Pi after the restart, matching what was restored first; idempotent) and an optional `finish` (`CarryOverFinish`: a `checkpoint` with no secret, written for every finishing record once all applied, then `run` from it, again after a throw or a crash); the owner's browser sign-ins, then the secrets plugin's vault, then the sign-ins and logins, then the machines (section 15, "A restore's carry-over") (new) | |
| web | `MachineSettingsParts` (`pi.environments.machine-settings-parts`) | what other plugins add at the end of every machine's Settings part (`MachineSettingsExtras` draws them; the terminals plugin's running terminals) | new |
| server | `SignInProviders` (`pi.sign-in.providers`, the sign-in plugin's) | a sign-in provider: its name, title and routes under `/_p4/sign-in/<name>/` (new) | |
| server | `Authenticators` (`chord.http.authenticators`) | how a request is signed in; the sign-in plugin's reads its tokens | kept |
| server | `pi.server-commands`, `pi.link-opened`, `pi.worker-runners`, `WorkerRunnerWraps` | CLI commands and sockets, links opened, worker runners and their wraps; `p4 apply` and the owner's `pi.control.plugins` (section 21) call the base's one apply path | kept |
| server | `SignedOutPageScripts` (`pi.signed-out-page-scripts`) | plain script a page with no sign-in runs (`SignedOutPageScript`, run as section 10 says: the host bridge's tells the page's host) (new) | |
| server | `ForwardCarriers` (`pi.ports.carriers`, `/v1/server/ports`; its name and the plugin's, `pi.ports`, not final yet) | a machine kind's forward carrier, by kind (`{ kind, follow, read, open, setPublic, close }`: a machine's forwards, followed or read now, and whether it can forward; opening a port, one forward per port, making one public or private, closing it), read by the ports plugin; the Radius plugin contributes This device's and the Radius machine's; a kind contributed twice is reported, the first in plugin order kept; a machine kind with none (an SSH host) can't forward | |
| server | `RadiusAccess` (`pi.radius.access`, `/v1/server/radius`, version 2) | the owner's sign-in to Radius for server code (`RadiusAccessValue`: gateway, the verified principal, organization, a fresh bearer of its Radius account, never another principal's), served and contributed by the Radius plugin (`pi.radius`, section 15; a real-Radius test leaves it out and loads `test/plugins/radius-access`, which serves it in its place); the first contribution by plugin name | |
| server, page | `Translations` | the plugin's messages in every language | kept |
| page | `thingPage` (views, settings, status, make), `personView`, `groupView` | a kind's views and parts; views of persons and groups (the things plugin's `pi.things.person` and `pi.things.group`, section 10) | replace `ThingParts`, `Views` |
| page | `thingPage(self, Kind, parts?)` without parts | a kind registered on the page with its data and version chain, no look (new) | |
| page | `workspacePage` (`pi.things.workspace-pages`) | a workspace kind's title, icon, make step, its fixed things' line (`fixedLine`), how its "+ New" lists configuration kinds (`configuration`) and views (new) | |
| page | `moveOption` (`pi.things.move-options`) | a workspace kind's plugin's line in a move's dialog: an offer, on or off at first, run after the move (section 8) (new) | |
| page | `interfaceHeading` (`pi.things.interface-headings`) | an interface group's heading in the add dialog (the owner's only) (new) | |
| page | `workspaceView` | all-workspace views, on every workspace of every workspace kind, or with `kinds` on those workspace kinds only: `{ id, title, component, read?, kinds?, route?, nests?, area? }` (`read` required where the component reads members: the view's read set comes from `read` alone) (new) | |
| page | `appView` (`pi.things.apps`, `Apps`) | apps: `{ id, title, icon, component, route?, settingsPiece?, listed?, frame? }`, every one global (`listed: false`: no Switch app, corner button, tile or Opens with offers it), one per id (a second of an id is reported, the first in plugin order keeps it); which one draws is the address's (section 21) (new) | |
| page | `Recommended` (`pi.things.recommended`) | what "+ New" puts first at a place: `self.contribute(Recommended, [{ place: Project, app?: CodingApp, kinds: [SessionWorkspace, DocumentKind] }, …])`, an array per facet, keyed by the place's workspace kind and, optionally, the app drawing the page (no `app`: in every app, and where no app draws); composed by place kind in plugin order (`RecommendedByPlace`); "+ New" reads it with `recommendedAt` (entries in plugin order, each kind once at its first place, filtered by `makes`); anyone contributes, the place's kind, the app and third parties alike. The built-ins: the coding plugin (Pi in the coding app: Session, Project; a project, in any app: Session, Document; a session, in any app: Document) (new) | |
| page | `pluginTitle` | the plugin's heading in the add dialog, keyed by its declared name (`{ plugin: <maker>.name, title, icon }`) and by its folder (the Plugins page's rows: `PluginTitles`' `byName` and `byPath`) | replaces `PluginTitles` |
| page | `pageHold` (`pi.things.page-holds`) | a component the chrome's frame renders for the page's life, outside every view, holding through `useHeld` (section 21, "The chrome") (new) | |
| page | `preferenceView` | a row each in the person's own modal route's Preferences section, by `group`, with its `description`, the contribution drawing the row's control (new) | replaces `MeSections` |
| page | `preferenceSection` (`PreferenceSections`, the preferences plugin's) | a section of its own in the person's own modal route, under "Your preferences": `{ name, title, icon, component }`, one per name (a second of a name is reported, the first in plugin order keeps it), its name its piece of the address (section 16) (new) | |
| page | `modalRouteView` (`pi.things.modal-routes`, `ModalRoutes`, `/v1/web/kit`) | modal routes: `{ id, component, route? }`, one per id (a second of an id is reported, the first in plugin order keeps it); which one draws is the address's `?modal=` (section 21, "Modal routes") (new) | |
| page | `<plugin>Web.component` / `Components` *(reference)* | replaceable components (`Settings`, `AddThing`, `Invite`, `PaneLayout`, ...) | kept |
| page | `toolCard` (`ToolCards`, the transcript plugin's) | tools' transcript cards, one per tool name, the first in plugin order winning (new) | |
| page | `SessionParts` (`pi.transcript.session-parts`, the transcript plugin's) | what any plugin adds to a session view: header items and side entries, in plugin order, a `part` once (section 18) (new) | replaces the coding app's `CodingSessionParts` |
| page | `entryRenderer` (`EntryRenderers`, the transcript plugin's) and `composerPart` (`ComposerParts`, the transcript plugin's) | renderers keyed by entry kind; composer buttons and completions, by part name in plugin order (section 18) (new) | |
| page | `mentionType`, `thingMention` (`MentionTypes`, the mentions plugin's) | mention types' page sides by type name: source, chip, where a click goes, group (section 18, "Mentions on the page") (new) | |
| page | `HostKeepsSignIn` (`pi.chrome.host-keeps-sign-in`, the chrome's, `/v1/web/chrome`) | whether the page's host keeps its sign-in: the host bridge's `true` in an app or a framing shell; true once any contribution is (none: a browser tab), read by the chrome, which then offers no Sign out of the page (sections 10, 21) (new) | |
| page | `LinkBase` (`pi.link-base`, the base's, beside `pi.page-root` and `pi.page-connection`) | the link base a framing host gives: the host bridge's from the host's checked value, a test plugin's fixed one (`test/plugins/framing-host`); the first contribution that is not `null` (none: `null`), read by `useLinkHref` and by the base's link listener at each click (sections 18, 21) (new) | replaces the host bridge's own `pi.host-bridge.link-base` |
| page | `command` (`Commands`, `pi.command-declarations`, the base's, `/v1/web/kit`) | the page's commands, one per id, the first in plugin order kept and a second reported, a default key that doesn't parse reported (section 21, "Commands and keys") (new) | |
| page | `KeyRules` (`pi.key-rules`, the base's, `/v1/web/kit`) | the key changes in effect, the Pi's file's and the person's per command id: the first contribution, the commands plugin's; none: the declarations' defaults alone (section 21, "Commands and keys") (new) | |
| page | `CommandMenu` (`pi.command-menu`), `KeyLog` (`pi.key-log`) (the base's, `/v1/web/kit`) | the command menu a handler's `{ page }` opens in, and the key log told every press's decision: each the first contribution, the commands plugin's (new) | |
| worker | `thingHarness` (`pi.harness.parts`; `pi.harness.interface-parts` for an interface) | a kind's registration and harness part; an interface-wide part, one per plugin and interface, all applied (the harness gives it the holding's list at its slot `<interface>@<plugin>`: the things implementing the interface, of every kind, nearest last, at the binding selected for its interface version) | replaces `ThingHarnessParts`; the model providers' interface-wide part replaces `LoginProviders` (`providers.providers`) |
| worker | `ModelProviderCode` (`pi.providers.code`) | a model provider kind's request code, keyed by kind, loaded at its first request (new) | replaces `LoginProviders`' request code |
| worker | `thingTools` / `workspaceTools` (`pi.harness.kind-tools`, `KindTools`, keyed by the kind's name) | an acting kind's tools and the hooks guarding them, built from the session's objects, installed from the first applied holding on, never held (section 6); a second declaration for a kind is reported, the first in plugin order keeps it (new) | |
| worker | `HarnessPlugins` *(reference)* | extensions always installed, opened before resume, their tools installed as a part's (behind code mode unless `direct`; a tool made without `defineTool` is outside its type check; a tool name an earlier extension owns is left out and reported: section 6) (new) | |
| worker | `mentionExpander`, `thingMention` (`MentionExpanders`, the mentions plugin's) | mention types' worker sides by type name: `ids`, `available`, `expand`, run as the agents in a call scope of their own each, with the session's objects (section 6, "Mentions"; a thing's mention opens its thing for the call, nothing held) (new) | |
| worker | `SlashRewrites` (the mentions plugin's) | the one rewrite of a send whose said text starts with `/` (the prompt plugin's templates), run as the agents before the mentions expand (section 6, "Mentions") (new) | |
| worker | `MachineEnvs` (`pi.environments.envs`) | a machine kind's execution environment and programs, by kind, read by the machine interface's part (new) | replaces the machine part's check of a type by name |
| worker | `MachineProcesses` (`pi.environments.processes`) | the machine part's one starter: a program with plain pipes where an environment it gave runs, while its machine lets the agents work there (new) | |
| worker | `MachineFetches` (`pi.environments.fetches`) | the machine part's one fetcher: requests leaving from the machine where an environment it gave runs, while its machine lets the agents work there (new) | |
| worker | `HarnessSettings` (`pi.harness.settings`) | Durable's run settings for the session (`RunSettings`: compaction, retries, ...), fixed or a watchable; each top-level field from the first contribution in plugin order that sets it, a second reported (an object field is one field, never merged); a field none sets is p4's (`steeringMode` and `followUpMode` `"all"`: every queued steer joins the run's next step together, every queued follow-up one next run, where Durable's default gives each a turn of its own), else Durable's; read at each use, so a change reaches the next decision without a commit (new) | |
| worker | `SessionHarness` (`pi.harness.session`) | the open harness (`objects`, the session's objects, `undefined` while no holding is applied; `env(location)`, the environment the installed parts give at a location a caller read (a file mention reads through it); `submit` takes a send's `mentions` callback, called after its one `ready` with the send's deadline) | kept, contributed by the harness, read by the transcript, the sessions plugin's reporter, the backup (its urgent commits), the mentions plugin's expansion and the harness's things tools' `where` section (`objects.here`: what the agents may make in the session, section 6) |
| any | an app's own registries | `<plugin>Plugin.registry` in the app's contract: what other plugins contribute to the app, used as the app decides. The coding app's (section 20; in its web contract, `/v1/web/coding`, with their entry types, so any plugin contributes): `CodingRailSections` (`pi.coding.rail-sections`: the rail's groups, by order, each holding what it draws), `CodingRailRows` (`pi.coding.rail-rows`: a kind's rows' icon, line and menu items, the first in plugin order winning a kind), `CodingRailActions` (`pi.coding.rail-actions`: menu items on rows of any kind); each facet one array, a repeated id reported and the first kept; the session frame's parts are not the coding app's own but the transcript plugin's `SessionParts` (section 18); a contribution to an app's registry needs that app's plugin installed: without it, it is reported (`registry_undeclared`) and ignored | |

The base's own registries for plugins (`/v1/server`, `/v1/worker`): `pi.server-runtime` (`ServerRuntime`, version 9; its
`modelCatalogOrigin` is where the server fetches live model catalogs: `P4_MODEL_CATALOG`'s origin, else pi.dev; `null`
fetches none, `testServer`'s by default, its option `modelCatalogOrigin` a test's stand-in; `startCheck`, `failedStarts`
and `log` are the restart's, section 21 "Plugins"; version 6 adds `config`, the config reader, section 28; version 7
adds `plugins.change` and `plugins.owed`, the ordering point for what runs, section 21 "On and off"; version 8 adds
`plugins.rows()` and `plugins.applied`, the judged plugins, section 21 "Plugins"; version 9 adds `plugins.sources`, the
plugin sources, section 21 "Plugin sources"), `pi.config-files` (`ConfigFiles`: each plugin's config file declarations,
section 28) and `pi.worker-runtime` (`WorkerRuntime`), which plugins read and never contribute to (a harness part holds
session-scoped objects through `hold` (`/v1/worker`) instead; worker code that works with the session's store or
directory, as the backup's, reads it), and `pi.worker-busy` (`WorkerBusy`), to which a plugin contributes its count of
work keeping the worker up. Not for other plugins: the base's `pi.things.access`, `pi.things.calls` (the calls running
per thing and workspace, section 22), `pi.page-root`, `pi.page-connection`; `HeldThings` and `SessionSettings` (in the
harness's worker contract for the sessions plugin: what the agent holds and what the session chose; the sessions plugin
contributes them, the harness reads them, and the providers plugin reads `SessionSettings` for the models in use;
`SessionSettings.ended` says the session's work ended, archived or removed, and `known: false` that it ended before any
settings were known, with no main conversation, section 9).

---

## 20. Writing an app: the coding app

The coding app (built on apps chosen by the address, section 21) is
`apps/p4/plugins/coding/`: the project workspace kind, the app, its rail, its session frame and
its own registries. Its parts from several plugins come in Chord's plugin order (by `PluginPath`, section 2).

- **The app is global, and Pi opens with it:** `appView(self, { id: CodingApp, title, icon, component: CodingAppView,
  route: codingRoute })`, no `root`. There is no Coding workspace kind: the coding tools are seeded in Pi (section 18),
  so every session has them unless a place hides them (a quiet place) or overrides them (bash off by place). The
  coding plugin's starter pass sets Pi's Opens with to the coding app once per Pi, at the plugin's first start there (a
  fresh Pi, or a Pi in use it is installed into: the same rule): no record of having decided yet, Pi's Opens with
  `null` becomes `{ kind: "app", app: CodingApp }` (any other view or app, the owner's choice, is kept), then the
  record is written in every case, so a later change in Pi's Settings is never undone. So Pi and every place and
  session below draw in the coding app (an app Opens with holds below, section 21), unless a place opens with another
  app or the address names a view (`?view=`); a place opening with a view still draws in the coding app, which hosts
  that view in its main area by the view order. Home stays the home app; its tiles, and ⌘K's Switch app, offer the
  other listed apps (Coding): from home Coding opens at
  `/?app=pi.coding.app`, from a place it keeps the path (that place in Coding; moves from there stay in Coding until
  one reaches a place opening with another app, section 21, "Where a move inside an app goes").
  The app shows every place (none is one it can't show, section 21).
- **The rail's root** is `AppProps.root` (the top of the run of path rows naming the app in Opens with that reaches down
  to the target: Pi, by default), else Pi (the app named by the address where no such run reaches the target: the path's
  first row, or at home, with no path, Pi's own hold). `CodingAppView` draws the rail beside the main area. The main
  area follows the focus: the app's start (no focus: the path ends at the rail's root), the session frame for a session,
  and anything else (a project: its kind's view, `ProjectView`; a workspace of another plugin's kind, a thing, a
  person) in its own view by the order, hosted (the kit's `useViewOrder(focus, { where: "tab" })`, then `HostedView`
  with the view it picked and the rest of the app's piece; where the order ends at Settings, a thing whose kind has no
  view, its generic `<Settings target />` in the app's piece, under the header (the base's Settings face stays full
  page)). The app takes the order's pick itself because it titles and narrows that Settings face (`titled`, `manage`);
  an app without that need passes no `view`, and `HostedView` picks by the same order. A focus the reader
  can't read (archived) is "Not available" in place, the address kept. There is no registry of the workspace kinds
  the app shows, and the app never shows the Settings face inside itself. A tab never applies an app.
- **The backup restores only a new Pi** (a restore replaces the Pi whole), offered at the very start of its first use:
  new means no session anywhere, archived ones too (`Things.hasWorkspaceOfKind`; followed live as `HasWorkspaceOfKind {
  kind }`'s `exists`, `/v1/server`); a workspace of another kind leaves it new. **Nothing runs during a restore:** from
  its start to the restart, the Pi takes no change through the things layer (`Things.beginRestore`, begun on the things
  store's transaction line before the "new" check). Refused, saying a
  restore is in progress: every write of the things store (a make, before its kind's `making` runs; a remove, a move, a
  rename, an archive, a role, a person, a mark, facts, the records plugins bind to things) and every method of a thing
  but the backup thing's, one that only reads too (an older holder's replacement of a removed method too). State and
  lists stay readable. Not refused: the store's bookkeeping of what plugins register (a kind loaded meanwhile records
  its forms; its seeded thing is made once the restore ends) and the cleanup of work begun before the restore. A new Pi
  has no session, and none can be made, so no worker or agent turn runs. The restore runs on its own, not under the
  page that asked for it: a page going away (a phone locking, a reload) stops waiting, never the restore. Its Cancel
  (`cancelRestore`), a reload of the backup plugin, or the process ending stop it before it is staged (a reload's stop
  is told to the restore's caller, `restoreReloaded`); once its mark is being written nothing stops it, and the restart
  follows. The backup thing follows it (`restoring`: pulling, with how many of the sessions are in; staged; failed, with
  why; stuck). A stopped or failed restore drops what it staged and ends the gate (`Things.endRestore`), the Pi still
  new; a reloaded backup plugin starts idle and may restore again. The one exception: a restore that failed once its
  mark may have been written takes the mark off first (durably), and if the mark can't be removed it is stuck: the Pi
  stays held, and its next start may become the restored Pi, which the card and the command say (never "nothing
  changed"). Why it is stuck is kept with the gate (`Things.markRestoreStuck`, `stuckRestore`, in memory), so the backup
  plugin's code shows it whenever it runs, one reloaded since included, also when the restore got stuck after its
  caller and its code had gone. A staged restore is never ended: the restart replaces the Pi, so the store it checked is
  the one replaced. Changes made elsewhere during the restore, in a plugin's own data outside the things layer (a
  preference, a sign-out), are not kept: the restored Pi replaces them, and the restore card says so. What the first
  start set up before the restore (a provider's login, the Radius sign-in, a machine, the owner's browser sign-in) is
  read and sealed first, staged with the restore, and applied on top of the restored Pi (section 15, "A restore's
  carry-over"). The old Pi's recovery key, typed on the restore card (optional), is checked against the pulled Pi's
  values and written beside the data directory before the mark: a key that opens none refuses the restore, nothing
  staged; without one the old logins are dropped after the restart (section 15, the same).
- **An app's persistent chrome stays mounted for the app's whole life, each part holding what it draws:** whatever
  stays on screen across the app's navigations (the coding app's rail, on the desktop's sidebar or in the phone's
  drawer) is never unmounted while the app shows: a collapsed sidebar hides it, the phone's drawer keeps it while closed
  (`Drawer.Portal keepMounted`, hidden and inert), so a drawer closed and reopened, or a sidebar re-rendered by a
  navigation, sends nothing and shows its rows at once. The coding app's rail is plain recursion over the model's level
  source (`coding/rail-data.tsx`, `FRAME_LEVELS`): the root's `Workspace` read with its `children`; each present place
  row shown holds its own `Workspace` (`info`: the app it opens in), none per session row; a
  present place the person opens reads its `children` through its row's hold, watched (`useWatch(held.plain.children)`)
  while it is open, so a fold stops them (a read would follow them as long as its row shows); one the address's path
  opened reads them (`read`), so its first answer carries them (folded, they stay followed until its row unmounts:
  bounded by the rows drawn); an inert level, always open, its own with its `children`; with things on, each open present level's management listing (`useManagedThings`) and an open
  session's listing, and `ThingKindsView` (`useKindGrouping`) while things show; while a row's menu, or a dialog it
  opened, is open, the `Workspace`s its items read (the row's own and its parent's, or a thing's level: shared with
  the tree's where it holds them); each plugin section what it draws. The frame keeps what outlives the rail's parts:
  the things switch and the rail's state (`RailState`: what the main area shows, and each level's opening: a level on
  the address's path opens when the path first reaches it, then only the person's folds and expansions decide; leaving
  the path folds nothing), read row by row, so a click or a fold renders only the rows it changes, and makes the rail's
  model (`useRailModel(root, path, focus)`). The page keeps the app drawn while the next address loads (section 21),
  so the frame survives every move inside the app; another root starts a rail afresh.
- **Built so the look can change:** every rule of the rail lives in a headless model, a pure function of plain inputs
  (`railModelOf`: the coding plugin's own, its model's types `RailModel` and its parts in `/v1/web/coding`) the frame's
  hook feeds (`useRailModel`), with a level source (`RailModel.source`, `LevelSource`: the hooks a view calls to hold
  what it draws; a fixture's answers its named state); the views only render the model they are given, hold through
  its source and call its actions (a row's menu too: never the frame's), two component tokens a plugin replaces
  through `Components` with `replaces`
  (`componentOf(RailView, MyRail, { replaces: true })`: the first declared replacement in plugin order wins):

  ```ts
  // coding/contract.web.ts (/v1/web)
  export const RailView = codingWeb.component<{ readonly model: RailModel }>("rail-view");
  export const RailRowView = codingWeb.component<{ readonly row: RailRow; readonly model: RailModel }>("rail-row-view");
  ```

  Views never read a grant, `makes` or a registry themselves: what a row's menu offers (`RailModel.menus`), what is
  hidden and every order are the model's. Desktop and phone are two layouts of one model, chosen by the
  view (`useNarrowViewport()`). Named states of the models' inputs (`coding/fixtures/`) are the models' tests and render
  a view over one state at both widths with no Pi behind it (apps.md, "Built so the look can change").
- **The coding app's own registries** (`coding/contract.web.ts`, `/v1/web/coding`, so any plugin contributes;
  each facet one array, composed in plugin order; an id two contributions name, or a second look of one kind, is
  reported and the first kept):

  ```ts
  /** A group of the rail, in order: Active (10) and Places (50) are the coding plugin's own. */
  type CodingRailSection = { id: string; title?: MessageData; order: number;
    section: ComponentType<{ root: WorkspaceId; model: RailModel }> };  // holds what it draws, rows through RailRowView
  /** How rows of one kind look and what their menu adds (the first in plugin order wins a kind). */
  type CodingRailRow = { kind: KindName; icon?: ComponentType<{ row: RailRow }>;
    line?: ComponentType<{ row: RailRow }>; actions?: readonly RailAction[] };
  /** A menu item on rows of any kind, among the base items by `order` (section 20, "The rail"); `run` moves through `links.open`. */
  type RailAction = { id: string; title: MessageData; order: number; icon?: ComponentType;
    appliesTo?: (row: RailRow) => boolean;
    run: (row: RailRow, ctx: Context, links: Pick<Links, "open">) => Promise<void> };
  /** A rail row: a workspace, or in the things view a thing listed at a level. */
  type RailRow =
    | { kind: "workspace"; workspace; workspaceKind; name; path; presence: ChildPresence }
    | { kind: "thing"; workspace; thing; thingKind; name; from; letIn; fixed; hidden; path };
  export const CodingRailSections = codingPlugin.registry<readonly CodingRailSection[], readonly CodingRailSection[]>(
    "rail-sections", { version: 1 });                                  // CodingRailRows, CodingRailActions alike
  ```

  The built-ins contribute like any plugin: the coding plugin Active, Places and the session rows' look (their status
  mark as the icon, none while idle, its place kept empty; their last activity as the line). A place's settings are
  no registry: they are its Settings face ("A place's Settings", below).
- **The rail** shows, at its top, "+ New" at the root where its `makes` offers the reader anything (`rail-new.tsx`): a
  press opens the start screen at the root (the add sheet there where the root makes no session); its ⋯ (a menu on a
  desktop, the row sheet on a phone) lists "New <kind>" for each kind `Recommended` puts first at the root in the coding
  app that the reader may make there (Pi: Session and Project, section 19), a session opening the start screen and
  another kind the add sheet on its make step (`AddThing`'s `start`), then "New thing…", the add sheet at the root at
  Recommended (section 18 `AddThing` with `opens`; a session's pick opens the start screen there); then the sections
  `CodingRailSections` gives, in order, a plugin's own under its title (nothing drawn that isn't in the registry). The
  coding plugin's Places (no title) is the tree from the root: per level its sessions newest first (all of them), then
  its places by name (an icon, its name as a link, a fold; making there is its ⋯'s New…), each with its level below
  while expanded; with things on, then its things (living here, in groups by kind as a place's Settings face groups
  them, `groupRows` over the page's `useKindGrouping()`, given to the headless model as `RailInputs.grouping`: the
  `override` kinds first, then the rest, by title, the kinds of an interface with a heading as one group under it,
  "Machines", "MCP server"; a group of one thing is its row, one of more a line like a place's, its kind's or heading's
  icon and title (no count) with a place's fold after it, opening its rows in place below it, each with its ⋯; those
  from above behind one fold, "3 inherited" with a place's fold after it (counting things, not groups), greyed, grouped
  the same inside it; the disabled ones behind another for a Hide holder, "2 disabled", by name, ungrouped (every fold
  line of things drawn as a place's line); a fixed one with the lock; a session folds and lists its things); at the end
  the root's Archive, a fold line like a group of things' (its icon, "Archive", a place's fold after it) opening in
  place every archived place and session below the root that a restore brings back (`useArchived(root)`, section 14),
  the newest archived first, a page at a time with More: each its name and, where it isn't right below the root, its
  place ("Deploy fix · in p3", the place's own hold, one per distinct place among the loaded rows), drawn as a live row
  (its kind's icon, its name, how long ago it was archived where a session's last activity shows), with a menu for a
  Move holder at that place: Restore and Delete (its one question, `ConfirmSheet`), on ⋯ or a right click on a desktop,
  on ⋯ as the row's sheet on a phone; on a desktop the line's own Delete too, in the time's place while the line is
  hovered or holds the focus. An inert level is text, expanded by itself. Every row opens something: its link is its
  target by id from the app drawing the rail (`useLinks().href`, an arrival address the page resolves by the target's
  `Locate` and replaces with its full path: one step), a thing let in its view in the app, a thing only managed its
  Settings face in the app (`~settings`). A row's link dragged carries the row's mention (`RailModel.mentionOf`: a
  place's workspace, a session's session, a mentionable kind's thing; section 18, "Mentions on a drag"), so dropped on
  a conversation's view it goes in as a chip. A row's menu (right click or ⋯ on a desktop; on a phone ⋯ only, no long press,
  as the row's `RowSheet`), one flat list by slot on `RailAction.order`'s scale: Archive (5, a place or session: the
  most common act, first), "Open in Coding" where it applies (10, below), New in W… (20, a place), Rename (30; in
  place: the sheet's head on a phone, a rename-only `RowSheet` on a desktop), Move… (40; never for a thing the reader
  isn't let in on), Copy link (50, a place), Share… (60, a place), Disable here or Enable here (65, a thing from above;
  on an `override` kind Disable here disables every one of that kind from above, section 14), Settings (90); the row
  kind's `CodingRailRows` actions and every `CodingRailActions` item that applies sit among them by their `order` (a
  tie after the base item, then the kind's own first, then plugin order; 70-89 is the usual place, after Share and
  before Settings); Delete… last, apart, in the danger colour (`ConfirmSheet`). Each by the roles rules (the row's own Rename and Share, the parent's Move, the
  level's Hide), read when the menu opens; the root offers only New, Copy link and Settings; an inert row nothing.
  Archive or Delete… of the session the main area shows (or a thing in it) first opens the present session below it at
  its level (the last one: the one above) in its place, no history step, so the page never shows the place above in
  between; with no other session, or the level not read yet, the page goes up as for any target gone (section 21). At
  its foot: on a desktop the sidebar's collapse control (below), then the things switch, an icon toggle (layers,
  `LayersIcon`) pressed while the tree shows things, named and tipped by what a press does ("Show things" / "Hide
  things"), per person on this device (the coding plugin's stored page slot `pi.coding.sidebar`; it becomes the person's
  `pi.coding.sidebar` preference with [ERNDL-1283](https://linear.app/earendil/issue/ERNDL-1283)), and, where Pi is
  present to the reader, ⚙ opening Pi's Settings face in the app (pressed while it shows). The rail never writes a read
  mark and never holds an agent thing or a transcript, so it never starts a worker. Rows are 32 px on a desktop and 40
  px on a phone, one under the other. The person is the chrome's account in the title bar, as in every app; the title
  bar holds nothing of the app's on a desktop. On a desktop (from 48rem of the viewport) it is a resizable sidebar from
  the main area's top, below the window's title bar (18rem by default, Elanor's `Sidebar`); its collapse control
  (`Sidebar.Trigger`, "Collapse sidebar" while expanded, "Expand sidebar" while collapsed) starts its foot, the same
  element in both states; ⌘K's Show sidebar and Hide sidebar do the same. Collapsed, it is a narrow rail keeping the
  open sidebar's inset: ⚙ above the expand control, which stays where it was at the foot's bottom start, each named in a tooltip at its inline end (no
  things switch: no list to fill); the list hidden, not unmounted (the tree has no compact form; hidden, it keeps its
  holds, folds and scroll position), so the main area takes the width; it collapses and opens at once, never animated,
  no history step, and the focus stays on the control. When expanded its border resizes by drag or arrow keys; reopening
  restores the width kept per person on this device (the stored page slot `pi.coding.rail-width`, set as a drag ends).
  Collapsed or not is kept per person on this device (the stored page slot `pi.coding.sidebar-collapsed`, staying per
  device when the things switch becomes a preference). The rail's folds are kept per person on this device too, per rail root
  (`coding/rail-folds.ts`): each level the person opened or folded (the stored page slot `pi.coding.rail-level`), and
  the root's Archive, a level's "inherited" and "disabled" folds and each group of things (`pi.coding.rail-fold`); a
  level only the address's path opened is not kept, so a page load opens the path it starts at and what the person
  opened, never every place visited before. On a phone a
  left drawer behind ☰ (Elanor's `Drawer`, the command menu's button at its head; ☰, the app's one `TitleBarItem`,
  starts the title bar's row) opened through `useSheet` or a swipe from the left edge, so Back closes it first and a
  pick inside it takes its entry.
- **The rail's links: only tapping the place that opens with another app leaves the coding app.** A place row whose own
  Opens with names a registered app links there; everything else in the rail (a place below it without its own, a
  session, a thing) stays in the coding app. Example: the game lab's row opens the lab in Game lab; the lab's robot
  session's row opens the session in the coding app. Such a row's link shows that app's icon small after the name,
  labelled "Opens in <App>" (the name always shown, truncating first; a tap on the icon is the link's); a view Opens
  with, or one naming an app no plugin registers, passes; Back returns to the coding app. A row's link names its
  target by id, so it is there at once and the page resolves the app on arrival; the icon shows once the place's own
  facts are in. This is the rule of every app's links and moves (section 21, "Where a move inside an app goes"), a
  session counted as having none of its own (its row holds no `Workspace`); a typed address naming no app is drawn by
  the path's app. The row's menu offers a view in the coding app only where the tap
  leaves it: "Open in Coding" on a row whose tap leaves the coding app (`?app=`, a push). A session below the lab is
  reached in Game lab by opening the lab: under the one rule nothing else opens a place in the app its path inherits,
  so its row's menu offers no "Open in Game lab".
- **Making in the app** is "+ New"'s ⋯ and a row's ⋯ New… (`AddThing` with `opens`, section 18): a pick opens the kind's own make step in the
  add sheet (the project's `ProjectMake`: name in place, its Folder row (`LocationPicker`: the machine and the folder),
  model, Private); a session's pick opens the start screen at the place instead (`MakeElsewhere`, the coding app's
  contribution: a session is made by its first message there), and what it made opens while the sheet is open (a place
  in its own app: a game lab in Game lab, a project in the coding app), which takes the sheet's entry (things-decisions
  198): Back from it lands where the person was, the sheet closed. One make at a
  time; a make answered after the sheet closed (Back) opens nothing.
- **A project's screen** is the project kind's own view (`ProjectView`, `pi.coding.project`): the start composer at the
  project ("What do you want to do?", its name, the composer of a new session there with its model and its machine and
  folder, `LocationPicker` as a pill, starting from the project's Defaults; the first-login ask once a send finds no
  model; a message sent before the place, its Defaults and its models have loaded waits for them, never refused for it;
  files attached before the first send, as on the start screen); the app hosts it like any focus's view (no header: the
  rail selects the project, its Settings are its row's ⋯), and where no app draws a project (an Opens with naming
  something else) it is drawn alone by the view order.
- **The first-login ask** is the sessions plugin's `FirstLogin` (a component token, `/v1/web/sessions`): where a session is about
  to be made (the start screen, a project's view, Home) and `useSessionModels(workspace, "new")` there is
  empty (its list complete), a notice: for a reader whose `makes` there offers a kind implementing `ModelProviderV5`,
  with Sign in, which opens `AddThing` over those kinds; for anyone else one line, no Sign in ("No model provider yet:
  an owner of this Pi signs in to one."). It goes once a provider reaches the reader. On the start composer (the start
  screen, a project's view) it shows only once a send finds no model, as a card above the composer: the person types
  first, the message stays in the field ("Choose a model first."), sent again after signing in.
- **The session frame:** in the coding app no header (the window's title bar names no screen and the rail selects the
  session; showing it holds the session's presence, `SessionPresence`, so the reader is here); a frame another app
  places, `SessionFrame`, has a header row at its own top (`TitleRow`: the session's status mark from its `activity`,
  read by the mark alone, and its name from its `info`; then, in this order, **who else is here**, **Things · N** (on a
  phone the last chip of the area's strip, also in the coding app), the header items of `SessionParts`; no side entries
  (the area's "+" menus open them, below) and no gear, a session's Settings being its rail row's ⋯ Settings); then the
  session's area: the transcript and the composer (its footer has `ModelPicker`, section 18) beside every view opened
  there (below). The frame is bound to one of the session's conversations: the main one, or a subagent's after
  `~c/<conversation>` (section 9, "Subagents"), whose breadcrumb (`SubagentTitle`) takes the title's place, whose
  location the line shows, whose area, transcript and composer it draws; every header item and side entry gets that
  conversation. Only a reader with Send on the conversation gets the composer, whichever implementation `Components` has
  (the session's own view, too), and the transcript's `onQuote`, which quotes an answer into it through its handle
  (`ref`). Archived or gone for the reader, the frame is "Not available" in place, and its stored area is dropped. The
  transcript and the composer are the `Transcript` and `SessionComposer` tokens: a plugin replaces either everywhere
  (the coding app, the session's own view, a hosted view) with `componentOf(Transcript, TerseTranscript, { replaces:
  true })`; with a preference of its own, it contributes a watchable holding that entry only while on. **Who else is
  here** (section 9, "Who is here"; a placed frame's header): right after the title, the other people with the session
  open now (`SessionPresence`, which the indicator holds: the reader is here as long as it shows; its count and first
  four, never the list). On a desktop up to three overlapping initials of others (`PersonInitial`, the chrome's token)
  and "+N", two and "+N" while the session's frame is narrow (beside other panes: a container query on the frame, under
  40rem); on a phone one compact element, a people icon and the count of others. Named "Anna, Leo, and 1 more are here"
  (label and tooltip: two names at most, then how many more); nothing while the reader is the only one here, however
  many tabs they have. Either form's press opens the Share sheet (a sheet on both widths, `useSheet`): the session's
  `Share` given who is here (`here`, from `SessionHere`, one whole list held while it shows; a refused list says so
  above Share; the sheet stays open when the last other person leaves, only the indicator going), one list: the people
  here first, marked "here now", the reader's row "(you)", then everyone else by role and name. **Add access** opens
  the single-recipient step in that sheet. The other sharing options sit below the list. **Things · N** counts the
  things living in the session but its fixed parts, of any
  kind (its own agent thing among them; none: no button), and groups them as the session's Settings face does
  (`HereRows`: by kind or interface group, a group with more than one a row with their count folding open in place), a
  popover on a desktop and a sheet on a phone; a row's tap opens the thing in the session's area
  (`useSessionSide().open(thing)`, focused), its ⋯ the row's one sheet (`HereRows`' `tap: "open"`): the rows open
  through a `ViewHostProvider` of its own. Settings stays the place to manage them. What the frame adds comes from
  `SessionParts` (section 18), any plugin's:

  ```ts
  // files/contract.web.ts: the side entry's token, its piece holding a spot
  export const FilesPane = filesWeb.sidePart<FilesSpot | undefined>("pane");
  // files/web.tsx: a chip in the header, and the side entry with its own piece of the address
  self.contribute(SessionParts, [
    { slot: "header", part: filesPlugin.id("chip"), component: FilesChip },          // SessionPartProps
    sidePart({ token: FilesPane, title: messages.message("title"), icon: FolderIcon,
      component: FilesPaneView, route: filesRoute }),                                 // SidePartProps<FilesSpot | undefined>
  ]);
  // files/file-open.ts: a file's chip opens the File pane's pending tab at its file (where the session shows with an area)
  side.open(FilePane, { machine, path }, { pending: true });
  ```

- **The frame's rule over `SessionParts`** (`frameParts`): `header` takes every entry, in plugin order;
  `side` takes every entry, in plugin order, as a view the session's area may open, and `menu` those the person opens
  from the area's "+" menus (`opens: "menu"`). What renders
  **inside** any transcript (entry renderers, tool cards, composer parts) is the transcript's (section 18).
- **The session's area**: one view of a session at a time is the address's, the others are the person's
  arrangement. Its views: the transcript (never closed), and each view opened there: a side entry at its piece (a "+"
  menu's pick, a card's "open beside") or a thing by its id, shown where it lives (`ThingPlace`) where the reader's `Locate`
  there lets them in, else seen from the session where its `Locate` does (a guest of the session, a thing from above;
  a hidden row never counts: it says what a Hide holder would get were it shown), by the view order as a tab
  resolves it (its kind's view, else its Settings face), "Not available", naming nothing, while the reader may not see
  it, until closed (the agent's `open`, a card's Open, Things · N). `useSessionSide()` opens them (section 18).
  - **Where a view opens:** a view open already stays where it is; a side entry the person picks from a pane's "+" menu
    opens from that pane by its placement: placed `below` (Terminals) in a pane split under it, which keeps 65 % of the
    height; placed `beside` (Files, the default) as a tab of the pane directly right of it, else in a pane split off to
    its right, which then counts as the one that last took a view; placed `grouped` as a tab of it; else a tab in
    the pane that last took a view other than the transcript (each open, and each drag moving such a view into a pane, makes its pane that one), or, for an
    entry placed `grouped` (the File pane), a tab in the pane holding its entry's other tabs, else a pane split off right
    beside the transcript's; else a tab in the first pane without the transcript; else (the first time) a pane split off
    to the transcript's right, the transcript keeping 60 %. A view opened `{ pending: true }` is its pane's pending tab
    (the grid's, below): the next pending open into that pane takes its tab, in place while it is shown, until the person
    keeps it (a double-click on its tab, a double tap on its chip) or it is opened without `pending`. With the focus (the default) it becomes the focused view; without it (the agent's open)
    neither the focus nor the address moves: the new tab is active only in a pane other than the focused one, and the
    view is unseen (a dot on its tab or chip) until first shown.
  - **Desktop** (from 48rem of the viewport): the layout plugin's pane grid (`PaneLayout`, section 21): the transcript
    alone at first under its one tab (Chat), the band of tabs always there; the person drags tabs and panes anywhere in
    the area to split, move or tab them, and resizes by the dividers; a pane of one view shows its one tab. Each tab
    has its view's icon (the transcript's, a side entry's; none for a thing) and title. Right after each pane's tabs a
    "+" opens a menu of the side entries `opens: "menu"` (the Files pane, Terminals), each by its icon and title: an
    entry with one tab only while it isn't open anywhere in the area (a pick never closes one), one with a tab per piece
    always; a pick opens it from that pane by its placement (below it, else beside it), focused (a step). Nothing to
    offer, no "+". Beside the "+" a button (layers icon, its tip counting them: "2 things not shown") brings a thing
    back: a menu of the things living in the session but its fixed parts (as Things · N lists them), each by its kind's
    icon and name, while it isn't open in the area (a listing that failed says so there); a pick opens it beside that
    pane, focused. Nothing to offer, no button. Closing the last view gives the
    transcript the whole area. The window's title bar, the rail, the bands of tabs and the views are on the page's
    canvas, parted by hairlines: under the title bar, at the rail's edge, at each band's foot, between panes.
  - **Phone:** no grid: one view full screen under the session's strip of chips: Chat (the transcript) pinned at the
    start, Things · N pinned at the end, and between them every open view in a row that scrolls sideways, followed by
    a "+" chip always in sight (the desktop's menu, a pick placed by the rule above) (no
    scrollbar, momentum, fading edges), each chip readable however many there are (its name cut at about twelve
    characters, at least 5.5rem wide, its dot while unseen and its × inside); the shown chip scrolls into view when it
    changes, and a view opened unseen scrolls its chip into view so its dot is seen. No strip while there is only Chat
    and neither a "+" nor anything to end it with. The transcript stays mounted while a view shows, and so does a thing's view declaring
    `keepMounted` (section 5) once it drew. The same stored area, read flat in the area's order.
  - **The address:** the focused view and its own piece are the app's piece: none (the transcript),
    `~side/<part>/<entry piece…>`, `~thing/<thing>/<view piece…>` (section 21), each after `~c/<conversation>` in a
    subagent's area (section 9 "Subagents": `~c/7`, `~c/7/~side/pi.files.pane/…`), so a link, a reload or Back lands
    on them; an address naming a view the area doesn't hold opens it by the rule above. Every other view keeps its last
    piece in the stored area. A part the registry doesn't have falls back to the transcript in place; a stored view
    of an entry whose plugin went stays stored, not shown, and shows again when its plugin is back. `~side` or
    `~thing` on a focus that isn't a session falls back to the main area in place.
  - **History:** on a desktop focusing a view (its tab, a "+" pick, an open with the focus, an entry's `go`) is a step, a
    press inside a view a replace (the focus moved in place; where the entry below shows the area so focused already the
    page goes back to it), a press on a control inside a view (a link, a button, a file's row: a card that opens a
    thing, a file) that control's act alone, an open's step the only one, so Back returns to what was shown; an entry's
    `replace` and closing a view (its ×, its menu) replace (the focus to its neighbour, else the
    transcript); the agent's open, drags, splits and resizes move no history. On a phone, from the transcript to a view
    or back is a step, from one view to another a replace (an entry's `go` too), so Back from any view lands on Chat; ×
    on the shown chip replaces with Chat.
  - **Stored per person, device, session and conversation** (the coding plugin's stored page slot `pi.coding.area`,
    its part `<session>` for the main conversation's and `<session>:<conversation>` for a subagent's): the tree, each
    view with its last piece, the pane that last took a view, the unseen views; going to a subagent and back shows each
    one's layout again. A session met archived or gone for the reader drops the shown area's record (the part's
    `remove`); a session never met again, and a subagent's area not shown then, keep theirs until the slot store evicts
    them (least recently used first, on a full storage).
- **The frame writes the read mark:** the transcript reports the newest answer it has shown through `onShown`, and the
  frame writes the reader's `ReadAt`, whichever transcript `Components` has, so a swapped transcript can't leave
  sessions unread for good:

  ```ts
  // coding/session-frame.tsx: the transcript's own hook (`/v1/web/transcript`, `transcript/mark-read.ts`): a report
  // before the reader's marks are held is kept and written once they are; a write below the stored mark (`markBelow`:
  // another device read further) is done; another refusal is its `error`, shown above the transcript
  const { onShown, error } = useMarkRead(session);
  <Transcript conversation={shown} onShown={subagent ? undefined : onShown} session={session} />
  ```

  A value below the stored one (another device read further) is refused by the mark's rise rule, with the message key
  `markBelow` (`messageOf` from `/v1/web`), and the hook takes only that refusal as done; the stored value again writes
  nothing. Nothing marks a session read when it is made.
- **The composer's pickers** find the session's own agent thing as the last row of `useThings(session, { kind: AgentKind
  })` living right there (`from === null`), held with `useSessionAgent(session, read)` (`/v1/web/sessions`): its id is
  not the session's yet ([ERNDL-1484 A session's agent thing has the session's
  id](https://linear.app/earendil/issue/ERNDL-1484); once it is, `useThing(AgentKind, session, session, read)`).
- **A project's start folder** is its fixed Defaults (section 8): the project screen shows it, from the nearest
  defaults when living right here.

An app draws the whole main area under the chrome for a path and a focus, its own way (section 21). The coding app is a
global app Pi opens with; one workspace kind (Project) in its plugin, with sessions below:

```
Pi                      opens with the coding app; coding tools, Defaults (seeded); logins, base instructions, skills
├ webshop (Project)     defaults (folder /home/anna/webshop), project rules
│ ├ Deploy fix (SessionWorkspace)   the agent thing (fixed); documents and terminals made while working
│ └ ERNDL-1193 (SessionWorkspace)
└ pi-mono (Project)
  └ Hello world (SessionWorkspace)
```

- **Shared things live in Pi or a place above** and reach every session from above: one change applies everywhere.
  A session differs by hiding something from above or adding its own.
- **Instructions add up** (base, then project rules); **session defaults `override`**: the whole nearest
  defaults thing applies (webshop's folder and model, not a mix with Pi's).
- **The app is global, Pi opens with it:** `appView(self, { id: CodingApp, title, icon, component: CodingAppView, route })`
  (the page's data: no workspace kind declares an app). Pi's Opens with names it, and an app Opens with holds below, so
  Pi, a project and a session all draw in it unless a place opens with another app or the address names a view
  (`?view=`, which means no app), section 21's "Which app draws".

  ```ts
  // what an app gets (apps.ts, `/v1/web`)
  type AppProps<R = undefined> = {
    readonly root: WorkspaceId | null;     // the top of the run of path rows naming it in Opens with (Pi); null: none
    readonly path: readonly PathRow[];     // Pi down to the address's workspace: { workspace, kind, name, present }
    readonly focus: Target | null;         // what the address names; null at home and at the app's start (its root)
    readonly route: ViewRoute<R>;          // its own piece, after "-"
  };
  ```

- **The app decides what the focus shows:** its own frame and components, or the focus's own view hosted with
  `<HostedView target={focus} view="pi.transcript.session" piece={route.inner} onPiece={...} />`, so the
  session view keeps its own grid of the person's panes. There is no registry the base reads and no segment of the app's
  the base reads: the session frame picks from `SessionParts` as the coding app decides, and the coding app's own
  registries are its own, used as the app decides. A focus the app has nothing of its own for (a workspace of another
  plugin's kind) is drawn by its own view, hosted.
- **Navigating inside the app** is `useLinks()` (its links' `href`, its moves' `open`): the target's full path from
  Pi, written when the address arrives, in the coding app unless a place's own Opens with names another app
  (`appOfLink`, section 21), in the coding app for a thing or a Settings face, so
  Back steps through what was opened, a history entry each. A guest of Deploy fix
  gets the app at `/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app` with `root` Pi (inert on her path, its Opens with
  carried), Pi and webshop inert path rows (named), and her session the focus; the app shows her only what she is
  present in.
- **The app's piece** follows a `-` segment
  (`/w/<pi>/<webshop>/<deploy-fix>/-/<checklist>?app=pi.coding.app`): the app declares its
  shape with `appView`'s `route` and hands what follows its own segments to the view it hosts.
- **Settings stay in the app:** the coding app declares its Settings piece (`appView`'s `settingsPiece: SETTINGS`, section
  21), so the focus's Settings face shows in its main area at `/w/<pi>/…/<deploy-fix>/-/~settings?app=pi.coding.app`
  (a history entry, Back returns; "A place's Settings", below), a place's and a thing's alike: its gears, a rail row's
  Settings or Open settings, and any link or move to a target's Settings from the app (`useLinks().href` or `open`
  with `{ kind: "settings" }`: its arrival address replaced in place). A typed `/settings` address is the generic face.

### Sessions in lists

Sessions in lists have a read mark and a status mark over Selections; the rail itself is "The rail" above; the
Selections it reads are section 14's. The sessions plugin has no lists of its own (no `SessionRows` or `SessionRowsOf`)
and no hooks for them, no rows split by admission on each session's agent thing into rows and name-only shell rows,
no `markRead` on rows, and pins are no `pinned` list in the `pi.coding.sidebar` preference; there is no replacement
hook.

**A session in a list is a World row.** A sidebar lists the sessions a person is present in, newest activity first, each
with a status mark, with the person's pins, live and paged, and never starts a worker. There is no session list of the
sessions plugin's own: a session is a workspace line of kind `pi.sessions.session`, and a sidebar reads
it through Selections and the one generic list hook, as every list does. The row has the session's facts and summary,
which its agent thing publishes after its own commits (section 9):

```ts
// things: a row as a Selection shows it, for any kind
SelectionRow = { row, kind, name, parent, touchedAt, attention, summary, marks /* the viewer's stored, by name */, ... }
// sessions (section 9): what the agent thing publishes for S
touchedAt = its newest input's or final answer's time (its making's at first; a run's steps never move it)
attention = "failed" | "working" (a conversation busy) | "none"
summary   = SessionSummary { run, reason?, busy, answeredAt }
```

**Presence shows a session's activity.** Problem: a list that showed activity only for sessions whose agent thing the
reader is let in on would need a second admission rule on every list's path, and shell rows beside it. Example: Leo is
a Viewer of project webshop, where Anna's session gives him no Send (Participant). Leo sees its row with its activity
(working, failed, its last activity, unread), ordered by it like any other; he still can't read its transcript,
write to its agents or stop them. Rule: a person present in a session sees its row and its activity, whether or not
they are let in on its agent thing; what the agent thing's ticks guard stays guarded, and the summary carries no
transcript text and no failure's detail. A session that must hide its activity is made private (`shared: false`:
people from above hidden), which takes its row away from them entirely. There are no shell rows (things-decisions 194).

**Unread is a mark.** A person's read-at mark on a session is the newest answer's time they have seen there; the
session is unread when it is before the summary's `answeredAt`, the time of its newest final answer: an assistant
message with no tool call and words or thinking to read, the answer the transcript shows with its foot. A step of a run
(a tool call, a note before one) never moves it, so a run under way never makes a session unread, and the answer that
does is one the transcript shows, so a session open on screen marks it read as it lands. A session never marked is
not unread; only what shows
a session marks it, so a session made and never shown stays not unread (a new session's first answer unread for its
maker: ERNDL-1441, planned).

```ts
// sessions/contract.ts (`/v1/sessions`): one value per person and session; it only rises, so a stale device can't unread it
export const ReadAt = sessionsPlugin.mark("read-at", int<EpochMs>({ min: 0 }), NO_TIME, { rises: true });   // §14
// a Selection's condition (the things layer's helper): the person's mark before the session's newest answer
const unreadSession = unread(ReadAt, SessionSummary.field("answeredAt"));
serveMarks(host, [ReadAt]);                                       // sessions/server.ts: a mark nobody serves is refused

// marking read: whatever shows the session, with the newest answer shown, through the transcript's hook
// (`/v1/web/transcript`, `transcript/mark-read.ts`): a report before the reader's marks are held waits for them; a
// lower value than the stored one is refused (`markBelow`), which is done; any other refusal, or the marks' hold
// failing, is its `error`, for the host to show (the coding app's session frame, above the transcript)
const { onShown, error } = useMarkRead(session);
<Transcript conversation={main} onShown={onShown} session={session} />
```

`MyMarks.set` checks the mark's schema and that the person is present in the session, refusing alike for a session that
doesn't exist; a value below the stored one is refused at the write's turn. Marks are private: only their person's
views read them, on every device.

**Pins are an app's own mark:** the coding app declares `codingPlugin.mark("pinned", bool(), false)` and reads its pins
in a Selection whose `where` is `marked(Pinned, true)`, paged like any, whatever their age; a
third-party sidebar declares its own. Only an app's arrangement (order, collapsed groups, time windows) is its
preference.

**Status marks** come from the sessions web contract (`/v1/web/sessions`): `markOf(row)` answers, in this priority, `failed` (red
dot; the summary's reason, as given, its accessible name and its tooltip on hover), `working` (pulsing dots: while a
run is under way, whatever it answered before), `unread` (blue dot, once the run ended; the row draws its name bold),
`idle` (an empty slot of the same width); `<SessionMark status reason? />` draws a status, a failed one's reason
(`reasonOf(row)`: the summary's, as given) its name, each mark named by its status for assistive technology (a list of
another kind of status, a subagent's run, passes its own); a list draws the token in each row (it draws at its first render:
the components' registry is read synchronously once the page has it). `markOf` and `reasonOf` are page functions, no
data hook, over a `RowStatus` (`Pick<SelectionRow, "attention" | "summary" | "marks">`): a Selection's row as it is, a
level's child by its presence when present. A row with no read mark stored is never unread. A row carries every mark its
viewer has stored (section 14), so a Selection that draws the unread mark without filtering by it needs nothing more.
Nothing in a mark is interactive, so a row may be one button or link with the mark inside.

```tsx
// a level's sessions, whole (the rail's expanded project): each child's mark by its presence
const level = useWorkspace(workspace, ["children"]);
if (level.kind !== "ready") return null;
level.held.data.children.rows.map(
  (child) =>
    child.presence.kind === "present" && (
      <SessionMark key={child.workspace} reason={reasonOf(child.presence)} status={markOf(child.presence)} />
    ),
);
```

**The rail's lists are Selections the app registers by name** on the server, beside the levels' whole lists; the page
names one and gets the generic list (a page never sends a spec). The coding app registers one, Active:

```ts
// coding/views.ts: shared by the server (registers it) and the page (names it)
export const ActiveSessions = codingPlugin.selection("active-sessions", {
  kinds: [SessionWorkspace], depth: "below",
  where: anyOf(attention("working", "failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
  sort: [{ by: "touchedAt", dir: "desc" }],
});
serveSelections(host, [ActiveSessions]);                          // coding/server.ts

// a rail section (it stays mounted for the app's life) on the app's own screen, so one list serves the app's whole life
const active = useSelection(ActiveSessions, { workspace: root, screen: codingPlugin.id("app") });
// the mark's token per row: a token reads the registry in its first render
if (active.kind === "ready") active.rows.map((row) => <SessionMark reason={reasonOf(row)} status={markOf(row)} />);
```

More groups are planned as their own items: pins (an app's own mark, `codingPlugin.mark("pinned", bool(), false)`, read
in a Selection whose `where` is `marked(Pinned, true)`:
[ERNDL-1449 The rail: pins](https://linear.app/earendil/issue/ERNDL-1449)),
a Recent group ([ERNDL-1448](https://linear.app/earendil/issue/ERNDL-1448)), unread sessions at the top
([ERNDL-1447](https://linear.app/earendil/issue/ERNDL-1447)), the Archive fold
([ERNDL-1450](https://linear.app/earendil/issue/ERNDL-1450)), the rest of the rail's polish
([ERNDL-1446](https://linear.app/earendil/issue/ERNDL-1446); its swipe-open drawer and its collapsible sidebar are
built: "The rail" above), and the arrangement as the person's preference
`pi.coding.sidebar` ([ERNDL-1283](https://linear.app/earendil/issue/ERNDL-1283)).

- **Everything the rail reads is public API,** so any plugin builds its own sidebar: Selections
  (`<plugin>Plugin.selection` with its helpers, `serveSelections`, `useSelection`), `useWorkspace(level, ["children"])`'s `children`
  for the workspace tree, `useArchived` for the archive below a place, `useManagedThings` for the Context list, `ReadAt`,
  `markOf`, `reasonOf` and `SessionMark`, `SessionSummary`. A third-party sidebar registers its own Selections from its server facet
  and declares its own pin mark.
- **Live and paged:** a report moves its session in every view holding it, in the commit that publishes its facts;
  `more` pages; a list belongs to its screen (the app's frame names its own); no counts. The levels and their things
  are whole lists (section 14), each level's re-sorted on the page only when its own held level changes; the model keeps
  a level's rows, and each unchanged row, the same objects (cached by the held level and the list's row), and a row's
  line is memoized on what the model derived for it, so a report draws its row's line and re-sorts its level only.
- **Every child below the root** is in the rail (no registry of the workspace kinds it lists; a plugin's
  `CodingRailRows` entry changes only how its kind's rows look): a workspace that isn't a session is a level row,
  whatever its kind, and the main area decides how to show it.
- **New at a level** is its row's ⋯ New… (the add sheet there); the top "+ New" makes right at the rail's root.

### The view

`CodingAppView` (`AppProps`: `{ root, path, focus, route }`) keeps the rail's state in its frame and draws the
rail beside what `focus` names. With no focus (the app's start) the main area is the start screen: the start composer,
its Where preset to the root, with no title and no gear (the place is its Where pill, which the rail selects while the
screen shows: the row of the place the session will be made at, none at Global; Pi's Settings is the rail foot's ⚙, a
place's its row's ⋯, "A place's Settings", below); on a phone only the ☰ opening the rail stands above it, in the
title bar. Under its
question one sentence says where: "Start a session in <Where>, working in <folder on machine>", the location picker in
its `"phrase"` look; Where's list ends with New project… where the person may make one at the rail's root (the add
sheet's project form there; the project made is Where at once). Files
attach there before the first send (ERNDL-1810: Attach, a paste, a drop on the field or anywhere on the block) as
pending chips, nothing uploaded while Where and the location may still change; the send makes the session where they
say then, uploads the files into the new session's uploads folder (`~/.pi/p4/uploads/<session>/`) on the machine it
works on (the composer's `FilesAtSend`, section 18), and sends the first message once they landed, the waiting said
above the field. Their upload failing fails the first message as any failure after the make: the message and its files
come back, and the next send goes into the session already made; while it is kept for that, the location shows that
session's, read only, and a state above the field says the next send goes there (its files too); a session made in
its stead (it went away during the retry) works there too, and one known gone before the retry is let go (the picker
back, the state gone). The send waits while that location loads, and is refused while its read fails. The send owns its
attempt from the press: the start screen closing before the message is out gives it back to the draft with why (a
session made meanwhile kept for the retry); once the message is out, its own answer decides, and the session opens only
while the screen still shows. A rail row is a link to the row's target by id, resolved on arrival to its full path in
the app its tap opens ("The rail's links", above), one step, so Back steps through the sessions clicked inside the app.
"+ New"'s sheet (`useSheet`) opens what it made while it is open, whose entry takes the entry of the open sheets
(section 21), so Back from the new session lands where the person was.

```tsx
// coding/coding-app.tsx: the main area by the focus; the focus's own path row (the path ends at it) tells its kind;
// the app's piece is tagged (`{ kind: "main" | "settings" }`, or a session's focused view `{ kind: "side", part }`,
// `{ kind: "thing", thing }`)
const sessionFocus = focus?.kind === "workspace" && path.at(-1)!.kind === SessionWorkspace.name;
const area = route.value.kind === "side" || route.value.kind === "thing";
useEffect(() => {                                   // a session's view: anything else falls back in place
  if (area && !sessionFocus) route.replace(MAIN);
}, [route, area, sessionFocus]);
if (route.value.kind === "settings" && (focus === null || focus.kind === "workspace"))
  return <SettingsScreen key={level} level={level} />;                // level: the focus, the root at the start
if (focus === null) return <Start root={root} />;
if (focus.kind === "workspace" && sessionFocus)     // the frame reads its area's focused view from the app's route
  return <RoutedSessionFrame key={focus.workspace} session={sessionOf(focus.workspace)} route={route} />;
return <HostedFocus target={focus} route={route} />;            // its view by the order (HostedView), else <Settings>

// coding/rail-new.tsx: "+ New"'s ⋯ New thing…, the add sheet at the root (a kind's entry: on its make step, `start`); a
// session's pick opens the start screen at the place (`instead`); what it made opens in the app while its sheet is open
{adding ? <AddThing instead={newSession} opens start={start} workspace={root} onAdded={done} onClose={done} /> : null}

// what the composer's pickers show and set (SessionComposer, section 18): what was chosen (desired), not what last ran
// the conversation's choice by key (`ConversationChoice`, `/v1/sessions`): its own, else the session's model (the
// main conversation) or the subagent's reported model, resolved on the server; another conversation's activity
// changes nothing it reads
const choice = useHeld(ConversationChoice, { session, conversation }, ["model", "name", "archived"]);
// the session's own agent thing (`useSessionAgent`, `/v1/web/sessions`: its kind's last row living right there) for
// what the reader may do, reading nothing; both hooks before any return
const agent = useSessionAgent(session, []);
if (choice.kind !== "ready" || agent.kind !== "ready") return null;
const value = choice.held.data.model;
const settable = agent.held.can.configure;                      // absent without "Configure"
settable?.setModel({ conversation, model }, ctx);                // a pick, written at once (not ordered against sends)
// the frame: <Transcript session={session} conversation={useMainConversation(session)} onQuote={...} />, the composer with its
// pickers (SessionComposer's ref takes the quote)
```

Stand-ins until the UI/UX pass ([ERNDL-1440](https://linear.app/earendil/issue/ERNDL-1440) and the rail's polish
items): the level row's
fold is a chevron button beside its link, the empty states and the first-login notice are Elanor's `EmptyState`, and
the app's height is the viewport's minus the bar's. The views are the four tokens' defaults: a redesign replaces them
and their CSS, never the models.

### Session defaults

```ts
// sessions/contract.ts: what a new session starts with, the whole nearest thing (`override`)
// opensWith: the view a new session opens with (null: its workspace kind's default view)
export const SessionDefaults = obj({ model: ModelChoiceOrNull, location: LocationOrNull, shared: bool(), opensWith: ViewOrNull });
export const SessionDefaultsKind = sessionsPlugin.thing("defaults", {
  version: 1,
  make: { atLeast: { people: editor, agents: admin } },          // Override here: a setup agent too, not a session's own
  override: true,
  appliesOnlyBelow: true,                                         // read when a session is made below: never in a session
  state: { defaults: SessionDefaults },
  methods: { set: method(obj({ defaults: SessionDefaults })) },
  ticks: {
    read: { label: m("tickRead"), gives: ["defaults"], atLeast: viewer },                 // people and the agents read them
    edit: { label: m("tickEdit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },   // Edit includes Read
  },
  // A new session's start values are read as the server, whatever the agents' rung.
  input: obj({ defaults: SessionDefaults }),
  seed: { name: "Defaults", input: { defaults: { model: null, location: null, shared: true, opensWith: null } } },
});
```

### A place's Settings

A place's settings are its Settings face (`Settings { target: { kind: "workspace", workspace } }`, the things layer's,
section 18), one screen the same on a desktop and a phone, every control applying at once; in the coding app the rail
foot's ⚙ for Pi, a row's ⋯ Settings and ⌘K's Open settings (for the place or thing shown) open it in the main area at
the app's piece `-/~settings`, the face naming its target in its own head with its way up ("‹ <parent> Settings"):
the rail's root, a place below it, a session. A thing's row on a place's face opens the thing's Settings face the same
way. A thing's face in the coding app has Rename (starting its head's name's edit in place), Move… and Delete in its
Manage (`codingManage`: a thing has a rail row only with things shown, so its face keeps them). One screen, in order:
1. **You** (at Pi, for a person): their account rows (Profile with their name, Preferences), each opening
   their own modal route at that section over the face (section 21, "Modal routes"). The ⚙ that opens Pi's Settings
   is so the way to a person's own settings too; a place below Pi has none, its face being about the place.
2. **Things:** one list of the things living at the place and those inherited from above (read only). Of an `override`
   kind only the one in effect shows (the nearest: one here hides those above). A small, muted `(from <place>)` follows
   each inherited thing's name, including inside a group, never the group name. The things group by kind, the kinds
   implementing an interface whose owner gives a heading (`interfaceHeading`, section 7) as one group under it, as the
   add sheet groups them (Anthropic and OpenAI Codex as "Model provider", This device and SSH hosts as "Machines").
   Rows sort alphabetically by displayed name: a group with one thing shows the thing, one with more one row named by
   the kind or heading as is ("Model provider"), their count and ▾ at its end ("2 ▾"), that folds open in place (▴, the
   count gone) to its things indented a step below it, by name (each with its kind's icon, and its kind's title at its
   end in an interface's group where the name isn't that title); no sheet, no search. Which groups are open is the
   face's own state: not stored, not in the address, gone when the face goes. A thing's row opens the thing's
   Settings face (through the view host, one history step); its ⋯ opens its sheet: Open for content, then what the
   reader may do here (Rename, Move…, Delete; from above: Override here for an `override` kind `makes` offers here,
   Disable here, its note saying what hiding does: for an `override` kind in the kind's words, `thingPage`'s
   `hiddenLine`, since it hides the kind from above there and below). A row the reader isn't let in on opens the
   thing's Settings face too (its head, the 🔒 line of a fixed one, Share and Manage where they apply); its ⋯ shows only
   where its sheet holds an action for the reader (Delete, Override here, Disable here), so Global's Subagents, which
   only agents are let in on, has none. **+ New here** ends the list, then
   **Inherit things**, then **Disabled here** with a count: each thing disabled from above, with Enable for a Hide
   holder. The face reads the place's management listing whole
   (`useManagedThings(place)`, section 14), as the rail reads it, and groups, counts and filters those rows on the
   page; if a place's things ever need paging, that is a things-layer item of its own.
3. **This Pi** (at Pi, for its owners): the install's own settings, not things: Start app (`DefaultApp`), then the rows
   plugins contribute (`PiSettings`, `/v1/web`: `{ key, order, Row }`; the chrome's Plugins, opening the Plugins page),
   then All people, All groups and All invite links, each a list in a sheet (section 10).
4. **Share** as rows (section 18), where the workspace kind's face shows it (section 8, `face`; every built-in kind's
   does): the parties with their roles (past a handful, one row with their count opening their list, searched by
   name), Add people, Invite link, the open links, Private (not at Pi).
5. **Manage**, each row where the workspace kind's face and the app offer it: Opens with (its views and the listed
   apps); Move…, Archive and Delete… (Move on the parent) only where the app offers them. The coding app's place faces
   pass `manage={["opensWith", "inheritThings"]}` (`codingManage`): a place's Move, Archive and Delete live on its rail
   row's ⋯. At Pi one 🔒 line instead, no heading over it alone.

**Inherit things** (Hide, below Pi) lets the things of the places above reach here. Only when off does it explain
what isn't inherited then. A face's "‹ <parent> Settings" goes up one place (section 18 `Settings`), in
the coding app and on a page no app draws alike.

Each control needs its tick, as everywhere (section 14): without it the row is read only, never hidden. A setting is a
thing: what a plugin wants a place to configure is a thing kind with a Settings part (section 5), shown on the place's
face like any other; the coding app keeps no settings registry of its own.

```tsx
// coding/coding-app.tsx: a place's or a thing's Settings face in the main area, naming its target in its own head
<Settings manage={codingManage(target)} target={target} />
// a plugin's row in Pi's This Pi group (the chrome's Plugins)
self.contribute(PiSettings, { key: "plugins", order: 10, Row: PluginsSettingRow });
```

`~settings` on a person's or a group's address is replaced by the app's main area in place. On a phone the app's start
is the start composer under the title bar with only the ☰ at its start (and the chrome's statuses and account at its
end); the rail is in its drawer.

### What the agent gets in Deploy fix

| Thing | From | Gives |
|---|---|---|
| coding tools | Pi (seeded) | read, write, edit, bash (direct), those its `disabled` doesn't switch off |
| logins | Pi | model providers |
| this device | Pi | the execution environment |
| subagents | Pi | `subagent` (direct) |
| base instructions, project rules | Pi, webshop | prompt sections |
| documents (acting: never held) | anywhere the agents reach | `pi__markdown_documents__document` namespace: `make`, `read`, `write`, `edit` (code mode) |
| what it may make | each kind's `make` at its rung (Editor of its session) | each kind's `make` tool: `pi__markdown_documents__document__make`, `pi__sessions__session__make`, ... (code mode) |
| the things layer (the harness's things tools) | always | `pi__things__workspace__things`, `__workspaces`, `__open`, `__rename`, `__remove`, the `where` section (code mode); `__request` planned (ERNDL-1280) |

---

## 21. Views, apps and routes

Which app or view draws the main area, the address every view and app owns a piece of, the modal route drawn over it,
Back, home, a target's views, the pane grid, the Plugins page and the chrome (views and apps across plugins in Chord's
plugin order, by `PluginPath`, the folder path: section 2, "Names"; the app home falls back to is the first listed one
in that order), an app (things-decisions 207: apps chosen by the address; home's several apps; every app global,
things-decisions 231).

### Views and apps

A target's **views** each show one target, registered for its kind:
- **All-workspace views** register once: `workspaceView(self, { id, title, component, read?, kinds?, route?, nests?,
  area? })` (`read` required where the component reads members: the view's read set comes from `read`, never from its
  component), offered on every workspace of every workspace kind (also of ones installed later), or with `kinds` on workspaces of
  those workspace kinds only (a view on other plugins' workspace kinds; the transcript's
  `pi.transcript.session` takes `kinds: [SessionWorkspace]`).
- **A workspace kind's views** register with its page part (`views`, section 8); an entry may name an all-workspace
  view by id (`{ id: "<plugin>.<view>" }`, no `component`).

Every view gets what its host holds, and the host draws loading (nothing), unavailable ("Not available") and failed
(its words), so a view renders only once that is ready: a workspace's view `WorkspaceViewProps<R, P>`, `{ workspace,
held, route }` (`held` the workspace as the person reads it with the members its registration's `read` names, as a
thing's view gets its thing, section 5); a person's view `PersonViewProps<P>`, `{ workspace, person, located, route
}`, and a group's `GroupViewProps<P>`, `{ workspace, group, located, route }` (`located`: where `Locate` placed them,
among the place's people, or a group at its home; never the person's or group's own object, which most readers may
not hold; placed nowhere among the place's people, "Not available"). **The host keys every registered and hosted view by its target** (the page's own view, `HostedView`,
`thingPage`'s views and Settings parts): another target is another mount, so a view's state (a draft
typed into document A) never reaches the next target, and a view does nothing for it. App frames are not keyed by their
focus: an app keeps its own parts across focuses and keys what it shows per target itself. **View ids** are made by `<plugin>Plugin.view(name)`, `<plugin>.<name>` (`pi.markdown-documents.document`,
`pi.transcript.session`), unique among one target's views, of a plugin name's characters, which never hold `/` or `~`
(`VIEW_ID_PATTERN`; they appear in addresses: section 2 "Names"). `nests: false` means the view never runs inside a host
(another view showing it, below): resolution inside a host skips it at every step, and a host's choices leave it
out. `area` is `"main"` (the default, under the title bar) or `"page"` (the whole page, with the corner button).

An **app** draws the whole main area for a path and a focus, its own way: `appView(self, { id, title, icon, component,
route?, settingsPiece?, listed?, frame? })` (an id made by `<plugin>Plugin.app(name)`; one per id, the first in plugin
order keeping it, a second reported). **`listed: false`** (default true): Switch app, the corner button, the app tiles
and Opens with leave it out, and it is never home's first app; it still draws wherever the address names it or an Opens
with already set does (Opens with keeps showing such a choice). **`settingsPiece`**: the value of the app's piece that
shows the focus's Settings face in the app (the coding app's `~settings`); with it a Settings face a link or a move made
in the app asks (`useLinks()`'s `{ kind: "settings" }`) stays in it (without it, a game lab's ⚙ would open a page no app
draws); without it the base's full-page face shows, no app. A `/settings` address is always the base's face, whatever
app its path picks. An app draws the main area to its edges below the title bar and insets what it draws itself ("The
chrome"). **`chrome`** says who decides whether the chrome shows with the app. **`chrome: "app"`**: the app decides whether the
chrome shows around it (the bar with its statuses and account, the corner button): it calls `useChrome(visible)`
(`/v1/web/chrome`) while it renders, and the frame follows each call at once; until the first call the chrome stays
hidden, so a reader the app keeps in never sees it flash (a game lab shows its child the robot alone, `useChrome(editor
&& !viewAsChild)`, and its parent the chrome around it); an app without the option keeps the chrome. While the page's
first address loads (nothing decided yet), the frame draws no chrome for anyone, so it can't show before such an app; a
later address keeps the page drawn before it, chrome and all, until it is decided. Every app is **global**: it draws
where the address names it (`?app=`), where a place on the path opens with it (Opens with, `{ kind: "app", app }`,
holding below: the one way a place picks its app; a workspace kind that wants its workspaces in an app answers it from
its `making`, section 8), and at home; the coding app and the home app are apps. The apps are the page's data; the
server never reads them. An app gets `AppProps<R>`:

```ts
type AppProps<R = undefined> = {
  readonly root: WorkspaceId | null;    // the top of the run of path rows naming it in Opens with that reaches the
                                        // target; null: none (named by the address alone, or at home)
  readonly path: readonly PathRow[];    // Pi down to the address's workspace (`PathRow`, section 14)
  readonly focus: Target | null;        // what the address names; null at home and at the app's start (its root)
  readonly route: ViewRoute<R>;         // its own piece, after "-", parsed by its `route` shape
};
```

The app decides what the focus shows: its own frame, or the focus's own view through `HostedView`; for a place it
can't show, `AppCannotShow` (below).

### An app that can't show a place

**Problem.** Any app may draw any place: Switch app's pick names it at the place the reader is at, and a place may
open with it. Example: Kim at `/w/<pi>/<blog>/<S>` (a session under blog, which opens with Board): Board shows only
its board places, not a session. **Rule:** each app decides what it handles in its own `component`, and for anything else
renders the base's component in its main area (the things plugin's, a token in `/v1/web`):

```tsx
/** In place of an app's main area: "<App> can't show <place>.", and the ways on. */
export const AppCannotShow = thingsWeb.component<{ readonly target: Target; readonly app: ViewId }>("app-cannot-show");

// acme.hub/hub-app.tsx: the hub app shows what is below a place opening with it
export function HubAppView({ root, path, focus, route }: AppProps<HubMode>) {
  if (root === null) return focus === null ? <Text>{t("noHub")}</Text> : <AppCannotShow app={HubApp} target={focus} />;
  return <HubBoard … />;
}
```

- **What it shows:** Elanor's `EmptyState`: "<App title> can't show <place name>." (the target's name from its path
  rows: a thing's, person's or group's own, else its workspace's; names on the reader's own path are shown, section 8),
  then **Open with its default**: the target's own view by the order, the address with `?view=<it>` (its Settings face
  where the order ends there), a **replace**, so the screen that couldn't show it is no Back step; then "Or open it
  in:" and `AppTiles` for the page (each tile the place in that app: the path kept with that app, `?app=`, a push; the
  drawing app has none). Both widths; 48 px targets on a phone.
- **"Its default" is the own view, not the address without `?app=`:** without `?app=` the path's Opens with may name
  the same app again (a session under a Hub place), a loop.
- **The built-ins** show everything: the coding app (its rail rooted at the run's top or Pi; a focus it has no frame
  for hosted by its view) and the home app (its launcher whatever the path).

### Which app or view draws

**Problem.** One target can be drawn by an app or shown by one of its views, and an app must be reachable for a guest
who can't read the app's root. Example: Kim, a guest of Deploy fix only (a session in webshop in Pi), follows
`/w/<pi>/<webshop>/<deploy-fix>`: Pi, an inert row of her path, opens with the coding app (inert rows carry their
Opens with), so the coding app draws, with `root` Pi and her session the focus. Anna's
`/w/<pi>/<webshop>/<deploy-fix>?view=pi.transcript.session` shows the session's own view, no
app. **Rule,** first match wins (`app-order.ts`):
- **`?view=`:** no app; the target's view by the order below (an asked view not offered is the order's pick, written
  in place);
- **`?app=`** naming a registered app: that app, its root the top of the run naming it (below) where the
  path picks the same app, else `null`;
- **the path's app:** the deepest path row, present or inert, whose Opens with names a registered app (`{ kind:
  "app", app }`, section 8); the address picks another;
- **no app:** the target's view by the order.

**An app Opens with holds below:** the walk reads every row above the target, so a place that opens with an app draws
it for itself and everything below unless a deeper row says otherwise; a view Opens with stays the workspace's own
(views are offered per workspace kind, so holding below would name views most workspaces below don't offer). The app
picked by an Opens with gets as `root` the highest row of the run naming it, going up from the row that picked it
(rows naming nothing, a view or an unregistered app pass; a row naming another registered app ends it): with Pi
opening with the coding app, a project inside that also opens with it keeps the coding app rooted at Pi. The same app
named by `?app=` gets the same root, so the page writing `?app=` into the address changes nothing the app
gets; named where the path picks another app (Switch app's Coding at Kim's S, under blog opening with Board), it
gets `null`.
Inert rows carry their Opens with, so a guest below Pi gets Pi's app though she is inert there. An Opens with naming an
app that isn't registered is passed over, as an unregistered `?app=`.

**Where a move inside an app goes** (`appOfLink`, `app-order.ts`; links and moves alike: one rule), in two
sentences:

- **A place that opens with an app opens in that app; any other place stays in the app you're in.** A move to a
  workspace whose own Opens with names a registered app goes to that app; to any other workspace it stays in the app it
  moves from. Example: the coding app, which Pi opens with; opening `blog` (it opens with Board) goes to Board, from
  Board opening Pi goes back to the coding app (Pi's own Opens with names it: no "Board can't show Pi"), and from Board
  opening a session in blog (no Opens with of its own) stays in Board.
- **A thing or a Settings face opens in the app you're in.** Only workspaces open with an app: a thing never does, and
  the app drawing the page shows it as it chooses, not bound to the thing's registered views. Example: the game lab's
  Settings, opened in Game lab, show in Game lab (its Settings piece); its Robot rules, opened from there, too; Pi's
  Speech service, a thing from above, too.

Switch app, the corner button's menu and the app tiles show the current place in another app (`?app=`, a push); moves
from there stay in that app until one reaches a place that opens with another app. There is no sticky choice to remember
or to end: the address names the app, and each move writes it. A typed address naming no app is drawn by the path's app
("Which app draws"). A link names the app it was made in (`?from=`) and the rule applies when it arrives (below, "Links
to a target"), so the full address it lands at names the app with `?app=`. A link or a move asking a view outright names
that view, whatever draws. A target the page shows that moves keeps its `?app=` (nobody moved the page).

```ts
/**
 * How the address names the app a move or a link to `target` goes to from the app `from`: the registered app its own
 * Opens with names (`own`, a workspace's), else `from`.
 */
export function appOfLink(from: AppChoice, target: Target, own: OpensWith, apps: RegisteredApps): AppChoice;
```

**Links to a target** (`useLinks`, `view-host.ts`, `destination.ts`): a link or a move to a target names it by its ids
alone and says where it should go (`Destination`); it opens in **the app drawing the page**, except a workspace whose
**own** Opens with names a registered app, which opens in that app; a link carrying a piece stays in the drawing app
(the piece is its own); with no app drawing and none of its own, it names nothing (the page resolves it). The same
rule as a move's (above): an app named by Switch app (`?app=`) keeps its reader as they follow its links. Herd,
drawing Pi's places by `?app=`, links a space and a session in Herd though Pi opens with the coding app; the coding
rail's game lab row opens Game lab.

**A link never reads while it renders,** so no page, however naive or broken, floods the server with holds: nothing
below the page bounds them (one reference per object per page is shared, but the references in use are never capped,
and the server admits every hold a page makes). Its `href` is the target's **arrival address**, written from its ids,
the drawing app and the link base alone; the page resolves it on arrival (section 21, "The address"):

```ts
type Destination =
  | { readonly kind: "piece"; readonly piece: readonly string[] }      // the drawing app's piece: pins that app
  | { readonly kind: "settings" }                                       // its declared Settings piece, else the generic face
  | { readonly kind: "app"; readonly app: ViewId; readonly piece?: readonly string[] }
  | { readonly kind: "view"; readonly view: ViewId; readonly piece?: readonly string[] }
  | { readonly kind: "default" };                                       // the target's defaults, whatever draws
type Links = {
  href(target: Target, to?: Destination): string;     // an <a href>: the arrival address under the link base
  open(target: Target, to?: Destination): void;       // a move through the nearest view host, a history step
  replace(target: Target, to?: Destination): void;    // the same in place of the current entry
};
function useLinks(): Links;   // one object while the drawing app, the link base and the nearest view host stay

const links = useLinks();
<a href={links.href({ kind: "workspace", workspace: s })}>{name}</a>             // /at/w/<s>?from=herd.app
<a href={links.href(space, { kind: "piece", piece: herdRoute.format(tab) })}>…</a> // /at/w/<space>/-/~space/tasks?app=herd.app
links.open({ kind: "workspace", workspace: pi }, { kind: "settings" });          // the rail's ⚙, a move
```

| `to` | The arrival address | Where it lands |
| --- | --- | --- |
| left out | `/at/w/<ws>…?from=<drawing app>` (none outside an app) | a workspace's own registered app, else `from`; a `from` no plugin registers: the target's defaults |
| `piece` | `/at/w/<ws>…/-/<piece>?app=<drawing app>`; with no app drawing, the piece dropped | that app at the piece; an app not registered: the piece dropped, the target's defaults |
| `settings` | `/at/w/<ws>…/settings?from=<drawing app>`; a person or a group: as left out, no app | `from`'s declared Settings piece in `from`, else the generic face |
| `app`, `view` | `?app=<app>`, `?view=<view>`, the piece after `-` | that app (an app not registered: the piece dropped, the defaults) or that view |
| `default` | `/at/w/<ws>…` | the target's defaults (an app Opens with on the path, else the view order) |

`open` asks the nearest view host: a host showing targets in its own parts (an app's panes) provides one
(`ViewHostProvider`, `ViewHost { open(target, to?) }`), which gets the target and where it
should go, never an address. With none, the page's host moves the page: where the target's workspace is on the path
the page still draws, straight to the full address the rule above gives from those path rows (no read: the rail's ⚙
to Pi), else to the arrival address. `replace` is `open` in place of the current entry, no history step: an app
correcting an arriving address into its own form (Herd turning `/w/<pi>/<webshop>/<S1>?app=herd.app` into its piece's
form) would leave a wrong Back step with a push; under a provider, which keeps no history of the page's, `replace` is
the provider's `open`. A target denied at its arrival
address shows "Not available" there, a history entry Back leaves, as a pasted link does; a click, a paste and a reload
agree.

**While the next address loads** (its path rows, what draws it), the page showed last stays drawn as it was, the
same component, so an app's frame and what it holds (the coding app's rail) survive a move inside the app; nothing of
the next address shows before it is decided. An app is kept only while its plugin registers it, its registration and
the registry read anew from the live registry by its id (one reloaded draws its new registration, one removed
nothing, the chrome staying around it with what it holds, an open sheet too). A page only still drawn never corrects the next address's entry: a replace of its piece, at any level of it
(a view it hosts too, through its host's `replace`), changes the address only from the page decided for it
(`PageView`'s `current`), and a correction it needs is made when it is drawn for its own address again, mounted or
anew (each hosted route asks again as the page turns current, `PageCurrent`); its pushes (a click in it) go as any
push does. One rule decides what still draws (`useDrawnPage`, `/v1/web/kit`): the page's frame follows
it (its bar, and the page it gives `PageView`, which draws the page it's given) and so does the page's view host, so
what draws, what links name and what opens move from (`open` from the kept path) agree; what a kept
app reads of the page through the chrome (its tiles) is what still draws too; a denied arrival ends it
(no app is bound while "Not available" shows at the arrival address). The app's subtree gets its app's id in the same
render it draws (`useDrawingApp`), so no link it gives names another app.
**A target an app shows that
turns unreadable at the address the app drew it at** (target, path, app and piece: deleted, archived, access lost while
shown) stays drawn by that app while **the page goes up to the nearest place the reader still sees**: its own
workspace for a thing, person or group, the parent for a workspace, else Pi, the address's `?app=` kept, in place (no
history step, so Back never returns to it; where that leaves two entries in a row on one address, the page goes back to
the lower one, below). This holds for any target the page showed at that path in this document, also met again by Back
or Forward; where neither the parent nor Pi is readable, the app shows it "Not available" in place. A cold link to an
unreadable target, and an arrival address denied, are the page's "Not available" as above. Example: Anna
deletes webshop's session Deploy fix while on it: the page replaces `/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app`
with `/w/<pi>/<webshop>?app=pi.coding.app`, and Back goes where she was before Deploy fix.

An unregistered `?app=` is passed over as if absent. The Settings face (`/settings`) carries neither `?app=` nor
`?view=` and is always the base's face, no app, whatever app the target's path picks: a Settings face in an app is that
app's piece (`/w/<pi>/<webshop>/-/~settings?app=pi.coding.app`), where a link or a move made in the app lands
(`{ kind: "settings" }`, above). **Home** (`/`) is drawn by an
app with no path and no focus: `?app=` naming a registered app (`root: null`), else the install's default (`DefaultApp`,
below) where registered, else the first listed app in plugin order; with none registered, "nothing to show yet", and `/`
stays as it is. A Pi's home is the home plugin's launcher (`pi.home.app`, "Home" below), the install's default from the
plugin's first start. An app not listed has no tile: it draws at home only by its address (`?app=`).

**The order, when no app draws:**
- **a workspace:** the address's view (`?view=`, where offered); the remembered choice (the person's `views`
  preference for this workspace, with preferences, step 5; an id that doesn't exist is ignored); Opens with (the
  workspace's own `setOpensWith`: a view; one naming an app is the app's, section 21 "Which app or view draws"); its
  workspace kind's own views; the all-workspace views offered on its kind
  (`kinds`); the all-workspace views offered on every kind; Settings (also for a workspace kind that isn't registered
  at all; a failed build keeps the old code, so a reloading workspace kind keeps its last good view);
- **a thing:** the asked view, its Opens with, its kind's first view, Settings. A bare row (the thing not let in, managed by the reader there) opens its
  Settings face with the actions they have on it; a thing neither let in nor managed is "Not available". The Settings
  face asked for directly (`…/settings`) is decided by the same facts: a target this reader may not see is "Not
  available" there as in its view;
- **a person or a group:** the asked view, else the first view registered for persons or groups (`personView`,
  `groupView`: the things plugin's `pi.things.person` and `pi.things.group`, section 10,
  unless a plugin before it by name registers one); they have no Settings face (`…/p/<person>/settings` is no address);
- **inside a host that resolves by the order** (`HostedView`: an app's pane or tab): the same, a view registered `nests:
  false` skipped at every step; **a tab never applies an app**. A tab's view is its own address's (`?view=` in its
  piece) and changes that tab only.

### The address: the base owns the front, each view and app its piece

**Problem.** Views nest: an app shows a session's view, a session's view shows its things in its own grid. Example: Anna
has the coding app open on Deploy fix, its checklist pane focused. The address must name the target, what draws it and
every piece, Back must step back through them, and the address pasted into another browser must land on the same screen.
**Rule:** the base owns the front:

```text
/[-/<piece>][?app=<app>]                                    home: no path, no focus; the home app's piece
/w/<pi>/<…>/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?app=<app> | ?view=<view>]
/at/w/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?from=<app> | ?app=<app> | ?view=<view>]
…[?|&]modal=<id>[/<segment>…]                              after any of them, last: a modal route over that page
```

- **The arrival address** (`/at/w/<ws>…`) names a target by its ids alone, what a link writes (section 21, "Links to a
  target"): `?from=` the app the link was made in (bare, or with `/settings`), or an app or a view outright, one at
  most; anything else (`?from=` with a piece, `/settings` with `?app=` or `?view=`, a person's or a group's
  `/settings`) is no address. The page holds the target's `Locate` (with its ids, the same hold the full address holds,
  and beside it the objects below: a workspace's `Workspace` only where no app will draw it, neither `?from=` nor
  `?app=`), and once it answers applies the rule of arrivals (`arrivalOf`: `?from=` by `appOfLink` with the target's
  own Opens with from its path rows, `/settings` with `?from=` in that app's declared Settings piece, else the generic
  face; an app no plugin registers names none, its piece dropped), decides the full address as for any address and
  replaces the arrival address in place, once, with it: a link's click is one history step and Back one step; the
  `Locate` stays held across the replace, never a second. Denied, "Not available" shows at the arrival address. A
  correction is written only while the address is still the one decided for: Back during the read leaves the entry
  Back went to alone. A copied arrival address resolves by the facts then, for whoever opens it (a target moved since
  is found where it is now); a full address copied keeps the strict rule below.
- **The path** is every workspace id from Pi down to the target's workspace, inert ancestors included (ids aren't
  secret, section 8). A group's address names a workspace whose people list shows it, or its home (its managing
  workspace, else Pi: section 14, `Locate`'s `"group"`). After it the base reads `t`, `p`, `g`, `settings` and `-`; ids are never one of them.
- **A path that isn't the target's real path for this reader** (`Locate`'s path rows, section 14) is "Not available",
  naming nothing, exactly as a denied target: `/w/<deploy-fix>` alone is such a path. It is never rewritten, and no
  outdated link is honoured. Code holding only ids (a tool card, an inbox item, a notification) links or moves by them
  (`useLinks`, section 21, "Links to a target"): the arrival address resolves the path.
- **What the page holds before `Locate` answers**: `Locate` for the path rows, and the address's own object
  beside it, so neither waits for the other: a workspace's `Workspace` (what the view order reads; none where `?app=`
  names an app), a thing's view object where `?view=` names a kind's view (with its registered `read`, rendering nothing). The
  order and the view find them held; a path `Locate` rejects shows "Not available" as above, and the page lets go of
  them (they linger, as any reference no component uses).
- **`?app=` or `?view=`,** one at most (both: no address, at home too): what draws the main area. Every
  navigation writes the resolved one in place, no history step, so
  every history entry and every copied link names its screen, whatever the reader's own preferences. The Settings face
  carries none.
- **`?modal=`**, the address's last query field: the modal route drawn over the page (section 21, "Modal routes"), its
  id then its piece. It is no part of the page: what decides the page reads the address without it.
- **Everything after `-`** belongs to what draws the main area, **its piece** (at home too: `/-/<piece>`). A view or an
  app never writes the address: it gets its piece and a way to change it from its **host** (the page, or the view or
  app showing it in a tab or its main area; not a host as in section 1, where code runs), and declares the piece's
  shape. One that hosts others hands each the part after its own segments, through the same API, so a view doesn't
  know whether it is the page's or nested in a tab.

```ts
// /v1/web: the address, and what a view or an app gets from its host
function homePath(piece: readonly string[], app?: ViewId): string;   // home drawn by app `app`; a target's: `useLinks` (section 21)
type ViewRoute<R> = {
  readonly value: R;                                       // its own segments, parsed
  readonly inner: readonly string[];                       // what follows: the hosted view's piece
  go(value: R, inner?: readonly string[]): void;            // a history entry; `inner` omitted is []
  replace(value: R, inner?: readonly string[]): void;       // in place (a close, a resolution, a fallback)
};
type RouteShape<R> = {
  parse(segments: readonly string[]): { value: R; inner: readonly string[] } | undefined;   // [] is the start
  format(value: R): readonly string[];                      // never a segment "", "." or "..": the formatters throw
};
type OnPiece = (piece: readonly string[], how: "push" | "replace") => void;
type WorkspaceViewProps<R extends Read<typeof Workspace> = readonly [], P = undefined> =
  { readonly workspace: WorkspaceId; readonly held: Held<typeof Workspace, R>; readonly route: ViewRoute<P> };

<HostedView target={target} view={viewId} piece={piece} onPiece={onPiece} />   // host a registered view
<HostedView target={target} piece={piece} onPiece={onPiece} />   // the view the order picks in a tab, else Settings
const route = useHostedRoute(shape, piece, onPiece);                           // a typed route for a component
type ViewHost = { open(target: Target, to?: Destination): void };
<ViewHostProvider value={host}>…</ViewHostProvider>  // a host showing targets in its own parts; `useLinks().open` asks it
function usePageStep(page: AppOrTargetPage, current: boolean): OnPiece;   // a `PageView` implementation's (the kit's)
```

- **Each host keeps the piece where it lives:** the page host gives the app or the view drawing the main area the
  address's piece and maps `onPiece` onto the address (the same path, the app as the address names it or the view
  pinned); an app hands the view it hosts `route.inner`.
- **Another target:** `useLinks()` (section 21, "Links to a target"): `href` its arrival address, `open` and `replace`
  through the nearest view host. The page's host (one per page, the default with no provider above) navigates (a
  history entry; in place for `replace`) to the target's full address where its workspace is on the path the page
  still draws (no read), else to its arrival address. One owner binds it to what the page still draws, on every page,
  the chrome's own (an unknown address) too: the things layer's page hold (`PageHostBinding`; every frame
  renders the page's holds), so a caller anywhere on the page gets the same rules. A thing opened from its row
  names its view where no app draws: an opener that has the thing's row facts (kind, Opens with:
  What is here's rows, the management listing's) asks the view the order picks from them (`{ kind: "view", view }`:
  the asked view, its Opens with, its kind's first view; else Settings), so the address
  names it (`?view=<view>`) and, while `Locate` loads, the page host holds the object of the kind's view that address
  names (with that view's registered `read`), rendering nothing and committing nothing of the address, so the hold
  leaves with `Locate` and the view the order confirms finds it held; `Locate` decides: denied, "Not available",
  nothing of the view shown; another view, the address resolved and replaced in place, its piece kept for the
  confirmed view to read; inside an app the thing opens in the app (`useOpenThing`). Nothing is hidden: a reload, a
  pasted link and the click read the same address. `HostedView` passes the host down, and a host that shows targets
  itself wraps its parts in `ViewHostProvider`. (Chord React's `useHost`, re-exported by `/v1/web`, keeps its meaning: a
  Chord host.)
- **A view or app without `route`** gets `ViewRoute<undefined>`: segments the address carries for it are replaced
  away. Its types say so: an app's registration is a union (no `route`: a component of `AppProps<undefined>` and no
  `settingsPiece`; with one: `route` required, the component's `AppProps<R>` and `settingsPiece?: R`), a view's `route`
  is required where its piece's type holds no `undefined`, and `useHostedRoute(undefined, …)` answers
  `ViewRoute<undefined>`: a component claiming a piece's value with no shape to parse it is a type error. A malformed piece (a parse that fails, an id of the wrong shape) falls back to the start with a replace;
  nothing throws.

The pieces of the built-in views:

| View or app | Its segments | Then |
|---|---|---|
| the coding app (`pi.coding.app`) | `~settings`: the focus's Settings face in the main area (a place's, a session's, a thing's; section 20, "A place's Settings"); `~plugins`: the owner's Plugins page; in a session's area its focused view: `~side/<part>` the side entry `part`, `~thing/<thing>` a thing (section 20, "The session's area"); none: the main area by the focus (a session's: its transcript), its whole piece the hosted view's | the hosted view's piece (nothing after `~settings` or `~plugins`); after `~side/<part>` or `~thing/<thing>`, that view's piece |
| a session's view (`pi.transcript.session`) | its focused pane: none (the transcript), or a thing's id ([ERNDL-1429 The session grid](https://linear.app/earendil/issue/ERNDL-1429), planned) | that pane's view's piece |

**A session's panes** ([ERNDL-1429 The session grid](https://linear.app/earendil/issue/ERNDL-1429), planned; today
the view is the main conversation's transcript above its composer). The session view's grid is the transcript plus the
panes the person opened, per device. A pane
hosts its thing's first view (its kind's, else the generic Settings view) through `HostedView`, with
the rest of the piece; the address names the thing and that view's piece, never a face. One rule decides what may
render, for "Open beside", a tool card's thing name, a copied link and a live change alike: the thing's row (from
`useThings` or `useLocate`) has `letIn` and isn't hidden. A valid id that isn't open in this device's grid opens there
and takes the focus; an ineligible one (denied, gone, hidden, or a bare row, also for a manager) gets a neutral "Not
available" pane, naming nothing, until the person closes it; only an id of the wrong shape falls back to the
transcript with a replace.

**Addresses pin their screen.** Every navigation writes the resolved choice: `?app=` or `?view=` on every
address of a target and every home address (not the Settings face), `~v.<viewId>` or `~settings` in a tab key
(a denied tab key has none). An address without it (typed, Go to's input) is resolved and replaced in place, no history
step. So every history entry and every copied link names its screen, whatever the reader's own preferences; a reader
without that app or view (not installed, not let in) falls back by the order.

| Shown | Address |
|---|---|
| home, its app (the coding app), nothing focused | `/?app=pi.coding.app` |
| home, the owner's Plugins page in the coding app | `/-/~plugins?app=pi.coding.app` |
| the coding app on Deploy fix, its checklist focused in its area | `/w/<pi>/<webshop>/<deploy-fix>/-/~thing/<checklist>?app=pi.coding.app` |
| the coding app on Deploy fix, Files focused in its area at `src/app.ts` | `/w/<pi>/<webshop>/<deploy-fix>/-/~side/pi.files.pane/<machine>/home/anna/webshop/src/app.ts?app=pi.coding.app` |
| the same on a Windows machine, at `C:\Users\anna\webshop\src\app.ts` (its drive a segment of its own) | `/w/<pi>/<webshop>/<deploy-fix>/-/~side/pi.files.pane/<machine>/C:/Users/anna/webshop/src/app.ts?app=pi.coding.app` |
| a file on a share, `\\nas\docs\100%\a.md` (its root a segment of its own; in a segment a `\` is `%5C` and a `%` `%25`, then percent-encoded as every segment is, so Chord's router takes it and a reload reads it back) | `/w/<pi>/<webshop>/<deploy-fix>/-/~side/pi.files.pane/<machine>/%255C%255Cnas%255Cdocs/100%2525/a.md?app=pi.coding.app` |
| Deploy fix's own view, no app | `/w/<pi>/<webshop>/<deploy-fix>?view=pi.transcript.session` |
| Kim's invite link to Deploy fix, after the page resolved what draws | `/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app` |
| Board from Switch app at Deploy fix | `/w/<pi>/<webshop>/<deploy-fix>?app=acme.board.app` |
| Deploy fix's Settings face in the coding app | `/w/<pi>/<webshop>/<deploy-fix>/-/~settings?app=pi.coding.app` |
| Deploy fix's Settings face where no app on its path declares a Settings piece | `/w/<pi>/<webshop>/<deploy-fix>/settings` |
| the OpenAI login's Settings face in Pi | `/w/<pi>/t/<openai>/settings` |
| Anna's own modal route at her sign-ins, over Deploy fix in the coding app | `/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app&modal=pi.chrome.me/sign-ins` |

The ids are the full names, as they are, in a query value and inside a path segment (section 2, "Names"): Board above
reads `/w/<pi>/<webshop>/<deploy-fix>?app=acme.board.app`.

### Modal routes

**Problem.** Some screens belong over whatever page shows, not in its place: the person's own settings (their profile,
preferences and sign-ins), opened from the account, must not take Anna away from the session she was in, and a reload,
Back and a copied link must still show them. Example: Anna on Deploy fix in the coding app picks her name: the address
becomes `/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app&modal=pi.chrome.me`, the session under it renders nothing
anew, its transcript keeps its place; she picks Sign-ins (in place), reloads (the same), and one Back leaves her on the
session as it was.

**Rule:** a **modal route** is a page part a plugin registers, drawn over the main area by the chrome's frame wherever
the address names it, one at a time, and **one history entry**: opening it is a step, everything inside it is in place,
Back closes it.

```ts
// /v1/web/kit (only the chrome registers one yet)
type ModalRouteProps<R = undefined> = {
  readonly route: ViewRoute<R>;   // its piece: `go` and `replace` both in place (one entry per modal route)
  readonly close: () => void;     // every way out: its ×, Escape, a press beside it, a swipe
};
function modalRouteView<R>(self: FacetSelf, modalRoute: { id: ModalRouteId; component: ComponentType<ModalRouteProps<R>>; route?: RouteShape<R> }): void;
function useModalRouteHref(): (modalRoute: ModalRouteId, piece?: readonly string[]) => string;   // over the page shown
function closeModalRoute(): void;

export const MeModalRoute = chromeWeb.modalRoute("me");   // `pi.chrome.me`, a `ModalRouteId`: no view's or app's id
<a aria-label={`${name}, your settings`} href={useModalRouteHref()(MeModalRoute)}>{name}</a>   // the account
<SideNavigation.Link href={href(MeModalRoute, meRoute.format({ kind: "sign-ins" }))}>Sign-ins</SideNavigation.Link>
```

- **The address has two parts:** the page (its path and query) and the modal route (`?modal=<id>[/<segment>…]`, the
  last query field). What decides the page reads the page's part alone (`useRoute`, `usePageView`, the screen's key),
  so opening, changing or closing a modal route renders nothing of the page under it and restarts none of its effects
  (a view's boundary, the way up, an app's own); the main area is neither put back nor given the focus by it (no
  arrival: the page under it is the one drawn). That is told by the entry's screen (its key, which every modal route
  move keeps) and the page's part of the address as the frame draws them, so a traversal the browser tells by `popstate`
  alone (WebKit in the Radius shell's frame) is decided as any; two visits of one page are two screens, each put back
  where it was.
- **Its id** is a `ModalRouteId` (`<plugin>Plugin.modalRoute(short)`), a view id's characters but a brand of its own: it
  goes nowhere a view's or an app's id goes.
- **Its piece** is the segments after its id, parsed by the modal route's own `RouteShape`, as a view's and an app's are
  (a malformed one falls back to its start, in place). The value is split at its `/` as written, then each segment
  decoded, so an escaped `/` stays in its segment. A value naming no modal route readably, or an id no plugin registers,
  is a "Not available" over the page that closes as any; nothing shows while the modal routes load.
- **A failing modal route fails alone:** its boundary holds all of its code (the parse of its piece too); its failure
  shows in a frame that closes as it would, the page under it going on. Another piece (a section) tries again; a
  piece changed while it is well mounts nothing anew.
- **Opening is a plain link** (`useModalRouteHref`, under the link base): a step that keeps the page's screen (its key:
  its lists aren't fetched again) and nothing else of the entry's state, so from an open sheet the step takes the
  sheet's entry and the sheet closes, as any navigation from a sheet does. A link to a modal route over the page shown
  is followed in place (no load) also where that page is at an address the router doesn't read; a service's address
  never is the page shown.
- **Inside it everything is in place:** a link naming the modal route open over the same page (another section: a plain
  `<a href>`, copyable) is followed with a replace, decided by `navigate` from the address (the same page under the
  same modal route id), never by a mark on the link; its route's `go` and `replace` are both in place. A modal route's
  own replace (a section's fallback, a malformed piece's start) is written only while the entry it is made on still
  names that modal route, over the page's part as the entry has it then: one that comes after a Close writes nothing.
- **Closing** (its ×, Escape, a press beside it, a link to the page under it) first closes the sheets open over it,
  then goes back to the entry below where it is this very page without the modal route and of this document (a
  traversal: Forward opens it again, at the piece it was at), else replaces the entry with the page, its key kept (a
  cold link closes in place and never leaves the site). The limit: after a reload the entries below are another
  document's, and a traversal there would load the page anew, so Close replaces in place; Back from there goes to the
  entry from before the reload, the same page, once more.
- **Corrections keep it, steps drop it:** every correction of the page in place (`redirect`: an arrival address
  resolved, home's or the path's app written in, a choice on the Settings face replaced away, a moved target
  followed, a page gone up, a piece corrected) writes the page's part and keeps the modal route as the entry has it when
  the move is made, so one decided before a Close brings none back; a step to another page (a link, `navigate`) drops
  it, unless the address it goes to names one. A host's replace (the host bridge's `navigate`, whose key is the page's
  whole address) is exact: its page and its modal route as given. A typed address with the modal route's field before
  the page's own is written with it last at the page's start, no step.
- **A link followed from inside it to another page** is a step to that page: Back opens the modal route again over the
  page it was on.
- **Sheets open over it** (their stack's entry carries its address; a reload there goes back to the modal route), and
  Escape closes the innermost active thing first: a field being edited cancels its edit (the field takes the key), then
  a sheet, then the modal route. When it closes, the focus goes back to what opened it where that is still there, else
  to the main area.
- **Width:** a modal route draws its own frame by the viewport; crossing 48rem swaps it (the person's own: a modal for a
  sheet), its piece kept, what it drew inside (an open sheet, its scroll) lost.
- **The person's own modal route** (`MeModalRoute`, `/v1/web/chrome`): its head is the person (their initial, their name
  as the dialog's title); its sections, in groups under small headings: You (`profile`: their name, typed in place in a
  field of its row, their role and their groups), Your preferences (`preferences`: every `preferenceView`'s row, by its
  group, then each plugin's `preferenceSection`, the keys editor's Keyboard shortcuts among them, section 16) and
  Sign-ins and security (`sign-ins`), then Sign out (neutral; a sign-in's own Sign out, on its row, asks first and
  its act is in the danger colour, section 10; none where the page's host keeps its sign-in, `HostKeepsSignIn`). Every row of its sections is one of its own on Elanor's grid of four
  columns: a label (its line under it) over two, a column of room, the control or the value at the end (a sign-in's row
  its name and facts over three, its Sign out at the end); where the grid is narrower than 40rem (a phone) a control
  stacks under its label, a value and a row's act stay beside it. The name's field saves as it
  is left (or on Enter): a changed name that isn't empty; an empty or unchanged one saves nothing and the field shows the
  name again; a refusal shows under it, the field keeping what was typed; Escape takes an edit back and stops there.
  On a desktop a modal of one size whatever its section, as wide as its navigation and a medium content column
  (Elanor's sidebar width and 48rem, with the section's insets) and 44rem tall, never more than the window less the
  viewport's margins: the head and the groups in a side navigation at its start, Sign out at its foot over a hairline,
  the chosen section beside them under a one-line head (its heading, the close button), the start the profile, the
  chosen section's link taking the focus as it opens (also after a reload); a sheet opened over it dims it. On a phone a
  sheet at the window's height in pages: the head, the groups as rows and Sign out below them, then a section's page,
  its bar Back at its start, the section's title in its middle and the close button at its end (each a 48 px target).
- **An answer under it:** the page under a modal route stays mounted and on screen as far as the page knows, so a
  session's answer arriving under it is marked read as under any sheet or dialog.

### Back, reload, links

Back is the browser's history on every device (the browser's button, a phone's back gesture), so every Back step is an
address, desktop and phone alike:

| Action | History |
|---|---|
| open or focus a tab, switch View/Settings, the view or the app, navigate inside an app, Go to, a phone chip switch | a step |
| focus a pane by a press of the primary button inside it (its header or body; `PaneLayout`'s `onFocus` with `by: "press"`) | no step: replaced (a middle or right press: nothing); a press on a control inside it (a link, a button, an element with a control's role) focuses nothing and is that control's act alone, an open's step the only one, so Back returns to what was shown; a press in the focused pane moves nothing |
| follow a link to a target, or `open` it (`useLinks`) | a step: its arrival address, replaced in place by the full address once its `Locate` answers (the full address at once where its workspace is on the shown path); denied, "Not available" at the arrival address, Back returning; Back during the read leaves the page where Back went |
| `useLinks().replace` | no step: replaced (the arrival address, then the full one, both in place) |
| open a thing beside the transcript (it takes the focus) | a step |
| a view of a session's area in the coding app: open or focus it, an entry's `go` | a desktop's step (a press inside it: a replace); on a phone a step from or to the transcript, a replace between two views (section 20, "The session's area") |
| the agent's open of a view in a session's area (`focus: false`) | nothing |
| close a view of a session's area | a replace (the focus to its neighbour, else the transcript; on a phone the transcript) |
| close a tab or a pane (the focus goes to the next, else the host's start) | no step: replaced |
| write what draws into an address lacking it (`?app=` or `?view=`), fall back from a malformed piece | no step: replaced (`redirect`; at that address already, it writes nothing) |
| pick an app from Switch app or a tile (`?app=`), or Home | a step; moves from there stay in that app until one reaches a workspace opening with another |
| navigate to the address shown (a row of the place one is on, a link to the screen under a sheet) | no step: the entry renewed in place (a new screen, as a link to the page shown reloads it in a browser), or an open stack of sheets closes, back to the entry under it |
| a replace that would give the entry the address of the one below it (a view closed, a page gone up, a press focusing a pane) | the replace, then back to the entry below, so Back always moves. The limit: the entry it replaced stays ahead, so one later Forward lands on the screen already shown (no two entries in a row show one screen, but for that one) |
| a target shown at an address turns unreadable (deleted, archived, access lost) | no step: replaced by the nearest place above it the reader sees, its `?app=` kept |
| open tree nodes, drag, resize, collapse the tree | nothing |
| open a Settings face in the coding app (`~settings`) | a step |
| a tab's or pane's target is revoked or gone | nothing: it shows "Not available" and stays until closed; Back to a closed tab reopens it |
| a target the page showed at an address moves (it or a workspace above it), seen open or on a Back or Forward to that entry | no step: the entry replaced with the target's new path, `?view=` or `?app=` and the piece kept (nobody moved the page); the page remembers the paths it showed each target at for the document's life, so a reload, another tab or a cold link to the old path is "Not available" |
| open the first sheet or dialog | a step without a new address (below); one opened above it, or an inner one's close: nothing |
| open a modal route (its link: the account) | a step, the page's screen kept (its key); from an open sheet: the sheet's entry replaced |
| change an open modal route's piece (a section's link, the phone's Back to its list, its route's `go` or `replace`) | no step: replaced (one entry per modal route, decided from the address: the same page under the same modal route); a modal route's own replace only while the entry still names it |
| close a modal route (its ×, Escape, a press beside it, Back, a link to the page under it) | the sheets over it close, then back to the entry below where it is that page without it and of this document (Forward reopens it at its last piece), else replaced (a cold link; after a reload) |
| follow a link inside a modal route to another page | a step: the modal route dropped; Back opens it again |
| reload with a modal route open (on it, or on a sheet's entry over it) | the modal route at its piece over the page (a sheet's entry passed back to it); Close then replaces in place |

- **Sheets** are the one exception: the open sheets, a modal stack, are one history entry with the same address as the
  page under them and a marker in the history's state. `useSheet()` is the only code that pushes, leaves or reads it
  (each hook's ids its own). The first sheet's `open(id)` pushes the stack's entry and the sheet shows once that push
  was made; a sheet opened above it pushes nothing. An inner sheet's `close()` (its close button, Escape, the backdrop)
  closes only it and moves nothing; the last one's hides it and goes back to the entry under the stack. Back or Forward
  off the stack's entry closes the whole stack (with a dialog open inside another, Back closes both). A navigation
  (`navigate`, `route.go`) with sheets open replaces the stack's entry with its page (`[…, A, A+stack]` becomes `[…, A,
  B]`), the stack closing as that write lands (to A itself it pushes nothing: the stack closes, back to A); refused, the
  sheets stay open on their entry. A plugin navigates while its sheet is open, not from `ended` after it closed (that
  goes back, then pushes). A component unmounted with its sheets open or opening closes all of them (at once when it
  leaves the page; still mounted, as by StrictMode's replayed mount, at the end of that turn unless it connects again
  first), and an `open` it asks after it went (an async continuation's) opens nothing, its opener told the sheet ended.
  The opener is told once when its sheet ended, closed, cancelled before it showed, ignored while another first sheet
  waited to open or never made (the person's Back while it waited, the browser refusing it): `open(id, { ended })`. A
  stack's entry with no stack open on it is passed in the direction the person went: reached forward (Forward or a
  forward jump, landing past the entry left), the page goes on to the entry after it, else (the last entry) to the
  entry under the stack; reached by Back, a jump back, a reload or a restored tab, it goes back to the entry under the
  stack. So Forward never reopens a sheet and still reaches the page after it, and a reload never shows a stale
  dialog. A forward jump that loads the stack's entry as a new document (from the history menu, over the entry under
  it) is told by
  `navigation.activation`, which needs Chrome 123; on Chrome 102 to 122 the page goes to the entry under the stack, as
  after a reload. The one limit: the page sees only its own site's entries (`navigation.entries()`), so Forward past a
  stack's entry reaches only a page of p4's own origin; another site's page after it is reached through the browser's
  history menu (Forward goes to the entry under the stack, since a stack's entry that is truly the last must not stay).
  An address replaced or a state updated in place on the open stack's entry keeps the stack. A callback (an opener's
  `ended`, the sheets' subscribers) never runs while the operation that produced it is mid-update: it is called once
  that operation has written its state and asked its moves (also when it threw), so what it asks comes after them, and
  each on its own: a throw is reported, the next is still called.
- **One owner moves the history** (`page-history.ts`), **and only it touches navigation**: page code never calls the
  History or Navigation API's moves itself and never cancels or intercepts a navigation (no `navigate` listener
  calling `preventDefault()` or `intercept()`), so every traversal the owner starts commits unless the person's own
  Back or Forward overtakes it. Every move (a route's push or replace, the stack's entry pushed or left) goes through
  it and is made when asked: nothing waits for a paint or for a menu to close. A browser's back transition (Chrome on
  Android, Safari's swipe) may therefore show an entry as it was last painted, a menu or sheet still on it, for a
  moment: accepted. One thing waits: a traversal is asynchronous, so a move asked while one of the owner's own
  traversals is on its way (a stack's close) is made once it committed, in the order asked, a replace ahead of the
  waiting pushes so it lands on the entry the page goes to, a navigation to where it landed renewing that entry as at
  rest (no Back step repeating the screen); the person's own Back or Forward drops the waiting moves.
  A stack's push is told whether it was made in the operation that made it, never inferred from a later event. One
  owner per page: the page's entry calls `startPageHistory()` (`/v1/web`, base-internal) once before it renders; it
  starts the sheets' coordinator, then keys the entry the page settles on where it has none (read when the keying is
  made, behind a way back from a stack's entry, so the entry under the stack is keyed and an entry with its key gets
  no write); through `/v1/web`, a release has one copy of the history's and the sheets' modules. A menu's root takes
  `usePopup()` (section 18): Base UI's menus close on an item, a click outside or Escape, and with it also when the
  page traverses, so an open menu never follows Back onto another page. The page moves through the browser's
  Navigation API (`navigation.traverseTo` an entry by its key, its `navigate` event telling the person's traversals
  apart from the owner's), which p4 requires: Chrome 102, Safari 26.2, Firefox 147 or newer; a browser without it gets
  the page's message that it is too old. A traversal the browser tells by `popstate` alone (WebKit's Back in a
  cross-origin frame, as the Radius shell frames the page, fires no `currententrychange`) reaches the route, the sheets
  and the menus all the same, once. A write the browser refuses (it throws: past its rate limit, past its state's
  size) is reported, nothing more (a first sheet whose push it refuses ends, its opener told); one it silently ignores
  is outside the contract, like a veto; the moves after it are still made, and nothing is thrown to `navigate` or
  `redirect`. The page plays no animation of its own on a history step, so none doubles a browser's transition.
- **Links:** a link to a target is `<a href={links.href(target, to?)}>` (`useLinks()`, "Links to a target" above: its
  arrival address, reading nothing while it renders), a link to another address of the page's own (home)
  `<a href={href(path)}>` (`useLinkHref()`, section 18), a modal route over the page shown `<a href={modalRouteHref(id,
  piece)}>` (`useModalRouteHref()`, "Modal routes"), and nothing else, no click handler. The base's page facet has one
  `click` listener on the document (`followLinks`), which moves the page in place (`navigate`, a step) at a plain click
  on a link to an address the page can show: on its own origin (the path and query), or under the link base (what
  follows the base at a segment boundary, the base itself `/`), either way an http(s) URL and one local path the router
  reads (`//host/…`, `/x/<plugin>/…`, `/_p4/…`, `/fonts/…` never are), or a modal route over the page shown, whatever
  that page is (an unknown address too: no service's address is ever the page shown). Every other click stays the
  browser's: one it can't cancel, one a handler before it prevented, another button, a modifier key (Ctrl, Cmd, Shift,
  Alt), a link with `download` or a `target` other than its own (`_self` in any case; `_blank`: Markdown's links to the
  Pi, which open a new tab), an edited one, a fragment of this page, a link elsewhere. It never asks whether the click
  is trusted (Base UI clicks a menu item for a key) or whether the link is still in the document (a menu closing on the
  click removes it first), and reads the link base at each click. Whether a click is a step is `navigate`'s, from the
  address: a link naming the modal route open over the same page (another section) moves in place ("Modal routes").
  A link marked `data-p4-reactivate=""` can start a fresh visit to the screen shown, without another Back step. With
  no modal route on either address, the link must name the same address or an arrival with the same target, explicit
  app or view, and piece. The page renews the screen on its entry, after any sheet stack closes. A control that goes
  somewhere but is no link (a button) calls `navigate(path)`.
- **Only the focused path is in the address.** Which tabs are open and how grids are split is the person's, per device
  (below); each unfocused tab keeps its hosted piece there. A reload on the same device restores the grids and focuses
  what the address names; another device or person gets their own grids plus the named tab.
- **A deep-linked or restored tab knows only ids:** it finds its target through its path rows (`useLocate`'s
  `path`, section 14), never by paging lists: they open the tree's ancestors and name the tab.
- **Fewer ticks:** not present in the addressed workspace: denied, as any address (also a path that isn't the target's
  real path for the reader). Present but not let in on a tab's target: the tab is "Not available" with a lock and names
  nothing (title, chip and close label too): a denied target's name and kind never reach the DOM. A bare row (section
  14) opens the thing's Settings face with the reader's actions on it (Hide, Delete, Share).

### Home

`/` is drawn by an app with no path and no focus (`AppProps` `{ root: null, path: [], focus: null }`), with its piece
after `/-/`: `?app=` naming a registered app, else the install's default where registered, else the first
listed app by plugin name (section 21, "Which app or view draws"); a valid one decides without waiting for the rest. The
resolved id is written into the address in place, the piece kept (`/` becomes `/?app=pi.home.app`), so a copied home
link draws the same app for a reader whose own default is another. With no app registered home says there is nothing to
show yet, and `/` stays as it is.

**The install's default** is an owner's setting for everyone on this Pi: one row of the things store (`pi.things.home`),
read through `DefaultApp` (`/v1`), which every person holds: `app`, the id (`null`: none set). Its tick `set`, granted
to owners only (live with the owner flag), gives `setApp({ app })`, an id of a view id's characters. A session's agent
and the server hold none. An owner sets it on Pi's Settings face (This Pi's Start app: a sheet of the listed apps, the
default ✓; section 20, "A place's Settings"). A plugin's
server code may offer its app as the default (`Things.offerDefaultApp({ app })`, `/v1/server`): one write that sets it
only while none is set; a default once set never goes back to none, so an owner's choice is never replaced.

**The home app** (the home plugin, `apps/p4/plugins/home/`) is an app, `appView(self, { id: HomeApp, title, icon,
component: HomeAppView })`, and a fresh Pi's home: at its server's start the plugin offers it as the install's default
(`offerDefaultApp`, above). It draws a launcher in one centred column: the reader's initial and "Welcome, <name>"; then
"Set up this Pi", the setup cards below, each compact in a bordered box that pads it (the cards draw no padding of their
own), each card's buttons one row ending with its primary at the right; a part that draws nothing hides, a box with its
last, the group once none draws; then "Apps", every listed app as a list, the chrome's `AppTiles` (every listed app,
new apps showing up by themselves, in plugin order; each row the app's icon, title and Launch,
a link to the shown place in that app; a search above it past six apps; at home, home's own app has none, nor has
the app drawing the page). "Apps" comes after the setup only for an owner while no model provider reaches a new session
in Pi (the list the intro reads, below: nothing in the apps would answer yet), and for an owner it waits until that list
answers, so it never jumps; else it comes first, the setup under it. The setup's cards in order: Models, Radius,
restore, machines. For Pi's owner (anyone else gets nothing), the Radius plugin's `RadiusSetup` (`/v1/web/radius`),
signing this Pi in to Radius one step at a time over the Radius thing in Pi (section 15, "The Pi's sign-in to Radius"),
each step a card headed "Radius" with at most one line of words and its buttons: signed out, headed "Connect your Radius
account" instead, three short points of what it brings (this Pi linked and opened from anywhere, the Radius subscription
and model providers, the owner's machines and backups), the same OAuth `SignInForm` as Settings → Radius, and before it
Not now, a tertiary button, which puts the step off to one line on this device (the radius plugin's stored page slot
`pi.radius.later`, per person) that opens it again; signed in with remote access off, who it is and Turn on remote
access, an explicit choice (Not now the same way); signed in with remote access on, one line with the Pi's page at
Radius ("Open in Radius", or its status meanwhile); to sign in again, it says why and offers the sign-in form and
Settings → Radius. Without the Radius plugin a static About Radius card shows under the tiles instead. Before it, first,
while no model provider reaches a new session in Pi (`SessionModels` of a new session's agents at Pi complete and
listing none: the card reads that list, never a provider's models, which the picker's hooks follow), the sessions
plugin's `FirstLogin` at Pi (section 20): a reader whose `makes` in Pi offers a model provider kind gets "Models", one
line ("Sign in with ChatGPT, Claude, Copilot or an API key to start a session."; where an import is passed in, "Sign in
with ChatGPT, Claude, Copilot or an API key, or import API keys your other tools already use on this machine.") and its
ways in as one row of buttons, right-aligned: first what the drawer passes in (Home and the coding app's start), the
login import's tertiary "Use existing API keys", which opens the import in a sheet (it finds the API keys other tools
use on this machine, in the login shell's environment and the terminal pi's `auth.json`, never subscriptions, so those
tools keep working), then a muted "or", then Sign in, the primary, last, which opens `AddThing` over `ModelProviderV5`
in Pi (none passed in: Sign in alone); once a provider reaches the owner where the ask showed, "Models" and the import
stay until the page leaves, so an import under way keeps its sheet. Home keeps the box (`FirstLogin`'s `keep`): once a
provider reaches the owner it lists them, each a row with its name and Disconnect (a tertiary button: "Disconnect
<name>?", "Pi stops using this provider's models. You can sign in again any time.", then the provider thing is deleted,
as Settings' Delete does), then the same row of ways in, to add more; only there a thin line sits over the row of ways
in, a card's footer (the coding app's start shows the ask bare, no line); Home keeps every card to a short heading, at
most one line of words and its buttons; anyone else present in Pi (a reader inert there, a guest below, gets no card) a
line that the owner signs in; it goes once a provider reaches the reader (such as Radius's models). The owner's restore
of a new Pi (the backup plugin's `RestoreBackup`) has its own box (it needs no Radius: a backup in a folder restores
too): one line, "Restore a Pi from its backup", with small secondary buttons at its right (a folder; Radius, only once
the Pi is signed in to it), then the old Pi's recovery key typed there, optional, before Restore. While the Pi is new,
the home plugin's Machines card, in its own box too, lists where the owner's agents work, with Add machine. Before all
of this, a new Pi's first start opens with the Pi Roam intro (`intro.tsx`): when home opens for a reader present in Pi
while that same list is complete and lists no provider (the first-use flow will show), about three seconds of pi.dev's
block logo built from the corners into "Pi", which takes the Pi symbol's colors and moves left as "ROAM" appears beside
it, set as the Pi logo's lockup sets "PI" (the brand's lettering, outlines drawn from path data in the logo tokens'
colors, no font), fading out as the launcher's sections rise in; a click or a key skips to the fade; reduced motion
shows the last frame alone. It plays once per person and device: its end is kept in the home plugin's stored page slot
`pi.home.intro-seen`, so a reload or coming back to home skips it. Not yet: the app and plugin builder, tiles for
providers, people and groups, a tour of the tiles.

Start in (section 16) redirects only a page load that starts at `/`; navigating to `/` inside the page (⌘K's
Home, closing the last tab at home, Back to a home entry) shows home, resolved as above.

### A target's views

A target's views (`useViewChoices(target, where)`, `/v1/web/kit`): for a workspace its workspace kind's own views, the
all-workspace views offered on its kind, those offered on every kind, then Settings, each once; for a thing its kind's
views, then Settings; for a person or group their views only. No menu lists them: a place picks the
one it opens with on its Settings face (Opens with, section 20 "A place's Settings"), an address names one (`?view=`,
which means no app: a link, the agents' `open`), and the title bar of a page no app draws switches to Settings with its
⚙ and back with × (section 21, "The chrome"). **Settings** is the base's Settings face (`…/settings`, `~settings` in a tab)
and stores nothing. Home has no views.

### The pane grid

`PaneLayout` (the layout plugin's `pi.layout.panes`, section 18) is the one pane grid every view uses: splits and tab
groups on a wide viewport, chips on a phone, by the viewport (section 18; a grid in a 300 px tab on a
desktop still splits). Each pane's body is a query container (`container-type: inline-size`), so a view's `@container`
rules follow its pane's width, not the grid's. **Grids nest:** a view in a tab keeps its own grid, the outer grid never
absorbs a hosted view's panes, and a drag stays within its own grid (drop targets are scoped to their layout). Each
group has a band of tabs along its top, a group of one pane its one tab too, also a pane alone in its layout that can't
close; groups are set apart by hairlines. A tab is the pane's icon (`Pane`'s `icon`, if it has one), its title and its ×
where it closes; the tab in use stands on its content, the band's foot hairline tracing its edge, and only in the group
holding the focused pane also has Elanor's subtle selected fill and its title at full strength (no other mark of the
focus). The person focuses a pane by its tab
(on a phone its chip or a swipe to it) or by a press inside it with the primary button (a middle or right press moves
no focus), its header or its body (a grid nested in it included); the grid tells its host
which (`onFocus(pane, { by: "tab" | "press" })`): a tab is a history step (the host pushes its address), a press moves
the focus in place (the host replaces it), and a press in the focused pane tells nothing. A press on a control inside a
pane (a link, a button, a select, a summary, a button-like or check input, an element with a control's role: `button`,
`link`, `treeitem`, `tab`, `menuitem`, `option`, `checkbox`, `switch`, `radio`; a text field is no control) tells
nothing: it is that control's act alone, so an open's step is the only one, whenever the open lands (also after a read),
and Back returns to what was shown; a press on a control that opens nothing leaves the focus where it was. An open made
by a plain element with a click handler keeps the press's focus, its replace first, so Back from what it opened skips
the view shown before: an open control is a link or a button. A press in a grid nested in a pane focuses from the inside
out: the inner grid tells its host first, then the outer one, so the outer host replaces once, with the piece the inner
pane has then; a nested grid's tabs and dividers are its own (a nested tab's click focuses through its host's step, a
nested drag or resize moves nothing). A pane has a header row (`Pane.header`) and may be new to the person
(`Pane.unseen`: a dot on its tab or chip). **A group may have one pending tab** (`PaneGroup.pending`, in the tree, so
any host has it): a preview, its title in italics as a code editor's preview tab. `openPending(tree, pane, group)`
opens a pane as a group's pending tab, in the place of the one pending there (closed: the answer's `replaced`, which the
host drops), else as its last tab; `markPending(tree, pane)` makes a pane a host placed by its own rule (a new group)
pending; a double-click on the tab or a double tap on its chip keeps it, which the grid hands its host as an edit
(`keep`), as a close or a move of it ends it; a pending tab moved or split off into a group without one stays pending
there. Tabs close by ×, middle click, a tab's context menu or the band's ⋯ (the tab
in use: Close, and with more tabs Close others, to the right, all); an overflowing band shows "+n"; a host may show
something of its own right after a group's tabs (`groupEnd(paneGroup)`, kept in sight however many tabs: the coding
app's "+" adding a view to that group; on a phone the shown pane's group's, after the chips); a host may accept
drops from outside (`onExternalDrop`, a typed payload: a tree's nodes through `startPaneDrag`; a grid whose tree has no
tab at all draws its one empty group, so the first tab may come by such a drop). A drag moves the arrangement only: its
release makes no tab press, also back on its own tab. On a phone a swipe acts on the innermost grid under the finger
only. A group shows its active pane only (another tab mounts when chosen); a pane whose group moves in the tree (the
other side of its split closed, a split made around it) stays mounted, its view's state kept. A pane the host hands with
`keepMounted: true` (the coding app's session area does for a thing whose view declares it, section 5, from the view's
first drawing) stays mounted while another tab of its group shows (on a phone, another chip), hidden and left in place in
the document (a frame moved there would load anew), until it closes: for a view whose state lives only in the page (an
HTML widget's frame keeps its document), at the cost of what it costs while hidden. Its header mounts only while it shows.

**Edits by ids.** The host hands the grid its whole tree, also where it doesn't give a pane the tree names (a view
whose plugin is away): the grid draws no tab or chip for such a pane, a group none of whose panes it is given takes no
room (nor a split none of whose groups shows, nor the divider beside it), and a group whose active pane it isn't given
shows its first given tab. Every change the person makes comes back as one edit by ids, never as a tree:

```ts
type PaneEdit =
  | { kind: "activate"; pane: PaneId }                                          // a tab, a chip, a swipe, "+n"
  | { kind: "keep"; pane: PaneId }                                              // a pending tab kept: a double-click
  | { kind: "move"; pane: PaneId; paneGroup: PaneGroupId; before: PaneId | null } // into a band before a tab
  | { kind: "split"; pane: PaneId; paneGroup: PaneGroupId; edge: PaneEdge }      // onto a group's body near an edge
  | { kind: "resize"; direction: "row" | "column"; first: PaneGroupId; second: PaneGroupId; share: number }
  | { kind: "zoom"; pane: PaneId | null };                                       // the pane's group zoomed; null: none

// A grid in a stored page slot of the host's own, or in React state: both setters take an updater.
const [tree, setTree] = usePageSlot(Grids, key); // or useState<PaneNode>(paneTree(panes))
onChange={(edit) => setTree((now) => applyPaneEdit(now, edit))}
// A host that writes its grid from elsewhere too (the coding area's opens) applies the edit to its own latest value.
```

The host applies it to its tree as it is then (`applyPaneEdit`), so an edit made while panes are hidden keeps them, and
one made while the tree changed (the agent opening a view during a drag) keeps what changed. A move names the tab it
lands before (one that left the group by then: last); a resize names its split by a group on each side and moves only
the room of those two children (`share`, the first side's part), a hidden child between them keeping its share. A group
made after the edit never answers to its ids: every group a change makes gets a fresh id, never one a group had before.
An edit whose pane or group is gone, or whose groups no longer sit on two sides of a split of its direction, leaves the
tree as it is (`applyPaneEdit` answers the tree itself, so a host can skip the write). A drag shows its move live and hands
its edit once, at release; a drag under way when the grid unmounts hands nothing. A close is no edit: `onClose(panes)`,
as above.

**Zoom and neighbours.** One group of a tree may be zoomed (`PaneGroup.zoomed`, set by the `zoom` edit, `zoomPane`): the
grid draws it alone, the other groups kept mounted out of sight (their views keep their state), until the focus moves to
a pane of another group of the tree, when the grid hands its host the zoom's end (`zoom` to none). The zoom is the
tree's, not a prop: every host already keeps its tree and applies every edit as it comes, so a host does nothing for it,
and it lasts as the rest of the arrangement does (a reload, a plugin reload); a tree stored before reads as none
zoomed. Which group lies beside another is the tree's too (`neighbourOf(tree, pane, direction)`, `left`, `right`, `up`,
`down`): the groups laid out in the unit square by the splits' shares, of those whose facing edge meets the pane's
group's, the one sharing most of it; the grid asks it of the groups it draws (`keepPanes`), never of the page. A press
inside a pane that lands on nothing taking the focus itself (a field, an editable element, a control, an element with a
tab index of its own) focuses the pane's body (no tab stop, `focus({ preventScroll: true })`; the body is the pane's
command scope too), so the keys and the scrolling keys act on the pane pressed; a field, the composer and a terminal
keep the focus they take. The other way round, the page's focus follows the host's: once the host focuses another pane
(a person's open from the menu, Back to another pane) while the page's focus is on nothing or in another pane's body of
the grid, the new pane's body takes it, so the keys act where the person now looks (a terminal's pane hands it on to the
terminal's field, but on a touch screen); a focus elsewhere (a tab, the rail,
a field of the pane focused) stays, and an open without the focus (an agent's) moves nothing. The grid's commands
(section 21, "Commands and keys", "The pane grid's commands": focus,
split, close, zoom, tabs, move) act on the innermost grid around the focus through the same props: the host's
`onFocus`, `onClose` and edits.

A grid's layout is the person's, per device and host: a session's area per session (dropped when the session is met
archived or gone). Each host keeps its grids in a stored page slot of its own (section 18, page slots), a part per grid,
read back through `parsePaneTree` or a `parse` of the host's own over its shape (the coding app's `pi.coding.area`,
`area-grid.ts`'s `parseAreaGrid`): in page state for the page's life (a plugin reload keeps it) and one browser-storage
record per grid, read in the render that first meets its part once the person is known, so a host never shows `initial`
over a stored grid; met again on a part, the page's value, another browser tab's later write counting from the next
page. A record whose target is denied when met is dropped (the part's `remove`); on a quota failure the person's records
are evicted least recently used first until the write fits, and if it never fits they are written back and the grid
stays in page state. Nothing else bounds the records: a host drops a record whose target it meets denied, and the
eviction bounds the rest (a session never opened again).

### Plugins

The owner's Plugins page (`PluginsPage`, the chrome's component; the coding app hosts it under its own header at
`~plugins`, opened by the Plugins chip, Pi's Settings ("This Pi → Plugins"), ⌘K's Plugins, and, for an owner, Plugins
in the corner button's menu and the phone's apps sheet, and "Open Plugins" on home with nothing to show): one row per
plugin by its title (its
`pluginTitle`; one without a title its folder's name in words), its state at the end only when it isn't simply running
(needs install, failed, changed: the first that applies, so a failed build Chord keeps dirty reads "failed"), each
opening its sheet: its state, its facets, its folder (its root's path and its own, a `PluginPath`), and each failure's
lines on each host that runs it as Chord gives them (`file:line:column: text` where the build located it). Above the
list, Apply while there is something to apply, and "Restart needed" with the files while base code changed (section 2;
the marks show what the last apply compared, so a code edit after a comment-only edit of a file shows there once
applied; while a file of the page's base is among them, an apply publishes no page scripts: its page step fails "base
code changed: restart first", then those files), with a **Restart** button under it where a supervisor runs the server
(`supervised`: `p4 start`; a server in the foreground, `p4 server`, would only stop, so it offers none). Restart asks
first in the one confirm (`ConfirmSheet`: "Restart the server?", Cancel, Restart), then calls `restart()`: the server
answers, closes and exits `RESTART_EXIT`, its supervisor starts it again at once; the button says "Restarting…" until
the page is back on the new server (a page whose base changed reloads, Chord's rule; otherwise its link reconnects and
the row is gone with the changed files).
Session workers resume through Durable. A session's agents holding Work on This device apply and restart the same way
through their tools (section 6, "The control plugin's tools"). After it, discovery's problems and the last apply's
outcome per host (the server, each worker, the page build). Anyone but an owner sees nothing there and never holds
`pi.control.plugins`. A failed build keeps the old code, so every view keeps its last good code; the owner sees the
error on the page and in the title bar's chip ("Apply failed"). The state is the base's (`ServerRuntime.plugins`, read
only for server code; its shapes `ApplyRecord`, `HostFailures`, `PluginRow`, ... in `/v1`); the control plugin only
shows it to the owner. The data is the owner's remote object `pi.control.plugins`
(the control plugin's contract, version 4, admitted for the owner only with `admitOwner`, section 10): `plugins` (each
plugin folder the selection judged as a `PluginEntry`: its Chord name and root, origin, its manifest's display fields,
how many warnings, how many of its requirements are off, its state by `entryState`, the one rule
(`/v1/server/control`: refused, refused but still running, shadowed, off, off or on while a switch still owes it, else
needs install, failed, changed, loaded) and its switch; 200 at first, `more()` loading the next) and
`problems` (followed only while followed: the page's hold names both, the chip neither, so it never gets them); one
plugin's `details(key)` (its warnings, `requires`, who requires it, its folder), `file(key, file)` (its README,
CHANGELOG or a topic, read now through the base's reader) and `topics(key, after)` (500 at a time); `marks` (`dirty`,
`install`, `set`, and `base`, the changed base files; the base starts recording its bases when the owner first holds it,
so a base edit is named before any apply), `failing` (each plugin failing now on each running host, with its lines,
from the base's `failures`: an entry for every host
that runs, by a tagged identity (`RunningHost`: the server, the page once its first set is published or an owner's page
reported a plugin failing to load, or a session's worker, so a session named `server` is a session), holding what that
host last reported. Each report is the host's complete list of plugins failing there against the set it was told to run:
its start's, and each apply step's (the server's reload, the page's publication, a worker's reload, or a worker's skip
because it already runs the set, with nothing failing), so the latest one replaces the entry. The page's entry also
holds what the owner's pages report failing to load there (a web facet that built but throws in the browser, its first
line `failed to load in a page: …`; `pi.page-plugins`, the base's, owners only, a report of anyone else refused), for
the plugins the pages are served (a report of a plugin removed meanwhile is dropped): kept per plugin, a page's latest
lines winning, until an apply's page step publishes another script of that plugin, which the pages then load and report
again if it fails; while the plugin's rebuild fails (the pages keep its last script) its build's failure shows alone and
the load failure is kept for when a build stands. The server's log tells each such failure once, and the next apply's
record lists those it kept in its page step. A plugin taken out of the set is in no later report; a host started after a
step keeps its own start's report; a worker's exit removes its entry. Each worker report names its worker's number: the
server's monotonic clock when the runner (or a wrap, in its `start` on the server) started it; a session runs one worker
at a time, so its next worker's number is higher. Reports of two workers of a session may arrive in any order (a wrap's
channels): a report of a lower number than the entry's (a late one of a worker that crashed or was replaced, its start's
included) is dropped, and only the current number's exit removes the entry, the number with it; a dead worker's late
start report after its successor exited shows it again only until its own exit, which follows it. The list is published
only when it changed: a host came or went, an entry moved, or an entry's list changed (compared plugin by plugin and
line by line); a session's next worker with its predecessor's list, its entry last already, only raises the kept
number), `lastApply` (history: each host's outcome with its failures' lines, the step that
stopped it, `restartNeeded` and `comparison`, recorded by the base's one apply path, which `apply()`, `p4 apply` and an
agent's shell share, in the data directory, so it outlives its requester and a restart; a requester gone after the
rollout's first step leaves the rollout to run to its end, recorded), `apply()` (answering the record's `seq`) and, from
the contract's version 2, `supervised` and `restart()` (refused `unavailable` where no supervisor runs the server, and
where the server would not start on the checkout as it is now, below; else it answers and restarts the server once the
answer is out). The chip and the rows read a plugin's state with one rule, `entryState` (above): what fails now is
every running host's current failures (the record is never read); a chosen plugin's state is needs install, failed with
`changedSince`, changed or loaded. The page counts Apply's changes over the whole marks and what fails over the whole
`failing`, never over the rows loaded so far.

**A plugin in its own repository** (ERNDL-1667, planned; the guide is `docs/writing-plugins.md`): `p4 plugin new
<folder> --name <name> --description <text> [--title <text>] [--p4 <release folder>]` writes the repository the agents'
`pi__control__plugins__new` writes (section 6, "The control plugin's tools": through the running Pi, or in its own
process when none runs, saying to install it after a start; `--p4` takes a local release's tarballs as the dependency,
before p4 is on npm); `p4 plugin check [<folder>] [--json]` reads a repository's files only and lists what breaks the
rules (each plugin's manifest and its maker's name, the package's `type`, `exports`, peer range and dependencies, the
README's title), exit 1 on an error (built: `checkPluginRepository`, `src/plugin-kit/check.ts`, behind the command's
`p4 plugin <verb>` dispatch, `pluginCommand` in `src/bin.ts`). The
example `examples/hello` is the scaffold's output, kept equal and tested.

**A restart never starts a checkout that would not start.** A checkout's server restarts on the files on disk now: an
agent that checks out a newer commit without `npm ci` and `npm run build`, then restarts, would start a base importing
a built file that isn't there, and the server would die before it served. So every restart for a base change (the
owner's `restart()`, the agents' tool, `p4 restart`) first asks `ServerRuntime.startCheck(ctx)`: `{ kind: "ready" }`,
or `{ kind: "unbuilt", problems }`, each problem saying what to run; refused, the server keeps running. It checks, in a
few seconds, that the packages are installed as `package-lock.json` says (against npm's `node_modules/.package-lock.json`;
a package optional on another system aside), that no built file of a workspace package the server's or the workers'
base loads is older than its source (each package's build rewrites all its outputs), and that the server's command
(`--version`) and the workers' entry load in a child process with a start's Node and flags. A release is always ready:
its code changes only by an upgrade. What the check can't see (a start step failing: a store, a migration, a port) the
supervisor meets: a start that dies before it serves (it told its supervisor it listens), once an earlier start of that
supervisor served, is started again after 1, 2, 4, 8 and 16 s, then the supervisor gives up; a first start that never
served still ends it at once (a busy port, another server). The same command line: the supervisor holds no older copy
of the code, and a checkout's files are what is on disk. The start that serves gets the failed ones
(`ServerRuntime.failedStarts`, with `log`): `p4 status` lists them, and the agents' restart says them.

**The manifest's judgement.** At each discovery the base reads every folder's `plugin.json` and maker through its one
reader of a plugin's files (`readPluginFile`, `/v1/server`: by what the file is, never a path; its real path inside the
plugin's folder; read within its bound) and judges them all at once by the rules of `plugins.md` §1, "The manifest". The
judgement is published before anything reads it: the server's start awaits it before it loads, and an apply's steps
await their discovery's before they reload. `ServerRuntime.plugins.discovery` follows the rows (`PluginRow`: every
folder, chosen, refused or shadowed, with its manifest, warnings, verdict and switch); `plugins.rows()` looks them up
synchronously (`PluginRows`: by name, by Chord name and root, who requires a name, where a plugin's files are, and what
a by-name action may take: `scopeOf`, refused `moved`, `ambiguous` or `shadowed`, so no scoped action moves a name to
another folder); `plugins.applied` follows which folder each host kind runs under each Chord name (`AppliedIdentity`:
each kind's first set, then what each rollout delivered there). Every signed-in person reads one chosen plugin's
manifest fields by name (`PluginInfo`, the things layer's) and the names of the plugins that are off (`OffPlugins`).
Refused and shadowed folders still load until Chord's selection hook excludes them ([ERNDL-1839 Chord: load a
selection](https://linear.app/earendil/issue/ERNDL-1839), planned).

**On and off** ([ERNDL-1666 Turn any plugin off and on in Pi's Settings](https://linear.app/earendil/issue/ERNDL-1666),
planned). Any plugin that isn't required can be turned off and on again, without a restart.

- **Which plugins load:** for each plugin that passed the manifest's rules, the strongest source that says something
  wins: required (the base's set, the device policy's `required` and its sources, and their requirements: no switch,
  "Required", "Required by device policy (…)", "Required by acme.tools"); the device policy's `deny` (off, no switch:
  "Off: set by device policy (…)"); the base's always-on list (`ALWAYS_ON`: `pi.backup`, "Always on: backups need it",
  a disabled switch: switched off, nothing would trim its stores' outboxes); the Pi's `pi.json` `plugins.off` /
  `plugins.on` (a disabled switch, "Set in pi.json"; a change of the file applies live); the app's switch; the
  manifest's `"default"` (`"on"` when absent). One pure rule, `selectionOf` (`src/plugin-switches.ts`), runs in the
  discovery's `select` hook and answers the rows, `p4 plugin list`, the agents' rows and a switch's check. The device
  policy's file has no on/off of its own: `deny` and `required` say it.
- **`requires` prompts, it never excludes:** turning a plugin off asks to turn off the selected plugins that need it
  (one confirm, "Also turn off Coding and Documents (they need it)", checked; unchecked switches the named plugin alone,
  `others: "leave"`); turning one on offers what it needs. A plugin whose requirement is off runs without it (its holds
  wait `not_served`), its row "Needs 1 plugin". A requirement denied, locked or missing, or a dependent required or
  locked, refuses the switch with why. A switch is checked whole and is all-or-nothing.
- **Where the switches live:** the base's local `pi.plugin-state.store` in the server store (table `switches`, beside
  the plugin sources' tables), written by the base only, and read in SQL on the closed store before the first
  discovery (`readSelectionStore`, after its tables' records in Chord's catalog are checked), so a backup carries it.
- **One ordering point** (`PluginChanges`, `ServerRuntime.plugins.change`): a switch, a `pi.json` generation, a plugin
  source's publication, a row's "Check again" and Apply run one at a time, each to settlement in the server's own
  context: its write, the switch projection published, what it owes, a targeted apply of everything owed
  (`Applying.applyOnly`, recorded as `ApplyRecord.scope`), and the debts paid only by the delivery evidence (the build
  and every host's outcome). The caller's context bounds only its wait: a committed switch is always delivered or stays
  owed. The answer (`ChangeAnswer`) is `refused` (nothing written), `delivered`, or `owed` (written, not removed or
  running everywhere yet: "Off · not removed everywhere yet", "On · not running everywhere yet", which Apply or the same
  switch again retries). Built so far: the queue with Apply and source publications in it, the owed repositories
  (`ServerRuntime.plugins.owed`) and `ServerRuntime.plugins.change({ kind: "source", … })`, whose rollout is the full
  apply until the targeted one lands (base.md, "One ordering point for what runs"), its `ChangeAnswer` `delivered` or
  `owed` (the switch adds `refused` and each named plugin's state, with the next `ServerRuntime` version); the rule
  and a switch's check (`selectionOf`, `proposalFor`, `ALWAYS_ON` in `src/plugin-switches.ts`; the shapes
  `PluginSwitch`, `SwitchLock`, `RequiredWhy`, `SwitchRequest`, `Blocker`, `SwitchRefusal` in
  `src/api/v1/shared/plugin-state.ts`), in discovery's hook (`src/selection-hook.ts`) over the start's stored switches,
  the Pi's `pi.json` and the manifests' defaults (no switch of a plugin yet); the quiet hosts' rule (`aboutExcluded`,
  `src/excluded-names.ts`), not yet in the reporters.
- **The page:** rows grouped by origin (Earendil, Installed, Yours), each with its switch (none for a required plugin,
  disabled for a locked one) and ⋯ opening its sheet, in a stable order (failed first, then by title: a row never moves
  under the finger); "No changes pending", or Apply with its count (`ControlPlugins.toApply`).
- **Quiet hosts:** the server, every worker and the page drop `registry_undeclared` and `unbound_long` reports about a
  name of a plugin excluded on purpose (`aboutExcluded`), read from the choices of the discovery Chord installed; the
  page gets the names from `OffPlugins`. Connected pages converge at the page step; a page cached offline runs its
  cached set until it reconnects.
- **The command:** `p4 plugin on|off <names…> [--only]` and `p4 plugin list [--json]` ask the running server (a
  stopped Pi: start it, or set `plugins.off` in its `pi.json`).

### Plugin sources

A plugin comes from the shipped root, the owner's plugin folders, or a **plugin source**: an npm package, a git
repository or a folder on the server's computer, holding one or more plugins (its `chord.plugins`, as pi's packages).
The base parses what people write (`src/plugin-sources/source.ts`, a trust boundary: a file, the command line, a page,
an agent):

| Written | Kind | Pinned | Key (`PluginSourceKey`) |
| --- | --- | --- | --- |
| `npm:@acme/polls@1.2.0` | npm, exact version | yes | `npm:@acme/polls` |
| `npm:@acme/polls@^1.2`, `@1.x` | npm, range | follows the newest match this p4 runs | same |
| `npm:@acme/polls@next`; `npm:@acme/polls` | npm, dist-tag (`latest` when none is written) | follows the tag | same |
| `git:github.com/acme/suite@v3`; `…@<40 hex>` | git, a tag; a commit | yes | `git:github.com/acme/suite` |
| `git:github.com/acme/suite@main`; no ref | git, a branch; the remote's `HEAD` | follows it | same |
| `…@heads/x`, `…@tags/x` | git, a branch or a tag named so | as above | same |
| `https://…`, `ssh://[account@]host[:port]/…`, `account@host:path` (each with `@ref`, `git:` optional) | git | as above | `git:<host>[:<port>]/<path>` |
| `/abs`, `~/x`, `./x`, `../x` (from the folder of the file listing it, or the command's working directory) | folder | watched: edit, then Apply | `dir:<real path>` |

A credential is refused, never stored: a URL with a user part or password, a query or a fragment ("credentials go in
git's credential helper or your ssh agent, never in the source"), as is anything that would reach git or npm as an
option (a leading `-`). What is stored is the **lossless request** (`requestOf`): the source rewritten canonically with
everything that selects what is fetched (an npm name and want; a git transport, account, host, port, path and ref as
written; a folder's path), which parses back to the same source; a changed transport, account, tag or branch is a
changed request with the same key. Each source is shown and answered everywhere as one **label** (`sourceLabel`):
`npm:@acme/polls@^1.2`, `git:github.com/acme/suite@v3`, `~/code/my-plugin`; the configuration's display of raw
`pi.json` entries uses `sourceLabels` ("invalid source" for an entry that is none, never its text). A git branch and a
tag of one name are refused when resolved ("write heads/main or tags/main"); only a full commit is a commit.

Each source is one symlink in the Pi's sources root, named `<kind>-<slug>-<hash>` (`npm-polls-5x2kq7c4ma3ft`: the
key's last segment in lower case, at most 32 characters, and 65 bits of its SHA-256 in base32), so its plugins are
named `npm-polls-5x2kq7c4ma3ft` or `git-suite-…/polls` in Chord; people see each manifest's title. The pattern is
reserved: a top folder so named in any other root is left out. A source holds repositories only: a folder of several
(`folderKind`) is refused for the owner ("add each repository, or put them in your plugin folder").

Versions are the base's (`semver`): a plugin package declares the p4 it runs on as the peer range of
`@earendil-works/p4` (a range that doesn't admit the running p4, prereleases included, refuses the install; none is a
warning). In `/v1`: `PluginSourceKey`, `SOURCE_TEXT_MAX` (4,096 characters: a source's text where it crosses a wire),
`SourceLayer` (`admin`, `file`, `app`), `Artifact` (what a source resolved to: an npm version, a git commit with the ref
it came from, a folder) and `shownVersion` (an npm version, a git tag, or a short commit), `UpdateCheck` (`current`,
`available` with a newer one this p4 can't run beside it, `blocked`, `failed`), `SourceOutcome` and `Rollout` (what a
change did to each source, and how its batch rolled out), and `changelogSince` (What's new: a CHANGELOG's entries above
a version's `## [x.y.z]` heading).

The list has three layers, merged by key, admin over file over app: the device policy's sources, the Pi's `pi.json`
`plugins.sources` (a relative folder from the file's folder; followed live: each generation makes the list again, and
the base reports each entry as applied, held, waiting or not applied, never quoting a refused entry) and the app's own
list. Each source is one link in the Pi's sources root (`<data>/plugin-sources/`, a plugin root between the shipped and
the owner's ones), pointing at a fetched copy outside every root (`<data>/plugin-copies/<id>/package`) or at a folder
source's folder; the base's tables `sources` (the app's list with the artifact the owner approved) and `source-records`
(what each source resolved to, a retry's target, a pending change) are read below Chord at the start. A start links what
the records allow to run (a lost link comes back; a recorded artifact whose copy is gone is fetched again exactly, never
a newer one; an owner's copy never serves as the device policy's), then its first turn in the change queue commits the
start's record changes and sweeps every copy no link points at; old copies stay until then.
`ServerRuntime.plugins.sources` (`/v1/server` `PluginSources`): `listed` (the list, `starting` until the start's commit
and sweep are done), `request(text)`, `stage(request)` (the inert preview: fetched and checked, nothing run, no
dependency installed), `submit(changes)` (`add`, `update`, `remove`, `follow`: dependencies installed, then at its turn
each change checked again, also its plugins with the plugins found now by the selection's rules (a change whose plugin
wouldn't be chosen is refused), the passing ones committed in one transaction and their links flipped; only a changed
link is rolled out), `discard` and `check` (an update check: reads only).

(ERNDL-1737, planned) The admin's sources installed at the start before discovery and the required plugins' part of a
change's candidate check; update checks' schedule (at the start, daily and by hand); the control plugin's
`pi.control.sources`, the Plugins page's source parts and the chip's `updates`, `p4 plugin
install|remove|update|retry|check-updates|sources`, and the agents'
`pi__control__plugins__{sources,install,remove,update,retry,check_updates}`.

A plugin's docs are its `README.md` and `docs/<topic>.md`: the files its page shows people, and what a session's agents
read with the docs plugin's tools (section 6, "Who the agent is, and the docs"), by the plugin's name
(`pi.markdown-documents`, `pi.markdown-documents:sharing`), with its manifest's title, description and its state on this page.

### The chrome

A shell around whatever app or view the address shows: the window's one title bar (its own items: the owner's Plugins
chip, the connection while not connected, the account; an app's items where it gives any), the corner button for a view
that takes the whole page (`area: "page"`), and the area the view draws in. It asks the page host once
what the page shows (`usePageView`), so it knows the view's
area before the view renders, and `PageView` renders it; an unknown path is its own, and home without an app says there
is nothing to show yet (to an owner with "Open Plugins": no app is there to reach the Plugins page from). Over
whatever it shows it draws the modal route the address names (section 21, "Modal routes"), from the page's start, in every state of the frame (a whole-page view, an app hiding the chrome, the first load). The
chrome knows nothing of apps beyond the routes and views above. The chrome is the page's root (`PageRoot`, the base's
one slot): when its web facet failed to build, threw in this browser or isn't installed, the base page shows a notice
instead (no plugin named, the repair at the command line: `p4 status` and the server's log say what failed; fix it,
`p4 apply`, reload).

- **The title bar** is the window's top row, one per window, the chrome's at both widths; no app or view draws one. In
  the apps it lies in the titlebar area beside the window's controls ("In an app's window" below), in a browser and on a
  phone it is an ordinary top row. It names nothing itself: no π, no app switcher, no app's or screen's name (an app's
  own rail says where the page is; apps are switched from the main area, ⌘K and the host's Back and Forward, "Switching
  apps" in apps.md). In order: the page's items, ⋯, the chrome's end items (the statuses and the account, never folded),
  the same for every app; there is no title. An app may put items in it (`TitleBarItem`, section 18; the coding app only
  ☰ on a phone): an item renders where it is declared, so it keeps its context, and leaves an inert marker there (a
  `<template>`); the bar shows the items in tree order by their markers (an app frame's before its screen's, wherever
  they mounted), each in a container of its own; what doesn't fit folds into ⋯ from the end, the deepest and last
  declared first, the frame's last, so the frame's items keep their place from screen to screen. An item is measured
  while it shows, a folded one keeps the width it had; the bar measures again as it or the chrome's items change size,
  and in the next frame as an item does. ⋯ is a popover on a desktop and a sheet on a phone (a history entry; it closes
  as the viewport crosses the phone's width and once nothing is folded); the folded items' own containers move into it
  as it opens, so they keep their state, and a press of a button or link there closes ⋯ first, but for one opening a
  popup of its own (`aria-haspopup`). One rule at both widths: no slot, order or priority; an app gives the same items
  at both. Only the page's top view fills the bar: an item in a hosted view renders nothing. A whole-page view and an
  app hiding the chrome get no bar. Open ([ERNDL-1749 p4 title bar: follow-ups and open
  points](https://linear.app/earendil/issue/ERNDL-1749), planned): the Radius shell's own switcher takes the area's left
  180 px (an app's items at the row's start go right of it, or Radius gets a design of its own); in macOS full screen
  with the transparent bar the bar's buttons get no hover or tooltip (a native limit); a folded item shows in ⋯ as in
  the bar (an icon button with no label), not as a menu row.

- **Switching apps:** the bar has no switcher. Every listed app (`appView`'s `listed`), in plugin order, by its
  title and icon, the home launcher among them, is offered by ⌘K's Switch app, the home app's tiles (`AppTiles`),
  `AppCannotShow`'s ways on and the corner button's menu over a whole-page view; Home by ⌘K's Home, the corner button
  and the host's own (the macOS app's). Each entry goes to the current path with `?app=`, whatever Opens with says
  there (with no path, home with `?app=`): this place in that app; moves from there stay in it until one reaches a
  place opening with another app (section 21, "Where a move inside an app goes"); a tile or a menu entry is a link (a
  plain pick navigates on the page; a Ctrl, Cmd or middle click opens it elsewhere, a plain `href`). They read only
  page-wide holds (the `Apps` registry), so opening them fetches and mounts nothing and a page's reload costs no wave.
  Pi's Settings are reached as any place's (in the coding app the rail foot's ⚙), the install's start app among them
  (section 21, "Home"). The account's name truncates within the bar, which stays one row, its text whole as its
  accessible name.
- **A page no app draws** (a thing, a workspace, a person or a group opened alone) gets no name in the title bar: its
  view names it as it draws it, and its Settings face (`/settings`, or ⌘K) draws its own head with its way up
  ("‹ <parent> Settings"), the name renamed in place there. No other view here: the app's rail and the address are the
  map.
- **The Plugins chip** shows the owner, as a status, the first that applies: "Apply failed" (plugins failing now, how
  many, by the control plugin's rule), "Device policy has a problem" (the next start would refuse the device policy's
  file: [ERNDL-1843 The admin's plugins section](https://linear.app/earendil/issue/ERNDL-1843), planned), "Restart
  needed" (base files changed), "n plugins changed" (changed or needing install), "n plugin updates" (plugin sources
  with an update: [ERNDL-1737 Install plugins from npm, git or a local
  folder](https://linear.app/earendil/issue/ERNDL-1737), planned), else nothing. It sits in a link to the Plugins page
  in the coding app (`/-/~plugins?app=pi.coding.app`, built from the app's id as data, `homePath(["~plugins"],
  CodingApp)`; a history step; the link takes the status's name); on a phone compact (its icon and "1 change" or
  "Restart", the full words its accessible name). A person who isn't an owner never holds `pi.control.plugins`.
- **The connection** is a chip in its colour (connecting, offline) with its word, also its accessible name as the
  Plugins chip's is, shown only while not connected, at both widths.
- **The account**, the bar's last item for every app, is the person's name (on a phone their icon), a link opening their own modal route over the page shown
  (section 21, "Modal routes"; a history step), named by their name and what it opens ("Anna, your settings"); no menu.
  Sign out is in the modal route (section 10): at the side navigation's foot on a desktop, below the sections' rows on a
  phone, and on this browser's row of its sign-ins, asked there first; in an app's window or the Radius shell's frame
  none of them (the host keeps the page's sign-in, `HostKeepsSignIn`, section 10). A sign-out that fails or that the server refuses is said in the chrome's
  words, whole, under the Sign out pressed (the modal route keeps it while it shows, at either form); the bar shows
  none. The page stays signed in and Sign out stays offered beside it.
- **The corner button** stands in for the bar over a view that takes the whole page (`area: "page"`): it is the
  view's way to Home, the apps and the account. It sits after the view's area, which is a stacking context
  of its own: nothing a view layers (a fixed toolbar, any `z-index`) covers it; it is Elanor's secondary icon button,
  the surface behind it, so it stays visible over any view. On a desktop it opens a menu (Home, the listed apps, the
  drawing one ✓, then the person's own modal route, "Your settings", and for an owner Plugins); on a phone the apps
  sheet with the same rows (Plugins beside "Your settings"); a
  viewport widening with the sheet open takes the sheet and the stack's history entry with it.
- **An app deciding on the chrome** (`appView`'s `chrome: "app"`, section 21 "Views and apps") gets the whole page
  without the bar or the corner button until it says otherwise with `useChrome(visible)`; the frame follows each call
  at once and forgets the app's word when it goes. While the page's first address loads, no chrome draws (what draws it
  isn't known yet); a later address keeps the previous page drawn.
- **The main area** of a view and an app whose view failed is inset by the bar's own padding (an app's titlebar
  area moves only the bar's content; a whole-page view draws to the window's edges). An app gets the main area below
  the bar to the window's edges, no padding, and insets what it draws itself (the coding app: its screens as the chrome
  would, a session's tabs to the edges on a desktop; the home app with Elanor's `Container`).
- **Scrolling:** the document stays at the window's height and never scrolls; the main area below the bar does, so its
  scrollbar starts at the bar's end and never runs under an app's window controls (a document's scrollbar runs the
  window's whole height, and no CSS moves it), the same in a browser and in the apps, on a desktop and on a phone. The
  main area is a flex column of that height: a view's root fills it with `flex: 1; min-block-size: 0`. In a short window
  each of its block paddings is at most a quarter of the height below the bar, the view keeping at least half. It is the
  containing block of what a view positions absolutely and the scroller its sticky elements stick in; the bar stays
  above whatever a view fixes at the window's top. A view reads its own scroller's position, never the window's
  (`scrollY` stays 0). The chrome keeps the main area's position, both ways, per history entry as a browser keeps a
  document's: taken when the page leaves a drawn entry (a whole-page view's has none), not when it replaces it (that
  entry is gone); a push or a replace leaves it where it is (after a whole-page view, at the top); a replace is a new
  entry, but one keeping what draws the main area (the address but its piece: a view writing its route in place) hands
  the position and a restore waiting on to it; one putting another target, app or view in place hands nothing on; Back,
  Forward, a reload and an apply of the chrome put it where the entry was left, waiting for content that comes after the
  page drew, until the content has not grown for 500 ms (after its last growth, or after the first frame when nothing
  grows: our stand-in for the browser's load event, which a page here lacks), the person acts on the main area, or
  something else scrolls it (a view's own scroll, then the entry's position; not a clamp as content shrinks), with the
  browser's scroll anchoring off on the main area meanwhile. The trade-off: a page whose content arrives more than 500
  ms after its last growth lands short of the position, the main area where the content allowed, and does not move when
  it comes. A known limit: a page that goes back to loading on the same entry is clamped by the loading page and not put
  back when its view draws again (no action found that does it). The positions are kept in the tab's session storage
  (the latest 100), so a reload keeps every entry's; where storage refuses, a reload or an apply of the chrome loses
  them. Every scroller inside the main area (a view's own pane, an app's screen, a transcript) is kept the same way,
  though the screen Back returns to is drawn anew: the chrome hears every scroll inside the main area, knows the element
  by its place in the tree (from the main area down: tag, class, index among like siblings) and puts it back, by the
  same rules, once an element at that place is drawn (however late, until the person acts or the page moves on); one
  left at its content's end goes to its end. A list's rows carrying `data-scroll-anchor` (a key stable for the row) put
  it back by the row the reader saw, at its offset, however the rows above measure now (estimated, or loaded anew), not
  by the pixel; while none is drawn, the scroller carries `data-scroll-wanted` (the row's key), and a list loading its
  rows in pages loads until the row is in and answers where it lies (`data-scroll-wanted-at`), so the chrome scrolls
  there and places it. While it puts one back, the scroller carries `data-restoring` (`"end"` to its end): a scroller
  placing itself (a list following its end) takes a scroll then for the reader's. A view does nothing for it (page.md,
  "Back keeps your own scrollers too"). When the page arrives at a view in the main area with nothing focused, the main
  area takes the focus (focusable only until another element takes it or the person presses in it, with no outline), so
  the keyboard's scrolling keys
  scroll it; a focus somewhere stays where it is, and where the page's document lacks the focus (a host's control or a
  framing page has the keyboard) the main area takes it only once the document gets it, unless a press in the main area
  brought it. A screen reader then announces the main landmark (only where nothing had the focus). Printed, the frame
  flows over the printed pages. A whole-page view's area is the window's from the titlebar area's top and no scroller: a
  view that needs to scroll makes its own pane, clear of the titlebar area and the corner button. The trade-off on iOS
  Safari, where both follow the document's scrolling: on every page whose content scrolls (all but a session's
  transcript), the browser's toolbar does not shrink as the page scrolls, and a tap on the status bar does not scroll to the top.
- **In an app's window** (the macOS and Windows apps, and the Radius shell's frame, through the host bridge plugin,
  `plugins/host-bridge`, whose one spec is [ERNDL-1474 Host bridge protocol v1: the spec every host
  implements](https://linear.app/earendil/issue/ERNDL-1474)): the bridge sets the host's safe areas and titlebar area
  as CSS custom properties on the root, `--safe-area-inset-{top,right,bottom,left}` and
  `--titlebar-area-{x,y,width,height}` (CSS pixels); in a browser none is set. The title bar, the desktop's and the
  phone's, over every app, is the titlebar area: it starts at the area's top, is its height but at least a touch
  target's (44 px; the phone bar's 48 px buttons keep it at 48), and keeps its content inside it (after the macOS window
  buttons, before the Windows caption buttons), so an app's top row, its items, lies beside the window's controls. A
  whole-page view's area starts at the area's
  top, the corner button keeps to its top and end, and a sheet's phone drawer (`SheetFrame`, the chrome's sheets among
  them) keeps out of the top inset and the area. The window drags only where the page marks it, `--app-region: drag`
  (the bar marks itself), `no-drag` taking a part out again; inside a marked region a control (a link, a button, a
  field, an element with a role a person clicks, anything editable) stays the page's. A view's own CSS reads a
  property with its fallback, never `env()` alone: `var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))`.
  A link to a page of the Pi's own takes its `href` from `useLinkHref()` (`/v1/web`, the base's; the host bridge
  contributes the link base): under the link base a framing host gives (the Radius shell's page of that address,
  `LinkBase`), else the address itself, so what a person copies is what a Ctrl or middle click opens; the page's base
  follows a plain click on it in place, the link base stripped (section 21, "Back, reload, links"). Every link to an
  address of the page's own takes it so.
- **The page's holds:** `pageHold(self, Hold)` (`/v1/web`) registers a component the frame renders for the page's life,
  outside every view, holding through `useHeld` so screens and pickers open without a fetch; a hold that throws is
  reported and renders nothing more. The chrome's own: `Me`, Pi (an app drawn at home, with no path, reads it there) and
  the owner's `pi.control.plugins`; the things layer's: `DefaultApp`, so home reads the install's default without a
  fetch.
- **The type:** Elanor's Niphra fonts (Sans, Serif, Mono), served by the base at `/fonts/elanor/` from the pinned
  `elanor-fonts` package. For now the page sets Elanor's UI font token (`--semantic-font-family-ui`) to the brand's
  sans (`--primitive-font-family-sans-serif`, Niphra Sans), a deliberate override of the pi brand's serif UI token, as
  Radius does; prose keeps the serif (`--semantic-font-family-prose`, Niphra Serif), code the mono (Niphra Mono). A
  plugin's text set in the UI token, Elanor's components among it, is in Niphra Sans.
- **Installable, and starting offline:** the base makes the page an app a phone or a desktop adds to its home screen: a
  web manifest (`/manifest.webmanifest`: "Pi", standalone, the Pi mark at 192 and 512 px, one maskable), the icons
  and iOS's touch icon, served to anyone (a home screen fetches them without the page's sign-in), named in the page's
  head with the bar's colours (the brand's canvas, light and dark). The page registers a service worker (`/sw.js`)
  that keeps the app itself, never data: the page at an app address (`/`, `/-/…`, `/w/<id>/…`, an arrival address
  `/at/w/<id>…`, a top-level navigation; it reads paths only, so a modal route in the query changes nothing) from the
  network, the kept one when the network fails or has not answered within 3 s; the web surface's files (named by their
  content) from the cache, those of the newest two base versions kept; the page's own stylesheets and fonts from the
  network, the last copy when it fails (the install keeps the stylesheets, so one visit starts offline with its
  colours). Sign-in links, plugin routes and the base hash are the network's. Offline, the page starts from the worker
  and the chrome says it is offline; back online, a page whose base is outdated reloads, as always.
- **Phone** (below 48rem of the viewport): one row, as the desktop's: an app's items and ⋯ (a sheet) where it gives any
  (the coding app's ☰), the Plugins chip compact, the connection only while not connected, the account as an icon
  linking to the person's own modal route (its phone form: the person and the sections' groups as rows, Sign out below
  them, each section a page with Back at its bar's start), the same for every app. The sheets' rows are the rows' one
  look (`ChoiceRow`). Each button, the account and Sign out is a touch target of 48 px (Elanor's x-large size; at least
  44 px), and ⋯ is a touch target too. The sheets are `useSheet`'s, so Back closes them first; phone Back is the
  browser's history.

### Commands and keys

A **command** is a named action (New terminal, Send, Bigger text) that Cmd+K and the keys editor list and a key, the
menu or a button runs. A plugin **declares** it once on the page; a **view implements** it where it knows its target,
with `useCommand(Command, handler)`; **which keys run which command** is the plugin's defaults, changed by the Pi's
`keybindings.json`, then by the person (ERNDL-993, ERNDL-1024). The base's part (`/v1/web`, `src/api/v1/web/commands.ts`
and its siblings) is built, and so is the commands plugin (`pi.commands`: the preference `pi.commands.keys`, the Pi's
file, the menu `pi.commands.open`, the key log `pi.commands.log-keys`, the keys editor in the person's settings;
below). "Go to" finds what the mention types' sources answer for `purpose: "open"`; sessions and the other types come
with their own work.

```ts
// a contract's constant (other plugins name it too: every copy of a contract is its own object, so a command is its id)
export const NewTerminal: Command = { id: terminalsPlugin.id("new-terminal"), title: messages.message("newTerminal"),
  icon: TerminalIcon, keys: ["mod+shift+t"] };
// the web facet registers it (`Commands`: one per id, the first in plugin order kept, a second reported)
command(self, NewTerminal);
// the view that knows the session implements it; the handler captures what it needs
useCommand(NewTerminal, () => create.run((ctx) => terminals.create({ at: workspace }, ctx)));
```

| Name (`/v1/web`) | What |
|---|---|
| `Command<A>` | `{ id, title, icon?, keys?, args?, repeats? }`: `id` from its plugin's `id(short)`, `title` a message; `keys` its defaults (`KeyBinding`: a key's text, or `{ key, args?, inKeptViews? }`); `args` the schema a key's args are checked against at the press, required for a command whose handler takes args (`A` not `undefined`), none for one that takes none; `repeats` a held key runs it again. `Command<unknown>` takes any command |
| `command(self, command)` | declares a command (a contract's constant) from a web facet into the base's `Commands`, a default key that doesn't parse reported |
| `useCommand(command, handler)` | runs `handler(args)` for the command while the component is mounted, in its nearest scope; `undefined`: no handler now (the reader can't, nothing to act on). One insert at mount, one delete at unmount (a handler something still holds then, the menu's list, runs nothing); the handler is kept in a ref, so a re-render registers nothing. It answers `CommandResult`: nothing, any promise (watched, not awaited: a rejection or a page action's failed `Result` shows as the command menu's notice, `CommandMenu.failed`; any other value is dropped), or `{ page }`, which the command menu opens on (a command that asks first) |
| `useKeyMatch(command)` | for a widget listening for a command's keys itself (the composer's Send, Queue and Stop: their meaning depends on its state): whether a press is one of the command's one-step keys now. The widget calls `preventDefault()` on it; the dispatcher then leaves it |
| `useCommandTakes()` | for a widget taking keys itself (the terminal): whether the dispatcher would take a press from where the focus is (a command runs, or a two-step key's first step); the widget leaves such a press alone |
| `useCommandKeys(command)` | the first key in effect on this device written for people ("⇧⌘T", "Ctrl+Shift+T"); `null` for none |
| `CommandScope { modal?, keeps? }` | a scope: the handlers below it belong to it (a list whose Backspace deletes the selected row). `modal`: an overlay; `keeps: "ctrl"`: off a Mac, Ctrl chords inside stay with the content (below) |
| `usePageCommands(enabled)` | the page-level scope off while mounted with `false`; the chrome's frame calls it while an app keeps the reader in (`chrome: "app"` without `useChrome(true)`): no Cmd+K, no text size, no command with no view; the app's own handlers still run |
| `Menu`, `ContextMenu`, `Popover` | Elanor's, their `Root` taking `usePopup` (its own, or the caller's as `popup`, whose open state is then the one the popup and its overlay follow: no `open` or `onOpenChange` beside it) and their `Popup` drawn as the popup's modal scope. A press "outside" on an element no longer in the page (a step's row the content replaced at that press) is inside: the popup stays. Plugins use these, never Elanor's own |

**Decided** (owner, for this design): a command is a contract's constant, registered with `command(self, Command)`. A
facet's `self` exists only inside its setup, so a command made there could never be imported by a view or another
plugin; and every importer bundles its own copy of a contract, so a command is named by its id everywhere, never by
its object. A held key's repeats of a command without `repeats` are consumed and run nothing: the first press took the
key, so its repeats are the command's, never the browser's (Cmd+T held would otherwise open browser tabs after the
first press opened a terminal). A failing command shows: a handler runs through one invocation boundary (`runCommand`,
`/v1/web/kit`, the dispatcher's and the command menu's picks alike), which catches a synchronous throw, reports it and
tells `CommandMenu.failed`; it watches the promise a handler answers (`takeResult`), and a rejection (also reported)
or a page action's failed `Result` goes to `CommandMenu.failed` too, which shows a notice in the reader's language.

**Key names** (`parseKey`, `keyText`, `stepText`, `isPlainStep`, `/v1`: the commands plugin's server checks a file's
keys with them): one step or two one space apart (`mod+k mod+s`); a step is its modifiers in any order (`mod`: Cmd on a
Mac, Ctrl elsewhere; `ctrl`, off a Mac the same as `mod`; `alt`; `shift`; `super`, the Windows key, on a Mac the same
as `mod`), written back in the order mod, ctrl, alt, shift, super, then one key: `a`-`z`, `0`-`9`, `escape`, `enter`,
`tab`, `space`, `backspace`, `delete`, `insert`, `home`, `end`, `pageUp`, `pageDown`, `up`, `down`, `left`, `right`,
`f1`-`f12`, the unshifted symbols `` ` - = [ ] \ ; ' , . / `` (Cmd+Shift+= is `mod+shift+=`), or a physical key `[KeyA]`
compared with `event.code` as it is. A press is named: a letter or digit by the layout (`event.key` lowered), else by
its place (`event.code`: a non-Latin layout, Option on a Mac); a symbol by its place (the numpad's + and − as `=` and
`-`); a named key by `event.key`. A plain key has none of `mod`, `ctrl`, `alt`, `super` (Shift alone stays plain) and
is no function key.

**Scopes.** A scope is a part of the page handlers belong to, each with its parent as React nests them (a portal keeps
its place). The base and the built-ins make them; plugin authors write `useCommand` and, for a narrower part,
`CommandScope`:

- the **page-level scope** (`src/web/page.tsx`, around everything): `pageHold` components register commands with no
  view there (Cmd+K, text size);
- the **main scope**, the chrome's main area on its own element, whatever it shows (an app, a view, the Settings face,
  "Not available", "Not found");
- each view `HostedView` and the page host draw, keyed by its target (another target is another scope), and the app
  the page host draws: each its parent's **default child** (`NamedCommandScope`), the part a press with nothing focused
  inside the parent continues into. A named scope makes itself its parent's default child, the newest mounted winning:
  a host showing several views side by side gives each a parent scope of its own (as the panes do) or chooses with
  `useDefaultCommandScope`; each pane of `PaneLayout`, its header and its content one scope
  (`useKeyedCommandScopes`), the host's focused pane the layout's scope's default child (`useDefaultCommandScope`);
- the **overlays**, each a modal scope on its popup's own element: `SheetFrame`, the small sheets (`RowSheet`,
  `ConfirmSheet`), `PickerShell`'s and `ConfirmPopover`'s popovers, the popup wrappers, the command menu, the person's settings (a modal route:
  its modal and its phone sheet, `me-modal-route.tsx`). `usePopup` counts a popup open as an
  overlay beside them, also one that draws no scope (a menu on Elanor's own); a wrapper's popup counts only while a
  root of it is mounted, so a root that stops rendering while open leaves none. The overlays keep their nesting order,
  also when nested ones mount in one commit; the newest open is the **topmost overlay**;
- content a portal draws outside every scope's element is marked with the scope it is declared in
  (`CommandScopeMark`, `useCommandScopeMark`): a title bar item, the top bar's slot, the coding app's drawer.

**The dispatch** (`src/api/v1/web/key-dispatch.ts`): one `keydown` listener on `window` in the bubbling phase, in the
base's page facet. Per press:

1. **Left alone** (the key goes on): an element handled it (`defaultPrevented`: on a key you handle, `preventDefault()`,
   never `stopPropagation()`, which keeps the press from the dispatcher too); an input method (`isComposing`, `keyCode`
   229); a modifier alone; the focus in a frame; a plain key with the focus in a text field (`input`, `textarea`,
   `select`, editable content, `role="textbox"`), but for the press right after a first step. Escape on a pending first
   step cancels it (consumed), before any key ending in Escape. Typing stops here: a few reads, nothing made.
2. **Named**; with a two-step key's first step pending (from the bindings still in effect), it is the second step, as
   chord modes do: one completing a two-step key handled on the walk is taken, plain or not, in a text field or a kept
   scope (`mod+; right` from a terminal or the composer; `useCommandTakes` says so, so the terminal leaves it); one
   completing nothing ends the step and goes on (typed into the field). Only someone who just pressed a first step has
   the next key taken.
3. **Bound:** the index `first step → keys`, built once per change of the declarations or `KeyRules` (`bindingsOf`):
   each command's keys are its defaults, then the Pi's change, then the person's (each less its `remove`, plus its
   `add`); in the index the person's added keys first, then the Pi's, then the defaults, each in plugin order. A change
   naming a command no plugin declares is kept and ignored; one holding a key that doesn't parse is skipped whole.
   Nothing bound: the key goes on (one decision made once).
4. **The start:** the focus's scope (its nearest `[data-command-scope]`); with the focus on a scope's own element itself
   (the chrome's main area, which takes it where the page arrives with none; a pane's body, which a press on a hosted
   view's plain text focuses), that scope's innermost default child, the view it shows (a control inside it, a pane's
   header button, starts at its nearest scope); with nothing focused the main scope's innermost default child:
   from the main scope down the default children (the app or the view the page host draws, the host's focused pane, the
   view in it), so Cmd+T with nothing focused opens the terminal in the session shown, in the focused pane of two; with
   an overlay open and the start not inside the topmost one (a popover that took no focus), the topmost overlay's scope
   (the page-level one for a popup that draws none).
5. **The walk outwards:** at each scope the first bound command it has a handler for runs (its newest handler),
   `preventDefault()`. A modal scope's parent is the page-level scope, not the view under it; the page-level scope is
   skipped while switched off. A two-step key of a command handled on the walk starting with this press makes it a
   pending first step instead (consumed; a hint, "⌘K was pressed, waiting for the next key"; a one-step key of the same
   press doesn't run; a two-step key whose args are refused counts for nothing); the next press completes it, or
   nothing runs. Escape, a focus change (also to the body), a click or a change of the bindings ends it.
6. **Nobody handles it:** the key goes on.

**Kept keys.** Off a Mac, a press with Ctrl whose focus is inside a `keeps: "ctrl"` scope (the terminal; any view whose
content needs Ctrl chords) is considered beyond that scope only for keys flagged `inKeptViews`; everything else is the
content's (`{ key: "mod+shift+k", inKeptViews: true }` reaches the menu from a terminal on Windows and Linux); a second
step holding Ctrl too. On a Mac programs never see Cmd: nothing is kept. **Args:** a key's `args` are checked against the declaration's schema at the
press (a command without one takes none); a key that fails is skipped and logged. **Repeats:** a held key's repeats run
a command that `repeats`; another's are consumed and run nothing (decided, above). **Answers:** a promise is
watched, not awaited: a rejection (also reported) or a page action's failed `Result` (`{ kind: "failed", error }`,
read by its shape: the promise is typed `Promise<unknown>`) goes to `CommandMenu`'s `failed(command, error)`, which
shows it; `{ page }` goes to `CommandMenu`'s `open` (the commands plugin's contribution, `/v1/web/kit`); any other
value is ignored (a `() => void` handler may return one: only an object holding a `page` is a page).

**What the commands plugin builds on** (`/v1/web/kit`: the base's, internal): `Commands` (every command by id,
`DeclaredCommands`), `KeyRules` (the first contribution: the key changes in effect, `KeyRulesValue`: `pi` and `person`,
each a `KeyChange` per command id, `add` and `remove`; none, the defaults alone), `CommandMenu` (the first
contribution: `open(page)`, a handler's page), `KeyLog` (the first contribution that isn't `undefined`: told every press's
`KeyDecision`: the key as written, the commands bound, the scopes walked by name, the handler that ran or why the key
went on; those details, `KeyPress`, are built only while one is contributed, so a log switched off contributes a
writable holding `undefined`), `commandsAt(focused, { beneath? })` (the menu's list: the walk
from where the focus was, the nearest handler of each command, page-level last; `beneath`, the menu's own modal scope:
the walk as if that overlay and those opened after it were closed), `useCommandsVersion()` (a number changing once a
turn the page's commands changed: handlers, scopes, overlays, default children; the menu lists again on it, so one
opened before the app drew fills in), `runCommand` (a handler run as the dispatcher runs it: a synchronous throw caught,
reported and told to `CommandMenu.failed`), `takeResult` (a handler's answer taken as the dispatcher takes it), `bindingsOf` (the keys in effect, their layers and the changes skipped),
`keyLabel` (a key written for people as text: "⇧⌘T", "Ctrl+Shift+T"), `stepParts` (a step's parts, one per key cap:
its modifiers in the device's order, then its key, and the separator between them, "" on a Mac, "+" elsewhere),
`pressedOf`, `pressedStep` (a press written as a person writes it: the editor's recording), `isModifierKey`
(a modifier pressed alone, which the recording leaves), `stepIndexKey` (a step as this device presses it). The built-ins draw their scopes with `useMainCommandScope`,
`useOverlayCommandScope`, `CommandScopeProvider`, `NamedCommandScope`, `useKeyedCommandScopes`,
`useDefaultCommandScope`, `CommandScopeMark` and `useCommandScopeMark`.

**The commands plugin** (`plugins/commands`). The **person's keys** are the preference `pi.commands.keys` (version 1), a
map from command id to `{ add, remove }` (`own.ts`, `Keys`). The **Pi's** are `keybindings.json` in the Pi's config
folder beside `pi.json`, the same map (and an optional `$schema`): read each time the server's object for it goes live
(the first page after a start, again once no page held it, a reload of the plugin; the config watcher, ERNDL-1781, isn't
there, so an edit counts from then, not as it is saved; "reading" until a read ends; the folder is
`ServerRuntime.configDir` until the configuration work's `configFile` replaces it), never written. A file that reads is
kept as the last good one (a row of the plugin's store), an entry that isn't a change or holds a key that doesn't parse
skipped; a broken file (not JSON, not an object) keeps the last good one's changes in effect across starts; no file, no
changes and nothing kept. Every person signed in follows the changes in effect (`PiKeys`); only owners see the path, the
skipped entries and the error (`PiKeysFile`, `admitOwner`), which the editor shows them. The page merges both into
`KeyRules` (a `contribute` object following the preference and `PiKeys` live, a side that didn't change keeping its
map). **The menu** (`OpenMenu`, `pi.commands.open`: `mod+k`, and `{ key: "mod+shift+k", inKeptViews: true }` for a
terminal off a Mac) is handled by a page hold at the page level: pressed while open it closes; an app keeping the reader
in has none. It is Elanor's `SearchDialog` (the whole screen on a phone), one sheet (Back closes it whole), its popup
the menu's modal scope. It lists `commandsAt(focus, { beneath: its own scope })`, read again whenever the page's scopes
change (`useCommandsVersion`), so a menu opened before the app drew its views fills in: the commands handled on the walk
from where the focus was as it opened (a press on its button counts the element focused before the press), the nearest
handler of each, the page level's last, less the menu's own command and those whose args the schema doesn't let be left
out (the menu has none to give), each with its first key and a ⋯ with "Change keys…" (the editor on that command, once
the menu closed). Typing ranks them by `rankLabel`, then "Go to" lists what the mention types' sources (`purpose:
"open"`) find at the address's workspace (Global without one), ranked and grouped as the composer's `@` list (both on
the mentions plugin's `useReportedList`, `/v1/web/mentions`), a late answer dropped, a stale item (found for an earlier
query, its source still searching) a disabled row that opens nothing, a failed search said in its group's place, an item
opening a session's side pane left out (the menu has none). A pick closes the menu's sheet and, once that
close landed, gives the focus back to where it was and runs the handler (`runCommand`), so a sheet the handler opens or
an address it writes stays the page's; an answer with `page` opens the menu again on that page above the one picked
from. The field starts with a chip per page of the stack (the title of the row picked to open it, without its "…"),
then the top page's own (`useCommandMenuChip`: the machine a location page searches); Backspace in the empty field
takes the last chip away (the page's own, else the page: up one, the root page under the bottom one), a press on a
chip takes it and those after it away. Escape, like Back, closes the menu whole. A command that failed, from a pick or a key
(`CommandMenu.failed`: its promise rejected, or answered a page action's failed `Result`), shows as Elanor's negative
`Notice` at the bottom of the window, above the page: its title and why ("Refresh the index didn't work: The index is
busy."), closed by its × or on its own after 8 s, three at most. A page draws its choices with the plugin's
`CommandGroup` and `CommandItem` (`onPick` answers as a handler does; `onContinue` goes on within the page and keeps
the menu open: Tab on the highlighted choice runs it, and so does a pick of a choice without `onPick`), reads the query
with `useCommandMenuQuery()` and sets it with `useCommandMenuInput().setQuery` (`/v1/web/commands`). A handler's
`{ page }` from a key (`CommandMenu`) opens the menu on that page, untitled (the base hands no title). A control opens
the menu on a titled page of its own with `useOpenCommandMenu()` (the commands plugin's `CommandMenuOpener`;
`undefined` while the plugin is off): the location pill opens it on its location page. **Its button** is
the token `CommandMenuButton`, placed by an app where its navigation is; the title bar holds none (the key opens the
menu). Its tooltip names the menu and its key. The coding app places it at its phone drawer's head (its `onPress` closes
the drawer first, as the menu's sheet would stack above it and close with it). **The key log** (`LogKeys`,
`pi.commands.log-keys`, Cmd+K: "Log key presses") switches a line per press in the console on and off for the page (an
attribute on the document's root holds the switch; the plugin contributes to `KeyLog` only while it is on, so the
dispatcher builds no press's details otherwise; a press in a sensitive field, a password's or a one-time code's or one
marked `data-sensitive`, logs only that it was one): the key, the commands bound, the scopes walked, which ran or why
the key went on.

**The keys editor** (the commands plugin's, `keys-section.tsx`, `keys-editor.tsx` and its siblings): a section of its
own in the person's settings, Keyboard shortcuts under "Your preferences" (`preferenceSection`, section 16:
`?modal=pi.chrome.me/keys`), the editor in its pane; the command menu's "Change keys…" opens the section on one command
(`?modal=pi.chrome.me/keys/<command>`, once the menu closed: one step over the page), with "Show all commands" (in
place). Above the commands, kept at the top of the pane as they scroll: the search and the file tools' ⋯; under it what
the person changed ("2 commands changed by you", "1 change skipped"), nothing while nothing is.
It lists every declared command (`Commands`), with keys or without, under its plugin's title (`PluginTitles`; the groups
by title, the person's entries naming a command no plugin declares last), by title: its keys in effect on this device
as key caps (one cap per key, a step's modifiers in the device's order and then its key: ⇧ ⌘ T side by side on a Mac,
Ctrl + Shift + T elsewhere, a two-step key's steps parted by a space; `bindingsOf`: the Pi's layer from `KeyRules`, the
person's from their preference as the editor holds it, so a write shows at once) with each one's source (Default, From
this Pi, Yours) and the other commands it is also on ("Also on: …": information; two commands on one key are fine where
different views handle them), the keys the person removed with Restore, a skipped change's reason, to owners how the
Pi's file stands (`PiKeysFile`: broken, its last good content in effect or none; entries skipped, each with why), and a
row per entry naming a command no plugin declares. On
a desktop a command is a row of four columns as a setting's (its title over the first two, its keys in the last: each
key a line of its caps, its source and ×, the first line ending with +, so the acts stand in columns at the end, × and +
shown on the row a pointer is over or the focus is in; a key being added takes the row's whole width); on a phone rows
whose tap opens the command's sheet. Search by title and plugin, or
switched to "Press keys", by a key pressed or typed by name. + records a key: a press holding `mod`, `ctrl`, `alt` or
`super`, or a function key, is a first step, any press within a second of it the second (`mod+k s`); plain keys type, so
a key no press can record is written by name (`escape`: Escape cancels, Enter takes the key); the field prevents the
default of what it records, so the dispatcher, which leaves a prevented press alone, runs nothing meanwhile. The actions
are the format's, on the person's entry: + adds to `add` (or takes the key out of `remove`), × on one of theirs takes it
out of `add`, × on a default or one from this Pi puts it in `remove`, Restore takes it out of `remove`, Reset deletes the
entry. Each write replaces the person's whole value (it is theirs alone): the editor's writes go one at a time, each
applying its change to what the one before it wrote, so two quick changes both stay; two of their own tabs at once are
the one race left. Keys are compared as the device presses them (`stepIndexKey`: off a Mac `ctrl+t` and `mod+t` are one
press, on a Mac `super` and `mod`) for "Also on" and the search by key, and stored as written. For people who like
files, in the ⋯ at the search's end: Edit as JSON (the entries as text, checked whole on save: an object of `{ add,
remove }`, every key one that reads), Import (a file read and checked, the latest one picked, a read that fails said;
then what changes per command, a key's args and flag included, before Replace), Export (a download, with `$schema`),
Copy as JSON.

**The pane grid's commands** (`plugins/layout/pane-commands.tsx`). Every `PaneLayout` on a desktop handles them in the
scope around it, so of nested grids the innermost around the focus acts (a grid nested in a pane registers in that
pane's scope); on a phone, one pane at a time, none. Each acts on the host's focused pane through the grid's props
(the history and the storage stay the host's), the DOM's focus following to the pane's body, and each is handled only
where it applies, so the menu never offers one that would do nothing. Their keys are two steps behind `mod+;` (Cmd+; on
a Mac, Ctrl+; elsewhere: no browser or menu key), each flagged `inKeptViews`: the grid's handlers sit outside a
terminal's kept scope, and Ctrl+; does nothing in a shell.

| Command | Handled while | What it does |
|---|---|---|
| `pi.layout.focus-left`, `-right`, `-up`, `-down` | a group lies beside in that direction | the focus to that group's shown pane (`neighbourOf`, the groups drawn), `onFocus` by press. Keys `mod+; left` … `mod+; down` |
| `pi.layout.move-left`, `-right`, `-up`, `-down` | as above | the focused pane into that group (`move`), the focus staying on it. Keys `mod+; shift+left` … |
| `pi.layout.split-right`, `pi.layout.split-down` | the pane shares its group | the pane split off into a new group to the right or below (`split`). Keys `mod+; \`, `mod+; -` |
| `pi.layout.close` | the pane may close | `onClose`, the DOM's focus following to the pane the host focuses next. Key `mod+; w` |
| `pi.layout.zoom` | a pane is focused | its group zoomed, or zoomed no more (`zoom`). Key `mod+; z` |
| `pi.layout.previous-tab`, `next-tab`, `tab` | its group has two tabs or more | a tab shown as its tab does (`activate`, `onFocus` by tab): the previous, the next (round), the nth (`args` 1 to 9, which may be left out: from the menu a page of the group's tabs). Keys `mod+; [`, `mod+; ]`, `mod+; 1` … `mod+; 9` |
| `pi.layout.select-all` | the pane holds a selectable region (`data-selectable`), handled in the pane's own scope | the region around the focus, else the pane's first, selected alone (page.md, "Select all takes a pane's region"). Key `mod+a`; in a field, and in a pane without a region, the key stays the browser's |

**Cost.** Per press, never per render: typing stops at the first step; a bound press is two `Map` lookups (by name, by
place), one `closest()`, then parent pointers through a handful of scopes, each a `Map` from command id to its
handlers. Registration is one insert and one delete; scopes are found through a `WeakMap` by element, so nothing
outlives its component. The bindings are rebuilt only when the declarations or the rules change.

---

## 22. Deleting a thing

What happens when a thing goes, and why a kind writes nothing special for it. This is the things layer's internal
mechanism; the API a kind uses (its `deleted` hook) doesn't change, and the mechanism can be improved later without
touching kinds.

### The problem

Two stores are involved: the things store says whether thing N exists; the kind's store holds N's data. They can't
commit together. A call on N that is still running when N is removed can write after the kind's `deleted` hook cleared
N's data, and that row would stay forever. A call that already committed something when N goes is spared by the
denial (Chord: "a call that committed answers"): its handler goes on, its context not aborted, and its next write
lands after the clear.

```text
a call on N writes once, then works on ─ N removed ─ deleted(N) clears ─ the call writes again under N
```

### What the things layer does

1. **Removal:** the commit that removes N also starts N's delete (`pi.things.retire`, a persisted job of
   the things store keyed by the thing: Chord's intent, run and finish, §15 of its design).
2. **First run:** the job's run calls the kind's `deleted` hook (it clears N's data; it must be safe to repeat), once a
   plugin serves the kind, then its thing values' and its records' owners' cleanups; a hook that throws is tried again
   with backoff, and a run cut off by crashes waits for new code before it runs again.
3. **Running calls:** the things layer counts the calls currently running under each thing and each workspace, in
   memory: every method of a kind's object, for every caller (`thingServer` wraps them), counts under its thing and
   under the workspace it is held in, and so does an older holder's replacement of a removed method, from its entry
   until it settles (however many current methods it awaits); the things store's own `made` hook calls count the same
   way. If calls on N ran while the run ran, it runs again once the last of them has ended, until a run had no call
   beside it; then the job finishes. A late write is therefore removed by the next run. A removed workspace's own
   `deleted` and its `workspaceGone` telling run the same way under the workspace's id, so a write through a thing held
   in it (a session's agent thing writing the session's row) is removed too. The counts are **one set per server
   process**: the things layer's facet (base code, never reloaded live) makes it and serves it base-internal
   (`pi.things.calls`); each kind's contributor object reads it once per load of the kind's plugin, for that load's
   thing objects. A kind plugin's reload keeps the counts, and a call still draining on the old code is waited for.
   Only a test that reloads `pi.things` itself starts fresh counts.
4. **Restart:** a run cut off by a restart is run again at the start; the counts start empty (nothing from before a
   restart still runs), so that run is the last.
5. **Server callers:** the server's admission on a thing denies once the thing's row is gone, or once the workspace
   the reference is held in is gone (a thing living on elsewhere included), so server code holding an old reference
   can't start new calls writing for a removed thing or workspace; persons and agents are denied through what they
   are given.

Cost (`bench/deletion.ts`, on an idle machine): about 95 ns per method call for the two counts, 24 ns of it the
workspace's (the budget: 150 ns), and about 360 bytes over an awaited call unwrapped (the reaction to its answer that
ends the count, and each id's map entry, added at its first call and dropped when its last ends), the same whether
calls repeat one thing or go round many; no entry object (a count is a number per id while calls run under it), an
entry per id only while a cleanup watches it; per held object, one wrapper per method, made once per object (about
380 bytes for the test board's 6 methods: `bench/things.ts`, heap per held thing 17,095 against 16,712 bytes); per
server reference, the admission's one live read of the line of the workspace it is held in, beside the thing's row;
nothing per state read or event.
Normally one hook run per delete; one more per round of calls beside it. The kinds (documents, checklist, canvas) keep no
gone tables of their own.

**Limits.** An orphan lives until the call that wrote it ends, plus one run. Any long call on a thing held in
workspace W (a stream, a spared call working on) holds W's `deleted` and `workspaceGone` until it ends; a call that
never ends holds them until the next restart. Nothing blocks meanwhile: the job waits in the background. Writes outside
calls are not counted (below).

### Rules for kinds (`things.md`)

- **Await what you start** in a method: work started and not awaited isn't counted, so its write could land after the
  last run.
- **Write under the call's context**, never `BACKGROUND_CONTEXT` or a root of your own: a caller's cancel reaches the
  write, and the write belongs to the call.
- **Background work only updates rows that still exist** (read the row in the transaction, update it if it's there).
  A put for a thing happens only in a call on the thing or in its hooks. Writes outside calls (a routine, a job, server
  code with a stored id) aren't counted; on main they all follow this rule (the credential refresh and worker reports
  update existing rows).
- A thing object's own routines write updates only, for the same reason.
- **A `made` hook writes rows keyed by its thing**, and touches per-workspace rows only as updates of rows that still
  exist: it is retried until it succeeds, also after its thing moved out of a workspace that went since, so a put of
  that workspace's row would bring it back after its `workspaceGone`. **`making` likewise prepares only rows keyed by
  its thing**: a refused make clears by the thing's id, so a workspace-only row it put would be left to a
  `workspaceGone` that may have run already.
- **A method never waits for its own thing's or workspace's retirement:** the retirement waits for the method, so
  neither would end.

---

## 23. Data

- **Every stored-data change bumps its version** (how: [data.md](data.md)): a table's with `evolveTable`; a
  document's with its migration; a kind's change, of its members or its ticks, is its next version (below); a
  contract's change, its `evolve`. Nothing changes in place, and a test opens the old store.
- **A thing's data lives as long as its thing:** `deleted` clears it, and runs again after calls still running at the
  delete have ended (section 22); a thing value is retired by the base after it (section 4, "A value per thing").

**A kind's next version.** A kind has one version, its Chord contract's. Its next version is written with
`Prev.evolve((e) => edits, data?)`, which returns the next kind: the edits are Chord's `evolve` edits on `Prev.contract`
(member edits, and tick edits: `addTick(name, { label, gives? })`, `removeTick(name)`, `renameTick(from, to)`,
`changeTick(name, { label })` or `changeTick(name, { gives, label? })`, `splitTick(from, { to1: { label?, gives? }, ...
})` (a kind's ticks carry a label; Chord's own `addTick` takes it optional and refuses an empty `changeTick`), each the
last word on its tick in that version), and `data` is the things layer's own data that changes with it (`for` and
`atLeast` of a new or renamed tick, `make`, ...). The new kind's `contract` is `evolve(Prev.contract, edits)`; its
plugin registers the newest kind with `thingServer`. A kind implementing an interface moves to its next version with `{
implements }` in `data`, its interface's steps replayed first (section 7).

```ts
// canvas/contract.ts: version 2 drops the unused Export tick
export const CanvasKind = CanvasKindV1.evolve((e) => e.removeTick("export"));
```

- **Older consumers.** A plugin pinned to an older version of a kind (section 2) still binds where the kind accepts
  that version: the provider computes that version's granted set from the current grant, and the consumer expands
  nothing.
- **A new history base** (a params change, a plain member becoming given or the reverse) is a new `<plugin>Plugin.thing`
  with an explicit version: holders of the old base wait `contract_mismatch` (section 3: decide what each tick gives in
  version 1). Nothing stored is keyed by a kind's ticks: roles are rows of rungs (section 11).

The things store's tables (names as section 2 gives them; columns as they serve the sections named):

| Table | Key | Holds |
|---|---|---|
| `pi.things.roles` | `at`, `partyKey` | a role row (section 11): `at` (a workspace or a thing), `party`, `role` (a rung or `none`), `extras` (plugin role names), `source` and `sourceKey` (`manual`, the system as maker, owner or own agents, or the invite link it came through: what a cleanup takes), `by` and `byKey` (who set it: Share's "Why?", and an automated source's cleanup, which takes the rows its links wrote, the links spent or gone too); by party, by source (a cleanup, a link's people), by who set it and source, by `at`; `archivedAt` |
| `pi.things.things` | `thing` | a thing's own row: `kind` (the kind; what it implements is the kind's current declaration, not stored), `name`, `view` (its Opens with, `""`: none), `fixed` (a fixed thing, section 8), who keeps it from which config file (`keptBy`, `""`: nobody; `keptLayer`, `keptFile`; index `by_keeper`: version 2, section 4 "Kept things"), what it runs for device policy (`runsState`: unjudged, set or changing; `runs`, the committed value when set; `runsMark`, a change's token while changing; indexes `pending_runs`, a kind's unsettled rows, and `by_kind`: version 3, section 4 "Device policy"), who made it and when (`madeBy`, `madeByKey`, `madeAt`, index `by_maker`), its row facts (`touchedAt`, `attention`, `summary` with its `summaryVersion`: section 14). Workspaces are not in it (section 8) |
| `pi.things.workspaces` | `workspace` | the workspace's own line (it is no thing, section 8): `kind` (its workspace kind), `name`, `view` and `opensApp` (its Opens with: a view's id, or an app's with `opensApp` set; `""`: none), `private` (rows from above stop here), `madeBy`, `madeByKey`, `madeAt`, its row facts (section 14); no `path` column: the path is read from `pathText`, the one stored copy a move rewrites |
| `archivedAt` on `pi.things.things`, `pi.things.workspaces`, `pi.things.places`, `pi.things.roles`, `pi.things.switches`, `pi.things.marks` | (a column) | 0 while the row is live, else the value of the archive that holds it out (section 8); every cache keeps the live rows only. Indexes for an archive's reads: `archived_under` (lines by path), `archived_children` (lines by parent: read by nothing since the archive list reads by path; kept until the version reset before the release, [ERNDL-1192](https://linear.app/earendil/issue/ERNDL-1192)), `archived_party`, `archived_item`, `archived_row` (rows by the party, item or row they name). `archived` on `pi.things.workspaces`: whether `archivedAt` is set (a copy of `archivedAt !== 0`, kept only so the index `archived_paths` (`archived`, `pathText`, `workspace`) seeks a subtree's archived lines: a move's report asks whether any is below, the archive list seeks each one a restore brings back), written with `archivedAt` by the archive and the restore |
| `pi.things.marks` | `person`, `row`, `mark` | a person's mark on a row (section 14, "Row facts, summaries and marks"): its value as the mark's schema says; none stored for a mark at its fallback; by row (a removed row's marks go with it) and by person and mark (a list over one person's marks) |
| `pi.things.kind-forms` | `kind` | each kind as the store last registered it: its summary's form in use (version and fingerprint, version 0 for none) and a thing kind's table (whom each tick is for, its `atLeast`, the ticks each gives, whether it overrides), recorded at every registration, so an uninstalled kind's things are answered by its last record (section 7, things-decisions 184) |
| `pi.things.archive-clock` | `clock` | the last archive's value: the next is the time, or one past the last when the clock went back (section 8) |
| `pi.things.places` | `thing` | a thing's one place (no linking: one row per thing): `workspace`, `kind`; by workspace (the things living there), by `workspace` and `kind` (`by_kind`: one thing per workspace of an `override` kind, checked by key at make and move); `archivedAt` |
| `pi.things.requests` | `request` | workspace, kind (or interface), `why`, the asker, the derived reply address, a server request's plugin and key (unique while open), the `RequestOutcome` and whether it was delivered (section 13) |
| `pi.things.invites` | `invite` | an invite link (section 10): its secret's hash, workspace, `target` (a thing, or none: the workspace), `role` (a rung), `note`, expiry, `uses` and `used` (a count, or unlimited), the group it joins, its maker (`by`, a person's or an agent's kept for the recheck, or an automated source's), and the new person a one-use link made whose sign-in isn't issued yet (`redeemedBy`); by expiry (the sweep), by maker, by workspace, by group (each a cleanup) |
| `pi.things.secrets` | `token` | a record a plugin binds to a thing (`ThingRecords`, version 3): the owning ordinary thing, whether the reservation is committed and the plugin owning it (`owner`; every row before version 3 the secrets plugin's); indexed by owner, committed state and thing, and by thing and owner (section 15) |
| `pi.preferences.values` | `person`, `key` | the value (JSON) and the preference version it was written at (section 16) |
| `pi.things.home` | `mark` | the install's default app, one row (`home`): `app`, its id (section 21, "Home"; `DefaultApp`) |

Ciphertext is not a Things datum. The Secrets plugin's private `pi.secrets.encrypted-values` table stores one current
row per token: the Things association, vault, nonce, ciphertext, authentication tag. The persisted
`pi.secrets.vault-custody` document stores the active vault and its expected key fingerprint. None stores plaintext, a
key or Provider response diagnostics.

What is due after a commit is a persisted job of the things store, never a table of its own: a removed thing's delete
(`pi.things.retire`, section 22, carrying the thing's kind: a delete waits for a plugin serving the
kind), a cut workspace's removal (`pi.things.remove`; its run finds what is left below the cut workspace
by parent, deepest first, and keeps no path), the telling of a cleared workspace's kinds
(`pi.things.gone`) and the plugins' steps for removed persons (`pi.things.sign-out`, its stored name). A make is
two jobs of the store (section 4), each only when a part has the hook: `pi.things.making`, one per part with a
`making` hook and something to clear if the make doesn't stand (its kind has a `deleted`, or it is a thing, whose
`making` may write secrets; a workspace part whose kind's `making` has no `deleted` has none, the things it is made
with keep theirs), started in a commit of its own before that part's
`making` and settled when the make commits or is undone (cut off by a
crash or a stop, its finish starts `pi.things.retire` for its part, in its own transaction, unless the
thing committed); and `pi.things.made`, one per part with a `made` hook, started in the make's commit
with its kind, what it is of (`made`: a thing's with its non-secret input, a workspace's with none) and the source, its
attempts and last error in the run's state; a workspace's is aborted at its removal's cut. A fixed thing's row is marked
in `fixed` of `pi.things.things`, written in its workspace's make commit.

---

## 24. The notes plugin, end to end

The notes plugin is gone, taken over by Markdown documents (`pi.markdown-documents`); this section stays as the
walkthrough of the pattern it showed.

Sections 3 to 6 show the kind, the store's members, the facets and the shape of `implement`. This section adds what
they don't: the store's tables and a named query, `implement` with the authors' names, and one tool.

The kind's types (`contract.ts`): `NoteText`, 1 to 10,000 characters; `Note { note, text, writtenAt, author }`, where
`note` is the note's own id (`NoteId`, `Brand<string, "pi.notes.note">`), `writtenAt` when it was
written last (an `EpochMs`, unique in its notebook) and `Author` is a person with their name now, a session's agent, or
the server; `NotesOrder`, `"newest" | "oldest"`; `NotesPage { order, rows, next? }`, whose `next` goes into `after`. A
notebook's id is a `NotebookId` (`IdOf<typeof NotesKind>`).

### `notes/store.ts`: tables and a named query

```ts
/** A note as stored: the author as their admission said (a person's id, not their name). */
export const StoredNote = obj({ note: NoteId, text: str(), writtenAt: EpochMs, author: Caller });

const Rows = notesPlugin.table("rows", {                             // "pi.notes.rows"
  version: 1,
  columns: { notebook: NotebookId, note: NoteId, text: str(), writtenAt: EpochMs, author: json(Caller, { version: 1 }) },
  key: ["notebook", "note"],
  indexes: { by_time: ["notebook", "writtenAt"] },
});
// Orders (notesPlugin.table("orders", …)): { notebook, order }, keyed by notebook.

host.serve(NotesStore, (_params, self) => {
  const rows = self.table(Rows);
  return {
    notes: self.queries(rows, { map: ({ note, text, writtenAt, author }) => ({ note, text, writtenAt, author }), reads: ["note", "text", "writtenAt", "author"] }, {
      ofNotebook: ({ notebook, order }) => query(Rows).where((n) => eq(n.notebook, notebook)).orderBy((n) => n.writtenAt, order === "newest" ? "desc" : "asc"),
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

- `add` and `edit` give the note a `writtenAt` of now, or just after the notebook's newest note, so `writtenAt` stays
  unique in a notebook (one row read through `by_time`). `edit` and `remove` refuse a note the notebook doesn't have
  (removed meanwhile, or another notebook's).
- `making` adds the first note when the make step gave `text`, with the author `callerOf(by)`: a person or an agent
  as itself; a thing, a sign-in provider or a plugin as the server. `deleted` calls `clear`.

### `notes/server.ts`: the list with its authors' names

```ts
const PAGE = 50;          // notes per page
const AUTHORS = 1_000;    // distinct authors of the loaded notes that get their names; past that a person shows by id

// in implement: `list: () => (loaded = notesList(self, store, people, thing)).value`, people = self.get(People, {})
/** A `listOf` member: it and every read declared here are followed only while the caller watches `list`. */
function notesList(self: Self, store: Reference<typeof NotesStore>, people: Reference<typeof People>, notebook: NotebookId): NotesList {
  const args = self.derive([orderOf(self, store, notebook)], ([order]) => ({ notebook, order }));   // a new order restarts at page one
  const list = self.list("notes", [[store.notes.ofNotebook, args]], { first: PAGE });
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

### `notes/worker.ts`: the notes kind's tools

Notes is an acting kind (section 6): its tools act on a notebook opened for the call, never on a held list.

```ts
export default defineFacet((_host, self) => {
  thingTools(self, NotesKind, {
    description: "Notebooks: lists of notes everyone here sees.",
    tools: ({ here }) => [make(here), read(), add(), edit(), remove(), order()],
  });
});

/** `pi__notes__notes__make`: a notebook in the session, or at `workspace`, with an optional first note. */
function make(here: SessionObjects["here"]) {
  return defineTool({
    name: "make",
    description:
      `Makes a notebook in your session, or in a place (${WORKSPACE_FROM}), with an optional first note \`text\`. ` +
      `Answers \`{ notebook }\`. ${MAKER_NOTE}`,
    parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }), text: opt(NoteText) }),
    structuredOutputSchema: obj({ notebook: NotebookId }),
    execute: async ({ workspace, name, ...input }, _api, context) =>
      answered({
        notebook: await chord((ctx) => makeAsAgents(here, workspace, NotesKind, { name, input }, ctx), context),
      }),
  });
}
```

- **`read`** pages a notebook in its order (`page`, checked at the call; `next` goes into `after`; `replay: "safe"`);
  **`add`**, **`edit`**, **`remove`** and **`order`** change one, each opening it with `getThingWith` and Write at
  the call (its refusal otherwise: "you may read n_rp but not write it (ask a person for a role there)"). A
  notebook's id comes from `pi__things__workspace__things` or the make's answer; there is no list tool.
- **The make with a first note** is one make: the kind's `making` adds the note before the make's commit, so the first
  note is there when the notebook becomes visible; a refused make removes it.
- **Page side:** the full `NotesScreen` (`notes-view.tsx`) also wires `more`, `edit`, `remove` and `action.error`;
  `NotesSettings` (`notes-settings.tsx`) shows nothing without Read, the order as text without `setOrder`, else an order
  picker.

---

## 25. Open points

What is still to decide, with whom, and the problem each decision solves.

1. **Request claims (Armin, [ERNDL-1280 Inbox: requests (pi__things__workspace__request), agent questions and
   notices](https://linear.app/earendil/issue/ERNDL-1280); section 13).** Several people may answer one request: Anna
   and Leo both start the OpenAI sign-in a session asked for, and one of them wastes it. Claims would stop that, at the
   price of a claim nobody finishes.
2. **Vault retirement ([ERNDL-1521](https://linear.app/earendil/issue/ERNDL-1521); section 15).** Pi retains previous
   vaults and their keys after migration so existing backups can still use them. How to retire them is separate from
   migrating the whole Pi to another vault.
3. **Export and import ([ERNDL-1238 Export and import of things](https://linear.app/earendil/issue/ERNDL-1238); section
   17).** Only the hooks and the HTTP transport are settled: who may export, what a workspace export holds and how a
   failed import is staged are not. Moving the coding workspace to another Pi needs all three.
4. **Closed: a remote machine's worker part (section 7).**
   An SSH host's connection settings stay its kind's own data (Edit); its worker entry gets what its own connection
   needs from `SshTargets { workspace, machine }`, admitted for the session's agent with Work there, never a key.
5. **Closed: which calls the coding tools gate.** The base has no gates (section 12): a plugin that wants a person's yes
   before some calls gives its own `beforeTool` hook and decides which calls it holds.
6. **Closed: the coding app's first-login ask and a project's start folder** (sections 8, 20). A project's make
   input (folder, machine, model) becomes its fixed Defaults in the project's own make commit, so its sessions start in
   its folder. The first-login ask is the page's: the app's start screen and the new-session sheet (and the project
   screen) offer Sign in (`AddThing` over `ModelProviderV5`) while `SessionModels` of a new session's agents there is empty.
7. **Closed: starter things that aren't fixed, and work after a workspace's make** (section 8). A workspace
   kind's `making` names the things the workspace is made with, each `fixed` or a starter thing people may change or
   remove (a place's base instructions and skills, as the apps choose), all in the workspace's own commit; work after
   the commit is the workspace kind's `made`, run as a thing kind's `made` is.

---

## 26. What changes from main

| Main | Target |
|---|---|
| `defineThing` with `settings`, `defineWorkspace` | `<plugin>Plugin.thing` without settings, with `implements` (`<plugin>Plugin.interface`); `<plugin>Plugin.workspace` declares a workspace kind, its workspaces in `pi.things.workspaces`, not `pi.things.things` |
| `serveThing` + a separate store object | `thingServer` + the plugin's store object (the store stays); members a tick gives as builders |
| `ThingParts`, `Views`, `PluginTitles`, `MeSections` contributions | `thingPage`, `workspacePage`, `interfaceHeading`, `pluginTitle`, `personView`, `groupView`, `preferenceView` |
| `thingHarnessPart` + `ThingHarnessParts` | `thingHarness` for shaping kinds (`description`, `instructions`, `hooks` while held); `thingTools` / `workspaceTools` for acting kinds (never held, hooks with the tools) |
| no code mode in main's harness | code mode installed (`models: false`); kind tools deferred, `structuredOutputSchema` |
| `HarnessSession` (`session.make`, `session.things`, `session.hold`); `notes_list`/`notes_read`/`notes_write`; tool names `<noun>_<verb>`; `models_list` | `SessionObjects` (`here`, `agent`, `given`), `getThing`/`getThingWith`, `makeAsAgents`, `hold`; the document kind's `pi__markdown_documents__document__make`, `__read`, `__write`, `__edit`; a kind's tools under its agent form, `<agent form>__<verb>`; `pi__providers__model_provider__models` (section 6) |
| `settings`, `configure` hook, `settingsOf`, `ThingSettingValues`, `Workspace.configure` | gone: state, methods and ticks; `Workspace.renameThing`, `setView` (a workspace's own `setName`, `setOpensWith`) |
| `@open`, the Access column, `noAccessForAll` | gone: a role lets in (section 11); each kind gives people the tick that means something (machines Use, logins Manage) at the rung that expects it |
| the coding app's New project and New session buttons and sheets; the add dialog's link part; its Next then a name | "+ New" everywhere opening the add sheet (`AddThing`: Recommended here, More; `start` and `opens`; a new session through `MakeElsewhere` to the coding app's start screen), each kind's make form with the name inside it and one Make (`MakeProps`); linking is gone; Settings' "Use inherited" (unlink) is "Use the one above again" (it deletes the one here) |
| Configure, Manage access | Rename (Editor), Share (Admin: `setRole`, `unsetRole`, `setPrivate`, `invite`); agents with Share use it directly |
| `MachineTypes`, `LoginProviders`, `LoginCatalogs` registries | kinds implementing an interface, with the owner's domain registries keyed by kind and interface-wide worker parts |
| machines: `everyone: []` with `@open` | people's Read at Viewer (sees it) and Use at Participant (gives Read); Work (agents, Viewer) stays a tick that gives no member |
| session kind with Read/Send/Stop/Manage | session workspace kind; the agent thing `pi.sessions.agent`, served on the server, owning the session's data in its kind's own store ([ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250)); the transcript stays on the worker; `Session({ session })` (main's `Session({ id })`) |
| `SessionFacts` reports, `SessionConfig`, the sessions store | `OwnAgent.report`, fenced by the worker's incarnation and `seq`, into the agent thing's store; the session's row facts published after its commits; no waker: a worker stays up while it runs or sleeps, and one start pass reads the agent thing's rows ([ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250)) |
| worker-local `local("harness.agent")` | `pi.harness.runtime` |
| `HarnessSession.moveLocation`, `SessionFacts.moveLocation`, `configureAgent` writing the roster | the agent thing's `setModel`/`moveLocation` behind `configure`, on the server, for people and agents alike, also at spawn; `facts.moveLocation` retired |
| a session default applied on every submit | applied when a conversation starts |
| `harness.subagents`; queued subagent messages withdrawn when Use is withheld | `subagents.tools`; queued messages are delivered whatever happens to the subagent tools thing; losing Use only stops offering the tool |
| `Workspace.make({ kind, private, defaults })`, `makes: string[]` | `make(Kind, { name, input }) → { thing }` on each host (the wire method `Workspace.makeThing`; a workspace kind's `Workspace.makeWorkspace`), `makes: string[]` of thing and workspace kinds, `making`'s `requires`, `private` and `things`; starter things on the make request |
| `Made.workspace` (the parent, for a workspace) | `making({ workspace /* the new one */, parent })`, naming the things the workspace is made with (`things`, fixed or starter things), made in its own make commit; `made({ workspace, parent, by })` after it, no stored input; no seeds |
| `putParty`/`removeParty`, `createInvite`, `makeGroup` spread over `ThingsStore`, `Workspace` | the page's verbs on `Workspace` and `Group` (`invite` with `role`); the server writes behind them internal to the things layer (the base) |
| `thingsOfKind`, `WorkspaceChildren`, `WorkspaceContents`, `Roots`, `UsableMachines`, unpaged | `useThings`, `useManagedThings`, `Workspace.children` (Pi's for the topmost places), `useArchived`, `Machines` (the nearest and the one here: `useThings`' last row); whole lists over the World's sources, paged only where a list grows without bound (Selections, the archive list, the agents picker) |
| `SessionRow` per session; pins in the sessions store | Selections over session rows (row facts and `SessionSummary`); read marks and pins are marks; no shell rows: presence shows a session's activity, a private session hides it ([ERNDL-1276](https://linear.app/earendil/issue/ERNDL-1276)) |
| one generic tool call view | `toolCard`, a parked state, code mode's card |
| things with no people tick invisible to their managers | the management listing: bare rows for Hide and Move holders |
| `Views` registered per kind | all-workspace views (`workspaceView`) and each workspace kind's; a target's views, chosen by Opens with or the address, the last choice remembered per person and workspace |
| the navigator; `/` opening the first topmost workspace | home (`/`) is drawn by an app (`?app=`, the owner's default for everyone, the first listed app in plugin order): the home app's launcher (`pi.home.app`, a fresh Pi's default), or another; Start in only on a page load at `/` |
| a view reading `useRoute`'s `rest` and calling `navigate` with `targetPath`; one view per target in the address | each view's piece through its host (`ViewRoute`, `RouteShape`, `HostedView`; `navigate` for the base and hosts only); nested views, each address naming its app or view (`?app=`, `?view=`) and its target's full path from Pi; apps chosen by the address or a place's Opens with (`appView`, every app global, `listed: false` for one no list of apps offers; `AppProps` `{ root, path, focus, route }`), `WorkspaceViewProps` `{ workspace, held, route }` (its `read`), a person's and a group's view given where `Locate` placed them (`located`) |
| groups a workspace manages, used anywhere | given roles only inside that workspace's subtree; its Share holders change the members |
| the old person page (name, groups, sign-ins), no rename | the things plugin's person and group pages (`pi.things.person`, `pi.things.group`), `Person` for the person themself and the owners, `PersonDetails` on the page and in the person's own modal route, a person's own rename (a label patch); a member here through a group opens through it (`Locate`'s `through`) |
| `/me`, the person's own page, an address of its own | the person's own modal route (`?modal=pi.chrome.me[/<section>]`) over whatever page shows, its sections the profile, the preferences (every preference's row, by group), the sections plugins add (the keys editor's) and the sign-ins; `/me` is no address (section 21, "Modal routes") |
| coding tools fixed things of the coding workspace, made in its own commit | coding tools seeded in Pi (`seed`, `override`, every tool on), a nearer one made by Override here; no Coding workspace kind; the subagents with [ERNDL-1266](https://linear.app/earendil/issue/ERNDL-1266), planned |
| the coding app's rail and settings screen as fixed components (its tree and Active only; fixed sections over `WhatIsHere`), a Coding workspace kind rooting the app | the rail's sections, rows' looks and menu items from the coding app's own registries (`CodingRailSections`, `CodingRailRows`, `CodingRailActions`), a things view in the rail over a headless model drawn by replaceable view tokens, a place's settings its Settings face in the main area (section 20); no Coding kind: the app is global and Pi opens with it |
| relative imports into other plugins, "never through /v1/web" | everything through the base's entry points (`/v1`, `/v1/server`, `/v1/web`, `/v1/web/kit`, `/v1/worker`) and the built-ins' contract files (`/v1/<plugin>`, `/v1/<facet>/<plugin>`, bundled as tracked copies) |
| a kind's `kind.ts`; another plugin's kind imported by path | `contract.ts`; built-in kinds through their plugin's contract (`/v1/<plugin>`), a third-party kind as a pinned dependency |
| `/v1*` re-exporting built-in plugins' kinds and contracts (an edit of one a restart) | `/v1*` exports the base's names only; a built-in's contract files are its entry points, an edit of one a reload |
| the things layer as the plugin `plugins/things` (`ThingsStore` its own) | the things layer in the base (`src/things`, core facets `pi.things`; `ThingsStore` base-internal); the things plugin keeps its pages and components |
| `thingHarness`, `thingTools`, `SessionObjects`, the agents' `pi__things__workspace` tools in the things plugin | in the harness plugin (`/v1/worker/harness`; the extension `pi.harness.things`) |
| the things store's secret records, read by the secrets plugin's server code | `ThingRecords` (records any plugin binds to a thing, by `owner`) and `ThingCleanups` (each owner's step when such a thing is deleted) |
| the sign-in plugin's sign-out hook in the things layer, End sign-ins on the things store | `PersonsRemoved` (every plugin's step for removed persons); End sign-ins is `PeopleSignIns.endSignIns` (the sign-in plugin's) |
| a make's model requirement in the things layer | a generic `check` requirement; the sessions plugin's `modelOfferedCheck` |
| an app's three chrome flags (its own switcher and statuses, its own account, the chrome its choice) | `chrome: "app"` (the chrome's items the same for every app); `useChrome` in `/v1/web/chrome` (its `ChromeChoice` the chrome plugin's own) |
| the invite page under the sign-in providers' routes | `INVITE_PATH` (`/_p4/invite/`) in `/v1`, served by the sign-in plugin |
| `defineThing` generating Chord's `grantable(...)` members and `flags` from its ticks | the ticks are the Chord contract's own (`ticks`, giving members and ticks); `granted` holds ticks and the members they give |
| `ticksVersion` and `migrateTicks` beside the contract's `version` | one version; tick edits through `Kind.evolve`; nothing stored keyed by ticks (roles are rows of rungs) |
| `create.input`, the hook `create`, `ThingParts`' `Create` | make naming: `input`, the hooks `making` (before the commit) and `made` (after it), `makeThing`, the page part `Make` (`MakeProps`) |
| `Workspace.link`, `unlink`, `hide`, `rename`, `make` | linking dropped: `removeThing` (deletes), `hideThing`, `renameThing`, `makeThing`, and the new `requestThing` and `moveThing` (method names differ from tick names), for things; a workspace right below is removed by `removeWorkspace({ workspace })`, archived by `archiveWorkspace({ workspace, archived })`, and moved with its subtree by `moveWorkspace({ workspace, to })`, its report held first as `MovePreview` (a workspace is no thing) |
| the agent thing's Archive tick, `setArchived`, the sessions store's `archivedAt` | archived is a workspace's: `archiveWorkspace({ workspace, archived })` on the parent's `Workspace` behind Move, unreadable until restored, `Things.archivedOf` (section 8) |
| the things store's `pending` table and its runners | persisted jobs of the things store: `pi.things.retire`, `pi.things.remove`, `pi.things.gone`, `pi.things.sign-out`, and a make's `pi.things.making` and `pi.things.made` (sections 4, 23) |
| no requests, vault, preferences | sections 13, 15, 16 |
| names by hand (`notes.notes`, `coding.pinned`) through the raw definers in `/v1`; routes under `/_p4/<plugin>/` | `<plugin>.<name>` through `plugin("<name>")` only (built-ins `pi.<plugin>`); full ids in addresses, also in a path segment (section 2, "Names"); routes under `/x/<plugin>/`; no registration check |
| a `package.json` per built-in plugin, its npm name the plugin's name | the built-ins one repository (`plugins/package.json` with `"chord": { "plugins": ["*"] }`), no `package.json` per plugin; Chord names a plugin by its folder's path, `plugin("<name>")` names what it declares (section 2) |
| per-thing tick rows: kinds' default ticks (Everyone here, Agents, guests), maker rows, the owner route, Who may's ✓/✕ cells, Make ticks (`@make:*`), `makers`, `madeIn`, a workspace's Guests group, people switches | roles (section 11): rows of a rung per party at a place or on a thing, holding below; Private; `atLeast` on ticks; `make: { atLeast, for? }` on kinds; `seed`, `override`, `appliesOnlyBelow`; `ShareList` and `Share`; guests are persons with a role |

---

## 27. The rework order

0. **Chord:** `listOf` and `whileFollowed`, with the reads declared in a followed member's builder followed only while
   it is watched; a base change answered as "restart needed" with the files; ticks in remote contracts with `evolve`
   tick edits, `tickMapping` and `ticksOf`; Chord's shared entries removed, third-party contracts as pinned
   dependencies.
1. **The things layer:**
   - interfaces (`defineInterface`, `thingInterface`, `thingAs`, the interface-wide parts and headings) and kinds
     implementing them; workspace kinds (`defineWorkspace`) with workspaces out of `pi.things.things`;
     the `pi.things.pi` and `pi.sessions.session` workspace kinds;
   - the agent thing on the server owning the session's data, `SessionAccess`, the worker's route checks and fenced
     `OwnAgent` reports ([ERNDL-1250](https://linear.app/earendil/issue/ERNDL-1250));
   - workspace views and their choice; roles (section 11: rows, rungs, Private, Share); the
     management listing;
   - private making, `requires`, the things a workspace is made with (fixed or starter) in its own commit, and a
     workspace kind's `made`;
   - the lists of section 14 with paging through the index;
   - code mode in the harness;
   - every built-in kind promised through its plugin's contract (`/v1/<plugin>`); third-party kinds as pinned
     dependencies; `Kind.evolve`;
   - `names.md` and `thing-practices.md` (the name for `kind-pattern.md`) follow the new words.
2. **The plugins** onto the new API: notes, checklist, canvas, prompt, providers (the model provider kinds),
   environments (the machine kinds), files, terminals, sessions, harness, subagents, transcript, tools, backup, layout,
   chrome, sign-in, people pages.
3. **The routes:** the nested pane grid, the routes and a target's views (section 21); home is the home app's launcher
   (things-decisions 217).
4. **The coding app:** the `pi.coding.project` workspace kind, the app global with Pi opening with it, its
   registries, the settings sheet, sessions in lists over Selections
   ([ERNDL-1276](https://linear.app/earendil/issue/ERNDL-1276)), the rail with fixed arrangement defaults, tool cards.
5. **The inbox** (requests with `pi__things__workspace__request`), **the vault** (the `file` kind; model providers move
   their credentials into it), **preferences** (replacing `MeSections`; the rail's arrangement becomes
   `pi.coding.sidebar`). Until then logins keep their credentials as on main and `MeSections` stays.

Export and import have no step yet (section 17).

## 28. Configuration files

Everything a person configures is a file or a setting in the app. Pi reads files and never writes them: no `pi.json`
written at a start, no config folder made or `chmod`-ed (a read-only folder Nix made is fine). The base reads every
config file for its owner, so a plugin never finds, watches or parses its own.

**Places.** A file `<name>` (`<stem>` is `<name>` less `.json`) is read from two layers, strongest first:

| Layer | Linux | macOS | Windows |
| --- | --- | --- | --- |
| `admin` (device policy) | `/etc/pi/<name>`, then `/etc/pi/<stem>.d/*.json` by name | `/Library/Application Support/Pi/<name>`, `…/<stem>.d/*.json`; for `pi.json` then managed preferences `com.earendil.pi`, key `Policy` | for `pi.json` only `HKLM\SOFTWARE\Policies\Pi`, value `Policy` (a REG_SZ), read at the start, each apply and `check` |
| `pi` | the Pi's config folder (`~/.config/pi/server/<name>/`, `--dir`'s folder) | same | same |

`organization` (Radius's document, later) sits between them in `ConfigLayer`; nothing produces it yet. Within a layer a
later source replaces an earlier one's fields (objects merge key by key; arrays, scalars and `null` replace). No
variable moves an admin path.

**Trust.** Every file, link and folder on the way to a device policy source must be root's (macOS: also the `admin`
group's) and written by nobody else; a sticky folder others write to (`/nix/store`) is only a way through to a root's
entry. The Pi's own config may be the user's or root's, never writable by others, by its group only when that is the
user's private group (a group of the user's alone: Ubuntu's umask 002 passes, macOS's `staff` doesn't). A chain is
walked component by component and the leaf read without following a link and matched to the walk; everything walked
is walked again after the read, and anything that moved means the observation is taken again: never half of two
installs.

**Formats.** `jsonc` (p4's own formats: `pi.json`, `keybindings.json`; pi's `models.json`) takes `//` comments and
trailing commas; `json` (pi's `mcp.json`) is plain. A BOM is dropped, an empty file is `{}`. A problem says where
("not valid JSON at line 3, column 17"), never a parser's text, which quotes the file.

**States.** A file's state carries both layers of one observation and one generation from a process-wide sequence:

```ts
type ConfigState<T, A> = {
  name: string; generation: ConfigGeneration;
  layers: { admin: LayerRead<A>; pi: LayerRead<T> };
  problems: ConfigProblem[];            // value-free: source, pointer or line and column, kind, text, what was done
};
type LayerRead<T> =
  | { kind: "read"; value: T; sources: { source: ConfigSource; value: T; kept: boolean }[] }   // kept: last good bytes
  | { kind: "absent" }                                                                     // no source, confirmed
  | { kind: "unreadable"; problems: ConfigProblem[]; held?: { value: T; sources: … } };    // held: last read since absence
```

- **Disappearance is not intent.** A dangling link, a loop, no access, a failed listing is `unreadable` (held), never
  `absent`. A consumer removes an entry only when it is missing from a `read` layer, or for an `absent` layer.
- **Settle.** What may be passing (bytes that don't parse or fail the schema, an empty file, a source gone or
  unreadable) counts only when an observation 500 ms later agrees, also at the start: an editor's truncate-then-write
  is never taken. Bad bytes keep the source's last good value (`kept`) until fixed; a source never good is left out.
  The limit: no reader tells intent through a gap longer than the settle; admins replace files atomically (a rename,
  a link swap), as Nix does.
- **Watching.** Live through Chord's file watcher (`@earendil-works/chord/files`) on the folders a file's chain goes
  through (never an immutable store entry's); everything is read again at the start, at each apply and at `p4 config
  check`, which is when what a folder watch can't see (a `chmod`, a same-bytes replacement) shows.

**A plugin's own file** (`/v1/server`):

```ts
// server facet: declare it (one declaration holds a name: the plugin holding it keeps it; another's attach is refused)
export const McpFile = defineConfigFile({
  name: "mcp.json", format: "json",
  schema: obj({ mcpServers: opt(map(unknown())) }),          // the owner's schema decides: raw entries arrive whole
  display: { "/mcpServers/*": "present" },                   // what may be shown; required
  reporters: [mcpPlugin.id("keeper")],                       // whose report `p4 config check` waits for
});
self.contribute(ConfigFiles, [McpFile]);

// an object's factory
const file = configFile(self, McpFile);                       // bound in the factory, used anywhere after
self.on(self.follow(file.attach), ({ value: state }) => {     // the state now, then every new one
  …
  file.report({ generation: state.generation, reporter: mcpPlugin.id("keeper"), entries });   // every generation
});
// in the transaction that commits a write decided from a state:
tx.check(() => file.current(state.generation));              // synchronous: an older state never lands
```

Third parties name their files `<plugin name>.json` or `<plugin name>.<short>.json`. A winner change (a reload, the
holder's plugin gone) is a fresh publication with a new generation, never a transfer; the old holder's follow ends.

**What may be shown.** Config files hold credentials. `p4 config`, `check`, the agents' config tool, problems and the
start result show only what a declaration's `display` allows, by JSON pointer pattern (`*` one key): `"present"`
shows `(set)`, `"value"` the value (only where the schema types it throughout: `defineConfigFile` throws otherwise),
a function a safe label (one that throws shows "(hidden: its label failed)"). A pointer is cut back to the deepest
shown part. Owners show values they validated through a report's `effective`, a `ShownValue` only `shownValue(value,
schema)` makes.

**Reports.** `ConfigReport` (`generation`, `reporter`, `entries`: per entry `at`, `layer?`, `status` `applied` |
`not-applied` | `waiting` | `held` | `next-start`, `rule?`, `effective?`, `running?`, `text`) is kept beside the
state, dropped for an old generation and at a new one. A file's reporters split its pointers without overlap.
`ServerRuntime.config.check(ctx)` reads everything again, waits for each file to settle and for every reporter of the
settled generation, within 30 s, and says who is pending.

**`pi.json`** is the base's own file (`pi.config` reports the port and the keys it drops; `pi.plugin-sources` its
plugin sources and `updateChecks`, from a running server only: offline they are said not checked):

```jsonc
// ~/.config/pi/server/default/pi.json: open where the base owns a section; an unknown key is dropped and reported,
// a restriction ("make", "allow", "deny", "ownFolder", "allowSources", "required") is "only device policy may restrict"
{ "$schema": "https://pi.dev/schemas/p4.schema.json", "port": 9000,
  "plugins": { "sources": [], "off": ["pi.ssh"], "on": [], "updateChecks": true },
  "kinds": { "pi.tools.coding": { "value": { "disabled": ["bash"] }, "lock": true } } }
// /etc/pi/pi.json: closed (a typo refuses the start), validated whole on every read
{ "kinds": { "pi.mcp.server": { "allow": [{ "url": "https://mcp.acme.internal/" }, { "command": "npx", "folder": "/opt/acme" }] } } }
```

- A device policy that is malformed, unreadable (a dangling link too), not root's, or whose matchers don't validate
  (a URL by a real parse: http(s), no query, fragment or user part; a folder full, made canonical) refuses the start
  with the reason; a `radius` pin is refused as "not supported yet"; `port` and the plugins section are refused there
  (the device policy's plugins section comes with its enforcement). The other files' device policy never stops a
  start: a bad one is held and reported.
- **The port**, the first that applies: `--port` (this start only), `pi.json`'s `port`, the port the Pi picked at an
  earlier start (`<data>/port.json`), else 8799 for the default Pi and a free one for others, then kept there.
- **The start result:** a refused start says why: `p4 start` and `p4 server` print each problem's file, place and
  reason (`StartFailure`, `base.md` "The start result"), also after the supervisor gave up (`start.json` in the state
  folder, which the Mac app reads), and `p4 status` repeats it; a long start prints its steps.
- `ServerRuntime.config` (`pi.server-runtime` version 6): `piConfig`, `state(file)`, `attach(file)`,
  `current(name, generation)`, `report(name, report)`, `reconcile`, `check`, `reports`.

**The device policy's plugins section** (planned, [ERNDL-1843 Admin file: which plugins load](https://linear.app/earendil/issue/ERNDL-1843);
its schema and compile are in `src/plugin-policy.ts`, not yet read at the start): closed, compiled once per start and
holding for the server's life; an edit shows "restart to apply" and `next-start` in `p4 config`.

```jsonc
// /etc/pi/pi.json
{ "plugins": {
    "ownFolder": false,                     // neither of the owner's plugin roots loads
    "sources": ["/opt/acme/pi-plugins", "npm:@acme/tools@2.1.0"],  // required; relative to the declaring file
    "allowSources": [{ "npm": "@acme/*" }, { "git": "github.com/acme/*" }, { "folder": "/opt/acme" }],  // [] admits none
    "required": ["acme.tools"],             // only a shipped or an admin source supplies it
    "deny": ["pi.ssh"] } }                  // never loads, on any host, no switch
```

- `on`, `off` and `updateChecks` are the Pi's own: the device policy refuses them with a hint ("use deny (never
  loads)", "use required (always loads)").
- The start is refused (`PolicyRefused`, each problem with its pointer and file) for a name the manifest's rule
  refuses, a source that doesn't parse (a folder in the registry's policy: files only), one key listed with two
  requests, an admin folder that is missing, no folder, holds no repository or isn't root's alone on its whole real
  path, a pattern that can't match as written, a name both required and denied, a denied plugin the base requires or
  keeps always on.
- `allowSources` matches a source's key only (`npm:<name>` by scope and name, `*` within a part; `git:<host>[:<port>]/
  <path>` by host, port when given, then segment by segment; `dir:<real path>` at or below the folder), never its
  version or ref; it binds the Pi's file and the app's sources, never the shipped plugins or the admin's own.
- Its report (`pi.plugin-policy`) gives each field `applied` or `next-start` (`running` beside `effective`; sources by
  their labels), a problem `not-applied` at its pointer, and a denied name matching no plugin `not-applied`.

**Reading the config:**

- **`p4 config [check] [--pi | --dir] [--json]`:** each file per layer (its sources as found, where each chain of links
  ends, read, kept or unreadable), the parts its display lets show, its problems and each owner's entries (status,
  rule, effective and running values, text). Online it asks the running server (the control plugin's commands
  `config` and `config-check`, within 60 s; the check's own deadline is 30 s), else it reads itself: `pi.json` in full,
  every other file found (in the Pi's folder, the device policy's, its drop-in folders) for its sources, ownership and
  syntax only, saying what it couldn't check ("not checked offline: mcp.json's entries (pi.mcp): start the Pi").
  `check` exits 1 for a problem, an entry not applied or held, or an owner not heard. `--json`: `{ "v": 1, "files":
  ConfigFileReport[], "checked", "pending" }`, stable. The agents read the same through `pi__control__plugins__config`
  (section 6).
- **Published schemas** (`apps/p4/schemas/`, generated by `npm run generate:schemas`, shipped, served by pi.dev):
  `p4.schema.json` (a Pi's `pi.json`) and `p4-admin.schema.json` (the device policy's), each taking `$schema`;
  `p4-plugin.schema.json`, a plugin's `plugin.json` as written (`PluginManifestFile` in `src/plugin-manifest.ts`):
  what the manifest's reader reads without a warning, but for `version`, which it can't require outside the shipped
  plugins (section 21, "Plugins").

Planned with [ERNDL-1840 Config files](https://linear.app/earendil/issue/ERNDL-1840): `keybindings.json` read through
`configFile` (section 21), with the device policy's keys below the Pi's, and its schema `p4-keys.schema.json`.
