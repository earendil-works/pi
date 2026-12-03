// Images as references (p2's lesson: a window of 50 entries with screenshots weighed 38 MB): the feed sends each image
// part of an entry's model messages, and of a queued input, as an `ImageReference` (its type, where its bytes are, its
// size), and `image` answers one part's bytes. An entry with no image and no context edits is sent as it is, the same
// object; one with images becomes a new object once per entry (`mapShared` keeps it), so a commit costs one identity
// comparison per unchanged entry, and a view whose entries or queue didn't change (a token) reuses their last mapping
// whole. Context edits are the model's context only, never drawn: the feed leaves them out. A queued write (an entry
// waiting for a boundary, never drawn) goes out as its id and mode only.

import { invalid, type JsonValue, mapShared } from "@earendil-works/p4/v1";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/worker";
import type { ImageRef, ImageReference } from "./contract.ts";
import { imageSize } from "./image-size.ts";

/** An image part as pi-ai stores it. */
type ImagePart = { readonly type: "image"; readonly data: string; readonly mimeType: string };

/** A message's content as entries and inputs hold it: a text, or parts. */
type Content = string | readonly { readonly type: string }[];

/** A queued item of Durable's `pi.inbox` document, as far as the feed reads it: an input (with content) or a write. */
type Queued = { readonly id: number; readonly mode: string; readonly content?: Content };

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
		if (view.entries !== lastEntries) {
			lastEntries = view.entries;
			mappedEntries = entries(view.entries);
		}
		const inbox = view.docs["pi.inbox"] as Inbox | undefined;
		if (inbox !== lastInbox) {
			lastInbox = inbox;
			mappedInbox = inbox === undefined ? undefined : shownInbox(inbox);
		}
		const docs = mappedInbox === inbox ? view.docs : { ...view.docs, "pi.inbox": mappedInbox };
		// The view is plain JSON (Durable's own calls carry it in their ops); typed readonly, as Durable keeps it.
		return { ...view, entries: mappedEntries, docs } as unknown as JsonValue;
	};
}

/** The queue with its inputs' images as references and its writes as their id and mode: itself when neither applies. */
function shownInbox(inbox: Inbox): Inbox {
	const items = inbox.items;
	if (items === undefined || !items.some((item) => item.mode === "write" || hasImage(item.content))) return inbox;
	return {
		...inbox,
		items: items.map((item) => (item.mode === "write" ? { id: item.id, mode: item.mode } : shownQueued(item))),
	};
}

/** `entry` with its images as references and no context edits: `entry` itself when it has neither. */
export function shownEntry(entry: EntryRecord): JsonValue {
	const model = entry.model;
	const images = model?.some((message) => hasImage(message.content as Content)) === true;
	if (!images && entry.edits === undefined) return entry as unknown as JsonValue;
	const { edits: _edits, ...kept } = entry;
	const shown = !images
		? kept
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

/** The bytes of the image `ref` names in `entry` (or in the queued input `queued`), refused when there is none. */
export function imageBytes(content: Content | undefined, part: number): Uint8Array {
	const found = typeof content === "string" ? undefined : content?.[part];
	if (found?.type !== "image") throw invalid("args", "transcript: no image there");
	return Uint8Array.from(atob((found as ImagePart).data), (char) => char.charCodeAt(0));
}

/** The content of the model message `ref` names in `entry`. */
export function entryContent(entry: EntryRecord, ref: Extract<ImageRef, { kind: "entry" }>): Content | undefined {
	return entry.model?.[ref.message]?.content as Content | undefined;
}

/** A queued input with its images as references. */
function shownQueued(item: Queued): Queued {
	if (!hasImage(item.content)) return item;
	return {
		...item,
		content: shownParts(item.content as readonly { type: string }[], (part) => ({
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
