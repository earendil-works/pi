// A Stop of a conversation as p4 makes it (target §9, "Subagents"): counted, then Durable's abort. Durable records no
// stop on the inputs a stop ends, so a person's Stop (`AgentConversation.abort`) and an archive's (the subagents'
// follower) count each in the conversation's `StopsDoc` first: whoever reports what a stop ended (a subagent's
// carriers) reports each stop once, however many inputs it ended.
//
// The abort withdraws the people's queued inputs and keeps everyone else's (the harness submits those with
// `onAbort: "keep"`: nobody could send them again). Each sender's composer learns of its own withdrawn input from that
// input's settlement (`AgentConversation.settled`) and takes it back into the draft.

import type { Context } from "@earendil-works/p4/v1";
import { type ConversationKey, conversationId } from "@earendil-works/p4/v1/harness";
import { defineDoc, InboxDoc } from "@earendil-works/p4/v1/worker";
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

/**
 * Withdraws every input still queued in conversation `conversation`, the kept ones too (Durable's `Submission.abort`):
 * for a conversation put away (an archived subagent), whose queue nobody will place.
 */
export async function emptyQueue(open: OpenHarness, conversation: ConversationKey, context: Context): Promise<void> {
	const id = conversationId(conversation);
	for (const item of (await open.durable.snapshot(InboxDoc, id, context))?.items ?? []) {
		if (item.mode === "write") continue;
		await open.durable.abortSubmission(item.id, context, id);
	}
}
