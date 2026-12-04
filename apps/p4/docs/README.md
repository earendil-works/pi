# p4: start here

p4 is one Pi per person: a server on the person's machine, one worker process per session, and everything else as
plugins, built on Chord (`packages/chord`: objects, admission, tables, lists, reload) and Durable (`packages/durable`:
the agent's runtime). A plugin runs as facets on three hosts: the server (`server.ts`), a session's worker
(`worker.ts`) and the page (`web.tsx`). The things layer (`plugins/things`) is the model every plugin shares:
workspaces hold things of kinds; a grant gives a party a tick on a thing; the World answers who may do what and serves
the lists. Pages are React on Elanor, for desktop and phone. A plugin imports p4 only through `@earendil-works/p4/v1`
and its `/server`, `/worker`, `/web` and `/testing` entries. The `p4` command is in `../README.md`.

**Frozen layers.** The API, Chord, Durable, the base, the things layer, host registries and runtimes are frozen: the
team builds plugins, harness parts, pages and apps on them. A change to a frozen layer is a question for Mario first
(`process.md`).

This file is a map. Find your task below, read what it lists in order and in full, and nothing else until the work
needs it. Paths are under `apps/p4/` unless they start with `packages/`.

## The docs

| Doc | Tokens | What it holds |
| --- | --- | --- |
| `README.md`, `process.md`, `names.md` | 6.0k | this map; how an item goes from its Linear issue to main; one name per thing |
| `plugins.md` | 5.0k | a plugin and its kinds: files, `defineThing`, the store, hooks, messages, the shared rules |
| `testing.md` | 5.2k | test tiers and rules, the memory budget, performance, benches |
| `things.md` | 4.4k | the things layer: the store's writes, makes, the World, admission, the page host |
| `base.md` | 4.3k | the server, workers, runner, the command, apply and restart, the API, the test harness |
| `harness.md` | 4.2k | the agent in a session's worker: parts, tools, prompt, hooks, code mode, models |
| `sessions.md` | 4.3k | sessions and the transcript: the agent thing, entries, the composer, read marks |
| `page.md` | 4.6k | the web facet: holds, the first wave, lists, history, sheets, addresses; Elanor and Max's design specs ("The look") |
| `apps.md` | 3.4k | apps: `appView`, the frame, pieces and settings, the switcher, Super Admin |
| `recipes.md` | 25k | task-first code, type-checked and run; read only the headings of your steps |
| `reference/target-api.md` | 94k | the decided design; read only the sections named below. "(ERNDL-…, planned)" marks what is not built yet |
| `reference/things-decisions.md` | 52k | why the things layer is as it is; read an item by number when a doc cites it |

**Core** (every task): `README.md`, `process.md`, `names.md`, `plugins.md`, `testing.md`, about 16k.

## Tasks

Each task: the docs after the core (with the total), the target-api sections, the source to read as the model, the
Chord and Durable parts, and what to skip. Source ranges are judged good code; an area doc's "Don't copy" list names
what is not.

### A kind: a thing with a store, ticks, a view and tools
- **Docs:** core, `page.md` (its view), `harness.md` (its tools); about 25k.
- **target-api:** §3, §4, §24; §14 for lists; §23 for stored data.
- **Source:** `plugins/notes/` whole (the model plugin): `contract.ts:60-97`, `store.ts:34-145`,
  `server.ts:31-163`, `worker.ts:27-134`, `notes-view.tsx:24-151`, `notes-settings.tsx`, `messages.ts`, `test/`. The
  smallest kind with data: `plugins/sessions/defaults.ts:47-89`. A kind with tools and no view: `plugins/tools/`.
- **Chord:** plugin-authoring "Values you hand to Chord", "Tables shown live", "Queries other objects read".
- **Skip:** `things.md`, `base.md`, `sessions.md`, `apps.md`; Durable.

### An interface, or a kind implementing one
- **Docs:** as for a kind; about 25k.
- **target-api:** §7.
- **Source:** `plugins/environments/` (`contract.ts`, `contract.server.ts`, `machines.ts`); the smallest implementing
  kind: `src/api/v1/test-model-provider.ts` with `src/api/v1/faux-model-provider/`.
- **Chord:** plugin-authoring "Contracts and versions"; design §27.
- **Skip:** as for a kind.

### A workspace kind (made with fixed or starter things)
- **Docs:** core, `page.md` for its look; about 21k.
- **target-api:** §8 "A workspace kind", "Things a workspace is made with", "`makes` and `make`".
- **Source:** `plugins/coding/contract.ts:17-49`, `plugins/coding/coding-kind.ts:11-17`,
  `plugins/coding/project.ts:30-66`, `plugins/sessions/session.ts:15-42`.
- **Skip:** `things.md`, `base.md`; Durable.

### A harness part: tools, prompt sections, hooks
- **Docs:** core, `harness.md`; about 20k.
- **target-api:** §6 with "Code mode".
- **Source:** `plugins/notes/worker.ts:27-134`, `plugins/tools/worker.ts`, `plugins/harness/compose.ts:12-65`,
  `plugins/harness/again-when.ts:12-37`, `plugins/harness/installed-tool.ts:22-41`.
- **Durable:** README "Tools", "Hooks", "System Prompt", "Code Mode"; spec §7; spec §12 (footguns) once.
- **Skip:** `page.md`, `apps.md`, `things.md`, `base.md`.

### Sessions and the transcript
- **Docs:** core, `sessions.md`, `harness.md`; `page.md` for page work; about 25k, 29k with `page.md`.
- **target-api:** §9.
- **Source:** `plugins/sessions/agent-thing.ts:16-46`, `store.ts:66-418` (the report fence), `start-pass.ts:48-116`,
  `facts.ts:83-161`; `plugins/transcript/contract.ts:76-93`, `worker.ts:34-109`, `rows.ts`, `live-store.ts:66-146`.
- **Durable:** README "Watching a Conversation", "Busy Conversations", "Abort and Subagents"; spec §9.
- **Skip:** `things.md`, `apps.md`, `base.md`.

### A view or other page UI
- **Docs:** core, `page.md`; about 21k.
- **target-api:** §5, §18; §21 "The address", "Back, reload, links" for addresses and sheets.
- **Source:** `plugins/notes/notes-view.tsx:24-151`, `plugins/things/thing-page.ts:151-350`,
  `src/api/v1/held.ts:46-96`, `plugins/things/lists-page.ts`, `plugins/things/contract.web.ts:214-258` (`useAction`,
  `useMakeIn`), `plugins/coding/rail-level.tsx:26-73` (a list).
- **Chord:** `packages/chord/docs/shared-holds/design.md`; `packages/chord/src/react/`.
- **Skip:** `things.md`, `base.md`, `harness.md`; Durable.

### An app
- **Docs:** core, `page.md`, `apps.md`; about 24k.
- **target-api:** §20, §21.
- **Source:** `plugins/admin/web.tsx:11-20` (global), `plugins/coding/web.tsx:16-30` (anchored),
  `plugins/coding/coding-app.tsx:36-80`, `app-frame.tsx:21-94`, `app-route.ts`, `settings-screen.tsx:50-131`;
  `plugins/admin/admin-route.ts:20-103`.
- **Skip:** `things.md`, `base.md`, `harness.md`; Durable.

### Server code that makes workspaces, things, people and sessions
- **Docs:** core, `recipes.md` by heading; about 16k plus the recipes you need.
- **target-api:** §8 "`makes` and `make`", §10, §11, §9 for sessions.
- **Source:** `makeThing`, `makeWorkspace` in `src/api/v1/server.ts`; a once-per-Pi seed:
  `plugins/coding/starter.ts:34-85`; tests: `testServer` in `src/api/v1/testing.ts:257-444`.
- **Skip:** `things.md`, `base.md`, `page.md`, `apps.md`; Durable.

### Understanding or debugging the things layer
- **Docs:** core, `things.md`; `page.md` for the page side; about 20k, 25k with `page.md`.
- **target-api:** the section of the part in question: §3, §7, §8, §10, §11, §14, §22.
- **Source:** `things.md` maps each part to its files. Start at the write path `plugins/things/store.ts:293-346`, then
  `checks.ts`, `access-rules.ts`, `world.ts`; test helpers `test/kind-server.ts`, `test/plans.ts`, `test/page-world.ts`.
- **Chord:** design §10 "Cached tables"; plugin-authoring "Tables in memory: cached tables"; design §11 "Lists".
- **Skip:** `harness.md`, `sessions.md`, `apps.md`; Durable.

### Understanding or debugging the base (`src/`, the API, the runner, the test harness)
- **Docs:** core, `base.md`; about 20k.
- **target-api:** §2 (entry points), §19 (registries).
- **Source:** `base.md` maps each part to its files. Start at `src/server.ts:276-626`, `src/worker.ts`, `src/app.ts`,
  `src/api/v1/{index,server,worker,web,testing}.ts` (pinned by `test/entry-points.test.ts`), `test/until.ts`,
  `plugins/runner/`.
- **Chord:** design §3 (hosts, links, routes), §6 "Admission", §16, §17, §21, §23.
- **Skip:** `things.md`, `page.md`, `apps.md`, `sessions.md`.

### Reviewing an item
The task's path above, `process.md` "Review", the issue, the diff; the area doc's "Don't copy" list.

## Always skip
Whole reads of `reference/target-api.md`, `reference/things-decisions.md`, Chord's `design.md` and `decisions.md`,
and Durable's spec; p2's code (inspiration only, never copied).

## The code

| Path | What |
| --- | --- |
| `src/` | the base; a restart changes it: `bin.ts` (the command), `server.ts`, `worker.ts`, `files.ts`, `app.ts` (facet kinds, principals), `applying.ts` (apply, restart needed), `install.ts`, `web/` |
| `src/api/v1/` | the API plugins import |
| `plugins/` | `things` (the things layer), `runner`, `control` (apply), `sign-in`, `harness`, `sessions`, `transcript`, `notes` (the model kind), `tools` (coding tools), `environments` (machines), `providers` (models), `secrets`, `backup`, `layout` (pane grid), `chrome` (the frame), `host-bridge` (desktop apps), `admin` (Super Admin), `coding` (the coding app) |
| `test/` | the base's tests and harness; a plugin's tests sit in its own `test/` |
| `bench/` | benches: compiled by every check, run daily on main |

## Chord: what to read for which question

`design` is `packages/chord/docs/design.md`, `authoring` is `packages/chord/docs/plugin-authoring.md`.

| Question | Read |
| --- | --- |
| objects, references, admission, `ctx` | design §5–8; authoring "Who may do what: admission" |
| values handed to Chord | authoring "Values you hand to Chord" |
| tables, storage | design §10; `src/store/` |
| cached tables, `tx.check` | design §10 "Cached tables"; authoring "Tables in memory: cached tables" |
| live and named queries, lists | design §11 "Live queries", "Named queries", "Lists"; authoring "Tables shown live", "Queries other objects read", "Rows kept in memory"; `src/lists.ts` |
| followed members, events | design §11 "Followed members and demand", "Events"; `docs/events/spec.md` |
| holds | `docs/shared-holds/design.md`; `src/react/` |
| documents and migrations | design §9; `src/documents/README.md` |
| derives, natives, routines, jobs | design §12–15 |
| registries, the facet | design §16–17 |
| reload | design §21; authoring "Reloads" |
| HTTP, workers | design §23; `docs/http-workers/book.md` |
| messages | authoring "Messages" |
| versions | design §27; authoring "Contracts and versions" |
| telemetry, cost model | design §29–30 |
| why Chord does X | `docs/decisions.md`, searched by title |

## Durable: what to read for which question

`spec` is `packages/durable/docs/spec.md`, `README` is `packages/durable/README.md`.

| Question | Read |
| --- | --- |
| terms, records, tasks, submissions | spec §1–2, §5–6 |
| extensions, tools, hooks, system prompt | README "Extensions", "Tools", "Hooks", "System Prompt"; spec §7 |
| code mode | README "Code Mode"; `src/codemode/` |
| settings, environment, reload | README, those sections |
| watching, busy, abort, subagents, child tasks | README, those sections |
| compaction, reset, handoff | README, those sections |
| documents with Chord | spec §9 |
| footguns | spec §12, before touching the harness |

## Rules for this folder
- Docs change with the code; a doc found wrong is fixed in the commit that shows it.
- A decision that changes the target goes into `reference/target-api.md` when it is taken, marked
  "(ERNDL-NNNN, planned)"; the item's code removes the mark. `reference/things-decisions.md` is a frozen record.
