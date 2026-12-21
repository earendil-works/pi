// Chat mode on a session's worker (`sessions.md`, "Chat mode"): a person's message to the people in a session is a chat
// entry the agent doesn't act on (`ChatEntry`, a display-only write: it shows at once, also while the agent works),
// and the next input a person sends the agent carries what was said since it last heard (`ChatDigest`). Whom a message
// goes to is its sender's choice (`SendTo`), made on their page; a chat message mentioning the session's own agent
// (`@Pi`) goes to the agent instead.
//
// What the agent hasn't heard is kept beside the entries (`ChatDoc`, written in the chat entry's own commit), so a
// digest reads one document, never the transcript: a conversation's entries since its last input can be thousands of
// tool calls. A digest is marked heard only after its input was submitted: a send that fails passes nothing on, and two
// sends at once may both carry the same chat (said twice, never lost).

import { type Context, checkValue, forbidden, type JsonValue, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ChatDigest, PlacedMention } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention, type PartySubject } from "@earendil-works/pi-roam/v1/mentions";
import { type Conversation, defineDoc } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type ChatData, ChatEntry, type ChatMention } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** At most this many chat messages wait for the agent; older ones are dropped and counted in the digest. */
export const MAX_DIGEST_MESSAGES = 100;

/** A chat message the agent hasn't heard: its number in the conversation, its person's name and what they said. */
type Waiting = { seq: number; name: string; said: string };

/**
 * The chat messages of a conversation the agent hasn't heard yet, oldest first (at most `MAX_DIGEST_MESSAGES`), the
 * next message's number (`next`) and the last one passed on to it (`heard`): the messages between `heard` and the
 * first one kept were dropped. A fork starts with none: chat belongs to the conversation it was said in.
 */
export const ChatDoc = defineDoc<{ next: number; heard: number; items: Waiting[] }>({
	kind: sessionsPlugin.id("chat"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ next: 1, heard: 0, items: [] }),
	checkpointWhen: () => true,
});

/**
 * Whether `mentions` name the session `session`'s own agent (the people-and-agents type's `{ kind: "agent" }`): such a
 * chat message goes to the agent. A subject the type's schema refuses names nothing (wire input).
 */
export function mentionsOwnAgent(mentions: readonly PlacedMention[], session: SessionId): boolean {
	return mentions.some(({ type, subject }) => {
		if (type !== PartyMention.name || checkValue(PartyMention.subject, subject) !== undefined) return false;
		// Checked against the type's schema just above.
		const party = subject as PartySubject;
		return party.kind === "agent" && party.session === session;
	});
}

/**
 * `mentions` as a chat entry stores them: as sent. A subject is wire JSON no expansion read, and a page draws it only
 * once its type's schema checked it (a stored mention whose subject doesn't check shows as its words), as a draft's.
 */
export function chatMentions(mentions: readonly PlacedMention[]): ChatMention[] {
	// Cast: a subject arrived as JSON (`MentionPart`'s `unknown` hides it from TypeScript).
	return mentions.map(({ type, subject, label, at, end }) => ({
		type,
		subject: subject as JsonValue,
		label,
		at,
		end,
	}));
}

/**
 * Writes `data` as a chat message in `conversation` (a display-only `ChatEntry`) and keeps it for the agent's next
 * digest, in one commit; a retry of `requestId` writes nothing again.
 */
export async function writeChat(
	open: OpenHarness,
	conversation: Conversation,
	data: ChatData,
	requestId: string,
	context: Context,
): Promise<void> {
	// Even a display-only write can resume Durable's scheduler.
	await open.ready(context);
	if (open.closing) throw forbidden("sessions: this session's work ended");
	await conversation.commit(async (tx) => {
		if ((await tx.submissionByRequest(conversation.id, requestId)) !== undefined) return;
		await conversation.admit(tx, { type: "write", requestId, entry: { kind: ChatEntry.kind, data } });
		const doc = await tx.doc(ChatDoc, conversation.id);
		doc.items.push({ seq: doc.next, name: data.author.name, said: data.said });
		doc.next++;
		if (doc.items.length > MAX_DIGEST_MESSAGES) doc.items.splice(0, doc.items.length - MAX_DIGEST_MESSAGES);
	}, context);
}

/**
 * The digest of the chat conversation `conversation`'s agent hasn't heard (`undefined`: none), with the number of its
 * newest message, for `markHeard` once the input carrying it was submitted.
 */
export async function chatDigest(
	open: OpenHarness,
	conversation: Conversation,
	context: Context,
): Promise<{ readonly digest: ChatDigest; readonly upTo: number } | undefined> {
	const doc = await open.durable.snapshot(ChatDoc, conversation.id, context);
	const newest = doc?.items.at(-1);
	if (doc === undefined || newest === undefined) return undefined;
	const dropped = doc.items[0]!.seq - doc.heard - 1;
	return { digest: { text: digestText(doc.items, dropped), messages: doc.items.length }, upTo: newest.seq };
}

/** Marks the chat messages up to number `upTo` heard by `conversation`'s agent: the next digest starts after them. */
export async function markHeard(conversation: Conversation, upTo: number, context: Context): Promise<void> {
	await conversation.commit(async (tx) => {
		const doc = await tx.doc(ChatDoc, conversation.id);
		if (upTo <= doc.heard) return;
		doc.heard = upTo;
		const kept = doc.items.findIndex((item) => item.seq > upTo);
		doc.items.splice(0, kept < 0 ? doc.items.length : kept);
	}, context);
}

/**
 * The digest's text as the model reads it: a `<chat>` block with a line per message by its person's name, `dropped`
 * earlier ones counted. A person's words never close the block early: a `</chat` of theirs is escaped (the senders
 * section says how to read the block).
 */
export function digestText(items: readonly Pick<Waiting, "name" | "said">[], dropped: number): string {
	const lines = items.map(({ name, said }) => `${escaped(name)}: ${escaped(said)}`);
	return [
		"<chat>",
		"People in this session talked to each other since you last heard (chat mode). They did not address you:",
		...(dropped > 0 ? [`(${dropped} earlier messages left out)`] : []),
		...lines,
		"</chat>",
	].join("\n");
}

/** `text` with every `</chat` (any case) escaped, so it can't end the block. */
function escaped(text: string): string {
	return text.replace(/<(\/chat)/gi, "&lt;$1");
}
