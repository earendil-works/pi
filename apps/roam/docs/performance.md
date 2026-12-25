# Performance work

For agents who measure, profile or cut cost. Testing comes first ([testing.md](testing.md)): a cost you can count is a
test; a time or a memory size is a bench. A cost that needs a change in Chord is a question for Mario, with the
profile or the counts that show it ([process.md](process.md), "Who decides").

## What runs where

| Tool | What it shows | Where it runs |
| --- | --- | --- |
| a bench, `bench/<name>.ts` | time, memory, allocation per call, in the result format | by hand, on a quiet machine |
| its quick test, `bench/test/<name>.test.ts` | that the bench still runs and records its metrics' names, units, thresholds and budgets | `npm run test:bench`, with a change to a bench |
| `bench:compare` | a ref against your checkout, A/B, metric by metric | by hand, to chase a regression |
| a counted-work test | Chord's and the World's work counters for one action, as deltas | the suite |
| a plan test | the index a named query searches | the suite |
| a page test that counts | holds sent, renders per row, request waves | the browser suite |
| a CPU profile, a heap snapshot, USS by mapping | where time and memory go | by hand, on a quiet machine |

The benches on main, each with a header saying what it measures and how: `skeleton` (launch, worker start, apply,
idle memory), `runner` (20 workers, rollouts), `apply`, `harness` (the worker's memory test), `codemode`, `things`
(the access index, heap per held thing), `lists`, `selections` (what 50 people's Selections of sessions and of things
cost the World), `archive`, `move`, `sessions`, `session-lists`, `environments`,
`providers`, `route`, `backup`, `deletion` (what counting the calls running on a thing costs per awaited call, in
time and heap, against the call unwrapped: about 95 ns, within its 150 ns budget, and about 360 bytes, the reaction
ending the count and the id's map entry, repeating one thing or going round many; deletes beside calls; with `things`'
heap per held thing, about 380 bytes per held object for the method wrappers of a 6-method kind), `terminals` (what
the page reads out of libghostty-vt per frame before it draws a terminal) and `transcript` (in a browser).

**People's Selections** (`bench/selections.ts`, from source, 24-core Linux server, pinned to four cores, 2026-12-25; 50
people of one group, each holding a Selection of everything below one place; 200 places, 5,000 sessions, 5,000 things;
medians of 20, over three runs). Before is the code that gave things to owners alone and built a view again whole for a
role at any place holding others:

| | Sessions, before | Sessions | Things |
| --- | --- | --- | --- |
| one person's opened | 3.6 ms | 3.1 to 3.4 ms | 4.1 to 5.1 ms (an owner's: 3.7 to 4.0 before, 3.7 to 4.0) |
| the group's role changed above them all: every list built again | 151 ms | 133 to 137 ms | 176 to 182 ms |
| the group's role changed at a place with a tenth of them: those rows in every list | 151 ms | 28 to 30 ms | 41 ms |
| one person's role changed there: those rows in theirs | 2.9 ms | 0.6 ms | 0.8 to 0.9 ms |
| a role on one of them: its row in one list | 0.08 ms | 0.07 ms | 0.03 ms |
| one's activity: its row in every list | 0.21 ms | 0.17 to 0.22 ms | 0.22 to 0.31 ms |
| things by place, one person's role at a folder | | | 0.3 to 0.4 ms |
| things by place, a session holding one of them archived: every list goes over its rows | | | 5.6 to 6.1 ms |
| the same, a session holding none | | | 0.04 ms |
| things by place, a session holding one of them Private, or shared again: the same | | | 10 to 11 ms |
| the same, a session holding none | | | 1.8 ms |

What grows is a group's role: its people times the rows under the place, in one commit, for sessions as for things. In
a list ordered or grouped by place so does **archiving, removing or making Private a session that holds a thing the
list shows**: every such list open goes over all its rows once, since the name the thing stood by is gone or may be
hidden now. With 1,000 people's lists of 22,000 things each (20,000 sessions, 200 places; one run) that is 590 ms for
an archive and 1,060 ms for Private, in the commit; a session holding none of its rows costs 38 ms, and lists of
sessions by place 26 and 71 ms (25 and 65 before). A list not ordered by place never pays it. No shipped Selection
orders by place.

On a running Pi the server's and the workers' hosts are made with no telemetry adapter (`startServer` in
`src/server.ts`, `open` in `src/worker.ts`), so Chord's NOOP adapter records nothing there. Counters are read only where
a test or a bench installs the in-memory adapter.

## Measuring

**Only numbers from a quiet machine count.** One bench at a time, nothing else running on its CPUs: on a shared
machine, pin the bench to CPUs no other work uses (`taskset -c 0-7 npm run bench:compare -- …`) and keep tests off
them; a run during which the load rose is void. A change's checks don't run benches (`npm run check` type-checks
`bench/**`); a change about cost runs its bench against main.

**The result format.** A bench records every number through `bench/support/result.ts`; each metric is a name, a unit,
which way is better, median, min, max, n, the cold first run apart, a threshold and an optional budget:

```ts
// bench/skeleton.ts (excerpt)
const results = benchResults("skeleton");
const RUNS = results.runs(20, 10);
	results.time("server: launch to ready", launches.slice(1), { cold: launches[0]! });
		results.memory("server, settled", [serverMemory.uss], { threshold: SERVER_USS_THRESHOLD });
		results.memory("server heap after a full GC", [serverMemory.heap], { threshold: SERVER_HEAP_THRESHOLD });
		results.memory("idle worker, settled (each worker)", idle, { budget: WORKER_BUDGET_MIB });
await results.write();
```

- Names carry no counts, so a quick run (`PI_ROAM_BENCH_QUICK=1`, about 10 samples) and a full run match.
- Default thresholds: `ms`, `ns` and `bytes` +10 %, `ops/s` -10 %, `MiB` +0.5, `bytes/op` +8, `count` any increase. A
  bench declares its own only with the same-commit spread that justifies it (`SERVER_USS_THRESHOLD`, 12 MiB: glibc's
  arena moves the server's USS by 5 to 10 MiB between runs of the same code; `bench/support/memory.ts`).
- Time each phase at the boundary its name says, in the order a Pi meets them. Every start rebuilds the plugins: the
  first worker start or the first apply after a start pays the worker plugins' build, whichever comes first.

**A change about cost, or a regression,** is measured with `bench:compare` (its head comment in
`bench/compare/compare.ts` gives every option): your checkout against a base ref, A/B on the same machine.

```sh
cd apps/roam && git fetch origin
timeout 1800 npm run bench:compare -- --prepare
timeout 7200 taskset -c 0-7 npm run bench:compare -- --base origin/main --quick skeleton
```

Each round runs each bench once per side, the side going first alternating. A metric past its threshold is rerun up
to five more rounds, and it is regressed only when it is worse in all but one round. Exit 0 is clean, 1 is regressed
or failed, 2 is undecided. A regression found later is bisected the same way, between a good commit and a bad one.

## The worker's budget: 55 MiB

No session worker's settled USS (the memory only that process holds: what one more worker costs) may exceed 55 MiB
in a release run. The memory test is `bench/harness.ts`'s worker part: ten workers with the harness and a real
provider against a local HTTPS stub, settled when idle, after an answer, after a burst of 20 tool-calling turns and
after images (an image's peak inside its tool call carries no budget; `bench/harness.ts`'s head). From source a worker
reads about twice as much, so only the release bench checks it (`WORKER_BUDGET_MIB`, `bench/support/memory.ts`).

- A package that adds to the worker states its measured cost in the commit that adds it. Code mode's cost is `bench/codemode.ts`'s rows.
- What keeps the worker small: a bundle per process (a worker loads none of the server's code), providers loaded on
  first use (`loadProvider`), `WORKER_V8_FLAGS` (`src/install.ts`, `--liftoff-only` among them), images collected
  after a burst (pi-images' `onDropped` in `open`, `src/worker.ts`).

## Profiling

**CPU.** Run the process with `--cpu-prof --cpu-prof-dir=<dir>`; it writes a `.cpuprofile` on exit (open it in
Chrome's DevTools, or sum self time per function and per package from its `nodes`, `samples` and `timeDeltas`). For a
server's start, launch a copy of Pi Roam (`copyApp()` of `test/copied.ts` gives its `command`):

```sh
node --cpu-prof --cpu-prof-dir=/tmp/prof <copy.command…> server --dir <data dir> --port 0
```

and stop it with SIGINT once it printed its port. Read the idle share first: in one measured start the main thread
was idle 15 of 16.7 s, waiting on esbuild's plugin builds in a child process (a build cache across starts is open:
[ERNDL-1515 Server start: esbuild plugin builds dominate (15 of 16.7 s idle waiting), a build cache across
starts](https://linear.app/earendil/issue/ERNDL-1515)); module loading took about 0.4 s and Chord's code about 0.4 s. An idle main thread is a wait on something else, not slow JavaScript.
Workers are forked with `WORKER_V8_FLAGS` (`src/install.ts`); to profile them, put `--cpu-prof` in `NODE_OPTIONS`:
the runner forks them with the server's environment (`plugins/runner/worker-process.ts`).

**Memory.**

- **USS, settled:** `settled(pid)` and `settledAll(pids)` (`bench/support/memory.ts`) sample every 250 ms, at
  least 12 s after the work (a worker's memory reducer starts 8 s after its last work), until it moves under 0.25 MiB
  over 4 s. `settledServer(dataDir, pid)` reads a server after a full, memory-reducing collection it runs on the bench's
  command (`bench/plugins/gc`), with V8's heap beside the USS.
- **Where USS sits:** `ussByMapping(pid)` splits it into glibc's arena, anonymous memory (V8's heap among
  it) and file-backed pages. A growing arena with a flat V8 heap is native memory (SQLite, buffers), not JavaScript.
- **What grows:** heap snapshots before and after N rounds (`--heapsnapshot-signal=SIGUSR2`, or `v8.writeHeapSnapshot()`
  in a bench), compared by constructor in DevTools; read with no-op telemetry and `--no-flush-bytecode`, and enough
  rounds that a plateau shows.
- **Allocation per call:** `results.allocated(name, fn, calls)` (`allocatedPerCall`): V8's `GCProfiler`
  over 10,000 calls or more, the median of 5 readings. Throughput alone misses a small allocation per call.

## Counting work

Chord counts its work as metrics (design §29, §30), always on; the World counts its own. Read them as deltas around
one action, through `count(name)` of `kindServer`, `world` (`test/things/world.ts`) or `topology`.

| Counter | Counts |
| --- | --- |
| `chord.query.runs`, `.probes`, `.skips`, `.rows` | live query runs; keyed probes a commit made instead of a run; reads a commit ruled out; rows returned |
| `chord.store.commits`, `.statements` | commits and their SQL statements |
| `chord.data.walks`, `.validations`, `.compilations` | full-value walks, schema validations and compilations |
| `chord.link.bytes` (`direction`), `chord.link.state_messages` | bytes on a host's links; `state` messages sent |
| `chord.cache.loaded`, `.read_back`, `.splices` | cached tables' loads and keyed read-backs |
| `chord.backpressure.wait` (histogram) | how long an origin's state waited for a slot of its window |
| `pi.things.world-attaches`, `-asks`, `-computes`, `-lists`, `-patches`, `-paths` (`thingsPlugin.id("world-attaches")`) | the World's views attached and asked, answers and lists computed, facts patched by key, paths to presence |
| `…world-archived`, `…archived-seeks`, `…picker-reads` | archive lists read, and their seeks; the picker's reads |
| `pi.things.cleanup-reruns` | a removed thing's retirement or a gone workspace's telling run again because a call ran beside it (target §22) |

```ts
// test/things/admission.test.ts
	it("40 things held in one workspace by one caller: one attach, no live query", async () => {
		const ada = await person("Ada");
		await put(pi, { kind: "person", person: ada.person });
		const things: ThingId[] = [];
		for (let i = 0; i < 40; i++) things.push(await board(pi));
		const [attaches, runs] = [w.count(thingsPlugin.id("world-attaches")), w.count("chord.query.runs")];
		await as(ada, async (ctx) => {
			for (const thing of things) await ctx.get(Board.contract, { workspace: pi, thing });
		});
		assert.equal(w.count(thingsPlugin.id("world-attaches")) - attaches, 1);
		assert.equal(w.count("chord.query.runs") - runs, 0);
	});
```

A cost that grows with the tree, the holders or the rows, not with the change, shows as a count that grows with the
fixture: pin it at two sizes when the rule is "constant".

### On the page

- **Request waves.** On a phone a round trip costs far more than the server's work, so an open's latency is the
  requests it sends one after another. `test/open-request-waves.test.ts` delays the page's link 80 ms each way and
  counts each open's waves (its header lists the numbers it pins); its counter is local to it. A hold names the
  members it reads (`read`: its hold follows them) so its first answer carries them ([page.md](page.md)); in a plugin's own test, a
  `follow` frame after its hold (`sentFrames`, testing.md "UI tests") is the extra wave.
- **The flow window.** Per origin on a link, at most two of a host's own `bound` and `state` messages wait
  unacknowledged (`WINDOW = 2`, `packages/chord/src/remote/provider.ts`); changes made meanwhile wait and leave
  coalesced, one encode per waiting member per freed slot (design §30, "send"). The wait is
  `chord.backpressure.wait`. A slow consumer stalls only its own origin. The waves test does
  not count these stalls.
- **Renders.** React's Profiler reports nothing in the page's production build: count commits through the DevTools
  hook (`COUNT_RENDERS`, `test/transcript-page.ts`, installed before the page loads), and pin
  renders per row against the frames drawn:

```ts
// plugins/transcript/test/transcript-view.test.ts: "a streamed answer renders its own row once per frame at most, and
// no committed row" (excerpt); a row mounted again meanwhile updates as its parts mount: not a render of a row drawn
// all along
				const others = Object.entries(updates).filter(
					([key]) => key !== streamed && before.has(key) && mounts[key] === undefined,
				);
				assert.deepEqual(others, [], `no committed row rendered: ${JSON.stringify(updates)}`);
				assert.ok(renders[streamed]! <= drawn + 2, `${renders[streamed]} renders in ${drawn} frames`);
```

  In a component test the same hook counts: `page.rendered(name)` answers each render of a component since the last read,
  by key (`plugins/transcript/test/session-view.component.test.tsx`: a change the view doesn't show renders it not); a
  count that needs the production build stays in a page test.

## Rules

- **No O(n) walk where an index or a keyed read exists.** A named query searches its index, with no temporary
  B-tree, pinned by a plan test (testing.md "A kind's tests"). A count reads every matching row on each run; a join
  ordered by a partner's column sorts (design §30). Whole lists, pages and their bounds: [plugins.md](plugins.md) §7.
- **No work nobody asked for on a hot path:** no walks, copies, compilations or allocations per call; caches are
  `WeakMap`s keyed by their owner (testing.md rule 8).
- **Share reads:** identical live reads share one source in Chord; a list follows a row by key, not by a run.
- **Hot values** (streaming text, progress) never go into a table a list reads.
- **No new dependency, flag or process** without its measured cost in the commit that adds it; a heavy library in a worker facet
  also needs Mario's yes. No `--enable-source-maps` in workers.
- **Measure, then claim.** A number in a doc or an issue names its bench (or test), the machine, the layout (source
  or release), the date and n.

## A cost test that holds under load

- **Pin work, not time.** Counts, plans, holds sent and renders per frame are the same on a loaded machine; elapsed
  time is not. A test never asserts an upper bound on time; time and memory go to a bench.
- **Wait for the effect on every holder, then read the counters** (`until` per holder, as
  `plugins/html-widgets/test/server.test.ts`'s counted-work case does). A delta read before the last holder saw the change
  misses its work.
- **Relative bounds.** A per-frame bound (`renders <= drawn + 2`) survives a slow page; an absolute render count does
  not.
- **A bench's quick test pins its metrics' names, units, thresholds and budgets, never their values**
  (`bench/test/skeleton.test.ts`).
- **Build-heavy cases** get the `BUILDS` guard (testing.md rule 3).

## Footguns

**Reading counters before the change reached every holder.** The delta misses the late holders' work, and passes by
luck.

```ts
// wrong
const before = n.count("chord.query.runs");
await ann.ref.writeVersion!({ html: "<p>two</p>" }, ann.ctx);
assert.equal(n.count("chord.query.runs") - before, 1);
// right: plugins/html-widgets/test/server.test.ts, "is one run of the newest's query however many hold the widget"
const before = n.count("chord.query.runs");
await ann.ref.writeVersion!({ html: "<p>two</p>" }, ann.ctx);
await Promise.all(
	holders.held.map(({ ref, ctx }) =>
		until(ref.newest!, ({ version }) => version === 2, within("version 2", ctx)),
	),
);
```

**A time bound in a test.**

```ts
// wrong
assert.ok(performance.now() - started < 50);
// right: count the work in the test; time it in a bench
results.time("worker: start to its first object", starts.slice(1), { cold: starts[0]! });
```

**Heap read with the in-memory recorder.** It keeps every span and measurement, so the heap grows with every operation:
a false leak. Memory and timing passes use no recorder (`kindServerOn(plugin, Kind, ctx, [], "none")`, `test/things/kind-server.ts`).

**Memory read right after the work, or from source.** The reading comes before the memory reducer ran, or counts the
unbundled sources: use `settled`, and a release for the budget.

**The cold run in the median.** A first run builds, compiles and loads: report it apart (`{ cold: runs[0]! }`).

**A build credited to the wrong phase.** The worker plugins are built by the first worker start or the first apply
after a start, whichever comes first: time them in the order a Pi meets them.

**Numbers from a loaded machine,** or a bench run beside tests or builds: they say nothing.

## Reference code

- Benches: `bench/skeleton.ts` (phases in a Pi's order, both layouts, settled memory), `bench/support/result.ts`,
  `bench/support/memory.ts`, `bench/compare/`; a bench's quick test `bench/test/skeleton.test.ts`.
- Counted work: `test/things/admission.test.ts` ("40 things held in one workspace by one caller"),
  `plugins/html-widgets/test/server.test.ts` ("is one run of the newest's query however many hold the widget").
- Plans: `plugins/sessions/test/plans.test.ts`, `test/things/plans.ts`.
- The page: `test/open-request-waves.test.ts`; `plugins/transcript/test/transcript-view.test.ts` (its renders per frame)
  with `page-tools.ts`.

## Don't copy

- `plugins/coding/test/rail-data.test.ts`: a second copy of the DevTools render counter; use `COUNT_RENDERS`.

## Where to read next

- [testing.md](testing.md): the tiers, `count`, the frame recorder. [page.md](page.md): holds and what they read, the first
  wave. [plugins.md](plugins.md) §7: lists and indexes.
- Chord: design §29 (telemetry, `CHORD_TELEMETRY_SCHEMA` in `packages/chord/src/telemetry.ts`), §30 (the cost model);
  `src/remote/provider.ts` (the window).
