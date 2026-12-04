# p4: start here

p4 is one Pi per person: a server on the person's machine, one worker process per session, and everything else as
plugins, built on Chord (`packages/chord`) and Durable (`packages/durable`). It is the target API built clean beside p3,
in `apps/p4/` on main ([ERNDL-702 Area: Services](https://linear.app/earendil/issue/ERNDL-702)): today
its base (the server, the session workers, the `p4` command, the API plugins import) with the runner and control
plugins, the things layer (with the page's components, its page host and the view order), the notes kind, the coding
tools (`tools`), the machines (`environments`), sign-in, the harness, the transcript (`transcript`), the pane grid
(`layout`), the page's chrome and the host bridge (the page's side of the channel to the apps and the Radius shell that
show it); the other built-in kinds and the apps come with their own items, each a Linear issue with its full design.
This folder holds the target API, its decisions, its tutorial and the guides an agent needs while building. p3's
history (its decisions, slice briefs and older designs) stays in `apps/p3/docs/`.

## What to read

- **Builders** read, in full: `target-api.md`, `things-decisions.md`, the guides below, the tutorial chapters their
  issue names, and their issue.
- **Reviewers** read the same and review the work against all of them.
- **p3 as reference.** p4's one kind plugin so far is notes, so where a guide shows how a kind is built
  (`kind-pattern.md`, the kind sections of `testing.md` and `performance.md`, the examples below) it points at p3's code
  under `apps/p3/`, its names and its old API (`kind.ts`, `serveThing`, settings, `ThingParts`, `Views`). Copy the
  shape, never the API: `target-api.md` wins wherever a guide or an example differs from it.

## Read before you build, in this order, in full

1. `process.md`: how an item goes from its Linear issue to done; whose the base files are.
2. `chord-practices.md`: how p4 fits together and how a plugin is built on Chord: the shape, the rules, the mistakes
   made and their fixes.
3. `kind-pattern.md`: how a kind plugin is built, file by file (p3's guide, until [ERNDL-1255 p4: Guides follow the new
   words: thing-practices.md and names.md](https://linear.app/earendil/issue/ERNDL-1255) rewrites it as
   `thing-practices.md`): the layout, the declaration, serving, the store and its migrations, lists, the harness part
   and its tools, the web facet, messages, refusals, routes; each with a worked example in p3's built-in plugin that
   does it best.
4. `testing.md`: the tiers, what every item tests, the commands.
5. `performance.md`: the budgets, how to measure, the numbers so far, the traps.
6. `names.md`: one name per thing; use these words in code, contracts and text.

Then the target API: `target-api.md` (what plugins and apps are written against, section by section),
`things-decisions.md` (the decisions behind it, items 1 to 218, newest last) and `tutorial/` (the target API taught
chapter by chapter, one story; `tutorial/README.md`), kept true to the build with `target-api.md`. `recipes.md` is the
shortcut between them: task-first recipes ("I want a workspace kind"), each with its code, the rules that bite and a
test, type-checked and run against main.

For depth, only when a guide sends you there: Chord's design (`packages/chord/docs/design.md`; §3 hosts and links, §6
objects and admission, §§9-11 documents, tables, queries, lists, §17 registries, §21 reload, §23 HTTP, workers and
surfaces) and its plugin guide (`packages/chord/docs/plugin-authoring.md`).

## Where each topic is

One place per topic, each with a worked example in the built-in plugin that does it best. Paths in the last column
starting `notes/` or `tools/` are p4's own plugins (`apps/p4/plugins/`); the others are p3's (`apps/p3/plugins/`, its
old API) until p4 has a plugin that shows them.

| Topic | The place | The example |
| --- | --- | --- |
| a plugin's files and their names | `target-api.md` §2; `kind-pattern.md` §1; `names.md`, "Names inside a plugin" | `notes/` |
| declaring a kind: members, ticks, default ticks | `target-api.md` §3, §11; `kind-pattern.md` §3 | `notes/contract.ts:60-97` |
| serving it: `implement` and the hooks | `target-api.md` §4; `kind-pattern.md` §4 | `notes/server.ts:33-62` |
| the store, its tables and migrations | `target-api.md` §4, §23; `kind-pattern.md` §5; the rules: `chord-practices.md`, "Data" | `notes/store.ts:56-140`; a migration: `canvas/store.ts:63-81` |
| lists and reads | `target-api.md` §14; `kind-pattern.md` §6; the rules: `chord-practices.md`, "Lists" | `notes/server.ts:72-143` |
| the harness part and its tools | `target-api.md` §6; `kind-pattern.md` §8 | `notes/worker.ts:27-40` and the tools below it; a flag kind (nothing held, the nearest, its grant): `tools/worker.ts:33-66` |
| the web facet in React: views, components, hooks, `data-*`, phone and desktop | `target-api.md` §5, §18; `kind-pattern.md` §9 | `notes/notes-view.tsx:24-178` (on Elanor, with `notes/notes.module.css`); components: `canvas/board-view.tsx` with `canvas/toolbar.tsx` |
| messages and their test | `kind-pattern.md` §10 | `notes/messages.ts:11-36` |
| errors and refusals | `kind-pattern.md` §11 | `notes/store.ts:142-145`; `files/places.ts` |
| HTTP routes | `kind-pattern.md` §12 | `files/transfers.ts:54-67` (`serveTransfers`) |
| tests, tier by tier | `testing.md`; for a kind: "A kind's tests" | p4's base: `apps/p4/test/`; a kind: `notes/test/`; a view in a browser: `canvas/test/view.test.ts` |
| budgets and numbers, A/B compares | `performance.md`; for a kind: "A kind's numbers"; "How to measure" for the result format and `bench:compare` | p4's base: `apps/p4/bench/skeleton.ts`; a kind: `apps/p3/bench/machine-kinds.ts` |
| the entry points and what they export | `target-api.md` §2; `chord-practices.md`, "The API" | `apps/p4/src/api/v1/`, pinned by `apps/p4/test/entry-points.test.ts` |
| an apply, a restart, restart needed | `target-api.md` §2; tutorial chapter 15, "Changing code while p4 runs" | `apps/p4/src/base-code.ts`, `apps/p4/test/apply.test.ts` |
| names | `names.md` | – |
| how an item goes from its issue to done | `process.md` | – |
| what went wrong before, and its fix | `chord-practices.md`, "Mistakes we made" | – |

## Reference artifacts

Radius artifacts, visible to the Earendil organization. Background reading; the Markdown in this folder is the source
and wins where they differ. The rendered target API and tutorial are v3.5, built from this folder;
Radius still titles both with p3, their names from before the move to p4.

- [Writing p4 plugins and apps: the target API (v3.5)](https://radius.earendil.com/artifact/01m8fdr05geprsqnmj00jp3azz),
  the HTML version of `target-api.md`.
- [p4 tutorial: building plugins and apps on the target API (v3.5)](https://radius.earendil.com/artifact/01m8hzdr7cesjs1perjwhaeq29),
  the rendered `tutorial/` (diagrams and mocks).
- [The p4 plugin API](https://radius.earendil.com/artifact/01m8p8pa15f5cb0nc335jb0c0y), a short tutorial for
  newcomers: notes built host by host (server, page, worker), interfaces, apps; start here, then the full tutorial.
- [Harness work in p4](https://radius.earendil.com/artifact/01m8q44s9dekvb9htjaqbwwxwe), the companion for harness
  work: where the harness runs, a kind's part, tools and code mode, environments, models and settings, always-installed
  extensions, and how to test a part's tools in a real worker.
- [Apps and UI in p4](https://radius.earendil.com/artifact/01m8xpw6chedyas10zz6xytktr), the companion for page
  work, built as one growing example (a garden app): Pi's screens, page facets and component tokens, views and the
  page host, which view opens, the address and a view's piece, Back and sheets, apps (anchored and global) with a
  registry of their own, whole and paged lists, reusing the built-in parts, Elanor with the desktop and phone forms,
  and testing a page.
- [Moving to p4 by Friday](https://radius.earendil.com/artifact/01m8q486defy8s0fxhzdn1bc6f): what must work for daily
  use in p4, each with its issue, state, what it waits on and a proposed owner; what can wait; the critical path.
- [The p4 page API](https://radius.earendil.com/artifact/01m8ryxhfme99tvwdatyybdg6n), Mario: the browser side of a
  plugin or app (screens, reading and changing things, the address, the chrome); follows The p4 plugin API.
- [Interfaces replace families (ERNDL-1346)](https://radius.earendil.com/artifact/01m8s06s97e0yb3mg5f22q4adf), Mario:
  a short tutorial on interfaces (one contract, many kinds, e.g. machines or model providers), which replace the
  family/member design, and on workspaces leaving the things table.
- [p3: how to work](https://radius.earendil.com/artifact/01m8e87dp4ex0t0pdt3gptzfvh), Mario: the working process as
  a deck (as a video: https://mariozechner.at/uploads/p3-how-to-work.mp4); the text version is `process.md`.
- [Pi Roam: the product](https://radius.earendil.com/artifact/01m8e6wx16f3b8cw0ye8awwtgz), Max: the problem Pi Roam
  solves and how it solves it.
- [Pi Roam: concepts and open UI questions](https://radius.earendil.com/artifact/01m8e6x0gjexgbxtbdn1reree6), Max:
  the product's concepts and the UI questions still open.
- [Message component spec](https://radius.earendil.com/artifact/01m8eyjht2e1d8anth59tfaf6c), Max: design spec for
  message bubbles (revised after feedback, ready for implementation).
- [ImageGrid component spec](https://radius.earendil.com/artifact/01m8eyjrjre2fv43hv68emv65z), Max: design spec for
  the image grid in messages (revised after feedback, ready for implementation).
- [ImageViewer component spec](https://radius.earendil.com/artifact/01m8eyjz1teahsx76b5v2ag5qb), Max: design spec
  for the image viewer (revised after feedback, ready for implementation).
- [Chip: component spec](https://radius.earendil.com/artifact/01m8965m20evav64f0kaxyznek), Max: design spec for
  chips, including the context menu (right click or long press) that adds a chip to the composer.
- [Answer component spec](https://radius.earendil.com/artifact/01m8ppc9jteg6s6m0mr56e3f0k), Max: design spec for
  the agent's answer and its notes between steps, with the copy/reply row.
- [Math component spec](https://radius.earendil.com/artifact/01m8ppcgtmeqbrh76kkw9jr6y6), Max: design spec for
  TeX formulas, inline and on their own line, drawn by KaTeX.
- [Markdown component spec](https://radius.earendil.com/artifact/01m8rjnxd8eges63p8jq86xx4v), Max: design spec for
  Markdown in messages.
- [Diagram component spec](https://radius.earendil.com/artifact/01m8rjp4b7eqrrnm1sn17gk1na), Max: design spec for
  diagrams in messages.
- [Text reveal component spec](https://radius.earendil.com/artifact/01m8rftzv7f6y8d4qr0y7sg74s), Max: design spec
  for the text reveal.
- [Ticker component spec](https://radius.earendil.com/artifact/01m8rx7vrqfsrsr1tawmy7khx1), Max: design spec for
  the ticker (first version).
- [Marker component spec](https://radius.earendil.com/artifact/01m8s6qjdhfmcrpvreeg5vrz51), Max: design spec for
  markers (branch links both ways, Cancel while compacting).
- [Windows app shell: design rationale (ERNDL-1085)](https://radius.earendil.com/artifact/01m8wetbv1f1m8baksdegf99jc),
  Christian: why the Windows app of Pi Roam (`apps/p3-windows`) is built on WinUI 3, WebView2 and C# .NET (AOT), with
  its updater, MSIX and signing; the macOS twin is ERNDL-1084.
- [Super Admin, views and the pane grid](https://radius.earendil.com/artifact/01m8mankstfk3txxsta8x0175c): the UX
  target for Super Admin, views, routes and the pane grid (interactive sketches, desktop and phone); the issues are the
  reference: [ERNDL-1254 p4: Workspace views, the View menu, routes and the pane
  grid](https://linear.app/earendil/issue/ERNDL-1254), [ERNDL-1271 p4: chrome reimplemented (shell, breadcrumb,
  switcher, View menu)](https://linear.app/earendil/issue/ERNDL-1271), [ERNDL-1274 p4: Super Admin: the tree and the
  pane grid](https://linear.app/earendil/issue/ERNDL-1274), [ERNDL-1311 p4: the generic Settings view and the things
  layer's page components](https://linear.app/earendil/issue/ERNDL-1311), [ERNDL-1312 p4: control.plugins: the owner's
  live view of plugins and Apply](https://linear.app/earendil/issue/ERNDL-1312).

## The code, at a glance

| Path | What |
| --- | --- |
| `apps/p4/README.md` | the `p4` command, the session workers, plugins and the repository layout |
| `apps/p4/src/` | the base (a restart changes it): `bin.ts` (the `p4` command), `server.ts`, `worker.ts`, `supervisor.ts`, the Pis and their data directories (`files.ts`), the sockets that are the locks and the command's channel (`local-socket.ts`), what p4 is (`app.ts`: its API, facet kinds, principals), the bases' records (`base-code.ts`), the route's recovery (`route-recovery.ts`, `closing-link.ts`), the open links by sign-in (`links.ts`) |
| `apps/p4/src/api/v1/` | the API plugins import: `@earendil-works/p4/v1`, `/v1/server`, `/v1/worker`, `/v1/web`, and `/v1/testing` for their tests (`testPlugin`, `testServer`, `workerScripts`, and for page tests `openPage` with the browser driver `Browser`) |
| `apps/p4/plugins/` | the built-in plugins: `runner` (one process per session), `control` (the command's `apply` and its answer, and the owner's `control.plugins`), `things` (the things layer, with the page host and the view order), `sign-in`, `harness`, `notes`, `tools` (the coding tools: the agent's read, write, edit and bash, agents-only ticks), `environments` (the machine interface, This device, the machine rule and picker, the worker's environments), `transcript` (a conversation on the session's worker, `TranscriptFeed`, and on the page the transcript, the composer, tool cards and entry renderers), `layout` (the pane grid, `PaneLayout`, and each grid's storage), `chrome` (the page's frame: the top bar, the breadcrumb, the switcher, the app tiles, the View menu, the corner button, `/me`), `home` (the home app: the app tiles and the first-start cards, a fresh Pi's home), and `host-bridge` (the page's side of the host bridge, [ERNDL-1474 Host bridge protocol v1: the spec every host implements](https://linear.app/earendil/issue/ERNDL-1474): the safe areas and the titlebar area as CSS properties, the emulated Window Controls Overlay, `ready`, the pointer's answers, the route; its `test/fixture/` the stand-in page and conformance cases every host's tests load) |
| `apps/p4/test/` | the tests of the base and of the whole, their harness (`topology.ts`, `support.ts`, `until.ts`, `copied.ts`) and the tests' plugins (`test/plugins/`: the base's `probe` and `bridge`, and the probes the page tests open, the test app (its home view `test-app.home`), `test-home` (a second home view), `test-tiles` (a global app drawing the app tiles) and the frame); a plugin's own tests sit in its `test/` folder |
| `apps/p4/bench/` | the benchmarks (`skeleton.ts`, `runner.ts`, `route.ts`, `apply.ts`, `things.ts`, `archive.ts`, `environments.ts`, `harness.ts`, `codemode.ts`); their result format and readings (`support/`); `npm run bench:compare`, the A/B against a base ref (`compare/`) |
| `apps/p3/` | p3, frozen except where a Chord change migrates it: its plugins are the reference for a kind's shape (below) |
| `apps/p2/` | p2 (Pi Mobile), today's app: inspiration for what to build, never a source to copy |

## The examples

Until p4's plugins are built, the shape of a kind plugin is copied from p3's (`apps/p3/plugins/<name>/`), with every
API name and rule taken from `target-api.md`. Where `kind-pattern.md` says "being changed", or the mistakes table of
`chord-practices.md` says otherwise, follow those, not the example. "Still rough" is what the hackiness review of
2026-11-27 found in each and its cleanup has not yet removed (checked against main that day, 12:00 UTC): do not copy
it.

| Plugin | The shape it shows | Still rough: do not copy |
| --- | --- | --- |
| `notes` (the reference), `checklist` | a kind with a store and a view | `useAction` and `failureText` copied into both views (p4's is the shared `useAction` of `/v1/web`, on `useErrorText`); a draft kept in `useState` is lost on an apply (`usePageState` if it must survive); neither has a browser test of its view (`canvas/test/view.test.ts` has); the `gone` mark in its store is a per-kind workaround for a race every kind with a store has (a write begun before the delete, committed after): keep the guard and its test (the late write is refused in its transaction), but a shared answer from the things plugin is to replace it (notes and checklist: a table `<plugin>.gone`); notes' page cursor is a joined text (`<order>:<cursor>`), and its authors' read with `first: Number.MAX_SAFE_INTEGER` is no model for a bounded read |
| `tools` (p4's own: `apps/p4/plugins/tools/`) | a flag kind with a harness part and no view: agents-only ticks giving no member, the nearest held thing's tools, the grant checked at the offer and at the call | – |
| `prompt` | two kinds in one plugin | `server.ts` compares `by.plugin` with its own package name written out to seed the first instructions (declare a `create.input` instead) |
| `environments` (p4's own: `apps/p4/plugins/environments/`) | an interface and its owner (`MachineV1`), a kind implementing it with no data of its own (This device, its `one` thing), the owner's registry keyed by kind on the worker (`MachineEnvs`) read by an interface-wide part from a host-lifetime object, a server projection over `givesTo` for another plugin's picker (`Machines`), a rule other plugins' server code imports (the machine rule) | – |
| `files` | HTTP routes held as the person | `files/transfers.ts` checks one right in several overlapping ways and races the request's body by hand; `files/test/server.test.ts` holds the routes' cases named after a review round |
| `sessions` | a workspace kind | a joined text key built by hand (`person:<id>` in `new-session.tsx`), which also holds the old owner-only `Environments` list (no model for a machine picker); a one-time rewrite of rows in `store.ts`; `serveStore` is one function of about 180 lines |
| every kind with a harness part | – | what a part does with nothing held: main skips empty kinds, so not every part checks (tools and terminals do; notes and canvas would still offer their list and read tools). Write `kind-pattern.md`'s section 8, "nothing held": `if (things.length === 0) return {};`, tasks kept |
| `canvas` | flag ticks, a people-only tick, a member's behaviour by a flag (`granted.has`), live events, a view split into components (`board-view.tsx`, `toolbar.tsx`, `drawing.tsx`), a browser test of the view (`test/view.test.ts`) | its view runs its changes by hand (`run`, `failure`; the text through `useErrorText`), as each p3 view does (p4's views use the shared `useAction` of `/v1/web`); the `gone` mark in its store is a per-kind workaround for a race every kind with a store has (a write begun before the delete, committed after): keep the guard and its test (the late write is refused in its transaction), but a shared answer from the things plugin is to replace it (canvas: a bit beside each board's count); in `test/view.test.ts` one case sets up the next (`ownerName`: shared setup belongs in `before`), and some `it` names carry a reviewer and round |

Rules for this folder: the guides and the target API stay current (fix one the moment it is wrong or silent, in the
commit that shows it); a change to the target API updates the tutorial chapters that show it in the same change;
`things-decisions.md`'s items are records and are not edited except to mark one reversed or superseded, or to correct
a fact.
