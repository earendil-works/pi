// The harness bench's contract (`bench/harness.ts`): a session's worker running the harness with a login whose
// provider is pi-ai's real Anthropic provider pointed at the bench's HTTPS stub, driven by the bench's commands.

import { method, num, obj, remote, Session, str } from "@earendil-works/p4/v1";

/** The bench on a session's worker. */
export const HBench = remote("hbench.bench", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	state: { pid: num() },
	methods: {
		/** Resolves once the harness resumed the session's work (its scheduling runs). */
		resumed: method(obj({})),
		/** Submits `text` to the main conversation and answers the settled submission's status. */
		turn: method(str(), str()),
	},
});
