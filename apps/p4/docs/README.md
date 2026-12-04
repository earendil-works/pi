# p4: start here

p4 is one Pi per person: a server on the person's machine, one worker process per session, and everything else as
plugins, built on Chord (`packages/chord`: objects, admission, tables, lists, reload) and Durable (`packages/durable`:
the agent's runtime). A plugin runs as facets on three hosts: the server, a session's worker and the page. The things
layer (`plugins/things`) is the model every plugin shares: workspaces hold things of kinds; a grant gives a party a
tick on a thing; the World answers who may do what and serves the lists. Pages are React on Elanor, for desktop and
phone. A plugin imports p4 only through `@earendil-works/p4/v1` and its `/server`, `/worker`, `/web` and `/testing`
entries. The `p4` command is in `../README.md`. Where the design goes past what is built, `reference/target-api.md`
marks the part "(ERNDL-…, planned)".

## Reading paths

Read your path in order, in full, then the source the docs point to.

| Role | Read | Tokens |
| --- | --- | --- |
| Plugin author | README, process, names, plugins, testing; your area's doc (harness, sessions, page or apps); recipes by heading | ~TBD |
| Programmatic work (server code making workspaces, things, sessions) | README, process, names, plugins, testing; recipes by heading | ~TBD |
| Things-layer change (`plugins/things`) | README, process, names, plugins, things, testing; page for page-side work | ~TBD |
| Base change (`src/`, the API, the test harness) | README, process, names, base, plugins ("Shared rules"), testing | ~TBD |
| Reviewer | the item's path, the issue, the diff | – |

`reference/target-api.md` is read by section where a doc sends you; `reference/things-decisions.md` by item number.

## The docs

| Doc | What it holds |
| --- | --- |
| `process.md` | how an item goes from its Linear issue to main |
| `names.md` | one name per thing, in code, contracts and text |
| `plugins.md` | a plugin and its kinds: files, `defineThing`, the store, hooks, messages, the shared rules |
| `things.md` | the things layer: the store's writes, makes, the World, admission, the page host |
| `base.md` | the server, workers, runner, the command, apply and restart, the API, the test harness |
| `harness.md` | the agent in a session's worker: parts, tools, prompt, hooks, code mode, models |
| `sessions.md` | sessions and the transcript: the agent thing, entries, the composer, read marks |
| `page.md` | the web facet: holds, the first wave, lists, Elanor, history, sheets, addresses |
| `apps.md` | apps: `appView`, the frame, pieces and settings, the switcher, Super Admin |
| `testing.md` | test tiers and rules, the memory budget, performance, benches |
| `recipes.md` | task-first code, type-checked and run: one recipe per heading |

## The code

| Path | What |
| --- | --- |
| `src/` | the base; a restart changes it: `bin.ts` (the command), `server.ts`, `worker.ts`, `files.ts` (data directories), `app.ts` (facet kinds, principals), `applying.ts` (apply, restart needed), `install.ts` (releases), `web/` (the page's base) |
| `src/api/v1/` | the API: `index.ts`, `server.ts`, `worker.ts`, `web.ts`, `testing.ts`; pinned by `test/entry-points.test.ts` |
| `plugins/things/` | the things layer: `store.ts`, `make.ts`, `world.ts` (the World), `kind.ts`, `admission.ts`, `view-host.ts` (the page host); test helpers in `test/` |
| `plugins/` | `runner` (a process per session), `control` (apply), `sign-in`, `harness` (Durable with the kinds' parts), `sessions`, `transcript`, `notes` (the model kind), `tools` (coding tools), `environments` (machines), `providers` (models), `secrets`, `backup`, `layout` (pane grid), `chrome` (the frame), `host-bridge` (desktop apps), `admin` (Super Admin), `coding` (the coding app) |
| `test/` | the base's tests and harness (`topology.ts`, `support.ts`, `until.ts`, `mutate.ts`); a plugin's tests sit in its own `test/` |
| `bench/` | benches: compiled by every check, run daily on main |

`base.md` and `things.md` map files to changes.

## Chord: what to read for which question

Read the named part, never a whole doc. `design` is `packages/chord/docs/design.md`, `authoring` is
`packages/chord/docs/plugin-authoring.md`.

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
| registries | design §17 |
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
