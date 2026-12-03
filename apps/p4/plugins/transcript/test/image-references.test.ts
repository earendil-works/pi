// Images as references (`image-references.ts`): an entry with no image and no context edits is sent as it is (the same
// object); one with images gets references with their sizes, made once per entry (the next view keeps the object);
// context edits are left out; a view keeps its documents' object unless a queued input has an image; an image's bytes
// come back from its part, and a part that is no image is refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConversationView, EntryRecord } from "@earendil-works/p4/v1/worker";
import type { ImageReference } from "../contract.ts";
import { entryContent, imageBytes, shownEntry, viewMapper } from "../image-references.ts";

/** A 1x1 PNG's header as base64 (its size is all the feed reads). */
const PNG = (() => {
	const bytes = Buffer.alloc(32);
	Buffer.from([0x89, 0x50, 0x4e, 0x47]).copy(bytes);
	bytes.writeUInt32BE(2, 16);
	bytes.writeUInt32BE(3, 20);
	return bytes.toString("base64");
})();

const text = { id: 1, conversationId: 1, kind: "pi.user", model: [{ role: "user", content: "hi", timestamp: 1 }] };
const shot = {
	id: 2,
	conversationId: 1,
	kind: "pi.user",
	model: [
		{
			role: "user",
			content: [
				{ type: "text", text: "look" },
				{ type: "image", data: PNG, mimeType: "image/png" },
			],
			timestamp: 2,
		},
	],
};
const edited = { ...text, id: 3, edits: [{ target: 1, action: "omit" }] };

const view = (entries: readonly object[], docs: Record<string, object> = {}) =>
	({ conversation: { id: 1 }, entries, docs }) as unknown as ConversationView;

describe("images as references", () => {
	it("keeps an entry without images or edits, maps one with images, leaves edits out", () => {
		assert.equal(shownEntry(text as unknown as EntryRecord), text);
		const shown = shownEntry(shot as unknown as EntryRecord) as unknown as typeof shot;
		const reference = shown.model[0]!.content[1] as unknown as ImageReference;
		assert.deepEqual(reference, {
			type: "image",
			mimeType: "image/png",
			ref: { kind: "entry", entry: 2, message: 0, part: 1 },
			width: 2,
			height: 3,
		});
		assert.equal(shown.model[0]!.content[0], shot.model[0]!.content[0]);
		assert.equal("edits" in (shownEntry(edited as unknown as EntryRecord) as object), false);
	});

	it("maps each entry once across views and keeps the documents unless a queued input has an image", () => {
		const mapped = viewMapper();
		const docs = { "pi.live": {}, "pi.inbox": { items: [{ id: 7, content: "plain" }] } };
		const first = mapped(view([text, shot], docs)) as unknown as { entries: object[]; docs: object };
		const second = mapped(view([text, shot, edited], { ...docs })) as unknown as { entries: object[]; docs: object };
		assert.equal(first.entries[1], second.entries[1], "the mapped entry is kept");
		assert.equal(first.docs, docs);
		const queued = mapped(
			view([], {
				"pi.inbox": { items: [{ id: 9, content: [{ type: "image", data: PNG, mimeType: "image/png" }] }] },
			}),
		) as unknown as { docs: { "pi.inbox": { items: { content: ImageReference[] }[] } } };
		assert.deepEqual(queued.docs["pi.inbox"].items[0]!.content[0]!.ref, { kind: "queued", item: 9, part: 0 });
	});

	it("answers an image part's bytes and refuses a part that is no image", () => {
		const content = entryContent(shot as unknown as EntryRecord, { kind: "entry", entry: 2, message: 0, part: 1 });
		assert.equal(Buffer.from(imageBytes(content, 1)).toString("base64"), PNG);
		assert.throws(() => imageBytes(content, 0), /no image/);
		assert.throws(() => imageBytes("text", 0), /no image/);
	});
});
