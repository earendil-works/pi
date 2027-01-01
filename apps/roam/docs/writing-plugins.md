# Writing a plugin in its own repository

A plugin is a folder with a `plugin.json`, a `plugin.ts` and its facets, in a repository of its own that you install
into a Pi and may publish on npm. This guide is the path from nothing to a shared plugin; each step names the tool or
command and the doc to read next. A doc is named by its id for the agents' docs tool and by its file in Pi Roam's
folder: `pi:plugins` (`docs/plugins.md`), so every pointer works with the docs plugin off. Parts marked "planned" are
designed and not built yet.

## 1. Make it

An agent with Work on This device: `pi__control__plugins__new({ folder, name, description })`. From a terminal:
`pi-roam plugin new <folder> --name <name> --description <text> [--title <text>]`. Both write the repository into a new
folder (an existing one is refused, as is one inside a plugin root, step 9) and add it to the running Pi as a plugin
source; with no Pi running the command makes it and says to `pi-roam plugin install <folder>` after a start:

```text
reading-list/
  package.json      description, keyword pi-roam-plugin, MIT; type module; @earendil-works/pi-roam as peer (^ the
                    running version) and dev dependency (exactly the running version, step 7); the scripts
  plugin.json       name, version 0.1.0, title, description: the manifest (pi:plugins §1 "The manifest")
  plugin.ts         export const readingListPlugin = plugin("acme.reading-list"): the maker of every name
  messages.ts       the texts people read, in English and German
  contract.ts       the starter kind: a counter (acme.reading-list.counter), its method and two ticks
  server.ts         the counter's server: a value per counter, no store
  web.tsx           its view: the count and a +1
  test/server.test.ts  test/counter-view.test.tsx    a server test (kindServer) and a component test (a real page)
  README.md  CHANGELOG.md  tsconfig.json  biome.json  .gitignore
```

The starter is the recipe "I want the smallest plugin: a counter" (`pi:recipes`, `docs/recipes/rc-counter/`) renamed
for your plugin: rename the kind and grow it from there. It has no agent tool, no Settings part and no worker facet
(step 4). Tools for the agents always come from a set a place can switch off: the README it writes says where to start.

**Names** (`pi:names`, `docs/names.md`): dot-separated kebab-case parts starting with a letter (`acme.reading-list`),
yours to make unique; `pi.` and `earendil.` are Pi's own and refused. Every name the plugin declares is
`<name>.<short>`. An agent sees a kind's tools as `<kind with . as __ and - as _>__<verb>`: `acme.reading-list.counter`'s
`increment` is `acme__reading_list__counter__increment`. A dash reads as `_` there, so prefer one-word parts; `api()` in
a script lists the real names.

## 2. Install, format, check, test

In the repository's folder:

```sh
npm install --ignore-scripts
npm run format        # Biome writes Pi Roam's formatting (a long name reflows plugin.ts)
npm run check         # tsc, Biome, pi-roam plugin check
npm test              # the server tests: node --import @earendil-works/pi-roam/v1/testing/register --test "test/*.test.ts"
npm run test:page     # the component tests (*.test.tsx), in a page of Chrome or Chromium (CHROMIUM_BIN names one it doesn't find)
```

`tsconfig.json` extends `@earendil-works/pi-roam/tsconfig.plugin.json` and `biome.json` `@earendil-works/pi-roam/biome.plugin.json`:
Pi Roam's own compiler options and rules. Keep them: TypeScript checks another plugin's contract with your options.
Tests resolve Pi Roam from `node_modules` as anyone who installs it does, without `--conditions=source`; what
`--import …/testing/register` is for: `pi:testing` "Commands" (`docs/testing.md`). `pi-roam plugin check` reads the files only and says what
breaks the rules of steps 1 and 8, each finding with its fix; nothing in the folder runs. `npm publish` runs the check and the server tests first (`prepublishOnly`), and `pi-roam plugin check
--published`, which says what your new version breaks for plugins built with the last one (step 8); run the component tests
yourself before it. `--published` is for your own plugins: it runs the TypeScript installed in the folder.

## 3. Change it

Edit, then apply: `pi__control__plugins__apply({})`, or **Apply** on the Plugins page. A folder source is watched; an
edit is pending until applied.

**Nobody reloads the page.** An apply loads the new code into the server, the running sessions and every open page by
itself. Where page code changed, each page draws itself anew: it keeps its address, scroll positions, open panes and
what is in page slots (a message's draft), and loses what only a component held: a pane's own state, text typed into a
field without a slot, an open menu or sheet, the focus (`pi:page`, "A plugin apply: the page mounted anew"). Only Pi's own
code needs more: the apply names those files (`restartNeeded`), and `pi__control__plugins__restart({})` loads them; the
pages come back by themselves then too.

**While a person tries it,** keep each round short:

1. The plugin is a folder source, as `new` makes it. Installed from GitHub or npm, remove that source first (its data
   stays), then install your folder: a second source of the same name is refused.
2. Make one small change. Run `npx tsc -p .` and the test of what changed (step 2's command with that one file), then
   apply.
3. Say what to try, and wait for their answer before the next change.

Reviews, the whole test suite, docs, screenshots, the version and the push come once they are happy. One exception: a
change of who may do what, or of stored data (step 7), is reviewed before other people get it, and an apply gives it to
everyone on this Pi.

A folder source's dependencies are yours to install: Pi Roam never runs npm in your folder. After a change to
`package.json` the row says to run `npm install` there, then Apply: Apply takes your install as done once
npm's lockfiles show it (an Apply before the install leaves it asked for, and says so) and builds the plugin with
`node_modules` as it is (a package you didn't install fails the build, naming it); no restart. Only Apply does this, not
turning a plugin on or off or Check again. With packages in `chord.external` (a native module) the install needs a
restart of Pi instead: Node keeps what it loaded, and the row says so. The whole rule: Pi Roam's `docs/base.md`,
"Plugin sources". Find the recipe for what you want by its heading in `pi:recipes` (`docs/recipes.md`),
the shape and its rules in `pi:plugins` §1, names in `pi:names`. A whole plugin to compare against: `examples/hello` in
Pi Roam's folder, the scaffold's output, checked and tested on every change of Pi Roam.

## 4. Grow it

- Configuration or content: a kind whose things shape a place (settings, a service, credentials, machines) says
  `configuration: true` in its `thingPage`, so Settings and "+ New" show it with the configuration and it is shared
  through its place; one whose things people make and work in (the starter's counter) leaves it out. `pi:plugins` §2
  "A kind", "Configuration or content".
- Tools for the agents: recipe "I want to give agents tools" (a whole plugin, `docs/recipes/rc-dice/`), and "I want an
  agent tool for my kind" where they act on your things. They come from a set, a switch per tool, so each place decides
  what its agents have; never from `thingTools`, which gives them to every session. `pi:harness` (`docs/harness.md`),
  "The rule".
- A view, its address, the phone and the desktop: recipe "I want a view for my kind, and its piece of the address";
  `pi:page` (`docs/page.md`).
- An app: recipe "I want an app"; `pi:apps` (`docs/apps.md`). It isn't on Home by itself: recipe "I want my app on Home: a tile".
- An app a phone or a desktop installs, its icon beside Pi's: recipe "I want my plugin to be an app on a phone, beside Pi"
  (a whole plugin, `docs/recipes/rc-clock/`).
- Another look for a part of Pi Roam's pages (the title bar, the coding rail, a session's tabs) or a part of your own in
  them: `pi:ui-extension-points` (`docs/ui-extension-points.md`), every token, registry and hook with its import.
- A setting on a thing: recipe "I want a setting on a thing"; on a place's Settings face: "I want my plugin's settings on
  a place's Settings face".
- A workspace kind: recipe "I want a workspace kind".
- A list of things: of one workspace, recipe "I want a list of things in a view"; of a project with everything below it,
  "I want every document in a project, with those of its sessions and the projects below it".
- One thing of your kind in the Pi: recipe "I want one thing of my kind in Pi".
- Another plugin yours needs, or does more with where it is there: recipe "I want my plugin to bring the plugins it
  needs".
- A contract other plugins use, and its next versions: recipe "I want to change a contract other plugins use"; what else of
  yours they use (registries, components, schemas, helpers), and how each may change: `pi:plugins` §6, "When other plugins
  use yours".

## 5. Configuration and policy in your plugin

The rules in order; the first that fits wins. Every hook below is in a server facet, from `/v1/server`:

```ts
import { ConfigFiles, configFile, defineConfigFile, keepThingsFrom, thingServer } from "@earendil-works/pi-roam/v1/server";
```

`thingServer`'s `policy.value` ([ERNDL-1844 Policy: values and locks](https://linear.app/earendil/issue/ERNDL-1844)),
`defineConfigFile` with `ConfigFiles` and `configFile` ([ERNDL-1840 Config
files](https://linear.app/earendil/issue/ERNDL-1840)), `keepThingsFrom` ([ERNDL-1841 Things kept from
files](https://linear.app/earendil/issue/ERNDL-1841)) and `thingServer`'s `policy.restrict` ([ERNDL-1845 Policy:
restrictions](https://linear.app/earendil/issue/ERNDL-1845); the recipe "I want my kind to be restrictable by an
admin" shows it whole).

| When | Do | Example |
| --- | --- | --- |
| **Default** | Settings live in the app: your kind's own fields, edited on its Settings face. Add nothing. | a poll's question and options: state and methods of `acme.polls.poll` |
| **A seeded switch or default kind** (one per Pi, `seed`) | Declare the value hook in `thingServer`'s `policy: { value: { fields, file, convert, read, apply } }`, so `pi.json`'s `kinds.<kind>.value` sets it and an admin's `lock` fixes it; add `lock: { withholds: ["edit"] }` where Edit holds only setters (a lock then withholds Edit). | a Pi-wide "post to the team channel" switch: `kinds["acme.notify.settings"].value: { "channel": "ops" }` in `pi.json` |
| **Things people want to declare in a file** (Nix, dotfiles, an admin provisioning machines, a team sharing setup in git) | Your own file through `defineConfigFile` and `configFile(self, file)`: named `<plugin>.json` (`acme.dashboards.json`), every generation reported (`file.report(...)`), parts you don't check shown by presence only; and the `keepThingsFrom(self, file, spec)` keeper, one kept thing per entry, as `mcp.json` and `machines.json` ([ERNDL-1848](https://linear.app/earendil/issue/ERNDL-1848)) do. A secret only as a reference, `"$NAME"` or `"!command"`, never its value. | `acme.dashboards.json`: `{ "dashboards": { "ops": { "url": "https://grafana.acme/ops", "token": "!cat /run/agenix/grafana" } } }`, each entry a kept `acme.dashboards.dashboard` thing |
| **A kind that connects somewhere or runs a program** (an admin may want to restrict it) | Declare `policy: { restrict: { runs: { prepared, prepare, runsOf, recover } } }`, so the admin's `allow` / `deny` and `make` bind your kind; a kind implementing a restricted interface (a model provider, a machine) is bound anyway. | a webhook kind: `runsOf` answers `{ kind: "url", url: thing.url }`, so `"acme.hooks.webhook": { "allow": [{ "url": "https://hooks.acme.internal/" }] }` limits where it posts |
| **Keep in the app, never a file or policy** | personal preferences, interactive sign-ins (OAuth, device codes), secrets' values, and data people make | a person's dashboard order; a Grafana OAuth sign-in |

## 6. Tests

What a third party's test may use and which tier proves what: `pi:testing` "What runs where: the tiers"
(`docs/testing.md`). A kind's server: `kindServer` from `/v1/testing` (the starter's `test/server.test.ts`); its view:
a component test, `componentPage` from `/v1/testing/component` (`test/counter-view.test.tsx`); an agent tool: `testHarness`; end to end:
`testServer`. Chord directly and Pi Roam's shared `test/` helpers are the built-ins' only.

## 7. Data changes after shipping, and a new Pi Roam

**When Pi Roam is updated under your plugin,** the plugin stays as it is. Its imports come in two halves:

| You import | A Pi gives your plugin | After an update |
| --- | --- | --- |
| a built-in plugin's contracts: `/v1/<plugin>`, `/v1/server/<plugin>`, `/v1/worker/<plugin>`, `/v1/web/<plugin>` | the files of the Pi Roam you wrote it with, functions and hooks too, built into your plugin | the same ones; they ask the running Pi for the versions they know, and it serves each since 1.12.0 |
| `/v1`, `/v1/server`, `/v1/worker`, `/v1/web`, `/v1/web/kit`, React and the other host packages | the running Pi's | newer ones, which only grow |

Where a release breaks something all the same, its changelog, `pi:changelog` (`CHANGELOG.md`), says under "Breaking
Changes" who is hit and shows the change as code, before and after.

**Name the Pi Roam you write it with, exactly,** in `devDependencies`: `"@earendil-works/pi-roam": "1.13.0"`, no range. On
your own Pi the plugin gets what your `node_modules` have, the one you type-check against: run `npm install` after changing
the number. On other people's Pis that folder isn't there: Pi reads the version and gets the package from npm, once for all
plugins. If you write

- a range, or only the peer range, it takes the version in your repository's lockfile, which npm doesn't publish, else the
  lowest the range admits: what works for you then fails for others;
- none, or one before 1.12.0, it takes 1.12.0;
- a newer one than runs there, it takes the running one's contracts, as your peer range says the plugin works with it.

The last two hold for your `node_modules` too. The plugin's page under Plugins says which it has. In a repository of
several plugins the top `package.json` will do. A change of a lockfile alone counts after the next edit of the code or a
restart of Pi.

**To use something newer, raise both numbers:**

```sh
npm install --save-dev --save-exact @earendil-works/pi-roam@1.13.0   # without --save-exact npm writes a range
npm run check && npm test
```

and `"@earendil-works/pi-roam": "^1.13.0"` in `peerDependencies`. With a lower one, people on an older Pi Roam are offered
your update, and there it doesn't build: a name you now import isn't in theirs. The type check finds each name that is
gone or takes something else; "Breaking Changes" and "Changed" of every version between your old one and the new one say
what to write instead. A raise is a change of your code like any other: one a bot proposes (Dependabot, Renovate) needs the
check and the tests before it is merged. Does your contract or your stored data hold a schema of Pi's? It may be another
one in the newer version: `pi:plugins` §6, "When other plugins use yours", "A schema of somebody else's".

**Functions that come from a registry are the running Pi's,** whatever version you wrote your plugin with: who may use a
machine (`MachineRules`), which of its files someone reaches (`PlaceRules`). Read `.value` at each call:

```ts
import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";

// in a method, a tool or `making`: `ctx` is the call's
const rules = await ctx.registry(MachineRules);
await rules.value.check({ workspace, machine, caller }, ctx); // right: throws unless they may
const { check } = rules.value; // wrong to keep: after an update it is the old one
```

More, also for an admission and a page: `pi:plugins` §6, "Functions the running plugin hands out".

Once a version ran somewhere, its stored data changes only by a version and a migration, with a test that opens the old
store: `pi:data` (`docs/data.md`) and the recipe "I want to change a kind after it shipped".

The same goes for a contract other plugins use: one version of your plugin runs in a Pi, the newest, and it has to serve
those built against the older ones: `pi:plugins` §6, "Your contracts have users", and the recipe "I want to change a
contract other plugins use".

## 8. Share it

The whole `package.json`, as `new` writes it (its versions are the running Pi Roam's and its tools'), renamed for npm and
with a contract of another plugin it imports:

```json
{
	"name": "@acme/reading-list",
	"version": "0.1.0",
	"description": "Links to read later, for people and agents.",
	"keywords": ["pi-roam-plugin"],
	"license": "MIT",
	"repository": "github:acme/reading-list",
	"type": "module",
	"exports": { "./contract": "./contract.ts" },
	"engines": { "node": ">=26.15.1" },
	"dependencies": { "@acme/voice": "1.6.0" },
	"peerDependencies": { "@earendil-works/pi-roam": "^1.12.0" },
	"devDependencies": {
		"@earendil-works/pi-roam": "1.12.0",
		"@biomejs/biome": "2.3.5",
		"@testing-library/dom": "10.4.2",
		"@types/node": "22.19.19",
		"typescript": "7.1.1-rc"
	},
	"scripts": {
		"format": "biome check --write .",
		"check": "tsc -p . && biome check --error-on-warnings . && pi-roam plugin check .",
		"test": "node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 \"test/*.test.ts\"",
		"test:page": "node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 --test-force-exit \"test/*.test.tsx\"",
		"prepublishOnly": "npm run check && npm test && pi-roam plugin check --published ."
	}
}
```

- Publish the repository on npm as source: no build, `"type": "module"`, `exports` naming your contracts only
  (`"./contract": "./contract.ts"`), never an `own*.ts` (`pi:plugins` §1 "Your plugin's API is its contract files").
- `@earendil-works/pi-roam` is a dev dependency at one exact version (no range: it says which contracts your plugin knows)
  and a peer with `^` that version, raised together (step 7): an older Pi Roam builds your plugin with its own contract
  files, which lack what came since. `pi-roam plugin check` warns about a range that admits an older one; leave it wider
  only if you test your plugin with that one too. Never in `dependencies`, nor React, React DOM, Elanor or the other host
  packages: the running Pi's are the ones your plugin gets.
- Do other plugins use yours? Before you publish read `pi:plugins` §6, "When other plugins use yours": what you released
  is used by plugins built with it. `pi-roam plugin check --published` compares your contract files with your last version
  on npm, or with the newest version tag of your repository: an error for what stops a plugin somebody has installed, a
  warning for what its author has to change when they build with your new one.
- The manifest's `version` equals `package.json`'s; `CHANGELOG.md` gets a `## [<version>]` heading per release (the
  Plugins page shows the newer entries as "What's new").
- Change the npm `name` (a scope, `@acme/reading-list`) before the first publish: it plays no role in Pi Roam.
- The metadata people find the plugin by, which `new` fills in and `pi-roam plugin check` warns about: `description`
  (the manifest's), `keywords` with `pi-roam-plugin` (npm's search finds every Pi Roam plugin by
  `keywords:pi-roam-plugin`) and a `license` (MIT, yours to change). Add `"repository"` (`"github:acme/reading-list"`)
  once the repository has a remote: `new` can't know it, and the check never asks for it. Leave out `"private": true`:
  npm refuses to publish such a package.
- On GitHub, give the repository the topic `pi-roam-plugin` (`gh repo edit --add-topic pi-roam-plugin`): GitHub's
  search finds plugins by `topic:pi-roam-plugin`. A topic is the repository's setting, not a file's.
- What a person sees when yours is installed, updated, turned off or removed, with the plugins it requires:
  `pi:plugins` §1, "What an install brings along".
- Elsewhere: `pi-roam plugin install npm:<name>`, or **Add plugin** on the Plugins page; from a repository
  `git:github.com/<owner>/<repository>`, which needs git on that computer (`pi:plugins` §1, "What the computer needs").
  A pinned source (`npm:<name>@1.2.0`, a git tag or commit) pins your package only: its dependencies install by their
  ranges at each install (no lockfile goes with it), so pin those exactly where a newer one must not come in.

## 9. Where it lives

`new` makes a source of this Pi in a folder of its own, outside the plugin roots. A folder you put by hand into
the Pi's own root `~/.config/pi/server/<name>/plugins/` or the family root `~/.config/pi/plugins/` (every Pi of the
machine loads it; the Pi's own copy of a name wins) is loaded by Apply, which delivers every pending edit, not only
yours.

## 10. Against a checkout

`@earendil-works/pi-roam` is on npm: the scaffold pins the running Pi Roam's version as the dev dependency, and
`npm install` resolves it from the registry. To test a plugin against a checkout's unreleased changes instead, make a
local release from the checkout and scaffold with it (or point an existing plugin's `file:` paths at its tarballs);
the release's own command writes its version and tarballs:

```sh
# once, in the checkout: every system's pi-env daemon in packages/env/bin/, from the published pi-env at the version
# Pi Roam pins (apps/roam/package.json's "@earendil-works/pi-env"), which the release refuses to build without
pin=$(node -p 'require("./apps/roam/package.json").dependencies["@earendil-works/pi-env"]')
(cd /tmp && npm pack "@earendil-works/pi-env@$pin" && tar -xzf "earendil-works-pi-env-$pin.tgz")
cp -a /tmp/package/bin/. packages/env/bin/
npm run release:roam:local -- --out ~/pi-roam-release --skip-test
~/pi-roam-release/pi-roam plugin new ~/code/reading-list --name acme.reading-list --description "…" --release ~/pi-roam-release
```

`--release <release folder>` writes the release's tarballs as the dev dependency and its workspace packages as `overrides`,
so the plugin installs, checks and tests as after a publish. Before you share the plugin, go back to the published
version (`npm install --save-dev --save-exact @earendil-works/pi-roam@<version>`, the `overrides` removed): `file:`
paths work on your machine only. Never link `node_modules` to a checkout or extend a
checkout's `tsconfig.json` by an absolute path: that works on one machine only and tests against sources nobody else
has.

## 11. Where Pi Roam's code is

The docs say how; the code shows it. Pi Roam's package folder on the machine (a checkout's `apps/roam`, or
`node_modules/@earendil-works/pi-roam` in an install) holds the built-in plugins as source in `plugins/` (the model kind is
`plugins/markdown-documents/`) and the API plugins import (`@earendil-works/pi-roam/v1*`) as source in `src/api/` and
`src/web/`. Chord, Durable and pi-ai are its dependencies, found from that folder as Node finds them (beside it in an
install's `node_modules`, the workspace's `packages/` in a checkout): their type declarations are each package's
`dist/` (`.d.ts`), and Chord's docs its `docs/` (`plugin-authoring.md`, `design.md`).

What changed between releases, and what to change in your plugin where one breaks it, is `pi:changelog`, `CHANGELOG.md` in
the same folder ([on GitHub](https://github.com/earendil-works/pi/blob/main/apps/roam/CHANGELOG.md)): read its "Breaking Changes" from the
version you built against up to the one you move to.

You need not look for them: an agent whose session holds Work on This device is told the folders in its prompt, and
the docs tool's list answers them as `root` (`pi__docs__tools__list({})`: `{ root, plugins, api, web, chord,
chordDocs, durable, ai }`, each a full path).

## 12. Pitfalls

- Rows you keep by a session or a person stay for good unless you remove them once that one is gone: `pi:plugins` §7,
  "Rows of a session or a person go with it".
- An owner's sign-in link is single use: open a new one for each browser.
- `pi.` and `earendil.` names are refused outside Pi Roam's shipped plugins: a copied built-in needs a name of your own.
- Page code never reads `location.pathname`, `location.href` or `document.URL`: `useRoute()` in a component,
  `currentAddress()` elsewhere (`/v1/web`; `pi:page`, "The address and links"). `pi-roam plugin check` warns about them.
- A dashed part reads `_` in tool names (step 1).
- A long name: run `npm run format` before the first `npm run check`.
