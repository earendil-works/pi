# Testing and performance

## Commands

Node 26.15.1 or newer. In a fresh worktree, after `npm ci --ignore-scripts`, run `npm run hydrate:model-data` once at
the root: pi-ai's generated model data is gitignored, and the checks and tests need it. Some tests need `npm run
build`. Which of these a change runs before it lands: [process.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/process.md) "Check".

Tests of This device, Files, terminals and MCP use this machine's pi-env daemon (`piEnvDaemons().local`, `base.md`).
On your own machine run `npm run build:daemon` in `packages/env` to reuse a matching build or compile one with Cargo.
Elsewhere use a prebuilt daemon matching the checkout. The pinned npm release can lag protocol changes in the checkout.
When set, `PI_ROAM_PI_ENV_DAEMONS` points to a directory laid out as pi-env's `bin/` and overrides the local build.
A test that needs a daemon and finds none fails, saying so. No test builds one. A change to This
device or Files runs the environments and Files suites a second time with `PI_ROAM_LOCAL_PI_ENV=1`: This device then
goes wholly through the daemon, the path remote machines take. On Windows every test of This device needs the daemon:
its commands go through it there, and a start without one is refused. A test that pins a mode sets the variable around
its server's start itself.

| Command (in `apps/roam`) | What |
| --- | --- |
| `npm run check` | Biome and TypeScript, `bench/**` included; the root `npm run check` runs it too, beside the packages' checks |
| `npm run check:doc-imports` | every name the docs' code imports from `@earendil-works/pi-roam/v1…` type-checked against the entry points and contracts, each miss with its doc and line (`scripts/check-doc-imports.sh`; prose mentions such as "`X` (`/v1/web`)" are grepped by hand) |
| `npm test -- <files>` | some test files, through the runner ("Running the suite"): the only way to run them, never `node --test <file>`. `--name <pattern>` runs only the cases it matches (Node's `--test-name-pattern`; repeat it for several); `--node-arg <arg>` gives every test process a Node argument (`--node-arg=--import=<hook>`, `--node-arg=--cpu-prof`) |
| `npm test` | the whole suite through the runner (`scripts/test.ts`, "Running the suite" below), the stand-ins included; with `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`, its browser tests too. `npm test -- <files>` runs some files the same way |
| `npm run test:timings` | the whole suite, then its timings written into `test/timings.json` (this checkout's own, gitignored) |
| `PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<chromium> npm test -- <file>` | a browser test (skipped without them); `CHROMIUM_BIN` is Chromium or a wrapper that exits only once its Chromium did (`test/browser.test.ts` checks it) |
| `npm run test:page`; one file: `npm test -- ./<file>.test.tsx` | the page stand-ins' tests (`*.test.tsx`, below), grouped ("Running the suite"); `npm test` runs them beside the rest. A file's path starts with `./` (Node's runner reads a bare `.tsx` path as a pattern). One beside a `.ts` test of its name is `<name>.stand-ins.test.tsx`, a component test `<name>.component.test.tsx` (`test/api-surface.test.ts` refuses `x.test.tsx` beside `x.test.ts`: TypeScript would check only one); `npm run check` type-checks them all |
| a third party's plugin repository: `node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 "test/*.test.ts"`; its page tests with `--import @earendil-works/pi-roam/v1/testing/page` (which loads the register first) | Pi Roam installed as the repository's dev dependency, resolved as anyone who installs it gets it: no `--conditions=source`, so `/v1*` load from Pi Roam's `dist`. Node strips types from no file under `node_modules`, and plugins ship as source, so a test importing another plugin's contract from npm needs the register's hook: it strips the types of an ESM `.ts` (a `type: module` package) or `.mts` there; CommonJS TypeScript fails in Node's own loader, with or without it (`test/testing-register.test.ts`). A facet importing either register is refused at its build (`test/plugin-api-boundary.test.ts`) |
| `npm run test:examples` | the example plugin's tests (`examples/hello`: `pi-roam plugin new`'s output, which `npm run examples:write` regenerates; `test/plugin-scaffold.test.ts` keeps it equal), the server tests with the register hook, the page tests with the page register |
| `PI_ROAM_LOCAL_PI_ENV=1 npm test -- plugins/environments/test/*.test.ts` | a suite with This device wholly through pi-env's daemon |
| `node --conditions=source --disable-warning=ExperimentalWarning plugins/<p>/test/mutations.ts --rule=<rule>` | the mutation check |

## Running the suite

`npm test` runs every test file of apps/roam (`scripts/test.ts`, its plan `scripts/test-plan.ts`), one process per
file except for slow cases and grouped stand-ins. What it does:

- **As many at once as the machine takes, in one pool:** each job takes its share, a test file 1/n where n is half the
  CPUs (a file's process uses about two at its busiest: its server, workers and esbuild), a browser file 1/m where m is a
  third of them, both bounded by memory (1.5 GiB a file, 2.5 GiB a browser file). Browser files start with the rest, so
  no kind of file waits for another's last one. More is slower: on 24 CPUs 12 at once ran fastest, 16 and 24 only made each file slower. Set
  them with `--concurrency`, `--browser-concurrency`, `--heavy-concurrency`, `--groups` or `PI_ROAM_TEST_CONCURRENCY`.
- **Longest first**, by the seconds `test/timings.json` records for each file, else by an estimate from its source (its
  cases, a browser case the most), so no long file starts last. The file is each checkout's own (gitignored);
  `npm run test:timings` records a run's into it.
- **Shards:** `--shard <i>/<n>` runs the i-th of n parts of the files, each file in one part, the parts about as long:
  one run over n machines (GitHub's runners).
- **On GitHub** (`.github/workflows/pi-roam-tests.yml`) the suite runs over 24 shards with browser tests, in the runners'
  own Chrome. `test/timings.github.json` spreads the shards evenly; `scripts/github-timings.ts` rewrites it from a run's
  logs when they drift apart (its head says how).
- **The pi-env daemon** is put in place before the run where the checkout has none (a fresh worktree): a kept build of
  the same sources is copied, else cargo builds it. Without it about 20 files fail, some after minutes of waiting.
- **Slow cases** (rule 3, "Slow cases": a title ending in ` (slow)`, a case that waits out a real product bound) run
  beside the main pool from the start, one job per file (`<file>.slow`, `--test-name-pattern`); the rest of the
  file skips them (`--test-skip-pattern`). Both jobs run the file's hooks; the timings record their sum. With
  `--name` or `--serial` there's no separate slow job (`--record` refuses `--name`).
- **Heavy files** (a line `// roam-test: heavy` in the file: end-to-end files that launch a copy of Pi Roam or apply with
  builds) run at most a few at once. `test/command.test.ts` also limits the command cases in each job to half the
  available CPUs (at least two cases): each starts its own processes, and too many simultaneous server builds run past
  the command's start limit.
- **Browser files** (a file that reads `BROWSER_SKIP`) take a larger share of the machine when browser tests are asked
  for; without, their browser cases skip.
- **A change's tests:** a change runs a minimal set of test files picked by hand, the gating tests at its landing,
  and the whole suite once after it landed, its reds fixed forward (process.md "Check"). `--changed` stays for a
  wider run when one is wanted.
- **Only what a change needs** (`--changed`; `scripts/test-changes.ts`): every non-browser file and
  stand-in runs, but of the browser files only those the change needs. All ordinary browser files run for a change
  to the base (`src/` except the page stand-ins in `src/api/v1/testing/page/`), Chord, Durable, the browser harness
  (`test/browser*.ts`), the runner (`scripts/test.ts`, `test-plan.ts`, `test-changes.ts`, `test-temp.ts`) or Pi Roam's
  dependencies (`package.json`, the lockfile). Otherwise: each changed browser file, each changed plugin's own browser
  files (`plugins/<p>/test/`) and those importing a changed plugin or test helper, directly or through other files
  (relative imports and `/v1` package paths). For the shared test code (`test/` and the page stand-ins), the graph
  also follows test plugins loaded by literal folder (`test/plugins/<name>`). A change to `test/coding-stand-ins.tsx`
  alone picks no browser files: only stand-ins import it.
  **Exception:** the three hot-swap lanes run together only for changes to plugin
  loading, facet builds or applies in the base or Chord, the runner plugin, the probe, its test plugins or the lanes
  themselves ("Hot swap"). The controls follow the ordinary rules. A browser file left out still runs its other cases.
  The change is `--range <a..b>`, else the merge base with origin/main to the working tree; the run prints which
  browser files it picked and why. A plugin's page also shows other plugins' code that no import names (the chrome,
  a kind's row in another app), so every landing is followed by one run of every file, browser files included.
- **Another order** (`--shuffle <seed>`): every file's suites and cases run in an order made from the seed (the same
  seed, the same order): it shows a case that counts on one before it, and state a case leaves for the next that only
  the server's memory has ("Page tests keep their server"). A run that fails is repeated with its seed; with
  `PI_ROAM_KEPT_SERVERS=off` beside it, every page case has a server of its own: red with kept servers, green without is
  a leak.
- **Files in parts:** a file of many long cases alike (a case per built-in plugin, `test/hot-swap-alone.test.ts`) says
  `// roam-test: parts <n>` in a line of its own and makes its cases of `inThisPart(items)` (`test/test-part.ts`): it runs
  as n jobs, side by side or on other shards; one of many different cases takes `const it = inParts(each)` of `node:test`'s `it` instead
  (`test/command.test.ts`). Its slow cases go in parts too. No single file may be a run's floor: split one that takes over about two
  minutes (first ask what it does twice).
- **The page stand-ins grouped:** the other `*.test.tsx` files are packed into a few groups, each one process
  (`scripts/stand-in-group.ts`, a suite per file), so jsdom, React and the register's compiles load once per group instead of once per file
  (the stand-ins took 151 CPU-seconds instead of 569). `--ungrouped` runs each in its own process.
- **Component tests grouped:** the `*.test.tsx` files that import `/v1/testing/component`, themselves or by a helper
  ("Component tests in a browser") are browser files: skipped without browser tests asked for, counted against the browser limit. Those with the
  same test plugins share a process (`scripts/component-group.ts`), so the bundle, the Chromium and the server start
  once. A process costs about 20 CPU-seconds and 10 s before its first case, a case 0.25 and 0.4 s: 25 files with 175
  cases took 43 CPU-seconds and 74 s in one process, 83 and 33 in three, 131 and 25 in five. So a group runs for about
  two minutes (`--component-seconds`), by the files' recorded seconds. A failure names its file and the command that runs
  its case alone. `--ungrouped` runs each file in its own process.
- **One build of each facet a run:** every job shares the run's facet build cache (`PI_ROAM_FACET_CACHE`, read by
  `src/api/v1/testing/facet-cache.ts`; Chord's decision "A facet build cache for test harnesses"), a new folder made
  for the run and removed when the runner exits, however it ends (one the caller set is used as it is and kept). A
  facet of the checkout's built-in plugins one test server built serves every later one, in any process, while every
  file it read holds the bytes it read; a copy of a plugin builds every time, and so does a test plugin a test server
  loads (it finds them through a root of links it makes per server); `pluginFacet` and `testPlugin` take a test plugin
  from the cache. Its contract is the build memo's: a test never edits the checkout. A file run outside the runner builds its own
  facets. As on a running Pi, the builds check Node imports against the names of the modules the server and worker
  loaded (`SERVER_MODULES`, `WORKER_MODULES`), without bundling those modules to read their names. The page resolves
  packages differently: Chord reads the page's names with browser conditions.
- **A temporary folder of the run's own:** every process the runner starts gets `TMPDIR` (and `TEMP`, `TMP`) set to a
  new folder under the user's cache folder (`~/.cache/pi-roam-tests/`, `~/Library/Caches/pi-roam-tests/`,
  `%LOCALAPPDATA%\pi-roam-tests\`), removed when the runner exits; a run killed hard leaves it for the next run's start
  (below). A system
  temporary folder holds whatever every program left in it (35,000 entries on one machine), and esbuild lists every
  ancestor folder of a file it bundles in full, once per build: a test server building a copy of the plugins under it
  took a second or more per plugin, against 30 to 100 ms elsewhere (the vanilla files: 18 minutes and 20,500 CPU-s
  before, 4.4 minutes and 3,900 CPU-s after). So run test files through the runner (`npm test -- <files>`), not
  `node --test <file>`. The mutation runner (`test/mutate.ts`, rule 12) uses the same helper (`scripts/test-temp.ts`):
  its copy of Pi Roam and the tests it launches use one temporary folder per run, removed at exit.
- **No process outlives its run:** a launched copy's supervisor (`src/supervisor.ts`) detaches into a session of its
  own, out of reach of the job's process group, and would outlive a job that timed out or a run that was stopped,
  with its server and workers. So before a run's folder goes, every process the run launched ends
  (`scripts/test-temp.ts` `endRun`), chosen by evidence of the launch only:
  - on Linux, its environment: `TMPDIR`, `TEMP` or `TMP` (everything a run starts inherits them) equal to or under
    the run's folder, or `PI_ROAM_TEST_JOB` naming one of the run's jobs (`<folder>/job-<n>`); no other variable
    (`OLDPWD`, `PWD`);
  - a launched copy's supervisor, by its whole command line as `src/bin.ts` `startedOn` launches it: Node, its flags,
    `src/supervisor.ts` (`dist/supervisor.js`), a data and a state folder under the run's folder, then the same
    install's `src/bin.ts` (or `dist/pi-roam.js`) with `server` and maybe `--port <n>`, `--host <address>` and
    `--public-host <name>`, in that order; the only evidence on macOS (`ps`, no environments);
  - the descendants of those (a supervisor's server and workers), reached only through processes that still have
    the start the scan saw.

  Never a process that only names the folder (its working directory or arguments: a person's shell, editor, `diff`
  or `tail -f`), never one with a controlling terminal (a run's are all detached). Each gets SIGTERM once (a job's
  process group once too, whether its limit or the runner's stop came first), SIGKILL 5 s after its SIGTERM (also
  one sent before the run's end), and each signal only while the pid still has the start the scan saw, checked
  right before it: that narrows a reuse of the pid, it can't rule one out. A scan whose starts can't be read
  signals no one new; `ps` counts only when it says nothing on stderr. The run's end sweeps until two scans in a row
  find nothing; a folder whose processes did not all end, or that it couldn't list or check, stays, named on stderr.
  On Linux a timed-out job's leftovers (its `PI_ROAM_TEST_JOB`) get their SIGTERM at the job's end and their SIGKILL 5 s
  later, also those its group's SIGTERM already reached; one found only then gets its SIGTERM and a grace of its own. A run killed hard (SIGKILL) leaves its folder with an
  `owner` file naming its runner (pid and start as the system says it): the next run's start ends the run's
  processes and removes the folder once that pid no longer runs or has another start (on Windows, which says no
  start, once the pid no longer runs); an owner file it can't read or parse, or an owner it can't check, keeps the
  folder; a folder without the file (an older runner's) goes a day after its last change; a link named like a run
  is never followed. Not reaped: on macOS a launched copy's server whose supervisor is gone, and anything else that
  left its job's group; on Windows nothing. The mutation runner (`test/mutate.ts`) gets the same through
  `setTestTemp`, SIGINT and SIGTERM included.
- **Node's compile cache** for the test processes (`NODE_COMPILE_CACHE`, else `node_modules/.cache/node-compile`
  at the repository's root): a test process loads about 5,000 source files and starts in about half the time warm.
  A session worker uses `cacheDir/node`. On a fresh checkout page server, `openPage` links just `node` to a compile
  cache in this run's temporary folder (`PI_ROAM_TEST_WORKER_CACHE`), even for `ownServer`. A copied plugin,
  `builtIn` or recorded bases keeps it private. Node checks the source on each load (`test/worker-cache.test.ts`):
  workers still fork and evaluate their modules afresh. Outside the runner nothing is shared. The runner's
  tests (`plugins/runner/test/runner.test.ts`) do this for real and stand-in workers alike: each still forks, and the
  stand-in takes the real control messages from `test/worker-control.ts` without loading the server's whole API.
- **Compiled server facets.** In a checkout, `testServer` without a `dataDir` shares Chord's `CodeCache` across
  the run, including through `restart`. It keeps V8 code by plugin, facet and source digest, never the evaluated
  plugin, its objects or its store. Every worker still uses its Pi's own `cacheDir/v8`. For tests of the cache itself
  (misses, eviction, permissions), pass a fresh `dataDir` so the server keeps its own too (`test/server-code.test.ts`).
- **One process per job, including the reporter.** The runner starts a single file directly, a stand-in group through
  its entry (`scripts/stand-in-group.ts`). Both write synchronously to the job's log (`--logs <dir>`, by default a temporary
  folder). With Node's default process isolation, force exit can drop the last events on the pipe from the child
  before even the reporter sees them. The runner prints a line per job, the failed jobs' logs and the spec reporter's
  totals. Use `--name` to select cases, never `.only`: Node honours it in a file run directly.
- **Exit and time limits.** Node ends the process after the tests and hooks (`--test-force-exit`), even with an open
  socket or timer. The case timeout is 120 s (rule 3). The whole job has a separate hard limit (`--file-timeout`,
  1800 s by default), also for a hang outside any case. At the limit the runner sends SIGTERM, then SIGKILL 10 s
  later if needed, to the job's process group (on Windows, just the job's process).

**A grouped stand-in file** shares its process with the other files of its group, one file after another: their module
state and globals are one. Its root-level hooks run for its own cases only (each file is a suite of its group). So a
stand-in file:

- leaves no state behind: no module-level value another file reads, no global (`window`, `document`, `globalThis`,
  `process.env`, a prototype) changed and not restored, no listener on `process`, no timer or interval running, no
  page left open (every case closes its page, as "Closing" says);
- never counts on loading a module first (the register loads React DOM with the first window, for every file).

A grouped case that times out prints the waits it began as one run alone does, and its waits end with it: none polls on into the
next file's cases ("Waits", `test/timed-out.test.ts` "a grouped run of page stand-ins").

**Other suites in a gate.** Chord's suite (on Node 24, and its node, surfaces and store tests again on Node 26) runs
only when the change touches `packages/chord`, a workspace package Chord depends on (its `package.json`'s
dependencies, followed through theirs: today pi-schema and pi-telemetry) or the lockfile: `node
scripts/test-changes.ts chord --range <a..b>` says whether, and why. p2's tests no longer run in the gates.

When a grouped file fails and passes alone, a file before it in its group left something behind: `npm test --
--ungrouped <files>` runs them one per process. `npm test -- --serial` is the serial run (one process at a time, each
file whole: nothing grouped or moved to the slow lane; rule 9).

## What runs where: the tiers

A plugin's tests live in `plugins/<name>/test/`; no build reads it and no release ships it. The base's own tiers are
in [base.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/base.md). What a test may import:

| | built-in plugin's test | third party's test |
| --- | --- | --- |
| `/v1*`, `/v1/testing`, its own files | yes | yes |
| by relative path: the shared helpers under `apps/roam/test/` (`test/until.ts`, `test/page-tools.ts`, `test/sessions-server.ts`, `test/harness-world.ts`, ...: built on `/v1*`, `src/` and Pi Roam's own test plugins, never on a plugin's files); never another plugin's files (`test/api-surface.test.ts`) | yes | no |
| Chord directly | `NodeSqliteDatabase`, for a plan test | no |
| Testing Library (`@testing-library/dom`, `@testing-library/user-event`), with page stand-ins | yes | yes (optional peers of Pi Roam: the plugin's repository installs them with `jsdom`) |
| another plugin's contract installed from npm (`.ts` under `node_modules`) | no (a built-in imports another's contract through `/v1/<plugin>`) | yes, with `--import @earendil-works/pi-roam/v1/testing/register` ("Commands") |

| Tier | Helper | What is real | Who has it |
| --- | --- | --- | --- |
| a facet alone | `testPlugin(root, { kind: "server" } \| { kind: "worker", session }, ctx)` | one facet as production builds it, beside the base's core (on the server, the things layer too); other plugins as `stubs` (`t.unserved()`; another plugin as it ships: `pluginFacet`) | `/v1/testing` |
| a kind on the server | `kindServer(plugin, Kind, ctx, beside?)` | the kind's server facet beside the things layer's core facet and the places test plugin (`Place`, what `workspace` makes), counted, on SQLite; `things` is `thingsStore`'s | `/v1/testing` |
| the things layer | `world(ctx, facets)` (`test/things/world.ts`) | the things store and the World, with the test kinds (`test/things/kinds.ts`) | built-in |
| a harness part in a conversation | `testHarness(server, { plugins }, ctx)` on a `testServer` | the session's worker in the test's process, linked to the server: the plugins' worker facets as the server ships them, the sessions plugin's holding (`held`), Durable with code mode; a fixture's settings and a faux model the test drives (`respond`) and reads (`results`, `sections`: what the model received); `reload`, `restart`, `close` | `/v1/testing` |
| the harness runtime | `harnessWorld(ctx)` (`test/harness-world.ts`; the harness plugin's own tests: `plugins/harness/test/world.ts`, on its module) | a worker host with stand-in `HeldThing`s and settings the test sets, on a sessions server (`test/sessions-server.ts`) | built-in plugins' tests (harness, sessions, environments, tools, prompt) |
| end to end | `testServer({ plugins, admin?, sharedRoot?, recording? }, ctx)` (`recording: "recorded"`: the server's telemetry in memory, a metric's sum read with `count(name)`, as `plugins/backup/test/e2e.test.ts` counts the catch-up's walks; none by default; `admin: { folder }`: a device policy folder of the test's own, trusted as the test's user's; none by default, the machine's `/etc/pi` never read; `sharedRoot`: a shared plugin root of the test's own, in one stack after the Pi's own `userRoot` as `pi-roam server` lays out the two owner roots, so a name both hold loads from the Pi's own: `plugins/docs/test/server.test.ts`); for a kind, `kindE2E(edited, ctx, plugins?, options?)` (`test/things/kind-e2e.ts`) | the real server in-process, real workers, `apply`, `restart`, `client`, `token`; This device's home (`home`) in the server's own temporary root; the server puts uploads and sessions' scratch folders under that home, ignoring the Windows profile's `LOCALAPPDATA` | `/v1/testing`; `kindE2E` built-in |
| a kind implementing an interface | its contract's case set from `/v1/testing`, called with a setup: `machineConnectorCases(name, setup)` (a machine kind's connector, `Machine`), `modelProviderCases` (`ModelProvider`; `request` for a provider whose auth is per model), `vaultBackendCases` (a vault's key custody, `Vault`) | the cases every implementation must pass, as `describe`/`it` | `/v1/testing`; models `plugins/environments/test/machine-kit.test.ts`, `plugins/providers/test/model-provider-kit.test.ts`, `plugins/secrets/test/vault-kit.test.ts` |
| the page, stand-ins | `pageStandIns({ tree, people, groups, selections, serve, kinds, workspaceKinds, filePolicy, publicBase, publicHost, builtIns, facets, components, address, viewport, sizes }, ctx)` (`*.test.tsx`) | the plugin's own components and every `/v1/web` hook in jsdom, on a real page host linked in memory to a stand-in server the test seeds and changes live: milliseconds a case ("The page, stand-ins" below) | `/v1/testing/page` |
| the page | `openPage({ plugins, as, viewport, colorScheme }, ctx)` | a `testServer` plus headless Chromium, signed in through the real sign-in; both serve the file's next page test too, proved clean ("Page tests keep their server") | `/v1/testing` |

Never pass a built-in's folder in `plugins` too: discovery refuses it as a duplicate
(Chord's `src/node/plugins/discover.ts`).

**Plugins under test** are repositories: each directory in `plugins` is linked into a root of their own, so one with
`chord.plugins` loads every plugin it lists, one without loads as one plugin (its facets at its top or in `src/`), and
the Plugins tab and `server.plugins` name each by its folder's path there (`polls`, `acme-suite/stats`;
`ids.pluginPath("polls")` in a test). The plugins under test are required (one that fails fails the start); a plugin
meant to fail alone goes in `dataDir`'s `plugins/` (the owner's root). `leaveOut` names built-in folders
(`["radius"]`); a name that isn't one is refused. A built-in left out (or missing from a `builtIn` copy) is no longer
required, and a required plugin's `requires` skips it (`omitted`, read from the checkout's manifests).
The server gives Chord the built-in root with `only` naming the folders to keep: the checkout's plugins keep their
paths, so the run's facet cache serves them even when different servers keep different plugins. Leaving out
the chrome (a component test with its own page root) also has the server serve Chord's `LocaleChoice` with no pick:
every page holds it from its start, and on a Pi only the chrome serves it.

For which plugins to keep and which to copy, see [Fast tests](#fast-tests).

**A `builtIn` copy** (a copy of `apps/roam/plugins/` a test edits) is the server's built-in root and also where its
contracts come from: `testServer` writes Pi Roam's contract patterns (`@earendil-works/pi-roam/v1/<plugin>`,
`/v1/<facet>/<plugin>`) into the copy's `package.json`, rebased onto it, and builds against that. So the copy's plugins
import the copy's contracts: an edit of a copied contract marks the plugins that import it, and every build finds them
in a root watched from the start. Without that, they would import the checkout's, outside every root: an edit of the
copy's would reach no importer, and the first apply would build every plugin again (a folder a build's start did not
list counts as changed). A plugin left out with `leaveOut` doesn't run or ask for discovery, but its contract is still
a file of the root: editing it or changing its directory's listing marks its importers.

**The page base kept per run**: the first `testServer` in a process keeps its page base for every later one
(Chord's `BuildMemo`); plugin facets use the run's facet cache. `starting` shares both caches. For the checkout's
browser entry without a custom tsconfig, the first build also serves other processes of the same run. The runner's
private temporary folder (the parent of `PI_ROAM_TEST_JOB`) holds the bundle by Node and esbuild versions, working
directory, entry, platform, prefix and ordered resolution conditions. A new process checks the bundle's checksum
and the bytes of every recorded input before reuse. Simultaneous first builds can each publish a complete bundle;
a missing, damaged or stale one means a fresh build. Never keep this folder across runs, including in CI.

Guarded checkout servers also share successful browser host export lists in this folder by checkout path, Node and esbuild versions, platform, conditions and specifier. These lists have a checksum but no input hashes: keep the checkout and dependencies unchanged for the run. Copies, hot swaps and the host packages probe read their own names.

The contract: a run never edits the checkout (a test edits a copy). For a fresh `testServer` with the checkout's
own plugins and no recorded bases, Chord lists the built-in root once instead of watching it at every start.
One guard per test job watches `plugins/` instead: a change fails the job straight away, naming the file. Rerun
after the edit. A linked tree, a `builtIn` or `shipped` copy, a test plugin outside the checkout, `dataDir` or
`bases: "recorded"` keeps the normal watches. Other roots, including the test's `shippedRoot` and `userRoot`,
always stay live: a plugin added after startup can be applied.

The harness also checks the page base at each process's exit: a kept base's input outside
`node_modules` that changed or is gone fails the process, naming the files. So a developer's edit made during a run
reaches the test processes started after it, and fails the test processes then running whose base read the file (at
their exit, though their tests passed: their results may come from the old base); rerun those files. The check sees
only those inputs: an install, a changed `package.json`, tsconfig or link, or an edit undone before the exit goes
unseen, so a run leaves the checkout's dependencies as they are too.

**People in a test.** On `testServer` or `openPage`, `person(server, { name, in?, role? }, ctx)` (`/v1/testing`) makes
a person, given `role` (Editor by default) in each workspace of `in` as the owner would by hand, and
`owner(server, ctx)` names the machine's owner;
both answer the principal a client, a token or a page signs in as (`openPage({ as: owner, … })`). `kindServer` makes
its own (`n.person`). For more than people (things, workspaces, roles, switches, invites, groups and their rows), a
test writes and reads the things layer as server code through `thingsStore(server.host, ctx)` (`/v1/testing`'s
`TestThings`: the writes take the things store's own arguments, no caller checked; the reads answer its rows), never
the store itself.

## Helpers

| Helper | Where | What |
| --- | --- | --- |
| `until(member, done, ctx)` | `/v1` | waits until a watchable passes `done` (not after a call on the same reference) |
| `person(server, { name, in?, role? }, ctx)`, `owner(server, ctx)` | `/v1/testing` | a new person given `role` (Editor by default) in `in`'s workspaces; the machine's owner (`test/identities.test.ts`) |
| `ids.workspace("w1")`, `ids.session`, `ids.thing("t1")`, `ids.thing("d1", DocumentKind)`, `ids.person`, `ids.group`, `ids.kind`, `ids.epochMs`, `ids.view`, `ids.folder`, `ids.conversation`, `ids.model`, `ids.entry`, `ids.plugin` (a declared plugin name), `ids.pluginPath` (Chord's name of a plugin), `ids.signIn` | `/v1/testing` | a test's ids, typed as the code's (types only: each answers its text, but `ids.folder`, minted as a placed folder is: joined, its schema checked, so a folder the machine would spell otherwise is realpathed first; `test/ids.test.ts`) |
| `within("what", ctx)` | `/v1/testing` | names a wait (no deadline: a case that timed out prints the waits it began) |
| `eventually(probe, done)`, `collected(refs)` | `test/until.ts` | polls what no watchable shows; GC check |
| `hotSwapProbe({ lane, plugins }, ctx)` | `/v1/testing` | a plugin applied again and again on a real server, worker and page: every replaced generation collected ("Hot swap" below) |
| `kindServer(plugin, Kind, ctx, beside?)`: `host`, `world` (`KindServerHost`: `path`, `errors`, `reload`, `stop`), `things`, `pi`, `person`, `workspace`, `thingIn`, `role`, `holding`, `granted`, `holders`, `count`, `reload`, `giving`, `worker`, `close` | `/v1/testing` | a kind's setup, each with its doc comment |
| `runTool`, `toolNames`, `refused(promise, code?, key?)` | `/v1/testing` | a part's tools; a refusal's code and message key |
| `thingsStore(host, ctx)` (`TestThings`) | `/v1/testing` | the things layer written and read as server code, for a case's setup and its checks: makes, removals, archives, moves, roles, switches, people, groups, invites, facts and marks of any kind's rows; rows by key. What production code reaches (`Things`, `People` from `/v1/server`: `answerOf`, `archivedOf`, `nameOf`, ...) a test reaches the same way, in a root; the machine's owner is `owner(server, ctx)` |
| `pluginFacet(dir, kind, ctx, { root? })`, `builtInPlugin(name)` | `/v1/testing` | another plugin's facet built as a Pi builds it, to load beside yours (`kindServer`'s `beside`, `testPlugin`'s `stubs`): a test reaches another plugin through its contracts only. Found as its root finds it: `root` when given (a repository's plugin `<repository>/<plugin>`, as `workerScripts(root)` names it), a built-in in the built-in plugins' root, else its folder as a root of its own |
| `Place`, `TEST_PLACES` | `/v1/testing` | the places test plugin: a workspace kind holding things, people and workspaces (`testServer({ plugins: [TEST_PLACES] })`) |
| `BY`, `editorIn`, `kindServerOn`, `Person`, `refusalKey`, `workerObjects` | `test/things/kind-server.ts` | a kind's tests' helpers only built-ins use: the kind server's maker and its person made an Editor, its variant with the whole test host and a choice of telemetry (a bench's), a person's principal, a refusal's key, the session's objects a part gets |
| `recorded`, `first`, `pages`, `assertPlans` | `test/things/plans.ts` | query plans |
| `testModelProvider`, `TEST_MODEL_PROVIDER`, `callAnswer`, `callsAnswer` | `/v1/testing` | a faux model provider, its script's answers texts, a tool call or a round of them ([recipes.md](recipes.md)); also an image model (`faux-image`, one PNG) and a classifier model (`faux-classifier`, fixed answers) for tools that call them |
| `testHarness(server, { plugins, settings? }, ctx)`: `held`, `respond`, `harness`, `ask`, `results`, `sections`, `reload`, `restart`, `close` | `/v1/testing` | a part with an agent on a faux model (below, "The part with an agent"; `test/test-harness.test.ts`) |
| `pageWorld({ plugins, as, viewport, colorScheme })`: `store`, `thing`, `person`, `group`, `workspace`, `role`, `hide`, `rename`, `recordFrames`, `holds`, `probe` | `/v1/testing` | a page test's world: a test server with the plugins under test and Team, a `Place`, its person by role (owner, guest, a rung); real data written as server code; what the page holds. One plugin under test is the page's root, a probe (the chrome and home are left out): `probe(name, params)` opens `/w/<w>?probe=<name>&w=<w>&…` (Team unless `params.w`), and the probe reads `probe`, `w` and its own params from the query to draw the component under test. A probe page has no page decision, so it doesn't resolve an arrival address (`/at/…`): a move from it stays at the arrival address the open pushes, and a test that needs the canonical address after a move uses a chrome world (`paging(…, { chrome: true })`) |
| `onPages`, `EVERY_ROLE`, `DESKTOP_LIGHT`, `LOOKS`, frame recorder and gate (`recordFrames`, `sentHolds`, `gateFrames`, ...), `recordAttribute`, `recordHistory`, `historyMoves`, `at(page, path)`, `pathTo`, `press`, `THINGS_PROBE` | `test/page-tools.ts` | a component's browser runs on the things probe (one per page person, `EVERY_ROLE`, or the one run its case needs); what the page sends; history calls; wait for an address; a click on what is drawn for good |
| `paging(who, fn, { viewport, chrome, plugins })` | `test/test-app-page.ts` | a page on the test app's tree (`chrome: true`: the real chrome) |
| `codingStandIns(options, ctx)`, `agentsStandIn(sessions, opens?)`, `agentRow(session)` | `test/coding-stand-ins.tsx`, `test/agent-stand-in.ts` | the coding app's world on page stand-ins (Pi > p3 > Deploy fix, the chrome's frame), for the coding plugin's tests and those of plugins drawn in its frame (the subagents'); a session's agent thing, its lists and choices written as the sessions plugin writes them ("The page, stand-ins") |
| `sessionsServer`, `asAgents(host, session, fn, ctx)`, `agentThingOf` | `test/sessions-server.ts` | the sessions plugin on a kind server (the sessions plugin's own tests: `plugins/sessions/test/sessions.ts`, on its module); what a session's agents do to their agent thing, through its contract |

**Switching plugins in a test**: a test turns a plugin off or on as the owner's surfaces do, through the server's one
change queue: `(await t.host.registry(ServerRuntime, ctx)).value.plugins.change({ kind: "switch", request: { plugins:
["acme.x"], on: false } }, ctx)` answers `refused`, `delivered` or `owed` (`test/plugin-changes.test.ts`, "switches on
Pi Roam's server"); the owner's `ControlPlugins.switch` adds each plugin's state after
(`plugins/control/test/switches.test.ts`).
A plugin off from the start goes into the Pi's `pi.json` before the server starts (`{ "plugins": { "off": ["acme.x"] }
}` in `t.dataDir`), or `leaveOut` drops a built-in's folder altogether. `test/optional-off.test.ts` keeps every optional
built-in removable: each left out, and each switched off with `others: "leave"`, the owner's page still draws the shell,
home and the Plugins page.

A things module's test imports `@earendil-works/pi-roam/v1` first.

A test writes its ids through `ids`, never a bare literal where a brand belongs (the compiler refuses one: names.md
"Ids, keys and fields"); a key comes from its key function (`partyKey({ kind: "person", person })`), a constant from its
owner (`NO_PARENT`, `NO_TIME`). `/v1/testing` is not available to a plugin's facets, a test plugin's included: a test
plugin makes its ids where they come in (the page's address, a command's text), with one cast and its why. A test
plugin (`test/plugins/<name>/`) is bundled as any plugin: what it imports by path, also through a shared helper,
becomes its own copy, so it takes the base's code through `/v1*` and nothing `/v1*` reaches by path (a second page host
no page binds; `test/api-surface.test.ts`). A value only the base names comes from the test (`floodHeld` hands
`test/plugins/held-flood` the hold cap with its event); a contract of `/v1/testing` (`Place`) is a copy like any
plugin's contract.

## The rules

1. **One case per rule, named after the rule.** The file header lists what it pins; one `describe` per
   mechanism; each case sets up what is its own in `beforeEach`, never in an earlier case. **One server per file**
   when no case changes what the others share. The header says why sharing is safe ([Fast tests](#fast-tests)). A page
   test's cases share theirs without a word (`openPage`, "Page tests keep their server").
2. **Wait on the effect.** Use `until` for a change made elsewhere, `eventually` only for what no watchable shows. No
   sleeps, no frame counts. The config reader's file system calls go through `ConfigIo` (`src/config/walk.ts`): a test
   gates a read or flips a file between a walk and a read there, and drives a publisher's settle with mocked timers
   (`test/config/`). **Click what is drawn for good:** `click` aims at the element's box, then clicks; a row or
   line drawn later above it (a list's late rows, a loading line's final text, a menu completing) moves it, and the
   click lands on whatever is there. First wait for what the page still draws around the target (`formDrawn`,
   `plugins/sessions/test/web.test.ts`).
3. **No deadlines.** A wait has no timeout of its own: on a loaded machine a correct wait takes many times as long.
   The case timeout (`--test-timeout=120000`) is the one hang guard, and a timed-out case prints the waits it began.
   Their description starts at the timeout, before the case's teardown runs, so a teardown that fails then (the hooks
   world's `closeChecked`, finding the page's errors) hides nothing; a browser wait is read on the page, and printed,
   before the teardown leaves or closes it. A case names and ends only the waits its own body began, never those of a
   case running beside it (`concurrency: true`).
   A timed rule (a debounce, an idle stop) paces its steps by what the code did; elapsed time is only a lower bound.
   For example, `test/skeleton.test.ts` checks that `WorkerBusy` keeps an unheld worker alive: the probe in the worker
   marks two quiet idle intervals from when its host saw the last release, not when the client sent it.
   - A client's `get` waits the host's default 60 s: across slow work (an apply, a runner reload, a worker's start
     under load) use `client.hold(…)` plus `until(ref.state, (s) => s.kind === "live", within(…))`
     (`plugins/runner/test/runner-e2e.test.ts`, "a reload of the runner plugin").
   - A case whose work is builds (a launched copy of Pi Roam, an apply building plugins), measured to pass in seconds
     alone and to need over 120 s under the whole suite's load, runs as `it(name, BUILDS, fn)` with `const BUILDS = {
     timeout: 600_000 }` and a comment giving the measured times; its socket asks use `BUILDS.timeout`
     (`plugins/runner/test/runner-e2e.test.ts`, `BUILDS`).
   - **Slow cases.** A case that waits out a real product bound (the harness's ready bound, 10 s; the backup's ordinary
     flush) ends its title in ` (slow)`, with a comment naming the bound. Every gate runs it. Keep one such case per
     bound, none for a bound handed in at construction ([Fast tests](#fast-tests)).
4. **Access.** Every object refuses whom it does not serve (`refused(p, "forbidden")`): each tick alone, the owner,
   the agent, an outsider, and a grant changed while held.
5. **Reload** every facet you touch while in use (a list open, a worker held): nothing lost, no error.
6. **Query plans.** Every named query has a plan test ("A kind's tests").
7. **Counted work.** Pin `count("chord.query.runs")` per common action: a shared live query runs once however many hold
   it, nothing runs for what did not change. The World's counters (`pi.things.world-*`) show a cost that
   grows with the tree, not the change.
8. **GC.** Every cache is a `WeakMap` keyed by its owner, with no module-level strong caches (they keep old code alive
   after a reload). Drop the owner and assert `await collected([ref])`.
9. **Serial and loaded.** The suite passes with `npm test -- --serial` and with two `npm test` at once.
10. **No leaks.** A failed case still closes its sockets, browsers and processes (`afterEach`, `finally`). A kept
    terminal outlives the connection and the server: the terminals plugin's tests use `closeTerminalTest`
    (`plugins/terminals/test/kept-terminals.ts`) with the test Pi's id and the closes in order, at final teardown
    only. It stops the clients and server, then closes that Pi's kept terminals through a fresh local daemon.
11. **A reviewer's reproduction becomes a test.**
12. **The mutation check** over the rules you added or changed in the base, the things layer or the harness (for a
    plugin, where a rule is subtle), run beside your other work, never holding up a commit:
    - Add a `Mutation` (`{ rule, file, find, replace, tests, fails, types? }`) to your plugin's `test/mutations.ts`
      (model: `test/things/mutations.ts`) on the shared runner `test/mutate.ts`. Each `--rule=<rule>` runs in
      its own copy of Pi Roam, so several run side by side.
    - The runner applies it in the copy (`find` exactly once) and runs `tests` (type-checks them for `types: true`);
      one must fail and print `fails`, the rule's own assertion message (`"the workspace's Settings shows its
      General"`); a failure elsewhere counts as `ELSEWHERE`, not caught. A `fails` text the passing run prints is refused.
    - Each case times out at two minutes, as in `npm test`: a mutant that hangs a wait prints the wait it stopped in;
      its expression is the rule's `fails` (`'[data-action][data-pending=\\"true\\"]") !== null'`), not the case's title.
    - A rule's `find` stays in its file exactly once: a change that moves the code updates the rule in the same commit.
      `--check` checks every rule's `find` and runs nothing; `test/mutation-paths.test.ts` runs it over every runner.

## Fast tests

For a `.test.ts` without a browser, start at the lowest tier that runs the rule: a function, `testPlugin` for one
facet, `kindServer` for a kind's grants, lists and reload. Don't start a Pi just to call a method.

**Count starts first.** In one run 687 server starts took about a quarter of the jobs' total time. A full `testServer`
takes about 0.5 s alone (1.4 s under load). Chord spends about 250 ms evaluating the plugins' server code even with
builds cached. With just the built-ins a case needs, a start can take 65 ms.

- **Share the server, not the case's data** (rule 1). `plugins/files/test/server.test.ts`: 31 cases, 17 s with a
  server each, 2.4 s with one. Give each case its own people, folders, things and sessions. If a case changes Pi's
  settings, owner or plugins, applies or restarts, give it its own server (`beforeEach`/`afterEach` in a separate
  `describe`). `test/skeleton.test.ts` shares only in "session workers". For a server-only test that forks workers,
  `warmWorkers` (`test/worker-cache.ts`) shares just the run's bytecode cache: about 900 ms cold, 440 ms warm.
  Call once per fresh Pi before the first fork, not on restart or for `openPage`:

  ```ts
  before(async () => {
      t = await testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("runner") }, context);
      await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
      runner = (await t.host.registry(WorkerRunners, context)).value!;
  });
  after(() => t?.close(context));
  beforeEach(async () => {
      id = ids.session(`s${++sessions}`);
      await letIn(t.host, id, ANN, context);
  });
  afterEach(() => runner.stop(id));
  ```

- **Every test plugin has its `plugin.json`** (plugins.md §1, "The manifest"): the tested root (`plugins`) is required
  as a whole, so a folder there without one, or with a name it may not take (`pi.*`), fails the start naming it.
  `TEST_MODEL_PROVIDER` and `TEST_PLACES` among `plugins` load as Pi's own (`pi.test-model-provider`,
  `pi.test-places`).
- **Name what runs.** `plugins: []` still loads every built-in. `leaveOut: onlyBuiltIns()` keeps none; name the
  folders to keep (`test/support.ts`), including whoever serves the registries you wait on. A contract import alone
  needs no running plugin. Keep the full set when that's the test ("publishes nothing for a clean apply with nothing
  edited", `plugins/control/test/plugins-e2e.test.ts`).
- **A tool in a conversation:** `testServer({ plugins: [TEST_MODEL_PROVIDER], leaveOut: harnessBuiltIns("terminals") },
  context)` keeps the built-ins `testHarness` needs plus terminals (`test/support.ts`). Give each case its own
  `testHarness(t, { plugins: [TERMINALS], location }, context)` (`plugins/terminals/test/worker.test.ts`). Its worker
  runs in-process: no `warmWorkers`.
- **Copy only the plugin you edit.** Pass the copy in `shipped` (it loads as one of Pi's own, so its `pi.*` name is its
  to take) and `leaveOut` the original. Copying all of `plugins/`
  rebuilds every facet of every plugin: the run's facet cache serves the checkout's, not copies. Keep `builtIn: copy`
  for a change to the root itself, such as a contract edit that must reach its importers ("A `builtIn` copy" above).
  `kindE2E` copies the folders in its first argument (`[]` for no edits); the third adds test plugins, the fourth
  takes `leaveOut` and `bases` (`plugins/radius/test/sync.test.ts`):

  ```ts
  const leaveOut = onlyBuiltIns(...RADIUS_BUILT_INS);
  const e = await kindE2E(["radius"], context, [], { leaveOut, bases: "installed" });
  ```

- **Plugin-only apply:** `testServer` and `kindE2E` default to `bases: "installed"`. They skip recording and
  comparing base files; watching editable plugins, builds and rollout still run. A restart keeps the choice. For a base
  comparison or "restart needed", pass `bases: "recorded"` in a checkout (`test/server.test.ts`). Without it,
  reading `comparison` or `restartNeeded` on `testServer.apply`'s answer or its `record` throws: the test would
  pass on a comparison of no files. With installed bases, `await pageHtml(t.port)` before
  editing a web-only plugin: holding the owner's Plugins view won't build it, and only a built script can be marked
  changed (`plugins/control/test/plugins-e2e.test.ts`). For startup or extra core facets `starting` (`test/support.ts`)
  takes the same options last but records by default: `starting(t, facets, plugins, builtIn, 0, { leaveOut, bases: "installed" })`.
- **Wait on the effect** (rules 2 and 3). `await e.reload("radius")` writes the edit and applies it once. Apply
  checks the saved files even if the filesystem drops the notification. Only wait for a dirty mark when testing
  the watcher itself. Answer held calls so close needn't wait for them to drain. Wake a sync (`syncNow`)
  unless testing the interval itself. Then hand it in at construction: `MachineSync` gets `passMs: PASS_MS` (a minute)
  on the server, `passMs: SHORT_PASS_MS` in `plugins/radius/test/sync.test.ts`, "the wait between passes". Wait for
  the machine the second pass makes and check it came no sooner. For a process use a test entry, not an environment
  switch: `test/quick-supervisor.ts` passes `supervise` 5 ms to count five retries. `test/command.test.ts` checks the
  real waits separately ("waits 1 s before starting a crashed server again, then 2 s after the next crash (slow)").

### Page tests keep their server

`openPage` (and every world on it: `pageWorld`, `codingWorld`, `paging`, `onPages`) takes a server and a browser context
the case before used when that one loaded the same plugins, instead of starting both. A component test's cases
("Component tests in a browser") get their server by the same rules. A test does nothing for it: open
the page in each case, make the case's own data, close it, as if the server were new. A server's start and a new
context's first load (the page's scripts fetched and compiled) were most of a case: `plugins/commands/test/menu.test.ts`
(18 cases) went from 86 to 38 CPU-seconds, `plugins/files/test/pane.test.ts` (26) from 219 to 84.

```ts
let page: OpenedPage | undefined;
afterEach(async () => {
	await page?.close(context); // the page closes; the server is kept, what the case made is taken back
	page = undefined;
});
it("…", async () => {
	page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
```

**The service worker is off by default.** Each new document has no `navigator.serviceWorker`, as in a web view
without it. The page skips registering and caching another copy of its scripts and styles on every test's first visit.
For offline use, updates, serving and caching files, or signing out, put `// roam-test: service worker (<why>)` on its
own line after the file's head comment (`test/installable-page.test.ts`). For one case, or outside this runner, pass
`openPage({ …, serviceWorker: "<why>" }, context)`. These pages never share a kept server or browser context with
pages without the worker. `Browser.start()` itself is unchanged: it has service workers.

What a case may count on (`src/api/v1/testing/kept-servers.ts`, `baseline.ts`, `test/kept-servers.test.ts`):

- **The server is as it was right after its start.** What the case made is removed as production removes it
  (workspaces, sessions with their workers, things, people, groups, links, roles, marks, sign-ins, clients), Pi's line
  and the default app are set back, This device's home is emptied (`take-back.ts`). Then it is proved: every row of every
  table equals a copy of the databases taken after the start (`server-rows.ts`), no session's worker runs, no file is
  new or changed, no failure was reported, no plugin changed. One difference, and the server closes and the next case
  starts one.
- **The page is a new one**: a target of its own (no script added earlier, no emulation, no history, a log of its own) in
  a context with no storage, cookie, database, cache, service worker or permission. Only Chromium's HTTP cache and
  compiled code stay. A case that opened a second tab or showed another origin leaves no context to the next.
- **A server serves no other case** after an apply, a restart, a stop, a token given out (`server.token`) or a failed
  case; nor with plugins of the case's own (a copy, a folder outside the checkout). Nothing to declare.
- **The case has the server on a lease** (`server-lease.ts`), its code in the test process too (a component test's
  `.node.ts`). Once the next case has the server, each use of it is refused with the ended case's name: its functions, its
  host, a reference the case got there. Work the case still had under way on it closes the server.
- **What only the server's memory has is not seen.** A test plugin whose `server.ts` keeps what a case did in memory
  says so in a line after its head comment: `// roam-test: keeps state (<what>)`, and its servers serve one case;
  `// roam-test: keeps state by thing (<what>)` when it goes with the case's things, and they are kept
  (`test/kept-servers.test.ts` refuses a silent one). Any other case that leaves such state, or that is about a server's
  start (its first page build, its first start's passes), says why it has its own: `openPage({ …, ownServer: "<why>" })`, or
  `// roam-test: own server (<why>)` in a component test's file.
- **Chromium's clipboard is the process's**: a case that reads it checks for text only it wrote.

So a page test is fast when its cases load the same plugins (name one set for the file; each set starts a server) and
apply, restart and edit plugins only where that is the case. Merge cases that differ by nothing but a step more on the same
page; a run per width or role stays where its assertions differ ("One run per look that matters").
`PI_ROAM_KEPT_SERVERS=log` prints for each page which server it got, and what made one unfit; `off` gives every case its
own.

**Measure through the runner.** It gives each run its own `TMPDIR` (a crowded `/tmp` made esbuild over ten times
slower). From `apps/roam`, compare the same file alone before and after. The runner prints seconds per job; its log
folder holds the cases' times. To find the slowest files, sort the run's output (`run.log`) by seconds:

```sh
npm test -- test/skeleton.test.ts
npm test -- test/skeleton.test.ts --name 'a worker starts' --node-arg=--cpu-prof --node-arg=--cpu-prof-dir=<a folder outside the checkout>
npm test -- --no-page > run.log
grep -E '\.test\.ts(\.slow)? \([0-9.]+ s' run.log | sort -t '(' -k2,2nr | head
```

## A kind's tests

```ts
// plugins/markdown-documents/test/server.test.ts: its setup; "denies Leo once his None row on the document lands: live
// on the same hold"
beforeEach(async () => {
	n = await kindServer({ name: DOCUMENTS, root: ROOT, server: documentsServer }, DocumentKind, context);
});

afterEach(() => n.close());

		const leo = await n.person("Leo");
		const document = await documentIn();
		await n.holding(leo, n.pi, document, async (ref, ctx) => {
			assert.notEqual(ref.newest, undefined);
			await n.role(n.pi, document, { kind: "person", person: leo.person }, "none");
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
```

- **Who gets what** (rule 4): `n.granted(principal, where, thing)`; hidden in a workspace or taken out: denied, live.
- **Making:** `n.thingIn` and `n.things.make({ by })` make as server code and trust `by`. To test who may make, hold
  `Workspace` as that person: `n.host.root(async (ctx) => (await ctx.get(Workspace, { workspace })).makeThing, context,
  { principal })`. While `makes` offers the caller nothing `makeThing` is `undefined`; a kind below its `make` rung
  is refused `forbidden` naming the rung (`needsEditor`), one with no `make` with `mayNotMake`
  (`test/things/make.test.ts`, "makes only what `makes` offers").
- **Reload** (rule 5): `n.reload()` while held; end to end, `kindE2E`'s `reload` (a real edit and apply).
- **A shaping part:** `n.giving({ session, workspace }, things, fn)` builds the part once, from real references
  held as the session's worker; run tools with `runTool`. A regrant doesn't build it again: call `giving` again to
  assert the tools it offers then. For a tool offered and then taken back, wait on `fn`'s third argument (`held[i].ref`)
  until the member is gone, then call. A prompt section: call its
  `render` ([harness.md](harness.md)). In a real conversation with code mode: `giving`, then `extensionOf`
  (`harness/agent-parts.ts`) in Durable (`plugins/harness/test/codemode.test.ts`;
  its helpers `durableWith`, `askDurable`, `scriptResult` are private to that file: copy them). `harnessWorld` covers
  the runtime (the part called again as the holding changes, a reload, a restart) with stand-in `HeldThing`s only,
  so a section that reads a reference's values can't render there.
- **The part with an agent** (any plugin): `testHarness(t, { plugins: [ROOT] }, ctx)` on `testServer({ plugins: [ROOT,
  TEST_MODEL_PROVIDER] })`; `ROOT` a plugin's folder or a repository of several (every plugin of it the server loads, at
  the start, a reload and a restart). The agent works in `h.workspace`, a real session made for it right below Pi (its
  workspace, its agent thing, its own agents Editor there, from the session kind's make), so the holding holds the
  session's objects (`here`, `agent`) as in production; the server starts no worker of its own for it (nothing routes to
  it but the fixture's own linked worker). A shaping kind's thing made there is held through the agents' role a moment
  after the make: `await h.held(thing, until, ctx)` waits for its held entry (`until` reads it: `(held) =>
  !held.granted.has("write")` after a role change). An acting kind's thing (a document, a tally) is never held: use it
  at once, `h.held` would wait until its deadline. Then `h.respond([...])` with pi-ai's faux steps
  (`fauxToolCall("codemode", { code })` runs a script; a direct tool is the model's own tool call) and `h.ask(text,
  ctx)` (the settled submission's record). `h.results()` and `h.sections()` read the main conversation's latest request
  as the model received it (after the plugins' `beforeRequest` hooks): its tool results, its prompt sections as sent
  (`<key>…</key>`). A grant changed on the server reruns the part. `h.restart` stops the worker and starts the next on
  its store (Durable resumes; a restart asked while one runs joins it); `ask` sends under a fresh request id and waits
  on the current worker, so for work under way across a restart submit with `(await h.harness(ctx)).submit(...)` and
  wait in the next worker (`durable.submission(id, ctx)`). After an edit, `t.apply`, then `h.reload` ships the new
  worker facet. `close` is for good: a restart after it is refused, and it waits for a restart under way. A failed or
  cancelled `testHarness` leaves no worker and no directory. Teardown closes the harness, then the server in a `finally`
  (`docs/recipes/rc-tally/test/harness.test.ts`, `test/test-harness.test.ts`). The settings are a fixture: no location
  unless `testHarness`'s `location` gives one (`{ machine, folder }`, This device's id and `t.home`), the session's
  start location and its conversations'; a part needing an environment (`env`) then gets one there with the
  environments plugin's folder among `plugins` (`test/test-harness.test.ts`, "a location"). With `{ settings: "agent
  thing" }` the worker follows the session's agent thing instead, as the sessions plugin delivers it (its model set to
  the faux model at the setup): A's main conversation and each conversation's own choices (model, tools, a subagent's
  name and archive), for a part that writes A and reads its own writes back on the worker
  (`plugins/subagents/test/worker.test.ts`).
- **A kind's agent tools (acting):** through `testHarness` and a script, as the model calls them: the tool's answer as
  the script returns it, a refusal as its error's line (`plugins/markdown-documents/test/worker.test.ts`,
  `plugins/sessions/test/tools.test.ts`). Run calls a script makes at once (`Promise.all`) when a tool changes part of a
  thing: both changes must hold. A fault in the middle of a call (a read failing before the write, a Stop during a wait)
  runs the tool's declaration on stubbed session objects and a stubbed call scope, the harness's and Durable's halves
  left to their own tests (`plugins/tools/test/agent-tools.test.ts`, "faults mid-call"). Every tool behind code mode is
  pinned by name in `test/agent-tool-names.test.ts`: a new kind tool adds its name there.
- **Plans:** `assertPlans` checks that every statement reads its own table by the named index (a search, or an
  ordered walk: `SCAN t USING INDEX`) or by the key, never sorts in a temporary B-tree, and finds joined rows by key.
  The shape: `recorded(/<store>:/)`, `openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)))`,
  `createHost`, load `THINGS`, a `pi.server` facet serving `ServerRuntime` (`RUNTIME` of `test/things/world.ts`;
  without one the things store waits until the case times out) and your server facet, write two rows, then `assertPlans` rows `[name, reads, index]`
  (`"<store>:<table>:<index>"`, or `undefined` for the key; `first` for a keyed read, `pages` for a paged one). Model:
  `plugins/sessions/test/plans.test.ts`; the documents query:
  `plugins/markdown-documents/test/plans.test.ts`.
- **The store alone** with a mocked clock (`plugins/sessions/test/store.test.ts`); messages with `checkCatalog`
  (`test/things/catalog.ts`).

## Component tests in a browser

A `.tsx` test file that imports `/v1/testing/component`, or a helper under a `test` folder that does, runs in a page of a
real Chromium on a real test server: its bodies, hooks and assertions run in the page itself, beside the component. From a
plugin's folder:

`node --import @earendil-works/pi-roam/v1/testing/register --test test/counter-view.tsx`

```tsx
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CounterKind, CounterView } from "../contract.ts";

it("counts", async () => {
	const page = await componentPage({ as: "participant" });
	const counter = await page.make(CounterKind, { name: "Visits" });
	page.show(counter, CounterView);
	await page.user.click(await page.screen.findByRole("button", { name: "+1" }));
	await page.screen.findByText("1");
});
```

**Its name:** `<name>.test.tsx`; beside a `<name>.test.ts`, `<name>.component.test.tsx`. TypeScript takes `x.test.ts` and
`x.test.tsx` for one module and checks only the first (`test/api-surface.test.ts` refuses the pair).

The Chromium is `CHROMIUM_BIN`, else one on the `PATH`, else the newest one Playwright downloaded.

- **A page of its own for each case:** a case runs in a new document that loaded its file alone. Its module variables are
  new, and nothing of another case is there: no code still running, no global, no listener. So nothing can be set up once
  for several cases: `before()` and `after()` are refused as the file loads; use `beforeEach()` and `afterEach()`. A new
  document costs about 0.1 CPU-seconds; a whole case 0.15, one with every built-in plugin's page code (the default;
  `builtIns: []` loads none) 0.25.
- **A server for several cases**, by the rules of "Page tests keep their server". A file runs with its own plugins only, so
  files that ask for others get another server. A plugin outside the checkout, yours, counts as one that keeps state in
  the server's memory if it has a server facet, and each case then has a new server (about 1.5 CPU-seconds): say
  `// roam-test: keeps no state` in its `server.ts` when it keeps none.
- **`page.user` is the browser's own input:** a press waits until its element is visible, enabled, on top and still, and
  fails if it landed on something else; `click(element, "middle")` presses another button. A drag is made by hand:
  `mouse.move(element)`, `mouse.down()`, `mouse.move({ x, y })`, `mouse.up()`. Boxes are real, so take points from
  `getBoundingClientRect()`; fake none. What shows under the pointer only is hovered first: `hover(element)`.
- **Assert around the act:** where it needs a step before it (a hover, a scroll), assert after that step that what the act
  is about is as it was; check that something is absent only after something that shows the render is done; in a drag,
  assert before the release that nothing was handed over yet.
- **A real server answers in parts:** `await page.loaded()` waits until every object the page holds and every call it made
  has answered, and what they draw asks for no more. Wait so before saying what the page doesn't show, and before a press
  on what a part still to come would move.
- **One page a case:** a second `componentPage()` is refused.
- **What fails a case besides its assertions:** an error its page or its server reports, at any time until it ends
  (`expectErrors` says why a case causes some; an assertion never counts as expected); a wait, a press or a call into the
  test process still under way as its body or its last hook ends; a timer or a frame the test file's own code asked for
  and left; a call it held or
  refused (`page.calls`) that the page never made; a press that landed on something else; a mouse button still held. A failure in a hook names the
  hook.
- **A limit counts the case's own code:** `{ timeout }`, or two minutes, starts once its page is open. A case over it says
  what it waits for, what its page reported and shows.
- **`node:assert` is Node's own:** its source, as the running Node holds it, runs in the page. Two different objects of
  the browser's own (elements, events, blobs) are refused as "not supported in the page": compare what you mean of them.
  A Node that doesn't give its source fails the run at its start.
- **A file that can't be bundled** (it reaches code only Node has) fails under its own name; the others of its process run.
- **Code in the test process:** a file `<name>.node.ts` runs there, loaded anew for each case; the page calls the
  `async function`s it exports, with plain data both ways. `caseServer()` there is the case's server, as `page.server` is
  in a page test.
- **`console.log`** in a test shows in the run's output.

## The page, stand-ins

A plugin's page components and hooks, unchanged, on a page in jsdom with no server process and no browser
(`pageStandIns`, `/v1/testing/page`): milliseconds a case, against seconds for `openPage`. The page is a real Chord
host linked in memory to a stand-in server host, so every `/v1/web` hook is the real one: the held store and its
follow sets, the things layer's holds and lists, a grant change re-admitting a hold, `useRoute`, `navigate`,
`redirect` and `useSheet` through the page's real history owner, `PageView` and the page host drawing an app or a
view at an address. What is faked is the server side and the browser:

| Faked | How |
| --- | --- |
| the things layer's server | a model the test seeds (`tree`: Pi and the places below, the person's ticks at each, facts, marks, things, a place's or a thing's `people` as Share lists them (`StandInShareRow`, with what `PartyInherited` and `PrivatePreview` answer), a place's `invites` (`StandInLink`, with a link's people) and `archived`, the person's own `role` rows; `people` (`StandInPiPerson`, with their role rows) and `groups` of the Pi; the sessions' `agents` the agents picker offers; `selections`; `preferences`; `defaultApp`), served as `Workspace` (info, makes, children, each a leaf unless its kind is among the workspace kinds holding workspaces, activity: given by `present`, and a place's seeded `roles`: given by `share`), `ThingsList`, `ManagedThingsList`, `SelectionList` (paged by 50, `more`), `Locate` (at the workspace as given, as the things layer takes it, so `PI_WORKSPACE` locates nothing; a person or a group: their row in the place's `people`; else a group at its home, its managing place, else Pi, as itself; else refused: a person present only through a group is a browser case), `Me`, `MyMarks`, `MyPreferences`, `DefaultApp`, `ThingKindsView` (the kinds the test names, `kinds` and `workspaceKinds`, Pi always among the workspace kinds, each viewed as the server registers it, at its current version: an add sheet offers the kinds both `makes` and the test name; no interface's owner is installed, so the add sheet draws no interface's heading, and a case about one stays in the browser); the people lists (`test/stand-in-people.test.tsx`): `ShareList` (a place's `people`, or a thing's seen from a place at or below where it lives: none from elsewhere), `InviteLinks` (for a person with Share there), `ArchivedList` (paged by 50, `more`; present or inert), `RolePlaces` (present or inert at `under`: the places at or below it where the person is present, each with the nearest own `role` on its way and its path from Pi, by `kind`, `containers` and `makes`), `PickerList` (the Pi's people and groups, groups for an invite: every seeded group at every place, so a case about what a place or a purpose offers stays in the browser) and `AgentsPicker` (the seeded `agents`, `StandInAgent`: newest first, or by folded name once `search` sets a query, paged by 50, each search recorded) for a person with Share, `AllPeople`, `AllGroups` (each group's managing place and how many are in it) and `AllInviteLinks` (every place's links) for an owner, `Person` (only for a row of the Pi's `people`: themself with Rename, others for an owner; seed the page's own person there to hold theirs, their row then being who `Me` says they are: a rename or an owner made, live; a row naming them otherwise than `as` is refused at the start) and `Group` (its seed's info, members, one row a person, and ticks); changed live by `setPeople`, `setInvites`, `setArchived`, `setPiPeople` and `setGroups`, every list showing them following. As the things layer admits them, `ShareList`, `InviteLinks` and the pickers take the place's id as given (`PI_WORKSPACE` refused), the archive and `RolePlaces` stand for Pi at it. No World and no access rules: the ticks, rows and order are the seed's. A person's second source in one group (a second row) is a browser case |
| the Pi's public base and file policy | `publicBase`, `publicHost` (`PublicBase`'s `base`, where Copy link starts, and `host`; by default the host name's origin, else `null`: the page's own; and none) and `filePolicy` (`FilePolicy`, the seeded kinds' locks and defaults; by default no rows) |
| a kind's object | `serve: [standIn(Kind, ({ self, answer }) => members)]`, admitted with the thing's seeded ticks, live (none, or a thing of another kind: denied), named by its row; its lists' rows `standInRows(name, Order, rows)`, its values `standInValue(v)` (each a source the test sets, followed with `watch(self)` or read as a list with `list(self, …)`) |
| any other contract | a `StandIn` of the test's own, `{ serve: (host, calls) => host.serve(Contract, factory, { admit }) }`: Chord's own serve on the stand-in server's host, its members from `standInValue` and `standInRows` (a list: `rows.list(self, "list").value`, the rows' `StandInList` in `serve` too), its methods recording themselves (`calls.record(call)`, or `calls.answer(call, ctx)` to record and answer as `answers` says, `calls.respond(call, ctx)` to answer one recorded already); so in `test/page-stand-ins.test.tsx`, "serves a contract with a `StandIn` of the test's own" (one the base serves can't be served again: a list the base serves fails by `behavior.failHolds`); a contract a session's worker serves (`hostAddress: Session({ session })`, `AgentConversation`) by a `StandIn` with `session`: served on that session's stand-in worker host, which the stand-in server reaches as the server's route reaches a worker (a link made when a hold first routes there, trusted both ways), one host per session named, closed after the page and the server; a hold at a session no stand-in names is refused (`forbidden`), whether or not another is named |
| other plugins' components | `components: [componentOf(Token, Fake)]`; or a built-in's real page facet, `builtIns: ["things", "layout", …]`, built as a Pi builds it (most pages want `things`: `SheetFrame`, the rows, `PageView`) |
| the calls the page makes | each recorded in `log.calls` as it is made, once: `MyMarks.set` and `MyPreferences.set` change the model; `SelectionList.more` and `ArchivedList.more` load the next page; a kind's stand-in answers its own methods (its `answer` passing one to `answers`); every other (`Workspace`'s, `DefaultApp.setApp`, …) is answered by `answers(call)`, refused where it answers `undefined` |
| a hold that fails | `behavior.failHolds(Contract, words)`: the page's new acquisitions of the contract from then on answer `failed` with `words` (as a hold the host refused: the held store's report of it is no error of the page), `null` acquires them as usual again. Only a new acquisition fails: a reference held already or lingering (a reader mounted again within the linger takes it back) stays as it is, and a refusal its readers share lasts until its last reader leaves; so fail a contract before the page first holds it. Never patch `page.host` for it |
| the browser | jsdom, a window per page stand-in; a recorded history (`RecordedWindow`, a traversal's `popstate` after its entry change; `back("popstate")` tells Back by `popstate` alone, as WebKit tells a cross-origin frame) and `navigation` (its entries named as a browser names them: their addresses in full, an id each, `currententrychange` telling the entry left); the window's listening methods called bare (`addEventListener`); media queries from `viewport` (`PHONE`, `DESKTOP`) and `colorScheme`; `localStorage` seeded by `storage`; a size for the elements a test names (`sizes: [{ selector, height?, width? }]`: their `clientHeight` and `clientWidth`, so a virtual list's scroller draws its rows; size only, no layout: their content, their scroll and every other box stay jsdom's); no layout (`ResizeObserver` never calls back, an element's `scrollTo` moves nothing, a range's rects are empty, an element has no animations, an input event no target ranges: what Elanor's composer and Base UI call); no capture: an element's `setPointerCapture` is recorded as a browser records it (`hasPointerCapture` true for the one element holding that pointer until its release, another's capture, or the end of the dispatch of the pointer's `pointerup` or `pointercancel`, which every listener it reaches still sees, however its propagation went), but no event is redirected to it and no `gotpointercapture` or `lostpointercapture` fires (a capture's effect on where moves go is a browser case's); `AbortController` and `AbortSignal` stay Node's, and the DOM's `addEventListener` takes Node's signal (jsdom alone refuses it; a window's controller as the global would keep closed windows alive; a bridge per signal and window, ended when the window closes: `test/stand-in-window.test.tsx`); an asset imported by `?url` (a `.wasm`) is its `file:` URL, never fetched. A popup positioned by Floating UI reads its anchor as out of view (every rect is empty), so a list that takes keys only while its anchor shows (Elanor's composer suggestions: Escape, arrows, Enter and Tab) takes none: those keys are a browser case's |

```tsx
// plugins/providers/test/model-picker.stand-ins.test.tsx (excerpts)
		page = await pageStandIns({ serve: [served(providers, models, loaded.promise)] }, context);
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} />);
		await waitFor(() => assert.ok(handle.current !== null));
		handle.current!.open();
		await waitFor(() => assert.equal(shownRows(), 30));
		page.rendered("ModelRow");
		// Alpha's models told again, every one a new object, one model more.
		models.get(alpha)!.set([...ten(alpha), model("p-a-new")]);
		await waitFor(() => assert.equal(shownRows(), 31));
		assert.deepEqual(page.rendered("ModelRow"), [`${alpha}\np-a-new`], "only the added model's row");
```

- **Driving it:** `render(node)` (under React's StrictMode, always: every component renders twice and every mount is
  replayed, its effects run, cleaned up and run again, so a write during render, a side effect run twice and an effect
  that doesn't clean up show in the case, and a case that fails under it has its bug in the component, fixed there;
  under the page's host, its Markdown engines and the code colors' Shiki, one Shiki as the page's, and its page holds: a
  page test drawing a tool step's code or a transcript loads Shiki and its grammars in jsdom; `rendered` counts commits,
  so a render counts once), `screen` (Testing Library's queries over the page), `user` (`user-event`; each action waits for a check phase first, so React's effects of a commit its scheduler deferred under load have run: a just-drawn element has its listeners), `behavior` (the setters:
  `setFacts`, `setMark`, `setTicks` (a place's: a tick list, `"inert"` or `"none"`, denied; a thing's `[]`: not let in,
  out of the things list, bare in the management listing), `setMakes` (what the person may make at a place; it and a seed's `makes` sorted as the server sorts them), `rename`,
  `addChild`, `removeChild`, `setThings` (marks given
  with a thing are its own; without them it keeps those it had), `setPeople` (a place's or a thing's), `setInvites`,
  `setArchived`, `setPiPeople`, `setGroups`, `setRows` (a row left out ages out; the rows kept keep
  their place in the order, so a list's window keeps its end), `setPreference`, `setViewport`, `setLanguage`,
  `failHolds`), `back()` and `forward()` (the person's, synchronous; `back("popstate")` WebKit's frame's Back),
  `history` (`index`, `url`, `urls()`); `host` and `server` are the two Chord hosts. Text goes into an editor (the
  composer's field) by `insertText(element, text)` (`/v1/testing/page`): one `insertText` input carrying the whole
  text, as a browser's input method commits it (the browser driver's `type`), at the caret a click put in the field
  (`await page.user.click(field)` first: unlike the driver's `type` it doesn't click; with no caret in the field it
  throws, changing nothing);
  `user.keyboard` types a key at a time, and an editor reads that differently (a list answering `@Le` makes a chip at
  the next space). Keys stay `user.keyboard`'s, but a list that takes keys only while its anchor shows takes none here
  (the Faked table, "the browser"): a case pressing Escape, arrows, Enter or Tab in the composer's suggestions keeps
  that step in the browser, as do IME, the caret after a real pointer press and edits around chips.
- **What to assert:** `log.moves` (the page's own moves, each `push`, `replace` or `traverse` with its address: the
  exact history steps; it starts with the page's start, a `replace` keying the first entry, so a test slices from a
  length it took; the person's `back()` and `forward()` are not the page's and are not in it), `log.calls` (contract,
  params, method, arguments), `frames` (what the page sent its server, frame by frame, as its socket would carry it:
  `sent()` and `holds()`, each hold with its id, contract and params, a release, call or follow with its id; from the
  page's start, so a test slices from a length it took; and the gate: `gate(text)` holds back every frame from the
  first naming `text` (`""` every one) until `release(count?)`, `held()` reads them, so an answer stays outstanding
  for as long as the case needs: the browser's `recordFrames`, `sentHolds`, `gateFrames`, `heldFrames`,
  `releaseFrames`; `test/stand-in-frames.test.tsx`; waves of one round trip stay a browser case's, `open-request-waves`),
  `rendered(name)` (the renders of a component by its function's name since the last
  read, each its key: a `memo` row that didn't render isn't counted; a `memo` with a comparison counts under its key;
  a component the case loads from its source, never a built-in's from `builtIns`: Chord's plugin build minifies its
  names, so a count of its renders stays a browser case's, which counts them by the row they draw),
  and `errors` empty at the end (the hosts', React's and every `console.error`, `reportError` among them, and every
  `reportWarning`: a member a component reads and never uses, page.md "Holds"; `close` throws on one written as the
  page unmounts). A test that warns on purpose says why: `pageStandIns({ …, allowWarnings: "<why>" })`, its warnings
  then in `warnings` alone. One that crashes a view on purpose (React reports an error: uncaught, or caught by an
  error boundary, as chrome's view boundary does) says why too: `pageStandIns({ …, expectErrors: "<why>" })`, else
  its waits fail at the crash ("Waits"); the error stays in `errors` for it to read.
- **Closing:** `close` ends the recorded history first (nothing the close does moves it: a sheet released at the
  unmount, a traversal under way), unmounts the page and releases every reference it held (nothing lingers on a
  timer), closes both hosts and the window, and lets go of every media query listener; each step runs also when one
  before it threw, what failed thrown together. A start that fails closes what it opened and throws its own error. A
  case closes its page in `afterEach`.
- **Waits:** Testing Library's `findBy…` and `waitFor`, with no deadline of their own (the register sets it): the case
  timeout is the guard, and a case that times out prints the waits it still waits for (one that answered or failed is
  forgotten, unlike `within`'s, which stay), named as `within` names its waits: each by its line in the test file and
  that line's source (a wrapped call's next lines too; a helper's wait with its callers' lines: `at x.test.tsx:14: const
  shows = … \n from x.test.tsx:231: await shows('[data-suggestion="X now"]');`), user-event's calls among them (they run
  through the same wrapper), so a mutation's `fails` names the wait's expression (`test/timed-out.test.ts`). First among
  them what the case's page reported so far
  (`errors`, each in one line: once the case failed, its teardown's check of them is not reported), for the page the
  case started or rendered on (one opened in a `beforeEach` too). A case gives its page to its teardown as soon as it
  has it, before rendering or waiting, so a first render that throws still closes the page and its error shows in
  `errors`. A wait fails at once once React reported an error on a page of its case (uncaught, or caught by an error
  boundary: a view that crashed draws nothing the wait could find, so it would only wait out the 120 s), at its start
  or while it waits, naming the error and the wait (`pageStandIns: a view crashed (React reported an error), so the wait
  fails at once: TypeError: …`), unless the page has `expectErrors`; a host's error or a `console.error` (a failed hold
  the page says why about) fails no wait. And a wait ends with its case, however the case ended (a timeout, a failure
  beside a wait it didn't await, a pass): Testing Library can't stop a wait, so the stand-ins fire its own deadline's
  timer then (`src/api/v1/testing/page/waits.ts`); a wait the case's code begins after its timeout fails at once. Left
  polling the document, a wait would answer the next case's page and run the ended case's code on there, failing that
  case too. Inside `waitFor` as everywhere, assert on text, counts and `=== null`, never with an element as an operand
  ("Footguns", "An element in a comparing assertion"): `waitFor` polls, so a check that fails once before it passes runs
  that failure too. Wait for the thing to happen, then assert its value outside the wait: a wrong value inside `waitFor`
  fails only at the 120 s case timeout. The exception is a value that rightly passes through others first (loading, then
  the rows): wait for the value itself.

  ```tsx
  // slow: a wrong pick fails after 120 s
  await waitFor(() => assert.deepEqual(picks, [{ ...value, thinking: "max" }]));
  // fast: a wrong pick fails at once
  await waitFor(() => assert.equal(picks.length, 1));
  assert.deepEqual(picks, [{ ...value, thinking: "max" }]);
  ```
- **The identity rule's shape** (page.md, "Identity"): render the component, bump it with nothing changed, the
  hook's answer is the same object (`Object.is`); change the source (`behavior.setFacts`, `setTicks`), the answer is a
  new one. The base runs every exported hook's fixture this way on stand-ins: `test/hook-identity-stand-ins.test.tsx`.
- An object nothing serves stays loading: a contract the test needs is served by `standIn` (a kind's) or a `StandIn`
  of its own (any other).
- **A session's conversations** (built-in plugins' tests): `conversationStandIn(session, ctx, ticks?)`
  (`test/conversation-stand-in.ts`) serves `AgentConversation` on the session's worker host (`StandIn.session`), its
  view Durable's own from a Durable harness in memory, followed as the sessions plugin's worker follows it (attached at
  a conversation's first hold: Durable's window of its newest entries, `null` for a key that is no conversation of the
  session), written as the browser tests' writers write: `writes` as the answer writer
  (`test/plugins/transcript-answer/writes.ts`: an answer, a step, a call, an input with its mentions, a branch, a run,
  a script's `open`), `probe`
  as the probe (`test/plugins/transcript-probe/writes.ts`: a fixture of entries, an answer streaming in `pi.live`, a run
  going on, messages by their senders, a follow-up queued through Durable while a run goes on (after `busy`: queued on
  an idle conversation, Durable starts a run, which fails at once here, no model), a compaction, a stop, a failure, the
  probe's entry kind, calls, live slots and scripts; its page facet draws its entry kind and tool card, given in
  `facets`); no model answers here, so a case about a real run (an answer released, a queue running on, a
  run an abort stops) stays in the browser; give the transcript's scroller a size (`sizes`) and it draws the rows.
  Its calls (`entries`, `image`, `submit`, `withdraw`, `abort`, and the composer's `Mentions.check` on the worker) are
  recorded and answered by the case's `answers`: the pages before Durable's window are the case's. Image references
  are not mapped on stand-ins (the view is Durable's, not the sessions plugin's): a case about images stays in the
  browser. Close it after the page. The session's agent thing (A) beside them: `agentsStandIn(sessions, opens?)`
  (`test/agent-stand-in.ts`), each session's A with its `conversations`, `subagents`, archived subagents and choices
  as lists, in the order the sessions plugin serves them, its `main` a value, each conversation's `ConversationChoice`
  made of them, and loading until `opens` settles when given; `agentRow(session)` is A in the session's tree. A case
  writes A as the sessions plugin does: `register`, `report`, `archive` and `setMain` keep the lists and the choices
  together (`withSubagents` registers and reports a number of them), and what A serves through them is held against
  what a real server's serves after the same writes (`test/agent-stand-in.test.tsx`: each held before the changes,
  every list in its order, main and the choices compared, the times the writes' own). The transcript's and the coding
  app's worlds serve it (`plugins/transcript/test/transcript-stand-ins.tsx`, `test/coding-stand-ins.tsx`: give
  `codingStandIns` an `agents` of every session of its tree and of `conversations`); the subagents' world writes it
  (`plugins/subagents/test/subagents-stand-ins.tsx`).

**Which tier.** Page stand-ins for what the components decide: the rows drawn from a seed and how they change live,
what a component shows as a grant changes (its controls coming and going), the exact history moves of an act, a
sheet and Back as the page's recorded history takes them, the calls a control makes, renders per row, a hook's
identity. `openPage` for what only a browser has: the look (the layout at the width a step needs, colours),
visibility by hit test, layout and geometry (a menu opening upward, a drag), focus and scrolling, the real history's
traversals across documents and reloads, request waves, and the World's own rules (who sees what) through the real
server. And for these, each kept as one browser run:

- a sheet's traversal and its `history.state` marker on the real Navigation API
  (`plugins/chrome/test/history-moves.test.ts`, "a sheet's open is a push, its close a traversal, a pick from it a
  replace, on a phone"; `page-sheets`, `corner-button`, `share-back`, `manage-dialog`);
- focus a component sets where CSS may hide the target: jsdom makes an input in a `visibility: hidden` box the
  active element, Chromium doesn't; the list, search, pick and history steps around it move, the focus step stays;
- the stored result where it is itself the rule, one real run (`plugins/tools/test/web.test.ts`, "an Editor of Pi
  switches bash off at once"; the other splits' one run on the real store);
- a grant change in the middle of an edit, through the real server (`plugins/sessions/test/defaults-form.test.ts`,
  "keeps what it read of the one it overrides once that can't be read any more");
- one run per role only where the assertions differ by who reads (`plugins/things/test/add-thing.test.ts`: owner,
  editor and guest);
- render invariants under the real link's timing and the production build (`plugins/coding/test/render-counts.test.ts`;
  `plugins/transcript/test/transcript-view.test.ts` the renders per frame in the production build).

A rule tested on stand-ins keeps a browser twin only for what the browser adds (`rail-foot.test.ts` keeps the menu's
direction and the phone's real drawer), at the one width its browser-only step needs.

## UI tests

- **The driver** (`Browser`, `src/api/v1/testing/browser.ts`): `wait(expression)`, `click(selector)` (waits until
  enabled, visible and on top), `type(selector, text)` (inserts text, no key events), `settled`, `evaluate`,
  `back`/`history()`; it keeps `console`, `errors`. `back` returns before the navigation lands: wait with `at`. A
  `wait` expression that throws counts as "not yet". `wait` takes the expression's value as it is: a promise is
  truthy, so a check that awaits reads `evaluate` once its state is reached, or polls it with `eventually`.
  Assert on the plain values `evaluate` returns (text, counts, `=== null` computed in the page; "Footguns", "An
  element in a comparing assertion").
- **The service worker is on** in every page test, as in production (`src/web/public/sw.js`, page.md "Installable and
  offline"): no case meets another's worker (a kept browser context is cleared of it). It keeps the page
  and its code, never data; a page opened again while its server is down starts from it (`page.open` succeeds, the
  chrome says offline), not with the browser's error page. Its install fetches the page, its files and its stylesheets
  once more, and is over by the time it controls the page (`navigator.serviceWorker.controller !== null`): read its
  caches once then, no polling. Its context is off the record, so Chromium's installability check answers
  `in-incognito` and stops there (a normal profile answers none): assert the manifest and the icons yourself
  (`test/installable-page.test.ts`).
- **One Chromium per test process**: each `Browser` is a page in a browser context
  and window of its own in the process's Chromium, so cookies, storage, cache and permissions are the page's alone (an
  `openPage`'s may be a context the case before used, cleared: "Page tests keep their server"), and each page emulates
  focus. A desktop page starts with a mouse (`hover: hover`, `pointer: fine`), a phone with touch
  (`hover: none`, `pointer: coarse`). For mouse hover after a phone use a new desktop page: `size(DESKTOP)` on the
  same page turns off touch but restores the machine's own pointer, which can be none in headless Chromium.
  The Chromium starts at the first page, again once it died, and closes when the file's tests
  end (one still starting then is cancelled: its process stopped, its profile removed); a page asked for after that (a
  case that timed out and goes on) is refused, as nothing would close its Chromium. That close is the driver's root
  `after` hook, the root's first: a file's own root-level `after` runs after it, so it can't open a page. Outside the
  test runner (a bench, a script) it closes when its last page closed. A process killed with SIGKILL leaves its profile
  (`pi-roam-browser-*`) behind: no hook runs then. A DevTools call that acts on the whole browser names the page's context,
  `browser.context`: `Browser.grantPermissions` takes it as `browserContextId` (without one the grant goes to Chromium's
  default context), and `Target.getTargets` lists every page of the process (filter by `browserContextId`,
  `plugins/chrome/test/chrome-page.ts` `openPages`). The clipboard is Chromium's, shared by every page of the process: a
  test that reads it checks for text only it wrote (a look's own, `plugins/transcript/test/transcript-view.test.ts`
  "Copy on an answer").
- **One run per look that matters:** a browser case runs at the width or colour scheme its browser-only step needs
  (`PHONE` or `DESKTOP`, light or dark), at both only where its assertions differ by them (the fit at a phone's width
  and a desktop's, a colour compared), and once per reader only where they differ by who reads; each case ends with
  `page.browser.errors` and `page.server.errors` empty. `browser.errors` holds every `reportWarning` line too (`browser.warnings` alone, after
  `openPage({ …, allowWarnings: "<why>" })` or `browser.allowWarnings(why)`); `browser.leave()` takes the page to
  `about:blank`, so what its mounted components read and never used is reported before the last look (`paging` and
  the hooks world's `closeChecked` do it). A test server's `errors` holds its failures only: an apply's note that it
  still waits (every minute it goes on, as under load) is no failure and goes to `waiting`, and the log's line of an
  error a page hit (the page's own, in its browser's errors) to `pageErrors`. `onPages(component, runs,
  check)` (`test/page-tools.ts`) runs a component on the things probe without the chrome, one case per run of `runs`
  (`EVERY_ROLE`: the owner, an Editor and a guest at `DESKTOP_LIGHT`; or the one run its case needs), each leaving the
  page before its checks; an app opens its page with `openPage` at the look it needs (`LOOKS`).
- **Visibility, not existence.** `querySelector(...) !== null` passes on a page rendered hidden or blank, and
  `x?.closest(...) !== null` passes when `x` is missing. Wait for the element itself, then assert
  `checkVisibility({ visibilityProperty: true, opacityProperty: true })` (`click` and `settled` only hit-test).
- **Exact history steps.** `recordHistory(page)` before `page.open`; take the baseline (`historyMoves(page)`) once the
  page shows; assert each step's new calls exactly, never a count of entries
  (`plugins/chrome/test/history-moves.test.ts`; its `moved` helper is local: copy it):

  | Step | New calls |
  | --- | --- |
  | a pick from a desktop menu or popup | `["pushState"]` |
  | a phone sheet opened | `["pushState"]` |
  | a pick from an open sheet (it replaces the sheet's entry) | `["replaceState"]`: open and pick, `["pushState", "replaceState"]` |
  | the sheet's close button | `["traverseTo"]` |
  | a navigation the page settles (the corner menu's Home) | `["pushState", "replaceState"]` |
  | the browser's Back | none: assert `(await browser.history()).index` and `at` |

  To prove nothing more moved, `evaluate(TRACK_TRAVERSALS)`, then `evaluate(TRAVERSALS_SETTLED)`
  (`test/held-traversals.ts`), never a count of frames.
- **What the page sends:** after `recordFrames(page)`, `sentHolds` (id, contract, params) and `sentFrames` (holds,
  releases, calls, follows; a `follow` after its hold is one more wave). `gateFrames`/`releaseFrames` keep a hold
  loading as long as the case needs.
  `recordAttribute` catches every value an attribute takes, also before paint.
- **The first wave:** bring the page to the step before the open (a workspace's `/settings`, its kind's row
  `[data-things-kind-group="<kind>"]`, the thing's ⋯ `[data-things-row-more="<id>"]`), `gateFrames(page, "")` to hold
  back every frame, click the open (the row sheet's `[data-things-thing-sheet] [data-things-row-view]`), then
  `eventually(() => heldFrames(page), …)` until it holds every hold of the open, sent before any answer (`gatedFrames`
  returns too early); release; assert `sentFrames` has no `follow` for those hold ids. The counts per open:
  `test/open-request-waves.test.ts`.
- **An app from its address:** `openPage` with `plugins: []` for a built-in app, its rows made in `as(server, ctx)`;
  open the place's address with `?app=<app>` (at home `/?app=<app>`), or the app's tile on home
  (`[data-app-tiles]`); over a whole-page view with no bar, `[data-corner-button]`, then in `[data-corner-popup]`
  `[data-switcher-app="<app>"]` (`[data-switcher-home]` there); assert what opened is visible
  (`plugins/chrome/test/corner-button.test.ts`). An app not listed (`listed: false`) has no entry: open its address.
- **Switching sessions in one document:** a second `page.open` reloads and can't catch state kept across a switch.
  Go with `history.pushState({ roamEntry: crypto.randomUUID() }, "", path)` in `evaluate`
  (`plugins/transcript/test/session-view.test.ts`), or `test/plugins/page-opener` (`useLinks().open`); entries at
  chosen times come from `test/plugins/transcript-answer`. Test A → B → A: going to a session the page doesn't hold
  remounts anyway, so state carried from one session to the next (a component of your own not keyed by its target)
  shows only on the way back to a still-held one (there: "returning to a session the page holds marks its newest answer
  shown read").
- **A link under a framing host's link base:** pass `test/plugins/framing-host` in `plugins`: it gives `LinkBase` a
  fixed base (`LINK_BASE`, its `link-base.ts`), so a link site's `href` is checked without a framing host;
  `changeBase(base)` is a page expression giving another base (`null`: none), and `hrefIs` (its `href-is.ts`) waits for
  the expected `href`: a link drawn before the page has the link base's registry, or before `changeBase`, shows an
  earlier one.
  A link site's click needs no case of its own: the base's one listener follows it, and its rules (the modifier keys
  among them) are pinned once, in `test/follow-links.test.ts`; a site's case clicks the link and waits for the address
  (`at`). The real new-tab clicks are the corner menu's and the apps sheet's (`plugins/chrome/test/`,
  `clickElsewhere`): the platform's new-tab modifier, Cmd on macOS (where Ctrl and a click is a context menu, no click)
  and Ctrl elsewhere.
- **An apply while open:** a new plugin goes into `server.userRoot`, a folder with its `plugin.json` (`manifestOf(name)`,
  `test/support.ts`; a single file or a folder without one is refused, listed and never run); the next `apply` loads it
  (no dirty mark comes: `plugins/chrome/test/plugins-chip.test.ts`). A built-in: copy its folder (it imports other
  plugins only through their contracts, `@earendil-works/pi-roam/v1/<plugin>`, so it builds alone), `leaveOut` the original
  and pass the copy in `shipped` (`plugins/host-bridge/test/test-pi.ts`; each copy passed is a repository of its own in
  a root of Pi Roam's built-in plugins, `server.shippedRoot`, where a copy put while the server runs loads at the next
  apply: `plugins/search/test/server-install.test.ts`; `kindE2E(["backup"], ctx)` does it for the folders it names).
  Copy only what the case edits: the other built-ins then load from the checkout, whose builds the run's facet cache
  serves (a copy builds every time, every part of every plugin in it). `testServer({ builtIn })` on a copy of the whole
  `plugins/` is for a case that needs the built-in root itself to change. Finish writing the edit, call
  `apply(ctx)` once and check each step's `failed` (`plugins/control/test/plugins-e2e.test.ts`).

## Hot swap

An apply replaces a plugin's code while the page, the server and the workers run on: the old generation must be
collected, or every apply keeps another copy of the plugin's module state (Chord's design §21, "Loader D"). One
retained closure keeps its whole generation: a facet's files are one script with one scope. The bar, one for the page,
the server and the worker: **at most the current and the previous generation**. After apply k every generation up to
k - 2 is gone on every host; the one apply k replaced may live until apply k + 1 (the page remounts its UI when an
apply ends, and what React keeps of the last render goes with the next). Anything older, or growth, fails with what
holds it. `hotSwapProbe({ lane, plugins }, ctx)` (`/v1/testing`, `src/api/v1/testing/hot-swap/`) checks it for your
plugin:

- it copies `plugins`, finds their facets as Chord's discovery does (every layout it accepts) and ends each facet file
  with a generation token (an object kept in the script's scope, held weakly by its host), and opens a real server, a
  session's worker and one page document; a run that marks nothing, or names a removal no copied folder is, is refused;
- the first load must run every generation 0. Before starting the worker and the page, the probe turns on any
  marked plugin that ships off in its test Pi. Each apply edits the marked facets; each host's outcome is its own (the
  server's and the worker's reload reports, the page's publication, the plugins the page's client reports it kept on
  their old code). Every failure they report is listed in `applyFailures`, by host and plugin, edited or not (a
  removal can break a plugin importing the removed one's files). A plugin a host kept is expected on its old generation
  there, its rejected generation retired like any replaced one; every other edited facet on its new one. After the apply
  the probe waits for the page to take the scripts or its client to report. If the server reloaded the runner, it waits
  for the held worker's new pid before reading its tokens: the old runner stops every worker. Then the page is idle
  (two frames drawn, then an idle callback), every host's garbage is collected, and it checks at once:
  every expected generation alive (else the check proves nothing: the run ends; the first load's generations are
  checked so too), and every generation retired before this apply gone. One still alive within 5 s of the apply that
  retired it is collected and read again until it goes or that time passed, then once more after the page settled;
  only then it counts as retained: sessions' worker keeps a reloaded generation's references for 5 s so that calls
  under way through them finish (`HAND_OVER_MS`, `plugins/sessions/holding.ts`), and two applies can come sooner. So
  that every run checks something, `applies` is at least 2 (3 by default) and a removal is followed by one more apply
  of what is left (removing every marked plugin is refused). A stopped rollout, a host outcome it can't place, an expected generation a host doesn't run, or
  fewer than 2 `applies` ends the run: the probe rejects with an Error carrying the report's text;
- every lane tours once before the first apply. `lane`: `together` (every marked plugin per apply, the page toured
  between), `idle` (no further tour: readers that never render again), `alone` (one plugin at a time, the others
  untouched); `remove` takes plugins out at the end;
- the tour is what a person reaches, in the same document (never a page load, which would start every generation
  over; the probe throws if one happens): the session in the coding app with an agent turn and every side entry its
  "+" menu adds, the start screen, Home and every other listed app, every view and Settings face Opens with offers
  on Pi, the project, the session and the owner, and the `targets` you add. The probe's map app draws the chrome's
  `AppTiles` at home to pick each listed app: Home's own buttons are only Coding and Craft an app;
- the page runs production React (the page base is bundled so), whose fibers keep no debug records; a retaining path
  counts a WeakMap entry only once both its key and the map are reached (an ephemeron), and skips the probe's own
  `WeakRef` reads;
- the report (`HotSwapReport`): `retained` (each with its retaining path from that host's heap snapshot, read once per
  host and step, then removed unless `keepSnapshots` keeps it in `out`), `applyFailures`, and the Markdown `text`,
  which states the bar and which a failing assertion prints whole.

```ts
const report = await hotSwapProbe({ lane: "idle", plugins: [PLUGIN] }, context);
assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
```

Run it as a browser test on your plugin; it collects garbage on the server, in the test's process, without a flag.
The whole suite (`npm test` with browser tests) runs `test/hot-swap-together.test.ts` and `test/hot-swap-idle.test.ts`
(every built-in, all kinds), `test/hot-swap-alone.test.ts` (one case per built-in, one job), and the probe's controls.
A change's minimal set (and a `--changed` run) takes all three lanes only for a change to the base's plugin loader,
facet builds or apply path, Chord's plugin loading and facet reloads, `plugins/runner/`, `src/api/v1/testing/hot-swap/`,
`test/plugins/hot-swap-*/`, a lane's file or `test/hot-swap-built-ins.ts` (`HOT_SWAP` in `scripts/test-changes.ts`).
A change to another plugin alone runs none of the three before it lands; the run after landing runs them all.

`test/hot-swap-controls.test.ts` follows the ordinary browser rules. It checks a leak that keeps every generation
for good, which the probe must report on every host with its holder, a plugin in `src/`, a removal naming no folder
or every marked plugin, a run applying fewer than twice, a failed first load, a kept-old failed staging on the
server and on the page (and a rejected generation that leaked, reported with its path), a removal, a late contribution
of a restarted object, a memoized child given another plugin's handler as a prop next to one reading it itself (both
within the bar), a hand-over waited out within its bound and reported past it, and that nothing is left behind.

Their cost in a run, measured on a 32-CPU machine through `scripts/test.ts`
(Chromium's own CPU not counted): the controls about 3 minutes wall and 4 minutes CPU, `together` and `idle` about 30 s
wall and a minute CPU each, `alone` about 8 minutes wall and 14 minutes CPU in one job (13 s a built-in).
What a plugin must do to pass is the plugin guide's rule on what outlives its owner (`plugins.md` §7).

## Footguns

**A sleep or a deadline on a wait** fails on a loaded machine with nothing wrong.

```ts
// wrong
await new Promise((r) => setTimeout(r, 200));
await Promise.race([until(ref.newest, ({ version }) => version === 2, ctx), timeout(2000)]);
// right: the case timeout is the guard; `within` names the wait if it hangs
await until(ref.newest, ({ version }) => version === 2, within("version 2", ctx));
```

**A deadline hidden in a hold.** `readyTimeout` races the machine like any other deadline.

```ts
// wrong
const ref = await ctx.get(DocumentKind.contract, params, { readyTimeout: 500 });
// right: the host's default wait; the case timeout is the guard
const ref = await ctx.get(DocumentKind.contract, params);
```

**An element in a comparing assertion** takes the machine's memory instead of failing. A failing `assert.equal` or
`deepEqual` (`node:assert/strict`'s `strictEqual`, `deepStrictEqual`), or `partialDeepStrictEqual`, diffs its operands
even when given a message: Node inspects both to depth 1000 (no `util.inspect.custom`), then runs a diff that holds,
against `null`, about 8 × lines² bytes outside the JS heap, synchronously. A rendered element reaches the whole page
through its React fiber (`__reactFiber$…`): about 400,000 lines, gigabytes a second, past the case timeout and
`--max-old-space-size`. Any operand whose inspection reaches a large graph does the same (a page stand-in, a host).
The `not` forms don't diff, but without a message they print the inspected operand (seconds, up to a GB): keep
elements out of them too. Compare text, counts, or `===` in `assert.ok`.

```tsx
// wrong: fine while it passes; the day it fails it never returns
assert.equal(page.screen.queryByText("Signing in…"), null, "no claim to sign in");
assert.equal(document.querySelector("[data-piece-app]"), drawn);
await waitFor(() => assert.equal(page.screen.queryByText("note 1"), null));
// right
assert.ok(page.screen.queryByText("Signing in…") === null, "no claim to sign in");
assert.ok(drawn !== null && document.querySelector("[data-piece-app]") === drawn, "the same app, mounted");
await waitFor(() => assert.ok(page.screen.queryByText("note 1") === null, "note 1 gone"));
assert.equal(document.querySelector("[data-row]")?.textContent, "note 1");
```

`test/assert-operands.test.ts` refuses, in every test file, such an assertion whose operand is a query (`getBy…`,
`queryBy…`, `findBy…` and their `All` forms, `querySelector…`, `closest`, `getElementById`, `getElementsBy…`), an
element property (`activeElement`, `parentElement`, …), an item of a list of elements (`[i]`, `.at`, `.item`, `.find`,
…), a name bound to one in its scope (destructured and loop variables, assignments, a function of the file returning
one), or an array, object, `Array.from` copy, condition or fallback (`?:`, `??`, `||`) holding one; a value read off an
element (`.textContent`, `.length`, `.getAttribute(…)`) passes. It reads syntax, not types, so it misses an element from
a helper in another file, a method, a parameter, a property (`page.row`, `ref.current`, `event.target`,
`document.body`), or a callback's result (`const row = await waitFor(() => …)`): the rule is yours to keep.

**A click without real input** "works" on a hidden or covered button.

```ts
// wrong
await browser.evaluate(`document.querySelector("[data-pane-close]").click()`);
// right: visible, on top, real mouse events
await browser.click("[data-pane-close]");
```

## Reference code

- A kind: `plugins/markdown-documents/test/server.test.ts`: its setup, a live regrant ("denies Leo once his None row
  on the document lands: live on the same hold"), holders across a reload ("is followed live by a holder across a
  reload of the plugin"), GC ("is collected"); counted work `plugins/html-widgets/test/server.test.ts` ("is one run of
  the newest's query however many hold the widget"); a shaping part `plugins/environments/test/worker.test.ts` (`giving`); a kind's agent tools
  `plugins/markdown-documents/test/worker.test.ts` (scripts through `testHarness`); end to end with an edit and an apply
  `plugins/backup/test/e2e.test.ts` ("is kept through a reload of the plugin while the owner holds it").
- A facet alone: `plugins/runner/test/worker.test.ts` (`testPlugin`, mocked timers).
- Component tests: `plugins/coding/test/rail-foot.component.test.tsx` (a built-in's real facets, history moves, a sheet).
- Page stand-ins:
  `plugins/markdown-documents/test/document-view.stand-ins.test.tsx` (a kind's stand-in over a shared text's owner, a
  stored edit mode),
  `plugins/sessions/test/session-mark.stand-ins.test.tsx` (a Selection and a level, a mark set live),
  `docs/recipes/rc-counter/test/counter-view.test.tsx` (the page host drawing a kind's view at its address),
  `test/page-stand-ins.test.tsx` (every seed and setter).
- Pages: a plugin's own view, `plugins/sessions/test/web.test.ts`;
  `plugins/chrome/test/history-moves.test.ts` (exact history calls), `plugins/chrome/test/page-sheets.test.ts`
  (visibility by hit test).
- A unit with a GC case: `plugins/transcript/test/conversation-model.test.ts`.
- Helpers: `test/until.ts`, `test/mutate.ts` (`survivors`), `src/api/v1/testing/` (`/v1/testing`: `kindServer`,
  `thingsStore`, `pageWorld`), `test/page-tools.ts` (the frame recorder and gate, `onPages`),
  `test/things/plans.ts`, `test/transcript-page.ts` (`COUNT_RENDERS`, renders counted through
  React's DevTools hook),
  `src/api/v1/testing/browser.ts` (`click`).

## Don't copy

- `readyTimeout` on holds (`test/topology.ts`'s `READY`, `test/things/make.test.ts`, and per-test ones in sessions,
  backup, coding, control): deadlines.
- `plugins/coding/test/mutations.ts` (and sessions', providers'): rules without `fails`, so a page that never loads
  counts as caught.

## Performance and benches

Performance work reads [performance.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/performance.md): benches, `bench:compare`, profiles, counters and the 55 MiB
worker budget. A change's checks don't run benches: `npm run check` type-checks `bench/**`, and a change that breaks a
bench fixes it to compile. A change about cost runs its bench against main (`bench:compare`).

## Where to read next

Source: `src/api/v1/testing.ts` and `src/api/v1/testing/`, `src/api/v1/testing-page.ts` and `src/api/v1/testing/page/`,
`bench/compare/`.
