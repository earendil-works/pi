# Memory and performance

p4 runs dozens to hundreds of session workers on one machine, a phone among the targets. Every package ships benches
for what it touches; the daily run on main measures them ("How to measure"), their numbers go into the package's
Linear issue, and a number that gets worse is chased from there.

## The budget: 55 MiB per session worker

No session worker's USS (the memory only that process holds: what one more worker costs) may exceed 55 MiB, in any
phase. The memory test (p3's old base's `apps/p3/old/test/release/memory.test.ts`, in git at `753bc0bb2`) checks it:
four workers, each with Durable's harness, the coding tools, a subagent tool, real pi-ai providers against a local
HTTPS stub and telemetry; idle, one streamed answer, a burst of 20 turns with tool calls, five subagents streaming at
once. p4's port is the worker part of `bench/harness.ts` ([ERNDL-1265 p4: harness reimplemented (thingHarness host,
HarnessPlugins)](https://linear.app/earendil/issue/ERNDL-1265)): ten workers with the harness and a bench plugin whose
model provider is pi-ai's real Anthropic provider against a local HTTPS stub, idle, an answer, a burst of 20 turns with
tool calls; its rows of those phases declare the budget in a release run, and a release run over it fails: only a
release run checks the budget (`npm run release:p4:local -- --bench` runs the bench so; `bench:compare` runs from
source, where a worker reads near twice a release's). Its burst's `read` and `bash` are the bench plugin's stand-ins:
the coding tools plugin ([ERNDL-1268 Coding Tools](https://linear.app/earendil/issue/ERNDL-1268)) landed without
joining it (it adds no dependency; Durable's coding tools are in every worker's bundle already), so the real coding
tools and a subagent tool ([ERNDL-1266 p4: subagents reimplemented (its own
plugin)](https://linear.app/earendil/issue/ERNDL-1266)) are still to join it.

Where it stands, measured on p3's old base (slayer, Node 26.11.1, the release, USS MiB, median of 20 workers):

| idle | after an answer | burst peak | after the burst | 5 subagents, peak |
| --- | --- | --- | --- | --- |
| 17.9 | 28.6 | 41.4 | 33.8 | 46.7 (worst worker 47.9) |

The margin is about 7 MiB. **A package that adds to the worker says so in its plan, and the memory test's rows of the
daily run show what it added once it lands.** Known
costs to plan for: code mode adds about 9 MiB once its first script ran (the QuickJS wasm compiled, kept for the next),
9 to 21 MiB settled after more scripts (unexplained, more than this margin), and a worker thread per script while the
script runs or waits (below, "Code mode"); an SSH
environment adds under 1 MiB in the worker plus 1.6 MiB for its `ssh` process; a provider's first request loads its
SDK and Node's HTTP client.

What keeps it there (do not undo): each process has a bundle of its own (a worker loads none of the server's code);
the provider SDKs are bundled and load per provider on first use; the worker's V8 flags (`WORKER_V8_FLAGS` in
`apps/p4/src/install.ts`: `--liftoff-only`, `--optimize-for-size`, `--max-semi-space-size=4`,
`--gc-memory-reducer-start-delay-ms=8000`, `--managed-zone-memory`, `--expose-gc`); the compile cache flushed after a
worker starts; images prepared on the worker's own thread with pi-images, whose instance is dropped a second after a
burst of images and collected then (`gc()`), not at V8's next collection.

## Code mode

Code mode runs each script in a worker thread of its own, with its QuickJS VM (target §6), held while the script runs
or waits on a gated call (nothing parks: earendil-works/pi#12026). The 55 MiB budget is for settled memory, which code
mode keeps: `bench/codemode.ts`'s settled rows carry it, the rows while scripts run or wait are figures. Measured once
on slayer (the release, Node 26.11.1, 10 workers, settled USS, median and range, 2026-12-02, commit 507998148,
`heavy.sh bench`, peak load 12.8):

| State | MiB |
| --- | --- |
| idle, code mode installed and unused | 20.0 (19.9 to 21.9) |
| after 1 script (the wasm compiled and kept) | 29.4 (28.9 to 30.4) |
| after 10 scripts | 40.9 (40.4 to 41.4) |
| after 50 scripts | 32.4 (31.1 to 37.5) |
| after 100 scripts | 37.0 (32.7 to 37.7) |
| one script computing | 41.2 (40.6 to 41.9) |
| three computing at once | 58.8 (58.2 to 59.6) |
| one waiting on a parked call | 43.0 (42.0 to 45.0) |
| three waiting | 55.4 (54.7 to 57.1) |
| peak while they computed or waited | 59.5 (58.8 to 61.1) |
| after they ended | 39.0 (38.3 to 51.7) |

- **Per script:** about 9 MiB for each further script computing, about 6 for each further one waiting; three at once
  pass 55 MiB while they run or wait, one does not.
- **After many scripts:** settled, a worker that ran scripts reads 29 to 41 MiB against 20 idle (39.0 after the
  computing and waiting ones, up to 51.7): 9 to 21 MiB more, moving by 4 to 11 MiB between 10, 50 and 100 scripts with
  no trend. Seen, not explained (ended threads' memory, the compiled module, glibc's arenas?); within the budget, but
  more than its stated margin of about 7 MiB.
- **No stall:** another conversation of the session answered in 3.6 ms while three scripts computed, 4.5 ms with none.
- **Times:** a script, send to settled, 84 ms (the first, compiling the wasm, 207 ms); a script with 10 or 100
  journaled calls replays to its next live call in 38 or 45 ms after a reopen.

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
base](https://linear.app/earendil/issue/ERNDL-1295), 2026-11-29 and 2026-11-30; load 2 to 11), the next three
`bench/apply.ts` (2026-11-30, peak load 9.7), the last its `--soak` alone (2026-11-30, peak load 4.5). They predate the
result format and `bench:compare` (below): the runner now rolls out 20 times in a full run (10 quick), and the benches
read a server after a forced collection, so these rows are where p4 stood, and a change is judged by a compare against
main. Since [ERNDL-1250 p4: The agent thing and SessionAgent](https://linear.app/earendil/issue/ERNDL-1250) the probe's
`probe.start` makes a real session in Pi and starts its worker (the sessions plugin stops the worker of a session that
is no workspace), so the skeleton's worker start and its idle worker's memory include that session's harness, holding
and settings: one step up in those figures at the first daily run after it, a new baseline, not a regression. The rows
marked "before the apply compared the bases" were measured before the apply recorded them; since, every apply in a
checkout reads and hashes each recorded base file once (about 21 µs a file; p4's bases are a few hundred files, its own
and the Chord, Durable and pi-ai sources they load), which is the 11 ms of "an apply, nothing changed, the bases
recorded", and a release records none. The server's USS is half p3's: p4's `/v1/server` loads no pi-ai provider and no
plugin but the runner and control (below). Not measured yet: p4's release layout and the phone (`bench/skeleton.ts
--release` runs the release). Measured on p3 (its skeleton's release, 2026-11-21; the list on p3's sessions plugin), the
figures p4's items compare with:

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
- **The server holds only the providers in use** ([ERNDL-1260 p4: providers reimplemented (the login family,
  SessionModels, the model picker)](https://linear.app/earendil/issue/ERNDL-1260)). p3's `/v1/server` re-exported
  pi-ai's `providers/all` (`builtinProviders`) and its providers plugin made every provider at load, so its base server
  bundle held all of them whether the plugin was installed or not (measured on p3 at the push of its login kind,
  `c417ecec7` against `17580b384`, releases, `bench/skeleton.ts --release`, 2026-11-26: the settled server from 72.5 to
  78.1 MiB USS; without the plugin still 80.8 and 87.3 MiB, the base bundle holding them). p4 declares the built-in
  kinds and lists their sign-in methods from a constant list (`plugins/providers/kinds.ts`: ids, names and method
  labels, pinned to pi-ai by a test), and loads a provider at its first use (a sign-in, a request's auth, an account's
  models) through `loadProvider` (`/v1/server`, as a worker loads one), once per load of the plugin. Measured when it
  was built (this checkout's source, three launches each, the settled server after a full collection, slayer, Node
  26.11.1, 2026-12-02, through `heavy.sh test`, so a figure): 75.5, 76.1 and 75.6 MiB USS with every provider loaded at
  the facet's start, 71.2, 73.6 and 71.0 MiB with none; V8's heap 40.5 to 40.6 MiB against 37.7 to 38.3.
  `bench/providers.ts` records a worker's heap with one provider's request code against all of them, and what the
  model lists cost per session.
- **Many workers at once** (the start pass, [ERNDL-1250 p4: The agent thing and
  SessionAccess](https://linear.app/earendil/issue/ERNDL-1250)): whenever the runner changes (a restart, a reload of the
  runner plugin), the start pass starts the worker of every working or sleeping session, at most four at once, so a Pi
  with many sessions doesn't fork them in one moment; a sleeping session keeps its worker up until its sleep is due, and
  nothing caps live workers. On Android that meets the 32-child-process limit unless it is lifted (`testing.md`,
  Android).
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
- **The access index on p4** (ERNDL-1244, `apps/p4/bench/things.ts` at main's S2: 2,000 sessions, 4,250 holds of 100
  agents and 30 persons over in-memory links, each granted Read, asserted on every side; through `heavy.sh bench`,
  slayer, Node 26.11.1, medians of 3 alternated runs with no-op telemetry, counted work from one recorded run; p4
  against main's p3 things plugin; run 7, T1a's round 3; the people rows from T1b's round 3):

  | | p4 | p3 |
  | --- | --- | --- |
  | heap per held thing (target: at most 2 KiB over Chord's own: a bare kind of the same members and ticks, granted Read as p4's holders are) | 15.71 KiB (0.76 over Chord's own) | 15.56 KiB |
  | the 4,250 holds starting cold, and the index's reads for them | 278 ms, 835 reads | 274 ms, 835 reads |
  | one worker's holds starting (its first question cold) | 1.67 ms (0.54 ms) | 1.64 ms (0.52 ms) |
  | a change at the root reaching the last of its 100 agent holders (the index's adopt) | 13.3 ms (14.7 ms) | 13.3 ms (14.5 ms) |
  | a change at a leaf | 0.63 ms | 0.58 ms |
  | a plain workspace made by server code; a removal's first commit | 0.67 ms; 0.18 ms | 0.66 ms; 0.15 ms |
  | a source's cleanup with 50 persons it made (target: under 20 ms) | 1.69 ms | 1.77 ms |
  | a rename reaching 1,000 holders (`name` on every reference): reads, time to the last | 1 keyed read, 66 ms | (before the facts map: 6 reads, 114 ms) |
  | a link elsewhere: time, reads (the linked workspace read again, its link an access fact, its join bringing the count: no keyed read; only that workspace's views asked, since no answer carries a count) | 8.9 ms, 5 | – |
  | the facts map per thing (one entry shared by every workspace linking it; S2's 2,004 links in P's index) | 189 B | – |
  | the picker of a person put into Pi (2,011 parties offered: every person, group and session's agent present) | 175 ms | 148 ms |
  | the owner's picker (every person and group: 62) | 0.23 ms | 0.23 ms |
  | a person in Pi holding 15 groups (10 put into teams, 5 nowhere): the 15 views attaching; time, index reads, rows | 13.2 ms, 72, 66 | 260 ms, 9,452, – |
  | that person joining a group (her 15 views looked at anew): time, reads, rows | 1.4 ms, 87, 67 | 99 ms, 107, – |
  | a leaf commit reaching its holder while she holds them: time, reads, rows | 0.60 ms, 5, 11.5 | 85 ms, 82, – |
  | a leaf commit asking 30 group views that look at it (30 persons there, the group put into its project): time, reads, rows | 0.42 ms, 5, 44.5 | 85 ms, 202, – |
  | a member added to a group of 1,000 while a page has every member loaded | 0.31 ms | 0.53 ms |
  | a person's link (linking's check) of a thing linked in 1,000 workspaces: time, rows | 2.0 ms, 14 | – |

  The p4 heap per hold is 0.15 KiB over p3's: `name` is a member of every reference, accepted as such; over Chord's own
  it is 0.76 KiB, inside the 2 KiB budget. A link elsewhere asks no view outside the linked workspace, and none at all
  in S2 (no view is held on that session's workspace): its time (5.9 to 10.0 ms across rounds 1-3) is the re-read and
  the commit. The picker is carried from main: each call (each keystroke of a search) computes the offered set anew, 175
  ms for a person present in all of Pi; [ERNDL-1248 p4: Lists with paging through the access
  index](https://linear.app/earendil/issue/ERNDL-1248) replaces it with a list. A group view looks for the group only
  where its lines and its caller's meet (keyed reads of the lines, never the caller's region) and follows a commit only
  where it touched those, looking there again with no read: attaching 15 views reads 66 rows, where reading Pia's region
  read 30,854 in the cost audit before (T1b, round 3); a leaf commit with 15 group views costs what one without them
  does, and one asking 30 views that look at it reads the leaf once (65 reads before, measured by hand). Linking's check
  reads the link of each workspace above (the line's depth), not the thing's links elsewhere.
- **Families on p4** (dated: families were replaced by interfaces in ERNDL-1346)
  (ERNDL-1245, the same bench, run against T1a's head in one `heavy.sh bench` run, each side's p3
  column as its control): every answer carries its thing's family member and the member's declaration its config was
  written under (version and fingerprint), and a family's admission reads the server's family-member registry. Heap per
  held thing 15.74 KiB (15.70 before; 0.79 over Chord's own), the facts map 206 B per thing (189 before: the member's
  version and fingerprint; measured while a `defineThing` kind's things recorded their contract's fingerprint, which
  they no longer do: a member without a config records none), the root change and the rename to 1,000 holders within the
  run's noise. A holder of a family's thing (1,000 session agents holding a remote device, Work only) costs 27.57 KiB
  against 25.54 KiB for a plain kind with the family's members and ticks: +2.0 KiB, the admission's and the object's
  reads of the family members' and the store's registries. A family thing's object holds no store reference of its own
  (the store's handle in a registry serves its config reads and writes): one per holder cost about 5 KiB. A family
  member uninstalled with 100 holders of one of its things and 100 of another member's: the last holder sees it
  unavailable after 4.3 to 8.6 ms, ready again after a reinstall 3.6 to 3.9 ms (over runs); 100 re-admissions each way,
  none of the other member's. Heap per round of both, over 100 rounds after 100 to warm up: a pinned median of 9.67 KiB,
  against 0.87 KiB per two plain reloads of the member's plugin (the bench keeps only the medians of its three runs).
  Separate diagnostic runs outside the bench varied from 0.7 to 10 KiB a round; heap snapshots around their rounds found
  no growing p4 object type above their threshold (node counts, not bytes), and replaced member declarations and their
  parts were collected while a holder lived. No accumulating family object was identified, and the excess heap is not
  conclusively attributed; the bench now prints each run's numbers beside the medians. (Earlier runs counted a store
  reference the bench itself kept per reload, about 4.7 KiB, and the test family's build record.)
- **The harness** (`bench/harness.ts`, slayer, the release, Node 26.11.1, 2026-11-30, one `heavy.sh bench` run, peak
  load 7.1; workers: median and max of 10, MiB):

  | What | p4 | p3's old base, recorded |
  | --- | --- | --- |
  | idle, no harness plugin (the release without it: the skeleton's worker) | 16.9; 17.1 | – |
  | idle, the harness open, nothing held | 17.8; 20.0 | – |
  | idle, the bench plugin, its provider loaded on the first request | 18.5; 20.4 | 17.9 |
  | idle, the provider loaded at start | 21.1; 22.8 | – |
  | worker start to the harness resumed, warm (cold) | 104 ms (238 ms) | – |
  | peak in the answer and until settled after it; after the answer | 33.7; 34.2 / 30.8; 31.3 | – / 28.6 |
  | peak in the burst and until settled after it; after the burst | 42.3; 44.4 / 34.1; 35.0 | 41.4 / 33.8 |
  | after the burst: V8 heap resident, live; glibc's arena; native (USS less V8's resident heap) | 20.8, 18.4; 7.9; 13.6 | – |
  | peak while a 3000x2000 PNG is prepared; settled after it | 43.0; 43.6 / 34.9; 35.5 | – |
  | peak while a 4000x3000 PNG is prepared; settled after it | 44.6; 45.2 / 34.8; 35.6 | – |
  | peak in five 4000x3000 PNGs 35 s apart; settled after the last | 44.5; 45.1 / 35.3; 35.9 | – |
  | a bare Node process with the worker's flags; with Durable's image processor made | 8.0; 9.2 | – |
  | a grant change of 1 of 10 kinds applied (p4, p3) | 0.01 ms, 0.01 ms (n 999) | – |
  | heap one installed part keeps (p4, p3) | 1,753, 1,644 bytes | – |

  The harness's own idle share is 0.9 MiB (17.8 against 16.9 without the plugin: its script, Durable opened on the
  store, the registry, the root conversation); the memory test's phases stay within the budget (worst worker 44.4 MiB).
  The image rows (2026-12-01, two runs of the same release, the first given) measure the worker's processor, Durable's
  pi-images on the worker's thread ([ERNDL-1340 pi-images: a small wasm image library, offered by Durable beside
  Photon](https://linear.app/earendil/issue/ERNDL-1340)), on grey PNGs the bench plugin makes before the image rows: the
  worker settles back within about 1 MiB of where it was after the burst (34.1), after one image and after five, so dead
  instances do not pile up. That takes the collection after each burst: an idle worker's V8 may not run one for a long
  time; without it the worker settled about 9 MiB higher in this bench (43 to 44 MiB), and a standalone run of five
  images held two dead instances at once. An image's peak, about 10 MiB over the after-burst level, is inside its tool
  call; the budget is for settled memory, and a larger image may pass it for the fraction of a second it is prepared.
  With Photon in its thread (main before this change, the same bench), one 3000x2000 PNG peaked at 170.3 MiB, stayed at
  168.4 while the thread lived (30 s after the last image) and settled at 40.3 after it exited; a process with the
  processor made read 11.1 MiB against 9.2. From source (as `bench:compare` runs the bench) the same workers read near
  twice these: 34.9 idle, 55.7 at the burst's peak (3 workers, a quick run), which is why the budget is declared in a
  release run only.
- **T1's polish** (ERNDL-1244: the store's runners as Chord persisted jobs, sign-ins read by key, no per-admission
  decision cache; the same bench, the main before it against the polish, 5 rounds alternated in one `heavy.sh bench`,
  peak load 2.9): a source's cleanup with 50 persons 1.77 against 1.74 ms (its "something left" reads changed, the time
  did not); a plain workspace made 0.69 → 0.46 ms and a removal's first commit 0.18 → 0.95 ms: the cut's commit now
  writes a persisted job's run record, and the run's reservation is a commit of its own before it runs (the price of a
  removal that survives a crash and counts it); a family member (families, replaced by interfaces since ERNDL-1346)
  uninstalled with 100 holders of its thing and 100 of
  another member's: the last holder sees it unavailable after 8.06 ms against 4.50 (the reinstall 4.29 against 4.05).
  The uninstall's share is the cache's alone (the commits right before and after its removal, alternated: 4.30 → 8.16
  ms). Counted in the uninstall: the 100 holders of the uninstalled member are re-admitted either way (each object
  rebuilt once), the other member's 100 never are; without the cache their admissions each build a new decision, which
  Chord reads as equal (one comparison each, no rebuild), where the cache handed back the same object. About 36 µs per
  holder on a rare event (a member's plugin uninstalled); no hand-made cache for it.
- **The workspace family on p4** (dated: replaced by workspace kinds in ERNDL-1346; its archiving is the earlier mark,
  replaced by the archive below)
  (ERNDL-1246: makes, the make's two jobs, moving, archiving, `info.app`; the same bench
  in the result format, its p4 side on the item's head, one `heavy.sh bench` run, peak load 3.9, medians of 20 runs, n
  as printed): a new session (a test member with `agent: true` whose `made` makes one thing at S2) reaches its commit in
  0.45 ms and its `made` done in 1.82 ms (the `things.made` job's record and state written in the make's commit, its run
  after it); a plain workspace made by server code 0.49 ms (no job: no part has a hook). Archiving or restoring a team
  with 400 sessions below, 100 `Workspace` holders below it: the commit 3.50 ms, the last holder's new `info.archived`
  3.82 ms, no object built (archived decides no access). `Things.archivedOf` of all 2,000 sessions: 12.3 ms cold, 9.7 ms
  warm (two keyed reads). The own answer (`makes`, `archived`, `app`) per call under 0.01 ms at depths 1 to 4 (one walk
  up the stored path, in memory). A workspace member installed or removed with those 100 holders offered it: the last
  holder's `makes` after 5.05 ms, 189 views asked once (the make catalog differs), no object built. T1's rows on the
  same run: heap per held thing 15.70 KiB (0.76 KiB over Chord's own), a root change to the last of 100 agent holders
  14.6 ms, a removal's first commit 0.90 ms, a source's cleanup 1.75 ms; a family member uninstalled with 100 holders of
  its thing 10.0 ms to its last holder (8.06 in T1's polish run above: the index now also builds the make catalog again
  and asks the views where it differs).
- **The archive** (`bench/archive.ts`, ERNDL-1379; one `heavy.sh bench` run on e2a339b1d, peak load 8.0): the largest
  project of the proof, 10,188 sessions, each made by a person (put in, the maker's ticks), its agent put in and a board
  linked: 10,193 lines, 10,189 things and links, 20,380 member rows, 132,457 tick rows (about 183,000 rows). Archiving
  or restoring it (medians of 10): 3,324 ms to the write's answer (2,924 to 3,472; 3,449 on b5f4a6331), of which the
  World's part of the commit is 7.92 ms; a session's report queued behind it waits as long (3,325 ms): the store's queue
  is held for the one commit. The commit's time is SQLite's and the cache step's per row: the tick rows' update (each
  moves in two indexes holding `archivedAt`) and their read-back are most of it. Accepted as it is (archiving a whole
  project this large is rare); bringing it down is ERNDL-1407 (after ERNDL-1403 and ERNDL-1406, which change the paged
  reads it makes). The archived fold of the project with every session archived (10,188 archived children), as a member
  present there: its opening (to its first page) 94.9 ms (75.9 on b5f4a6331), a session archived until the open fold
  shows it 78.9 ms (each a read of the three statements and the judging), and the heap the open fold holds 1.5 MiB after
  full collections (about 150 bytes per archived child: its row in the fold's source; nothing while closed).
- **Moving a workspace** (`bench/move.ts`, ERNDL-1343, with its quick test `bench/test/move.test.ts`; its prototype's
  one `heavy.sh bench` run, e0f7dc090, peak load 13.2): the archive's project (10,188 live sessions, 512 archived:
  10,701 lines rewritten, 139,229 tick rows). The move to the write's answer 412 ms (393 to 451; about 38 µs a line: the
  statement's three `pathText` indexes and the cached `byPrefix` indexes refiling each line), of which the World's part
  of the commit 3.3 ms with no list open; a report queued behind it waits as long (413 ms). The first move, also
  removing 101 put-ins, 100 tick rows and an invite, 447 ms. With a member's lists open (the project's children, a
  by-place view of every session under the Org, 50 small views elsewhere): 551 ms, the World's part 62 ms on the
  prototype, which rebuilt every open view. The pre-move report on the prototype: the lost set 0.17 ms (two World
  answers), the stored choices naming them 68 ms by the thing's index (40,376 index rows, 20,000 outside the project) or
  43 ms by each session's key (10,188 reads). The built bench measures the report through the sessions plugin's real
  contribution (budget 100 ms), the World's part with 200 workers' `Gives` and with 50 presence askers held below, the
  World's part with lists open now that a move reaches only the views near it (budget 40 ms), and the query runs 1,000
  held `Workspace` objects add to a move (budget 0). The daily run on main records the built range's numbers.
- **The machines** (`bench/environments.ts`, ERNDL-1261): in a team where the person gets answers for 200 things beside
  4 machines, `Machines { workspace }`'s first value, the Agents' Work withheld on a machine until an open picker shows
  it (the picker is one derive over the World's answers: no query runs, counted), the heap one open picker holds (per
  picker, 100 open), and the machine part's `env` per call on a worker beside a direct `new NodeExecutionEnv`. Targets:
  a tick change in well under a millisecond; an open picker under 2 KiB beyond Chord's own; `env` within a microsecond
  of the direct call. No numbers yet: the daily run on main records them.
- **Sessions in lists** (`bench/session-lists.ts`, ERNDL-1276): a team of 50 persons, a project of 500 answered sessions
  and 9 of 20, a sidebar plugin's Selections: a newer answer makes a session the person had read unread, then from
  `MyMarks.set` until all three of their open lists show the read (the project's sessions and its level carry the new
  mark, and the session has left the active sessions under the team), and `markOf` over the level of 500 rows (a
  render pass) with what a pass allocates. Targets: the mark in a few milliseconds (one keyed write and its routed
  splices, no list built again); `markOf` a few microseconds a pass, allocating nothing. No numbers yet: the daily run
  on main records them.
- **The address** (`bench/route.ts`, ERNDL-1254, its addresses the full paths of ERNDL-1409): a navigation as the page
  makes it, the address parsed into a route and its target's address formatted back, over target §21's table of
  addresses, in navigations per second and heap
  bytes allocated per navigation; `--app p3` runs p3's own `routeOf` and `targetPath` (copied into
  `bench/support/route-p3-side.ts`, as p3 keeps `routeOf` to its module) under the same names. The budget: no slower than
  p3 (`bench:compare -- --against p3 route`). No numbers yet: the daily run on main records them.
- **The transcript** (`bench/transcript.ts`, ERNDL-1267; the rules are things-decisions 214): a session of 2,000 entries
  (30 % person messages, 30 % answers with Markdown and code, 40 % tool calls with outputs up to 200 lines) on the
  probe's page, at `PHONE` with the CPU slowed 4 times and at `DESKTOP` unslowed. Targets: opening (the page opened to
  the newest rows painted) at most 150 ms on the desktop and 400 ms on the phone; streaming one growing answer at 50
  deltas a second, the page's script time per frame at the 95th percentile at most 4 ms (desktop) and 12 ms (phone),
  from a CPU profile of the page's main thread sampled every 100 µs, its script samples summed per frame the page drew
  (from one `requestAnimationFrame` timestamp to the next; `bench/support/frame-script.ts`), and no long task over 50
  ms; scrolling the loaded conversation from its end to its start at 3,000 px/s, after a wheel turn left following the
  end, at most 5 dropped frames in 100 on the phone; the page's heap for the 2,000 loaded entries at most 60 MiB above
  an empty session's page; the worker's view mapping per commit (allocation per commit of a 100-entry window). The
  counted rules are tests in every run (`plugins/transcript/test/transcript-view.test.ts`): no row drawn before renders
  again while an answer streams, the streaming row at most once per frame; a new entry renders its own row and those it
  brings into the drawn band, no other; while following, every painted frame is at the end (no more than 4 px short:
  on opening, as an entry arrives, while an answer streams); at most 60 rows in the DOM on the phone; one Durable
  observation per conversation; references, never bytes, for images (a 50-entry window with ten 2 MB screenshots under
  200 KiB). The bench needs a browser (`CHROMIUM_BIN`). No numbers yet: the daily run on main records them. The
  page's base bundle gained 1,791 B gzipped with the transcript's exports (Durable's `ConversationTranscript` and entry
  kinds, the transcript's tokens and registries; 536,384 to 538,175 B, measured as below).
- **The page's fonts:** the UI's Inter (`/fonts/inter/`, every subset by `unicode-range`, cached a day) adds about
  50.7 KB to a first page load in a latin script: 2.4 KB of stylesheet and the 48.3 KB latin file; the other subsets
  load only when the page's text needs them (85 KB for latin-ext, 10-26 KB each for Cyrillic, Greek, Vietnamese).
- **Request waves per open** (`test/open-request-waves.test.ts`, ERNDL-1476): on a phone the server answers a hold in a
  few ms and a round trip to the server costs 30 to 100 ms, so an open's latency is mostly the requests it sends one
  after another, each waiting for an earlier answer. The test delays the page's link 80 ms each way on a quiet fixture
  and counts each open's request waves (the requests the page sends before it reads an answer; one sent after reading an
  answer starts the next): a workspace's link or a crumb to it 2 (its `Locate` and its `Workspace` together, then its
  view's lists; on a phone, then its parent's `Workspace` for General's ticks), a notebook 1 (its row opens it at the
  address naming its view: `Locate` and the notebook with its list together; a reload of that address 1), a typed link
  to a notebook naming no view 2 (`Locate` decides the view, whose hold names its list), a thing's Who may 1, a phone's
  section 1, the phone's places sheet 0, Back within the linger 0 (also to a notebook after its Settings face). Before
  holds named their follows, a list took two waves (`hold`, then `follow` after its answer), Back two, a phone's
  section two the first time. It counts no network round trips: the flow-control window's stalls (an `ack`, then the
  provider's next answer) are not in it, and a page busy rendering can split a wave. First-answer guarantees are Chord's
  tests' (a hold's follow set in its first live state). What keeps the waves there: a hold names the followed members
  its holder reads (`follow`), so its first answer carries them; a held reference keeps following what its holders named
  until released, lingering too; a workspace's address holds its `Workspace` beside `Locate`; a thing's row opens it at
  its final address. A view that reads a followed member its hold does not name pays one more wave.
- **Bytes on the wire:** none measured per action yet. A UI package sets a budget for its common actions (opening a
  session, switching conversations, a streamed answer) and measures it with `chord.link.bytes`. The page bundle starts
  at about 140 KB gzipped for Chord's web client alone.
- **The page's base bundle** (`src/web/page.tsx` built as the server builds it, `buildBase` of
  `@earendil-works/chord/surfaces`, its script gzipped with Node's zlib; ERNDL-1391): 504,638 B gzipped (1,593,812 raw)
  before the page shared React DOM, Marked and the Base UI parts, 521,367 B (1,648,547 raw) after: +16.7 KB, Marked
  and the accordion (Elanor uses the other parts already). A page-wide addition measures against this.

## A kind's numbers

What a kind's benches measure, read from the daily run once the kind lands and reported in its issue, as a table
`| | target | measured |`. A number not measured says "not measured" and why; one above its target says so in bold.

| Number | Target | How | Example |
| --- | --- | --- | --- |
| heap per held thing over Chord's own cost | at most 2 KiB | 200 holders, after GC (no-op telemetry), against the things plugin's bare test kind, the kinds alternated, the median of 5 rounds after a first round apart | p3's `apps/p3/bench/machine-kinds.ts:1-7` (what it measures and how to run it) |
| the worker facet with the part loaded, idle | under 0.1 MiB of heap; the worker within 55 MiB USS | the heap difference after GC; the memory test (`bench/harness.ts`'s worker part, a release run) | – |
| a change reaching the last of 100 holders | under 10 ms | the median, the cold run apart | – |
| opening a thing: the first page | one index read | not measured by a test yet: p3's plans test shows the first page's index (`apps/p3/test/plans.test.ts:179`), and the counted test pins the runs per write, taken after the holds are open (`apps/p3/plugins/notes/test/server.test.ts:480-506`) | – |
| what the view adds to the page bundle | measured, gzipped | – | – |
| the kind's own (a key typed reaching the terminal, one `authorize`) | set in the issue | a bench of its own | p3's `apps/p3/bench/files-page.ts` |

## How to measure

Every package that could regress performance (a hot path, memory per holder, session or worker, startup, builds,
bytes on the wire, anything that grows with data or people) ships benches for what it adds: throughput, latency
(medians, the cold first run apart), memory (settled USS of server and worker, the heap after N operations), bytes on
the wire, and a cost guard test for counted work (`testing.md`). The benches are not run while the package is built,
reviewed or gated: they only have to type-check (`cd apps/p4 && npm run check` covers `bench/**`), and a change that
breaks one fixes it to compile.

### The daily run

Once a day the build machine runs every `bench/*.ts` on origin/main, one after another through `heavy.sh bench`, and
the benches' tests (`npm run test:bench`), and keeps the results per day with the commit they measured (on slayer:
`/home/badlogic/rework-notes/bench-daily/<date>/`, `summary.txt` and one log per bench). A number that got worse is
chased from there: the commits since the last good day, `bench:compare` between them (below), and a fix in an item of
its own where one is needed. It also installs a release and runs its benches (`npm run release:p4:local -- --bench`),
so the 55 MiB worker budget is checked every day.

### Readings

- **Memory:** USS = `Private_Clean + Private_Dirty` from `/proc/<pid>/smaps_rollup` (`uss` of
  `bench/support/memory.ts`, in bytes); PSS from the same file for several processes at once. Read **settled**
  (`settled`, `settledAll`) by the memory test's rule: sampled every 250 ms, at least 12 s after the work, then once
  the USS moved less than 0.25 MiB over the last 4 s, at most 40 s. The 12 s are a worker's memory reducer: it starts
  8 s after the last work (`--gc-memory-reducer-start-delay-ms=8000`, `WORKER_V8_FLAGS`), and what it releases must be
  in the reading: a rule without them (two equal readings 4 s apart) read the harness bench's workers before that
  release, most of the 7 to 9 MiB they read above p3's record (the harness's review, round 2). Where a worker's USS
  sits is `ussByMapping`: glibc's arena, anonymous memory, file-backed pages. A server (`settledServer`) is read after
  one full, memory-reducing garbage collection it runs on the bench's command (`bench/plugins/gc`, which the bench
  installs), and gives two rows:
  - **its heap after a full GC** (V8's `heapUsed` plus `external`, answered by the command), threshold 2 MiB: the
    deciding row for growth in JavaScript and V8 (it moved by 0.7 MiB over 12 runs of the same code on two
    checkouts). Left to V8's memory reducer instead, the same server after the runner's rollouts read about 65 or
    about 95 MiB USS from run to run (10 of 58 runs high, both sides), its V8 heap 51 against 22 MiB, unchanged over an
    idle minute, gone with one collection;
  - **its settled USS**, threshold 12 MiB: what the machine pays, deciding only past glibc arena retention, measured
    +5 to +10 MiB, independent of side and order (12 runs of the skeleton's server on two checkouts, after the
    collection: the process's `[heap]` mapping 19.6 or 24.6 to 30.0 MiB, the V8 heap 22 MiB in every run, unchanged
    over an idle minute and a second collection; the workers' V8 flags `--managed-zone-memory` and
    `--gc-memory-reducer-start-delay-ms=8000` given to the server as well left it in 4 runs of 12). It catches a native
    leak beyond that noise; the heap row catches the finer growth.

  What the two rows decide on is the median paired difference of their readings, not an allocation a change made:
  - native memory outside V8's `external` shows only in the USS row: a 7 MiB SQLite BLOB kept in memory moved the heap
    row by -0.78 MiB and the USS by +7.52 MiB (a 7 MiB `Buffer`, counted in `external`, moved both, +6.22 and +7.02);
  - with the arena's offset between the sides, a native leak is caught reliably only well above 12 MiB: on the four
    skeleton pairs of a same-commit quick compare (the base's USS 8.2 MiB above the head's), +20 MiB added to every head
    USS stayed unchanged, +21 crossed the threshold; +2 MiB added to the heap row stayed unchanged, +3 crossed it. These
    are arithmetic on measured runs, not measured leaks; a change below a threshold flags nothing, so no rerun confirms
    it either.

  A session worker's USS stays its row (with the 55 MiB budget): it moves by under 0.2 MiB between runs of the same
  code.
- **Time:** medians of 20 or more runs, min and max beside them, the first (cold) run reported apart.
- **Allocation per call** (`allocatedPerCall`, recorded by `allocated`): the bytes the JS heap allocated per call of
  a function (what every collection freed plus the heap's growth, through V8's `GCProfiler`), after a warm-up
  measurement thrown away. It counts the synchronous JS heap only: off-heap bytes (a `Buffer`'s contents) and
  allocations the optimizer removes are not counted. Give 10,000 calls or more. One reading can be off by tens of
  bytes per call either way, which is why `allocated` records the median of 5 readings (3 in a quick run). Throughput
  alone misses a small allocation per call (measured on p3: one object per call moved ops/s by 23 %, within the noise;
  this read +32 bytes).
- **Heap:** read settled heap only with no-op telemetry (p4's default; never the in-memory recorder, below), after GC;
  `--no-flush-bytecode` when reading small growth per holder or per operation, and enough operations that a plateau
  shows (`bench/apply.ts --soak` records the heap and the growth per apply out to 1,000 applies).
- **Where:** slayer and the phone; source and release. Name the machine, the Node, the layout, the date and n.

### A bench and the result format

A bench is `apps/p4/bench/<name>.ts`; the folder holds benches only (their helpers in `bench/support/`, the compare
in `bench/compare/`, the benches' plugins in `bench/plugins/`), so the compare runs every file there. Model it on
`bench/skeleton.ts`: launched processes (`support/launched.ts` stops every launched server however the bench ends),
both layouts (`--release <dir>`), each phase timed at the boundary its name says. It records every number through the
recorder of `bench/support/result.ts`, which prints the number's line at once and, at the end, writes all of them as
JSON to the file `P4_BENCH_JSON` names:

```ts
const results = benchResults("skeleton");
const RUNS = results.runs(20, 10);                                 // full, quick (P4_BENCH_QUICK=1)
results.time("server: launch to ready", launches.slice(1), { cold: launches[0]! });
results.memory("idle worker, settled (each worker)", await settledAll(pids), { budget: WORKER_BUDGET_MIB });
results.allocated("a lookup", () => index.get(key), 100_000);
await results.write();
```

- A metric is its name, unit, which way is better, median, min, max, n, the cold run, the threshold a change must
  reach to count, and an optional budget. Units and their default thresholds: `ms` +10 %, `ops/s` -10 %, `bytes`
  +10 %, `MiB` +0.5 (read in bytes, recorded in MiB), `bytes/op` +8, `count` any increase. A bench declares its own
  where its noise needs it, with the same-commit numbers that show why.
- Quick runs take about 10 samples per metric (`runs(20, 10)`): with 3 to 5, a run's median moved by 20 % on the
  same code and a same-commit compare failed. Every value and option is a finite number, and a name and unit are
  recorded once per run: the recorder refuses anything else, and the compare checks the same of the file it reads.
- Names carry no counts (they must match between full and quick runs, and between p4 and p3); one value per process
  where there are several (each worker's USS: the median is the typical worker, the budget reads the worst).
- A bench with a p3 side takes `--app p3` (`support/p3-side.ts`) and records the same names.

### Comparing: `bench:compare`

The A/B of a base ref against a checkout, for chasing a regression the daily run shows. It is not a step of building,
a review round or the gates.

```sh
cd apps/p4 && git fetch origin
heavy.sh test  -- timeout 1800 npm run bench:compare -- --prepare               # builds, not on the bench CPUs
heavy.sh bench -- timeout 7200 npm run bench:compare                          # every bench, full
heavy.sh bench -- timeout 7200 npm run bench:compare -- --quick skeleton      # one bench, quick
heavy.sh bench -- timeout 7200 npm run bench:compare -- --against p3 runner apply  # p4 against p3, same feature
```

- **The sides.** The head is this checkout as it is, built first when its commit or any of its files changed (a
  tracked file's diff or an untracked file: p4 runs from source, but pi-ai has no source exports); `--head <dir>` runs
  a prepared `apps/p4` as it is. The base is a ref (default `origin/main`; fetch first) in the scratch worktree beside
  this checkout, `<checkout>-bench-base` (e.g. `/home/badlogic/p4-1288-bench-base`): made once, moved to the ref's
  commit and built when the commit changed, installed (`npm ci`) only when the lockfile changed. Remove it with your
  own worktree (`git worktree remove <checkout>-bench-base`); the compare never prunes worktrees. `--base <dir>` runs
  a prepared `apps/p4` as it is; `--against p3` runs the head's own benches with `--app p3` as the base (bench names
  required).
- **The scratch is its commit, or it is refused.** The compare uses the scratch only as this repository's own worktree
  registered for that very path: no symbolic link to another one, and the checkout there must use that registration
  (its git directory one of the repository's worktrees, pointing back to the path), so a clone or another worktree
  moved to a path whose scratch was removed by hand is refused, not moved; detached, not a sparse checkout, and with no
  change of any file, tracked or untracked; after the base's build it must still have none. It refuses anything else
  and discards nothing: look (`git -C <checkout>-bench-base status`), then `git worktree remove --force
  <checkout>-bench-base` to have it made again, or move aside what occupies the path. One case comes from the
  repository: pi-ai's build regenerates its model catalog from live data, and when that changes its committed
  `*.models.ts` files every compare against that base exits 1 until main's catalog is regenerated.
- **Preparing.** `--prepare` builds what the compare needs and exits; the compare prepares too when something is not
  built, so it works on any machine. On slayer prepare under `heavy.sh test`, then time under `heavy.sh bench`: a
  build on the bench CPUs holds the bench lock for nothing.
- **One compare per checkout** at a time, `--prepare` included: the compare takes a kernel lock (Chord's
  `processLock`, an abstract socket on Linux) for each checkout or directory it uses: the head's checkout, and the
  scratch or the base directory. A side directory that is a checkout's `apps/p4` locks that checkout, so `--head
  <checkout>/apps/p4` and the default head (or `--base <checkout>-bench-base/apps/p4` and a ref) exclude each other;
  locks are named by the canonical path, whatever the temporary directory. A second compare is refused at once; a
  dead holder frees its locks with it (nothing to take over).
- **Rounds.** 5 (`--quick`: 4, and each bench's quick counts); each round runs each bench once on each side, each run a
  process of its own, the side going first alternating from round to round, so both sides see the same machine. A run
  is stopped after 20 minutes. A run is its process group: it ends when the whole group has (members its leader left
  behind get SIGKILL; a timed-out group SIGTERM, then SIGKILL after 5 s), so nothing of one run is left beside the
  next; work a member moved into a process group of its own is not reached (p4's session workers are, and the server
  ends them). Each run has a temporary directory of its own (its `TMPDIR`), removed after it however it ended. A run
  that fails is reported at once and its bench runs no more; the other benches complete. A signal to the compare ends
  the running group, starts no more runs and prints no verdict (it exits 128 plus the signal).
- **The verdict**, per metric, through the rounds' pairs: per round the head's median against the base's
  (a ratio for a relative threshold, a difference for an absolute one), so a load that hits both runs of a round
  cancels. A metric is **past its threshold** when the median paired change reaches it the worse way (+10 % exactly
  counts, a zero change never). **The planned rounds flag, the reruns decide:** a bench with a metric past its
  threshold runs again, up to 5 more rounds, whether its rounds agreed or not, and the verdict is taken over all its
  rounds; a bench with a regressed metric runs all 5, so a regression is confirmed over all its rounds. **Regressed:**
  past the threshold and all but one in five rounds worse (4 of 4, 4 of 5, 8 of 9, 8 of 10); past it without that
  agreement: **inconclusive**. The median of an even count of paired changes is the mean of the two middle ones, so a
  metric and its mirror (higher is better) get the same verdict. A row decides only on rounds in which both sides
  reported it: a side that ran but left the metric out in some rounds (and reported it in others) is **incomplete**,
  a failure naming those rounds, never a smaller experiment. **Over budget:** the head's worst value in any round above
  the budget, whatever the base. A cold row (one sample per round) is shown and judged but never decides. A metric
  only the head has is new; one only the base has is gone. A metric is its name and unit.
- **Why the reruns confirm:** a few-ms metric moves by up to 15 % between runs of the same code, so 4 rounds all worse
  past 10 % happens by chance (1 in 16 per metric for the sign alone). Measured on the same commit (2026-11-30): the
  paired rule alone failed 1 of 2 valid same-commit compares (the quick one: `apply`'s nothing-changed apply, +12.3 %
  with 4 of 4 rounds worse), and a loaded one with 3 to 5 samples per run flagged 2 rows (quick runs take 10 samples
  since). With the reruns confirming, three valid same-commit quick compares exited 0; one first-pass flag (the
  runner's server after the rollouts, read high in 3 of its first 4 head runs, before the forced collection) was
  withdrawn after 3 more rounds; in the planted compare an unplanted row's first-pass flag was withdrawn the same way
  (+9.3 % after 7 rounds), while every plant was confirmed in 8 or 9 of 9 rounds.
- **A base from before the settling rule:** `settled` waits at least 12 s since the harness's bench landed
  (ERNDL-1265); a compare whose base predates it reads the base's idle worker rows before the memory reducer ran, so
  those rows read lower on the head (the reducer's release in the reading) by a one-time difference, not a change of
  the head's own. Read them against a base that has the rule.
- **What it cannot see:** a change smaller than its threshold, by design; one that shows in too few rounds (a loaded
  machine that slows only some runs: it stays inconclusive; rerun on a quiet one); a cold run's change; and a
  regression in a bench the base does not have (it runs alone). A row whose own noise stays above its threshold even
  after the reruns gets a threshold of its own, declared by its bench with the measured spread as the reason.
- **Exit codes:** 0 nothing regressed; 1 a metric regressed, passed its budget or was measured incompletely, or a run
  failed (it exited non-zero, ran out of time, wrote no results, or wrote numbers that are not finite or a metric
  twice); 2 undecided (a metric inconclusive after the reruns, or gone, or nothing compared at all). `heavy.sh bench`
  exits 3 when the machine's load passed 24 during the run: the compare's own exit code then says nothing, rerun it.
- **Runtime** on slayer (`heavy.sh bench`, CPUs 0-7), with the server read after a forced collection: quick (4 rounds)
  about 9 minutes (544 s, no reruns); full (5 rounds) about 20 minutes (estimated, not run since: 2029 s measured with
  the 32 s waits, which took about 16 minutes of it, and 10 runner rollouts, now 20); a compare that confirms a
  regression runs up to 5 more rounds of that bench (the planted quick compare, with the waits: 2915 s against 1867 s
  for a same-commit one). Preparing takes about 12 to 20 s when the commit changed (install only when the lockfile
  did, then the build).

## Rules

- No work on a hot path that nobody asked for: no walks, copies, compilations or allocations per call.
- Caches are `WeakMap`s keyed by their owner, with a GC test. No module-level strong caches: after a reload they keep
  the old code alive.
- Plugins load whole at start (no `import()`). Keep worker facets small; put rarely used heavy code on the server, not
  in every worker. A heavy library in a worker facet: state its expected cost per idle worker in the plan and bring it
  to Mario first.
- Two plugins inlining the same library load it twice per process: share it through a contract or a registry.
- Open natives (sandboxes, connections) on first use and reuse one per worker; a process or thread per task is
  expensive (code mode's thread per script is decided, as p2's: its cost under "Traps").
- Hot values (streaming text, progress) never go into a table a list reads.
- No new dependency, flag or process without its expected cost stated in the plan; the daily run's rows show it once
  it lands, and a regression gets a fix item.
- No `--enable-source-maps` in workers: Node parses the whole map at the first stack trace (tens of MiB).

## Traps seen so far

| Trap | Cost | Fix |
| --- | --- | --- |
| recording every telemetry span (p2) | 1 GB and a third of a core in 15 h on the phone | keep failed or slow traces only |
| a worker thread per code-mode script (p2; p4 decided the same) | about 9 MiB per script computing, 6 per script waiting on a parked call, held while it runs or waits ("Code mode" above) | decided: the budget is for settled memory; parking or an admission cap would bound scripts at once (not built) |
| several SSH connections opened one after another (p2) | about 2 s on the phone | one connection per worker, reused |
| the worker sharing a bundle chunk with the server | 5 MiB per worker | a bundle per process |
| SDKs loaded from `node_modules` instead of bundled | 4 to 5 MiB per worker | bundled, per provider |
| WebAssembly compiled a second time, optimized | 8 to 10 MiB per worker | `--liftoff-only` |
| a memory reading taken right after work | readings too high | settled readings |
| a list cost measured once after a start | 2.3 ms reported, 0.7 ms real | medians, cold run apart |
| a build credited to the wrong phase (the worker plugins' build is in whichever of the first worker and the first apply comes first) | an 8 ms "no-change apply" that was the build; a first worker that built nothing | time the phases in the order a Pi meets them, the first of each apart, and count the builds when unsure |
| an ordered `inArray`, a count behind a hot column, one index for two lists | every row read, every page sorted | see `chord-practices.md`, Rules |
| measuring heap with the in-memory telemetry recorder | it keeps every span and measurement by design, so retained heap grows with every operation: a false leak ([ERNDL-1289 Each re-admission of a hold retains ~3.7 KiB per holder (leak on regrant and rename)](https://linear.app/earendil/issue/ERNDL-1289)) | settled heap only with no-op telemetry, and `--no-flush-bytecode` when reading small per-holder growth |
| every pi-ai provider loaded in a worker or the server (`builtinProviders`, its generated catalog 7.4 MiB of it) | 12 to 14 MiB per worker, against 1.6 to 2 MiB for one provider (slayer, Node 26, pi-ai's dist, settled USS, 2026-11-26) | a process loads only the providers of its model providers, at their first use (`loadProvider`, `/v1/worker` and `/v1/server`); a worker holds only the models in use, each fetched as its definition (`SessionModels.definition`) |
