// A message's content as rows draw it, and what the list's estimate reads of a row.

import { type EpochMs, epochOf } from "@earendil-works/p4/v1";
import {
	type InputAuthor,
	inputAuthor,
	inputMentions,
	type SentMention,
	saidParts,
} from "@earendil-works/p4/v1/harness";
import { type ChatData, ChatEntry, type ImageReference } from "@earendil-works/p4/v1/sessions";
import type { AssistantMessage, EntryRecord } from "@earendil-works/p4/v1/web";
import { plainText } from "./quote-text.ts";

/** A user message's or a result's content: a text, or parts. */
export type Content = string | readonly ({ readonly type: "text"; readonly text: string } | ImageReference)[];

/**
 * A message's mention as a row draws it: its place in the said text, and for an input's how its expansion went (a chat
 * message's mentions were never expanded).
 */
export type ShownMention = Omit<SentMention, "blocks" | "outcome"> & { readonly outcome?: SentMention["outcome"] };

/**
 * An input or a chat message as a row draws it: who sent it (`undefined` for Durable's own `pi.user`), what they said,
 * and its mentions (their places in the said text, the content's first part).
 */
export type Said = {
	readonly author: InputAuthor | undefined;
	readonly content: Content | undefined;
	readonly mentions: readonly ShownMention[];
};

/**
 * The input `entry` records (a committed entry, or a queued input's `entry`) with `content`, its user message's: the
 * author and the mentions from the entry's data, the content without the sender block an input entry's message starts
 * with (and the chat digest after it) and the mentions' expansions it ends with. A chat message (`ChatEntry`, no model
 * message) is its data's: its person, words and mentions.
 */
export function saidOf(entry: { readonly kind: string; readonly data?: unknown } | undefined, content: unknown): Said {
	if (entry?.kind === ChatEntry.kind) {
		// Typed by its kind: only the sessions plugin writes it (`ChatData`).
		const chat = entry.data as unknown as ChatData;
		return { author: chat.author, content: chat.said, mentions: chat.mentions };
	}
	const author = inputAuthor(entry);
	const mentions = inputMentions(entry);
	// Casts: a user message's content as the feed sends it (images as references); an input entry's is always parts,
	// the sender block first and the expansions last (`inputDraft`), dropped by position.
	if (author === undefined) return { author, content: content as Content | undefined, mentions };
	return { author, content: saidParts(content as Exclude<Content, string>, entry), mentions };
}

/** The text of `content`: the string, or its text parts joined by blank lines. */
export function textOf(content: Content | undefined): string {
	if (content === undefined) return "";
	if (typeof content === "string") return content;
	return content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");
}

// packages/durable/src/harness/compaction.ts wraps the summary for the model. A handoff is already the note.
const SUMMARY_PREFIX =
	"The conversation history before this point was compacted into the following summary:\n\n<summary>\n";
const SUMMARY_SUFFIX = "\n</summary>";

/** The nonblank text Durable committed for a context marker, without the model's compaction wrapper. */
export function contextText(entry: EntryRecord): string | undefined {
	if (entry.model?.[0]?.role !== "user") return undefined;
	let text = textOf(contentOf(entry));
	if (entry.kind === "pi.compaction" && text.startsWith(SUMMARY_PREFIX) && text.endsWith(SUMMARY_SUFFIX)) {
		text = text.slice(SUMMARY_PREFIX.length, -SUMMARY_SUFFIX.length);
	}
	return text.trim() === "" ? undefined : text;
}

/** The images of `content` (references). */
export function imagesOf(content: Content | undefined): readonly ImageReference[] {
	if (content === undefined || typeof content === "string") return NO_IMAGES;
	const images = content.filter((part): part is ImageReference => part.type === "image");
	return images.length === 0 ? NO_IMAGES : images;
}

const NO_IMAGES: readonly ImageReference[] = [];

/** The content of `entry`'s first model message (a user message's, a result's). */
export function contentOf(entry: EntryRecord): Content | undefined {
	return (entry.model?.[0] as { content?: Content } | undefined)?.content;
}

/**
 * An entry's model message's time (pi-ai's `timestamp`: an answer's start, a result's end); 0 without one (a stored
 * entry may lack it: a trust boundary).
 */
export function entryTime(entry: EntryRecord): number {
	return (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp ?? 0;
}

/**
 * When an input entry or a chat message was sent: its user message's time, a chat message's own; `undefined` without
 * one (a stored entry may lack it).
 */
export function sentAtOf(entry: EntryRecord): EpochMs | undefined {
	if (ChatEntry.is(entry)) return entry.data.sentAt;
	const timestamp = (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp;
	return timestamp === undefined ? undefined : epochOf(timestamp);
}

/** An answer's text and thinking (text parts and thinking parts, each joined by blank lines). */
export function answerOf(message: Pick<AssistantMessage, "content">): { text: string; thinking: string } {
	const text: string[] = [];
	const thinking: string[] = [];
	for (const part of message.content) {
		if (part.type === "text") text.push(part.text);
		else if (part.type === "thinking") thinking.push(part.thinking);
	}
	return { text: text.join("\n\n"), thinking: thinking.join("\n\n") };
}

/** The markers `plainText` leaves where their span is not closed yet: strong, strikethrough, code. */
const OPEN_MARKERS = /\*\*|__|~~|`+/g;

/**
 * A thought's words as the line shows them below it (Max's Ticker spec, "The detail below"): plain words, each line's
 * Markdown markers taken out (`plainText`), also those of an emphasis or a code span still open as it streams, so no
 * marker ever shows; blank lines gone (below a line this quiet they leave gaps), single line breaks kept.
 */
export function thoughtWords(thinking: string): string {
	const lines: string[] = [];
	for (const line of thinking.split("\n")) {
		const plain = plainText(line).replace(OPEN_MARKERS, "");
		if (plain !== "") lines.push(plain);
	}
	return lines.join("\n");
}
