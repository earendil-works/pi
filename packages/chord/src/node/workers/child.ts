// The worker process's side of the workers component (`@earendil-works/chord/workers/child`): `workerMain`,
// `processLock` with `clearStaleLock` (for an app's own starter of lock holders), and the crossing of errors and
// reports over a worker's control channel (for an app's own runner, so it crosses them as the component does), without
// the server's side, whose worker base bundles with esbuild. A worker entry imports this, so a forked worker never
// loads esbuild.

export {
	type CrossedError,
	type CrossedReport,
	crossed,
	crossedReport,
	type Runs,
	uncrossed,
	uncrossedReport,
} from "./control.ts";
export { clearStaleLock, type ProcessLock, processLock } from "./lock.ts";
export {
	type WorkerMainOptions,
	type WorkerPlugins,
	type WorkerResult,
	type WorkerStart,
	workerMain,
} from "./main.ts";
