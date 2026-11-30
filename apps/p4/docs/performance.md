# Memory and performance

p4 runs dozens to hundreds of session workers on one machine, a phone among the targets. Every package measures what
it touches and reports the numbers in its Linear issue; a number that gets worse says why.

## The budget: 55 MiB per session worker

No session worker's USS (the memory only that process holds: what one more worker costs) may exceed 55 MiB, in any
phase. The memory test (p3's old base's `apps/p3/old/test/release/memory.test.ts`, in git at `753bc0bb2`; to be ported
with the harness core, [ERNDL-855 Harness core: Durable harness in the session
worker](https://linear.app/earendil/issue/ERNDL-855)) checks it: four workers, each with Durable's harness, the coding
tools, a subagent tool, real pi-ai providers against a local HTTPS stub and telemetry; idle, one streamed answer, a
burst of 20 turns with tool calls, five subagents streaming at once.

Where it stands, measured on p3's old base (slayer, Node 26.11.1, the release, USS MiB, median of 20 workers):

| idle | after an answer | burst peak | after the burst | 5 subagents, peak |
| --- | --- | --- | --- | --- |
| 17.9 | 28.6 | 41.4 | 33.8 | 46.7 (worst worker 47.9) |

The margin is about 7 MiB. **A package that adds to the worker shows the memory test before and after.** Known
costs to plan for: code mode inline adds about 10 MiB after its first script and peaks near the budget; an SSH
environment adds under 1 MiB in the worker plus 1.6 MiB for its `ssh` process; a provider's first request loads its
SDK and Node's HTTP client.

What keeps it there (do not undo): each process has a bundle of its own (a worker loads none of the server's code);
the provider SDKs are bundled and load per provider on first use; the worker's V8 flags (`WORKER_V8_FLAGS` in
`apps/p4/src/install.ts`: `--liftoff-only`, `--optimize-for-size`, `--max-semi-space-size=4`,
`--gc-memory-reducer-start-delay-ms=8000`, `--managed-zone-memory`); the compile cache flushed after a worker starts.

## Other numbers

p4's skeleton (the base with the runner and control plugins), on slayer from source, Node 26.11.1, p4 against p3 on
main alternating in one `heavy.sh bench` run (A B B A; the two runs of each side as a range), medians of 20 (10 for the
rollouts) with the cold first apart:

| What | p4 | p3 |
| --- | --- | --- |
| server launch to ready (its port printed), warm | 335 to 342 ms (cold 340 to 344) | 660 to 755 ms (cold 685 to 877) |
| an apply right after a start, no worker (it builds the worker plugins; before the apply compared the bases) | 352 to 354 ms | 482 to 623 ms |
| worker start to its first object, the first after a start, before any apply (builds the worker plugins) | 486 to 496 ms | 577 to 653 ms |
| worker start to its first object, warm | 154 to 156 ms | 222 to 231 ms |
| an apply, nothing changed, 21 workers running (before the apply compared the bases) | 0.3 ms | 0.4 ms |
| idle worker, settled (runner only, no harness) | 30.7 to 30.8 MiB | 35.7 to 35.8 MiB |
| server, settled | 87.0 to 87.2 MiB | 162.1 to 166.5 MiB |
| an apply with one worker plugin changed, 20 workers (all reloaded, each checked) | 30 to 35 ms | 49 to 55 ms |
| an apply, nothing changed, 20 workers (before the apply compared the bases) | 0.5 ms | 0.9 to 1.0 ms |
| server, settled after 10 such rollouts | 83.3 to 85.9 MiB | 167.6 to 168.6 MiB |
| worker, settled after 10 such rollouts (median of 20) | 31.5 to 31.6 MiB | 36.7 to 36.8 MiB |
| the first apply after a start (it records the bases: the page's build and the two scans) | 1.12 to 1.14 s | 1.25 to 1.29 s (the page's build) |
| an apply after a base edit (it answers restart needed with exactly that file) | 11.4 to 16.5 ms | 7.7 to 8.1 ms (compares nothing) |
| an apply, nothing changed, the bases recorded | 10.8 to 11.6 ms | 7.2 to 7.3 ms (compares nothing) |
| the server's heap after GC over 1,000 applies with base edits (no-op telemetry, bytecode never flushed) | 24,447 KiB after 1, 25,362 after 600, 25,397 after 1,000: 0.11 and 0.06 KiB per apply from 600 to 800 and 800 to 1,000 | – |

The first eleven rows are `bench/skeleton.ts` and `bench/runner.ts` ([ERNDL-1295 p4 skeleton: apps/p4 from p3's
base](https://linear.app/earendil/issue/ERNDL-1295), review rounds 1 and 2, 2026-11-29 and 2026-11-30; load 2 to 11),
the next three `bench/apply.ts` (round 6, 2026-11-30, peak load 9.7), the last its `--soak` alone (round 7, 2026-11-30,
peak load 4.5). The rows marked "before the apply compared the bases" were measured before the apply recorded them;
since, every apply in a checkout reads each recorded base file once (D172, about 21 µs a file; p4's bases are a few
hundred files, its own and the Chord, Durable and pi-ai sources they load), which is the 11 ms of "an apply, nothing
changed, the bases recorded", and a release records none. The server's USS is half p3's: p4's `/v1/server` loads no
pi-ai provider and no plugin but the runner and control (below). Not measured yet: p4's release layout and the phone
(`bench/skeleton.ts --release` runs the release). Measured on p3 (its skeleton's release, 2026-11-21; the list on p3's
sessions plugin), the figures p4's items compare with:

| What, measured on p3 | slayer, release | the phone, from source |
| --- | --- | --- |
| server launch to ready (its owner link printed), warm | 117 ms (cold 139 ms) | 1.6 to 1.9 s |
| an apply, nothing changed, right after a start, no worker (it builds the worker plugins) | 8.0 ms | |
| an apply, nothing changed, 21 workers running (builds nothing: the socket's round trip) | 0.3 ms | |
| worker start to its first object, the first after a start, before any apply (builds the worker plugins) | 95 ms | |
| worker start to its first object, warm | 70 ms | about 1 s |
| idle worker, settled (sessions and runner only, no harness) | 14.3 MiB | 19.6 MiB |
| server, settled | 35.1 MiB | 44 to 46 MiB |
| plain `p3` to its owner link | about 250 ms | 3.4 to 3.9 s |
| the owner's list, open / `more`, at 100,000 sessions (p4's sessions and rail items are held to it) | 0.6 / 0.45 ms | 3.4 to 5.3 / 2.6 to 4.5 ms |

The worker plugins are built by whichever comes first after a start, the first worker or the first apply (Chord's
rollout makes the whole set of every kind it rolls out): the bench times the first worker before any apply, the build's
apply on fresh starts, and the no-change apply with the workers running. The idle worker's USS counts session workers
only (not esbuild's service, also the server's child); the memory test's idle worker (17.9 MiB above, a release) carries
the harness, the coding tools and a subagent tool: never compare the two.

- **Every start builds every plugin again** (no build cache): one esbuild call per facet. The server facets are built
  before the server listens; the worker facets when they are first needed (the first worker's start or the first apply,
  whichever comes first; a later apply builds only the plugins that changed), so the first of them after a start pays
  their build: the bench's first worker start and its apply right after a start include it, the warm starts and the
  apply with workers running do not. A package with large facets says what it adds to the start, on the phone too.
- **The first apply records the bases** (decision 45 of [ERNDL-1295 p4 skeleton: apps/p4 from p3's
  base](https://linear.app/earendil/issue/ERNDL-1295)): the page's build (taken from the page surface when a page
  request built it already) and the scans of the server's and the workers' code in Chord's base child, so a server
  nobody applies on pays nothing; the records live until the server restarts (nothing reloads a base in place) and keep
  nothing per apply: the soak's heap grows by about 1 MiB over the first 600 applies, as V8 compiles and keeps the code
  the applies run (bytecode never flushed there), then stays flat (0.06 KiB per apply from 800 to 1,000).
- **p3's server holds every pi-ai provider** (measured on p3; the providers plugin's `builtinProviders`, to offer every
  sign-in). p4's `/v1/server` does not import them: [ERNDL-1260 p4: providers reimplemented (the login family,
  SessionModels, the model picker)](https://linear.app/earendil/issue/ERNDL-1260) decides how p4 offers the choices,
  with this measurement as its starting point.
  - **Measured at the push of the login kind** (`c417ecec7` against `17580b384`, releases, `bench/skeleton.ts
    --release`, slayer, Node 26.11.1, 2026-11-26, alternating runs, a busy machine): the settled server went from 72.5
    to 78.1 MiB USS (medians of 3 and 4 runs), and an idle worker from 18.4 to 18.8 MiB (nothing of a provider loads
    before a login's first request). The launch showed no change beyond the noise.
  - **Round 1's figures** (66 MiB without the plugin, 84 and 86 MiB in two runs with it) were measured on an older base.
  - **Where the cost sits:** p3's `/v1/server` itself imports pi-ai's `providers/all` (`export { builtinProviders }`).
    So the base server bundle holds every provider whether the providers plugin is installed or not: removing
    `plugins/providers` from a release install left the server at 80.8 and 87.3 MiB.
  - **The improvement p4 starts from** (its `/v1/server` already holds no provider): offer the choices from a list of
    names, and load a provider only when a person signs in to it or a login of it authorizes.
- **Many workers at once** (p3; p4's sessions item brings the waker): the waker starts the worker of every `working`
  session together after a restart, and nothing caps live workers. On Android that meets the 32-child-process limit
  unless it is lifted (`testing.md`, Android).
- **Telemetry:** a healthy turn should store no spans; at most 1 KB of metrics per process per 10 s; the store
  bounded by size (slice 28's targets, `apps/p3/docs/slices/28-telemetry.md`).
- **The access index (p3's things plugin, measured on p3; p4's things layer measures its own):** its first question
  about a workspace reads it and every ancestor not loaded (five reads each) and a person (two); after a commit only the
  touched workspaces and persons are read again. A kinds change (a plugin with a kind loaded, reloaded or removed) reads
  every loaded workspace again, up to the forgetting budget (1,000 unwatched) plus the watched ones and their ancestors,
  in the index's queue: the writes and questions behind it wait for it. `apps/p3/bench/things.ts` times the root and
  leaf changes, one worker's start and the cold first question; a kind's plugin reload under load is not timed yet.
  Since slice 2 ([ERNDL-1143 2 · Workspaces: the tree, the workspace kind and its ticks, making, linking and
  hiding](https://linear.app/earendil/issue/ERNDL-1143)) a workspace's own thing is answered at itself (its own grants,
  with `makes`, `above` and each answer's `depth`), and the page's lists are probes over the index: a probe is asked
  again after every commit at or above its workspace (lists of children and roots: after every commit), so a page holds
  few of them; each runs its `prepare` reads (names, children) when asked.
- **Bytes on the wire:** none measured per action yet. A UI package sets a budget for its common actions (opening a
  session, switching conversations, a streamed answer) and measures it with `chord.link.bytes`. The page bundle starts
  at about 140 KB gzipped for Chord's web client alone.

## A kind's numbers

What a kind measures and reports in its issue, as a table `| | target | measured |`. A number not measured says "not
measured" and why; one above its target says so in bold.

| Number | Target | How | Example |
| --- | --- | --- | --- |
| heap per held thing over Chord's own cost | at most 2 KiB | 200 holders, after GC (no-op telemetry), against the things plugin's bare test kind, the kinds alternated, the median of 5 rounds after a first round apart | p3's `apps/p3/bench/machine-kinds.ts:1-7` (what it measures and how to run it) |
| the worker facet with the part loaded, idle | under 0.1 MiB of heap; the worker within 55 MiB USS | the heap difference after GC; the memory test once it is ported ([ERNDL-855 Harness core: Durable harness in the session worker](https://linear.app/earendil/issue/ERNDL-855)) | – |
| a change reaching the last of 100 holders | under 10 ms | the median, the cold run apart | – |
| opening a thing: the first page | one index read | not measured by a test yet: p3's plans test shows the first page's index (`apps/p3/test/plans.test.ts:179`), and the counted test pins the runs per write, taken after the holds are open (`apps/p3/plugins/notes/test/server.test.ts:480-506`) | – |
| what the view adds to the page bundle | measured, gzipped | – | – |
| the kind's own (a key typed reaching the terminal, one `authorize`) | set in the issue | a bench of its own | p3's `apps/p3/bench/files-page.ts` |

## How to measure

- **Memory:** USS = `Private_Clean + Private_Dirty` from `/proc/<pid>/smaps_rollup`; PSS from the same file for
  several processes at once. Read **settled**: V8 shrinks the heap some seconds after work, so wait until the USS
  moves less than 0.25 MiB over 4 s (the memory test's rule) or 40 s.
- **Time:** medians of 20 or more runs, min and max beside them, the first (cold) run reported apart.
- **Compare** A and B built from the same commit, alternating in the same runs, on a quiet machine: on slayer every
  bench goes through `heavy.sh bench` (`/home/badlogic/rework-notes/heavy.sh`: pinned CPUs, waits until they are
  idle, invalid above load 24), once per review round on the head under review; note the load it printed.
- **Where:** slayer and the phone; source and release. Name the machine, the Node, the layout, the date and n.
- **Heap:** read settled heap only with no-op telemetry (p4's default; never the in-memory recorder, below), after GC;
  `--no-flush-bytecode` when reading small growth per holder or per operation, and enough operations that a plateau
  shows (`bench/apply.ts --soak` prints KiB and the growth per apply out to 1,000 applies).
- **A bench per package:** `apps/p4/bench/<name>.ts`, modelled on `bench/skeleton.ts` (launched processes, both
  layouts, `--release <dir>`; `bench/launched.ts` stops every launched server however the bench ends) and measuring
  through `bench/measure.ts`.

## Rules

- No work on a hot path that nobody asked for: no walks, copies, compilations or allocations per call.
- Caches are `WeakMap`s keyed by their owner, with a GC test. No module-level strong caches: after a reload they keep
  the old code alive.
- Plugins load whole at start (no `import()`). Keep worker facets small; put rarely used heavy code on the server, not
  in every worker. A heavy library in a worker facet: measure its cost per idle worker and bring it to Mario first.
- Two plugins inlining the same library load it twice per process: share it through a contract or a registry.
- Open natives (sandboxes, connections) on first use and reuse one per worker; a process or thread per task is
  expensive.
- Hot values (streaming text, progress) never go into a table a list reads.
- No new dependency, flag or process without a measurement before and after.
- No `--enable-source-maps` in workers: Node parses the whole map at the first stack trace (tens of MiB).

## Traps seen so far

| Trap | Cost | Fix |
| --- | --- | --- |
| recording every telemetry span (p2) | 1 GB and a third of a core in 15 h on the phone | keep failed or slow traces only |
| a worker thread per code-mode script (p2) | 10 to 28 MiB per worker | QuickJS inline, opened on first use |
| several SSH connections opened one after another (p2) | about 2 s on the phone | one connection per worker, reused |
| the worker sharing a bundle chunk with the server | 5 MiB per worker | a bundle per process |
| SDKs loaded from `node_modules` instead of bundled | 4 to 5 MiB per worker | bundled, per provider |
| WebAssembly compiled a second time, optimized | 8 to 10 MiB per worker | `--liftoff-only` |
| a memory reading taken right after work | readings too high | settled readings |
| a list cost measured once after a start | 2.3 ms reported, 0.7 ms real | medians, cold run apart |
| a build credited to the wrong phase (the worker plugins' build is in whichever of the first worker and the first apply comes first) | an 8 ms "no-change apply" that was the build; a first worker that built nothing | time the phases in the order a Pi meets them, the first of each apart, and count the builds when unsure |
| an ordered `inArray`, a count behind a hot column, one index for two lists | every row read, every page sorted | see `chord-practices.md`, Rules |
| measuring heap with the in-memory telemetry recorder | it keeps every span and measurement by design, so retained heap grows with every operation: a false leak ([ERNDL-1289 Each re-admission of a hold retains ~3.7 KiB per holder (leak on regrant and rename)](https://linear.app/earendil/issue/ERNDL-1289)) | settled heap only with no-op telemetry, and `--no-flush-bytecode` when reading small per-holder growth |
| every pi-ai provider loaded in a worker (`builtinProviders`, its generated catalog 7.4 MiB of it) | 12 to 14 MiB per worker, against 1.6 to 2 MiB for one provider (slayer, Node 26, pi-ai's dist, settled USS, 2026-11-26) | a worker loads only the providers of its logins, on the first request (p3's `loadProvider` of its `/v1/worker`; p4's providers item brings its own); their models come from the login's `catalog` |
