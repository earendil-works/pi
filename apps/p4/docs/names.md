# Names

One name per thing, used the same way in plugins, contracts, pane kinds, code and docs (owner, 2026-11-14). A plugin
is named after the one thing it owns; its contracts and its pane kind carry that name. Chord's own terms (host, link,
plugin, facet, contract, object, reference, registry, document, table, derive, native, routine, job) keep their
meaning from `packages/chord/docs/design.md` §2.

| Name | Means | Not |
| --- | --- | --- |
| Pi | one installation of p4, with one owner | instance |
| owner | the person who owns the Pi and installs its plugins: a person with the owner flag | admin |
| person | anyone who signs in, the owner among them (an invite link makes the others) | user, guest |
| group | persons put together (a family, a team), managed by its own tick | role, team |
| workspace | a place that holds things and people (Pi, a project, Family), of a workspace kind; Pi is the root. Not a thing: its own line in `things.workspaces` | folder, space |
| workspace kind | what a workspace is (`defineWorkspace`: `things.pi`, `things.plain`, `sessions.session`, `coding.project`): data, hooks and a look, no contract of its own (every workspace's is `Workspace`) | workspace type |
| session | a session workspace: a leaf with one agent, its own worker and store; its id is its workspace's | chat, thread |
| party | whom a grant names: everyone here, the agents, a person, a group, one session's agent | |
| thing | one record of a kind a plugin brings (a canvas, a notebook, a login, the coding tools, a session's agent), with one id and a name, linked in one or more workspaces | resource, feature |
| kind | a plugin's type of thing (`defineThing`): its members, ticks, default ticks and makers; it may implement one interface | type |
| interface | a contract many kinds implement (`defineInterface`: `environments.machine`, implemented by this device and an SSH host); consumers hold a thing through it without naming its kind | family, trait |
| implementing kind | a kind that implements an interface (`defineThing(name, { implements })`), the interface's members merged into its contract | family member |
| kind hooks | a kind's or workspace kind's server hooks (`making`, `made`, `deleted`, `workspaceGone`), in one registry, `KindHooks` (`things.kind-hooks`), for both | thing hooks |
| things a workspace is made with | what a workspace kind's `making` answers in `things` (`WorkspaceThing`): made in the workspace's own commit, each a fixed thing (`fixed: true`) or a starter thing (`fixed: false`) | seeds, starter kit, fixed things (for the whole list) |
| tick | a right on a thing, granted to a party where it is linked (Read, Draw, Bash; the workspace ticks Link, Hide, Configure, Manage people, Manage access; Make) | permission, scope |
| grant | one row giving (or withholding) one tick to one party on one thing in one workspace | |
| answer | what a caller gets for a thing in a workspace: its ticks (perhaps none), from the things plugin's index | |
| conversation | one line of talk in a session; branches and subagents are conversations | |
| transcript | a conversation's entries, and the plugin and pane that own them | chat |
| entry | one item in a transcript (a message, a tool call, a marker) | |
| run | the agent's work from an input to its answer | |
| turn | one assistant answer plus its tool calls; a run has one or more turns | |
| harness | Durable in the session's worker, which composes what the agent gets | |
| extension | what a kind's things give the harness: tools, prompt sections, hooks; one per kind and session | |
| tool | one thing the agent can call | |
| model | a language model | |
| provider | who offers models (and signs the owner in to them) | |
| machine | a thing whose kind implements `environments.machine`: This device, an SSH host; people use it (Use), the agents run commands there (Work) | environment, host |
| This device | the machine p4's server runs on: the environments plugin's one thing in Pi | local machine, localhost |
| machine rule | who may use a machine: a person needs Use, an agent Work, server code always may (`machineAvailable`, `checkMachine`) | access check |
| environment | where the agent's tools run at a location on a machine: Durable's `ExecutionEnv`, each machine kind's from `MachineEnvs` | env, hands |
| location | where a conversation works: a machine and a full folder path on it | place |
| org | a company that manages its members' Pis | company |
| view | one way to look at a target (a thing of a kind, a person, a group): an entry of the things plugin's `Views`; a kind has 0 to n | pane, panel, app |
| component | a React component a plugin offers others to place (`defineComponent`, `Components`, `useComponent`): the pane layout, the navigator. Its token has no `View` suffix (`PaneLayout`, `Navigator`, `Settings`); `TargetView` is the decided name of the one that draws a target in its view | view |
| layout | how a view arranges its panes: the layout plugin's pane layout (splits and tabs; chips on a phone) | |
| slot | a place inside a view where other plugins add parts | |
| chrome | the page's frame: the top bar (crumbs, person menu, connection), the navigator beside the main area, and the corner button over a view that takes the whole page | workbench |
| question | something a person is asked: an ask or an approval | |
| artifact | something a session made to be shown | |
| identity provider | how a person proves who they are (Radius, this device) | |
| invite | a link that lets a person join | |
| sign-in | one browser or device signed in as someone | session (for logins) |
| admission | Chord's decision, before an object's factory, whether and at which level a principal gets it | access check |

## Names inside a plugin

One plugin, one name, carried by everything it owns. The names are p4's; the worked example is p3's notes plugin
(`apps/p3/plugins/notes/`, package `@earendil-works/p3-notes`, its kind still in `kind.ts`) until p4's notes item builds
its own, and the paths in the last column are under `apps/p3/`. [ERNDL-1255 p4: Guides follow the new words:
thing-practices.md and names.md](https://linear.app/earendil/issue/ERNDL-1255) brings this guide to the target API's
words.

| What | Its name | Example |
| --- | --- | --- |
| the folder and the package | `plugins/<plugin>/`, `@earendil-works/p4-<plugin>` | `plugins/notes/package.json` |
| the kind | `<plugin>.<kind>`, lower case; with one kind the two may be the same word | `plugins/notes/kind.ts:61` (`notes.notes`); `canvas.board`, `prompt.instructions` |
| the kind's constant and its contract | `<Thing>Kind`, `<Thing>` | `plugins/notes/kind.ts:92` |
| an interface and its versions (p4) | `<plugin>.<noun>` (one name space with kinds and workspace kinds); its constants `<Noun>V1`, `<Noun>V2`, ... | `environments.machine`, `MachineV1` (`target-api.md` section 7) |
| a workspace kind (p4) | `<plugin>.<noun>`; its constant `<Noun>` or `<Noun>Workspace` | `coding.project` (`Project`), `sessions.session` (`SessionWorkspace`) |
| a tick | a verb, lower case, never a member's name; its label's key is `tick<Name>` | `plugins/notes/kind.ts:84` |
| what a tick gives, as a constant | `<THING>_<TICK>S` | `plugins/notes/kind.ts:54` |
| the store and its tables | `<plugin>.store`; `<plugin>.<rows>`, `<plugin>.settings` | `plugins/notes/store.ts:38`, `plugins/notes/store.ts:67`, `plugins/notes/store.ts:75` |
| an index | `by_<what it orders by>` | `plugins/notes/store.ts:71` |
| another served object | `<plugin>.<what>` | `plugins/prompt/set.ts:15` |
| the messages namespace and keys | the plugin's name; keys are names (`noNote`), never English | `plugins/notes/messages.ts:8` |
| a tool | `<plugin>_<verb>`; in a plugin with several kinds the kind's noun (`skills_read`) | `plugins/notes/worker.ts:52` |
| files | `kind.ts`, `store.ts`, `server.ts`, `worker.ts`, `web.tsx`, `messages.ts`, `<thing>-view.tsx`; a second concept after what it is | `kind-pattern.md`, section 1 |
| a view's id | the kind's name while it has one view | `plugins/notes/web.tsx:17` |
| a test hook | `data-<plugin>…` on the view's root (its mode) and on each control | `plugins/notes/notes-view.tsx:48` |
| a route | `/<plugin>/<what>` | `plugins/files/kind.ts:94` (`/files/download`) |
| a contributing object | `<plugin>.<what>` | `plugins/files/transfers.ts:56` (`files.transfers`) |
| a log or error text | starts with `<plugin>: ` | `plugins/notes/store.ts:178-180` |
| a test | the `describe` names the mechanism, the `it` the rule; never a review round | `plugins/notes/test/server.test.ts:97` |

In the target API (p4; decisions 172, 173) a kind's file is `contract.ts`, making uses `input`, `making` and
`makeThing`, and a member is never named like a tick (`target-api.md` wins over this table).

Recorded exceptions (decision 120): the kinds `files.browser` and `terminals.pane` keep their names; the coding tools
keep Durable's tool names `read`, `write`, `edit`, `bash`; a kind with many actions has one tool with a tagged action
(`terminal`).

Changed on the branch `skeleton` (2026-11-22, `apps/p3/docs/base.md`): lock, layer and sheet are gone with locks;
person, group, member, thing, options, view and chrome as above.
On 2026-11-23 (`apps/p3/docs/base.md`, "Things"): party, content, everywhere, follows and keep are new; thing and
options changed (a thing is a record with one id and an owner, no longer "added with options").

Names still to choose (docs audit, 2026-11-14): a word for a provider's login (here "sign-in" means a signed-in
device); a word for the loader refusing a plugin (here "admission" is Chord's pre-factory decision); Durable's
conversation "view" against the pane "view"; p2's "workspace" (files and diffs) against "session: one agent
workspace"; groupings (sidebar sections), shares, the org profile, the plugin registries (`ViewKinds`,
`ArtifactKinds`). Lock ids must follow plugin names (`coding.bash`, `conversations.reach`, `locations.places`,
`terminals.use` do not yet).
