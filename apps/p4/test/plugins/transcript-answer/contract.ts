// A test plugin without a page of its own, for page tests of the chrome's own pages (the transcript probe's page root
// would take the page over): a session worker's object that appends a finished answer, a run's step (a message with a
// tool call, before the tool runs), or a finished tool call, to the main conversation, or a script's call of the
// agents' `open` step by step (its run, its end, the script settled), as Durable writes them (its entries, and its live
// slots in `pi.live`).

import {
	allow,
	constant,
	InputAuthor,
	int,
	method,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	str,
} from "@earendil-works/p4/v1";
import { transcriptAnswerPlugin } from "./plugin.ts";

/** The answer writer on a session's worker (anyone may hold it: a test's). */
export const TranscriptAnswer = transcriptAnswerPlugin.remote("writer", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Appends a finished answer of `text` to the main conversation, written at `at` (now without). */
		answer: method(obj({ text: str(), at: opt(int({ min: 0 })) })),
		/**
		 * Appends a run's step to the main conversation: a message saying `text` with a call of tool `tool`, in a commit
		 * of its own, as a run commits it before the tool runs (no result follows).
		 */
		step: method(obj({ text: str(), tool: str() })),
		/**
		 * Appends a call of tool `tool` with the argument `what` (and `path`, if given), and its result `result`, to the
		 * main conversation.
		 */
		call: method(obj({ tool: str(), what: str(), result: str(), path: opt(str()) })),
		/**
		 * A script (call `call`) calling `open` on `thing` for `to`, as Durable writes it, one `step` at a time: `start`,
		 * `to`'s input, the script's call and its running slot with the nested call running; `end`, the nested call's
		 * details and summary; `settle`, the script's result listing the call, the slots gone.
		 */
		shown: method(
			obj({
				call: str(),
				thing: str(),
				workspace: str(),
				to: InputAuthor,
				step: oneOf("start", "end", "settle"),
			}),
		),
	},
});

/** Everyone is let in: a test's writer. */
export const ADMIT = { admit: () => constant(allow({})) };
