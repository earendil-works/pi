// The worker process's side of the workers component (`@earendil-works/chord/workers/child`): `workerMain`,
// `processLock` with `processLockState` (a lock's state, read without taking it), and for an app's own runner the
// crossing of errors and reports over a worker's control channel and the comparison of what a worker runs with a
// rollout's set (`sameStart`, `runsAll`), so it crosses and decides as the component does; without the server's side,
// whose worker base bundles with esbuild. A worker entry imports this, so a forked worker never loads esbuild.

export {
	type CrossedError,
	type CrossedReport,
	crossed,
	crossedReport,
	type Runs,
	uncrossed,
	uncrossedReport,
} from "./control.ts";
export { type ProcessLock, type ProcessLockState, processLock, processLockState } from "./lock.ts";
export {
	type WorkerMainOptions,
	type WorkerPlugins,
	type WorkerResult,
	type WorkerStart,
	workerMain,
} from "./main.ts";
export { runsAll, type StartSet, sameStart, startSetOf } from "./runs.ts";
