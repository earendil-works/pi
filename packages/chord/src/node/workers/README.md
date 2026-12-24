# workers

What an app's own worker runner takes from Chord (`@earendil-works/chord/workers`; design §23, "Workers"). How worker
processes are forked, kept alive, restarted and shipped plugins is the app's: Chord runs none. The entry point loads no
esbuild, so a worker entry may import it. Node-only.

```ts
// The worker's side: one live process per address, before it opens its store.
const lock = await processLock(`acme:${dataDir}:${address.key}`, ctx);
// Over the app's control channel:
channel.send({ kind: "reloaded", report: crossedReport(report), runs: runtime.runs(host) });
// The server's side, at a rollout step:
if (!runsAll(worker.runs, scripts)) channel.send({ kind: "reload", scripts });
```

- **Process locks** (`lock.ts`): `processLock(name, ctx)` holds an abstract socket on Linux, a named pipe on Windows, a
  flock on a directory on macOS and the BSDs, freed by the kernel when its holder exits; a waiter is told by its
  connection's close, without polling. `processLockState(name, ctx)` reads a lock without taking it.
- **Crossing** (`crossed.ts`): `crossed`, `uncrossed`, `crossedReport` and `uncrossedReport` carry an error's message,
  code and reason, never its stack or cause, and never throw, whatever plugin code threw.
- **What a worker runs** (`runs.ts`): `runsAll(runs, scripts)` for a worker that said what it runs
  (`PluginRuntime.runs`); `sameStart(startSetOf(started), scripts)` for one still starting, so no rollout waits for its
  first word. A plugin counts by its script's digest and its plugin directory, a failed build by identity.

Example: `test/examples/80-process-locks.ts` (a lock's state; a killed holder's lock free at once). Tests:
`test/node/workers/`.
