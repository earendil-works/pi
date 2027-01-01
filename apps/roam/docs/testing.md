# Testing

Pi Roam is a server, the page it serves to a browser, and one worker process per session, in which that session's agents
run. A plugin brings code for any of the three, its facets (`server.ts`, `web.tsx`, `worker.ts`), and may bring kinds:
things people make, such as a document. A page or a worker that shows or uses a thing holds it: it keeps a live link to
it, which answers its state, its changes and its calls. An apply loads changed plugins into everything that runs. A test
runs one of these parts, or all of them, for real. There is no fake server: where a page test needs a server, it gets a
real one.

This page says first which kind of test to write and how to write it well and fast. The reference follows.

## Which test

| Kind | File | What runs | A case costs, in CPU-seconds |
| --- | --- | --- | --- |
| **Pure** | `x.test.ts` | your function | next to nothing; its file 0.6, to start Node |
| **Server** | `x.test.ts` with `kindServer`, `testPlugin` or `testServer` | server code on a real database, no browser | 0.15 with `kindServer`, 0.7 with `testServer` |
| **Agent** | `x.test.ts` with `testHarness` | a session's worker with a scripted model | 0.6 |
| **Component** | `x.test.tsx` with `componentPage` | your component in a real Chromium, on a real server | 1.5; one that opens a session about 1 more, for its worker |
| **Full page** | `x.test.ts` with `openPage` | the whole app, loaded as a person loads it | 4, often up to 6 |

The costs are what whole files took by their number of cases, every process counted, Chromium too (December 2026).

Take the first that fits:

1. **Does the rule need no page and no server** (an order, a text, the next state from the last)? Pure: call the
   function.
2. **Is it who may do what, what is stored, or what a list answers?** Server: `kindServer` for a kind, `testPlugin` for
   one part of a plugin, `testServer` where several plugins have to work together.
3. **Is it what an agent's tool answers, or what the model gets to read?** Agent.
4. **Is it what a component draws, asks, sends or does at a press, for one person on one page?** Component. Nearly every
   test of a page is one.
5. **Does it need more than one page or the page's own start** (a reload, a second person's page, an apply under an open
   page, the sign-in, the service worker, how the whole app is laid out)? Full page. Say in the file's head why.

One rule, one test, of the cheapest kind that can prove it. Where a test proves the rule already, add none.

## A good test

It fails when the rule is broken, and only then.

- **Break the product line and see the test fail**, at the assertion you meant: a test that never failed may prove
  nothing, and one that fails elsewhere passed the assertion meant for it too early. The words decide, not the red.
- **Wait for the state itself**, never for a time or a number of frames: a loaded machine takes many times as long. Ask
  of each wait whether it would pass before the act too; then it waits for nothing.
- **After an apply, wait until the page has the new code or data**, not until the apply answered: the page gets it
  later.
- **Say "it isn't shown" only once the page is done**: after `page.loaded()`, or after something that is drawn later
  than the missing thing would be. A page is empty before it is right.
- **A popup is open when it has `[data-open]`**: its element is there before it opens and after it closed.
- **Right before the act, assert what the act is about**: "the second call waits" says something only if the first is
  still out.
- **A real gesture has steps of its own.** A button shown under the pointer needs a hover first, and the hover may
  itself load, show or move what you test. Assert again after it, then press.
- **Test only states a server can be in.** A role that gives half its rights, or a row its place would never list,
  proves nothing about Pi Roam. Make the state by the act that makes it for a person.
- **Assert the whole value**: the whole address, the whole list in its order. `includes` and "at least one" pass on
  wrong answers.
- **Assert the cause, not only what is seen.** The same message can come back because a call failed or because it was
  never made: count the calls.
- **One case, one rule, named after the rule.** The file's head says what the file proves and why it is the kind of test
  it is.
- **Leave nothing behind**, also not when the run is killed: what a test makes belongs in the server's or the run's own
  folder, which the next run clears. A failure made on purpose is a mock in the process, undone as its server closes,
  never a change on the disk (`undoneAtClose`, `plugins/chrome/test/plugins-root.ts`).

## A fast test

- **Share the server, not the data.** Starting servers is most of a slow file's time. Cases that make their own people,
  places and things can use one server (`before`), or in a page the kept one, which you get without asking ("Page tests
  keep their server").
- **Know what ends a kept server:** an apply, a restart, a stop, a handed-out token, a changed device policy, a failed
  case, plugins of the case's own. The next case then waits for a new one. So keep these to the cases about them.
- **One set of plugins per file.** Each other set starts another server: about 1.2 CPU-seconds, with its first page.
- **Open no session and no app the rule doesn't need.** A page that shows a session starts its worker, also where the
  test looks only at the list beside it. Open a place instead, or draw the component by itself.
- **Name the built-in plugins you need:** `leaveOut: onlyBuiltIns("files")` on a server, `builtIns: ["things"]` in a
  component's page. Every one is loaded otherwise: a server with a few starts in 65 ms, with all in 500.
- **No server, worker or copy of a plugin of your own without the reason in the file's head.** A copied plugin is built
  again for every server; Pi Roam's own are built once per run.
- **Run a case at both widths, or for each role, only where its assertions differ.**
- **Merge cases that differ by one more step on the same page.**
- **Split a file that takes over about 100 seconds** (`// roam-test: parts <n>`): no run is faster than its longest
  file. First ask what it does twice.
- **Find out whether the test holds only on a fast machine:** `npm test -- <file> --slow-pages 6` slows the page six
  times. Run it once for every new test with a gesture or an "isn't shown".
- **Measure through the runner,** the same file alone, before and after. It prints the seconds of each job, and of each
  case in the log folder it names.

## Commands

Node 26.15.1 or newer. In a fresh worktree run `npm ci --ignore-scripts`, then once at the root
`npm run hydrate:model-data` (generated model data the tests need) and `npm run build` (some tests load built packages).
**On your machine run only the tests of what you change**, and a few fast ones before you land:
[process.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/process.md) "Check" says which. The whole
suite runs on GitHub after each push to main; wait for it there ("Running the suite").

In `apps/roam`:

| Command | What |
| --- | --- |
| `npm test -- <files>` | some test files. The only way to run them, never `node --test <file>` ("Running the suite") |
| `npm test -- <file> --name '<pattern>'` | only the cases whose name matches (a regular expression; repeatable) |
| `npm test` | every test file; the full-page ones only with `PI_ROAM_BROWSER_TESTS=1` |
| `npm run test:page` | the component tests (`*.test.tsx`) |
| `npm run test:examples` | the tests of `examples/hello`, what `pi-roam plugin new` writes |
| `npm run check` | Biome and TypeScript; run the root's, which includes it |
| `npm run check:doc-imports` | the names the docs' code imports from `/v1…` exist |
| `node --conditions=source --disable-warning=ExperimentalWarning plugins/<p>/test/mutations.ts --rule='<rule>'` | a mutation check (rule 12) |

**A browser.** Component and full-page tests need a Chromium: `CHROMIUM_BIN`, else a Chrome or Chromium on the `PATH`,
else the newest one Playwright downloaded. A wrapper named there exits only once its Chromium did. Without one they are
skipped, and the run says so at its end.

**This device.** Tests of files, terminals, commands and MCP run this machine's pi-env daemon. The runner puts it in
place where the checkout has none: it copies a kept build of the same sources, else cargo builds one
(`npm run build:daemon` in `packages/env`). `PI_ROAM_PI_ENV_DAEMONS` names a folder with another build. On Linux and
macOS This device does part of its work without the daemon, so a change to it or to Files runs their suites a second
time with `PI_ROAM_LOCAL_PI_ENV=1`, which sends everything through it.

**A plugin in its own repository** has Pi Roam as a dev dependency and no `npm test -- <files>` of ours. Its scripts, as
`pi-roam plugin new` writes them:

```sh
node --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 "test/*.test.ts"
node --import @earendil-works/pi-roam/v1/testing/register --test --test-force-exit "test/*.test.tsx"
```

The register runs a `.test.tsx` in a page, and strips the types of another plugin's contract installed from npm (plugins
ship as source, and Node strips no file under `node_modules`; ESM only). No facet may import it.

## Running the suite

`npm test` is `scripts/test.ts`, planned by `scripts/test-plan.ts`; their heads say how it works inside. It starts each
file in a process of its own, component files a group per process, as many at once as the machine takes, the longest
first (by `test/timings.json`, which `npm run test:timings` records). It prints a line per job, then the failed jobs'
logs and the totals.

| Option | What |
| --- | --- |
| `--name <pattern>` | only matching cases; never `.only` |
| `--shuffle <seed>` | suites and cases in another order, the same for the same seed: shows a case that counts on one before it |
| `--slow-pages <n>` | every page's CPU slowed `n` times |
| `--ungrouped` | each component file in a process of its own: passes there and fails in a group? A file before it left something |
| `--serial` | one process at a time (rule 9) |
| `--concurrency`, `--browser-concurrency`, `--heavy-concurrency <n>` | how many at once |
| `--component-seconds <n>` | how long a process of component files runs, about 120 |
| `--shard <i>/<n>` | one part of `n` of the files, for a run over several machines |
| `--changed [--range <a..b>]` | of the full-page files only those the change can reach; it prints which and why |
| `--page`, `--no-page` | the component tests alone, or everything but them |
| `--node-arg=<arg>` | an argument for Node in every test process (`--node-arg=--cpu-prof`) |
| `--logs <dir>`, `--file-timeout <seconds>` | where the logs go; a job's hard limit (1800) |

**A temporary folder of the run's own.** Every process gets one as `TMPDIR`, under the user's cache folder. It matters:
esbuild lists every folder above a file it bundles, and in a system's `/tmp` with tens of thousands of entries each
plugin's build takes seconds instead of milliseconds. The runner removes the folder at its end and ends every process
the run started; a run killed hard is cleared by the next one's start (`scripts/test-temp.ts`).

**Don't edit the checkout while a run goes on.** Builds of Pi Roam's own page and plugins are shared by the whole run. A
change under `plugins/` fails the jobs at once, naming the file; a change to the base is noticed only as a process ends.
A test edits a copy, never the checkout.

**Lines a file can carry**, each on its own after the head comment:

| Line | What |
| --- | --- |
| `// roam-test: plugins <folder> …` | a component test's test plugins that have a server or worker part |
| `// roam-test: server <module>.ts` | a component test's own module that serves something beside its server (`server(): ComponentServer`) |
| `// roam-test: own server (<why>)` | each case of a component file gets a new server; a full page says `openPage({ …, ownServer: "<why>" })` |
| `// roam-test: service worker (<why>)` | the file's full pages have a service worker; without it they have none |
| `// roam-test: keeps state (<what>)`, `keeps state by thing (<what>)`, `keeps no state` | in a test plugin's `server.ts`: whether its memory keeps what a case did ("Page tests keep their server") |
| `// roam-test: parts <n>` | the file runs as `n` jobs; it makes its cases of `inThisPart(items)`, or takes `const it = inParts(each)` (`test/test-part.ts`) |
| `// roam-test: heavy` | it launches copies of Pi Roam or applies with builds: only a few such files run at once |

**On GitHub** the whole suite runs for every push to main, over 32 machines, in 5 to 6 minutes
(`.github/workflows/pi-roam-tests.yml`, a job of "CI"); not on pull requests. For a branch start it by hand:
`gh workflow run pi-roam-tests.yml --ref <branch>`. When it is red, `gh run view <id> --log-failed` shows each failed
job's log, and `gh run download <id> -p 'logs-*'` fetches all of them (kept for 3 days). A case that passes on your
machine often fails there because the machine is slow: try `--slow-pages 6`. `scripts/github-timings.ts` rewrites
`test/timings.github.json` when the machines' times drift apart.

**Chord's suite** runs for a change to Chord, a workspace package it depends on, or the lockfile:
`node scripts/test-changes.ts chord --range <a..b>` says whether and why.

## What runs where: the tiers

A plugin's tests are in `plugins/<name>/test/`; no build reads them and no release ships them.

| A test may import | built-in plugin | third party |
| --- | --- | --- |
| `/v1*`, `/v1/testing`, `/v1/testing/component`, its own plugin's files | yes | yes |
| `@testing-library/dom` in a component test | yes | yes, as a dev dependency |
| the shared helpers in `apps/roam/test/`, by path | yes | no |
| another plugin's files | no: its contract, through `/v1/<plugin>` | no: its contract, from npm |
| Chord | `NodeSqliteDatabase`, for a plan test | no |

What each helper sets up. Its options and what it answers are in its doc comments.

| Helper | From | What is real |
| --- | --- | --- |
| `testPlugin(root, { kind: "server" } \| { kind: "worker", session }, ctx)` | `/v1/testing` | one facet, built as a Pi builds it, beside the base's core; other plugins as `stubs` |
| `kindServer(plugin, Kind, ctx, beside?)` | `/v1/testing` | a kind's server part beside the things layer (places, things, roles) on SQLite |
| `testServer(options, ctx)` | `/v1/testing` | a whole Pi in the test's process, with real workers, `apply`, `restart` and clients |
| `testHarness(server, { plugins }, ctx)` | `/v1/testing` | a session's worker with a faux model the test drives (`respond`) and reads (`results`, `sections`) |
| `componentPage(options)` | `/v1/testing/component` | a component in Chromium on a real server ("Component tests in a browser") |
| `openPage(options, ctx)`, `pageWorld(options)` | `/v1/testing` | the app in Chromium, signed in; `pageWorld` adds the workspace Team, people by role, and `probe`, which draws one component of a test plugin |
| `hotSwapProbe({ lane, plugins }, ctx)` | `/v1/testing` | a plugin applied again and again ("Hot swap") |
| `machineConnectorCases`, `modelProviderCases`, `vaultBackendCases` | `/v1/testing` | the cases every machine kind, model provider or vault has to pass (`plugins/environments/test/machine-kit.test.ts`) |
| `world(ctx, facets)` | `test/things/world.ts` | the things layer alone, with test kinds |
| `harnessWorld(ctx)`, `sessionsServer` | `test/harness-world.ts`, `test/sessions-server.ts` | a worker's harness, or the sessions plugin, on a kind server |
| `kindE2E(edited, ctx, plugins?, options?)` | `test/things/kind-e2e.ts` | `testServer` with copies of the plugins to edit and apply |
| `worldPage(options, tree)`, `codingPage(options, tree)` | `test/world-page.tsx`, `test/coding-page.tsx` | a component's page over places, things and roles made first; the coding app around it, with sessions |

**A plugin that requires another.** A test's server refuses to start without a plugin the tested one requires ("acme.lab
requires acme.voice, which isn't installed"), so load it too, from where npm put it: it is a dependency of your
`package.json`, or a dev dependency where you import nothing of it (`"@acme/voice": "github:acme/voice#v0.4.0"`).

```ts
const t = await testServer({ plugins: [ROOT, "node_modules/@acme/voice"] }, context);
```

In a component test, a line after its head comment (folders from the working directory):

```ts
// roam-test: plugins node_modules/@acme/voice
```

A link to a thing or a place leads to its arrival address (`/at/…`), from which the app goes on to the full one. A page
drawn with `probe` stays at the first: a case that needs the second uses the real app.

Smaller helpers, all from `/v1/testing` unless a file is named:

| Helper | What |
| --- | --- |
| `until(member, done, ctx)` (`/v1`) | waits until a value that can be watched passes `done` |
| `eventually(probe, done)`, `collected(refs)` (`test/until.ts`) | asks again until it is so, where nothing can be watched; whether garbage was collected |
| `within("what", ctx)` | names a wait, for the report of a case that hangs. No deadline |
| `ids.thing("d1", DocumentKind)`, `ids.session("s1")`, … | ids of a test's own, typed as the code's |
| `person(server, { name, in?, role? }, ctx)`, `owner(server, ctx)` | a new person with a role in some places; the machine's owner. Either signs in a client or a page |
| `thingsStore(host, ctx)` | the things layer as server code: makes, moves, roles, switches, groups, invites, and reads of the rows. For setup and checks; it checks no caller |
| `refused(promise, code?, key?)`, `runTool`, `toolNames` | a refusal's code and message key; an agent part's tools |
| `pluginFacet(dir, kind, ctx)`, `builtInPlugin(name)` | another plugin's facet, to load beside yours |
| `Place` with `TEST_PLACES`, `testModelProvider` with `TEST_MODEL_PROVIDER` | a plain place kind; a scripted model provider. Name the plugin in `plugins` |
| `agentAsks(host, session, Type, { input, why }, ctx)` | an open request of a session's agent, as its worker asks it; the page's person answers it on the page or through `Request`. A request a person raises: `Workspace`'s `raise` on `page.host` |
| `caseServer()` | in a component test's `.node.ts` file, the case's server |
| `test/page-tools.ts` | full pages: `onPages`, the frame recorder and gate, `recordHistory`, `at`, `press` |
| `test/command-menu.ts`, `test/steps.ts` | the command menu and the steps view, as a person uses them |

**Plugins on a test server.** `plugins` are the ones under test: folders, or repositories of several. Each needs its
`plugin.json`, and one that doesn't load fails the start. `leaveOut` drops built-ins; `onlyBuiltIns(...keep)` and
`harnessBuiltIns(...)` (`test/support.ts`) make its list. To edit a built-in plugin, copy its folder, pass the copy in
`shipped` and leave out the original; `builtIn`, a copy of all of them, is only for a change that has to reach a
contract's importers. A plugin put into `server.userRoot` loads at the next `apply`. To turn one off as an owner does,
use `ServerRuntime`'s `plugins.change` (`test/plugin-changes.test.ts`).

**An apply in a test.** Finish writing the edit, call `apply(ctx)` once, and check each step's `failed`
(`record.steps.flatMap(({ hosts }) => hosts)`, each host's `failed`; `plugins/control/test/plugins-e2e.test.ts`). The
folders in `plugins` are linked, not copied, so an edit there counts; a test edits a copy, put into `server.userRoot`. On a busy machine a plugin nobody edited can count as changed: a case that
counts what an apply would take settles the server first (`nothingToApply`, `plugins/chrome/test/plugins-case.node.ts`).
By default a test server doesn't compare the base's files; a test about "restart needed" passes `bases: "recorded"`. A
real Restart checks the checkout's build, and refuses one older than the sources: `npm run build` first.

**Ids and keys** come from their owner: `ids`, a key function (`partyKey({ kind: "person", person })`), a constant
(`NO_TIME`). A text written by hand passes where the code never writes it. A test plugin's code can't use `/v1/testing`:
it takes ids from its address or a command, with one cast and its reason. A test of the things layer's own modules
imports `@earendil-works/pi-roam/v1` first: the modules import it too, and it has to load before them.

## The rules

What the tests of a plugin cover, and how. Other files cite these by number.

1. **One case per rule, named after the rule**, one `describe` per mechanism. A case sets up what is its own in
   `beforeEach`, never in an earlier case.
2. **Wait on the effect** ("A good test"). `until` for what can be watched, `eventually` for the rest. **Click what is
   drawn for good:** a click aims at the element's place, and a row drawn above it a moment later moves it.
   `page.loaded()` in a component test; in a full page, wait for what is still to be drawn around it.
3. **No deadlines.** A wait has no limit of its own, and a hold no `readyTimeout`: on a loaded machine a right wait
   takes many times as long. The case's limit, two minutes, is the one guard, and a case that hits it prints the waits
   it was in. A timed rule (a debounce, an idle stop) is paced by what the code did; the clock is only a lower bound.
   - Across slow work (an apply, a worker's start) hold the object and wait on its state: a client's `get` gives up
     after 60 s.
   - A case that builds plugins or launches copies of Pi Roam, and needs over two minutes only under load, gets `BUILDS`
     (`{ timeout: 600_000 }`) with the times measured (`plugins/runner/test/runner-e2e.test.ts`).
   - **Slow cases:** one that waits out a real limit of the product (10 s until a harness is ready) ends its title in
     ` (slow)` and names the limit in a comment. It runs beside the others. One such case per limit; every other test
     hands in a short one.
4. **Access.** Every object refuses whom it doesn't serve: each right alone, the owner, an agent, an outsider, and a
   right taken away while the object is held.
5. **Reload** every facet you touch while it is in use (a list open, a worker held): nothing lost, no error.
6. **Query plans.** Every named query has a plan test ("A kind's tests").
7. **Counted work.** Pin `count("chord.query.runs")` for the common acts: a shared query runs once however many hold it,
   and nothing runs for what did not change.
8. **Garbage.** Every cache is a `WeakMap` keyed by its owner, and none is module-level: that keeps old code alive after
   an apply. Drop the owner and assert `await collected([ref])`; in a component test, `page.collectGarbage()`.
9. **Serial and loaded.** The suite passes with `--serial`, and with two runs at once.
10. **No leaks.** A failed case still closes what it opened (`afterEach`, `finally`). A folder goes only after the
    server in it closed: `t.after` runs the earliest step first, so give a case's steps to `atEnd` (`test/case-end.ts`),
    which runs the newest first; `caseFolder` there makes a folder with its removal, and a Pi of your own data directory
    gets `compiledCodeApart` (it writes compiled code even once closed). A terminal outlives its server: end the test's
    own with `closeTerminalTest` (`plugins/terminals/test/kept-terminals.ts`).
11. **A reviewer's reproduction becomes a test.**
12. **The mutation check:** a rule of the code undone on purpose, to see its test fail. For the rules you add or change
    in the base, the things layer or the harness, and for a subtle one in a plugin. Beside your other work; it never
    holds up a commit.
    - A `Mutation` in the plugin's `test/mutations.ts`: `rule`, `file`, `find` (exactly once in the file) and `replace`,
      the `tests` that have to fail, and `fails`, the words of the assertion meant, never the case's title: a passing
      case prints that too. It runs in a copy of Pi Roam (`test/mutate.ts`).
    - `caught` is right. `ELSEWHERE`: something failed, but not that assertion, which therefore passed on the broken
      rule. `SURVIVED`: the test doesn't prove the rule, or the changed line no longer decides anything: then the rule
      goes, or gets the line that does.
    - A change that moves the code moves the rule's `find` in the same commit; `--check` finds the ones left behind.

## Component tests in a browser

A `.test.tsx` runs inside a page of a real Chromium: its hooks, its cases and its assertions, beside the component,
against the case's own real server.

```tsx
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

**Its name** is `<name>.test.tsx`, or `<name>.component.test.tsx` where a `<name>.test.ts` stands beside it: TypeScript
takes `x.test.ts` and `x.test.tsx` for one module and would check only the first.

**The world.** The server has Pi, a workspace Team below it, and the reader with the role `as` in Team (an Editor by
default; `owner`; `outsider`, with no role anywhere). `page.make`, `page.things` (the things layer as server code) and
`page.setRole` change it, also while the page shows. A built-in plugin's test makes its places, things and people before
the page opens, with `worldPage(options, tree)`:

```tsx
const { page, notes } = await worldPage({ as: "viewer" }, async ({ thing, place, role, pi }) => {
	const other = await place("Other", pi);
	await role(other, "editor");
	return { notes: await thing(DocumentKind, "Notes", other) };
});
```

A role decides what a person may do: there is no other way to say it. The ids are the server's; take them from what the
makes answer. For someone who may not see a thing, take the role away; don't refuse the hold. A lost role ends every
hold of a place at once, though, and one part's "Not available" can hide that another's is missing: only to prove each
part's own line, refuse its hold alone.

**The page.** `builtIns` names the built-in plugins whose page code loads (all by default), `facets` adds a test
plugin's, `components` puts your own component in a token's place. `page.render(node)` draws, `page.render(null)`
unmounts.

| What a case does | How |
| --- | --- |
| waits until the page has all it asked for, and has drawn it | `await page.loaded()`. Not with a call or a frame held back: it waits for those too |
| presses, types, hovers, drags | `page.user`: `click` (also `"right"`, `"middle"`), `dblClick`, `type`, `keyboard` (`{Escape}`, `{Control>}k{/Control}`; `{Shift>}` alone holds the key over what follows, until `{/Shift}`), `hover`, `mouse` by hand for a drag. `type` writes its text as it is, `{Enter}` too; with Shift held it stays in small letters, where `keyboard` writes capitals |
| reads what the page called | `page.calls.log` |
| holds a call back, or its answer | `const call = page.calls.hold(Kind, "increment")`, then the press, `await call.made`, look, `call.release()` or `call.refuse(error)`. It holds the next call only: where the page sends again, as for a text being typed, hold each one. `holdAnswer` lets it reach the server and holds what comes back (`await call.answered`) |
| lets a call or a hold fail | `page.calls.refuse(Kind, "increment", error)`; `page.calls.refuseHolds(Kind, words)`, before the page first holds one |
| holds back what the page sends | `page.frames.gate(text)`, `held()`, `release()`; `sent()` and `holds()` read it |
| checks the history | `page.moves`, each `push`, `replace` or `traverse` with its address; `location`; `history.back()` lands later, so wait for the address. An address the app corrects at once (to an app or a view `builtIns` lacks) is there only for a moment: assert the move |
| counts renders | `page.rendered("Row")`: the keys of the rows rendered since it was last asked |
| changes the device | `page.setViewport(PHONE)`, `page.setLanguage("de")` |
| does something in the test's process | an `async function` exported by a file `<name>.node.ts`, plain data both ways; `caseServer()` there is the case's server |

Prefer a refusal the server gives by itself, and its own words, to `refuse`.

**What to know:**

- **Each case has a new document** that loaded only its file, so there is nothing to clean up in the page, and nothing
  to set up once: `before()` and `after()` are refused. One `componentPage()` a case.
- **A press** waits until its element is visible, enabled, on top and still, and fails if it landed on something else.
- **These fail a case too:** an error the page or the server reports (`expectErrors: "<why>"` allows them); a wait, a
  press or a call still under way at its end; a timer the test left; a held or refused call that never came; a mouse
  button or a key still down.
- **The test and the plugin's own page code share one module graph.** Unmounting your copy of a component ends nothing
  the app's copy still holds.
- **React keeps its last render:** before `page.collectGarbage()`, draw something else.
- **A file that needs code only Node has can't be bundled** and fails under its own name: move that code into a
  `.node.ts`.
- **A plugin outside the checkout** (yours, in a repository of its own) gets a new server for each case, about 1.2
  CPU-seconds, if it has a server part: Pi Roam can't know what its memory keeps. `// roam-test: keeps no state` in its
  `server.ts` says that it keeps nothing.

### Page tests keep their server

A component's or a full page's case gets the server the case before used, when that loaded the same plugins, and the
page of a full-page test its browser context. You do nothing for it: open the page in each case, make the case's own
data, close the page.

- **It is as after its start.** What the case made is removed as production removes it, and the rest is proved: every
  row of every table is the one from the start, no worker runs, no file is new, no failure was reported. If something is
  left, the server closes and the next case starts one (`src/api/v1/testing/kept-servers.ts`).
- **The page is a new one**, with no storage, cookie, permission or history. Only the clipboard is shared by the whole
  process: look there only for text of your own.
- **What only the server's memory has is not seen.** A test plugin that keeps some says so with `keeps state (<what>)`;
  a case that leaves some in another way asks for a server of its own.
- **The case's server is the case's.** Code of an ended case that still uses it is refused, naming that case.

`PI_ROAM_KEPT_SERVERS=log` prints which server each page got and why one wasn't kept; `off` gives every case its own:
red with kept servers and green without is a leak.

## UI tests

Full pages: `openPage` and the `Browser` it answers (`src/api/v1/testing/browser.ts`).

- **Driving it.** `wait(expression)` until the page's expression is true, `click(selector)`, `type(selector, text)`,
  `settled(selector)`, `evaluate(expression)`, `back()`. A promise counts as true in `wait`: read one with `evaluate`.
- **Its end.** `page.browser.errors` and `page.server.errors` are empty. The first holds warnings too, which
  `allowWarnings: "<why>"` allows. `browser.leave()` before the last look makes the page report what it read and never
  used.
- **Visible, not only there.** `querySelector(…) !== null` passes on a hidden page. Assert
  `checkVisibility({ visibilityProperty: true, opacityProperty: true })`.
- **A mouse or a finger.** A desktop page starts with a mouse, a phone's with touch. For a mouse after a phone open a
  new page.
- **The service worker is off** unless the file or the page asks for it: each page would cache its code a second time.
- **The exact steps of the history.** `recordHistory(page)` before the page opens, `historyMoves(page)` once it shows,
  then each step's new calls, never a count of entries:

  | Step | New calls |
  | --- | --- |
  | a pick from a desktop's menu or popup | `["pushState"]` |
  | a phone's sheet opens | `["pushState"]` |
  | a pick from an open sheet | `["replaceState"]` |
  | the sheet's close button | `["traverseTo"]` |
  | a navigation the page settles | `["pushState", "replaceState"]` |
  | the browser's Back | none: check `browser.history()` and the address |

- **What the page sends:** after `recordFrames(page)`, `sentHolds` and `sentFrames`; `gateFrames` and `releaseFrames`
  hold it back. A `follow` after its hold is one more round trip. To count what an open asks for at once, hold every
  frame back before the click, wait until `heldFrames` has all its holds, release, and look for no `follow`
  (`test/open-request-waves.test.ts`).
- **An app from its address:** `openPage` with `plugins: []`, then the place's address with `?app=<app>`, or its tile at
  home (`[data-app-tiles]`). Over a view that takes the whole page, `[data-corner-button]`, then
  `[data-switcher-app="<app>"]` (`plugins/chrome/test/corner-button.test.ts`).
- **From one session to another in one document:** a second `page.open` loads everything again and hides what is carried
  over. Go as a link does (`test/plugins/page-opener`), and back again: a leftover shows only on the way back to a
  session the page still holds (`plugins/transcript/test/session-view.test.ts`).
- **A link's click** is the base's and is tested once (`test/follow-links.test.ts`). A link's own test checks its
  `href`, or clicks it and waits for the address. `test/plugins/framing-host` gives links another base.

## A kind's tests

`kindServer` gives a kind its server, people and places:

```ts
// plugins/markdown-documents/test/server.test.ts
beforeEach(async () => {
	n = await kindServer({ name: DOCUMENTS, root: ROOT, server: documentsServer }, DocumentKind, context);
});
afterEach(() => n.close());

it("denies Leo once his None row on the document lands: live on the same hold", async () => {
	const leo = await n.person("Leo");
	const document = await documentIn();
	await n.holding(leo, n.pi, document, async (ref, ctx) => {
		await n.role(n.pi, document, { kind: "person", person: leo.person }, "none");
		await until(
			ref.state,
			(state) => state.kind === "failed" && state.cause.kind === "denied",
			within("Leo denied", ctx),
		);
	});
});
```

- **Who may what** (rule 4): `n.granted(principal, where, thing)`.
- **Who may make one:** `n.things.make` trusts its caller, so hold `Workspace` as that person and call its `makeThing`
  (`test/things/make.test.ts`).
- **Reload** (rule 5): `n.reload()` while the thing is held; with a real edit and an apply, `kindE2E`'s `reload`.
- **What it gives an agent:** `n.giving({ session, workspace }, things, fn)` builds the kind's part from real
  references; run its tools with `runTool`. After a changed right, call it again.
- **Its tools as the model calls them:** a script through `testHarness` (below). Run two calls at once where a tool
  changes part of a thing. A new tool adds its name to `test/agent-tool-names.test.ts`.
- **Query plans** (rule 6): `assertPlans` (`test/things/plans.ts`) checks that each statement reads its table by the
  index named, and sorts nothing. Copy `plugins/markdown-documents/test/plans.test.ts`.
- **Its messages:** `checkCatalog(messages)`.

**The part with an agent.** `testHarness` on a server with the plugin and `TEST_MODEL_PROVIDER`; `harnessBuiltIns(...)`
as `leaveOut` keeps what it needs:

```ts
// docs/recipes/rc-tally/test/harness.test.ts shows the whole file
const h = await testHarness(server, { plugins: [ROOT] }, context);
const script = fauxToolCall("codemode", { code: 'return await tools.acme__tally__tally__make({ name: "Laps" });' });
h.respond([
	fauxAssistantMessage([script], { stopReason: "toolUse" }),
	fauxAssistantMessage([fauxText("Made.")]),
]);
assert.equal((await h.ask("Make a tally.", context)).status, "done");
```

The agent works in `h.workspace`, a real session. `h.results()` and `h.sections()` are what the model received last: its
tool results, its prompt. A thing whose kind shapes the agent (settings, tools) is held a moment after it is made:
`await h.held(thing, until, ctx)`; one the agent acts on (a document) is never held, so use it at once. `h.reload`
brings an applied edit to the worker, `h.restart` starts the next worker on the same store. Close the harness, then the
server. The rest is in its doc comments and in `test/test-harness.test.ts`.

## Hot swap

An apply replaces a plugin's code while the page, the server and the workers run on. The old code must then be
collected. One listener, timer or closure that is left keeps the whole old script, and every apply would add another.
The bar on every host: at most the current code and the code before it are alive. What a plugin does for it:
[plugins.md](plugins.md) §7.

```ts
const report = await hotSwapProbe({ lane: "idle", plugins: [PLUGIN] }, context);
assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
```

The probe copies your plugin, applies it at least twice under an open page, a server and a session's worker, collects
each one's garbage and reports what stayed, with the path that holds it. Between applies it goes where a person goes: a
session with its side views, the start screen, home, every listed app, the Settings; `targets` adds yours. `lane` is
`together` (all plugins per apply), `idle` (the same without going anywhere in between: what never renders again) or
`alone` (one at a time); `remove` takes plugins out at the end. It is a dear full-page test: over all built-in plugins
`together` and `idle` take about a minute of CPU each, `alone` 14.

The built-in plugins' three lanes (`test/hot-swap-*.test.ts`) run in the whole suite, and before landing only for a
change to how plugins load, build and apply (`HOT_SWAP` in `scripts/test-changes.ts`).

## Plugins built against the newest release

`test/released-contracts.test.ts` holds Pi Roam's own contracts to the newest release's: what a plugin built against it
uses still fits ([process.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/process.md), "What plugins
use"). It reads every contract file and entry point, runs each facet's setup to see which versions are served, and asks
TypeScript for the types of registry entries, component props and the values of contexts shared by name. Then it loads the contract files of every release
since 1.12.0, as npm has them, on today's base, and asks for all they declare, as an old plugin does. About 5 seconds,
no server, no page.

- **What the release had** is in `test/released-contracts.json`. The release script writes it in the release commit
  (`npm run contracts:write`), so from then on the test compares with that release. It refuses to be
  written twice for one version: that would take your change for released. A release made on another branch (a hotfix)
  wrote its own: take the file from its tag.
- **What each release served**, on the server, in a worker and on the page, is in the same file (`served`) and stays there
  for good: by the providers its facets set up, so a registry that is only still exported is a break.
- **A release's own package** is fetched from npm once per checkout, into `node_modules/.cache/pi-roam-released`, by
  the code that fetches it for a plugin. After that no test asks the network. A test that needs one calls `haveReleased`
  (`test/released-package.ts`) first; a test of a source that needs npm itself asks a registry of its own
  (`test/plugin-sources/npm-registry.ts`).
- **What passes outside any contract** (stored messages, mentions dragged or copied, kept pane trees, the carry-over file)
  is written by 1.12.0's own code and read by today's, and the other way: `test/released-formats.test.ts`.
- **Contract files only declare:** `test/contract-files-declare.test.ts`. A build leaves out the ones a plugin doesn't use.
- **When it fails** it names the break, where it is and what to do instead: put the released version back, add the next one
  with `evolve`, name the old one in `accepts`. A break Mario agreed to gets a line in the test's `DECIDED`, under the
  release it breaks from, with the reason. A new release starts an empty list.
- **What counts as a break** is in `test/contract-breaks.test.ts`, each rule on a contract of its own.
- **Plugins of a release, unchanged:** `test/plugins-by-release/<release>/<name>/`, each whole as its author published it
  (never edited, formatted or type-checked), put into a server's plugin folder with that release's package in its
  `node_modules`, and applied by `test/plugins-by-release.test.ts`.
- **Which contracts a plugin under test gets:** those of its own `node_modules`, else the running Pi Roam's. With
  `testServer({ writtenFor: true })` it gets those of the Pi Roam it was written for, as on a person's Pi.

## Footguns

**An element in a comparing assertion** takes the machine's memory instead of failing. `assert.equal` and `deepEqual`
print both sides when they fail, and a rendered element reaches the whole page through React: gigabytes a second, past
every limit. `test/assert-operands.test.ts` refuses the plain cases; it can't see an element that comes from a helper.

```tsx
// wrong: fine while it passes; the day it fails it never returns
assert.equal(page.screen.queryByText("Signing in…"), null);
// right: text, a count, or === inside ok
assert.ok(page.screen.queryByText("Signing in…") === null, "no claim to sign in");
assert.equal(document.querySelector("[data-row]")?.textContent, "note 1");
```

**A wrong value inside a wait** fails only at the case's limit. Wait for the thing to happen, then assert its value
outside; wait for the value itself only where others rightly come first.

```tsx
// slow: a wrong pick fails after two minutes
await waitFor(() => assert.deepEqual(picks, ["max"]));
// fast: it fails at once
await waitFor(() => assert.equal(picks.length, 1));
assert.deepEqual(picks, ["max"]);
```

**A sleep, or a limit on a wait,** fails on a loaded machine with nothing wrong (rule 3).

```ts
// wrong
await new Promise((resolve) => setTimeout(resolve, 200));
// right
await until(ref.newest, ({ version }) => version === 2, within("version 2", ctx));
```

**A click without real input** works on a hidden or covered button.

```ts
// wrong
await browser.evaluate(`document.querySelector("[data-pane-close]").click()`);
// right
await browser.click("[data-pane-close]");
```

**The browser does by itself what the case waits to cause.** One of its observers tells within a frame, so "drawn only
once it was told" passes with the rule broken: give the case an observer that never tells (`test/code-colors.test.tsx`).

## Reference code

- A kind: `plugins/markdown-documents/test/server.test.ts` (rights, a reload, garbage), `worker.test.ts` beside it (its
  tools); counted work in `plugins/html-widgets/test/server.test.ts`.
- One facet: `plugins/runner/test/worker.test.ts`.
- An edit and an apply: `plugins/backup/test/e2e.test.ts`.
- Components: `plugins/things/test/make-sheet.component.test.tsx` (held and refused calls, a role changed live),
  `plugins/coding/test/back-stack.component.test.tsx` (the history),
  `plugins/coding/test/session-things.component.test.tsx` (a session with a conversation),
  `plugins/markdown-documents/test/comments.component.test.tsx` (a shared text others edit, calls held and refused).
- Full pages: `plugins/chrome/test/history-moves.test.ts`, `plugins/sessions/test/web.test.ts`.
- A plugin in its own repository: `examples/hello`.

## Where to read next

[performance.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/performance.md) has the benches, the
profiles and the 55 MiB a worker may use. `npm run check` only type-checks the benches; a change about cost runs its
bench against main. The testing code itself is in `src/api/v1/testing.ts` and `src/api/v1/testing/`.
