// Images as references (p2's lesson: a window of 50 entries with screenshots weighed 38 MB): the feed sends each image
// part of an entry's model messages, and of a queued input, as an `ImageReference` (its type, where its bytes are, its
// size), and `image` answers one part's bytes. An entry with no image and no context edits is sent as it is, the same
// object; one with images becomes a new object once per entry (`mapShared` keeps it), so a commit costs one identity
// comparison per unchanged entry, and a view whose entries or queue didn't change (a token) reuses their last mapping
// whole. Context edits are the model's context only, never drawn: the feed leaves them out. A queued write (an entry
// waiting for a boundary, never drawn) goes out as its id and mode only. An input's mentions' expansions (a file's
// text, a checklist's items: up to 200 KB per input) are the model's, never drawn either: each of their blocks goes out
// as an empty text block, so a window of inputs carries none of them, and every block keeps its place (`saidParts`
// reads by position, user images keep their index). An emptied block says what it held, never its text (`Emptied`: a
// text's characters, or an image), so the page's context estimate counts what the model was sent.

import { invalid, type JsonValue, mapShared } from "@earendil-works/p4/v1";
import { inputMentions } from "@earendil-works/p4/v1/harness";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/worker";
import type { ImageRef, ImageReference } from "./contract.ts";
import { imageSize } from "./image-size.ts";

/** An image part as pi-ai stores it. */
type ImagePart = { readonly type: "image"; readonly data: string; readonly mimeType: string };

/** A message's content as entries and inputs hold it: a text, or parts. */
type Content = string | readonly { readonly type: string }[];

/**
 * A queued item of Durable's `pi.inbox` document, as far as the feed reads it: an input (with content, and the entry
 * it is placed as) or a write.
 */
type Queued = {
	readonly id: number;
	readonly mode: string;
	readonly content?: Content;
	readonly entry?: { readonly kind: string; readonly data?: unknown };
};

/** Durable's `pi.inbox` document, as far as the feed reads it. */
type Inbox = { readonly items?: readonly Queued[] };

/** A view's mapper: the view with images as references, unchanged entries and documents kept as they were. */
export type ViewMapper = (view: ConversationView) => JsonValue;

/** A mapper of one conversation's views (see `ViewMapper`), its cache living as long as it does. */
export function viewMapper(): ViewMapper {
	const entries = mapShared(shownEntry);
	// The last entries and queue mapped, and their mappings: a commit that changed neither does no image work.
	let lastEntries: readonly EntryRecord[] | undefined;
	let mappedEntries: JsonValue[] = [];
	let lastInbox: Inbox | undefined;
	let mappedInbox: Inbox | undefined;
	return (view) => {
		// Each key is kept once its mapping is made: a mapping that threw is made again at the next view, never skipped.
		if (view.entries !== lastEntries) {
			mappedEntries = entries(view.entries);
			lastEntries = view.entries;
		}
		const inbox = view.docs["pi.inbox"] as Inbox | undefined;
		if (inbox !== lastInbox) {
			mappedInbox = inbox === undefined ? undefined : shownInbox(inbox);
			lastInbox = inbox;
		}
		const docs = mappedInbox === inbox ? view.docs : { ...view.docs, "pi.inbox": mappedInbox };
		// The view is plain JSON (Durable's own calls carry it in their ops); typed readonly, as Durable keeps it.
		return { ...view, entries: mappedEntries, docs } as unknown as JsonValue;
	};
}

/** The queue with its inputs' images as references and its writes as their id and mode: itself when neither applies. */
function shownInbox(inbox: Inbox): Inbox {
	const items = inbox.items;
	const changes = (item: Queued) => item.mode === "write" || hasImage(item.content) || expansions(item.entry) > 0;
	if (items === undefined || !items.some(changes)) return inbox;
	return {
		...inbox,
		items: items.map((item) => (item.mode === "write" ? { id: item.id, mode: item.mode } : shownQueued(item))),
	};
}

/**
 * `entry` with its images as references, its mentions' expansions emptied and no context edits: `entry` itself when it
 * has none of them.
 */
export function shownEntry(entry: EntryRecord): JsonValue {
	const emptied = expansions(entry);
	const model = emptied === 0 ? entry.model : withoutExpansions(entry.model, emptied);
	const images = model?.some((message) => hasImage(message.content as Content)) === true;
	if (!images && emptied === 0 && entry.edits === undefined) return entry as unknown as JsonValue;
	const { edits: _edits, ...kept } = entry;
	const shown = !images
		? { ...kept, model }
		: {
				...kept,
				model: model!.map((message, index) =>
					hasImage(message.content as Content)
						? {
								...message,
								content: shownParts(message.content as readonly { type: string }[], (part) => ({
									kind: "entry",
									entry: entry.id,
									message: index,
									part,
								})),
							}
						: message,
				),
			};
	return shown as unknown as JsonValue;
}

/** How many content blocks the mentions of input `entry` added (none for any other entry). */
function expansions(entry: { readonly kind: string; readonly data?: unknown } | undefined): number {
	let blocks = 0;
	for (const mention of inputMentions(entry)) blocks += mention.blocks;
	return blocks;
}

/**
 * A mention's expansion block as the feed sends it: empty text in its place, with what it held for the page's context
 * estimate (the transcript's `conversation-figures.ts` reads `emptied`): a text's characters, or an image.
 */
type Emptied = {
	readonly type: "text";
	readonly text: "";
	readonly emptied: { readonly type: "text"; readonly chars: number } | { readonly type: "image" };
};

/** `part`, an expansion block, emptied (see `Emptied`). */
function emptied(part: { readonly type: string }): Emptied {
	const held =
		part.type === "image"
			? ({ type: "image" } as const)
			: ({ type: "text", chars: (part as { readonly text?: string }).text?.length ?? 0 } as const);
	return { type: "text", text: "", emptied: held };
}

/** `model` (an input's: its user message first) with the last `blocks` blocks of its message emptied. */
function withoutExpansions(model: EntryRecord["model"], blocks: number): EntryRecord["model"] {
	const [message, ...rest] = model ?? [];
	if (message === undefined || typeof message.content === "string") return model;
	return [
		{ ...message, content: emptiedParts(message.content as readonly { type: string }[], blocks) },
		...rest,
	] as EntryRecord["model"];
}

/** `parts` with its last `blocks` parts emptied. */
function emptiedParts<P extends { readonly type: string }>(
	parts: readonly P[],
	blocks: number,
): readonly (P | Emptied)[] {
	const from = parts.length - blocks;
	return parts.map((part, index) => (index < from ? part : emptied(part)));
}

/** The bytes of the image `ref` names in `entry` (or in the queued input `queued`), refused when there is none. */
export function imageBytes(content: Content | undefined, part: number): Uint8Array {
	const found = typeof content === "string" ? undefined : content?.[part];
	if (found?.type !== "image") throw invalid("args", "sessions: no image there");
	return Uint8Array.from(atob((found as ImagePart).data), (char) => char.charCodeAt(0));
}

/** The content of the model message `ref` names in `entry`. */
export function entryContent(entry: EntryRecord, ref: Extract<ImageRef, { kind: "entry" }>): Content | undefined {
	return entry.model?.[ref.message]?.content as Content | undefined;
}

/** A queued input with its mentions' expansions emptied and its images as references. */
function shownQueued(item: Queued): Queued {
	const emptied = expansions(item.entry);
	const content =
		emptied === 0 || item.content === undefined || typeof item.content === "string"
			? item.content
			: (emptiedParts(item.content, emptied) as Content);
	if (!hasImage(content)) return content === item.content ? item : { ...item, content };
	return {
		...item,
		content: shownParts(content as readonly { type: string }[], (part) => ({
			kind: "queued",
			item: item.id,
			part,
		})),
	};
}

/** Parts with each image part as a reference made by `refOf` from its index. */
function shownParts(parts: readonly { type: string }[], refOf: (part: number) => ImageRef) {
	return parts.map((part, index) => {
		if (part.type !== "image") return part;
		const { data, mimeType } = part as ImagePart;
		const size = imageSize(data, mimeType);
		const reference: ImageReference = {
			type: "image",
			mimeType,
			ref: refOf(index),
			width: size?.width ?? null,
			height: size?.height ?? null,
		};
		return reference;
	});
}

/** Whether `content` has an image part. */
function hasImage(content: Content | undefined): boolean {
	return typeof content !== "string" && content !== undefined && content.some((part) => part.type === "image");
}
