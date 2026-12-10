// A Stop of a conversation as p4 makes it (target §9, "Subagents"): counted, then Durable's abort. Durable records no
// stop on the inputs a stop ends, so a person's Stop (`AgentConversation.abort`) and an archive's (the subagents'
// follower) count each in the conversation's `StopsDoc` first: whoever reports what a stop ended (a subagent's
// carriers) reports each stop once, however many inputs it ended.

import type { Context } from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId } from "@earendil-works/p4/v1/harness";
import { defineDoc } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { sessionsPlugin } from "./plugin.ts";

/** How many times p4 stopped a conversation (each a commit before its abort). A fork starts with none. */
export const StopsDoc = defineDoc<{ count: number }>({
	kind: sessionsPlugin.id("stops"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ count: 0 }),
	// One number, rewritten whole.
	checkpointWhen: () => true,
});

/** Stops conversation `conversation` of `open`'s session: counts the stop, then aborts it (Durable's abort). */
export async function stopConversation(
	open: OpenHarness,
	conversation: ConversationKey,
	context: Context,
): Promise<void> {
	const id = conversationId(conversation);
	await open.durable.commit(async (tx) => {
		(await tx.doc(StopsDoc, id)).count++;
	}, context);
	await (await open.durable.conversation(id, context))!.abort(context);
}
