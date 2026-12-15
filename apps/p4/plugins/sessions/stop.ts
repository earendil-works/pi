// A Stop of a conversation as p4 makes it (target §9, "Subagents"): counted, then Durable's abort. Durable records no
// stop on the inputs a stop ends, so a person's Stop (`AgentConversation.abort`) and an archive's (the subagents'
// follower) count each in the conversation's `StopsDoc` first: whoever reports what a stop ended (a subagent's
// carriers) reports each stop once, however many inputs it ended.
//
// The abort withdraws the people's queued inputs and keeps everyone else's (the harness submits those with
// `onAbort: "keep"`: nobody could send them again). A Stop answers the people's it withdrew, each with its words and
// mentions, so each goes back to its sender's composer. The inbox is read right before the abort: an input queued
// between that read and the abort is withdrawn without being handed back (the two are two steps on this worker).

import type { Context } from "@earendil-works/p4/v1";
import {
	type ConversationKey,
	conversationId,
	inputAuthor,
	inputMentions,
	saidParts,
} from "@earendil-works/p4/v1/harness";
import { defineDoc, InboxDoc } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import type { Withdrawn } from "./contract.ts";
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

/**
 * Stops conversation `conversation` of `open`'s session: counts the stop, then aborts it (Durable's abort); answers the
 * people's queued inputs it withdrew, in queue order (see the file's head).
 */
export async function stopConversation(
	open: OpenHarness,
	conversation: ConversationKey,
	context: Context,
): Promise<readonly Withdrawn[]> {
	const id = conversationId(conversation);
	const queued = (await open.durable.snapshot(InboxDoc, id, context))?.items ?? [];
	await open.durable.commit(async (tx) => {
		(await tx.doc(StopsDoc, id)).count++;
	}, context);
	await (await open.durable.conversation(id, context))!.abort(context);
	const withdrawn: Withdrawn[] = [];
	for (const item of queued) {
		if (item.mode === "write") continue;
		const author = inputAuthor(item.entry);
		if (author?.kind !== "person") continue;
		// Only what this abort withdrew: one the run took meanwhile was answered, not withdrawn.
		const record = await (await open.durable.submission(item.id, context))?.status(context);
		if (record?.status !== "unanswered" || record.reason !== "aborted") continue;
		// An input the harness placed: its user message is parts, the sender block first (`inputDraft`).
		const parts = saidParts(item.content as readonly { type: string; text?: string }[], item.entry);
		const said = parts.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("\n\n");
		withdrawn.push({ person: author.person, said, mentions: [...inputMentions(item.entry)] });
	}
	return withdrawn;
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
