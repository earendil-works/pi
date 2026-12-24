// What an app's own worker runner takes from Chord (`@earendil-works/chord/workers`): `processLock` with
// `processLockState` (a lock's state, read without taking it), the crossing of errors and reload reports over a
// worker's control channel (`crossed`, `crossedReport` and back), and the comparison of what a worker runs with a
// rollout's set (`sameStart`, `runsAll`). It never loads esbuild, so a worker entry may import it. Node-only.

export {
	type CrossedError,
	type CrossedReport,
	crossed,
	crossedReport,
	uncrossed,
	uncrossedReport,
} from "./crossed.ts";
export { type ProcessLock, type ProcessLockState, processLock, processLockState } from "./lock.ts";
export { type Runs, runsAll, type StartSet, sameStart, startSetOf } from "./runs.ts";
