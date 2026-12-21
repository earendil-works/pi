// The hot-swap probe plugin's contract (`hotSwapProbe`, `../probe.ts`): a session worker's generation tokens and heap,
// read through the server. Holding it starts the session's worker.

import { arr, bool, int, method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { hotSwapPlugin } from "./plugin.ts";

/** A generation token's state, as `../generations.ts` `TokenState` reads it. */
const TokenStateSchema = obj({
	run: str(),
	plugin: str(),
	kind: str<"server" | "worker" | "web">(),
	gen: int(),
	alive: bool(),
});

/**
 * Session `session`'s worker's heap (the server only): `tokens` collects garbage (a few rounds, a turn apart) and
 * answers the worker's generation tokens; `peek` answers them as they are; `snapshot(path)` writes a heap snapshot to
 * `path` and answers it.
 */
export const WorkerHeap = hotSwapPlugin.remote("worker-heap", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { pid: int() },
	methods: {
		tokens: method(undefined, arr(TokenStateSchema)),
		peek: method(undefined, arr(TokenStateSchema)),
		snapshot: method(str(), str()),
	},
});
