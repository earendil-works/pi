# The base

The base is `apps/p4/src/`: what must exist before plugins load, nothing more. Everything else is a plugin, the
built-in ones too: `runner` (how workers run), `control` (`stop`, `apply`, the owner's plugins view), `things`,
`sign-in`, `sessions`, `harness`, `chrome`, `layout`.

**The base, the API (`src/api/v1/`), its registries and runtimes are frozen.** This doc is the stable reference:
how they work, what a plugin may rely on, and where to read when debugging. A change to them, a missing export
included, is a question for Mario first (`process.md`).

## What runs where

```text
pages, clients    reach everything through the server (WebSocket /chord, a sign-in token)
      │
   server         one per Pi, host Server(): its store, HTTP, every server facet, the route to session workers
      │           one IPC link per worker; relays clients' holds and calls
session workers   one process per session, host Session({ id }): its own lock, store and worker facets
```

Beside them: the **supervisor** (restarts a crashed background server, 1 s doubled per crash in a row), the
**`p4` command**, and **code-mode threads** inside a worker.

| `src/` | What |
| --- | --- |
| `bin.ts`, `supervisor.ts` | the command (`start`, `server`, `status`, `stop`, `restart`, `apply`, `list`) |
| `local-socket.ts` | `server.sock`, `supervisor.sock`: each a lock and the command's channel |
| `files.ts` | the data directory (`~/.pi/p4/<name>` or `--dir`), private modes, `openPrivateStore`, `writePrivate` |
| `server.ts`, `worker.ts` | the bootstraps: socket or session lock, store, host, plugins, the route, `ServerRuntime`, `WorkerRuntime` |
| `app.ts` | `P4Principal`, `callerKey`, `API`, `KINDS` (facet kinds and their host packages) |
| `applying.ts`, `apply-records.ts`, `base-code.ts`, `observed-plugins.ts`, `plugin-failures.ts` | the apply path, its record, base-change detection, the plugins view |
| `links.ts`, `route-recovery.ts`, `closing-link.ts`, `current-workers.ts` | open links per sign-in; restarts held against an unsettled start; each session's current worker |
| `install.ts`, `codemode-worker.ts` | checkout or release layout, the worker's entry and V8 flags |
| `api/v1/`, `web/` | the API (below); the page base ([page.md](page.md)): one slot, `PageRoot`, the chrome fills |

**Principals are identity only:** `{ kind: "person", id, name, signIn? }`, `{ kind: "worker", session }`,
`{ kind: "server" }`. Every host keys principals by `callerKey` (`person:<id>`): a person's phone and laptop are one
caller. What someone may do, being the owner included, is data admissions read. The route to workers (`admitRoute`)
lets the server in, never a worker, and a person while their answer on `SessionAgent` (declared by the base, served
by the sessions plugin) is not `null`, followed live.

## The command, its sockets, the data directory

- **Private directory:** every open makes it 0700 (files 0600) and refuses the home directory, a root, another
  user's, a parent others may change, and a path too long for its sockets.
- **`server.sock` is taken first:** it is the lock (a second server on the directory fails) and the channel, one JSON
  request and answer. `{ kind: "status" }` answers `ServerStatus` (pid, workers' pids, port, version, `startedAt`);
  `{ kind: "command", name }` runs that entry of `ServerCommands`. The trust boundary is the OS user: no token
  travels. POSIX only.
- **Taking a socket** renames it into place under Chord's `processLock` guard: two starters after a crash cannot
  both win.
- **`p4 stop`** asks `stop`; past `--wait` (10 s) it kills the server, supervisor and workers still running.
- **Failures:** one nobody awaits goes to `reportError` (stderr; `logs/server.log` for a background server).
  `storage_failed` closes the server, which exits non-zero; the supervisor starts it again.

A command is a plugin's contribution, never the base's (the control plugin's):

```ts
// plugins/control/server.ts
contribute(host, "control.stop", (self) => {
	const runtime = self.registry(ServerRuntime);
	self.contribute(ServerCommands, {
		name: "stop",
		run: async () => {
			runtime.value.stop();
			return "stopping";
		},
	});
});
```

## Session workers and the runner

- **Start:** the route's `resolve` calls `startWorker`, which calls `runner.start` for a `StartedWorker` (`link`,
  `refused`). When the route does not take the link (stopped meanwhile, server closing) it calls `refused()`, and the
  runner stops that worker as a stop, not a crash.
- **The used runner** is the one `WorkerRunners` contribution (the runner plugin's `LocalRunner`) with the
  `WorkerRunnerWraps` composed over it in plugin order. The route, the status's pids (`p4 stop`), the apply's workers
  step and `testServer.workers` all ask it (`ServerRuntime.runner`).
- **`LocalRunner`** forks one process per session (`<data directory>/workers/<id>`), one operation at a time per
  session, and kills a start not ready in 60 s. A crash fails the session until `retry` or an apply; a stop suspends
  it until `retry`.
- **The worker** takes its session's `processLock` before it opens its store, so a successor waits for the previous
  worker's exit. It says `locked`, `ready`, `reloaded` (control messages beside the link's frames on IPC,
  `api/v1/control.ts`). Stopping, it closes its host, then its store, and exits within 3 s.
- **Idle:** the runner's worker facet calls `close` after `idleMs` (5 min; 300 ms under `testServer`) with no
  references, calls, jobs or lingering objects and a `WorkerBusy` sum of 0. `end()` runs the `atEnd` steps, then
  closes; an ending worker takes no reload.
- **The exit counts** once its link closed and the commits its calls queued settled. Runners report each worker's
  plugins through `ServerRuntime.workerReported`.

## Apply and restart

| Changed | What happens |
| --- | --- |
| a plugin's files | **Live reload:** server, running workers (the runner's `reload` step), page. Running calls finish on the old code; tables stay; a plugin whose new code fails keeps its old code. Each apply also finds plugins added to or removed from a root. |
| the base | **Restart needed:** the apply changes nothing of it and names the files. `p4 restart` applies them: workers resume through Durable, pages reload if the page base changed. |
| a base file that won't resolve | **Base not compared**, with why; compared again next apply |
| a release | shipped plugins are installed (never watched), no base is compared: only an upgrade changes them |

**What is base:** what the server's, the workers' and the page's bases read: `src/`, the `/v1*` modules, **every
plugin file they re-export** (each built-in kind's `contract.ts`, the things layer's shared files), and Chord.
`test/bases.test.ts` lists them.

**One apply path:** `ServerRuntime.apply`, behind `p4 apply`, `control.plugins`' `apply()` and `testServer.apply`.
One at a time; a requester's abort counts only before the rollout's first step; recorded in
`server/last-apply.json`. Base files are recorded at the first apply or once the owner holds `control.plugins`.

## The API surface

| Entry point | For | Holds (target-api §2 lists every name) |
| --- | --- | --- |
| `@earendil-works/p4/v1` | every facet; browser-safe | Chord's root, context helpers, `defineFacet`, `Server`, `Session`, `contribute`, `until`, `checkValue`, `withTicks`, `reportError`; the things layer's shared names, every built-in kind and contract |
| `/v1/server` | server facets | Chord's HTTP surface, `ServerRuntime`, `WorkerRunners`, `WorkerRunnerWraps`, `LinkOpened`, `ServerCommands`, `SessionAgent`, control messages, `processLock`, token helpers, `thingServer` and the things layer's server objects |
| `/v1/worker` | worker facets | `WorkerRuntime`, `WorkerBusy`, Durable's and pi-ai's worker surface, the harness's parts, `chord`, `admitByAgent` |
| `/v1/web` | web facets | Chord's React bindings, `PageRoot`, `PageConnection`, component tokens, the route, icons, the things page side, chrome and layout |
| `/v1/testing` | a plugin's `test/` | `testPlugin`, `testServer`, `workerScripts`, `openPage`, `Browser`, `testModelProvider` |

- **Imports:** a plugin imports p4 only through these and its kind's host packages (`KINDS`); never Chord, another
  plugin's path or `import()`. Each process hands in its own instances (`SERVER_MODULES` in `server.ts`,
  `WORKER_MODULES` in `worker.ts`).
- **Pinned:** `test/entry-points.test.ts` pins every runtime name, `test/bases.test.ts` each base's files,
  `test/api.test.ts` the module graphs (`/v1` holds no Node module; no worker reaches `/v1/server`). A change Mario approves moves them with `reference/target-api.md` §2, and a
  new `ServerRuntime` field is built in every place one is made (`src/server.ts`, `src/api/v1/testing.ts`,
  `test/topology.ts`, `plugins/sign-in/test/support.ts`).
- **Not exported:** `withoutAbortSignal`, `pluginFile`; no `terminal` facet kind.

## The test harness

Plugins test with `/v1/testing`: `testPlugin` (one facet beside the base's facet, whose `ServerRuntime` doesn't
listen, start workers or apply) and `testServer` (the real server, workers as processes); see
[testing.md](testing.md). The base's own tests in `test/` add:

| Tool | For |
| --- | --- |
| `test/topology.ts` | server and workers as hosts in one process with the real `serverCoreFacet`, `admitRoute`, `workerCoreFacet`; `client`, `reload`, `count`. No fork, IPC or apply |
| `test/command.test.ts` | `p4` as processes on a temporary home: crashes, stale sockets, hung servers |
| `npm run release:p4:local -- --out /tmp/p4-release --force` (repository root) | the installed package, a third-party plugin on the installed API |
| `test/apply.test.ts` with `copyApp` (`test/copied.ts`) | a copy of p4 as `p4 server`, its base files edited, applied |

Helpers: `test/support.ts` (`PROBE`, `AGENTS_PROBE` with `letIn` and `WITHOUT_SESSIONS`, `ANN`, `launch`,
`childrenOf`), `test/until.ts` (`within`, `eventually`, `collected`), `test/mutate.ts` (the mutation check).

Test what a plugin contributes to the base at the lowest tier that runs it: a command from its registry, as
`plugins/sign-in/test/owner.test.ts` does
(`(await t.host.registry(ServerCommands, ctx)).value.get("owner-link")!.run(ctx)`); a wrap with `workerScripts`
(`plugins/runner/test/runner.test.ts`).

## Rules

1. **Build on the base's registries from a plugin:** an owner's command is a `ServerCommands` entry (the owner's OS
   user only; a JSON answer), a hook on links a `LinkOpened` entry returning its disposer, work that keeps a worker
   alive a `WorkerBusy` count, what a worker's end owes an `atEnd` step (check `ending` first; register before
   acquiring what it closes).
2. **One runner; wraps change how workers run.** A wrap running sessions elsewhere answers `pids()` and `state()` for
   its own plus `inner`'s, reports through `workerReported`, and keeps its state in its contributing object.
3. **A file `/v1` re-exports is base** (every built-in kind's `contract.ts`): editing it answers "restart needed",
   and a name new in `/v1/web` reaches pages only after a restart.
4. **A worker facet imports `/v1` and `/v1/worker` only;** a server facet `/v1` and `/v1/server`.
5. **Check values from outside at your own trust boundary** with `checkValue`, never typed values.

## Latency and cost

- **The store is synchronous SQLite:** a query blocks its process's event loop.
- **Worker memory: 55 MiB budget** (testing.md): the V8 flags in `install.ts`, no server modules, one image
  processor collected after each burst.
- **Lazy:** the page base builds at the first page request or apply, base records at the first apply. A server
  nobody applies on pays nothing for them.
- **A worker start** is a fork, a lock, a store and plugin evaluation; the compile cache is flushed, so the next
  starts warm. Importing `/v1/server` costs 350 to 500 ms: the runner's stand-in worker imports `api/v1/control.ts`.
- **The composed runner** is recomposed only when the runner or a wrap changes.

## Footguns

**A worker facet importing `/v1/server`** pulls Chord's HTTP stack into every worker.

```ts
// wrong: plugins/x/worker.ts
import { hashToken } from "@earendil-works/p4/v1/server";
// right: /v1 and /v1/worker only; the server does it behind a contract
```

**A second runner** is a conflict, never used. And spreading a class instance drops its methods:

```ts
// wrong
self.contribute(WorkerRunners, countingRunner);
self.contribute(WorkerRunnerWraps, (inner) => ({ ...inner, start: counted(inner.start) })); // LocalRunner is a class
// right: delegate every member
self.contribute(WorkerRunnerWraps, (inner): WorkerRunner => ({
	start: (address, ctx) => {
		starts.count += 1;
		return inner.start(address, ctx);
	},
	stop: (id) => inner.stop(id),
	retry: (id) => inner.retry(id),
	remove: (id, ctx) => inner.remove(id, ctx),
	stored: (ctx) => inner.stored(ctx),
	state: () => inner.state(),
	pids: () => inner.pids(),
	reload: (ctx) => inner.reload(ctx),
}));
```

**A closure that outlives its call keeps its scope:** V8 keeps one context per scope, so every open link kept its
request (headers, cookie).

```ts
// wrong: inside linkOpened(table, request, close)
return () => { for (const { plugin, end } of ends) isolated(plugin, end); };
// right: made in a function of its own, given only what it needs (src/server.ts)
return ends.length === 0 ? undefined : disposerOf(ends);
```

**Revoking a device with `host.revoke`** ends shared objects on every device. Delete the sign-in's row, then
`runtime.value.closeLinks(signIn)`.

**A persisted state with a random `initial`:** initial values are never stored, so every start made a new key and
signed every browser out. Use an empty initial value and write a generated one once; a restart test pins it.

**Holding right after an apply that reloads the runner plugin:** the next runner comes only after the old one closed.

```ts
await t.apply(ctx);
await until(await t.host.registry(WorkerRunners, ctx), (runner) => runner !== undefined, ctx);
```

**Linux-only facts:** Android lacks `/proc/<pid>/task/<pid>/children` and forbids hard links. A process says its
state over IPC or a marker file; a private file is written with `writePrivate` (temporary, synced, renamed).

## Reference code

At origin/main, under `apps/p4/`:

- `src/server.ts:549-573` `serverCoreFacet`: serving registries: one value, first wins with a reported conflict, a
  list in plugin order, keyed by name.
- `src/server.ts:575-610` `linkOpened`, `disposerOf`, `isolated`: each plugin's hook on its own; a disposer that
  keeps no request.
- `src/server.ts:619-626` `admitRoute`; `src/api/v1/admit-by-agent.ts:25-49` `admitByAgent`: live admission over
  `SessionAgent`.
- `src/server.ts:432-458` `usedRunner` (recomposed only on an identity change; `next` waits with `until`);
  `:484-494` `closeAll` (last first, each runs, one `AggregateError`).
- `src/worker.ts:185-213` `workerEnding` (latch, `allSettled`, then `close`); `:228-233` `workerCoreFacet`.
- `src/current-workers.ts`; `src/followed-value.ts` (a `self.follow` source); `src/app.ts:13-17`, `:75-84`.
- `src/api/v1/index.ts:192-201` `contribute`, `:209-230` `until`.
- Contracts to cite per field: `src/api/v1/server.ts:148-218` (`ServerRuntime`), `:280-368` (runner, wraps),
  `:400-414` (tokens); `src/api/v1/worker.ts:132-185`; `src/api/v1/session-agent.ts`, `check-value.ts`,
  `chord-scope.ts`.
- The server's start: `src/server.ts:276-300` (the route), `:324-348` (`ServerRuntime`), `:349-360` (core facets).
- Tests: `test/until.ts`; `src/api/v1/testing.ts:86-138` (`testPlugin`), `:328-444` (`testServer`).

## Don't copy

- `src/api/v1/testing.ts:167-230` and `test/topology.ts:145-194` build the runtime values `src/server.ts` and
  `src/worker.ts` build: the same lines three times.
- `test/topology.ts:47`: a fixed `readyTimeout` (5000), a deadline against the no-deadline rule.
- `src/route-recovery.ts:28-35`: five booleans where a tagged state belongs.
- `src/server.ts` `startServer` (230 lines): a map of the start, not a model of function size.
- `src/api/v1/providers.ts`: the one sanctioned dynamic import (memory, measured). `with-ticks.ts`: use it, don't copy
  its types.
- D-numbers in comments (`src/install.ts`, `bin.ts`, `local-socket.ts`): never add one; write the reason.

## Planned

- `reportError` records on telemetry with [ERNDL-715 Telemetry](https://linear.app/earendil/issue/ERNDL-715).
- A `terminal` facet kind and the machine's terminal host: [ERNDL-1263 Terminals](https://linear.app/earendil/issue/ERNDL-1263)
  (planned; target-api §19).
- Windows, where the sockets would be named pipes any local user reaches: [ERNDL-1059 Platform hardening of the command
  channel: Windows named pipes, the takeover guard](https://linear.app/earendil/issue/ERNDL-1059).
- The server waking sleeping workers: [ERNDL-1414 The waker: sleeping workers stop, the server wakes
  them](https://linear.app/earendil/issue/ERNDL-1414) (planned; target-api §9, "Keeping a session's work going").

## Where to read next

| To understand or debug | Read |
| --- | --- |
| a server process value | `src/api/v1/server.ts` (`ServerRuntime`), `src/server.ts` (`startServer`) |
| a worker process value | `src/api/v1/worker.ts` (`WorkerRuntime`), `src/worker.ts` (`open`, `workerEnding`) |
| a command | `src/bin.ts` (usage, `status`), `src/local-socket.ts` (`ServerStatus`), `plugins/control/server.ts` |
| how workers run | `plugins/runner/{local-runner,worker-process,server,worker}.ts`; `src/server.ts` (`usedRunner`, `startWorker`) |
| apply, restart needed | `src/applying.ts`, `src/base-code.ts`, `test/apply.test.ts`, `test/bases.test.ts` |
| links and sign-ins at the route | `src/links.ts`, `src/route-recovery.ts`, `plugins/sign-in/sign-ins.ts` |
| an API name | `reference/target-api.md` §2, `test/entry-points.test.ts`, `test/api.test.ts` |
| release, worker flags | `src/install.ts`, `test/release/release.test.ts` |
| the harness | `src/api/v1/testing.ts`, `test/{topology,support,until,copied,mutate}.ts` |
| the page base | [page.md](page.md); `src/web/page.tsx`; `src/api/v1/{route,page-history,sheet,popup,viewport,held}.ts` |
| Chord's routes, workers, reload | Chord `docs/design.md` §23 and §21, `docs/http-workers/book.md` |
