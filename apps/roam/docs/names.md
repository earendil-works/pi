# Names

One name per thing, the same in plugins, contracts, code and docs. A plugin is named after the one thing it owns,
and everything it owns carries that name. Chord's terms (host, link, facet, contract, object, reference, registry,
table, query, list) mean what `packages/chord/docs/design.md` §2 says. A new word is Mario's decision.

## The words

| Name | Means | Not |
| --- | --- | --- |
| Pi | one installation of Pi Roam, with its owners | instance |
| owner | a person with the owner flag: owners have every power on the Pi and install its plugins; the machine's owner (whom the owner link signs in as) is always one | admin |
| person | anyone who signs in, the owners among them | user, guest |
| group | persons put together (a family, a team) | role, team |
| sign-in | one browser or device signed in as someone | session |
| invite | a link that lets a person join | |
| workspace | a place holding things, people and (unless a leaf) workspaces; the root is the top one. Not a thing | folder, space |
| root | the one workspace with no parent (workspace kind `pi.things.pi`, `PI_WORKSPACE` in params): what applies everywhere lives there. Stored as "Root", the name agents and logs read; people read "Global" (below, "The root on the page") | Pi (as a place), home, top |
| workspace kind | what a workspace is (`<plugin>Plugin.workspace`: `pi.sessions.session`); every workspace's contract is `Workspace` | workspace type |
| session | a session workspace: a leaf with one agent thing and its own worker | chat, thread |
| thing | one record of a plugin's kind (a document, a login, a session's agent), with an id and a name, linked in one or more workspaces | resource, feature |
| kind | a plugin's type of thing (`<plugin>Plugin.thing`) | type |
| configuration | a kind someone sets up for the places below (coding tools, instructions, session defaults, a login), declared with `thingPage`'s `configuration: true` (`isConfiguration`); the rest is content (a document) | settings, config kind |
| interface | a contract many kinds implement (`<plugin>Plugin.interface`: `pi.environments.machine`) | family, trait |
| kind hooks | a kind's server hooks (`making`, `made`, `deleted`, `workspaceGone`), registry `KindHooks` | thing hooks |
| fixed thing, starter thing | what a workspace kind's `making` answers (`WorkspaceThing`): fixed stays, a starter may go | seeds |
| keyed thing | a thing made with a `key` (`makeThing(..., { key })`): its id derives from the key, so a delete and a make again keep the id | kept thing (for any keyed one), stable thing |
| kept thing, keeper | a keyed thing a plugin (its keeper, `keptBy`) keeps in step with an entry of a config file (`kept`: keeper, layer, file); only server code removes it, nobody moves it out of Pi | managed thing, marked thing (a mark is a person's value on a row) |
| a thing named by key | a config file's `{ "thing": "<kind>:<key>" }` (a keyed thing) or `{ "thing": "<kind>" }` (a kind's seeded thing): `ThingByKey`, read once where it is applied | thing reference (a reference is Chord's held object) |
| link | a thing's place in a workspace; shown below unless hidden | share, attach |
| party | whom a role is given to: a person, a group, a session's agents (`agent:S`) | principal, member |
| role | a party's rung at a place or on a thing; a plugin role is an extra on a row (`plugin().role`) | permission level |
| rung | Viewer, Participant, Editor, Admin, or None (removed here) | level, tier |
| row | one party's rung at a place (holding below) or on a thing | grant, ACL entry |
| elevation | a party's Admin at a place on top of its role there, given by a person, until an optional end (target §11, "Elevations"): agents ask for one, the approver chooses its end, Take back or its end removes only it | grant, temporary role, sudo |
| Private | a place where rows from above stop (an Admin's still passes) | locked |
| tick | one right a kind grants, named by the lowest rung that has it (`atLeast`): Read, Write; the workspace's Present, Request (people only), Make, Move, Rename, Hide, Share | permission, scope |
| answer | a caller's ticks on a thing in a workspace, perhaps none: what their rung there gives | |
| admission | Chord's decision, before an object's factory, whether and at which level a principal gets it | access check |
| the World | the things layer's in-memory picture of workspaces, role rows, where each thing lives and the switches: answers, lists, `Locate` | index, cache |
| row fact | what a list shows of a row besides its name: `touchedAt`, `attention`, a summary | metadata |
| mark | a per-person value a plugin declares on rows (`<plugin>Plugin.mark`) | tag |
| shared text | a text several people and agents edit at once, one per thing, kept by the base (`<plugin>Plugin.text`, `textServer`, `useCollabText`, `TextEditor`; target-api §4, "A text per thing") | collaborative document, CRDT, doc |
| live text | a thing's shared text where it replaced saved versions: edited and kept as it changes (a Markdown document's; target-api "Markdown documents") | current version, draft |
| the text now | a shared text as its owner has it when a server read or edit runs (`Text.at(…).read`, `replace`, `setText`, `quote`): what a replacement's `old` must match, never an older read | latest version, current text |
| lineage | the history a shared text's character ids belong to (`TextLog.lineage`, `TextAnchor.lineage`, a cursor's): ids name characters within one lineage only, and a fold starts a new one | version, generation, epoch |
| fold | a shared text's ids made anew as one run, without tombstones, as a new lineage, once they outgrow the text (`text-fold.ts`; a row of the log, never a stored-data change) | compaction (a session's context's word), GC, rebase |
| anchor | a stretch of a shared text named by the ids of its first and last characters (`TextAnchor`, `session.anchor`, `rangeOf`, `committedRangeOf`, `quote`): what a document's comment holds, so it moves with the edits | range, position, selection |
| member (of a text) | a client a shared text's owner knows by its number and its caller's mark, each of its batches taken once (its join row; at most `KEEP_MEMBERS`). Always "a text's member": a bare member is Chord's (a contract's state, method or event) | participant (a rung), party, user |
| mark (a member's) | the digest of a text member's caller key on the log every reader follows (`markOf`, join rows), so the key itself never goes out with the text. Always "a member's mark": a bare mark is a person's value on rows (above) | hash, caller key, fingerprint |
| agent | a party, not a thing: a session's main agent and subagents, living in its agent thing | bot |
| agent thing | the thing in a session holding its agents (`AgentKind`, `pi.sessions.agent`) | |
| agent network | the sessions an Agent to agent tools thing in effect covers (at or below its place, until an Override here fences a place below or a Disable here takes it out): their main agents may message each other (`pi.agent-to-agent`); always "agent network" | network, channel, group |
| inbox (a session's) | a session's agent to agent setting: who may start with it (`open`: any session of its agent network; `replies`: only those it wrote to). Always "a session's inbox": the Inbox is the requests' (target-api §13) | mailbox |
| device policy | the admin's `pi.json` (the strongest config layer); what restricts kinds, with the organization's later | admin config |
| restriction | a device policy's `make`, `allow` or `deny` for a kind or an interface (`policy.restrict`) | rule, ban |
| blocked | a thing the installed policy holds back (`Block`): no answer, a manager's bare row with the reason | disabled, forbidden |
| value from a file | a seeded kind's field a config layer's `kinds` entry sets (`kinds["<kind>"].value`), pushed to Pi's seed when the file's value changes | setting from a file, override |
| lock | a config layer's `lock: true` on a seeded kind: its fields fixed, a divergent write refused at the commit, the withheld ticks out while it is in force; released (the Pi's own) or held closed (device policy's) when it can't apply | pin, freeze |
| being applied | a lock requested and not in force yet: the seed held back from everyone but server code until the store reads the locked values ("Being applied") | pending, syncing |
| default from pi.json | a value from a file without a lock: the Settings face says "Default from pi.json: <fields>", and a person's later change stands until the file's value changes | preset |
| conversation | one line of talk in a session; branches and subagents too | |
| transcript | a conversation's entries, and the plugin and view that show them | chat |
| mention | a person, a thing or a file an input names with `@`: its type, its `subject` (what it names) and its label; stored with the input, expanded for the agent | reference (Chord's word for a held object) |
| hold | what a component's `useHeld` (or `useThing`, `useWorkspace`, …) answers: `loading`, `unavailable`, `failed` or `ready` with its `held` | outcome, ref state |
| held | the object a ready hold gives page code: `data` (the members `read` names), `can` (a snapshot per granted tick), `plain` | ref (the raw reference stays inside the base) |
| read | the state members a holder or a registration names: what its hold follows and what `held.data` has | follow (Chord's word, inside the base) |
| installed app | Pi's page, or a plugin's own page with a manifest, added to a home screen or a desktop by the browser (page.md "Installable and offline"). Always "installed app" or "app on a home screen": a bare app draws the main area (`appView`) | PWA (but in `/pwa`, the prefix of Pi's own on Android), home-screen app, WebAPK |
| page slot | state a plugin keeps for the page's life, per part, across a plugin reload (`pageSlot`) | page state, store |
| registration fields | `id`, `component`, `icon`; a part as `{ component, read? }`; an entry a place registry draws at its place as `{ slot, part, order?, component }` (page.md, "Extending the page: three mechanisms") | `view`, `app`, `View`, `Icon` |
| mention type | what a mention can name, declared once by its owner (`defineMentionType`): `pi.mentions.party`, a thing kind's | |
| entry | one item in a transcript: a message, a tool call, a marker | |
| run | the agent's work from an input to its answer | |
| turn | one assistant answer plus its tool calls; a run has one or more | |
| harness | Durable in the session's worker | |
| extension | what a kind gives the harness: tools, prompt sections, hooks | |
| tool | one thing the agent can call | |
| model, provider | a language model; who offers models and signs the owner in to them | |
| Configure, Sign in | a model provider's two ticks (Admin's) over its configuration (connection, headers, custom models, overrides) and its key: Configure for all, Sign in for people | Edit, Settings, Login |
| compatible endpoint | a model provider for any server speaking an API pi-ai knows at an address (`pi.providers.compatible`: a local Ollama, a company gateway), its models its configuration's | custom provider, OpenAI-compatible |
| key value | a provider's key or header given as pi's `models.json` writes it, `"$NAME"` (a variable of the login shell) or `"!command"` (its output), resolved per request; an owner's in the app, or a file's | reference (a thing's in another place), secret, env key |
| machine | a thing implementing `Machine`: This device, an SSH host | environment, host |
| This device | the machine Pi Roam's server runs on | local machine, localhost |
| Global Radius | the Radius account thing at Global (`RadiusAccount`): the Pi's Radius sign-in | Radius login, root Radius |
| machine rule | who may use a machine: a person needs Use (hands-on) or Read (watching), an agent Work (`checkMachine`, `machineAccess`) | access check |
| environment | where the agent's tools run: Durable's `ExecutionEnv`, from `MachineEnvs` | env, hands |
| location | where a conversation works: a machine and a full folder path on it | place |
| alias | the name an MCP server's tools go by (`mcp__<alias>__<tool>`): a server thing's own (`McpServerKind`'s `alias`, its name while unset), an `mcp.json` entry's name in the file. Names tools only, never the sign-in | tool name, nickname, namespace (pi-mcp's word for the tools' prefix) |
| server key | which sign-in an MCP server by URL uses (`McpServerKey`, `serverKey`): its alias's namespace and its address, and the machine for a loopback address; a thing whose key a file's entry has replaces that entry | server id, credential key |
| view | one way to show a target (thing, workspace, person, group); a kind has 0 to n | pane, panel |
| app | draws the whole main area (`appView`) where the address names it or a place opens with it; a listed one (the default) is offered by Switch app, the corner button, the app tiles and Opens with | view |
| modal route | a registered page part drawn over the main area, named by `?modal=<id>[/<piece>]` (`modalRouteView`, `<plugin>Plugin.modalRoute(short)`, its id a `ModalRouteId`): one at a time, over whatever page shows, one history entry (the person's settings, `pi.chrome.me`) | overlay (any modal layer, the commands' word), modal (Elanor's component, a scope's modality), panel, dialog, layer |
| app choice | an app named in the address by `?app=<app>` (Switch app, a tile, a row's "Open in <App>"): moves from there stay in it until one reaches a workspace opening with another app | override, pick |
| app link | a link to a target from where it is drawn (`useLinks`): in the app drawing the page, but a workspace whose own Opens with names another app opens in that app; moves go the same way (`appOfLink`) | |
| arrival address | a target's address by its ids alone, `/at/w/<ws>…` with `?from=<app>`, what a link writes; the page replaces it in place with the full address once the target's `Locate` answers | short link |
| destination | where a link or a move to a target asks to go (`Destination`: the drawing app's piece, Settings, an app, a view, the target's defaults) | intent, face |
| piece | a view's or app's own part of the address, after `/-/` (a modal route's: after its id in `?modal=`) | route state |
| view host | the page part that resolves and draws a target's view (`ViewHostProvider`, `HostedView`; `useLinks().open` asks the nearest) | router |
| component | a React component offered to others (`<plugin>Web.component`), no `View` suffix (`PaneLayout`) | widget |
| layout | the pane grid: splits, tabs, chips on a phone | |
| chrome | the page's frame: title bar, statuses, account | shell |
| title bar | the window's one top row, the chrome's: beside an app window's controls, the statuses and the account at its end, the page's items and title where it gives any (`TitleBarItem`, `TitleBarTitle`) | top bar, header, toolbar |
| title row (the window's) | the window's top row an app shares with the chrome (`appView`'s `extendIntoTitleBar: true`, on desktop web and in the Radius shell); the bar lies over the app's top in it (`useTitleRow`; not a screen's own title row, the kit's `TitleRow` component) | shared bar, titlebar |
| region (of the title row) | what is taken in the title row: the host's controls (everything outside the titlebar area), the chrome's slots, a control an app's shell puts there (`useTitleRowRegion`); the row less its regions is its free space | reserved area, inset |
| up, down (a pane grid's tabs) | where a grid drawing in the title row (`extendIntoTitleBar`) puts the bands of its top groups: in the row, or each in its group below the row; one decision for the whole grid | in, below |
| ⋯ (the bar's) | where the title bar folds the items that don't fit: a popover on a desktop, a sheet on a phone | overflow menu, more, drawer |
| plugin source | where plugins come from besides the Pi's plugin folders: an npm package, a git repository or a folder, added on the Plugins page ("Add plugin"), by `pi-roam plugin install`, an agent's tool, or listed in `pi.json`'s `plugins.sources` (target §21, "Plugin sources") | package, extension, repository (for the source itself) |

## English on the page

The page's English texts (every plugin's `messages.ts` and the base's catalog) follow the words above and these:

- **Contractions**: can't, couldn't, isn't, don't, never cannot, could not, is not. A failure reads "Couldn't load the
  Inbox." and may end "Try again."; a button repeating a failed load says Retry (a sign-in's Try again starts its
  attempt over: `plugins/auth/README.md`).
- **Sentence case** for labels, headings, buttons and titles ("Session settings", "New thing…"). Capitals only for
  names: Pi, Global, the rungs, Private, the ticks, and the names of pages, panes and apps (the Inbox, the Changes pane,
  Home, Plugins).
- **"…"** (one character, never "...") ends a command or button that asks for more before it acts (Delete…, Move…,
  Change model…) and a text while something runs (Loading…, Signing in…); a state in a row or badge has none (Running,
  Failed).
- **Delete or Remove**: Delete when it is gone for everyone, everywhere (a thing, a place, a session: an agent's card
  says "Deleted a thing", a place "was deleted"); Remove takes it out of a list, a place, a group, Radius or a setting,
  and it stays elsewhere.
- **More or Load more**: More names a menu of further actions (the title bar's ⋯); a list's next page is Load more (one
  key of its own, never the menu's); Show more opens the rest of a shortened text.
- **A way through the page** is the path the page shows, with →, from the place: "An owner signs it in under Global →
  Radius connection", never "Settings → Radius".
- **Sign in** is the verb, **sign-in** the noun, also for Radius and providers: "your sign-in ended", never "your
  session ended" (a session is a workspace) and never log in. This doesn't apply to the names of CLI commands
  (`pi-roam login`, `pi-roam logout`); what they print still says sign in.
- **Not user**: a person, or what the text means ("anyone on this machine", "Home folder skills" for `~/.config/pi`);
  "user" stays only for a host's account (SSH's User) and a model's message role.
- **Punctuation and spelling**: straight apostrophes; a name quoted in a sentence takes curly quotes (Delete “Notes”?),
  straight double quotes only a value typed as it is ("$NAME"). American spelling: color, canceled, reorganized.
- **Numbers** in a message go through `formatNumber`, never `toLocaleString` with a fixed tag, so they follow the
  reader's language.

## The root on the page

People read the root as no workspace at all: the level above every workspace, where what applies everywhere lives. So
the page never shows its stored name and never offers to rename it:

- **One word, "Global".** It is the root kind's title (the things layer's message `root`), so every place name on the
  page goes through `useNames().place(kind, name)`, which answers the title for the root and the name for every other
  workspace (`src/things/names.ts`). A row that carries a place's id and name without its kind (the owners'
  overviews) goes through `usePlaceAt()`, which compares the id with Pi's. Sentences take the word as a place name:
  "from Global", "New in Global", "Move to Global", "Editor in Global".
- **Paths leave it out where every path starts there**: the start screen's Where shows "webshop › api", not "Global ›
  webshop › api"; Global itself is the list's first entry.
- **No Rename**: the title is plain text at the root (`PlaceName`), and the coding rail's menu has no Rename for it. The
  server still takes a `setName` there (Rename gives Opens with too); only agents would read the result.
- **Agents** read the stored name, "Root", and the `where` section says a session right below it is "in no workspace".

The installation keeps its word: "this Pi" is the server, its owners, its sign-ins and its data ("Back up this Pi").

## Words people read

What the page says for a mechanism whose code name differs (the code keeps its name):

| Mechanism (code) | People read | Not |
| --- | --- | --- |
| the root workspace | Global | Pi, Root |
| a thing or role that comes down from a workspace above (`from` not null) | inherited | from above |
| a link hidden at a place (`hidden`, `hideThing`, the Hide tick): it stops applying there and below | disabled, Disable here, Enable here | hidden, Hide here |
| a session's inbox (`Inbox`, `SessionInbox`) | Messages from other sessions: from any session of its agent network, or only replies to its own messages | inbox |

## Names inside a plugin

Examples are from `apps/roam/plugins/markdown-documents/` unless named.

Every name a plugin declares, and every name it puts in a space plugins share, is its plugin name, a dot and a short
name (`pi.markdown-documents.document`). The plugin name is its manifest's: `plugin.json`'s `name` is the plugin's
identity, and its maker in `plugin.ts` repeats it, `markdownDocumentsPlugin = plugin("pi.markdown-documents")`
([target-api.md](target-api.md) §2, "Names"; [plugins.md](plugins.md) §1, "The manifest"). A plugin name is plain:
dot-separated parts, at most 128 characters (a view id is at most 256), its author's to make unique (`acme.polls`; dots
namespace it); a built-in's is `pi.<folder>`, the base's own names are `pi.<short>`, and no plugin is named `pi`.
**`pi.` and `earendil.` are reserved for Pi Roam's shipped plugins** (the base, the built-in plugins and Durable, whose
own are `pi.user`, `pi.generation`, ...). This is checked: Pi Roam judges every plugin folder at each discovery, before
anything of it is built, and refuses one with no `plugin.json` or a bad name, one under `pi` or `earendil` outside the
shipped plugins, every folder of a name two folders claim, and one whose maker names another plugin than its manifest
(plugins.md §1). What is not checked: at registration, that a plugin declares only names under its own; a clash there
shows as Chord's "served twice" or a registry's duplicate report.

**Kebab case.** Every part of a plugin name and every short name made through `<plugin>Plugin.x(short)` (kinds,
workspace kinds, interfaces, stores, tables, documents, registries, jobs, marks, Selections, entries, views, apps, ids,
components) is kebab case starting with a letter, `[a-z][a-z0-9]*(-[a-z0-9]+)*`: lowercase words joined by single
`-`, no `_`, no `--`, no `-` at either end, no digit first (`this-device`, not `this_device`; `polls-2x`, not `2x`);
`plugin()` refuses anything else at declaration. Why: agents see a kind's name as a JavaScript identifier, `.` written
`__` and `-` written `_` (`pi.environments.this-device` as `pi__environments__this_device`), which converts back only
when no name holds `_` or `--`, and is an identifier only when no part starts with a digit. Names not made through
`plugin()` keep their own rules: ticks, members, columns, index names (`by_time`), message keys and tool names. The
table gives the short names; `<name>` is the plugin name.

Chord names a plugin otherwise, by its folder's path in its root (`markdown-documents`, `acme-suite/polls`; `PluginPath`): what the
Plugins tab, marks and reload reports show. It is the host's alone and never stored; stored rows naming a plugin
(`madeBy`, `managedBy`, a source) hold its plugin name (`PluginName`), taken from a kind's name. Orders across plugins
(a registry's first contribution winning, a target's views, apps, home's first listed app) follow Chord's plugin
order, by `PluginPath`.

| What | Its name | Example |
| --- | --- | --- |
| folder, plugin name | `plugins/<plugin>/` in the built-ins' repository (no `package.json` of its own), `plugin("pi.<plugin>")` | `markdown-documents/`, `pi.markdown-documents` |
| maker | `<plugin>Plugin` in `plugin.ts` (`/v1`'s `plugin`); `<plugin>Web` in `contract.web.ts` for component tokens (`/v1/web`'s) | `markdownDocumentsPlugin` |
| kind | `<name>.<kind>`, lower case; with one kind the two may be the same word | `markdownDocumentsPlugin.thing("document", …)` (`contract.ts`) |
| kind constant | `<Thing>Kind` | `DocumentKind` |
| interface | `<name>.<noun>`; constant `<Noun>`, a later version's `<Noun>V2` | `pi.environments.machine`, `Machine` |
| workspace kind | `<name>.<noun>`; constant `<Noun>` or `<Noun>Workspace` | `pi.coding.project`, `SessionWorkspace` |
| tick | a verb, lower case, never a member's name; label key `tick<Name>` | `write`, `tickWrite` |
| store, tables | `<name>.store`; `<name>.<rows>` | `htmlWidgetsPlugin.local("store", …)`, `htmlWidgetsPlugin.table("versions", …)` (`html-widgets/store.ts`) |
| index | `by_<what it orders by>` | `by_time` |
| another object, a `contribute` object | `<name>.<what>` | `pi.control.plugins`; `contribute(host, htmlWidgetsPlugin.id("frames"), …)` (`html-widgets/server.ts`) |
| messages | namespace = the plugin name (`markdownDocumentsPlugin.messages(catalog)`; a second catalog `<name>.<short>`); keys are names, never English | `tooLarge` (`messages.ts`) |
| a kind's tool | its verb (kebab case), installed under the kind's (or interface's) agent form, `<agent form>__<verb>`: the declared name with `.` written `__` and `-` written `_` (`agentKind`, `agentTool`; names start with a letter, so two never meet in one script identifier); its namespace is the agent form, so scripts call `tools.<agent form>__<verb>()` or, dotted, `tools.pi.markdown_documents.document.edit()` | `pi__markdown_documents__document__edit`, `acme__tally__tally__add`; a part's own `pi__providers__model_provider__models` |
| an agent tools kind (a set, harness.md "Agent tools") | `tools`; `<kind>-tools` where a plugin has several kinds with tools, or where `tools` alone would read as another set's (`pi.coding.project-tools`: `pi.coding.tools` would read as the coding tools, `pi.tools.coding`). Its constant `<Thing>ToolsKind`, its switches `<THING>_SWITCHES`, each the last part of its tool's name; its title and its seeded thing's name "<Thing> tools" | `pi.docs.tools`, `pi.sessions.session-tools`; `DocumentToolsKind`, `DOCUMENT_SWITCHES`, "Document tools" |
| a settings kind's own tools | the verbs a kind whose things are settings (every agent tools kind, session defaults, a model provider, an MCP server, the mcp.json, AGENTS.md files, skills and prompt templates switches) gives its agents, the same four everywhere (each where it applies): `make` (one here or in a place), `config` (read its switches and values), `switch` (one switch on or off), `configure` (change the values given, the others kept; also switches given several at a call, as the mcp.json, AGENTS.md files, skills and prompt templates kinds take them). A content kind (a document, a widget, a board, prompt instructions' text) keeps its own verbs (`read`, `edit`, `write`). An agent tools kind's four take the tools thing they act on as `thing` (a make answers it as `thing`) and go with its `manage` switch; they are named under its kind also where they are listed in the namespace of the tools it switches (`pi__markdown_documents__tools__switch` in `pi__markdown_documents__document`; harness.md "Agent tools") | `pi__docs__tools__config`, `pi__tools__coding__configure`, `pi__sessions__session__configure` |
| an MCP server's tool (the one exception) | as pi names MCP tools: `mcp__<server>__<tool>` (pi-mcp's `createMcpToolName`) in a namespace of its own per server, `mcp__<server>`; `<server>` is the server thing's alias, its name unless set (letters and digits, one `_` between words, at most 30 characters), the nearest of several with one alias keeping it and each other one a short hash of its id after it (so a nearer server of the same alias takes the plain name over: a script's `mcp__github__…` then calls it). A server of an `mcp.json` file (the MCP files kind) is named by its name in the file the same way, one namespace for that name at every location the session works at, a call going to the one at the caller's location; the things name theirs first, and a file's server whose part a thing has gets a short hash of its name after it. A part's tool in a namespace of its own is named under that namespace, which must be an MCP server's or the one its part declares (`ownNamespace`: `pi__things__workspace` and `pi__control__plugins`, names kept from before a kind gave their tools, harness.md "Agent tools"); a plugin's name never starts with `mcp` (its agent forms would read as MCP tools) | `mcp__github__list_issues`, `mcp__github_3fa9c1__list_issues` |
| another tool (direct, always installed) | `<noun>__<verb>`: the noun is the plugin's name, or what the tool works on (scripts call `tools.<noun>.<verb>()`); direct tools keep Durable's names. A plugin's tools for the agents are an agent tools kind's (harness.md "The rule"), named under it or under the kind they act on | `walk__wait`, `counter__peek`; `read`, `bash` |
| a doc (the agents' docs tools) | Pi Roam's own `pi:<topic>` (no plugin is named `pi`, so they never meet a plugin's); a plugin's README its plugin name, each `docs/<topic>.md` `<name>:<topic>` (topics kebab case); a section of a doc `h<n>`, its heading's index in the doc (`h0` the text before the first heading) | `pi:pi-roam`, `pi.markdown-documents`, `pi.markdown-documents:sharing`, `h12` |
| files | `server.ts`, `worker.ts`, `web.tsx`; `plugin.ts` (the maker), `contract.ts` (shared), `contract.<host>.ts`; `store.ts`, `messages.ts`, `<thing>-view.tsx`; one file per concept | `markdown-documents/` |
| view id, app id, modal route id | the kind's name while it has one view, else `<name>.<view>`; an app `<name>.app`; a modal route `<name>.<what>`; made once in `contract.ts` (a modal route's in `contract.web.ts`) as an exported token, `<What>View`, `<What>App` or `<What>ModalRoute`, that everything naming it imports (its component named apart: `DocumentScreen`, `CodingAppView`, `MeModalRoutePart`) | `export const DocumentView = markdownDocumentsPlugin.view("document")`, `SessionView` (`pi.transcript.session`), `CodingApp` (`pi.coding.app`), `MeModalRoute` (`pi.chrome.me`) |
| test hook | `data-<what>` on what a browser test finds | `data-pane-layout` (`layout/`) |
| route | under `/x/<name>/`, made by `htmlWidgetsPlugin.route(path)` (sign-in serves under `/_pi-roam/sign-in/`, a base path, and under the old `/_p4/sign-in/` too, as every base route is) | `/x/pi.html-widgets/frame` (`html-widgets/own.ts`) |
| a name in a shared space | `<name>.<short>` through `<plugin>Plugin.id(short)`: page slots and localStorage keys, list screen ids, Durable extension and signal names, store owners (the harness's Durable storage), telemetry counters, `PluginError` codes; a key of a name and other parts joined by `:` | `thingsPlugin.id("world-computes")`, `pollsPlugin.id("closed")` |
| short, never prefixed | ticks, members, events, columns, indexes, message keys, summary fields, piece segments (one plugin's object scopes them); direct tools' names (a model API's ~64-character limit) and other always-installed tools' `<noun>__<verb>`; `ServerCommands` names (people type them). Not a kind's tools or namespace: those are its declared name in agent form, prefix included, with no length limit behind code mode (row above) | `write`, `read`, `walk__wait`, `owner-link` |
| log and error text | starts with `<plugin>: ` | `markdown-documents: the document is 2.4 MiB (…); at most 2 MiB` (`server.ts`) |
| test | `describe` the mechanism, `it` the rule; never a review round | `markdown-documents/test/server.test.ts` |

## Ids, keys and fields

Every id, key, kind name, time, path and view id is a brand (target §2, "Typed ids"): a type and a schema constant of
one name from `/v1`, so a value of one where another belongs doesn't compile.

| What | Type | Field |
| --- | --- | --- |
| a workspace, a session, a person, a group | `WorkspaceId`, `SessionId`, `PersonId`, `GroupId` | `workspace`, `session`, `person`, `group` |
| any thing; a thing of one kind or interface | `ThingId`; `IdOf<typeof Kind>`, aliased `<KindNoun>Id` beside its kind | `thing`; `agentThing`, `machine`, `document` |
| a key a key function makes | `<Noun>Key`: `PartyKey`, `CallerKey`, `SourceKey`, `ItemKey`, `ManagedByKey`, `ConversationKey` | `partyKey`, `callerKey`, ...; `conversation` (below) |
| a kind's name | `KindName` | `kind` |
| a time | `EpochMs` | `<event>At`: `touchedAt`, `expiresAt` |
| a folder, a workspace's path text, a view's or an app's id | `FolderPath`, `WorkspacePath`, `ViewId` | `folder`, `path`, `view` |
| a plugin: its declared name; Chord's name of it (its folder's path, never stored) | `PluginName`; `PluginPath` | `plugin` |
| a plugin's own id | `<Noun>Id` in its contract, `Brand<string, "<name>.<noun>">` | `vote` (`acme.polls`; a row's own id too) |

- A field holding a key is `<noun>Key` where a `<noun>` field would hold the object itself (`partyKey`: `party`
  holds a `Party`); a key that is its noun's only identifier is named after the noun (`conversation:
  ConversationKey`: Pi Roam holds no conversation object). Internal code names its variables the same way.
- A plugin's own brand is named `<name>.<noun>` (`Brand<string, "acme.polls.vote">`), as kinds are:
  brands are told apart by name only, so two plugins' `"device"` ids would pass for each other. A convention: a brand
  is type-only and `plugin()` makes none.
- Never a bare `id`, never `of`: a field is named for what it holds. A TypeScript-only tag is `kind`, or the noun it
  tags where `kind` is taken (`makes: "thing" | "workspace"`). A field that names a role keeps it (`parent`, `madeBy`,
  `managedBy`, `redeemedBy`, `through`, `from`). Lists are plural.
- One place makes each brand's values, with one cast and a comment saying why (the make, the people writes, a key
  function, `plugin(...)`'s methods and the address parser);
  everything else reads them typed through its schema. Times come from `epochNow()` (the clock), `epochPlus(at, ms)`
  (a time and a span), `epochOf(ms)` (an outside library's milliseconds, rounded) and `NO_TIME` (no time), all in
  `/v1`. A new UUID id is `uuidv7()` (`/v1`), one derived from a key a UUIDv5 (`thingIdFor`); a token's or a
  protocol's id keeps its format; `randomUUID` only for a value that must be unguessable (target §2, "Typed ids").
  Tests make theirs with `ids` (`/v1/testing`, testing.md).
- Tick names have no brand: Chord's `TickName<C>` where the kind is known.

## Exceptions

- The coding tools keep Durable's tool names: `read`, `write`, `edit`, `bash`.
- A kind with many actions may have one tool with a tagged action.
- A value that is an external library's own object, used as it is (Elanor's chip, also in stored drafts; Durable's
  inbox item; pi-ai's tool call), keeps its field names (`id`); a type Pi Roam declares follows the rule, also for a
  value from Durable or pi-ai (a transcript's `ToolCall.toolCall`, a queued row's `item`).
- The host bridge's region `id` is a wire format the native hosts share, kept as it is.
- The base's routes keep their old prefix `/_p4/` beside `/_pi-roam/` (`baseRoutes`, `install.md`, "Open"): desktop
  apps released before the rename ask there, and Radius's shell opens its sign-in there.
