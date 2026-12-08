// A test plugin without a page of its own, for page tests of the chrome's own pages (the transcript probe's page root
// would take the page over): a session worker's object that appends a finished answer, or a finished tool call, to the
// main conversation.

import { allow, constant, int, method, obj, opt, Session, SessionId, str } from "@earendil-works/p4/v1";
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
		 * Appends a call of tool `tool` with the argument `what` (and `path`, if given), and its result `result`, to the
		 * main conversation.
		 */
		call: method(obj({ tool: str(), what: str(), result: str(), path: opt(str()) })),
	},
});

/** Everyone is let in: a test's writer. */
export const ADMIT = { admit: () => constant(allow({})) };
