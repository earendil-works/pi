// The control messages between the server and a session worker, beside the link's frames on one IPC channel.
// `{ piRoam: message }` in V8 serialization, so a `Map` crosses as it is; the IPC link takes only its frames. Reports,
// errors and what a worker runs follow Chord's workers (`sameStart`, `runsAll`).

import type { PluginScript } from "@earendil-works/chord/plugins/runtime";
import type { CrossedError, CrossedReport, Runs } from "@earendil-works/chord/workers/child";
import type { PluginName, SessionId } from "./ids.ts";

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
			/** Where the facets' compiled code is kept (Chord's `CodeCache`), the server's own too. */
			readonly codeCache: string;
			readonly scripts: readonly PluginScript[];
			/** The plugins excluded on purpose (`ServerRuntime.excluded`): what its reporter drops reports about. */
			readonly excluded: readonly PluginName[];
			/** The server's contracts a session needs (`ServerRuntime.worker`): a worker with others is `outdated`. */
			readonly contracts?: string;
	  }
	| { readonly kind: "reload"; readonly scripts: readonly PluginScript[] }
	/** The plugins excluded on purpose, changed since the worker was last told: its reporter's filter, no reload. */
	| { readonly kind: "excluded"; readonly names: readonly PluginName[] }
	| { readonly kind: "shutdown" };

/**
 * What a worker sends the server: `outdated` first and alone when the code on disk no longer speaks with the running
 * server (it exits; only the server's restart helps); `locked` once it holds its session's lock (a previous worker of
 * the session exited);
 * `ready`, `reloaded` and `reload_failed` with what it runs then (`PluginRuntime.runs`) and its report or error crossed
 * as Chord's workers cross them; `ending`: the answer to a reload while it ends (it takes none: its session's next
 * worker runs the new code); `closed`: it stops itself (it was idle for its idle time) and exits now, 0 once its host
 * and store closed (a clean exit).
 */
export type FromWorker =
	| { readonly kind: "outdated" }
	| { readonly kind: "locked" }
	| { readonly kind: "ready"; readonly report: CrossedReport; readonly runs: Runs }
	| { readonly kind: "reloaded"; readonly report: CrossedReport; readonly runs: Runs }
	| { readonly kind: "reload_failed"; readonly error: CrossedError; readonly runs: Runs }
	| { readonly kind: "ending" }
	| { readonly kind: "closed" };

/** A control message in its envelope, as it goes over the IPC channel. */
export function workerMessage(message: ToWorker | FromWorker): { readonly piRoam: ToWorker | FromWorker } {
	return { piRoam: message };
}

/** The control message in an IPC message, or `undefined` for a link frame. Both ends are Pi Roam's own processes. */
export function workerControl<M extends ToWorker | FromWorker>(message: unknown): M | undefined {
	return typeof message === "object" && message !== null && "piRoam" in message
		? (message as { piRoam: M }).piRoam
		: undefined;
}
