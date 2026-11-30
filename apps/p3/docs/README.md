# p3 (Pi Roam): start here

p3 is one Pi per person: a server on the person's machine, one worker process per session, and everything else as
plugins, built on Chord (`packages/chord`) and Durable (`packages/durable`). It lives in `apps/p3/` on main. Plans,
package briefs and decisions about packages live in Linear, one issue per package. This folder holds the record of how
p3 got here; the guides moved to p4 (below).

## The target API and the guides moved to p4

The rework to the target API is built as p4 (`apps/p4/`), and the documents it works from moved to `apps/p4/docs/`
with it ([ERNDL-1295 p4 skeleton: apps/p4 from p3's base](https://linear.app/earendil/issue/ERNDL-1295)):
`target-api.md`, `things-decisions.md`, `tutorial/`, and the guides `process.md`, `chord-practices.md`,
`kind-pattern.md`, `testing.md`, `performance.md`, `names.md`. Start at
[apps/p4/docs/README.md](../../p4/docs/README.md): the reading order, where each topic is, the reference artifacts and
the examples (p3's plugins, the reference for a kind's shape until p4's exist). The guides still describe p3 where
p3's code is the reference (its kind plugins, their tests and numbers), marked so. p3 itself is frozen except where a
Chord change migrates it.

## Reference (not instructions)

| Path | What it is |
| --- | --- |
| `decisions.md` | Mario's decisions up to the package split, newest last. Later entries win over earlier ones. Read the entries your package touches |
| `slices/` | the per-slice briefs written before the split. Read the ones in your package's area for p2's features, measurements and open points; the brief your package works from is its Linear issue |
| `slices/01-base-and-sessions/walkthrough/`, `slices/26-release/walkthrough/` | how slices 1 (base and sessions) and 26 (release, the `p3` command) were built, with the real code |
| `base.md` | what p3's base and built-in plugins give every plugin, as main has it |
| `things-open.md` | what was still open in the things model on 2026-11-24, for Mario and Armin (the decisions that followed: `apps/p4/docs/things-decisions.md`) |
| `next.md` | the open work on the branch `skeleton` as of 2026-11-23 |
| `triagent.md` | a proposed plan for TriAgent as a p3 app (2026-11-24), nothing of it built |
| `archive/` | older designs and notes; uses older names. Not a reference for building |

## Reference artifacts

Listed in [apps/p4/docs/README.md](../../p4/docs/README.md), "Reference artifacts".

## The code, at a glance

| Path | What |
| --- | --- |
| `apps/p3/plugins/<name>/` | the built-in plugins; which to copy from, and what not to copy from each: "The examples", below |
| `apps/p3/src/api/v1/` | the API plugins import: `@earendil-works/p3/v1`, `/v1/server`, `/v1/worker`, `/v1/web` (web facets: the components plugins offer each other, the route, icons, and the built-in plugins' web contracts, the `layout` plugin's pane layout among them), and `/v1/testing` for their tests (`testPlugin`, `testServer`) |
| `apps/p3/src/` | the base: `bin.ts` (the `p3` command), `server.ts`, `worker.ts`, `supervisor.ts`, the Pis and their data directories (`files.ts`), the sockets that are the locks and the command's channel (`local-socket.ts`), what p3 is (`app.ts`: its API, facet kinds, principals) |
| `apps/p3/test/` | the tests of the base and of the whole, their harness (`topology.ts`, `support.ts`, `until.ts`) and the tests' probe plugin (`test/plugins/probe/`); a plugin's own tests, unit and end to end, sit in its `test/` folder |
| `apps/p3/bench/` | benchmarks, one per slice or package |
| `apps/p2/` | p2 (Pi Mobile), today's app: inspiration for what to build, never a source to copy |

## The examples

The examples table (which p3 plugin to copy a kind's shape from, and what not to copy from each) is in
[apps/p4/docs/README.md](../../p4/docs/README.md), "The examples".

Rules for this folder: the reference is not edited except to correct a fact.
