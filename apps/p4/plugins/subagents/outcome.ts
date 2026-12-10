// What a message to a subagent came to (target §9, "Subagents"), from its settled submission, read in a commit: its
// final answer verbatim (and a one-shot subagent's reply, the value its `reply` tool took), what ended the run in full
// (the settlement's reason and detail: a generation's or compaction's error with the provider's status and message, a
// turn limit, a fault; for a missing model, the model the conversation's `pi.live` names), or a person's Stop. A tool's
// error never ends a run, so it is never an outcome.

import { conversationKey, type InputAuthor, type JsonValue } from "@earendil-works/p4/v1";
import {
	AssistantEntry,
	type ConversationId,
	type EntryId,
	LiveDoc,
	type Message,
	type SettledSubmissionRecord,
	type Tx,
} from "@earendil-works/p4/v1/worker";

/** The harness's one-shot reply tool (harness/reply.ts): its result's `details` carry `{ reply }`. */
const REPLY_TOOL = "reply";

/** How a message to a subagent ended: answered (its text, and a reply when it gave one), failed, or stopped. */
export type Outcome =
	| { readonly state: "answered"; readonly text: string; readonly reply?: JsonValue }
	| { readonly state: "failed"; readonly text: string }
	| { readonly state: "stopped"; readonly text: string };

/** Said when a run answered with no words. */
const NO_CLOSING = "It left no closing message.";

/** Said in place of a final answer that repeats the subagent's last message to the main agent in that run. */
const SAID_ABOVE = "It answered with the message above.";

/** Said when a person's Stop ended the run. */
const STOPPED = "The user stopped this subagent.";

/** What `settled`, an input to conversation `conversation`, came to, read in `tx`. */
export async function outcomeOf(
	tx: Tx,
	conversation: ConversationId,
	settled: SettledSubmissionRecord,
): Promise<Outcome> {
	// A reporter submits inputs only.
	if (settled.type !== "input") throw new Error(`subagents: a ${settled.type} settled where an input was submitted`);
	if (settled.status === "done") return answeredAt(tx, conversation, settled.answer);
	const detail =
		settled.reason === "no_model"
			? (await runFailureOf(tx, conversation, settled))?.detail
			: settled.detail === undefined || typeof settled.detail === "string"
				? settled.detail
				: JSON.stringify(settled.detail);
	return ended(settled.reason, detail);
}

/** A run of conversation `conversation` that answered at entry `answer`: its words, and a one-shot's reply. */
export async function answeredAt(tx: Tx, conversation: ConversationId, answer: EntryId): Promise<Outcome> {
	const message = (await tx.entry(AssistantEntry, answer))?.model?.[0];
	const reply = await replyOf(tx, conversation, answer, message);
	const text = textOf(message);
	return {
		state: "answered",
		text: text.trim() === "" ? NO_CLOSING : text,
		...(reply === undefined ? {} : { reply }),
	};
}

/** A run that ended without an answer for `reason` (with `detail`, in full): a person's Stop, or what failed it. */
export function ended(reason: string, detail: string | undefined): Outcome {
	if (reason === "aborted") return { state: "stopped", text: STOPPED };
	return { state: "failed", text: detail === undefined ? `Failed: ${reason}.` : `Failed: ${reason}. ${detail}` };
}

/**
 * The value a one-shot subagent's `reply` took in the round `message` (the run's answer at entry `answer`) called it
 * in: that round's results follow the answer, one per call, so the read is bounded by the calls.
 */
async function replyOf(
	tx: Tx,
	conversation: ConversationId,
	answer: EntryId,
	message: Message | undefined,
): Promise<JsonValue | undefined> {
	if (message?.role !== "assistant") return undefined;
	const calls = message.content.filter((part) => part.type === "toolCall");
	if (!calls.some((call) => call.name === REPLY_TOOL)) return undefined;
	const after = (
		await tx.scanEntries({ conversationId: conversation, minEntryId: answer, order: "ascending" }, calls.length + 1)
	).items;
	for (const entry of after) {
		const result = entry.model?.[0];
		if (result?.role === "toolResult" && result.toolName === REPLY_TOOL && !result.isError)
			return (result.details as { readonly reply: JsonValue }).reply;
	}
	return undefined;
}

/** A message's words, verbatim: its text parts, joined. */
function textOf(message: Message | undefined): string {
	if (message?.role !== "assistant") return "";
	return message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

/** The author of a report of conversation `conversation`'s (subagent `name`'s) `outcome`. */
export function reportAuthor(conversation: ConversationId, name: string, outcome: Outcome): InputAuthor {
	return {
		kind: "subagent",
		conversation: conversationKey(conversation),
		name,
		outcome: outcome.state === "answered" ? "answered" : outcome.state,
	};
}

/**
 * `outcome` as a report says it: a final answer with the words of the last message the subagent sent the main agent in
 * the run it ends (`sent`, recorded once that send was admitted) says so instead of saying them twice.
 */
export function reported(outcome: Outcome, sent: string | undefined): Outcome {
	return outcome.state === "answered" && sent === outcome.text ? { ...outcome, text: SAID_ABOVE } : outcome;
}

/** Conversation `conversation`'s `pi.live.runFailure` when it is the failure of the run `settled` was in. */
async function runFailureOf(tx: Tx, conversation: ConversationId, settled: SettledSubmissionRecord) {
	const failure = (await tx.doc(LiveDoc, conversation)).runFailure;
	return failure?.inputs.includes(settled.id) === true ? failure : undefined;
}
