// A test plugin without a page of its own, for page tests of the chrome's own pages (the transcript probe's page root
// would take the page over): a session worker's object that appends a finished answer, a run's step (a message with a
// tool call, before the tool runs), a finished tool call, or an input by an author, to a conversation (the root unless
// told), starts or ends a run of a conversation, makes a branch for a test to make main (or name a subagent), or a script's call of the
// agents' `open` step by step (its run, its end, the script settled), as Durable writes them (its entries, and its live
// slots in `pi.live`), or a script's call whose streamed output goes as it ends, or that waits.

import {
	allow,
	arr,
	bool,
	constant,
	int,
	method,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ExpandedMention, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { transcriptAnswerPlugin } from "./plugin.ts";

/** The answer writer on a session's worker (anyone may hold it: a test's). */
export const TranscriptAnswer = transcriptAnswerPlugin.remote("writer", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/**
		 * Appends a finished answer of `text` (none when empty, its `thinking` before it) to `conversation` (Durable's root without), written at `at` (now
		 * without).
		 */
		answer: method(
			obj({ text: str(), thinking: opt(str()), at: opt(int({ min: 0 })), conversation: opt(ConversationKey) }),
		),
		/**
		 * Makes a new top-level conversation (a branch of the session's tree) and answers its key: the test makes it
		 * main with the agent thing's `setMain`, as a switch of the tree will.
		 */
		branch: method(obj({}), ConversationKey),
		/**
		 * Appends an input saying `text` by `author` to `conversation` (Durable's root without), as the harness places
		 * one: a subagent's report, an agent's message of the session, or a message with `mentions` (each with its
		 * expansion, as the harness places a send's); written at `at` (now without).
		 */
		input: method(
			obj({
				text: str(),
				author: InputAuthor,
				conversation: opt(ConversationKey),
				mentions: opt(arr(ExpandedMention)),
				at: opt(int({ min: 0 })),
			}),
		),
		/**
		 * Starts (`running`) or ends a run of `conversation` as Durable's live state has one: the worker reports the
		 * conversation busy (after `turns` rounds, one unless given), then idle.
		 */
		run: method(obj({ conversation: ConversationKey, running: bool(), turns: opt(int({ min: 0 })) })),
		/** Leaves a failure on `conversation` as Durable does: its `reason` (a model error unless given) and its text, if any. */
		failed: method(obj({ conversation: ConversationKey, reason: opt(str()), detail: opt(str()) })),
		/**
		 * Appends a run's step to the main conversation: a message saying `text` with a call of tool `tool`, in a commit
		 * of its own, as a run commits it before the tool runs (no result follows).
		 */
		step: method(obj({ text: str(), tool: str() })),
		/**
		 * Appends a call of tool `tool` with the argument `what` (and `path`, if given), or with `args` (an object's JSON)
		 * instead, and its result `result` (no text part when empty; failed with `isError`, with `details`, a value's
		 * JSON, when given), to the main conversation; with `image`, a PNG's base64 after the text; with `diagnostics`
		 * (Durable's list, as JSON), their rendered block after both, as Durable's `appendToolResult` writes it; with
		 * `durationMs`, the time the call took.
		 */
		call: method(
			obj({
				tool: str(),
				what: str(),
				result: str(),
				path: opt(str()),
				args: opt(str()),
				isError: opt(bool()),
				details: opt(str()),
				image: opt(str()),
				diagnostics: opt(str()),
				durationMs: opt(int({ min: 0 })),
			}),
		),
		/**
		 * A script (call `call`) calling `open` on each of `things` for `to`, as Durable writes it, one `step` at a time:
		 * `start`, `to`'s input, the script's call and its running slot with its calls running; `quick`, the same with its
		 * calls already ended (they took milliseconds: the page never saw them run); `end`, its calls' details and
		 * summaries; `settle`, the script's result listing the calls, the slots gone.
		 */
		shown: method(
			obj({
				call: str(),
				things: arr(str()),
				to: InputAuthor,
				step: oneOf("start", "quick", "end", "settle"),
			}),
		),
		/**
		 * A script (call `call`) calling `tool` with `args` (an object's JSON), as Durable writes it: `start`, the
		 * script's call and its running slot with its call running, its output streamed so far ("streamed bytes");
		 * `wait`, the same with its call waiting (a hook parked it), no output yet; `end`, its call over (its slot's
		 * output dropped, as Durable's `finishSlot` does) while the script still runs.
		 */
		nested: method(obj({ call: str(), tool: str(), args: str(), step: oneOf("start", "wait", "end") })),
	},
});

/** Everyone is let in: a test's writer. */
export const ADMIT = { admit: () => constant(allow({})) };
