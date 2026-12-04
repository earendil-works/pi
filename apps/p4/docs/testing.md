# Testing and performance

Every case gets its own server, stores and sessions; a test waits for an effect it caused; a failure under load is a
bug until its cause is known. Performance is measured, never assumed: benches compile while you build and run once a
day on main.

## Commands

Node 26.3.1 or newer (slayer: `export PATH=/home/badlogic/node-v26.11.1-linux-x64/bin:$PATH`). On slayer, suites,
builds and mutation runs go through `/home/badlogic/rework-notes/heavy.sh test -- <command>`.

| Command (in `apps/p4`) | What |
| --- | --- |
| `npm run check` | Biome and TypeScript, `bench/**` included; clean before every report |
| `node --conditions=source --disable-warning=ExperimentalWarning --test --test-timeout=120000 <file>` | one test file |
| `npm test` | the whole suite: the gates and the daily run only |
| `P4_BROWSER_TESTS=1 CHROMIUM_BIN=/home/badlogic/.local/bin/chromium-docker node … --test <file>` | a browser test (skipped without them) |
| `node --conditions=source --disable-warning=ExperimentalWarning plugins/<p>/test/mutations.ts --rule=<rule>` | the mutation check |
| `npm run release:p4:local -- --out /tmp/p4-release --force` (repository root) | the release's tests, when you change what it ships or a worker loads |

## What runs where: the tiers

A plugin's tests live in `plugins/<name>/test/` (no build reads it, no release ships it) and import the API
(`@earendil-works/p4/v1`, `/v1/testing`) and the things helpers, never p4's `src/`. The base's own tiers are in
[base.md](base.md).

| Tier | Helper | What is real | Where it stops |
| --- | --- | --- | --- |
| a facet alone (ms) | `testPlugin(root, { kind: "server" } \| { kind: "worker", session }, ctx)` (`/v1/testing`) | one facet built as production builds it, beside the base's facet | others only as `stubs` (`t.unserved()`) |
| a kind on the server (ms) | `kindServer(plugin, Kind, ctx)` (`plugins/things/test/kind-server.ts`) | the kind's server facet beside the things plugin's, counted, on SQLite | no workers, no page |
| the things layer | `world(ctx, facets)` (`plugins/things/test/world.ts`; `stop`, `crash`) | the things store and the World | – |
| a harness part in a conversation | `harnessWorld(ctx)` (`plugins/harness/test/world.ts`) | a worker host with the things and harness facets, a faux model provider, a restart | internal until [ERNDL-1331 p4: testHarness in /v1/testing for third-party plugins' harness parts](https://linear.app/earendil/issue/ERNDL-1331) |
| end to end (s) | `testServer({ plugins }, ctx)` (`/v1/testing`); for a kind, `kindE2E(ctx)` (`plugins/things/test/kind-e2e.ts`) | the real server in-process, real worker processes, `apply`, `restart`, `client(principal)`, `token(principal)` | – |
| the page (s) | `openPage({ plugins, as, viewport, colorScheme }, ctx)` (`/v1/testing`) | a `testServer` plus headless Chromium, signed in through the real sign-in | runs only with `P4_BROWSER_TESTS=1` |

```ts
// plugins/notes/test/server.test.ts: each case gets its own server
let n: KindServer<typeof NotesKind>;
beforeEach(async () => {
	n = await kindServer({ name: NOTES, root: ROOT, server: notesServer }, NotesKind, context);
});
afterEach(() => n.close());

it("follows the grants live, on the same hold", async () => {
	const ann = await n.person("Ann");
	const notebook = await n.thingIn(n.pi);
	await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
		await notes.add!({ text: "first" }, ctx);
		await n.tick(n.pi, notebook, { kind: "person", person: ann.id }, "write", false);
		await until(notes.state, (s) => s.kind === "live" && notes.add === undefined, within("a reader", ctx));
	});
});
```

## Helpers

| Helper | Where | What |
| --- | --- | --- |
| `until(member, done, ctx)` | `/v1` | waits until a watchable passes `done`; after a call on the same reference, no wait is needed |
| `within("what", ctx)`, `eventually(probe, done)`, `collected(refs)` | `test/until.ts` | names a wait; polls what no watchable shows (a process exit, a file); GC check for weakly held values. Imports nothing of p4 |
| `person`, `thingIn`, `tick`, `holding`, `granted`, `holders`, `count`, `reload` | `kind-server.ts:46-87` | a kind's setup, each with its doc comment |
| `giving(at, things, fn)`, `runTool`, `toolNames` | `kind-server.ts` | the kind's harness part from real references held as the session's worker |
| `refused(promise, code?, key?)` | `kind-server.ts` | asserts a refusal's code and its message key |
| `checkCatalog(messages)` | `plugins/things/test/catalog.ts` | every message key has a text |
| `recorded`, `first`, `pages`, `assertPlans` | `plugins/things/test/plans.ts` | query plans: each named query searches its index, with no temporary B-tree |
| `testModelProvider(server, { workspace, by, script? }, ctx)` with `TEST_MODEL_PROVIDER` in `plugins` | `/v1/testing` | a faux model provider thing (`faux-1`, `faux-thinking`) that answers the script in turn |
| `storeWrites`, `onEveryPage` | `plugins/things/test/page-world.ts` | real data for page tests; a component's role-by-look matrix |

`test/until.ts` and `plugins/things/test/*` are not in `/v1/testing`: built-in plugins import them by relative path. A
test of a things module imports `@earendil-works/p4/v1` first (`/v1` re-exports the things modules, which import it
back).

## The rules

1. **One case per rule of the plan, named after the rule.** The file header lists what it pins; one `describe` per
   mechanism; setup in `beforeEach`, never in an earlier case. A file only its users call is tested through them.
2. **Wait on the effect.** Use `until` for a change made elsewhere and `eventually` only for what no watchable shows.
   No sleeps, no frame counts, no polling a value you could watch.
3. **No deadlines.** A wait never gets its own timeout: on a loaded machine a correct wait takes many times as long
   and fails with nothing wrong. The case timeout (`--test-timeout=120000`) is the one hang guard; a case that times
   out prints the waits it began (the browser's `wait` adds the address, console and a screenshot). A timed rule (a
   debounce, an idle stop) paces its steps by what the code did; a bound on elapsed time is only ever a lower bound.
4. **Access.** Every object refuses whom it does not serve (`refused(p, "forbidden")`): each tick alone, the owner,
   the agent, an outsider, and a grant changed while held (the same hold gains or loses the member).
5. **Reload** every facet you touch while in use (a list open, a worker held): nothing lost, no error (`n.reload()`,
   `kindE2E`'s `reload`).
6. **Query plans.** Add every named query to the plans test: `first` for a keyed read, `pages` for a paged one (seed a
   second row so a real next page is read).
7. **Counted work.** Pin `count("chord.query.runs")` per common action: a shared live query runs once however many
   hold it, nothing runs for what did not change. The World's counters (`things.world.*`) show a cost that grows with
   the tree, not the change.
8. **GC.** Every cache is a `WeakMap` keyed by its owner. Drop the owner and assert `await collected([ref])`.
9. **Serial and loaded.** The suite passes with `--test-concurrency=1` (the daily run) and with four `npm test` at
   once (the gates run it eight files at once beside other suites).
10. **No leaks.** A failed case still closes its sockets, browsers and processes (`afterEach`, `finally`).
11. **A reviewer's reproduction becomes a test** named after the rule it pins.
12. **The mutation check** over the rules you added or changed (about 10 minutes, never holding up a report):
    - Add a `Mutation` (`{ rule, file, find, replace, tests, fails, types? }`) to your plugin's `test/mutations.ts`
      (model: `plugins/admin/test/mutations.ts`) on the shared runner `test/mutate.ts`. Each `--rule=<rule>` runs in
      its own copy of p4, so several run side by side.
    - The runner applies it in a copy of p4 (`find` exactly once) and runs `tests` (type-checks them for `types:
      true`); one must fail and print `fails`, the rule's own assertion message. A failure elsewhere counts as
      `ELSEWHERE`: not caught. A `fails` text the passing run prints already is refused.
    - **A case timeout:** the runner passes none yet, so a mutant that hangs a wait is killed after 300 s with nothing
      printed ([ERNDL-1505 The mutation runner runs tests without the case timeout, so a rule naming a wait can't be
      judged](https://linear.app/earendil/issue/ERNDL-1505)). Until it lands, a case whose rule names a wait sets
      `{ timeout: CASE_MS }` (90 s, `plugins/admin/test/admin-tabs.test.ts:17`), so the hung wait prints.
    - Chord is linked into the copy, not copied: to break a hook `/v1/web` re-exports, shadow it with an explicit export.

## UI tests

```ts
const page = await openPage(
	{ plugins: ["test/plugins/things-probe"], as: ANNA, viewport: PHONE, colorScheme: "dark" },
	context,
);
try {
	await page.open(`/w/${pi}/${A}/settings`);
	const general = `document.querySelector('[data-things-settings="workspace"] [data-things-general]')`;
	await page.browser.wait(`${general} !== null`);
	assert.equal(await page.browser.evaluate(`${general}.checkVisibility({ opacityProperty: true })`), true);
	await page.browser.click("[data-things-add]");
	await page.browser.back(); // the browser's Back: the sheet closes first
	assert.deepEqual(page.browser.errors, []);
	assert.deepEqual(page.server.errors, []);
} finally {
	await page.close(context); // the browser, then the server, however the case ends
}
```

- **The driver** (`Browser`, `src/api/v1/browser.ts`): headless Chromium with real input events. `wait(expression)`,
  `click` (waits until visible and on top), `type`, `settled` (animations done, on top), `evaluate`, `screenshot`
  (to `SHOTS`), `back`/`forward`/`history()` as the browser's buttons; it keeps `console` and `errors`.
- **Every look:** `PHONE` and `DESKTOP`, light and dark (`onEveryPage`); a hook test that draws nothing runs once.
- **Visibility, not existence.** `querySelector(...) !== null` passes on a page rendered hidden or blank: assert
  `checkVisibility(...)` after the wait, or use `click`/`settled`.
- **Exact history steps.** Record the page's calls with `recordHistory(page)` and `historyMoves(page)`
  (`plugins/things/test/test-app-page.ts`) and assert the exact list (`["pushState"]`, `["pushState",
  "replaceState"]`). With `browser.history()`, assert the entry index and that Back returns to the entry before
  (`plugins/chrome/test/history-moves.test.ts`). To prove nothing more moved, wait for the traversals to settle
  (`evaluate(TRACK_TRAVERSALS)`, then `evaluate(TRAVERSALS_SETTLED)`, `test/held-traversals.ts`), never a count of frames.
- **Real lists:** write real data through the things store (`storeWrites`) and read the World's lists; never a
  stand-in list.
- **What the page sends** (`page-world.ts`): `recordFrames`/`sentHolds` read its link frames (holds with params and
  follow sets); `gateFrames`/`releaseFrames` keep a hold loading as long as the case needs; `recordAttribute` catches
  every value an attribute takes, also before paint.
- **An apply while open:** write the plugin into `server.userRoot`, wait for `server.plugins` to mark it, then
  `server.apply(ctx)`. A component alone: a test plugin's `PageRoot`, `leaveOut: ["chrome"]`.

## Performance

### The worker's budget: 55 MiB

No session worker's USS (the memory only that process holds: what one more worker costs) may exceed **55 MiB** in any
phase. The memory test is `bench/harness.ts`'s worker part: ten workers with the harness and a real provider against
a local HTTPS stub, idle, after an answer and through a burst of 20 tool-calling turns. It declares the budget
(`WORKER_BUDGET_MIB`) only in a **release** run (from source a worker reads nearly twice as much), which the daily run
makes. Last measured: about 18 MiB idle, 44 MiB at the burst's peak.

- **A package that adds to the worker states its cost in its plan.** Known: code mode about 9 MiB after its first
  script (9 to 21 MiB settled after many), and about 9 MiB per script running at once (three at once pass 55 MiB).
- **What keeps it there (don't undo it):** a bundle per process (a worker loads none of the server's code); providers
  loaded one by one on first use (`loadProvider`); `WORKER_V8_FLAGS` (`src/install.ts`, `--liftoff-only` among them);
  images prepared with pi-images on the worker's thread and collected after a burst.

### Rules

- No work on a hot path that nobody asked for: no walks, copies, compilations or allocations per call.
- Plugins load whole at start (no `import()`): keep worker facets small, heavy rarely used code on the server. A heavy
  library in a worker facet needs its cost in the plan and Mario's yes. Two plugins inlining one library load it
  twice: share it through a contract or a registry.
- Open natives (connections, sandboxes) on first use, one per worker.
- Hot values (streaming text, progress) never go into a table a list reads.
- No new dependency, flag or process without its expected cost in the plan.
- No `--enable-source-maps` in workers: Node parses the whole map at the first stack trace (tens of MiB).
- Latency on a phone is round trips (30 to 100 ms each, against a few ms of server work): count an open's request
  waves (`test/open-request-waves.test.ts`; [page.md](page.md)).

**Readings:** memory as settled USS (`settled`, `settledAll`, `settledServer` of `bench/support/memory.ts`); heap
with no-op telemetry after GC (`--no-flush-bytecode` for per-holder growth); time as medians of 20+, cold run apart;
allocation with `results.allocated` over 10,000+ calls (throughput misses it).

**A kind's numbers**, reported in its issue from the daily run (`| | target | measured |`): heap per held thing at
most 2 KiB over Chord's own (200 holders, after GC, against the things plugin's bare test kind); its worker facet
idle under 0.1 MiB; a change reaching the last of 100 holders under 10 ms; a thing's first page one index read; what
its view adds to the page bundle, gzipped.

## Benches

A bench is `apps/p4/bench/<name>.ts` (helpers in `bench/support/`, its plugins in `bench/plugins/`), with a quick test
in `bench/test/` pinning its metrics. Model it on `bench/skeleton.ts` (launched processes stopped however it ends, both
layouts with `--release <dir>`) and record through `bench/support/result.ts`:

```ts
const results = benchResults("skeleton");
const RUNS = results.runs(20, 10); // full, quick (P4_BENCH_QUICK=1)
results.time("server: launch to ready", launches.slice(1), { cold: launches[0]! });
results.memory("idle worker, settled (each worker)", await settledAll(pids), workerBudget(release));
results.allocated("a lookup", () => index.get(key), 100_000);
await results.write();
```

Names carry no counts (full and quick runs match). Default thresholds: `ms` +10 %, `MiB` +0.5, `bytes/op` +8, `count`
any increase; a bench declares its own only with the same-commit spread that justifies it.

- **While building, reviewing and gating, benches only compile.** `npm run check` type-checks `bench/**`, and a change
  that breaks a bench fixes it to compile. No bench, `npm run test:bench` or `bench:compare` runs then.
- **The daily run** (`/home/badlogic/rework-notes/daily-bench.sh`, 02:00 UTC on origin/main): the suite serially with
  browser tests, `test:bench`, every bench through `heavy.sh bench`, the release bench (55 MiB), into `/home/badlogic/rework-notes/bench-daily/<date>/` (`summary.txt`, a log per bench). A regression
  is chased from there, fixed in an item of its own.
- **Chasing it:** `bench:compare`, an A/B of a ref against your checkout, sides alternated per round, a metric past
  its threshold rerun and called regressed only when worse in all but one round (exit 0 clean, 1 regressed, 2
  undecided). `heavy.sh test -- timeout 1800 npm run bench:compare -- --prepare`, then `heavy.sh bench -- timeout 7200
  npm run bench:compare -- --quick <bench>`. Numbers from outside `heavy.sh bench` mean nothing.

## Footguns

**A sleep or a deadline on a wait** fails on a loaded machine with nothing wrong.

```ts
// wrong
await new Promise((r) => setTimeout(r, 200));
await Promise.race([until(notes.name, (n) => n === "Ideas", ctx), timeout(2000)]);
// right: the case timeout is the guard; `within` names the wait if it hangs
await until(notes.name, (name) => name === "Ideas", within("the new name", ctx));
```

**Existence instead of visibility.** The first form passes on a Settings view rendered hidden.

```ts
// wrong
await page.browser.wait(`document.querySelector("[data-things-general]") !== null`);
// right
await page.browser.wait(`${general} !== null`);
assert.equal(await page.browser.evaluate(`${general}.checkVisibility({ visibilityProperty: true, opacityProperty: true })`), true);
```

**Counting history entries instead of pinning the steps.** A push followed by a stray replace still adds one entry.

```ts
// wrong
assert.equal((await browser.history()).urls.length, before + 1);
// right
assert.deepEqual((await historyMoves(page)).slice(seen), ["pushState"], "a View choice");
```

**A stand-in for a tick.** A fake object that imitates a held reference proves nothing about withholding.

```ts
// wrong
const part = harnessPart({ notes: { add: async () => {} } } as never);
// right: real references held as the session's worker
await n.giving({ session: "s1", workspace }, [notebook], async (part, ctx) => {
	assert.deepEqual(toolNames(part), ["notes_list", "notes_read", "notes_write"]);
});
```

**A deadline hidden in a hold.** `readyTimeout` races the machine like any other deadline.

```ts
// wrong
const ref = await ctx.get(NotesKind.contract, params, { readyTimeout: 500 });
// right: the host's default wait; the case timeout is the guard
const ref = await ctx.get(NotesKind.contract, params);
```

**A click without real input, or an assertion right after Back.** `element.click()` "works" on a hidden or covered
button. `back()` returns before the navigation lands.

```ts
// wrong
await browser.evaluate(`document.querySelector("[data-tab-close]").click()`);
await browser.back();
assert.equal(await browser.evaluate("location.pathname"), start);
// right
await browser.click("[data-tab-close]"); // visible, on top, real mouse events
await browser.back();
await at(page, start); // waits for the address
```

**A mutation that "catches" elsewhere.** Without `fails`, a page that never loads counts as a catch.

```ts
// wrong
{ rule: "…", file, find, replace, tests: [`${T}/test/page-view.test.ts`] }
// right: the rule's own assertion must print
{ rule: "…", file, find, replace, tests: [`${T}/test/page-view.test.ts`], fails: "the workspace's Settings shows its General" }
```

**Heap read with the in-memory telemetry recorder**, which keeps every span: a false leak. A memory pass uses
`kindServer(plugin, Kind, ctx, [], "none")`. **A memory reading right after the work** comes before the memory
reducer ran: use `settled`.

**A module-level cache** (`new Map<string, View>()`) keeps the old code alive after a reload: a `WeakMap` keyed by its
owner, with a GC test.

## Reference code

Paths under `apps/p4/`, at origin/main.

- The kind tier: `plugins/notes/test/server.test.ts:41-46` (setup), `:196-212` (a live regrant), `:389-409` (holders
  across a reload), `:489-519` (counted work), `:521-531` (GC); its harness part `plugins/notes/test/worker.test.ts:28-120`;
  end to end with an edit and an apply `plugins/notes/test/e2e.test.ts:30-71`.
- A facet alone: `plugins/runner/test/worker.test.ts:49-75` (`testPlugin`, mocked timers).
- Page tests: `plugins/chrome/test/history-moves.test.ts:21-79` (exact history calls), `plugins/chrome/test/breadcrumb.test.ts:74-101`
  (visibility by hit test), `plugins/sessions/test/web.test.ts:104-145` (the frame gate holds a save).
- Plans: `plugins/sessions/test/plans.test.ts`. A unit with a GC case: `plugins/transcript/test/conversation-model.test.ts`.
- Helpers: `test/until.ts`, `test/mutate.ts:115-161`, `plugins/things/test/kind-server.ts:93-209`,
  `plugins/things/test/page-world.ts:82-123`, `:255-330`, `:399-470`, `plugins/things/test/plans.ts`,
  `plugins/transcript/test/page-tools.ts:14-48` (`COUNT_RENDERS`), `src/api/v1/browser.ts:284-299`.

## Don't copy

- `readyTimeout` on holds (`plugins/things/test/kind-server.ts:110`, `plugins/things/test/world.ts:129`,
  `test/topology.ts:47`, and per-test ones in sessions, backup, coding, environments, control): deadlines.
- `plugins/admin/test/admin-page.ts:131-134` (`press`): `element.click()` after a presence check, no real input.
- `pageWorld`'s `shows` (`plugins/things/test/page-world.ts:209`): presence, not visibility.
- `plugins/notes/test/notes-view.test.ts:26-83`: the page API stubbed in a `vm`; a stand-in, not the page.
- `plugins/coding/test/server.test.ts:28-40`: asserts on the things store's SQLite tables, not its API.
- `plugins/transcript/test/transcript-view.test.ts:124-182`: one world shared by about 40 cases in `before`.
- `plugins/coding/test/mutations.ts` (and sessions', providers'): no `fails`, so a page that never loads counts as a
  catch.

## Where to read next

- [base.md](base.md): the base's tiers and test harness. [things.md](things.md): the World's counters.
  [page.md](page.md): holds and the first wave. [recipes.md](recipes.md): `testModelProvider` in a test.
- Source: `src/api/v1/{testing,browser}.ts`, `plugins/things/test/{kind-server,page-world,plans}.ts`,
  `bench/support/{result,memory}.ts`, `bench/compare/`.
- Chord: cost guards and the telemetry adapter, `packages/chord/docs/design.md` §29–30.
