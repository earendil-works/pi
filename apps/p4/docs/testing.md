# Testing a package

Tests are fast, isolated and deterministic: every case gets its own server, sessions and stores; a test waits for
an effect it caused; nothing fails in the background but what the case asked for. A failure under load is a bug until
its cause is known.

## Setup and commands

p4 needs Node 26.3.1 or newer, tests included. On slayer the default `node` is 24:
`export PATH=/home/badlogic/node-v26.11.1-linux-x64/bin:$PATH`. p4's base has no terminals yet: they come with the
terminals item ([ERNDL-1263 p4: terminals reimplemented](https://linear.app/earendil/issue/ERNDL-1263)), with the
machine's terminal host and pi-env's daemon (moved there from [ERNDL-1261 p4: environments
reimplemented](https://linear.app/earendil/issue/ERNDL-1261)). p3 builds that daemon today, and
p4 will once that item brings it: a checkout builds it with Rust (`cargo`, on the `PATH` or in rustup's
`~/.cargo/bin`; https://rustup.rs), in `apps/p3` with `npm run build:daemon`, which p3's `npm test` runs first (a single
test file run by hand needs it built once, and again after a change of `packages/env/daemon`). On slayer `cc` is a zig
shim, whose linker warning ("ignoring deprecated linker optimization setting") each build prints:
harmless. The daemon's own Rust tests (`cargo test` in `packages/env/daemon`) need a temporary directory outside a git
repository, and slayer's `/tmp` has a `.git`: `TMPDIR=$(mktemp -d /var/tmp/x-XXXXXX)`.

| Command (in `apps/p4`) | What |
| --- | --- |
| `npm run check` | Biome and TypeScript over p4 (the root check skips `apps/`); clean before every report |
| `npm test` | every `test/*.test.ts` and `plugins/*/test/*.test.ts`, from source (with the terminals item, it builds the daemon first: `npm run build:daemon` in `apps/p3` today) |
| `npm run test:bench` | every `bench/test/*.test.ts` (the compare's and each bench's, run quick): the daily run on main runs it, never an item's rounds or gates (rule 12) |
| `node --conditions=source --disable-warning=ExperimentalWarning --test <file>` | one test file |
| `npm run bench:compare -- [--quick] [bench ...]` | the benches A/B against origin/main (`performance.md`, "Comparing"), for chasing a regression of the daily run, never while building, reviewing or gating; on slayer `--prepare` under `heavy.sh test`, then the compare under `heavy.sh bench` |
| `npm run release:p4:local -- --out /tmp/p4-release --force` (from the repository root) | builds and installs the release outside the repository and runs `test/release/*.test.ts` against it; `--bench` runs `bench/skeleton.ts` and `bench/harness.ts` against it: the latter's worker part is the memory test (p3's old base's, ported), and it fails when a worker passed the 55 MiB budget, which only a release run checks (`performance.md`) |

Run the release command when your package changes what the release ships (its files, its dependencies) or what a
worker loads.

## The tiers

A plugin's own tests live in its `test/` folder (`plugins/<name>/test/<file>.test.ts`): no build reads that folder and
no release ships it. Both of its tiers are there: the plugin tier (`testPlugin`, one file per source file) and its end
to end cases (`testServer`: HTTP, `/chord` links, workers, an apply, a restart; the sign-in plugin's and the runner's).
They import the API only, as a third party's do, the helpers from `@earendil-works/p4/v1/testing`, never p4's
`src/`; two exceptions, both the runner's: `WORKER` (`src/install.ts`) where its tests fork a real worker, and
`src/api/v1/control.ts` by path for its stand-in worker (it speaks the control messages; `/v1/server` costs 350 to
500 ms per start, and the suite forks dozens). `test/` holds the tests of the base and of the whole (the topology, the
command, the release, the bases, an apply after a base edit).

**1. Plugin** (milliseconds): one facet built as production builds it, on an in-memory host with its kind's
principal, address and API modules, beside the base's facet as the real host has it: on the server `ServerRuntime`
(a server that does not listen, starts no session worker and applies nothing; its `plugins` view shows nothing but
the failures a runner reports through `workerReported`) and the base's registries
(`WorkerRunners`, `WorkerRunnerWraps`, `LinkOpened`, `ServerCommands`, composed as the server composes them), on a worker `WorkerRuntime`
and `WorkerBusy`. Each test gets a temporary directory of its own (the runtime's `dataDir` or `dir`), removed at its
close. Chord's HTTP component is not there: its registries (`Http`, `Authenticators`) are collected for the test
(`t.contributions`). The installed release runs a third-party plugin's own test this way. Model:
`plugins/runner/test/worker.test.ts`. For a runner's or a wrap's unit tests, `workerScripts(root, context)` builds a
root's worker scripts as a Pi does (`plugins/runner/test/runner.test.ts`, with its typed fixtures in
`plugins/runner/test/workers/`).

```ts
import { testPlugin } from "@earendil-works/p4/v1/testing";
const t = await testPlugin(fileURLToPath(new URL("../", import.meta.url)), {
	kind: "server",                            // or { kind: "worker", session: "s1" }
	stubs: [],                                 // small facets serving the contracts t.unserved() lists
}, context);
try {
	// A principal is identity only: what a person may do is data the plugins read.
	const person = { kind: "person", id: "p1", name: "Ann" } as const;
	await t.root(async (ctx) => { /* ctx.get(...), calls, asserts */ }, context, { principal: person });
	assert.deepEqual(t.unserved(), []);
} finally {
	await t.close(context);                    // also removes the test's directory
}
```

**2. Topology** (fast, most cases of a plugin): the server and session workers as hosts in one process, linked in
memory, each with its own SQLite store, the plugins imported as modules; the base's own pieces are the real ones (the
base facets and the route's admission exported by `src/server.ts` and `src/worker.ts`), and the server loads the
built-in plugins and the probe. `test/topology.ts` gives `topology(context, idleMs?)` with `client(principal)` (any
principal), `reload(plugin, session?)` (a plugin's objects restart, as after an edit, on the server or on a worker),
`count(metric)` (the server's counted work), `workers`, `errors`, `closed`. Model: `test/topology.test.ts` (the route's
admission, reloads while in use, counted work). Where it stops: workers are hosts, not processes (no fork, no IPC, no
exit), the route does not ask the runner, and a reload renews a facet object instead of building edited source: the
runner's processes, an apply and edited scripts are tier 3.

**3. End to end** (`testServer` of `/v1/testing`): p4's real server in the test's process on a temporary data directory,
its session workers as real processes forked from the install's worker entry, its plugins built as a Pi's are: the
built-in ones, the plugins under test (`plugins`: their directories, from a root of their own) and the data directory's
user root (`userRoot`), where a test writes plugins of its own and applies them. It gives `client(principal, ctx)`
(signed in as any principal over WebSocket, as a page is: a person's token carries a sign-in id of its own, so the base
records the link as it records a page's), `token(principal)` (a bearer token for an HTTP route's request; the test
sign-ins end when the server stops), `host` (the server's host: `root`, the base's registries), `plugins` (the watcher's
marks), `workers(ctx)` (the state of the runner the base uses, its wraps included), `apply(ctx)` (through the base's one
apply path: with its `restartNeeded`, `comparison` and `record`), `restart(ctx)`, `stop(ctx)` (the data directory kept)
and `close(ctx)`; workers idle 300 ms by default (`idleMs`). The test sign-ins sit beside the built-in sign-in plugin,
whose link check judges a link by the token it carries and leaves a test token (another shape) alone. The tests' own
`test/support.ts` adds the probe (`PROBE`: a plugin under test that drives a session's worker, serves the route's
`SessionAccess` as a test sets it with `letIn` and `shut`, has the commands `probe.start`, `probe.image` (the last
started worker fits an image and collects after it), `probe.script` (it runs a code-mode script in a thread of its
`WorkerRuntime.codemode`) and `probe.commit` for a launched server, and whose route `GET
/_probe/principal` answers who a request signed in as), the person `ANN`, `constantPlugin(name, value)` (a single-file
worker plugin serving one value), `alive`, and for launched processes `launch` (a foreground `p4 server`) and
`childrenOf`. Models: `test/skeleton.test.ts`, `plugins/runner/test/runner-e2e.test.ts`.

```ts
import { testServer } from "@earendil-works/p4/v1/testing";
const t = await testServer({ plugins: [PROBE, fileURLToPath(new URL("../", import.meta.url))] }, context);
try {
	await letIn(t.host, "s1", ANN, context);                              // `test/support.ts`: the probe's SessionAccess
	const client = await t.client(ANN, context);
	const held = await client.get(MyWorkerContract, { session: "s1" }, context);   // the session's worker starts
} finally {
	await t.close(context);
}
```

After an apply that reloads the runner plugin, the next runner is contributed after the apply returned (its
predecessor closes first): wait for it with `until` on the `WorkerRunners` registry before the next hold, never on
the apply's answer (`chord-practices.md`, Reload).

**4. The command** (a few cases): `p4` launched as processes of its own on a temporary home, including what a crash
leaves behind (sockets of killed processes, a supervisor's restart) and a server that does not stop. The command's
channel is a Unix socket: these cases, like p4's guarantee, are POSIX only (Windows: ERNDL-1059). Model:
`test/command.test.ts`. **The boot smoke** (`test/boot.test.ts`) is the first p4 a person meets, end to end: a fresh
Pi launched as `p4` launches it prints the owner link; the link's page posts its fragment's token and gets a sign-in
token (no cookie; the link is used up); a client links with that token as its subprotocol, as the page does; `Me`
answers the owner, who reads and writes a notebook server code made in Pi (`test/plugins/boot/`).

**5. The release** (`test/release/release.test.ts`, run by `npm run release:p4:local` against the install it makes
outside the repository): what the package holds, the command, a worker forked from the release's own bundle (it fits an
image with the installed pi-images and collects after it, and runs a code-mode script in a thread of the shipped
`codemode-worker.js`; both again under a nested install, where npm hoists nothing), the page's base built in the
install (an apply's web step reloaded, `GET /_chord/web/base` answers its hash), and a third-party plugin written
against the installed API alone (type-checked; its own tests run on the installed `/v1/testing`, the plugin tier and
end to end, the installed server forking its workers from the release's bundle; loaded from the Pi's user root, asked
over the data directory's socket: a launched server has no sign-in to connect a client with), and a third party's web
facet (JSX, the page's host packages, `/v1/web`'s icons) type-checked against the install's declarations alone: every
file the check reads is the facet's, the install's or TypeScript's library, and an icon outside `/v1/web`'s set is
refused. Run the bench against the install with `--release` (or the script's `--bench`).

**6. An edit of the base** (`test/apply.test.ts`): a copy of p4 (`test/copied.ts`, rule 9's layout) launched as
`p4 server`, its base files edited as an owner editing p4 does, then applied: the apply names them as restart needed
and restarts nothing. Never edit the checkout's own base files in a test.

## What every package tests

1. **Each case of the plan,** in its tier, named after the rule it pins.
2. **Effects the test caused:** `until(member, done, ctx)` (`@earendil-works/p4/v1`, the one the base and the
   plugins use) for changes made elsewhere; after a call on the same reference the value is already there;
   `eventually(probe, done)` (`test/until.ts`) only for what no watchable shows (a process's exit, a file). No sleeps
   for synchronization. `test/until.ts` imports nothing of p4: a built-in plugin's own tests use it too.
   **A wait has no deadline of its own.** A deadline on a wait races the machine's speed: on a loaded machine (the
   gates run every suite at once beside other work) a wait that is right takes many times as long as alone, and fails
   with nothing wrong. The case's timeout is the one hang guard (`--test-timeout=120000`, as `npm test` runs; Chord's
   and Durable's vitest configs alike), and a case that times out names the waits it stopped in: `within("what",
   ctx)` names a wait and `eventually` its last result, both printed after the case (`test/until.ts`), and the
   browser driver's `wait` prints its expression with the page's address, console and a screenshot. A test client
   (`testServer`'s `client`, `ownerClient`) waits for an object as a page does, with the host's default. Where a
   rule itself is timed (a debounce, an idle stop, three Ctrl-C within a second), the case paces its steps by what
   the code under test has done, never by its own clock alone; a bound on elapsed time is a lower bound that load can
   only lengthen, never an upper one.
3. **Access:** every object refuses the principals it does not serve (`forbidden`); a person sees only what their
   admission allows.
4. **Reload:** every facet you touch, reloaded while used (a list open, a worker held): nothing lost, no error. Model:
   `test/topology.test.ts`, "reloads while in use".
5. **Query plans:** for every named query, `EXPLAIN QUERY PLAN` of the SQL Chord runs (first page and after a
   bookmark) searches the named index with no temporary B-tree. The tools are `plugins/things/test/plans.ts`
   (`recorded`, `first`, `pages`, `assertPlans`): each read is recorded on its own, every statement's own-table step
   is checked against that read's expectation, and `pages` reads a real next page (the test seeds a second row). Models:
   `plugins/things/test/plans.test.ts`, `plugins/sign-in/test/plans.test.ts`.
6. **Counted work:** Chord counts its work as metrics (`chord.query.runs`, `chord.query.probes`, `chord.link.*`);
   assert them per common action through the in-memory telemetry adapter (the topology's `count`). Model
   (`test/topology.test.ts`): what a hold of a session's worker costs; p3's `apps/p3/test/topology.test.ts` has more
   ("a rename runs only the reads that show the renamed session"). The things layer's World counts its work: the views
   it asks (`things.world.asks`), the answers and lists it computes (`things.world.computes`, `things.world.lists`), the
   facts it patches by key (`things.world.patches`), the archived folds it reads (`things.world.archived`) and the
   picker's reads (`things.picker.reads`): a cost that grows with the tree, not with the change, shows there
   (`plugins/things/test/group-object.test.ts`, "what a group view costs").
7. **GC:** every cache is a `WeakMap`, and nothing holds what it was keyed by; drop its owner, collect, assert the
   entry is gone (`collected` of `test/until.ts`):

   ```ts
   const ref = (() => new WeakRef(makeOwner()))();
   assert.ok(await collected([ref]));
   ```

8. **Reviewers' reproductions** become regression tests.
9. **Mutation check** before reporting: undo each rule and fix one at a time in a copy under `/tmp`; a test must fail
   for each. The copy needs its own package links: copy `apps/p4` to `/tmp/x/apps/p4` and make
   `/tmp/x/node_modules/@earendil-works/` a directory of links, `p4` to the copy and every other entry to the
   repository's (linking the whole scope makes p4 resolve to the checkout, and mutations do nothing);
   `test/copied.ts` makes this layout for a test. `test/mutate.ts` runs a plugin's list of mutations in such a copy
   (`--rule=<rule>` for only the named ones), as `plugins/things/test/mutations.ts` and
   `plugins/harness/test/mutations.ts` do. A test must fail at the rule's own assertion, not elsewhere (a page that
   never loads fails every case): a mutation's `fails` names what its check must print (the assertion's message, or
   the expression a wait gave up on), and a check failing without it counts as not caught (`ELSEWHERE`); a `fails` text
   the passing check prints already (a test's title) is refused before any mutant runs. A case a mutant hangs times
   out at two minutes, as in `npm test` (rule 2), so its file goes on and prints the failures that name the rule
   before the check's kill at five minutes. Chord is
   linked into the copy, not copied: a rule of a Chord hook `/v1/web` re-exports is undone by shadowing the re-export
   with a broken hook, which an explicit export does.
10. **Serial and loaded:** the suite passes with `--test-concurrency=1` and with four `npm test` at once.
11. **No leaks:** a failed case closes its sockets and processes (`t.after`, `finally`); one leak hangs the runner.
12. **Benches with every feature** that could regress performance (`performance.md`, "How to measure"): its
    benches in the result format, each with a test in `bench/test/` that runs it quick and pins the metrics it
    declares (`bench/test/skeleton.test.ts`, `bench/test/things.test.ts`). While the item is built, reviewed and gated
    they only type-check (`npm run check` covers `bench/**`; a change that breaks a bench fixes it to compile): no
    bench, bench test (`npm run test:bench`) or `bench:compare` runs then. Every bench and bench test runs once a day on
    main (`performance.md`, "The daily run"), and a regression is chased from there. A bench with a p3 side records the
    same names there (`--app p3`), so one run compares the two.

## A kind's tests

What a kind plugin tests and with which helper, tier by tier. The helpers are p4's, in `apps/p4/plugins/things/test/`;
the worked example is the notes plugin's `apps/p4/plugins/notes/test/`, one file per source file. Paths without a
prefix are under `apps/p4/`; a case p4 has no kind for yet points at p3's (`apps/p3/...`), whose API is the old one.

**The helpers:** `kindServer` (`kind-server.ts`; its `giving` hands `fn` the kind's `HarnessPart` built from real
references held as the session's worker, and `runTool`/`toolNames` take that part), `refused`, `checkCatalog`
(`catalog.ts`), the test host `world` (`world.ts`, with `stop` for a restart on the same file, `crash` for a process
dying under its store, `runs(job)` for the things store's unsettled job runs), the reference model of the access rules
(`reference.ts`, against which `access.test.ts` runs random writes), the interface tests' test interface (`devices.ts`:
a device interface and two kinds implementing it from two plugins, `test.local` and `test.remote` with an address in its
own store behind its own Edit tick) and the mutation check (`mutations.ts`, on the shared runner `test/mutate.ts`, run
by hand through `heavy.sh test`: each rule undone in a copy, spliced in and read back, one test must fail; a rule of the
types, `types: true`, fails the type check of its test; `--rule=<rule>` runs only the named ones, each run in a copy of
its own, so a round checks the rules it adds or changes side by side). A test of a things plugin module imports
`@earendil-works/p4/v1` before it: `/v1` re-exports the things layer's shared modules, which import `/v1` in turn, so
one of them loaded first would meet `/v1` half-loaded (`plugins/things/test/messages.test.ts`). A part that needs the
real harness (its tools in a conversation, a model's answer, a restart) is tested with the harness's test world,
`harnessWorld` (`plugins/harness/test/world.ts`: a worker host on a SQLite store with the things and harness plugins'
worker facets, a fixture holding and session settings the test sets, a faux model-provider kind, `stop` and `at` for a
worker restart), until [ERNDL-1331 p4: testHarness in /v1/testing for third-party plugins' harness
parts](https://linear.app/earendil/issue/ERNDL-1331) brings `testHarness` to `/v1/testing`. A test that needs a model
provider (a session's models, the model picker, a make's `model` requirement) makes one with
`testModelProvider(server, { workspace, by, script? }, context)` (`/v1/testing`): a thing of the test kind
`test-models.faux`, no sign-in, its two faux models (`faux-1`, `faux-thinking`) answering the script in turn; its plugin
`TEST_MODEL_PROVIDER` is loaded with `testServer`'s `plugins` (`plugins/providers/test/testing.test.ts`).

| Helper | What it is | Where |
| --- | --- | --- |
| `kindServer(plugin, Kind, context, beside?)` | the plugin tier for a kind: the kind's server facet beside the things plugin's on a counted host. It gives `person(name, workspace?)`, `workspace(session)` (a workspace with that session's agent put in), `thingIn(where, name?)`, `tick(where, thing, party, tick, gives)`, `holding(principal, where, thing, fn)`, `granted(principal, where, thing)`, `holders(principals, where, thing)`, `count(metric)`, `reload()`, `giving(at, things, fn)`, `worker(session)`, `close()` | `plugins/things/test/kind-server.ts:46-87` (each method with its doc comment) |
| `giving` | the kind's harness part, taken from its built worker facet, given real references held as the session's worker: `fn` gets the part's extension. `runTool(extension, name, args, context)` runs a tool as the agent would; `toolNames(extension)` lists them | `plugins/notes/test/worker.test.ts:38-41` |
| `refused(promise, code, key?)` | asserts a refusal's code and the key of its message | `plugins/things/test/kind-server.ts:257-270` |
| `kindE2E(context)` | tier 3 for a kind: the real server on a copy of the built-in plugins, with `person`, `thingIn`, `ticks`, `client(principal)` (over `/chord`, as a page) and `reload(folder, plugin)`, a real edit of the facet and an apply | `plugins/things/test/kind-e2e.ts:19-87` |
| `checkCatalog(messages)` | every key of the catalog has a text, and a second catalog renders in its place | `plugins/things/test/catalog.ts:8-28` |
| `openPage`, `Browser`, `PHONE`, `DESKTOP`, `BROWSER_SKIP`, `SHOTS` | a page test's server and browser, and the browser driver (below, "UI tests"), from `/v1/testing` | `src/api/v1/open-page.ts`, `src/api/v1/browser.ts`; the driver's own test `test/browser.test.ts` |

```ts
// plugins/notes/test/server.test.ts: every case gets its own server
let n: KindServer<typeof NotesKind>;
beforeEach(async () => {
	n = await kindServer({ name: NOTES, root: ROOT, server: notesServer }, NotesKind, context);
});
afterEach(() => n.close());

it("follows the grants live, on the same hold: Write withheld leaves a reader, removed from Pi denied", async () => {
	const ann = await n.person("Ann");
	const notebook = await n.thingIn(n.pi);
	await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
		await notes.add!({ text: "first" }, ctx);
		await n.tick(n.pi, notebook, { kind: "person", person: ann.id }, "write", false);
		await until(notes.state, (state) => state.kind === "live" && notes.add === undefined, within("a reader", ctx));
		assert.deepEqual([...notes.granted].sort(), READ);
		// … then removed from Pi: `notes.state` fails, denied
	});
});
```

| What is tested (guide §8) | How | The notes plugin's case |
| --- | --- | --- |
| the kind (8.4) | registered by its plugin; named by its thing, a rename followed; a make's first note; its content gone with its last link, only its own; `deleted` run again | `plugins/notes/test/server.test.ts:67-127` |
| who gets what (8.1) | a person put in, the agent, each tick alone, the owner, nobody outside: assert the granted names and the members. Guests: with shares | `plugins/notes/test/server.test.ts:130-197` |
| a grant changed while held (8.2) | the same hold loses or gains the member, live; removed from the workspace: denied | `plugins/notes/test/server.test.ts:198-214` |
| hidden (8.3) | hidden in a workspace: denied there, live, still there where shown | `plugins/notes/test/server.test.ts:216-231` |
| refusals | the code and the message's key; values outside the schema | `plugins/notes/test/server.test.ts:319-333` |
| lists | each caller's pages; no gap and no duplicate as rows move; a page read now | `plugins/notes/test/server.test.ts:336-428` |
| a setting | state plus a method behind a tick (target §3: no settings): its default, the method reaching every holder, a value outside the schema refused, gone with the thing | `plugins/notes/test/server.test.ts:430-490` |
| making a thing | `n.thingIn` makes one through the things store as server code; a kind with an `input` tests it through the make path (`making` gets it, an input outside the schema is refused) | `plugins/notes/test/server.test.ts:83-99` |
| reload (8.6) | plugin tier: `n.reload()` while held, pages and holds kept. End to end: `kindE2E`'s `reload`, both holders rebind, nothing reported | `plugins/notes/test/server.test.ts:391-409`; `plugins/notes/test/e2e.test.ts:31-71` |
| counted work | `n.count("chord.query.runs")` per common action, the number pinned: a shared live query runs once however many hold it, a list once per holder, nothing for what did not change; a change rebuilds only what it changed (every other row keeps its object) | `plugins/notes/test/server.test.ts:492-522`, `:301-318`; the page's rows: `plugins/notes/test/notes-view.test.ts` (the props `memo` compares, and in a browser each row's renders, counted by the test's copy of the plugin) |
| GC (8.7) | every hold released: `assert.ok(await collected([ref]))`; a shared read is released with its last holder | `plugins/notes/test/server.test.ts:524-534` |
| the store alone | order, uniqueness, bounds, what a clock gone back does (a mocked clock, never a sleep) | `plugins/notes/test/store.test.ts:18-57` |
| a migration (decision 125) | a store the old version wrote is opened by the new one: every old row reads as the new shape | `apps/p3/plugins/canvas/test/store.test.ts:135-205` |
| plans (8.5) | every named query's statement searches the index its comment names, with no temporary B-tree: add the kind's queries to the plans test (`pages` for a query of many rows, `first` for a keyed one) | `plugins/things/test/plans.test.ts` |
| messages (8.9) | `checkCatalog(messages)`; a message that takes a time renders it in the reader's language | `plugins/notes/test/messages.test.ts:14-29` |
| the harness part | through `giving`: the part is the facet's one part; the tools offered with one and two things and as ticks go; list, read, change; refused where the tick is not given, also when taken back after offering; an unknown id | `plugins/notes/test/worker.test.ts:47-185` |
| a tick withheld, a thing let go of | the next request has no tool; a coding tool already running on the machine finishes (`apps/p3/plugins/harness/test/worker.test.ts:158-168`). A method call under way on a thing whose grant changes can fail `unavailable` today (Chord seals the admitted object on a regrant; `apps/p3/plugins/sessions/test/holding.test.ts:565-568`): a tool reports that refusal, it does not retry | – |
| routes | the handler called as the HTTP component calls it (plugin tier), and end to end with a signed-in request (a bearer token; a single-use URL token for a navigation, `SignIns.urlToken`) | `apps/p3/plugins/files/test/server.test.ts:355-356` (and the cases below it, signed in by p3's cookie); `apps/p3/plugins/files/test/transfers.test.ts:84-145` |
| the view (8.10) | in Chromium through `openPage` ("UI tests"): each mode of the view (with and without the tick), live changes, a refusal said as its message, an apply of the web facet keeping page state; at `PHONE` and `DESKTOP`, light and dark. Each case sets up for itself. Runs only with `P4_BROWSER_TESTS=1` | `test/browser.test.ts` (the driver's own cases); p3's model: `apps/p3/plugins/canvas/test/view.test.ts:30-47` |
| the worker's memory (8.11), frozen values (8.12) | the memory test is `bench/harness.ts`'s worker part (`performance.md`, "Other numbers"), run from a release; no helper freezes what a kind hands to Chord | `apps/p4/bench/harness.ts` (its worker part) |

Rules of form: the test file's header lists what it pins, in the words of the `it` names; one `describe` per
mechanism; an `it` reads as a sentence with its `describe`; a regression is named after the rule it pins, the
reviewer and round in a comment beside it; `until(member, done, within("what", ctx))` for effects, never a sleep, and
never an assertion on elapsed time; shared setup in `before` or `beforeEach`, never in an earlier case. A harness part
whose tools depend on a tick is tested with real references (`giving`), never with a stand-in object that imitates
one.

**Test files follow behaviour, not source files.** A source file with a mechanism of its own has a test file of its
own (Chord's code style asks one per source file; p4's tests go by behaviour). A part only its users render or call (a
component's pieces, a hook behind a public one, a facet, a contract) is tested through its users, and each such file
names here the test files that cover it:

| Source (`apps/p4/`) | Covered by |
|---|---|
| `plugins/things/action-error.tsx` | the components that show a refusal: `add-thing.test.ts`, `who-is-here.test.ts`, `share-and-ticks.test.ts` (`data-things-error`) |
| `plugins/things/apps.ts`, `path-rows.ts` | `thing-page.test.ts` (the `Apps` registry's compose), `page-view.test.ts` (an app's `AppProps`, a wrong path not available), `page-hosting.test.ts`, `plugins/chrome/test/workspace-switcher.test.ts`, `breadcrumb.test.ts` |
| `plugins/things/view-host.ts` | `view-host.test.ts` (the page's host: on the path, off it through `Locate`, the app kept where it draws the target, a pending open dropped by a newer one and by Back, a denied target in place until the next move, `useOpenWorkspace` and its refusal), `test/view-host.test.ts` (a provider) |
| `plugins/chrome/reach-store.ts` | `reach-store.test.ts` (each workspace once, a page of roots merged once: row visits counted) |
| `plugins/things/binding.ts` | `thing-as.test.ts`, `thing-as-page.test.ts` (`pageBinding`) |
| `plugins/things/debounced.ts` | the search fields: `add-thing.test.ts`, and the picker's in `share-and-ticks.test.ts` and `who-is-here.test.ts` |
| `plugins/things/dialog.ts`, `sheet-frame.tsx` | every sheet: `add-thing.test.ts`, `manage-dialog.test.ts`, `who-is-here.test.ts` (Invite), `share-and-ticks.test.ts` (the Make grants), `page-hosting.test.ts` |
| `plugins/things/folded-rows.tsx` | `what-is-here.test.ts`, `who-is-here.test.ts` (the Hidden fold, More) |
| `plugins/things/hosted-view.tsx`, `not-available.tsx` | `page-hosting.test.ts`, `page-view.test.ts`, `thing-as-page.test.ts` |
| `plugins/things/hosted-view-scope.ts` | `plugins/chrome/test/top-bar-slot.test.ts` (a slot inside a hosted view fills nothing) |
| `plugins/things/invite-dialog.tsx` | `who-is-here.test.ts` (Invite) |
| `plugins/things/party-picker.tsx` | `share-and-ticks.test.ts` (a picked party gets a line), `who-is-here.test.ts` (Add), `group-view.test.ts` (Add member: persons only, one pick at a time, a stale pick's refusal) |
| `plugins/things/person.ts`, `people-page.ts` (`usePerson`) | `person-object.test.ts` (the admission, info, groups whole, the rename), `person-view.test.ts` (`Person` held only for the person themself or an owner) |
| `plugins/things/person-details.tsx`, `people-lines.ts` | `person-view.test.ts` (the details for themself and the owners), `group-view.test.ts` (the manager and source lines, one join per person, the plugins' titles read once), `plugins/chrome/test/me-page.test.ts` (`/me`) |
| `plugins/things/use-view-order.ts`, `views.ts` | `view-order.test.ts` (the order itself), `page-view.test.ts`, `page-hosting.test.ts`, `thing-page.test.ts` (the view registries), `plugins/chrome/test/view-menu.test.ts` |
| `plugins/things/default-app.ts` | `default-app-object.test.ts` (who holds it, `set` for owners only, the id rule), `plugins/chrome/test/frame.test.ts` (the page hold), `workspace-switcher.test.ts` (the owner's "Use as home for everyone") |
| `plugins/things/who-may-page.ts` | `share-and-ticks.test.ts` (`useWhoMay` with `set` and `toggle`) |
| `plugins/things/page-messages.ts` | `page-messages.test.ts` (the catalog) and every component's test (its texts) |
| `plugins/things/moves.ts`, `move-report.ts`, `thing-references.ts` | `move-workspace.test.ts` (the move and its races, the pre-move report: lost things named and counted, a nearest-stacking thing replaced is no loss, the group uses, a test plugin's `ThingReferences`, by the thing and by key, the subtree one snapshot while an ancestor moves; the archived flags through partial restores and a move), `plugins/sessions/test/references.test.ts` (the sessions plugin's contribution through `moveReport`, the two reads alike) |
| `plugins/things/move-read.ts`, `move-options.ts`, `moved-notice.tsx` | `move-dialog.test.ts` (the report and the options' offers read for a destination, run after the move; opened on the destination given; `mayGo`: where it is now, a leaf held for nothing, `madeIn`), `move-drag.test.ts` (the drag's marks by the same rule, the release hit-tested), `move-drop.test.ts` (a drop moving at once with `MovedNotice`'s Undo, else the dialog), `plugins/sessions/test/follow-folder.test.ts` (a kind's option, a refused step shown) |
| `plugins/things/shown-targets.ts` | `page-follow.test.ts` (an open page and a Back to an entry from before a move follow the new path; a reload's old path not available) |
| `plugins/things/web.tsx` | every page test of the things plugin |
| `plugins/layout/pane-chips.tsx`, `pane-splits.tsx`, `tab-bar.tsx`, `pane-drag.ts`, `contract.web.ts`, `web.tsx` | `plugins/layout/test/pane-layout.test.ts` (outside drags included); `messages.ts`: `messages.test.ts` |
| `plugins/layout/grid-store.ts` | `plugins/layout/test/grid-store.test.ts` (the store: records, eviction, a peek); in a browser `plugins/admin/test/admin-tabs.test.ts` (a stored grid read in the render that meets its key: Back to a path, a reload, an unfocused tab's stored piece) |
| `plugins/admin/admin-app.tsx`, `admin-context.ts`, `web.tsx` | `plugins/admin/test/admin-app.test.ts` (home, `?app=admin.app` on a path, the switcher, the phone's levels), `admin-tree.test.ts` (the per-row marks: a tab switch sorts nothing), and every Super Admin test; `messages.ts`: `messages.test.ts` |
| `plugins/admin/admin-actions.tsx`, `not-available.tsx` | `plugins/admin/test/admin-actions.test.ts` (each action by its tick, its dialog, the phone's sheet; Move to by the parent's Link), `admin-drag.test.ts` (a workspace node dragged onto another: marked, hovered open, moved at once with Undo, or the dialog), `admin-tabs.test.ts` and `admin-tree.test.ts` (Not available) |
| `plugins/admin/admin-tabs.tsx`, `admin-grid.ts` | `plugins/admin/test/admin-tabs.test.ts` (in a browser: opening, closing, Back, the stored grid), `tab-faces.test.ts` (in a browser: faces resolved in place, a denied tab's title, the phone's View sheet), `admin-grid.test.ts` (the grid's own rules) |
| `plugins/admin/plugins-tab.tsx` | `plugins/admin/test/plugins-tab.test.ts` (on p4's real `control.plugins`), `restart-banner.test.ts` (the "Restart needed" banner on a copy of p4, `test/copied.ts`, launched as `p4 server`, its owner signed in through the owner link, a base file edited) |
| `plugins/chrome/error-line.tsx`, `sign-out.ts` | `account-menu.test.ts`, `corner-button.test.ts`, `me-page.test.ts`, `page-sheets.test.ts` |
| `plugins/chrome/app-reach.tsx`, `switcher.ts` | `workspace-switcher.test.ts` (the entries grouped by app, an app reaching one place under Apps and moving to a group of its own live, the path's first, an inert root, two roots of one app, every place at once below an inert level, Pi settings at the bottom for a reader present at Pi and none for one present only below, the page's holds), `page-sheets.test.ts` (the places sheet's switcher, Pi settings there with Pi held once by the frame, its links' destinations), `history-moves.test.ts` |
| `plugins/chrome/contract.web.ts`, `web.tsx` | every chrome test (`chrome-page.ts`); `messages.ts`: `messages.test.ts` |
| `plugins/environments/contract.worker.ts`, `worker.ts` | `plugins/environments/test/worker.test.ts` (`MachineEnvs` composed by kind, the machine part over real references) |
| `plugins/environments/contract.web.ts`, `web.tsx` | `plugins/environments/test/web.test.ts` (This device's look, `useMachines` on the probe `test/plugins/machines-probe/`) |
| `plugins/tools/server.ts` | `plugins/tools/test/worker.test.ts` (`kindServer` serves the kind through it; every held reference is admitted by it) |
| `plugins/tools/web.tsx` | none: the coding tools' look (title, icon, tick labels in Who may) has no test, decided in [ERNDL-1268 Coding Tools](https://linear.app/earendil/issue/ERNDL-1268) |
| `plugins/sign-in/contract.ts` | `plugins/sign-in/test/mine.test.ts`, `sign-out.test.ts` |
| `plugins/sign-in/web.ts` | `plugins/chrome/test/me-page.test.ts` (the providers' titles on `/me`, in the reader's language) |
| `src/api/v1/page-history.ts`, `route.ts`'s `startPageHistory` | `test/page-history.test.ts` (the owner) and `test/sheet.test.ts` (the stack of sheets in one entry); `sheet.test.ts`'s `startHistoryOf` case (the page's start keying the entry it settles on); in a browser `plugins/chrome/test/history-moves.test.ts` (every chrome flow's calls, end to end, made when asked); `test/release/release.test.ts` (one copy of the history's and the sheets' modules in the installed page) |
| `src/api/v1/popup.ts` | `plugins/chrome/test/history-moves.test.ts` (an open menu closes at Back), `plugins/layout/test/pane-layout.test.ts` (the tab bar's menus) |
| `src/api/v1/open-page.ts` | `test/browser.test.ts` and every page test |
| `src/web/messages.ts`, `too-old.tsx` | `test/signed-out.test.ts` |

## UI tests

The page (the base's `src/web/` and the plugins' web facets) is tested in a real browser; the terminal client does not
exist yet. `/v1/testing` brings the driver, so every plugin's page tests stand alone:

```ts
// a plugin's page test: its own server, a browser signed in as Anna, one page at the phone's viewport
const page = await openPage(
	{ plugins: ["test/plugins/things-probe"], as: ANNA, viewport: PHONE, colorScheme: "dark" },
	context,
);
try {
	await page.open(`/w/${family}/settings`);
	await page.browser.wait(`document.querySelector("[data-things-settings]") !== null`);
	await page.browser.click("[data-things-add]");
	await page.browser.back();                                    // the browser's Back: the sheet closes first
	assert.deepEqual(page.browser.errors, []);
	assert.deepEqual(page.server.errors, []);
} finally {
	await page.close(context);                                    // the browser, then the server, however the test ends
}
```

- **The driver:** `Browser` (`src/api/v1/browser.ts`), a headless Chromium driven over the DevTools protocol: `open` a
  URL, `size` the viewport, `colorScheme`, `wait` for an expression, `click` and `type` with real input events,
  `enter`, `escape`, `drag`, `swipe`, `settled`, `text`, `box`, `evaluate`, `screenshot`; `back`, `forward` and
  `reload` step through the history as the browser's buttons do (`history` lists its entries), for the sheets' and
  views' Back rules. It keeps the page's `console` and its `errors` (`console.error` and uncaught errors).
- **A page test's start:** `openPage({ plugins, as, viewport, colorScheme? }, context)` starts a `testServer` with the
  plugins under test, issues a real sign-in for the person `as` through the sign-in plugin (the page signs in by a
  token in its `localStorage`, as p4's page does: no cookie), keeps it in the browser's storage for the server's
  origin, and sizes the page; `open(path)` loads one of the server's paths; `close` ends the browser and then the
  server. A test of a component renders it from a test plugin whose `PageRoot` shows what the address names, and
  leaves the chrome out (`leaveOut: ["chrome"]`, on `openPage` as on `testServer`: built-in plugins left out by their
  directory's name, also from a `builtIn` root of the test's own; a name that is no directory discovery finds a plugin
  in is refused), since the page has one page root; the chrome's own tests load it.
- **Lists in a page test:** a page test writes real data through the real things store and reads the lists, `Locate`
  and `WhoMay` the things layer's World serves for them, as a Pi does: the shared page worlds build it
  (`plugins/things/test/page-world.ts`'s `StoreWrites`: `thing`, `person`, `group`, `workspace`, `putIn`, `takeOut`,
  `hide`, `tick`, `rename`; `test-app-page.ts` plants the test app's tree and its persons; `hooks-world.ts` for the
  hooks probe), never per test and never a stand-in of a list: every list (the children and roots too, archived ones
  included) is the World's. The list hooks' own test, `plugins/things/test/lists-page.test.ts`, shows the pattern.
- **A plugin applied while the page is open** (a kind's page facet loading, a facet removed and restored): the test
  writes it into the server's user root (`server.userRoot`), waits until `server.plugins` marks it, then `apply`s,
  as `p4 apply` does. A user-root plugin imports nothing outside itself, so a directory plugin is copied there from
  the test plugin's own files (`test/plugins/thing-as-probe/crate/`, which the probe imports too: two builds alike);
  `plugins/things/test/thing-as-page.test.ts` shows it.
- **A component's matrix:** `onEveryPage(component, check)` (`plugins/things/test/page-world.ts`) runs `check` on a
  world of its own for the owner, a member and a guest, at `PHONE` and `DESKTOP`, light and dark, each case ending with
  a screenshot and no error on the page or the server; `recordFrames()` and `holds()` count the holds the page sends
  (its link frames), for a test of what a view holds.
- **The page's link frames:** one recorder (`plugins/things/test/page-world.ts`): `recordFrames(page)` keeps every
  frame the page's links send from its next document on, `sentFrames` reads them (a hold with its id, contract and
  params, a release, a call: one reader of Chord's binary link codec, `packages/chord/src/link/binary.ts`), `sentHolds`
  the holds; its gate holds back every frame from the first one naming a text until the test lets them go
  (`gateFrames`, `gatedFrames`, `heldFrames`, `releaseFrames(page, count?)`), so a hold stays loading, or a call
  under way, for exactly as long as the case needs.
- **A component's first form:** `recordAttribute(page, name)` (`plugins/things/test/page-world.ts`) records every
  value an attribute takes on the page from its next document on, also on an element rendered and replaced before the
  browser painted (a `MutationObserver` from the document's start), and `attributeValues` reads them (each distinct
  value, in no defined order): a phone's Settings view only ever opens General, its pane grid is only ever chips, a
  desktop's Who may only ever the table (`settings-view.test.ts`, `share-and-ticks.test.ts`,
  `plugins/layout/test/pane-layout.test.ts`; the tool's own case `page-world.test.ts`).
- **The page's history moves:** `recordHistory(page)` (`plugins/things/test/test-app-page.ts`) records every
  `pushState`, `replaceState`, `go` and `navigation.traverseTo` from the page's next document on, in order
  (`historyMoves` reads them): a flow asserts exactly the calls it makes and, with the driver's `history`, that it
  leaves no entry behind. Moves are made when asked; a case pins that by holding the page's animation frames
  (`holdFrames` in `plugins/chrome/test/chrome-page.ts`: `requestAnimationFrame` replaced) and reading the address in
  the task of the click. A step that must land inside a close's traversal is asked in the same task as the close (one
  `evaluate` clicking both), or the page's traversals are held (`HOLD_TRAVERSALS` of `test/held-traversals.ts`:
  `navigation.traverseTo` wrapped until the case releases them; it delays a traversal, it never cancels one: only the
  history owner touches navigation, target §21, so no case constructs a cancelled or refused move beyond the one that
  pins "reported, nothing more"). What can still follow a step is a traversal's commit, never a frame: a case that
  proves nothing more moved waits for the page's traversals to settle (`TRACK_TRAVERSALS`, then `TRAVERSALS_SETTLED`),
  or for the final state, never a count of frames. The owner's own rules are pinned on a recorded window
  (`test/recorded-window.ts`: entries with keys, `navigate` and `currententrychange` events, traversals in a later
  task).
- **The chrome as the owner:** `ownerPage(plugins, look, fn)` (`plugins/chrome/test/chrome-page.ts`) opens the chrome
  with the plugins a case names, signed in as the machine's owner; `press` clicks one of the owner's bar buttons by
  element, since the owner's Plugins chip arrives with its hold and moves the bar under a click at a measured point.
- **A page hook's world:** `hooksWorld()` (`plugins/things/test/hooks-world.ts`) opens a page on the hooks probe
  (`test/plugins/hooks-probe/`: a kind with a state, a method and an event, and one hook per `?probe=`) with the
  frames recorder; it drops the page's links as a revoke would (`dropLinks`), so a reference loads
  again after it was live, and with `scheduleLongTimers` holds the page's timers of 10 s and more for the test to see
  and fire (a lingering reference's release: its delay and the moment it is armed, never a wait of its length).
- **A row's renders, counted:** React's Profiler reports nothing in the page's production build, so a test that pins
  what re-renders (a streamed token renders its row alone) counts commits through React's DevTools hook, installed
  before the page loads: each commit's fibers that are new in the committed tree and performed work, under each row's
  component (`COUNT_RENDERS` of `plugins/transcript/test/page-tools.ts`, with the frames drawn; beside it the
  `ResizeObserver` callbacks about rows, the page's visibility as a test sets it, Safari's missing `overflow-anchor`,
  and the reader's moves the transcript bench shares: a real wheel turn leaving the end, the whole conversation
  loaded, each phase bounded so a failed precondition throws instead of looping).
- **Every case** looks at the phone's viewport (`PHONE`, 390x844, touch emulated) and the desktop's (`DESKTOP`,
  1280x900), light and dark. The exception is a test of a hook's logic, which draws nothing of its own (the things
  layer's page hooks: `useThing`, `useNames`, `useAgentName`, `useAction`, the texts, `useEvents`): it runs at
  `DESKTOP`, light, once; what the hook's answer is drawn with is tested at every look by its component's tests. Wait
  for what the page shows (`wait`), never sleep; before a screenshot of a dialog or a popup, `settled` waits until its
  animations ended and checks it is on top. The last case asserts that the server reported nothing (`server.errors`)
  and the page logged no error (`browser.errors`).
- **Nothing hangs:** a `wait` has no deadline of its own (rule 2): the case's timeout ends it, and the case names
  the expression with the page's address, its console and a screenshot; a DevTools call is such a wait too (a
  navigation answers once the server did); a closed DevTools socket fails every call waiting; `close` stops Chromium
  by signals if it doesn't close by itself.
- **Screenshots** go to `SHOTS`: `P4_SHOTS`, else `/tmp/p4-shots/`, for a person to look at.
- **Run only when asked,** never in a plain `npm test`: `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN` (on slayer
  `CHROMIUM_BIN=/home/badlogic/.local/bin/chromium-docker`, the Playwright image's Chromium), else the suite is
  skipped (`describe(..., { skip: BROWSER_SKIP }, ...)`):

  ```sh
  cd apps/p4 && P4_BROWSER_TESTS=1 CHROMIUM_BIN=/home/badlogic/.local/bin/chromium-docker \
    node --conditions=source --disable-warning=ExperimentalWarning --test test/browser.test.ts
  ```

- **Without a browser:** what the server serves the page (Elanor's fonts and tokens, Inter's stylesheet, its files and
  license, the page's links) is a plain `testServer` test (`test/assets.test.ts`), part of `npm test`.
- **By hand, at sign-off:** people with the devices check Safari on iOS, Firefox on Android and Chrome on Android, and
  note on the Linear issue what they used and found.

## Android (the phone)

p3 runs on Android under Termux (Node 26.3.1); p4's base is p3's and is meant to run there too, but has not been run
there yet (`performance.md`: the phone is not measured). The known differences, found with p3:

- no hard links (write a temporary file and rename it);
- no `/proc/<pid>/task/<pid>/children` (scan `/proc/*/stat` for the parent; `childrenOf` in `test/support.ts`);
- at most 32 child processes per app (Android 12 and later, the "phantom process" limit): Android kills processes
  beyond that, the test runner and session workers included. A Pi with many working sessions needs it lifted: on
  Android 14 and later, Developer options, "Disable child process restrictions"; on Android 12 and 13, from a computer,
  `adb shell device_config set_sync_disabled_for_tests persistent` and
  `adb shell device_config put activity_manager max_phantom_processes 2147483647`;
- everything is about ten times slower to start than on slayer;
- the terminals' daemon is built with Rust in Termux (`pkg install rust`), the first build several minutes, then a few
  seconds.

A package that touches processes, files or the network runs its tests on the phone before sign-off.
