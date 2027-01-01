# Plugins and kinds

Copy Markdown documents (`plugins/markdown-documents/`), which took over notes as the model kind.

## 1. The shape

```text
plugins/<plugin>/     a folder of a repository (the built-ins: apps/roam/plugins/, one repository)
  plugin.json         the manifest: its name (the plugin's identity), title, description, icon, version, requires,
                      requiresFrom
  plugin.ts           export const <plugin>Plugin = plugin("<name>"): the maker of every name it declares, the same name
  contract.ts         the plugin's API for every host: kinds, interfaces, tokens, shared schemas; data only
                      (a built-in's is `@earendil-works/pi-roam/v1/<plugin>`)
  contract.server.ts  its API for other plugins' server code only: registries, local contracts, server helpers
                      (also contract.worker.ts, contract.web.ts; a built-in's are `/v1/<facet>/<plugin>`)
  own.ts              names only the plugin's own facets share, no other plugin's (also own.server.ts, ...)
  messages.ts         <plugin>Plugin.messages(…): every text a person reads
  store.ts            the store object: tables, named queries, writes
  server.ts           server facet: thingServer, the store, routes
  worker.ts           worker facet: switchedTools (the agents' tools, from a set each place switches: harness.md
                      "The rule") or thingHarness (a shaping part)
  web.tsx             page facet: thingPage, views (page.md)
  test/               one test file per source file
  README.md           what it does, for people choosing plugins: a `# Title` line and a paragraph (required)
  CHANGELOG.md        its releases, `## [1.3.0]` headings (optional)
  docs/<topic>.md     more pages, shown on its page and to the agents (optional)
```

`server.ts` runs once per Pi as trusted code, `web.tsx` per tab as the person, `worker.ts` per session as its agent.
A plugin that fails is left out and reported; only a required one stops the start: the six built-ins the base can't
run without, and a third party's only when the device policy requires it or a required plugin requires it (target
§21, "Required plugins").

Any plugin that isn't required can be turned off (the Plugins page, `pi-roam plugin off`, the agents' switch tool, the
Pi's `pi.json` `plugins.off`) and on again, without a restart: off, it is never built or loaded on any host, and its
things answer as an uninstalled kind's (target §21, "On and off"). Another plugin being off, or not installed, is no
error of yours: what you contribute to its registries waits unread, what you ask of it waits, and a place on the page
that holds it with `required: true` says what is missing ([page.md](page.md), "Another plugin that doesn't answer"):
that is for what your `requires` names. `requires` never keeps anything from loading: it shapes what an install brings
and what a switch asks (turning yours on offers what it requires, turning one of those off offers yours too).

Where plugins come from: Pi Roam's shipped plugins, the device policy's sources (each of their plugins required), the
owner's sources (`pi.json`'s and the app's), and the owner's two plugin folders (the Pi's own, then the family's
`~/.config/pi/plugins`). The device policy may leave out the owner's folders (`ownFolder: false`), limit the owner's
sources (`allowSources`), require plugins by name and deny them (target §28, "The device policy's plugins section").

- Each facet is `export default defineFacet((host, self) => { … })`, found by file name; nothing registers a plugin.
  `plugin()` makes the names, and the facets register what they serve with `defineFacet` and the things layer's
  helpers (`thingServer` from `/v1/server`, `thingPage` from `/v1/web`) and the harness's (`switchedTools`,
  `thingHarness` from `/v1/worker/harness`).
- **Names** ([target-api.md](target-api.md) §2 "Names"): `plugin.ts`'s
  `markdownDocumentsPlugin = plugin("pi.markdown-documents")` makes every name the plugin declares:
  `markdownDocumentsPlugin.thing("document", …)` is `pi.markdown-documents.document`,
  `markdownDocumentsPlugin.text("text")`, `markdownDocumentsPlugin.messages(catalog)`,
  `markdownDocumentsPlugin.view("document")`; and `markdownDocumentsPlugin.id(short)` every other name in a space
  plugins share (a `contribute` object, a page slot (its web maker's `pageSlot`), a telemetry counter, an error code).
  The plugin name is plain,
  dot-separated kebab-case parts (`[a-z0-9]+(-[a-z0-9]+)*`), yours to make unique (`acme.polls`); a built-in's is
  `pi.<folder>`. A short name is kebab case too (no `_`, no `--`: names.md "Kebab case" says why). `/v1` exports no raw
  definer, and no registration checks whose name you declare: a clash shows as Chord's "served twice" or a registry's
  duplicate report. Ticks, members, columns, message keys, tool names and command names stay short.

**The manifest, `plugin.json`.** Plain JSON (no comments), read by Pi Roam without running the plugin's code:

```json
{
	"$schema": "https://pi.dev/schemas/pi-roam-plugin.schema.json",
	"name": "acme.polls",
	"version": "1.2.0",
	"title": "Polls",
	"description": "Polls and votes in a workspace.",
	"icon": "how_to_vote",
	"requires": ["pi.markdown-documents", "acme.votes"],
	"requiresFrom": { "acme.votes": { "source": "npm:@acme/votes", "atLeast": "1.2.0" } },
	"default": "on"
}
```

| Field | Rule |
| --- | --- |
| `name` | required; a plugin name (above), at most 128 characters: every name the plugin makes is `<name>.<short>`, and a view id is at most 256 |
| `version` | required outside Pi Roam's built-in plugins (at most 256 characters, npm's bound), absent in them: Pi Roam's version is theirs |
| `title` | required, at most 200 characters (a thing's name bound: titles sit in the same rows and headings) |
| `description` | required, one or two sentences, at most 600 characters (the agents' docs list shows it as the plugin's summary) |
| `icon` | optional, a Material name of Pi Roam's icon set (the icons `/v1/web` exports: `how_to_vote` is `HowToVoteIcon`); another name warns and shows the default icon |
| `requires` | optional, the names of the plugins whose running code it can't work without (an object it calls, a component it draws inside, a registry it waits on; not one whose contract it only imports); none twice. More, and how to do without one: the recipe "I want my plugin to bring the plugins it needs" ([recipes.md](recipes.md)) |
| `requiresFrom` | optional, where plugins of `requires` come from, so an install of yours brings them along: by plugin name, `source` (an npm package, `npm:@acme/hands`, or a git repository, `git:github.com/acme/hands`, not npm's `github:…`, with `@<branch>` if it isn't the default one; no version, range, tag or commit, and never a folder) and, if needed, `atLeast` (the lowest version of its manifest that will do, in full: `1.4.0`; `1.4` or a range is refused). A name that isn't in `requires`, a source or a version that can't be read refuses the manifest. Pi Roam's own plugins need no entry, and a plugin without the field works as before |
| `default` | optional, `"on"` (the default) or `"off"` |

**What an install brings along.** Looking your plugin up also looks up each plugin of `requiresFrom` that isn't in the
Pi, then what those require in turn. On the Plugins page ("Add plugin") and with `pi-roam plugin install` the person
sees the whole list, each with its source and version, before anything is installed, and one yes installs all of it, or
nothing. `pi-roam plugin install --yes` and the agents' tool look up and install in one call: their answer says what
came along, and which plugins an update removed, stay off or came on. (One exception to all or nothing: when the disk
refuses both a link and the way back, the install stands with that source pending, and says what to do.)

| The required plugin is | The install |
| --- | --- |
| not here | installs the newest from `source`, and turns it on, whatever its manifest's `default` or an earlier switch (it says so) |
| here, new enough | keeps it, whatever source it came from (your `source` is only for a Pi without it) |
| here, older than `atLeast` | updates it as part of the same install, on or off as it is, from the source it came from; where that can't give the version (pinned, a folder, Pi Roam's own, the device policy's), the install is refused, saying where it is |
| here and off | says so, as for any name in `requires`: the page offers to turn it on, the agents' tool does with `turnOn`, the command leaves it off |
| not here, and named without a source | says "not installed" and installs yours alone; one in your own repository comes with it, on or off as its manifest's `default` or an earlier switch says |

**The newest version wins, `atLeast` is the only bound.** One version of a plugin runs in a Pi, for every plugin that
uses it. So `source` names no version: two plugins that need different ones get the newest, and the highest `atLeast` of
the two decides whether it is new enough, whichever is met first. That works because a plugin's newer version keeps
serving those built against an older one: §6, "Your contracts have users".

An install is refused as a whole, with why, when a source can't be fetched, holds no plugin of the name asked for, has
no version new enough, or isn't allowed by the device policy; when a plugin named in `requiresFrom` is denied, or off in
`pi.json`; when npm can't install the dependencies of one of them (npm's reason is said, with whose they are); and when
two plugins name different sources for a plugin that isn't here, or one repository in two ways (a branch, and none): the
person installs the one they want first, and it is kept. It brings at most 32 other sources along. A plugin
that is here and needs a newer version of one than is installed doesn't refuse it: the list says so, and so does that
plugin's own row.

**What a person sees later.**

| When | What they see |
| --- | --- |
| your plugin has an update | Update, one press, as for any plugin. Where the new version newly requires a plugin or raises an `atLeast`, or no longer holds one of its plugins, the page and `pi-roam plugin update <source>` show the same list as an install and ask once; `--yes` and the agents' tool do it and say what came. Refused like an install, with your earlier version still running |
| Update all, or `pi-roam plugin update` | updates, one after another, everything that needs no such question and says which it left, and why |
| you moved a plugin from one repository of yours to another | your old repository's update moves it, asking, where one of its plugins names the new one in `requiresFrom`. Else it asks to remove the plugin, and the new repository's update then brings it. The new one's update alone is refused, saying to update the old one first |
| yours is updated or added by a file (`pi.json`, the device policy) or its folder is applied | nothing comes along: nobody is there to ask. The row says "Needs 1 plugin" |
| a plugin yours requires is missing, off or older than `atLeast` | "Needs 1 plugin" on yours. Its page says which, and for a missing one where it comes from, with Install; `pi-roam plugin list` and the agents' list say the same (`lacking`) |
| a place on the page holds a plugin with `required: true`, and it is missing, off or at a version that doesn't serve it | the place says so ([page.md](page.md), "Another plugin that doesn't answer") |
| they turn off or remove a plugin yours requires | the page and the command ask, naming yours; an agent is told and has to ask them. Yours keeps running and lacks it |
| they remove yours | those it brought stay. The data of a removed plugin stays too |

**What the computer needs.** npm comes with the Node that runs Pi: a Pi Roam from the installer or the Mac app brings its
own, one installed from npm uses its Node's, whatever `npm` is on `PATH`. Only where that Node has no npm of its own are
npm sources refused ("npm isn't available to this Pi") and git sources' dependencies left to the `npm` on `PATH`; the
installer's and the Mac app's builds up to 202612251826 are such (`pi-roam status` says the build), until upgraded. A git
source, or a dependency from a git repository, needs git on the computer, which Pi Roam doesn't bring: without it the
install of a git source is refused and says how to get it.

Pi Roam 1.12.0 and older don't know `requiresFrom`: they warn and install your plugin alone, so it needs no higher peer
range of `@earendil-works/pi-roam`.

The manifest is at most 16 KiB (read for every folder of every root before anything about it is trusted); a field past its
bound is refused, never cut; an unknown field warns. `MANIFEST_BOUNDS` (`/v1`) holds the bounds, one definition for
Pi Roam's reader and the scaffold's check. Its `$schema`, `pi-roam-plugin.schema.json` (generated with Pi Roam's other
schemas, `npm run generate:schemas`), lets an editor flag what the reader refuses or warns on, but for what depends on
where the file sits (a missing `version`, a name under `pi` or `earendil`), its size, and in `requiresFrom` a name that
isn't in `requires` or a source only its start looks right. The manifest sits at the
plugin's folder (beside `package.json` in layouts A and B below, in each plugin's folder in C to E), with `README.md`,
`CHANGELOG.md` and `docs/`; the maker `plugin.ts` sits beside the facet files (`src/` in layout B). A built-in's is
`pi.<folder>`, with no version. Pi Roam's shipped plugins are the only ones that may take a name under `pi` or
`earendil`. Pi Roam judges every folder at each discovery, before anything reads its rows, by the first rule that
applies: a single file, no `plugin.json`, a manifest it can't read or whose name is bad, a name under `pi` or `earendil`
outside the shipped plugins, a copy in the shared folder (`~/.config/pi/plugins`) of a name the Pi's own plugin folder
also has (shadowed: listed, no problem), a name another folder also claims (all of them refused: nobody takes a name
silently, and a folder whose manifest is half saved keeps its last name while the Pi runs), a maker naming another
plugin, any other field breaking its rule. Each folder is a row with its manifest, warnings and verdict
(`ServerRuntime.plugins.rows()`), and so is a shared copy of a folder name the Pi's own folder has too (Chord shadows
it: shadowed by the Pi's own row, or by the Pi's own broken folder's path; its manifest read for its row, claiming no
name); every signed-in person reads a chosen plugin's title and description by name (`PluginInfo`). When the files can't
be read (out of descriptors), the start fails ("pi-roam: the plugins could not be read: …") and an apply is refused
before anything loads, its change kept for the next apply. A refused or shadowed folder is excluded in the selection's
hook: listed, never built or run on any host (one that ran before shows "refused · still running" until an Apply removes
it). A refused folder of a root required as a whole but the built-ins' root (a test's tested root, an admin's folder of
repositories) fails the start, naming it; a refused one of Pi Roam's built-in plugins is judged by its name with the
required set (a required plugin refused fails the start, any other is excluded).

**Layouts.** A plugin root holds repositories (Chord's `plugin-authoring.md`, "Layout"); Chord names each plugin by
its folder's path in the root (the Plugins tab shows it) and reads a repository's plugins from its `package.json`:

```text
A  one plugin, flat                 B  one plugin in src/
acme-polls/                          acme-polls/
  package.json   dependencies          package.json   dependencies
  plugin.ts  server.ts  web.tsx        src/plugin.ts  src/server.ts  src/web.tsx
  test/                                test/
  Chord's name: acme-polls             Chord's name: acme-polls

C  several plugins                  D  several plugins in src/
acme-suite/                          acme-suite/
  package.json                         package.json
    { "dependencies": {…},               { "dependencies": {…},
      "chord": { "plugins":                "chord": { "plugins":
        ["polls", "stats"] } }               ["src/*", "!src/shared"] } }
  polls/server.ts  stats/server.ts     src/polls/server.ts  src/stats/server.ts
  shared/vote.ts                       src/shared/vote.ts   (excluded: no facet file)
  Chord's names: acme-suite/polls,     Chord's names: acme-suite/src/polls,
    acme-suite/stats                     acme-suite/src/stats

E  npm workspaces                   F  Pi Roam's built-ins
acme-tools/                          apps/roam/plugins/      (the root is one repository)
  package.json                         package.json   { "chord": { "plugins": ["*"] } }
    { "workspaces": ["packages/*"],    tools/  things/  sign-in/  …   no package.json each
      "chord": { "plugins":            Chord's names: tools, things, sign-in
        ["packages/*"] } }
  packages/lint/package.json  packages/lint/server.ts
  packages/format/server.ts
  Chord's names: acme-tools/packages/lint, acme-tools/packages/format
```

- **Docs** are the plugin's `README.md` and its `docs/<topic>.md`: what its page shows people and what the agents' docs
  tools read (`pi__docs__tools__list`, `pi__docs__tools__read`, the docs plugin's; [harness.md](harness.md) "Reading docs in Code Mode").
  Their ids are names: the README is the plugin's name (`pi.markdown-documents`), a topic `<name>:<topic>` (`pi.markdown-documents:sharing`);
  the plugin's summary in the agents' listing is its manifest's `description`, read fresh at each call (no apply
  needed for a docs edit). Each doc starts with a `# Title` line and
  one short paragraph, which the listing shows as its summary; a section is read by its heading, so headings that
  say what follows help agents read only what they need.
- **Dependencies** are those of the nearest `package.json` at or above the plugin's facet files inside its repository:
  the repository's in A to D (one install for all its plugins), a workspace's own in E (`lint` its own, `format` the
  top's; installed once at the workspace top). A plugin with no `package.json` above it has none. One install serves
  every plugin using that `package.json`; it is yours to run ([writing-plugins.md](writing-plugins.md) §3).
- **A repository of its own** is what `pi-roam plugin new` writes: its `package.json` (Pi Roam a peer, the host packages
  nowhere), its scripts, its `tsconfig.json` and `biome.json` with Pi Roam's own options, which every plugin shares, as
  TypeScript checks another plugin's contract with the importer's: [writing-plugins.md](writing-plugins.md) §1, §2 and §8.
- **Everything a plugin imports is its own copy, but the host packages.** A built-in plugin's contract, a file
  imported by relative path (a repository's `shared/`) or a package bundled from the dependencies is a second module
  instance in each importer, frozen at its build; an edit rebuilds every importer. So plugins share identity only
  through what the base serves: component tokens (`useComponent`), registries, named React contexts (a contract
  declares its context with `namedContext(name, fallback)`, `/v1/web`: one per name on the page, whichever copy asks;
  a plain `createContext` would be one per copy, its provider and readers never meeting), and contracts Chord binds by
  name and version, never by object. Of a built-in's contract files a plugin gets those of the Pi Roam it was developed with
  (its exact dev dependency), the host packages from the running Pi ([writing-plugins.md](writing-plugins.md) §7).
- **Imports:** the base's entry points: `@earendil-works/pi-roam/v1`; `/v1/server`, `/v1/worker`, `/v1/web` in their
  facets; `/v1/testing` in `test/`. `/v1/web` is the author's index: what a plugin's pages use. `/v1/web/kit` beside it
  holds what only the base's component implementations and the page host use (the things and chrome plugins, a
  replacement of a base token); a plugin drawing its own pages never needs it. Page code asks `/v1/web` where the page
  is (`useRoute()`, `currentAddress()`), never `location` ([page.md](page.md) "The address and links"). A token's props
  are its own:
  `ComponentProps<typeof SheetFrame>` (React's), never a props type of the index. A built-in plugin's contract files:
  `@earendil-works/pi-roam/v1/<plugin>` (its `contract.ts`) and `/v1/<facet>/<plugin>` (`contract.server.ts`, `.worker.ts`,
  `.web.ts`: only that facet's part):
  the shared names from the one, the facet's from the other (`import { Machine } from
  "@earendil-works/pi-roam/v1/environments"`, `import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments"`).
  Your own files; other files of your root by relative path (copies); your
  npm dependencies (bundled). A web facet also gets the host packages (React, React DOM with `react-dom/client`,
  Elanor, Marked, Elanor's Markdown, Elanor's Base UI parts), never as dependencies; any other path of a host package
  (`@base-ui/react/menu`) is refused by the build (a second copy), a base change to ask for.
  No facet imports Chord directly or uses `import()`, but for one name: a server or worker facet reads a file it ships
  (a `.wasm`, which only a page's build makes an asset) through `pluginFile(path)` from `@earendil-works/chord/plugins`,
  bound to its own folder by the facet's loader (`terminals/ghostty-wasm.ts`; not approved yet). A path out of the
  root is a build error.
- **Another plugin's kind or contract comes through its contract files for the built-ins** (above: bundled as a
  tracked copy, the build reading `apps/roam/package.json`'s four `exports` patterns), and from another repository
  through plain npm: a dependency on that repository pinned to a version (`"@acme/polls": "1.2.0"`, then
  `import { PollsKind } from "@acme/polls/contract"`): the contract is copied into your plugin, and the polls plugin
  must be installed in the Pi too for anything to serve it. Never a path into another plugin's folder or the base's
  `src/`: `test/api-surface.test.ts` refuses it for the built-ins.
- **Tests** are in `test/`: `<name>.test.ts` for server code, workers and pure functions, `<name>.test.tsx` for a component,
  which runs in a real Chromium on a real server. Which one a rule needs, and what makes it good and fast:
  [testing.md](testing.md), "Which test". They import `/v1*`, `/v1/testing`, `/v1/testing/component` and their own plugin's
  files; built-in plugins' tests also the shared helpers under `apps/roam/test/` ("What runs where: the tiers").
- **Built-in or under test:** a folder in `apps/roam/plugins/` is built-in, loaded by every Pi and test server; a plugin
  elsewhere is loaded with `testServer({ plugins: [dir] })` (`dir` a repository: its plugins load from a root of their
  own). A built-in folder passed there is refused as a duplicate.
- **Apply** rebuilds changed plugins and restarts their objects; tables stay. A built-in plugin's contract is bundled
  as a copy into every plugin that imports it, so editing it (a kind's `contract.ts` too) is a reload of those plugins;
  only the base (`src/`, the `/v1*` entry points) answers "restart needed".

**Your plugin's API is its contract files.** What other plugins use goes there and nowhere else: your kinds,
interfaces, view and app ids and component tokens, the registries others contribute to, the objects others call, and
what their shapes reach (a kind's input, a member's schema, a limit a member's doc names). Everything your own facets
share but nobody else may use goes in `own.ts`: no pattern maps it, so it is not public, and another built-in's import
of it fails the boundary test. Split both by facet, because a facet's build bundles everything its imports reach: a
`contract.ts` that held server code (a local contract over your store, a server helper) would put it into every page
that imports one of your kinds. So `contract.ts` and `own.ts` hold what every host may load; what only one facet kind
uses goes in `contract.<facet>.ts` (others' server code, workers or pages) or `own.<facet>.ts` (yours). A facet's file
holds only that facet's part: it imports from `contract.ts` what it needs but never re-exports it, and an importer takes
the shared names from `/v1/<plugin>` and the facet's from `/v1/<facet>/<plugin>` (the boundary test refuses a facet
contract re-exporting `./contract.ts`). Models: `plugins/environments/` (`contract.ts`, `contract.server.ts`,
`contract.worker.ts`, `contract.web.ts`, `own.server.ts`), `plugins/files/own.ts`.

A third party's plugin in its own repository has the same files; its repository's `package.json` publishes the
contracts (and never `own*.ts`), and other plugins import them through npm:

```text
acme-polls/                 one plugin, flat (layout A)
  package.json              { "name": "@acme/polls",
                              "exports": { "./contract": "./contract.ts", "./contract.web": "./contract.web.ts" },
                              "peerDependencies": { "@earendil-works/pi-roam": "…" } }
  plugin.ts                 export const pollsPlugin = plugin("acme.polls")
  contract.ts               PollsKind, PollId, Vote: what any host of another plugin may use
  contract.web.ts           PollChip (a component token), the page's API only
  own.ts                    PollRow: the row shape server.ts and web.tsx share
  own.server.ts             VotesStore: the store's local contract, for server.ts and its files only
  server.ts  worker.ts  web.tsx  messages.ts  test/

another repository:         "dependencies": { "@acme/polls": "1.2.0" }
  import { PollsKind } from "@acme/polls/contract";        // in any facet: bundled as a copy
  import { PollChip } from "@acme/polls/contract.web";     // in its web facet only
```

The built-ins follow the same split; `apps/roam/package.json` maps theirs as `/v1/<plugin>` and `/v1/<facet>/<plugin>`
(target §2, "What goes in a contract").

## 2. A kind: `<plugin>Plugin.thing`

A kind is data holding one Chord contract (`Kind.contract`) with one `version`.

```ts
// markdown-documents/contract.ts (shortened)
export const DocumentText = markdownDocumentsPlugin.text("text"); // text, textOpen, textEdit, textSelect, textCursors
const DocumentKind = markdownDocumentsPlugin.thing("document", {
	version: 1,
	make: { atLeast: editor },
	state: { ...DocumentText.state },
	methods: { ...DocumentText.methods, readText: method(obj({}), obj({ markdown: str() })), /* writeText, edit, send */ },
	events: { ...DocumentText.events },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["readText", "send", ...DocumentText.reads], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "writeText", "edit", ...DocumentText.writes],
			atLeast: participant,
		},
	},
	input: obj({ markdown: opt(DocumentMarkdown) }),
});
```

| Field | Rule |
| --- | --- |
| name | `<name>.<kind>` (`<name>` the plugin name) (its short name the first argument); kinds, workspace kinds and interfaces share one name space; one plugin serves a kind |
| `ticks` | verbs; `label` a message; `for` `"people"`, `"agents"` or `"all"` (default); `gives` members and ticks. No `gives`: a flag tick, read as `granted.has("work")` (a machine's agents' Work, `ThisDevice`'s `work` in `environments/contract.ts`); its grant is a last state too (§7, "References go away"): an action a flag tick gates runs only while the reference is `live` and grants the tick (`machinePart` in `environments/worker.ts`) |
| `atLeast` (per tick) | the lowest rung that has it: reading Viewer, using and changing content Participant, configuring Editor, none (Admin's) for what only an Admin should do; a plugin role in a list (`[admin, Moderator]`); `{ people: editor, agents: admin }` for a tick that changes what agents may do (their tools, Defaults, instructions), so a session's own agents (Editor of it) don't and a setup agent (Admin) does |
| `here` (per tick) | `true`: the tick's rung is read by the role at the place the thing is opened through, uncapped, where a thing from above otherwise gives at most Participant (target §11); a here tick names rungs only, no plugin role, and no tick naming a plugin role gives it, directly or through others (the role at a place below is read by its rung), and gives no member, only other ticks (nor a member through them): a flag other code reads from the caller's answer at its place (a machine's Use: Editor at the place, hands-on; `machineAccess`). Left out: `false` |
| `make` | who may make one: `{ atLeast, for? }` (`atLeast` a rung or `{ people, agents }`; `for: "people"` for credentials, money, code); none: only its plugin's server code |
| `placeAtLeast` | the rung (one, or `{ people, agents }`) a caller needs at a place, beyond its Hide and Move, to Disable here or Enable here one of these things there, move one in or out, or remove one living there; refused naming the rung. For a thing that sets what others may do at its place: `{ people: editor, agents: admin }` where agents make one only as Admin, or never (tool sets have it from `toolSwitches`), so an agent deletes nothing it could not have made; the agent to agent kind asks `admin`. A closed place hides these from above as every other kind's, until somebody shows one there. Left out: the place's ticks alone |
| `override` | where things of the kind are, and which apply (the default, left out, is additive). **Additive** (documents, instructions, logins): any number per place, every one from Pi down applies (a session's agents get every instructions thing on the path, each place's by name, the nearest place last); a place below hides one it doesn't want with Disable here (`hideThing`, Hide's tick: that one is gone there and below, the rest stay; a session keeps only some of its project's rules), a quiet place hides them all. **`override: true`** (coding tools, AGENTS.md files, skills, templates, session defaults: one setting a place may change): one per place (a second make or a move into a place with one is refused, "This place already has one: edit it", and "+ New" offers none there), and the nearest one shown applies; "different here" is Override here (a nearer one, its form starting from the one in effect); Disable here on one from above hides every one of the kind from above there and below (no fallback to one further up: the kind's "nothing", worded by `thingPage`'s `hiddenLine`), showing one again brings it back |
| `appliesOnlyBelow` | `true` only when its things shape nothing but workspaces made below their place (session defaults: read when a session is made below): none lives where no workspaces are held (a leaf, a session), so `makes` offers none there (no "+ New" row, no Override here), and a make there, a workspace made with one there and a move there are refused (`appliesOnlyBelow`, "This only applies to workspaces made below it, and this place holds none."); one from above still shows there, read only, and can be disabled |
| `input` | what a make hands over, checked on the server; never a secret |
| `seed` | `{ name, input }`: the plugin seeds one in Pi, fixed there (the only one without `make`); server code finds it with `OneThing { kind }`; its fields may take values (and a lock) from the config files through `thingServer`'s `policy.value` (§3, "A seeded kind's values from the files") |

- **Configuration or content: say which on the page.** A kind is *configuration* when its things shape a place and
  what happens there and below: settings, a service it reaches, credentials, machines, instructions (coding tools,
  model providers, SSH hosts, a speech service). It is *content* when people make, open and work in its things (a
  document, a board, a counter). Configuration declares itself in its page registration, one line in `thingPage`:

  ```tsx
  thingPage(self, SpeechKind, { title, icon, views: [], configuration: true, settings: { component: SpeechSettings } });
  ```

  Then Pi Roam treats it as configuration: it is shared through its place (no Share of its own on its face), a
  session's "+ New" folds it under Configuration, and the coding rail's listing of a place's content leaves it out. Content leaves the line
  out (`false`). A kind with no `thingPage` at all counts as configuration, but one registered without the line is
  content, so a configuration kind with a Settings part must say so.
- **One tick lets a party in;** a member no tick gives is there for everyone let in. Put every member under a tick or
  say in a comment why it is plain.
- **An editing tick gives the reading one** (`write: { gives: ["read", …] }`). Writing without reading is its own tick
  (`drop: { gives: ["add"] }`) at its own rung.
- **A name is one member or one tick over the kind's whole history.** A colliding method takes another name
  (`castVote`, `moveThing`).
- **Decide in version 1 what each tick gives:** making a plain member given starts a new history.
- **No settings:** a setting is state plus a method behind a tick (`setOrder`). When it belongs in a file or under
  an admin's policy instead: [writing-plugins.md](writing-plugins.md) "Configuration and policy in your plugin".
- **A method changes what it names, nothing else.** A method that replaces a whole value (a `set({ defaults })`, a
  `setDisabled([...])`) invites races: two callers each read the value, change their part and write the whole back,
  and the last one wins, undoing the other's change. It happens two ways:
  1. **A script's parallel tool calls:** an agent's script runs tools at once (`Promise.all`), four switches in one
     script ending as two;
  2. **Two callers changing the same thing at once:** Kim switches bash off in Settings while Ann switches write off
     in another browser (or an agent's tool runs meanwhile); with a whole-value setter one of the two is lost.

  So any method several callers may use changes only what it names, applied on the stored row in the store's
  transaction, and answers what was committed:

  ```ts
  // Before, with a whole-list setter: read, change and write back on the caller's side; a change made meanwhile is lost
  const off = new Set(edit.disabled.value);
  off.add("bash");
  await edit.setDisabled([...off], ctx);

  // After: one switch, applied in the server's transaction on the row as stored (the kind has no whole-list setter)
  methods: { switchTool: method(obj({ tool: CodingTool, on: bool() }), Disabled) },
  // the store (tools/server.ts)
  switchTool: ({ codingTools, tool, on }, ctx) =>
    self.tx(async (tx) => {
      const off = (await tx.get(rows, { codingTools }))?.disabled ?? [];
      const disabled = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
      tx.put(rows, { codingTools, disabled });
      return disabled;
    }, ctx),
  // the caller: the Settings switch and the agents' `switch` tool alike
  await edit.switchTool({ tool: "bash", on: false }, ctx);
  ```

  The built-in kinds offer only such partial methods (Session defaults' `setFields`, coding tools' `switchTool`),
  but for three: instructions' `set({ text })` replaces their one text on purpose (a text has no parts to merge; the last
  save wins); the agent thing's `setModel({ conversation, model })` takes a whole `ModelChoice` (provider, model and
  thinking level are one value): the composer's picker and the session's `edit` tool write it whole, the part not
  changed as they last saw it, so of two changes at once the last commit wins; and a Markdown document's
  `writeText({ markdown })` (an agent's whole new text) goes into the shared text as the one stretch where it differs
  from the text now, merged with whoever types (people type through the text's own members, below), so what was typed
  elsewhere stays. A whole-value method fits only where one editor owns the whole value, or the value is one piece, so
  nobody else can change part of it meanwhile, or where it applies only what changed to the value as it is now.
- `granted` holds the ticks, the ticks they give and their members; an answer read as data (`things.answerOf`,
  `givesTo`) holds the ticks with every tick they give, no members. Never expand either by hand.

## 3. Serving it: the store and `thingServer`

**A value per thing needs no store.** A kind whose data is one value per thing (a counter's count, a switch, a text)
declares it with `<plugin>Plugin.thingValue` and serves it through `thingServer`'s `values`: the base keeps it (a keyed
document of its own, one per thing), runs each `update` in one transaction, versions it and retires it with its thing
(target-api §4, "A value per thing"; the recipe `rc-counter`). Keep a store, as below, once anything reads across
things (a list, an order, a sum), keeps several rows per thing, or commits with another table.

```ts
const Count = counterPlugin.thingValue(CounterKind, "count", { version: 1, schema: int(), empty: 0 });
thingServer(host, CounterKind, {
	values: [Count], // served, and retired with the thing: no `deleted`
	implement: ({ thing, self }) => {
		const count = Count.at(self, thing); // in the factory only
		return { count: () => count.value, increment: (ctx) => count.update((n) => n + 1, ctx) };
	},
});
```

**A text several people and agents edit at once needs no store either.** `<plugin>Plugin.text(short)` gives the members
a kind spreads into its contract, `<plugin>Plugin.textServer` its server side, served through `thingServer`'s `texts`
(the base keeps it, per thing, and retires it with the thing); the page binds it with `useCollabText` and draws it with
`TextEditor` (target-api §4, "A text per thing"; the recipe `rc-pad`). Never a whole-text setter for such a text: two
writers would undo each other (§2, "A method changes what it names").

**The store** is a `local` with empty params, `<plugin>Plugin.local("store", …)` (`WidgetsStore`, `serveStore` in
`html-widgets/store.ts`): it owns the tables, keys rows by thing id, reads through named queries, writes one transaction each,
and checks no caller. An id, a key, a time or a kind name is its brand's schema from `/v1` (`ThingId`, `WorkspaceId`,
`PartyKey`, `EpochMs`, `KindName`; your own `VoteId` from `str<VoteId>()`, its brand named `<name>.<noun>` so no other
plugin's id passes for it, names.md "Ids, keys and fields"); the rest are plain `str()`, `int()`, `num()`, `bool()`,
`opt(…)` or `json(…)`. Your own UUID ids are made with `uuidv7()` (`/v1`; the same function in `/v1/server` and
`/v1/worker`), not `randomUUID` (kept for a value that must be unguessable, which an id isn't): the ids it mints sort in
the order it minted them, so new rows' keys sit together in their index (locality, not an order across processes). An
id derived from a key is a UUIDv5, as `thingIdFor` makes a thing's; an id whose format a token or a protocol fixes
keeps it, as a forward's DNS label does (target §2, "Typed ids"). Columns carry no bounds or patterns (argument schemas
check them). Keys and conditions are checked by brand: `tx.get(versions, { widget: workspace, version })`, or
`eq(row.widget, workspace)`, doesn't compile (a condition takes its column's type; name a wider one to compare as it:
`inArray<ThingId>(r.machine, things)`).

```ts
export type VoteId = Brand<string, "acme.polls.vote">; // a plugin's own id, named <name>.<noun>
export const VoteId = str<VoteId>();

// html-widgets/store.ts (shortened)
const Versions = htmlWidgetsPlugin.table("versions", { version: 1,
	columns: { widget: WidgetId, version: int(), html: str(), writtenAt: EpochMs },
	key: ["widget", "version"] });

host.serve(WidgetsStore, (_params, self) => {
	const versions = self.table(Versions);
	return {
		versions: self.queries(
			versions,
			{ map: ({ version, writtenAt }) => ({ version, writtenAt }), reads: ["version", "writtenAt"] },
			// The key: the widget fixed, its versions the newest first.
			{
				ofWidget: ({ widget }) =>
					query(Versions).where((row) => eq(row.widget, widget)).orderBy((row) => row.version, "desc"),
			},
		),
		read: ({ widget, version }, ctx) => self.tx(async (tx) => {
			const row = version === undefined ? await newestIn(tx, widget) : await tx.get(versions, { widget, version });
			if (row === undefined) throw noVersion(widget, version);
			return { version: row.version, writtenAt: row.writtenAt, html: row.html };
		}, ctx),
	};
});
```

**`thingServer`** registers the kind and serves one object per thing and caller (`markdown-documents/server.ts`). The
things layer admits; `implement` only reads and writes. Its `thing` and the hooks' come typed as the kind's
(`IdOf<typeof DocumentKind>`, aliased `DocumentId` beside the kind), so one kind's id can't reach another's store.

```ts
// Every document's live text: the base keeps it per thing and retires it with the thing.
const Text = markdownDocumentsPlugin.textServer(DocumentKind, DocumentText, { maxLength: DOCUMENT_BYTES_MAX, check: checkSize });

thingServer(host, DocumentKind, {
	texts: [Text],
	implement: ({ thing, caller, self }) => {
		const text = Text.at(self, thing, caller);          // in the factory only, as `self.get`
		return {
			...text.members,                                 // text, textOpen, textEdit, textSelect, textCursors
			readText: async (_args, ctx) => ({ markdown: (await text.read(ctx)).text }),
			writeText: async ({ markdown }, ctx) => {
				await text.setText(markdown, ctx);             // the one stretch that differs, merged with whoever types
				return null;
			},
			// edit (text.replace), send
		};
	},
	making: async ({ thing, input }, ctx) => {           // the first text, before the commit that makes the thing
		await Text.start(thing, input.markdown ?? "", ctx);
	},
	// no `deleted`: the text goes with the thing, and the kind keeps nothing else of its own
});
```

`self.list` answers `ListHandle<Row>` (`{ value, more }`; `WholeList<Row>` without `first`), both exported by `/v1`.

| Hook | When | Rule |
| --- | --- | --- |
| `implement` | per caller: `{ thing, workspace, caller, granted, self }` | given members are builders; `caller` is for authorship only |
| `making` | before the make's commit: `{ thing, workspace, input, by }` | a throw makes nothing; a refused commit runs `deleted`; prepares only what the thing's own `deleted` clears (rows keyed by the thing), never a workspace-only row left to `workspaceGone` |
| `made` | after the commit | retried until it succeeds: idempotent; writes rows keyed by its thing, per-workspace rows only as updates of rows still there |
| `deleted` | after the thing went, or a refused make | retried, safe to repeat; runs again after the calls on the thing that ran beside it (target §22) |
| `workspaceGone` | a workspace is gone | clears per-workspace data; retried, and runs again after the calls on things held in the workspace that ran beside it |

**A seeded kind's values from the files.** A seeded kind may take its fields' values from `pi.json`'s
`kinds["<kind>"].value`, and a layer may lock them: `thingServer`'s `policy: { value: { fields, file?, convert?, read,
apply }, lock?: { withholds } }` (target-api §4, "Device policy: a seeded kind's values and locks"; the recipe "I want my
seeded kind to take values from pi.json"). `fields` are the stored form, `file` the file's form where it differs (a
thing named by key, a folder as typed); `convert` resolves a field to its stored form, per field (`converted`,
`leftOut` with a value-free reason, or `waiting` on a seeded thing not made yet), `read` answers the seed's fields as
stored, `apply` writes the fields given through the kind's own store writes and answers each (`written`, `overtaken`,
`failed` with whether a retry helps), never waiting on an effect the same lock gates; a kind whose `convert` or
`apply` gives reasons of its plugin's own hands over its `messages`, so `pi-roam config` and agents read them in words.
The things layer pushes a field when the file's value changes (a person's later change stands), and while a lock is
requested or in force it refuses a divergent write at its commit: **every store write of a value field calls
`checkLocks` in `tx.check`**, with the field's value before and after and the write's call context, through
`policySnapshot(self)` declared in the store's factory. The context makes a write whose call was cancelled by its
commit (a push given up, a page gone) refused there too: Chord drops a cancellation once a write is queued.

```ts
// tools/server.ts (shortened): the factory declares the handle; the write reads `from` in its transaction
const policy = policySnapshot(self);
tx.check(() => checkLocks(policy, CodingToolsKind.name, codingTools, [{ field: "disabled", from, to: disabled }], ctx));
```

An effect acting on the stored values (an upload, a sync, a link) follows `effectsOpen(self, kind)`: it runs only while
it is open (no lock being applied or held closed) and stops when it closes. A field a lock fixes is read only on the
kind's own Settings part (`useLockedFields(kind, thing)`), with the lock's words.

- **No access check** in `implement`: what is not granted does not exist on the object. Only a method naming
  *another* thing (a machine) checks the caller there: `givesTo(self, workspace, caller)` or `things.answerOf(…)`; a
  machine's files for a person through `PlaceRules` (`/v1/server/files`; recipe "I want my
  plugin to work on a machine for a person"), never `reachMachine` before them.
- **Shared connections stay shared** (the store or a host-lifetime object); a native is owned with `self.open(open,
  close)` (`runner/server.ts`).

## 4. Making, workspace kinds, interfaces

**Making.** A kind's `make` says who may make one anywhere: `make: { atLeast: editor }` lets every
Editor of a place (a session's own agents too) make documents there, a kind installed later included, with nothing to
set per place. To put a kind first in "+ New" at a place, contribute it to `Recommended` (one array per facet):

```ts
self.contribute(Recommended, [{ place: Project, app: CodingApp, kinds: [DocumentKind] }]);   // web.tsx; no app: every app
```

A kind whose input needs a form registers it (`thingPage`'s or `workspacePage`'s `make: { component }`): it gets
`MakeProps` (whether a make is out, the thing it overrides for Override here) and draws only its rows, as its
Settings part does; the add sheet draws the name (the title, renamed in place) and the one Make. At each change
the form tells the sheet how it stands through `onState`, by `useMakeState(onState, state, deps)` (`/v1/web`: in
the change's commit, so a Make pressed right after it sends what the form shows): ready with its input, missing
something (the line shown over Make), or waiting on what it reads; each state may carry a `name` the form proposes
from its fields (an SSH host's `user@host`), which the sheet shows until the person edits the name. A kind without a
form is made at once, named by its kind's title:

```tsx
function PosterMake({ onState }: MakeProps<{ title: string }>) {
	const [title, setTitle] = useState("");
	useMakeState(
		onState,
		() =>
			title === "" ? { kind: "missing", line: "Give it a title." } : { kind: "ready", input: { title }, name: title },
		[title],
	);
	return (
		<RowList>
			<InputRow label="Title" onChange={setTitle} value={title} />
		</RowList>
	);
}
```

A form that overrides starts from the thing it overrides through `useOverriddenStart` (`/v1/web`): it holds the thing
reading the members you name (its first answer carries them), keeps the first value you pick of them (also once the
place goes quiet under the open sheet), and gives the kind's first values where the thing can't be read from the
start, so the form is never blank:

```ts
// tools/switches.tsx
const OFF = ["disabled"] as const;
const { start, source } = useOverriddenStart(CodingToolsKind, props.workspace, thing, OFF, (data) => data.disabled, ALL_ON);
```

Agents are offered only kinds that give agents a tick. Server code calls `makeThing(things, Kind, { workspace, name,
input, by }, ctx)`, the page `useMakeIn()`, the agents `makeAsAgents` and `makeWorkspaceAsAgents`
(`/v1/worker/harness`, harness.md). `by` is a `Source`; `callerOf(by)` makes it an author. A person maker is Admin of
what they made (a row the things layer writes); a session's agents get none.

**Workspace kinds** are data plus hooks, unversioned ([things.md](things.md)):

```ts
export const Project = codingPlugin.workspace("project", { leaf: false, make: { atLeast: editor }, input: ProjectInput });
workspaceServer(host, Project, {
	making: async ({ input }) => ({ private: input.private ?? false,
		things: [{ kind: SessionDefaultsKind, name: "Defaults", input: { defaults: /* from the input */ }, fixed: true }] }),
});
```

A workspace's own state lives in things it is made with (`things` in `making`'s answer, one commit; `fixed: true`:
never removed or moved). Any non-leaf place may hold it; `Recommended` says where it is offered first.

**Interfaces** are one contract many kinds implement (`Machine` and `ThisDevice` in `environments/contract.ts`): the
owner declares it (`<plugin>Plugin.interface`) and registers it (`thingInterface`); a kind declares `implements`;
consumers hold through it, never naming a kind (`thingAs` on the server, `thingHarness(self, Interface, part)` on the
worker; the page holds a kind's own things only).

Interface names are reserved in the kind; a plain interface member stays plain; a kind adds no members to an
interface tick. Native code goes through the owner's registries keyed by kind
(`MachineHosts` in `environments/contract.server.ts`).

**Device policy.** An admin's `pi.json` entry naming a kind applies only if the kind says it may: `thingServer`'s
`policy: { restrict: {} }` lets `make` refuse it (model providers, SSH machines); `restrict: { runs }` also lets
`allow` and `deny` judge what each thing runs (an MCP server's address), which the kind then keeps as a fact of the
thing's row through one write path: mark, write with `writeBlock` in the check, settle. An entry naming an interface
whose owner lets policy restrict it (`thingInterface(host, Face, { restrict: true })`) also binds the kinds
implementing it that declare no `restrict` (seeded ones excepted). Seeded kinds and workspace
kinds are never restricted. A blocked thing gives no answer, to server code neither, so a kind's own code needs no
check of its own, except a live connection: it holds `ThingBlocks { thing, kind }` and runs only while its `block` is
`null`, and for a runs kind while `runBlock` admits what it captured. Target [§4](target-api.md), "Device policy"; recipe "I want my kind to be restrictable by an
admin".

## 5. Messages, refusals, routes

**Messages** (`markdown-documents/messages.ts`). `markdownDocumentsPlugin.messages(catalog)`: the namespace is the
plugin name; keys are names (`tooLarge`), never English.
A message sent as data is `messages.message("key", …)`; plurals and dates are catalog functions.
Contribute `messages.translations` to `Translations`, from `web.tsx` and, for texts a page you make on the server draws,
from `server.ts` too: `self.registry(Translations)` has there what is contributed there, and `messages.in(language)` a
text in `createLanguage(locale, translations, report)` (`plugins/sign-in/page-language.ts` picks the locale of a request).
Prompts, tool descriptions, logs and codes stay English. Test:
`checkCatalog(messages)`. The built-in plugins' and the base's texts in other languages are the translations
plugin's (`plugins/translations/`, its README's "Translating"): a change that adds or changes an English text writes
that key's text in every language there in the same change, translated from the new English with the language's
`GLOSSARY.md` (`npm run check:translations` lists the keys a language lacks, `npm run translations:stale` the catalogs
whose English changed after them); a new
`messages.ts` gets its entry in that plugin's `sources.ts`.

**Refusals** are thrown inside the write's transaction: English text for logs and agents, a message for people.

```ts
// markdown-documents/server.ts: the text's `check`, run in the server edit's commit before anything is written
function checkSize(text: string): void {
	const bytes = Buffer.byteLength(text, "utf8");
	if (bytes <= DOCUMENT_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `markdown-documents: the document is ${mib} MiB (${bytes} bytes of UTF-8); at most 2 MiB`, {
		message: messages.message("tooLarge"),
	});
}
```

`invalid("args", …)` for a bad argument or a refusing state; `forbidden(…)` for a caller who may not use another thing;
`reportError("<plugin>: …", error, ctx)` for a failure nobody awaits (page code, which has no context outside a
`useAction` run, leaves `ctx` out: [page.md](page.md)); `reportWarning("<plugin>: …", ctx)` for code
that works but costs or misleads (the page's tests fail on one). Texts start with `<plugin>: `. Secrets never
reach an error, log or state. Tests assert the code and the key.

**Routes** carry bytes a browser reads or sends directly (downloads, uploads, streams); everything else is a member.
Contribute `Http`'s `routes` from `contribute(host, <plugin>Plugin.id("<route>"), …)` (`sign-in/providers.ts`); a
handler answers an `HttpResponse` (`json`, `bytes`, `error`). A plugin's routes live under `/x/<name>/`
(`/x/pi.markdown-documents/save`), made by `<plugin>Plugin.route(path)`; the base's own stay under `/_pi-roam/` (and
under the old `/_p4/` too, `install.md`, "Open"). A full page of a route's shows in Pi's installed app on Android
under the prefix `/pwa` (`/pwa/x/<name>/…`), which the route never sees and its script does: take no path from
`location.pathname`, and give a cookie `Path=/` (without one a browser takes the page's path, prefix and all;
[page.md](page.md) "Installable and offline"). A route
about a thing reads `request.query` as the trust boundary it is, holds the thing **as the person**
(`ctx.get(Kind.contract, { workspace, thing })`: admission applies), answers 403 when the member is absent, and ends a
body the moment the hold loses it (`abortWhenLost(ref, member, controller, ctx)`, `/v1/server`). Every way out
releases what it opened, once.

## 6. Versions and migrations

**A newer Pi Roam under your plugin** changes nothing in it: it keeps the built-in plugins' contract files of the Pi Roam
you wrote it with. How to move to newer ones: [writing-plugins.md](writing-plugins.md) §7.

Stored data starts at version 1 with Pi Roam's first release. From then on every change to it (a table, a `json`
column, a document, a kind's ticks or input) bumps its version, with a migration and a test that opens the old store;
nothing is edited in place. How: [data.md](data.md).

**Your contracts have users.** Other plugins are built against the version of your contract they were written with, each
with its own copy, and run beside whatever version of yours a Pi has: the newest (§1, "The newest version wins"). So each
release keeps serving the ones before it:

- **A contract changes by its next version, made with `evolve` from the one before,** the old declarations staying in the
  file. Shipped, it is never edited in place, and version 2 is never written anew: neither serves anyone built against
  version 1. Only the export's name is yours to change: what 1.0.0 exported as `Voice` is `VoiceV1` from version 2 on, as a
  caller asks for the name in `remote("voice", …)` and a version. (One only your own plugin uses has no such users: keep it
  in `own.ts`, and write it anew with a higher version.)
- **Its server names every older version it serves in `accepts`,** with a mapping for what changed. Also where you only
  added a member: without the entry, `accepts: { 1: {} }`, version 1 isn't served.
- The whole of it, from version 1 to 3, with code and the other kinds of contract: the recipe "I want to change a
  contract other plugins use" ([recipes.md](recipes.md)).
- What else your contract files export (registries, components, schemas, functions) changes by other rules: "When other
  plugins use yours", below.
- **Data is carried forward**, by migrations, never back: once a newer version ran, an older one refuses the store. That
  is why no install ever goes back to an older version for a plugin that asks for one.

Not served, a plugin built against version 1 doesn't work: its places on the page load for good, or, where they hold
yours with `required: true`, say that they need another version of it ([page.md](page.md), "Another plugin that doesn't
answer"), its server calls fail after a minute (`contract_mismatch`), and the Pi's log says which versions
("acme.voice.voice v1 does not match the served v2"). To end an old version all the same, say so in `CHANGELOG.md` under
a new major version. A plugin that needs something new of yours says so with `atLeast`.

### When other plugins use yours

A plugin carries your contract files as they were at the version it pinned, functions too, and runs beside your newest
one. So whatever it meets in your running plugin carries a version, or never changes. How each thing your contract files
export may change, once released:

| What | May change by | Who notices a change in place |
| --- | --- | --- |
| a contract or a kind | its next version (`evolve`), the older one kept in the file unedited and named in `accepts`: recipes "I want to change a contract other plugins use", "I want to change a kind after it shipped". Other params: a contract of another name beside it, both served | Chord: whoever has the older one is refused, and the Pi's log says so |
| an interface others' kinds implement | never: what is new goes into an interface of its own | the Pi's log: readers of the newer version no longer find kinds of the older |
| a schema, an id, a constant on its own | never: a new shape gets a new name | Chord, in an importer's table, once they raise their pin |
| a registry | optional fields of an entry or a value; else its next version, mapped both ways | nobody |
| a component token, a named context | optional props or fields; else a new token beside it | nobody |
| a function or hook | freely: who has the old one keeps it. What the old one reaches in your running plugin stays | nobody, until they raise their pin |
| behaviour, a default, a tool's name or answer | with a changelog entry, under a new major version | nobody |

A name you take out of a contract file is gone for whoever raises their pin, and for nobody else. Put it into your
`CHANGELOG.md`, with what to write instead as code, before and after.

**A function or hook** in a contract file is built into every importer. Good for what fills your registry, makes a
declaration, calls a contract you export, or only computes. It reaches nothing of your plugin that you don't export: what
it reaches, a hidden contract, a context's name, a stored text's format, you could never change again, and nobody would see
why. Not good for three things:

- **it draws:** export a component token, so that people see the running plugin's look;
- **it decides who may do or see something;**
- **a mistake in it must be mended for everybody** (what hides keys in a log, what a kept format means).

For the last two, the running plugin hands the function out (below). One of these you have released already stays in the
plugins built with it, and nothing you change reaches it there: also check again in your running plugin, where it gives the
data or does the act, and say in your `CHANGELOG.md` that importers raise their pin and ask the registry.

A contract file only declares. Do nothing in it when it is loaded: whoever imports one name of it loads all of it.

### Functions the running plugin hands out

A registry nobody adds to (`never`), whose value is functions. They run in your plugin as it is now, for plugins built
long ago too, and the registry's version says what they take and give:

```ts
// rc-voice/contract.server.ts
/** What the voice makes of a text. These are the running voice's functions, whatever plugin asks. */
export type VoiceText = {
	/** `text` as the voice says it: without the addresses in it. */
	spoken(of: { readonly text: string }): string;
};
export const VoiceText = voicePlugin.registry<never, VoiceText>("text", { version: 1 });

// rc-voice/server.ts
host.serve(VoiceText, { compose: () => VOICE_TEXT }); // VOICE_TEXT: the functions, rc-voice/voice-text.ts
```

Whoever calls them reads `.value` at each call. A function kept in a variable is the old one after your next update. In a
call (a method, a tool, `making`) the plugin asks for the registry there. Without the voice the call waits, a minute at
most, then fails (`unavailable`):

```ts
import { VoiceText } from "@acme/voice/contract.server";

read: async ({ text }, ctx) => {
	const voice = await ctx.registry(VoiceText);
	return voice.value.spoken({ text });
},
```

An object that can't do anything without them, or an admission, declares it. Then the whole object waits while the voice
isn't there. `derive` hands you the value itself, without `.value`, and runs again when the voice is updated:

```ts
host.serve(Said, ({ text }, self) => ({
	now: self.derive([self.registry(VoiceText)], ([voice]) => voice.spoken({ text })),
}));
```

On a page `useRegistry(Registry)` gives the value itself, `undefined` while the plugin isn't there (`MeAddress` of
`/v1/web/chrome`). Work that has only a `Context`, a timer or a watcher, asks in `host.root(async (ctx) => …, context)`.

What makes such a function last:

- **One object in, by names, then `ctx`:** a new optional name breaks nobody.
- **One call, one answer.** Don't hand out a value the caller has to hand back: an answer about one person, given back with
  another's name, would let that one in, and it type-checks. `MachineRules` (`/v1/server/environments`) is the model:
  `check({ workspace, machine, caller }, ctx)`, never "first get the answer, then ask with it".
- **Say what a caller does without your plugin.** Whoever may not ask who is let in lets nobody in.
- **A function more** goes beside the others, in the same version. A plugin that calls it needs your release that has it,
  and says so with `atLeast` (§1), else it finds `undefined` on a Pi with an older one.
- **Another shape** is the next version, and `value` says what older plugins get:

  ```ts
  // `VoiceTextV1`: what the type `VoiceText` said in version 1, kept as it was
  export type VoiceTextV2 = { spoken(of: { readonly text: string }): { readonly text: string; readonly links: number } };
  export const VoiceText = voicePlugin.registry<never, VoiceTextV2>("text", { version: 2 });
  // in server.ts
  host.serve(VoiceText, {
  	compose: () => VOICE_TEXT,
  	accepts: { 1: { value: (now): VoiceTextV1 => ({ spoken: (of) => now.spoken(of).text }) } },
  });
  ```

A registry is read on the host that serves it. For data, and for a call from another host (a page or a worker asks the
server), use a contract. Test: `rc-voice/test/voice-text.test.ts`, the voice updated under a plugin that asks it.

### Schemas, registries, components

**A schema** others import may be in their tables. One that changed, also by an optional field, is another definition of
their version 1: once they raise their pin, their table doesn't open until they write a migration.

```ts
// contract.ts
export const Line = obj({ text: str(), voice: opt(str()) });                  // released: stays as it is
export const TimedLine = obj({ text: str(), voice: opt(str()), at: int() }); // the new shape, a name of its own
```

**A schema of somebody else's** inside your own contract or table is part of it. Raise the version you build against, of
Pi Roam or of another plugin, and its name may give you another shape; the changelog says so. Then your version 1 keeps
the old one, copied from the version you come from, and version 2 takes the new one:

```ts
import { PreviewPlugin } from "@earendil-works/pi-roam/v1/control";

/** `PreviewPlugin` as Pi Roam 1.12.0 had it: what the stored rows hold. */
const PreviewV1 = obj({
	name: PluginName,
	title: str(),
	description: str(),
	version: str(),
	requires: arr(obj({ name: PluginName, state: oneOf("on", "off", "missing") })),
});
const RowsV1 = keptPlugin.table("rows", {
	version: 1,
	columns: { id: str(), preview: json(PreviewV1, { version: 1 }) }, // it said PreviewPlugin before the raise
	key: ["id"],
});
const Rows = evolveTable(RowsV1, (t) =>
	// 1.13.0 knows more states: every old row fits. Where one doesn't, say here what it becomes.
	t.json("preview", json(PreviewPlugin, { version: 2, migrate: (old) => old as Static<typeof PreviewPlugin> })),
);
```

Safer: write the fields you need yourself, and take only ids (`ThingId`, `PersonId`) from Pi.

**A registry** carries live values, so Chord compares its name and version only. Rename a field of an entry and older
plugins go on adding the old one: you read `undefined`, and nothing says so. Add optional fields, and read a missing one as
normal. For anything else declare the next version whole (a registry has no `evolve`) and map the older one both ways:

```ts
// rc-voice/contract.server.ts
export const SoundsV1 = voicePlugin.registry<readonly SoundV1[], readonly SoundV1[]>("sounds", { version: 1 });
export const Sounds = voicePlugin.registry<readonly Sound[], ReadonlyMap<string, Sound>>("sounds", { version: 2 });
// rc-voice/sounds.ts, in host.serve(Sounds, { compose, … })
accepts: {
	1: {
		contribution: (old: readonly SoundV1[]) => old.map((sound) => ({ ...sound, seconds: 0 })), // what they add
		value: (sounds) => [...sounds.values()].map(({ name, url }) => ({ name, url })), // what they read
	},
},
```

Leave out `contribution` and what version 1 plugins add is left out, with a line in the Pi's log; leave out `value` and
their readers wait as for a contract you don't serve. A plugin's facet contributes to a registry once, at one version, so
an entry is best a list. The older one mapped, it is a minor release of your plugin. Test: `rc-voice/test/sounds.test.ts`,
an old and a new plugin at once, each with the contract file of its release.

**A component token** is matched by its name alone. A new required prop is missing wherever an older plugin draws yours,
and a prop you no longer pass is missing in an older plugin's replacement of it. So only optional props, each side taking
it as maybe missing. Else a new token beside the old one, both filled, and the new one draws the old one, so a plugin's
replacement of that still shows:

```tsx
// contract.web.ts (`plugin` from "@earendil-works/pi-roam/v1/web", not "/v1")
const voiceWeb = plugin("acme.voice");
export const VoiceBadge = voiceWeb.component<{ readonly name: string }>("badge");  // 1.0.0: stays
export const VoiceChip = voiceWeb.component<{ readonly voice: VoiceId }>("chip"); // 1.7.0: beside it
// web.tsx
self.contribute(Components, [componentOf(VoiceBadge, Badge), componentOf(VoiceChip, Chip)]);

function Chip({ voice }: { readonly voice: VoiceId }) {
	return <VoiceBadge name={nameOf(voice)} />;
}
```

A named context (`namedContext`) is the same: one name, no version, so its value only gains optional fields.

**Behaviour, defaults and tool names** nobody can adapt: agents' scripts and people's habits hold them. Say what changed in
`CHANGELOG.md` under a new major version. Nothing stops a Pi from installing it: no plugin can ask for "below 2.0.0".

**Before you publish,** run `pi-roam plugin check --published` (in a plugin that `pi-roam plugin new` wrote `npm publish`
runs it first). It compares your contract files with those of your last version on npm, else of the newest version tag of
your repository, and says what was, what is, whom it hits and what to do:

| It says | When |
| --- | --- |
| an error | a plugin somebody has installed stops working: a contract, kind or registry edited at its version, an older version missing from `accepts`, a component's prop that no longer fits |
| a warning | the author of such a plugin has work once they build with your new version: a schema or a function that changed, a name that is gone. Or the check couldn't find what serves a contract, or couldn't compare, and says so |

What only your own plugin uses belongs in `own.ts`, not in a contract file: it isn't compared. If a break has to be, name it
in `CHANGELOG.md` under "Breaking Changes" of the new version (`acme.voice.voice`), and it is a warning.

It sees no behaviour: a default, a tick's rung, when a handler is called. For that keep each release you made under
`test/releases/<version>/`, and run its contract and a plugin of that time against today's server: the recipe's "Test it
with the releases you made". Neither shows a Pi schema that changed when you raised Pi Roam: both sides are built with the
one you have installed.

**When you use another plugin:**

- Pin the contract you know exactly: `npm install --save-exact @acme/voice@1.6.0`, a git source by a tag or commit. You keep
  that version's contract files, its functions too, until you raise it.
- What is installed is another question: `requires`, and `requiresFrom` with `atLeast`, at least the version you pinned
  (the recipe "I want my plugin to bring the plugins it needs").
- It can still be missing, off, or newer than you know. What your `requires` names, hold on the page with `required: true`;
  leave it out for a plugin yours can do without. An optional field of a registry's entry may be missing: a plugin older
  than the field doesn't give it.

## 7. The shared rules

**Data**
- One owner per datum, written only through it. No copies: a named query, a join or `exists`.
- No hidden caps. A list is `self.list` with `more`; a set deciding access is read whole or fails closed. A list of
  stated small size (a workspace's things) is read whole: `self.list` without `first`.
- Index and order columns are never optional (store "none" as 0; a `NULL` matches nothing: Chord `design.md` §10).
  Each named query names its index in a comment and has a plan test ([testing.md](testing.md)). A list's whole
  order, the key Chord appends included, is its index's: one index per order. With `inArray` on a column,
  order by that column first.
- Changing some columns is `tx.update`, never `put`: readers of other columns skip.
- Hot details (streamed tokens, progress) never reach a table a list reads. `self.count` only where an index bounds it.
- In a transaction read before a bulk write: `tx.get` after `updateWhere` or `deleteWhere` on the table is refused
  (`read_after_bulk`).
- A write under way in a call when the thing is deleted can land after `deleted`: the things layer runs `deleted`
  again once that call ended (target §22), so a method awaits what it starts. Background work (outside calls) is not
  counted and updates only rows that exist, as the notes plugin's `edit` did (it is gone, taken over by Markdown
  documents); so does a `made` hook for any row not keyed by its thing (it is retried, also after its thing left a
  workspace that went since).

**Rows of a session or a person go with it.** A thing's rows go in its kind's `deleted`, a workspace's in
`workspaceGone` (§3). A plugin that keeps rows by a session or a person clears them itself, in a step it contributes to
`SessionRemoved` (`/v1/server/sessions`) and `PersonsRemoved` (`/v1/server`): nothing else does, and they would stay in
the store for good.

```ts
// notes/server.ts, beside its store: `forgetSession` and `forgetPersons` delete the rows of the one gone (`deleteWhere`)
contribute(host, notesPlugin.id("forget"), (self) => {
	const notes = self.get(NotesStore, {});
	self.contribute(SessionRemoved, async (session, ctx) => void (await notes.forgetSession({ session }, ctx)));
	self.contribute(PersonsRemoved, async (persons, ctx) => void (await notes.forgetPersons({ persons: [...persons] }, ctx)));
});
```

- **Archiving is not removing.** No step runs for an archived session: it can come back, and its rows with it. Never
  clear them on your own when a session is archived.
- **Safe to repeat:** after a step that threw, the steps run again, yours too.
- A step runs only while its plugin does: what goes while the plugin is off gets no call later.
- A write under way as the session goes can land after the step and bring a row back: where that can happen, look after
  the write whether the session is still there (`plugins/agent-to-agent/removed.ts`).
- **Its test**, on a `testServer` with `thingsStore`: rows for two sessions; archive one and bring it back, all rows are
  there; `removeWorkspace` it, wait until its rows are gone, the other's stay
  (`plugins/vcs/test/vcs-object.test.ts`, "stay with an archived session and go with one deleted for good"). A person: the
  same with `AllPeople`'s `removePerson`, as the owner.

**What a plugin keeps outside the stores per workspace or session** (a folder, a browser profile, a process) goes in its
handler of workspace changes (`WorkspaceChanges`, `/v1/server`): every archive, restore and removal of workspaces, a
session's and a project's subtree included, is queued for it in its commit and told after it, each workspace with its
kind, in commit order, again until the handler answers. A change queued waits across restarts and while its plugin is
off; one made while the plugin is off (or before it contributed its handler) is not queued: the plugin reads what it
keeps at its start with `Things.archivedOf`. Recipe:
"I want to clean up when a workspace goes away" ([recipes.md](recipes.md)); target-api §8, "Telling plugins".

**Lists**
- A list member is `listOf(Row)`, backed by a `self.list` value only. It runs only while followed (a hold naming it, a
  watch). A member beside it reads its own sources or is `whileFollowed(schema)`.
- A kind's `listOf` member is one window per caller; a list object of your own is one per screen (its id in params)
  when paged, one per question and caller when whole. Never chain pages or grow "the first n".
- Drive a list from what the person has; `exists` is never its selective part.

**Access**
- A person's data comes from admission, never params; params only narrow. Conditions are built by server code.
- Per-person rows (pins, marks) are filtered by the person.
- No `self.job` in an admitted type: work for a person lives in a local store and asks again each run.
- Never read a caller from a `ctx` that passed through another plugin's store: hooks get `by`.
- A person's name to store or show comes from the call, `ctx.principal`, never from the principal an object's factory got:
  one object serves all of a person's devices and lives on when they rename themselves, so its factory's name may be old.
  Their id (`principal.person`) never changes, so the factory's is fine for it. In a person's object's routine, and in a
  call that comes through another object's `self.get`, `ctx.principal` is that object's, so its name may be old too.

**Store only placed paths.** A path a person, an agent or a program typed (`C:/Users/ANNA/work/`, an NFC name the disk
keeps as NFD, a link) is not the machine's spelling, and two spellings of one folder compare as two. Place it on its
machine before you store, compare or answer it: `placedFolder(host.env, path, ctx)` (`/v1/server`) with a host,
`placedLocation(workspace, location, ctx)` (`/v1/server/environments`) with only a `ctx`; both refuse a missing folder.
Requests take a `TypedPath` (or `LocationInput`), rows and answers a `FolderPath` (a column: `FolderColumn`), which only
`placedFolder` mints: never `as FolderPath`, and never `FolderPath` in a request's schema (decoding a request brands a
path nobody placed, and its strict pattern refuses `c:/work/`). Then compare with `===`. Take a path apart with `/v1`'s
`full-paths.ts` (`pathParts`, `parentPath`, `lastName`, `pathSegments`), never `split("/")` or `node:path` in a page or
worker facet: the machine may be Windows under a Linux server. Never `.normalize()` a path. The machine-paths guard
reports a split or a template join at a separator of a path-named value, a hand-minted `FolderPath` and `node:path`
where a page or worker loads it; a line that is no machine path says why in a `machine-paths:` comment. Pi Roam's own
code runs it in `npm run check` (`npm run check:machine-paths`); run it on your plugins from a pi checkout: `node
apps/roam/scripts/check-machine-paths.ts <your plugin root or plugin folder>` (a facet's relative import outside it,
shared code, is read too). What else protects you: the brand (only `placedFolder` makes a `FolderPath`), the strict
pattern of every answer and stored location, and the rule above (no `FolderPath` in a request's schema), which no guard
sees.

**Reload** (what an apply does to a running facet; nobody reloads the page): what survives is in tables and documents;
writables start over. In a test, reload every facet you touch while in use (a list open, a worker running).

**An apply leaves nothing of the old code.** An apply replaces a plugin's facets while the page, the server and the
workers run on; the old generation is collected once nothing reaches any of it, and one closure of it kept anywhere
keeps its whole script (every module-level value of it). The bar: after an apply, at most the current generation and
the one before it are alive; anything older, or anything growing, is a leak. The platform lets go of what it holds by
itself: registries and their contributions, references and contracts, the language, page state and what Chord's and
Pi Roam's hooks keep. On the page it also mounts the whole UI anew at each apply's end ([page.md](page.md), "A plugin
apply: the page mounted anew"), so what components keep (memoized props, callbacks, refs, a first render's closure,
another plugin's entry passed down) goes with them; how a component reads another plugin's entries is a question of
showing the current one, not of memory. What is left to your code is what it starts outside them:
- **Page:** what you register on `window`, `document` or another long-lived object (a listener, an observer) and every
  timer or frame is started in an effect and removed in that effect's cleanup.
- **Server and worker:** timers, listeners and globals are tied to an attempt: opened by `self.open(start, stop)` (closed
  at the attempt's end) or stopped at its `ctx`'s abort (`self.onLive`), never left running past it.
  - Another plugin's registry value is read at its use (`.value` at the call), never kept beyond it: an `observe(...)`
    answers the value at its start beside `detach`; keep `detach`, not the value. The remount covers only the page,
    and a long-lived object keeping that first value keeps the contributing plugin's first generation for good.
- **Everywhere:** nothing at a facet's module level that never stops (a listener, a timer, a hold, a subscription,
  a global registration that can't be undone, a `customElements.define`): the module runs once per generation and
  nothing stops what it started. Heavyweight resources (a socket, a worker, a blob URL) are released explicitly.

The check is the hot-swap probe, `hotSwapProbe` from `/v1/testing` ([testing.md](testing.md), "Hot swap"): it
applies your plugin's facets anew and names what keeps a generation that should be gone. A case of your own can do the
same: a token in the facet script's scope held by a `WeakRef` (any closure of that generation kept keeps it), collected
after the apply (in a page, DevTools' `HeapProfiler.collectGarbage`), as `plugins/chrome/test/entry-scrollers-swap.test.ts`
does.

**State is read-only.** Values handed to Chord (state, admissions, params, arguments, results) and values read from
it are shared and immutable by contract (nothing enforces it): never change one, never copy one to protect it; make a
new one, as Chord compares by identity. Change things through methods; the accepted change comes back as state. A page
may show a guess while a call runs ([page.md](page.md), "A thing that goes away, optimistic UI"). What Chord calls
back alone is a property (an arrow function), never a method.

**References go away.** A thing can go away between any two steps: deleted, moved away or hidden, access withdrawn,
released, its host closed. Nothing prevents it, so:
- **sync reads keep the last state**: `ref.member.value`, `ref.granted`, `withTicks(ref, …)`, `at(key).value` answer
  what arrived last; a member that never had a value, or failed on its own, throws its error (every value is a
  network hop old anyway; a dead one just stops changing);
- **calls reject**: the outcome for that one thing, never a failure of the whole render, loop or request;
- **events stop**, with no end marker;
- **`ref.state` says why** (`failed { denied }`, `ended`); a link down is `loading`: reads work, calls wait.

Your code decides when to let go of the reference: a page through its hold (`unavailable` or `failed` once it isn't
live, `held` gone with it), the harness by rerunning its parts without the thing, server code where it holds one. A
grant is a last state too: a flag tick (§2) gates work that is no call on the reference, which nothing rejects, so an
action a flag tick gates waits out `loading` and runs only while the reference is `live` and grants the tick.

**Code:** the root `AGENTS.md`'s Chord v2 style holds for plugins (one concept per file, a header line, doc comments,
no flag parameters, tagged unions, casts with their why). Also:
- Comments say why, never history (issue keys, decision numbers).
- No runtime checks of typed values from our own modules.
- No module-level state; caches: [testing.md](testing.md) rule 8.
- No English in state (`""`; the view renders a message). No text keys built by hand (`` `person:${id}` ``): a key
  comes from `callerKey`, `partyKey` or `sourceKey` and is typed as one (`CallerKey`, `PartyKey`, `SourceKey`), so a
  text where a key belongs doesn't compile; stored or compared, a tagged union or two columns.
- Ids come typed: params, rows and answers carry their brands through their schemas. A cast to a brand happens only
  where the value is made (names.md "Ids, keys and fields"), with its why. Import the owner's constant
  (`ThisDevice.name`), never a kind name written out.
- Never join or split an id with a separator of your own: the key function. A name or a view id goes into an address
  or a signal's name as it is (no name holds `/` or `~`); a key of a name and other parts joins them with `:`.
- Use Chord's primitive (`keyedEntries`, `self.follow`, lists), never a hand-made one.

## 8. Latency and cost

- A change costs what it changed: keep unchanged row objects (`mapShared` in `sign-in/mine.ts`); equal
  derived arguments keep a query.

## 9. Footguns

A reference can go away between any two steps: its reads keep the last state, its calls reject (§7, "References go
away"; [harness.md](harness.md#footguns) shows a part).

```ts
// A capped plain list: runs for every holder, hides row 1,001
items: self.liveQuery(store.items.ofThing, { thing }, { first: 1000 })
// right: state `items: listOf(Item)`, built in its builder (only for callers granted it)
items: () => self.list("items", [[store.items.ofThing, { thing }]], { first: 50 }).value

// An access check of your own
add: (args, ctx) => { if (!granted.has("write")) throw forbidden("…"); … }
// right: Write gives `add`; without it the member is absent
add: (args, ctx) => store.add({ thing, ...args, author: caller }, ctx)

// A touch as a put: wakes every reader
tx.put(rows, { ...row, seenAt: now })
// right
tx.update(rows, { thing, item }, { seenAt: now })

// A value changed after Chord got it: nothing updates
state.rows.push(row); return state;
// right
return { ...state, rows: [...state.rows, row] };

// The maker from ctx in a hook: that is the things store's caller, the server
making: async ({ thing }, ctx) => author(ctx.principal)
// right
making: async ({ thing, by }, ctx) => author(callerOf(by))

// A new admission per derive: re-admits every caller on every change
self.derive([answers], ([a]) => (a[ws] !== undefined ? allow({}) : NO))
// right: a constant, and own keys only
self.derive([answers], ([a]) => (Object.hasOwn(a, ws) ? PRESENT : NO))

// A keyed registry composed by hand
compose: (table) => { const m = new Map(); for (…) … }
// right
compose: (table, { report }) => keyedEntries(table, (vs) => Object.fromEntries(vs.map((v) => [v.kind, v])), report)

// A whole value written back to change one part of it (a whole-list setter): a second change at once is lost (§2, "A
// method changes what it names, nothing else")
await edit.setDisabled([...edit.disabled.value, "bash"], ctx);
// right
await edit.switchTool({ tool: "bash", on: false }, ctx);

// A tick named like a member: "Type 'Method<…>' is not assignable to type 'never'"
methods: { edit: method(…) }, ticks: { edit: { label, gives: ["edit"] } }
// right: rename the method
methods: { change: method(…) }, ticks: { edit: { label, gives: ["change"] } }

// A cast to a brand outside its minting point: a row of another kind passes for a document
const document = row.thing as DocumentId;
// right: narrow by the row's kind (undefined for another kind's), or take the id from the brand's mint (`makeThing`)
const document = idOf(DocumentKind, row);

// A key or an id made by hand in a test: the test passes text the code never writes
held.line("person/" + ann.person);
await ctx.get(Workspace, { workspace: "w1" });
// right: the key function, and a test's ids from `/v1/testing`
held.line(partyKey({ kind: "person", person: ann.person }));
await ctx.get(Workspace, { workspace: ids.workspace("w1") });
```

Old code kept after an apply (§7, "An apply leaves nothing of the old code"):

```tsx
// A listener started at a facet's top: once per generation, and nothing stops it
window.addEventListener("message", onMessage);
// right: in an effect, removed in its cleanup
useEffect(() => {
	window.addEventListener("message", onMessage);
	return () => window.removeEventListener("message", onMessage);
}, []);

// A timer in an effect with no cleanup: it runs on after the page mounts anew at the apply's end
useEffect(() => void setInterval(poll, 5_000), []);
// right
useEffect(() => {
	const timer = setInterval(poll, 5_000);
	return () => clearInterval(timer);
}, []);
```

```ts
// A server facet's timer at module level: every generation's keeps running, and keeps its script
setInterval(sweep, 60_000);
// right: opened by an attempt (`contribute`'s or an object's `self`), closed at its end
self.open(
	async () => setInterval(sweep, 60_000),
	(timer) => clearInterval(timer),
);
```

On the page, a hook of your own that answers an object literal made in render, or a context's value made so, is a
new object every render: a memo or an effect keyed on it runs every render, and a value derived from it and set into a
parent's state by an effect loops. Pi Roam's own hooks keep their identity while nothing changed; build on them and
memoize what you compose ([page.md](page.md), "Identity", with the code).

## 10. Reference code

Under `apps/roam/plugins/`.
- **markdown-documents** (it took over notes as the model kind): `contract.ts` (`DocumentKind`, its text's members
  spread into its declaration), `server.ts` (`thingServer` with `texts`; `Text.at`, `Text.start` in `making`, `check`),
  `document-view.tsx` (`useCollabText`, `TextEditor`), `messages.ts`, `web.tsx`.
- **html-widgets**: `store.ts` (`WidgetsStore`, `serveStore`: a table keyed by the thing, its named queries),
  `server.ts` (`newestOf`, the newest version live per holder through a live query).
- **tools**: `contract.ts` (`CodingToolsKind`: a switch as state, `disabled`, Read for all, Use for agents, Edit per
  party, `seed`, `override`), `server.ts` (`CodingToolsStore`, a store keyed by the thing, `making` and `deleted`).
- **environments**: `contract.ts` (`Machine`, an interface; `ThisDevice`, a kind implementing it),
  `contract.server.ts` (`MachineRules`, a registry of functions: a cross-plugin rule, `machine-rules.ts`), `machines.ts` (`serveMachines`, constant
  admissions over `givesTo`), `keeper.ts` (`Keeper`: native connections
  shared by every caller, kept and dropped by entry identity, callers waiting as removable waiters).
- **secrets**: `contract.server.ts` (`withSecret`: plaintext zeroed in `finally`), `server.ts` (`put`, `recoverWrites`:
  pending write and startup recovery; `requiredBinding`, `requiredRow`, `requiredVault`: persisted-value and
  key-custodian trust boundaries).
- **sign-in**: `mine.ts` (`serveMine`, a person's own list).
- **backup**: `store.ts` (`sameState`, field-by-field comparison), `targets.ts` (`BackupTargets`, `serveTargets`: an
  extension registry with a schema per type).

## 11. A config file of your own

A plugin whose settings belong in a file (declared things, a team's shared defaults) declares it; the base finds,
watches, checks and parses it (target §28). Name it `<plugin name>.json` (or `<plugin name>.<short>.json`).

```ts
// server.ts (the facet): one declaration holds a name; another plugin's declaration of it is refused at its attach
const AcmeFile = defineConfigFile({
  name: "acme.tools.json", format: "jsonc",
  schema: obj({ servers: opt(map(unknown())) }),       // raw entries arrive whole: you check each one and report it
  display: { "/servers/*": "present" },                // what `pi-roam config` may show; "value" only over typed parts
  reporters: [acmePlugin.id("keeper")],
});
self.contribute(ConfigFiles, [AcmeFile]);
contribute(host, acmePlugin.id("keeper"), (own) => {
  const file = configFile(own, AcmeFile);              // in the factory
  own.on(own.follow(file.attach), ({ value: state }) => {
    // state.layers.admin / .pi: read (value, sources), absent, or unreadable (held: the last value read)
    file.report({ generation: state.generation, reporter: acmePlugin.id("keeper"), entries: problemsOf(state) });
  });
});
```

- **Report every generation**, an empty `entries` included: `pi-roam config check` waits for it. Texts are value-free
  (never a URL, a header, an argument): config files hold credentials. Show a value you validated only through
  `effective: shownValue(value, schema)` with a schema typed throughout.
- **Never remove on `unreadable`:** an entry goes only when a `read` layer lacks it or its layer is `absent`.
- **The fence is in the commit:** a write decided from a state checks `file.current(state.generation)` in that
  write's `tx.check`, never before an `await`.
- Keys apply per layer where that is the format's meaning (the commands plugin's keys); merge the layers yourself:
  only the owner knows how.
- A working example: the commands plugin's `keybindings.json` (`plugins/commands/own.server.ts` declares it with a
  display function that labels a key without its args; `pi-keys-server.ts` follows it, checks each layer's entries,
  reports them and serves the keys).

## 12. Don't copy

- `environments/worker.ts` (`envsByKind`), `environments/hosts.ts` (`byKind`), `providers/registries.ts` (`firstByKey`),
  `backup/targets.ts` (`BackupTargets`' compose): hand-made keyed compose (footgun above).
- History in comments, also in the model files: the backup plugin's file heads (issue keys).

## 13. Read next

- Moving a plugin to a newer Pi Roam: `pi:changelog` (§6).
- Design: [target-api.md](target-api.md) §2-4, §7, §8, §11, §23.
- Chord's `docs/plugin-authoring.md`: "Values you hand to Chord", "Tables shown live", "Queries other objects read",
  "Contracts and versions"; `design.md` §10 (store), §21 (reload); `src/documents/README.md` (migrations).
