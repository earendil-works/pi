// A session's conversations on page stand-ins (gap R of ERNDL-1768): `AgentConversation` served on the session's
// stand-in worker host (`StandIn.session`), its view Durable's own, followed as the sessions plugin's worker follows it
// (`plugins/sessions/agent-conversation.ts`, `Followed`: Durable's `observeConversation`, attached at a conversation's
// first hold, `null` for a key that is no conversation of the session) from a Durable harness in memory that the test
// writes into as the browser tests' writers do (`test/plugins/transcript-answer/writes.ts`: an answer, a step, a call,
// an input, a run, a script's `open`; `test/plugins/transcript-probe/writes.ts`: a fixture of entries, a streaming
// answer, a run going on, messages by their senders, a follow-up queued, a compaction, a stop, a failure, the probe's
// entry kind, calls, slots and scripts), so the transcript, the steps view and the composer draw real conversations. The
// view is Durable's as it is, not the sessions plugin's (`image-references.ts`): image references are not mapped here,
// and a case about images stays in the browser. The reader's ticks are the case's; every call (`entries`, `image`,
// `submit`, `withdraw`, `abort`, and the composer's mentions' `check`, `Mentions`) is recorded and answered by the
// case's `answers` (so pages before Durable's window are the case's). Built-in plugins' tests only.

import { allow, type Context, constant, type SessionId, type TickName } from "@earendil-works/p4/v1";
import { conversationId } from "@earendil-works/p4/v1/harness";
import { Mentions } from "@earendil-works/p4/v1/mentions";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import type { StandIn } from "@earendil-works/p4/v1/testing/page";
import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { type AnswerWrites, answerWrites } from "./plugins/transcript-answer/writes.ts";
import { type ProbeWrites, probeClock, probeWrites } from "./plugins/transcript-probe/writes.ts";

/** `Mentions`' tick for a reader with Send, and none for one without. */
const SEND: "send"[] = ["send"];
const NO_SEND: "send"[] = [];

/** A session's conversations on page stand-ins (see the file's head). */
export type ConversationStandIn = {
	/** What the page's `serve` takes: `AgentConversation` on the session's worker host. */
	readonly standIn: StandIn;
	/** The writes into the session's conversations, as the browser tests' answer writer makes them. */
	readonly writes: AnswerWrites;
	/**
	 * The writes into the main conversation as the browser tests' probe makes them (all but its model's `letAnswer`: no
	 * model answers here). A follow-up `queue`s while a run goes on (`busy`): on an idle conversation Durable starts a
	 * run, which fails at once here, with no model.
	 */
	readonly probe: ProbeWrites;
	/**
	 * Durable's harness the conversations live in, for a test of the stand-in itself (a commit held open, Durable's own
	 * observation to compare with); a page's case writes through `writes` or `probe`.
	 */
	readonly harness: Harness;
	/** Closes the harness (its observations end with it): a case's teardown, after its page closed. */
	close(context: Context): Promise<void>;
};

/** The ticks a reader may have on a conversation. */
export type ConversationTick = TickName<typeof AgentConversation>;

/**
 * Session `session`'s conversations in a Durable harness in memory (its root conversation made: the main one,
 * `ROOT_CONVERSATION`), served to a reader with `ticks` (by default Read, Send and Stop).
 */
export async function conversationStandIn(
	session: SessionId,
	context: Context,
	ticks: readonly ConversationTick[] = ["read", "send", "stop"],
): Promise<ConversationStandIn> {
	const harness = await Harness.open(
		new MemoryStorage(),
		{ models: createModels(), registry: createRegistry() },
		context,
	);
	await harness.root(context);
	const standIn: StandIn = {
		session,
		serve: (host, calls) => {
			// The composer's check of its mentions on the session's worker, answered by the case.
			host.serve(
				Mentions,
				(params) => ({
					check: (args, ctx) => calls.answer({ contract: Mentions.name, params, method: "check", args }, ctx),
				}),
				{ admit: () => constant(allow({ granted: ticks.includes("send") ? SEND : NO_SEND })) },
			);
			host.serve(
				AgentConversation,
				(params, _principal, _admitted, self) => {
					const id = conversationId(params.conversation);
					// One follow per conversation, however many hold it (Chord's one object per params), attached at its first
					// hold as the worker's is.
					const view = self.follow(async (observer, ctx) => {
						if ((await harness.conversation(id, ctx)) === undefined) return { value: null, detach: () => {} };
						return harness.observeConversation(id, observer, ctx);
					});
					const answer = (method: string) => (args: unknown, ctx: Context) =>
						calls.answer({ contract: AgentConversation.name, params, method, args }, ctx);
					return {
						view: () => view,
						entries: answer("entries"),
						image: answer("image"),
						submit: answer("submit"),
						withdraw: answer("withdraw"),
						returns: answer("returns"),
						take: answer("take"),
						abort: (ctx: Context) =>
							calls.answer({ contract: AgentConversation.name, params, method: "abort", args: undefined }, ctx),
					};
				},
				{ admit: () => constant(allow({ granted: [...ticks] })) },
			);
		},
	};
	return {
		standIn,
		writes: answerWrites(async () => harness),
		probe: probeWrites(async () => harness, probeClock()),
		harness,
		close: (ctx) => harness.close(ctx),
	};
}
