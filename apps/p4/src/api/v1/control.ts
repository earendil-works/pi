// The control messages between the server and a session worker: messages beside the link's frames on one IPC channel
// (`{ p4: message }`, V8 serialization, so a `Map` crosses as it is; the IPC link takes only its frames). The base's
// worker speaks them, a runner sends them; reports and errors cross as Chord's workers cross them, and a runner decides
// what a worker runs as Chord's workers decide it (`sameStart`, `runsAll`).

import type { PluginScript } from "@earendil-works/chord/plugins/runtime";
import type { CrossedError, CrossedReport, Runs } from "@earendil-works/chord/workers/child";
import type { SessionId } from "./ids.ts";

export {
	type CrossedError,
	type CrossedReport,
	crossed,
	crossedReport,
	type Runs,
	runsAll,
	type StartSet,
	sameStart,
	startSetOf,
	uncrossed,
	uncrossedReport,
} from "@earendil-works/chord/workers/child";

/** What the server sends a worker. */
export type ToWorker =
	| {
			readonly kind: "start";
			readonly session: SessionId;
			/** The worker's private directory: its store lives in it. */
			readonly dir: string;
			/** The name of the session's lock (Chord's `processLock`): the worker takes it before it opens its store. */
			readonly lock: string;
			/** How long it idles before it stops itself. */
			readonly idleMs: number;
			readonly scripts: readonly PluginScript[];
	  }
	| { readonly kind: "reload"; readonly scripts: readonly PluginScript[] }
	| { readonly kind: "shutdown" };

/**
 * What a worker sends the server: `locked` once it holds its session's lock (a previous worker of the session exited);
 * `ready`, `reloaded` and `reload_failed` with what it runs then (`PluginRuntime.runs`) and its report or error crossed
 * as Chord's workers cross them; `ending`: the answer to a reload while it ends (it takes none: its session's next
 * worker runs the new code); `closed`: it stops itself (it was idle for its idle time) and exits now, 0 once its host
 * and store closed (a clean exit).
 */
export type FromWorker =
	| { readonly kind: "locked" }
	| { readonly kind: "ready"; readonly report: CrossedReport; readonly runs: Runs }
	| { readonly kind: "reloaded"; readonly report: CrossedReport; readonly runs: Runs }
	| { readonly kind: "reload_failed"; readonly error: CrossedError; readonly runs: Runs }
	| { readonly kind: "ending" }
	| { readonly kind: "closed" };

/** A control message in its envelope, as it goes over the IPC channel. */
export function workerMessage(message: ToWorker | FromWorker): { readonly p4: ToWorker | FromWorker } {
	return { p4: message };
}

/** The control message in an IPC message, or `undefined` for a link frame. Both ends are p4's own processes. */
export function workerControl<M extends ToWorker | FromWorker>(message: unknown): M | undefined {
	return typeof message === "object" && message !== null && "p4" in message ? (message as { p4: M }).p4 : undefined;
}
