// The hot-swap probe plugin's contract (`hotSwapProbe`, `../probe.ts`): a session worker's generation tokens and heap,
// read through the server. Holding it starts the session's worker.

import { method, obj, Session, SessionId, str } from "@earendil-works/p4/v1";
import { hotSwapPlugin } from "./plugin.ts";

/**
 * Session `session`'s worker's heap (the server only): `tokens` collects garbage (a few rounds, a turn apart) and
 * answers the worker's generation tokens as JSON (`TokenState[]`, `../generations.ts`); `snapshot(path)` writes a heap
 * snapshot to `path` and answers it.
 */
export const WorkerHeap = hotSwapPlugin.remote("worker-heap", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { tokens: method(obj({}), str()), snapshot: method(str(), str()) },
});
