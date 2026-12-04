# Testing and performance

Every task reads through "Don't copy"; "Performance and benches" only for work that could cost memory or time.

## Commands

Node 26.3.1 or newer (slayer: `export PATH=/home/badlogic/node-v26.11.1-linux-x64/bin:$PATH`). In a fresh worktree,
after `npm ci --ignore-scripts`, run `npm run hydrate:model-data` once at the root: pi-ai's generated model data is
gitignored, and the checks and tests need it. Tests that load built packages need `npm run build`. On slayer, suites,
builds and mutation runs go through `/home/badlogic/rework-notes/heavy.sh test -- <command>`.

| Command (in `apps/p4`) | What |
| --- | --- |
| `npm run check` | Biome and TypeScript, `bench/**` included (the root check skips `apps/`) |
| `node --conditions=source --disable-warning=ExperimentalWarning --test --test-timeout=120000 <file>` | one test file |
| `npm test` | the whole suite: the gates and the daily run only |
| `P4_BROWSER_TESTS=1 CHROMIUM_BIN=/home/badlogic/.local/bin/chromium-docker node … --test <file>` | a browser test (skipped without them) |
| `node --conditions=source --disable-warning=ExperimentalWarning plugins/<p>/test/mutations.ts --rule=<rule>` | the mutation check |

## What runs where: the tiers

A plugin's tests live in `plugins/<name>/test/`; no build reads it and no release ships it. Imports follow
[plugins.md](plugins.md) §1 (`/v1/testing` in `test/`). **Built-in plugins' tests** may also import, by relative
path, `test/until.ts`, the things test helpers (`plugins/things/test/*`), another built-in's contract files, and
Chord's `NodeSqliteDatabase` for a plan test. **A third party's tests** have `/v1*` and `/v1/testing` only. The base's
own tiers are in [base.md](base.md).

| Tier | Helper | What is real | Who has it |
| --- | --- | --- | --- |
| a facet alone (ms) | `testPlugin(root, { kind: "server" } \| { kind: "worker", session }, ctx)` | one facet as production builds it; other plugins as `stubs` (`t.unserved()`) | `/v1/testing` |
| a kind on the server (ms) | `kindServer(plugin, Kind, ctx)` (`plugins/things/test/kind-server.ts`) | the kind's server facet beside the things plugin's, counted, on SQLite | built-in |
| the things layer | `world(ctx, facets)` (`plugins/things/test/world.ts`) | the things store and the World | built-in |
| a harness part in a conversation | `harnessWorld(ctx)` (`plugins/harness/test/world.ts`) | a worker host, faux model provider, a restart | built-in until [ERNDL-1331 p4: testHarness in /v1/testing for third-party plugins' harness parts](https://linear.app/earendil/issue/ERNDL-1331) |
| end to end (s) | `testServer({ plugins }, ctx)`; for a kind, `kindE2E(ctx)` (`plugins/things/test/kind-e2e.ts`) | the real server in-process, real workers, `apply`, `restart`, `client`, `token` | `/v1/testing`; `kindE2E` built-in |
| the page (s) | `openPage({ plugins, as, viewport, colorScheme }, ctx)` | a `testServer` plus headless Chromium, signed in through the real sign-in | `/v1/testing` |

Never pass a built-in's folder in `plugins` too: discovery refuses it as a duplicate
(`packages/chord/src/node/plugins/discover.ts:296-298`).

**People in a test.** `kindServer` makes them (`n.person`); built-in tests on `testServer` or `openPage` use the
internal `ThingsStore` (`createPerson`, `putParty`, `machineOwner`; `plugins/chrome/test/chrome-page.ts:56`). **Gap:** a third party can sign a page in as any person principal, but
`/v1` cannot make a person, put them in, or sign in as the owner; a `/v1/testing` helper is a question for Mario.

## Helpers

| Helper | Where | What |
| --- | --- | --- |
| `until(member, done, ctx)` | `/v1` | waits until a watchable passes `done` (not after a call on the same reference) |
| `within("what", ctx)`, `eventually(probe, done)`, `collected(refs)` | `test/until.ts` | names a wait; polls what no watchable shows; GC check |
| `person`, `workspace`, `thingIn`, `tick`, `holding`, `granted`, `holders`, `count`, `reload`, `giving` | `plugins/things/test/kind-server.ts:46-87` | a kind's setup, each with its doc comment |
| `runTool`, `toolNames`, `refused(promise, code?, key?)` | `kind-server.ts:261-284` | a part's tools; a refusal's code and message key |
| `recorded`, `first`, `pages`, `assertPlans` | `plugins/things/test/plans.ts` | query plans |
| `testModelProvider`, `TEST_MODEL_PROVIDER` | `/v1/testing` | a faux model provider ([recipes.md](recipes.md)) |
| `storeWrites`, `onEveryPage`, frame recorder | `plugins/things/test/page-world.ts` | real data for page tests; the role-by-look matrix; what the page sends |
| `paging(who, fn, { viewport, chrome, plugins })`, `recordHistory`, `historyMoves`, `at(page, path)` | `plugins/things/test/test-app-page.ts` | a page on the test app's tree (Anna, Kim, Lea; `chrome: true` for the real chrome); history calls; wait for an address |

A test of a things module imports `@earendil-works/p4/v1` first (a circular import).

## The rules

1. **One case per rule of the plan, named after the rule.** The file header lists what it pins; one `describe` per
   mechanism; each case sets up in `beforeEach` (a server per case), never in an earlier case.
2. **Wait on the effect.** Use `until` for a change made elsewhere, `eventually` only for what no watchable shows. No
   sleeps, no frame counts.
3. **No deadlines.** A wait has no timeout of its own: on a loaded machine a correct wait takes many times as long.
   The case timeout (`--test-timeout=120000`) is the one hang guard, and a timed-out case prints the waits it began.
   A timed rule (a debounce, an idle stop) paces its steps by what the code did; elapsed time is only a lower bound.
4. **Access.** Every object refuses whom it does not serve (`refused(p, "forbidden")`): each tick alone, the owner,
   the agent, an outsider, and a grant changed while held.
5. **Reload** every facet you touch while in use (a list open, a worker held): nothing lost, no error.
6. **Query plans.** Every named query has a plan test ("A kind's tests").
7. **Counted work.** Pin `count("chord.query.runs")` per common action: a shared live query runs once however many
   hold it, nothing runs for what did not change. The World's counters (`things.world.*`) show a cost that grows with
   the tree, not the change.
8. **GC.** Every cache is a `WeakMap` keyed by its owner, with no module-level strong caches (they keep old code alive
   after a reload). Drop the owner and assert `await collected([ref])`.
9. **Serial and loaded.** The suite passes with `--test-concurrency=1` (the daily run) and with four `npm test` at
   once.
10. **No leaks.** A failed case still closes its sockets, browsers and processes (`afterEach`, `finally`).
11. **A reviewer's reproduction becomes a test.**
12. **The mutation check** over the rules you added or changed (about 10 minutes, never holding up a report):
    - Add a `Mutation` (`{ rule, file, find, replace, tests, fails, types? }`) to your plugin's `test/mutations.ts`
      (model: `plugins/admin/test/mutations.ts`) on the shared runner `test/mutate.ts`. Each `--rule=<rule>` runs in
      its own copy of p4, so several run side by side.
    - The runner applies it in the copy (`find` exactly once) and runs `tests` (type-checks them for `types: true`);
      one must fail and print `fails`, the rule's own assertion message. A failure elsewhere counts as `ELSEWHERE`:
      not caught. A `fails` text the passing run prints already is refused.
    - **A case timeout:** the runner passes none yet, so a mutant that hangs a wait is killed after 300 s with nothing
      printed ([ERNDL-1505 The mutation runner runs tests without the case timeout, so a rule naming a wait can't be
      judged](https://linear.app/earendil/issue/ERNDL-1505)). Until then, a case whose rule names a wait sets
      `{ timeout: CASE_MS }` (90 s, `plugins/admin/test/admin-tabs.test.ts:17`), so the hung wait prints.

## A kind's tests

The model is the notes plugin's `plugins/notes/test/` (cited under "Reference code").

```ts
// plugins/notes/test/server.test.ts:41-45, :196-202
beforeEach(async () => {
	n = await kindServer({ name: NOTES, root: ROOT, server: notesServer }, NotesKind, context);
});

afterEach(() => n.close());

		const ann = await n.person("Ann");
		const notebook = await n.thingIn(n.pi);
		await n.holding(ann, n.pi, notebook, async (notes, ctx) => {
			await notes.add!({ text: "first" }, ctx);
			await n.tick(n.pi, notebook, { kind: "person", person: ann.id }, "write", false);
			await until(notes.state, (state) => state.kind === "live" && notes.add === undefined, within("a reader", ctx));
```

- **Who gets what:** `n.granted(principal, where, thing)` per tick, for a person put in, the agent, the owner and an
  outsider; a grant changed while held (above); hidden in a workspace or taken out: denied, live.
- **Making:** `n.thingIn` and `n.things.make({ by })` make as server code and trust `by`. To test who may make, hold
  `Workspace` as that person: `n.host.root(async (ctx) => (await ctx.get(Workspace, { workspace })).makeThing, context,
  { principal })`. Without a Make tick `makeThing` is `undefined`; a kind its `makes` doesn't offer is refused
  `forbidden` with the key `mayNotMake` (`plugins/things/test/make.test.ts:156-182`).
- **Reload:** `n.reload()` while held, pages and holds kept; end to end, `kindE2E`'s `reload` (a real edit and apply).
- **The harness part:** `n.giving({ session, workspace }, things, fn)` builds the part once, from real references
  held as the session's worker; run tools with `runTool`. A regrant doesn't build it again: call `giving` again to
  assert the tools it offers then. For a tool offered and then taken back, wait on `fn`'s third argument (`held[i].ref`)
  until the member is gone, then call (`plugins/notes/test/worker.test.ts:146-158`). `giving` renders no prompt and
  restarts no worker (`n.reload()` reloads the server facet). For a rendered section (`system.sections?.<key>`,
  `plugins/harness/test/codemode.test.ts:165-173`), the part called again as the holding changes, or a reload or
  restart, use `harnessWorld` with `partFacet(name, Kind, part)` (`plugins/harness/test/runtime.test.ts:476-500`).
- **Plans:** `assertPlans` checks that every statement reads its own table by the named index (a search, or an
  ordered walk: `SCAN t USING INDEX`) or by the key, never sorts in a temporary B-tree, and finds joined rows by key.
  The shape: `recorded(/<store>:/)`, `openStore(sqliteBackend(new NodeSqliteDatabase(recording.database)))`,
  `createHost`, load `THINGS` and your server facet, write two rows, then `assertPlans` rows `[name, reads, index]`
  (`"<store>:<table>:<index>"`, or `undefined` for the key; `first` for a keyed read, `pages` for a paged one). Model:
  `plugins/sessions/test/plans.test.ts:97-106`; the notes queries: `plugins/things/test/plans.test.ts:131-133`.
- **The store alone** with a mocked clock (`plugins/notes/test/store.test.ts`); messages with `checkCatalog`
  (`plugins/things/test/catalog.ts`); the view in a browser ("UI tests").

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
	assert.equal(await page.browser.evaluate(`${general}.checkVisibility({ visibilityProperty: true, opacityProperty: true })`), true);
	assert.deepEqual(page.browser.errors, []);
	assert.deepEqual(page.server.errors, []);
} finally {
	await page.close(context);
}
```

- **The driver** (`Browser`, `src/api/v1/browser.ts`): `wait(expression)`, `click` (waits until enabled, visible and
  on top), `type` (inserts text, no key events), `settled`, `evaluate`, `back`/`history()`;
  it keeps `console` and `errors`. `back` returns before the navigation lands: wait with `at`. A `wait` expression
  that throws counts as "not yet": a typo hangs until the case timeout.
- **Every look:** `PHONE`, `DESKTOP`, light and dark. `onEveryPage` runs a component on its probe without the chrome;
  an app loops over `LOOKS` (`page-world.ts:387`) with `openPage`.
- **Visibility, not existence.** `querySelector(...) !== null` passes on a page rendered hidden or blank, and
  `x?.closest(...) !== null` passes when `x` is missing. Wait for the element itself, then assert
  `checkVisibility({ visibilityProperty: true, opacityProperty: true })`: `click` and `settled` hit-test, but don't
  check an ancestor's opacity.
- **Exact history steps.** `recordHistory(page)` before `page.open`; take the baseline (`historyMoves(page)`) once
  the page shows. Assert the exact list per step, never a count of entries: opening a sheet is `["pushState"]`, closing it with its close button
  `["traverseTo"]`, a pick that navigates `["pushState"]` (or `["pushState", "replaceState"]` where the page settles
  the entry). The browser's own Back records nothing; assert it with `browser.history()` (the entry index, Back to the
  entry before) and `at`. Model: `plugins/chrome/test/history-moves.test.ts:82-118`. To prove nothing more moved,
  `evaluate(TRACK_TRAVERSALS)`, then `evaluate(TRAVERSALS_SETTLED)` (`test/held-traversals.ts`), never a count of
  frames.
- **What the page sends:** `recordFrames(page)`, then `sentHolds(page)` (each hold's id, contract and params) and
  `sentFrames(page)` (holds, releases, calls, follows). A `follow` frame after its hold means the view read a member
  its hold didn't name: one more wave. `gateFrames`/`releaseFrames` keep a hold loading as long as the case needs.
  `recordAttribute` catches every value an attribute takes, also before paint.
- **The first wave** (the base's waves counter is local to `test/open-request-waves.test.ts`): `gateFrames(page, "")`
  holds back every frame; click the row; wait until `heldFrames` holds the open's holds (its `Locate` and the thing),
  sent before any answer; `releaseFrames(page)`; then assert `sentFrames` has no `follow` for those hold ids.
- **An app from the switcher:** `openPage` with `plugins: []` for a built-in app, its rows made in `as(server, ctx)`;
  open `/me`; on a desktop click `[data-switcher]` (`[data-switcher-popup]`), on a phone `[data-place]`
  (`[data-places-sheet]`); then `[data-switcher-root="<id>"]` (also `-app`, `-home`, `-pi`); assert a visible element
  of what opened.
- **Switching sessions in one document:** a second `page.open` reloads and can't catch state kept across a switch.
  Go with `history.pushState({ p4entry: crypto.randomUUID() }, "", path)` in `evaluate`
  (`plugins/transcript/test/session-view.test.ts:180-188`), or `test/plugins/page-opener` (`openTarget`); entries at
  chosen times come from `test/plugins/transcript-answer`. Test A → B → A: going to a session the page doesn't hold
  remounts anyway, so a missing key shows only on the way back to a still-held one (`:271-299`).
- **An apply while open:** a new plugin goes into `server.userRoot`, and the next `apply` loads it (it gets no dirty
  mark: waiting for one hangs; `plugins/chrome/test/plugins-chip.test.ts:52-55`). For a built-in, `leaveOut: [name]` and pass a copy
  in `plugins` (`plugins/notes/test/notes-view.test.ts:95-114`), or `testServer({ builtIn })` on a copy of `plugins/`
  (`kindE2E`). Edit, wait for its dirty mark in `server.plugins`, `apply(ctx)`, and check each step's `failed`
  (`plugins/control/test/plugins-e2e.test.ts:152`).

## Footguns

**A sleep or a deadline on a wait** fails on a loaded machine with nothing wrong.

```ts
// wrong
await new Promise((r) => setTimeout(r, 200));
await Promise.race([until(notes.name, (n) => n === "Ideas", ctx), timeout(2000)]);
// right: the case timeout is the guard; `within` names the wait if it hangs
await until(notes.name, (name) => name === "Ideas", within("the new name", ctx));
```

**A deadline hidden in a hold.** `readyTimeout` races the machine like any other deadline.

```ts
// wrong
const ref = await ctx.get(NotesKind.contract, params, { readyTimeout: 500 });
// right: the host's default wait; the case timeout is the guard
const ref = await ctx.get(NotesKind.contract, params);
```

**A click without real input, or an assertion right after Back.** `element.click()` "works" on a hidden or covered
button.

```ts
// wrong
await browser.evaluate(`document.querySelector("[data-tab-close]").click()`);
await browser.back();
assert.equal(await browser.evaluate("location.pathname"), start);
// right
await browser.click("[data-tab-close]"); // visible, on top, real mouse events
await browser.back();
await at(page, start); // test-app-page.ts: waits for the address
```

**A mutation without `fails`**: a page that never loads counts as a catch. Name the rule's own assertion message
(`fails: "the workspace's Settings shows its General"`).

## Reference code

Paths under `apps/p4/`, at origin/main.

- A kind: `plugins/notes/test/server.test.ts:41-45` (setup), `:196-212` (a live regrant), `:389-409` (holders across
  a reload), `:489-519` (counted work), `:521-531` (GC); the harness part `plugins/notes/test/worker.test.ts:28-120`;
  end to end with an edit and an apply `plugins/notes/test/e2e.test.ts:30-71`.
- A facet alone: `plugins/runner/test/worker.test.ts:49-75` (`testPlugin`, mocked timers).
- Pages: `plugins/chrome/test/history-moves.test.ts:21-79` (exact history calls), `plugins/chrome/test/breadcrumb.test.ts:74-101`
  (visibility by hit test), `plugins/sessions/test/web.test.ts:104-145` (the frame gate holds a save).
- A unit with a GC case: `plugins/transcript/test/conversation-model.test.ts`.
- Helpers: `test/until.ts`, `test/mutate.ts:115-161`, `plugins/things/test/kind-server.ts:93-209`,
  `plugins/things/test/page-world.ts:82-123`, `:255-330`, `:399-470`, `plugins/things/test/plans.ts`,
  `plugins/transcript/test/page-tools.ts:14-48` (`COUNT_RENDERS`, renders counted through React's DevTools hook),
  `src/api/v1/browser.ts:284-299`.

## Don't copy

- `readyTimeout` on holds (`plugins/things/test/kind-server.ts:110`, `plugins/things/test/world.ts:129`,
  `test/topology.ts:47`, `plugins/things/test/make.test.ts:138`, and per-test ones in sessions, backup, coding,
  environments, control): deadlines.
- `plugins/admin/test/admin-page.ts:132-135` (`press`): `element.click()` after a presence check, no real input.
- `pageWorld`'s `shows` (`page-world.ts:209`): presence only.
- `plugins/notes/test/notes-view.test.ts:26-83`: the page API stubbed in a `vm`; a stand-in, not the page.
- `plugins/coding/test/server.test.ts:28-40`: asserts on the things store's SQLite tables, not its API.
- `plugins/transcript/test/transcript-view.test.ts:124-182`: one world shared by about 40 cases in `before`.
- `plugins/coding/test/mutations.ts` (and sessions', providers'): no `fails`.

## Performance and benches

### The worker's budget: 55 MiB

No session worker's USS (the memory only that process holds: what one more worker costs) may exceed **55 MiB** in any
phase. The memory test is `bench/harness.ts`'s worker part: ten workers with the harness and a real provider against
a local HTTPS stub, idle, after an answer and through a burst of 20 tool-calling turns. It declares the budget
(`WORKER_BUDGET_MIB`, `bench/support/memory.ts:15`) only in a **release** run (from source a worker reads nearly twice
as much), which the daily run makes (`release-bench.log`).

- **A package that adds to the worker states its cost in its plan.** Code mode's cost: `bench/codemode.ts`'s rows.

### Rules

- No work on a hot path that nobody asked for: no walks, copies, compilations or allocations per call.
- Plugins load whole at start: keep worker facets small, and heavy, rarely used code on the server. A heavy library
  in a worker facet needs its cost in the plan and Mario's yes. Two plugins inlining one library load it twice: share
  it through a contract or a registry.
- Open natives (connections, sandboxes) on first use, one per worker.
- No new dependency, flag or process without its expected cost in the plan.
- No `--enable-source-maps` in workers (the whole map parsed at the first stack trace).
- Latency on a phone is round trips: count an open's request waves ([page.md](page.md)).

**Readings:** memory as settled USS (`settled`, `bench/support/memory.ts`), never right after the work; heap with
no-op telemetry after GC (the in-memory recorder keeps every span: a false leak); time as medians, cold run apart.

**A kind's targets** (its issue reports them from the daily run): heap per held thing at most 2 KiB over Chord's own
(200 holders, after GC, against the things plugin's bare test kind); its worker facet idle under 0.1 MiB; a change
reaching the last of 100 holders under 10 ms; a thing's first page one index read.

### Benches

A bench is `apps/p4/bench/<name>.ts` (helpers in `bench/support/`, its plugins in `bench/plugins/`), with a quick test
in `bench/test/` pinning its metrics. Model it on `bench/skeleton.ts` and record through `bench/support/result.ts`
(`time`, `memory`, `allocated`, `write`; `runs(20, 10)` for full and quick). Default thresholds: `ms` +10 %,
`MiB` +0.5, `bytes/op` +8, `count` any increase; its own only with the same-commit spread that justifies it.

- **While building, reviewing and gating, benches only compile.** `npm run check` type-checks `bench/**`; a change
  that breaks a bench fixes it to compile. No bench, `npm run test:bench` or `bench:compare` runs then.
- **The daily run** (`/home/badlogic/rework-notes/daily-bench.sh`, 02:00 UTC on origin/main): the suite serially with
  browser tests, `test:bench`, every bench through `heavy.sh bench`, the release bench, into
  `/home/badlogic/rework-notes/bench-daily/<date>/` (`summary.txt`, a log per bench). A regression is chased from
  there and fixed in an item of its own.
- **Chasing it:** `bench:compare`, an A/B of a ref against your checkout (exit 0 clean, 1 regressed, 2 undecided):
  `--prepare` under `heavy.sh test`, then the compare under `heavy.sh bench`, the only numbers that count.

## Where to read next

Source: `src/api/v1/{testing,browser}.ts`, `plugins/things/test/*`, `bench/support/`, `bench/compare/`.
