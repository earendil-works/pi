// A message's content as rows draw it: its text (a string, or its text parts joined), its images (references), an
// answer's text and thinking, and what the list's estimate reads of a row (its text's length, its images' sizes).

import type { AssistantMessage, EntryRecord } from "@earendil-works/p4/v1/web";
import type { ImageReference } from "./contract.ts";

/** A user message's or a result's content: a text, or parts. */
type Content = string | readonly ({ readonly type: "text"; readonly text: string } | ImageReference)[];

/** The text of `content`: the string, or its text parts joined by blank lines. */
export function textOf(content: Content | undefined): string {
	if (content === undefined) return "";
	if (typeof content === "string") return content;
	return content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");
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
