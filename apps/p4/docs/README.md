# p4: start here

p4 is one Pi per person: a server on the person's machine, one worker process per session, and everything else as
plugins, built on Chord (`packages/chord`: objects, admission, tables, lists, reload) and Durable (`packages/durable`:
the agent's runtime). A plugin runs as facets on three hosts: the server (`server.ts`), a session's worker
(`worker.ts`) and the page (`web.tsx`), and imports p4 only through its API (`plugins.md` §1). The things layer
(`plugins/things`) is the shared model: workspaces hold things of kinds; a grant gives a party a tick on a thing; the
World answers who may do what and serves the lists. Pages are React on Elanor, for desktop and phone.

**Frozen layers.** The API, Chord, Durable, the base, the things layer, host registries and runtimes are frozen; a
change there is a question for Mario first (`process.md`, "Build").

This file is a map: find your task, read what it lists in order and in full, the rest only when the work needs it.
"Lookup" at the end is read on need. Never read whole: `target-api.md`, `things-decisions.md`, Chord's design and
decisions, Durable's spec; p2's code is never copied. Paths are under `apps/p4/` unless they start with `packages/`.
Tokens are bytes / 3.5.

## The docs

| Doc | Tokens | What it holds |
| --- | --- | --- |
| `README.md` (to "Lookup"), `process.md`, `names.md` | 6.5k | this map; how an item goes from its Linear issue to main; one name per thing |
| `plugins.md` | 5.9k | a plugin and its kinds, the store, hooks, messages; the shared rules |
| `testing.md` | 6.4k | test tiers and rules, a kind's tests, UI tests; "Performance and benches" (1.0k of it) only for performance work |
| `things.md` | 4.9k | the things layer: writes, makes, the World, admission, the page host |
| `base.md` | 5.2k | server, workers, runner, command, apply and restart, the API, the test harness |
| `harness.md` | 4.9k | the agent's worker side: parts, tools, prompt, hooks, code mode, models |
| `sessions.md` | 5.0k | sessions and the transcript: the agent thing, entries, composer, read marks |
| `page.md` | 5.6k | the web facet: holds, first wave, lists, history, sheets, addresses; Elanor and Max's specs ("The look") |
| `apps.md` | 4.1k | apps: `appView`, the frame, pieces, settings, the switcher, Super Admin |
| `recipes.md` | 29k | task-first code, type-checked and run; read only the headings named |
| `target-api.md` | 118k | the decided design, by named section only; "(ERNDL-…, planned)" marks the unbuilt |
| `things-decisions.md` | 63k | why the things layer is as it is; by cited item number only |

**Core** (every task but server code): this README to "Lookup", `process.md`, `names.md`, `plugins.md`, and
`testing.md` up to "Performance and benches"; about 18k.

## Tasks

Each task names its docs (with the total), recipes, target-api sections, model source, Chord and Durable parts, and
what to skip. Read the docs; look up target-api, Chord and Durable only where a doc leaves a question open. The area
doc's "Reference code" gives the source's line ranges, its "Don't copy" what not to copy; header history (issue keys,
decision numbers) is never copied.

### A kind: a thing with a store and ticks
- **Docs:** core alone for a kind with neither view nor tools; `page.md` for its view, `harness.md` for its tools;
  about 18k, 28k with both.
- **Recipes:** "Kinds" (its first seven); "I want to test my kind's server side". Its tests: `testing.md` "A kind's
  tests".
- **target-api:** §3, §4, §24; §14 for lists; §23 for stored data.
- **Source:** `plugins/notes/` whole, the model plugin (`plugins.md` §10): its server side is `contract.ts`,
  `store.ts`, `server.ts`, tested in `test/server.test.ts`, its plans checked in `plugins/things/test/plans.test.ts`.
  The smallest kind with data: `plugins/sessions/defaults.ts`. A kind with tools and no view: `plugins/tools/`.
- **Chord:** plugin-authoring "Values you hand to Chord", "Tables shown live", "Queries other objects read".
- **Skip:** `testing.md` "UI tests" without a view; `things.md`, `base.md`, `sessions.md`, `apps.md`; Durable.

### An interface, or a kind implementing one
- **Docs:** as for a kind.
- **Recipes:** "I want many kinds behind one contract: an interface".
- **target-api:** §7.
- **Source:** `plugins/environments/` (`contract.ts`, `contract.server.ts`, `machines.ts`); the smallest implementing
  kind: `src/api/v1/test-model-provider.ts` with `src/api/v1/faux-model-provider/`.
- **Chord:** plugin-authoring "Contracts and versions"; design §27. **Skip:** as for a kind.

### A workspace kind (made with fixed or starter things)
- **Docs:** core, `page.md` for its look; about 23k.
- **Recipes:** "I want a workspace kind".
- **target-api:** §8 "A workspace kind", "Things a workspace is made with", "`makes` and `make`".
- **Source:** `plugins/coding/contract.ts`, `coding-kind.ts`, `project.ts`; `plugins/sessions/session.ts`.
- **Skip:** `things.md`, `base.md`; Durable.

### A harness part: tools, prompt sections, hooks
- **Docs:** core, `harness.md`; about 23k.
- **Recipes:** "The agent" (all three); "I want to test an agent tool".
- **target-api:** §6 with "Code mode", only to look up what `harness.md` leaves open.
- **Source:** `plugins/notes/worker.ts`, `plugins/tools/worker.ts`; `plugins/harness/compose.ts`, `again-when.ts`,
  `installed-tool.ts` (`harness.md` "Reference code").
- **Durable:** only past what `harness.md` covers: README "Tools", "Hooks", "System Prompt", "Code Mode"; spec §7, §12.
- **Skip:** `testing.md` "UI tests"; `page.md`, `apps.md`, `things.md`, `base.md`.

### Sessions and the transcript
- **Docs:** core, `sessions.md`; `harness.md` for worker or harness work, `page.md` for page
  work; about 23k; `harness.md` adds 4.9k, `page.md` 5.6k.
- **Recipes:** "I want to make a session and send it an input", "I want to read a session's transcript", "I want a
  mark that only rises (a read-at)".
- **target-api:** §9.
- **Source:** `plugins/sessions/agent-thing.ts`, `store.ts` (the report fence), `start-pass.ts`, `facts.ts`;
  `plugins/transcript/contract.ts`, `worker.ts`, `rows.ts`, `live-store.ts`; on the page `session-view.tsx`,
  `mark-read.ts`, `shown.ts`, `test/session-view.test.ts` (`sessions.md` "Reference code").
- **Durable:** for worker work: README "Watching a Conversation", "Busy Conversations", "Abort and Subagents"; spec §9.
- **Skip:** `things.md`, `apps.md`, `base.md`.

### A view or other page UI
- **Docs:** core, `page.md`; about 23k.
- **Recipes:** "The page", from "I want a view for my kind" to "I want texts in the reader's language".
- **target-api:** §5, §18; §21 "The address", "Back, reload, links" for addresses and sheets.
- **Source:** `plugins/notes/notes-view.tsx`, `plugins/things/thing-page.ts`, `src/api/v1/held.ts`,
  `plugins/things/lists-page.ts`, `plugins/coding/rail-level.tsx` (a list) (`page.md` "Reference code").
- **Chord:** `packages/chord/docs/shared-holds/design.md`; `packages/chord/src/react/`.
- **Skip:** `things.md`, `base.md`, `harness.md`; Durable.

### An app
- **Docs:** core, `page.md`, `apps.md`; about 27k.
- **Recipes:** "I want an app" (the template) and the three after it; "I want a global app (home)".
- **target-api:** §20 up to "Sessions in lists", and "The view"; §21 "Views and apps", "Which app or view draws", "The
  address", "Back, reload, links".
- **Source:** `plugins/admin/web.tsx` (global) and `admin-route.ts`; `plugins/coding/web.tsx` (anchored),
  `coding-app.tsx`, `app-frame.tsx`, `app-route.ts`, `settings-screen.tsx` (`apps.md` "Reference code").
- **Skip:** `things.md`, `base.md`, `harness.md`; Durable.

### Server code that makes workspaces, things, people and sessions
- **Docs:** this README to "Lookup", `process.md`, `names.md`; `plugins.md` §1 and §7; `testing.md` "What runs where:
  the tiers", "Helpers", "The rules", "A kind's tests"; about 14k plus the recipes.
- **Recipes:** "I want to make a workspace and things in it from server code", "I want to put a person in, invite,
  and take out", "I want to give or withhold a tick", "I want to make a session and send it an input", "I want to test
  against a real server, with a model".
- **target-api:** only to look up a call: §8 "`makes` and `make`", §10, §11, §9.
- **Source:** `makeThing`, `makeWorkspace`: `plugins/things/things-object.ts:46-66` (re-exported by
  `/v1/server`); a once-per-Pi seed: `plugins/coding/starter.ts`; tests: `testServer` in `src/api/v1/testing.ts`.
- **Skip:** the rest of `plugins.md` and `testing.md`; `things.md`, `base.md`, `page.md`, `apps.md`; Durable.

### Understanding or debugging the things layer
- **Docs:** core, `things.md`; `page.md` for the page side; about 23k, 28k with `page.md`.
- **target-api:** the section of the part in question: §3, §7, §8, §10, §11, §14, §22.
- **Source:** `things.md` maps each part to its files: start at the write path in `plugins/things/store.ts`, then
  `checks.ts`, `access-rules.ts`, `world.ts`.
- **Chord:** design §10 "Cached tables"; plugin-authoring "Tables in memory: cached tables"; design §11 "Lists".
- **Skip:** `harness.md`, `sessions.md`, `apps.md`; Durable.

### Understanding or debugging the base (`src/`, the API, the runner, the test harness)
- **Docs:** core, `base.md`; about 23k.
- **target-api:** §2 (entry points), §19 (registries).
- **Source:** `base.md` maps each part to its files: start at `src/server.ts`, `src/worker.ts`, `src/app.ts`,
  `src/api/v1/`, `plugins/runner/`.
- **Chord:** design §3 (hosts, links, routes), §6 "Admission", §16, §17, §21, §23.
- **Skip:** `things.md`, `page.md`, `apps.md`, `sessions.md`.

### Reviewing an item
The task's path above, `process.md` "Review", the issue, the diff; the area doc's "Don't copy" list.

## Lookup

### The code

| Path | What |
| --- | --- |
| `src/` | the base (a restart changes it): `bin.ts` (the command), `server.ts`, `worker.ts`, `app.ts`, `web/` |
| `src/api/v1/` | the API plugins import |
| `plugins/` | `things`, `runner`, `control`, `sign-in`, `harness`, `sessions`, `transcript`, `notes` (the model kind), `tools`, `environments` (machines), `providers` (models), `secrets`, `backup`, `layout`, `chrome`, `host-bridge`, `admin` (Super Admin), `coding` (the coding app), `home` (the home app); one line each in `../README.md` |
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
