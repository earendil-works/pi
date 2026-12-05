// The runner bench's worker object (`bench/runner.ts`): one per session worker, its state the version of the worker
// plugin's script it runs (`version.ts`), so the bench sees a rollout reach every worker.

import { remote, Session, SessionId, str } from "@earendil-works/p4/v1";

/** The bench's object on session `session`'s worker. */
export const BenchWorker = remote("bench.worker", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { version: str() },
});
