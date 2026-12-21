// The code-mode bench's contract (`bench/codemode.ts`): a session's worker running the harness with code mode and a
// faux model that runs the scripts the bench sends, driven by the bench's commands.

import { method, num, obj, oneOf, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { cmbenchPlugin } from "./plugin.ts";

/** The bench on a session's worker. */
export const CmBench = cmbenchPlugin.remote("bench", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { pid: num() },
	methods: {
		/** Resolves once the harness resumed the session's work (its scheduling runs). */
		resumed: method(obj({})),
		/**
		 * Runs `code` as a script in the main conversation until settled; fails unless it answered and the script
		 * completed with `value` as its whole output.
		 */
		script: method(obj({ code: str(), value: str() })),
		/**
		 * The worker's first script (its thread, its VM, the wasm compiled), which calls a tool: from the submit until that
		 * call, and until settled, ms.
		 */
		first: method(obj({}), obj({ call: num(), settled: num() })),
		/**
		 * Starts `count` scripts at once, each in a conversation of its own (the main one first), all computing
		 * (`spin`) or all waiting on a parked nested call (`wait`); resolves once each is under way.
		 */
		start: method(obj({ count: num(), kind: oneOf("spin", "wait") })),
		/** Ends what `start` started: Stop on each of its conversations; resolves once all are idle. */
		stop: method(obj({})),
		/** Asks another conversation for a plain answer (no script); answers how long it took, ms; fails unless answered. */
		ping: method(obj({}), num()),
	},
});
