# Pi Roam: start here

Pi Roam is one Pi per person: a server on the person's machine, one worker process per session, and everything else as
plugins, built on Chord (`packages/chord`: objects, admission, tables, lists, reload) and Durable (`packages/durable`:
the agent's runtime). A plugin runs as facets on three hosts: the server (`server.ts`), a session's worker
(`worker.ts`) and the page (`web.tsx`), and imports Pi Roam only through its API: the base's entry points and the
built-in plugins' contracts (`plugins.md` §1). A plugin is a folder of a repository, named by its `plugin.json` (its
maker `plugin("<name>")` repeats the name; the built-ins `pi.<plugin>`); a repository is one plugin or the folders its
`package.json` lists in `chord.plugins` (`plugins.md` §1, "Layouts"). The things layer
(`src/things`, in the base) is the shared model: workspaces hold things of kinds; a grant gives a party a tick on a
thing; the World answers who may do what and serves the lists. Pages are React on Elanor, for desktop and phone.

"p4" was Pi Roam's development name; the command is `pi-roam`, the package `@earendil-works/pi-roam` (in
`apps/roam`), its install pieces `pi-roam-<build>.tar.gz`, its variables `PI_ROAM_*`. "p4" stays only where it can't
change yet (wire and stored values), in code names (`PiRoamPrincipal`), and in text this rename leaves as it is: decision
logs, Linear titles, Chord's docs and CHANGELOGs.

**How we work** ([process.md](process.md)): small commits on main, seen running first in a Pi served from your own
checkout whose agent edits it ([developing.md](developing.md)). Chord and Durable change only with Mario's yes, the API
and names are his; the base, the things layer and the harness are reviewed before a push.

Read your task's row in order and in full, "Lookup" only on need. Never read whole: `target-api.md`,
`things-decisions.md`, Chord's design and decisions, Durable's spec. Paths are under `apps/roam/` unless they start with
`packages/`. Tokens are bytes / 3.5.

**Core** (every task but server code): this README to "Lookup"; `process.md`; `developing.md`; `names.md` ("The
words" on need); `plugins.md`; `testing.md`, less the task's skips; about 53k.

## Tasks

target-api, Chord and Durable are lookups for questions a doc leaves open. The area doc's "Reference code" gives the
source's line ranges, its "Don't copy" what not to copy; header history (issue keys, decision numbers) is never copied.

### A kind: a thing with a store and ticks
- **Docs:** core alone for a kind with neither view nor tools; `page.md` for its view, `harness.md` for its tools;
  about 49k, 110k with both.
- **Recipes:** "I want the smallest plugin: a counter" (the whole of a kind with a view, to copy), "I want a kind
  with a state and a method", "I want to say who may do what: ticks and their rungs", "I want to say who may make one,
  and what a make hands over", "I want to test my kind's server side"; a setting, one thing in Pi, events or a later
  change only when you need them. Its tests: `testing.md` "A kind's tests".
- **target-api:** §3, §4, §24; §5 for its view, §14 for lists. Changing stored data: the next task.
- **Source:** the model kind is Markdown documents (`pi.markdown-documents`, which took over notes):
  `plugins/markdown-documents/contract.ts` (`DocumentKind`, its text's members), `server.ts` (`thingServer` with the
  text, `Text.start` in `making`); tested in `test/server.test.ts`. A store with a table and a named query read live:
  `plugins/html-widgets/store.ts` (`WidgetsStore`), `server.ts` (`newestOf`), its plans in `test/plans.test.ts`. The
  smallest
  kind with data: `plugins/sessions/defaults.ts`. A kind with tools and no view: `plugins/tools/`. A kind with a
  Settings part and no view: `plugins/prompt/`.
- **Chord:** plugin-authoring "Values you hand to Chord", "Tables shown live", "Queries other objects read".
- **Skip:** `testing.md` "Component tests in a browser" and "UI tests" without a view; `things.md`, `base.md`, `sessions.md`,
  `apps.md`; Durable.

### Changing a table, a document or a kind's stored data
- **Docs:** core, `data.md`; about 56k.
- **Recipes:** "I want to change a kind after it shipped".
- **target-api:** §4 "Older holders", §23.
- **Source:** `packages/chord/test/examples/22-migrations.ts` (a table over two deployments); Chord's
  `src/store/table-evolve.ts`, `table-history.ts`; `src/documents/README.md`.
- **Chord:** design §10 (the bullets "Table versions", "`json(…)` columns", "Eager `rows` migrations"), §27.
- **Skip:** `testing.md` "Component tests in a browser" and "UI tests"; `things.md`, `base.md`, `page.md`, `harness.md`,
  `sessions.md`, `apps.md`; Durable.

### An interface, or a kind implementing one
- **Docs:** as for a kind.
- **Recipes:** "I want many kinds behind one contract: an interface".
- **target-api:** §7.
- **Source:** `plugins/environments/` (`contract.ts`, `contract.server.ts`, `machines.ts`); the smallest implementing
  kind: `src/api/v1/testing/test-model-provider.ts` with `src/api/v1/testing/faux-model-provider/`.
- **Chord:** plugin-authoring "Contracts and versions"; design §27. **Skip:** as for a kind.

### A workspace kind (made with fixed or starter things)
- **Docs:** core, `page.md` for its look; about 89k.
- **Recipes:** "I want a workspace kind".
- **target-api:** §8 "A workspace kind", "Things a workspace is made with", "`makes` and `make`".
- **Source:** `plugins/coding/contract.ts`, `project.ts`; `plugins/sessions/session.ts`; a starter thing:
  `test/things/kinds.ts` (`Badge`'s "Starter").
- **Skip:** `things.md`, `base.md`; Durable.

### The agent: a kind's tools, a harness part, prompt sections, hooks
- **Docs:** core, `harness.md`; about 70k.
- **Recipes:** "I want to give agents tools" (start here), "I want an agent tool for my kind", "I want to put text in
  the agent's prompt", "I want to test an agent tool"; for hooks "I want a gate on my kind's tool", "I want a person
  to approve an agent's tool call". No kind yet: copy `docs/recipes/rc-dice/` (tools alone) or
  `docs/recipes/rc-tally/` (tools over a kind).
- **target-api:** §6 with "Code mode", only to look up what `harness.md` leaves open.
- **Source:** a set of tools: `plugins/docs/worker.ts`; one over a kind's things:
  `plugins/markdown-documents/worker.ts`; a settings kind's own tools: `plugins/sessions/tools.ts`; a shaping part:
  `plugins/tools/worker.ts` (and its acting tools, `agent-tools.ts`); a prompt section alone:
  `plugins/prompt/worker.ts`; files read through the request's environment: `plugins/prompt/project-context.ts`;
  `plugins/harness/compose.ts`, `again-when.ts`, `installed-tool.ts` (`harness.md` "Reference code").
- **Durable:** only past what `harness.md` covers: README "Tools", "Hooks", "System Prompt", "Code Mode"; spec §7, §12.
- **Skip:** `testing.md` "Component tests in a browser" and "UI tests"; `page.md`, `apps.md`, `things.md`, `base.md`.

### Sessions and the transcript
- **Docs:** core, `sessions.md` (page work: its "The transcript", "Read marks", "Footguns"); `harness.md` for worker
  or harness work, `page.md` for page work; about 75k; `harness.md` adds 21k, `page.md` 38k.
- **Recipes:** "I want to make a session and send it an input", "I want to read a session's transcript", "I want a
  mark that only rises (a read-at)"; for a part of the chat drawn by a plugin "I want to show who is speaking, or
  something else, above each run of the agent", "I want something under a message: a link to it, what it cost", "I want the
  agent's steps shown in the chat, not only one line".
- **target-api:** §9.
- **Source:** `plugins/sessions/agent-thing.ts`, `store.ts` (the report fence), `start-pass.ts`, `facts.ts`,
  `agent-conversation.ts`; `plugins/transcript/rows.ts`, `live-store.ts`; on the page `session-view.tsx`,
  `mark-read.ts`, `shown.ts`, `test/session-view.test.ts` (`sessions.md` "Reference code").
- **Durable:** for worker work: README "Watching a Conversation", "Busy Conversations", "Abort and Subagents"; spec §9.
- **Skip:** `things.md`, `apps.md`, `base.md`.

### A view or other page UI
- **Docs:** core, `page.md`; about 89k.
- **Recipes:** "I want a view for my kind, and its piece of the address", "I want it right on a phone and a desktop",
  "I want a control in the window's title bar", "I want a sheet that Back closes", "I want the
  built-in Settings and Share", "I want texts in the reader's language", "I want to test my page components".
- **target-api:** §5, §18; §21 "The address", "Back, reload, links" for addresses and sheets.
- **Source:** `plugins/markdown-documents/document-view.tsx`, `src/things/thing-page.ts`, `src/api/v1/web/held.ts`,
  `src/things/lists-page.ts`, `plugins/coding/rail-sections.tsx` (a list) (`page.md` "Reference code").
- **Chord:** `packages/chord/docs/shared-holds/design.md`; `packages/chord/src/react/`.
- **Skip:** `things.md`, `base.md`, `harness.md`; Durable.

### An app
- **Docs:** core, `page.md`, `apps.md`; about 108k.
- **Recipes:** "I want an app" (the template), "I want my app's sidebar to stay loaded", "I want a control in the
  window's title bar"; "I want a settings screen per
  level in my app", "I want my app on Home: a tile", "I want an app for home", "I want my plugin to be an app on a phone, beside Pi" or "I want a header item or a side pane in a session" only when you
  build that; for the coding app's extension points "I want my plugin's settings on a place's Settings face", "I want my
  workspace kind's rows to look different in the rail", "I want a menu item on the coding rail's rows", "I want my item in
  a tab's menu", "I want my own group in the coding rail".
- **target-api:** §20 up to "Sessions in lists", "The view" and "The settings sheet"; §21 "Views and apps", "An app
  that can't show a place", "Which app or view draws", "The address", "Back, reload, links".
- **Source:** `plugins/coding/web.tsx` (global, its own registries), `coding-app.tsx`, `app-frame.tsx`,
  `app-route.ts`, `rail-model.ts`, `settings-route.tsx` (`apps.md` "Reference code").
- **Skip:** `things.md`, `base.md`, `harness.md`; Durable.

### A plugin in its own repository (outside Pi Roam's checkout, shared on npm)
- **Docs:** `writing-plugins.md` (about 5.5k), then the row above for what the plugin does; core where it sends you. One
  that requires another plugin or is used by others: `plugins.md` §1 "What an install brings along" and §6.
- **Recipes:** "I want the smallest plugin: a counter" (the starter `pi-roam plugin new` writes, renamed);
  "I want my plugin to bring the plugins it needs"; after its first release "I want to change a
  contract other plugins use" and "I want to change a kind after it shipped".
- **Source:** `docs/recipes/rc-counter/`; `config/` (the tsconfig and Biome bases); `src/api/v1/testing-register.ts`
  (the tests' hook); `examples/hello` (the scaffold's output, `npm run examples:write`).
- **Skip:** `things.md`, `base.md`, `sessions.md`; Durable.

### Server code that makes workspaces, things, people and sessions
- **Docs:** this README to "Lookup", `process.md`, `developing.md`, `names.md`; `plugins.md` §1; `testing.md`
  "Which test", "Commands", "What runs where: the tiers", "The rules"; about 34k plus the recipes.
- **Recipes:** "I want to make a workspace and things in it from server code", "I want to give a person a role, invite,
  and remove them", "I want a role on one thing", "I want to make a session and send it an input", "I want to test
  against a real server, with a model".
- **target-api:** only to look up a call: §8 "`makes` and `make`", §10, §11, §9.
- **Source:** `makeThing`, `makeWorkspace`: `src/things/things-object.ts` (re-exported by
  `/v1/server`); a once-per-Pi seed: `plugins/coding/starter.ts`; tests: `testServer` in `src/api/v1/testing.ts`.
- **Skip:** the rest of `plugins.md` and `testing.md`; `things.md`, `base.md`, `page.md`, `apps.md`; Durable.

### Understanding or debugging the things layer
- **Docs:** core, `things.md`; `page.md` for the page side; about 64k, 102k with `page.md`.
- **target-api:** the section of the part in question: §3, §7, §8, §10, §11, §14, §22.
- **Source:** `things.md` maps each part to its files: start at the write path in `src/things/store.ts`, then
  `checks.ts`, `access-rules.ts`, `world.ts`.
- **Chord:** design §10 "Cached tables"; plugin-authoring "Tables in memory: cached tables"; design §11 "Lists".
- **Skip:** `harness.md`, `sessions.md`, `apps.md`; Durable.

### Understanding or debugging the base (`src/`, the API, the runner, the test harness)
- **Docs:** core, `base.md`; about 76k.
- **target-api:** §2 (entry points), §19 (registries).
- **Source:** `base.md` maps each part to its files: start at `src/server.ts`, `src/worker.ts`, `src/app.ts`,
  `src/api/v1/`, `plugins/runner/`.
- **Chord:** design §3 (hosts, links, routes), §6 "Admission", §16, §17, §21, §23.
- **Skip:** `things.md`, `page.md`, `apps.md`, `sessions.md`.

### Performance work: measuring, profiling, cutting cost
- **Docs:** core, `performance.md`; `page.md` for the page's cost, `things.md` for the World's; about 57k.
- **Source:** `bench/skeleton.ts`, `bench/support/result.ts`, `bench/support/memory.ts`, `bench/compare/`; counted work
  in `test/things/admission.test.ts`; the page's waves in `test/open-request-waves.test.ts`
  (`performance.md` "Reference code").
- **Chord:** design §29, §30; `src/remote/provider.ts` (the flow window).
- **Skip:** `apps.md`, `sessions.md`; Durable.

### Reviewing a change
The task's path above, `process.md` "Review", the diff and its commit messages; the area doc's "Don't copy" list.

## Lookup

### The docs

| Doc | Tokens | What it holds |
| --- | --- | --- |
| `README.md` (to "Lookup"), `process.md`, `names.md` | 19k | the map; how we work; one name per thing |
| `developing.md` | 4.5k | a Pi from your checkout that its own agent changes: setup, apply, restart, a broken base |
| `plugins.md` | 22k | plugins and kinds; the shared rules |
| `data.md` | 6.8k | changing stored data: versions, migrations, the test that opens the old store |
| `testing.md` | 12k | tests |
| `performance.md` | 5.6k | benches, profiles, counters, the worker budget, cost rules |
| `../CHANGELOG.md` | 4.7k | what each release changed, and what breaks for plugins; every change people or authors notice adds its entry ([process.md](process.md), "What plugins use") |
| `install.md` | 7.9k | installing Pi Roam from a terminal (planned): the pieces on dl, the manifest, the install folder |
| `things.md` | 12k | the things layer |
| `base.md` | 24k | server, workers, runner, command, apply, the API, the test harness |
| `harness.md` | 21k | the agent's worker side |
| `sessions.md` | 24k | sessions and the transcript |
| `page.md` | 38k | the web facet; Elanor and Max's specs ("The look") |
| `apps.md` | 18k | apps, the frame, settings, switching apps |
| `ui-extension-points.md` | 5.9k | every page-side token a plugin replaces, registry it adds to and hook it reads, by area, with recipes |
| `recipes.md` | 79k | task-first checked code, by heading |
| `writing-plugins.md` | 5.5k | a plugin in its own repository: make, check, test, configure, share |
| `target-api.md` | 350k | the decided design, by section; "(ERNDL-…, planned)" marks the unbuilt |
| `things-decisions.md` | 106k | why the things layer is as it is, by item number |
| `radius-sharing.md` | 9.0k | sharing a Pi through Radius: links at its Radius address, Radius accounts, the access report |
| `pi-roam.md` | 1.5k | what Pi and Pi Roam are, for agents in every Pi: the overview the docs tools start with |

**Docs agents read.** A Pi's agents read the shipped docs through the docs plugin's tools as `pi:<topic>` (the list is
`SHIPPED_DOCS` in `src/shipped-docs.ts`): `pi-roam.md`, `writing-plugins.md`, `plugins.md`, `recipes.md` (with `recipes/`), `names.md`,
`testing.md`, `data.md`, `harness.md`, `page.md`, `apps.md`, `ui-extension-points.md`, `../CHANGELOG.md` (`pi:changelog`), and by section `things.md`,
`sessions.md`, `target-api.md`. They ship in Pi Roam's package and must stand alone: a link between them names another shipped doc
(`[plugins.md](plugins.md)`, read as `pi:plugins`) or a recipe's file; a link to any other doc of this folder is its
repository address (`https://github.com/earendil-works/pi/blob/main/apps/roam/docs/process.md`).
`test/shipped-docs.test.ts` holds both on the packed files.

### The code

| Path | What |
| --- | --- |
| `src/` | the base (a restart changes it): `bin.ts` (the command), `server.ts`, `worker.ts`, `app.ts`, `web/` |
| `src/api/v1/` | the API plugins import |
| `plugins/` | the built-in plugins, one repository (`plugins/package.json`: `"chord": { "plugins": ["*"] }`, no `package.json` per plugin), one line each in `../README.md`; `markdown-documents` is the model kind (it took over notes) |
| `test/`, `bench/` | the base's tests, its harness, benches; a plugin's tests are in its `test/` |

### Chord: what to read for which question

`design`: `packages/chord/docs/design.md`; `authoring`: `packages/chord/docs/plugin-authoring.md`.

| Question | Read |
| --- | --- |
| objects, references, admission, `ctx` | design §5–8; authoring "Who may do what: admission" |
| values handed to Chord | authoring "Values you hand to Chord" |
| tables, cached tables, `tx.check` | design §10 with "Cached tables"; authoring "Tables in memory: cached tables"; `src/store/` |
| queries, lists | design §11 "Live queries", "Named queries", "Lists"; authoring "Tables shown live", "Queries other objects read", "Rows kept in memory" |
| followed members, events | design §11 "Followed members and demand", "Events"; `docs/events/spec.md` |
| holds | `docs/shared-holds/design.md`; `src/react/` |
| documents and migrations | design §9; `src/documents/README.md` |
| derives, natives, routines, jobs | design §12–15 |
| registries, the facet | design §16–17 |
| plugin layout: repositories, Chord's names of plugins, dependencies, what a plugin may import | design §21 "Loading plugins and the reload loop", "The plugin model"; authoring "Layout", "What a plugin may import" |
| reload | design §21; authoring "Reloads" |
| HTTP, workers | design §23; `docs/http-workers/book.md` |
| messages | authoring "Messages" |
| versions | design §27; authoring "Contracts and versions" |
| telemetry, cost model | design §29–30 |
| why Chord does X | `docs/decisions.md`, searched by title |

### Durable: what to read for which question

`spec`: `packages/durable/docs/spec.md`; `README`: `packages/durable/README.md`.

| Question | Read |
| --- | --- |
| terms, records, tasks, submissions | spec §1–2, §5–6 |
| extensions, tools, hooks, system prompt | README "Extensions", "Tools", "Hooks", "System Prompt"; spec §7 |
| code mode | README "Code Mode"; `src/codemode/` |
| settings, environment, reload, watching, busy, abort, subagents, child tasks, compaction, reset, handoff | README, those sections |
| documents with Chord | spec §9 |
| footguns | spec §12, before touching the harness |
