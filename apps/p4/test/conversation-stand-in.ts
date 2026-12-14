// A session's conversations on page stand-ins (gap R of ERNDL-1768): `AgentConversation` served on the session's
// stand-in worker host (`StandIn.session`), its view Durable's own, from a Durable harness in memory that the test writes
// into as the browser tests' writer does (`test/plugins/transcript-answer/writes.ts`: an answer, a step, a call, an
// input, a run, a script's `open`), so the transcript, the steps view and the composer draw real conversations. The
// view is Durable's as it is, not the sessions plugin's (`image-references.ts`): image references are not mapped here,
// and a case about images stays in the browser. The reader's ticks are the case's; every call (`entries`, `image`,
// `submit`, `withdraw`, `abort`) is recorded and answered by the case's `answers`. Built-in plugins' tests only.

import { allow, type Context, constant, type JsonValue, type SessionId } from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { type StandIn, type StandInValue, standInValue } from "@earendil-works/p4/v1/testing/page";
import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { type AnswerWrites, answerWrites } from "./plugins/transcript-answer/writes.ts";

/** The main conversation's key: Durable's root conversation. */
export const MAIN = "1" as ConversationKey;

/** A session's conversations on page stand-ins (see the file's head). */
export type ConversationStandIn = {
	/** What the page's `serve` takes: `AgentConversation` on the session's worker host. */
	readonly standIn: StandIn;
	/** The writes into the session's conversations, as the browser tests' writer makes them. */
	readonly writes: AnswerWrites;
	/** Durable's harness the conversations live in. */
	readonly harness: Harness;
	/** Stops every view followed and closes the harness: a case's teardown, after its page closed. */
	close(context: Context): Promise<void>;
};

/** The ticks a reader may have on a conversation: Read, Send, Stop. */
export type ConversationTick = "read" | "send" | "stop";

/**
 * Session `session`'s conversations in a Durable harness in memory (its root conversation made: the main one, `"1"`),
 * served to a reader with `ticks` (by default all three).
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
	// One followed view per conversation, however many holders read it: the main one's followed from the start, another's
	// from its first hold (`null` until Durable's first value, as for a key that is no conversation of the session).
	const views = new Map<ConversationKey, StandInValue<JsonValue>>();
	const watches: { stop(): Promise<unknown> }[] = [];
	const follow = async (key: ConversationKey, value: StandInValue<JsonValue>): Promise<void> => {
		const conversation = await harness.conversation(conversationId(key), context);
		if (conversation === undefined) return;
		const watch = await conversation.watch(context);
		watches.push(watch);
		// Cast: Durable's view is JSON (`unknown` on the contract).
		value.set(watch.value as unknown as JsonValue);
		watch.start(async (call) => {
			if (call.kind === "value") value.set(call.value as unknown as JsonValue);
		});
	};
	const viewOf = (key: ConversationKey): StandInValue<JsonValue> => {
		let value = views.get(key);
		if (value === undefined) {
			value = standInValue<JsonValue>(null);
			views.set(key, value);
			void follow(key, value);
		}
		return value;
	};
	const main = standInValue<JsonValue>(null);
	views.set(MAIN, main);
	await follow(MAIN, main);
	const standIn: StandIn = {
		session,
		serve: (host, calls) =>
			host.serve(
				AgentConversation,
				(params, _principal, _admitted, self) => {
					const view = viewOf(params.conversation);
					const answer = (method: string) => (args: unknown, ctx: Context) =>
						calls.answer({ contract: AgentConversation.name, params, method, args }, ctx);
					return {
						view: () => view.watch(self),
						entries: answer("entries"),
						image: answer("image"),
						submit: answer("submit"),
						withdraw: answer("withdraw"),
						abort: (ctx: Context) =>
							calls.answer({ contract: AgentConversation.name, params, method: "abort", args: undefined }, ctx),
					};
				},
				{ admit: () => constant(allow({ granted: [...ticks] })) },
			),
	};
	return {
		standIn,
		writes: answerWrites(async () => harness),
		harness,
		close: async (ctx) => {
			for (const watch of watches.splice(0)) await watch.stop();
			await harness.close(ctx);
		},
	};
}
