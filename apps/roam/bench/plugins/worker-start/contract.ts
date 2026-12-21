// The runner bench's worker object (`bench/runner.ts`): one per session worker, its state the version of the worker
// plugin's script it runs (`version.ts`), so the bench sees a rollout reach every worker.

import { Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { workerStartPlugin } from "./plugin.ts";

/** The bench's object on session `session`'s worker. */
export const BenchWorker = workerStartPlugin.remote("worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { version: str() },
});
