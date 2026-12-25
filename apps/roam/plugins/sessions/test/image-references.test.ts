// Images as references (`image-references.ts`): an entry with no image and no context edits is sent as it is (the same
// object); one with images gets references with their sizes, made once per entry (the next view keeps the object);
// context edits are left out; a view keeps its documents' object unless a queued input has an image; an image's bytes
// come back from its part, and a part that is no image is refused; an input's mentions' expansions go out emptied in
// their places (committed and queued), each saying what it held (a text's characters, an image) for the page's context
// estimate, the said text and a user image keeping theirs; a system message, in an entry of any kind, goes out without
// its text, saying its characters, its tools as they are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INPUT_ENTRY, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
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
			ref: { kind: "entry", entry: ids.entry(2), message: 0, part: 1 },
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
		const content = entryContent(shot as unknown as EntryRecord, {
			kind: "entry",
			entry: ids.entry(2),
			message: 0,
			part: 1,
		});
		assert.equal(Buffer.from(imageBytes(content, 1)).toString("base64"), PNG);
		assert.throws(() => imageBytes(content, 0), /no image/);
		assert.throws(() => imageBytes("text", 0), /no image/);
	});
});

describe("the queue and unchanged views", () => {
	// Astra, round 1 (must 8): a queued write carried its entry's image bytes to the page.
	it("sends a queued write as its id and mode only", () => {
		const write = { id: 8, mode: "write", entry: { kind: "custom.import", model: shot.model } };
		const mapped = viewMapper()(view([], { "pi.inbox": { items: [write] } })) as unknown as {
			docs: { "pi.inbox": { items: object[] } };
		};
		assert.deepEqual(mapped.docs["pi.inbox"].items, [{ id: 8, mode: "write" }]);
		assert.ok(!JSON.stringify(mapped).includes(PNG), "no image bytes");
	});

	// Astra, round 1 (counted should) and Opus S5: a token remapped the history and read a queued screenshot again.
	it("a view changing neither entries nor queue reuses their mappings: no image read again", () => {
		let reads = 0;
		const image = {
			type: "image",
			mimeType: "image/png",
			get data() {
				reads++;
				return PNG;
			},
		};
		const inbox = { items: [{ id: 1, mode: "steer", content: [image] }] };
		const entries = [text, shot];
		const map = viewMapper();
		const first = map(view(entries, { "pi.inbox": inbox })) as unknown as {
			entries: object[];
			docs: Record<string, unknown>;
		};
		reads = 0;
		const second = map(
			view(entries, { "pi.inbox": inbox, "pi.live": { generation: { attempt: 1 } } }),
		) as unknown as {
			entries: object[];
			docs: Record<string, unknown>;
		};
		assert.equal(reads, 0, "the queued screenshot wasn't read again");
		assert.equal(second.entries, first.entries, "the same mapped entries");
		assert.equal(second.docs["pi.inbox"], first.docs["pi.inbox"], "the same mapped queue");
	});

	// Page audit round 2 (sessions-subagents-1 M7): the cache key was kept before the mapping, so the next view (a token
	// changing only the documents) sent the previous transcript.
	it("maps entries again after a mapping that threw, never sending the previous ones", () => {
		let broken = true;
		const image = {
			type: "image",
			mimeType: "image/png",
			get data() {
				if (broken) throw new Error("unreadable");
				return PNG;
			},
		};
		const entry = { ...shot, model: [{ ...shot.model[0]!, content: [image] }] };
		const map = viewMapper();
		map(view([text]));
		const entries = [text, entry];
		assert.throws(() => map(view(entries)), /unreadable/);
		broken = false;
		const healed = map(view(entries, { "pi.live": {} })) as unknown as { entries: object[] };
		assert.equal(healed.entries.length, 2);
	});
});

describe("system messages", () => {
	it("go out without content and sections, saying the characters the model reads; the tools stay", () => {
		const toolsAdded = [{ name: "read", description: "Reads", parameters: {} }];
		const sections = { rules: "<rules>\nbe kind\n</rules>", gone: null, where: "here" };
		const system = (content: unknown) => ({
			id: 5,
			conversationId: 1,
			kind: "pi.system",
			model: [{ role: "system", content, sections, toolsAdded, timestamp: 5 }],
		});
		const shown = (content: unknown) =>
			(shownEntry(system(content) as unknown as EntryRecord) as unknown as { model: object[] }).model;
		const chars = `${sections.rules}\n\nhere`.length;
		assert.deepEqual(shown(""), [
			{ role: "system", content: "", toolsAdded, timestamp: 5, emptied: { type: "text", chars } },
		]);
		const blocks = [
			{ type: "text", text: "a" },
			{ type: "text", text: "b" },
		];
		assert.deepEqual(shown(blocks), [
			{ role: "system", content: "", toolsAdded, timestamp: 5, emptied: { type: "text", chars: 5 + chars } },
		]);
	});

	it("go out so in an entry of any kind, its other messages as they are; the entry is mapped once", () => {
		const said = { role: "user", content: "the note", timestamp: 6 };
		const reset = {
			id: 6,
			conversationId: 1,
			kind: "pi.reset",
			model: [said, { role: "system", content: "secret", timestamp: 6 }],
		};
		const mapped = viewMapper();
		const [first] = (mapped(view([reset])) as unknown as { entries: (typeof reset)[] }).entries;
		assert.equal(first!.model[0], said);
		assert.deepEqual(first!.model[1], {
			role: "system",
			content: "",
			timestamp: 6,
			emptied: { type: "text", chars: 6 },
		});
		const second = mapped(view([reset, text])) as unknown as { entries: object[] };
		assert.equal(second.entries[0], first, "the next view keeps the mapped entry");
		assert.equal(second.entries[1], text, "an entry without a system message is sent as it is");
	});
});

describe("mentions' expansions", () => {
	/** An input of the said text, a user image, and one mention's three expansion blocks (one an image). */
	const content = [
		{ type: "text", text: '<sender kind="person" person="p1" name="Ann"/>' },
		{ type: "text", text: "@Plan and this" },
		{ type: "image", data: PNG, mimeType: "image/png" },
		{ type: "text", text: '<mention n="1" type="test__note" note="n1" label="Plan">' },
		{ type: "image", data: PNG, mimeType: "image/png" },
		{ type: "text", text: "</mention>" },
	];
	const data = {
		author: { kind: "person", person: "p1", name: "Ann" },
		mentions: [
			{ type: "test.note", subject: { id: "n1" }, label: "Plan", at: 0, end: 5, blocks: 3, outcome: "expanded" },
		],
	};
	const input = {
		id: 4,
		conversationId: 1,
		kind: INPUT_ENTRY,
		data,
		model: [{ role: "user", content, timestamp: 4 }],
	};
	/** The expansion's blocks as sent: empty text, each saying what it held (a text's characters, an image), no text. */
	const EMPTIED = [
		{ type: "text", text: "", emptied: { type: "text", chars: content[3]!.text!.length } },
		{ type: "text", text: "", emptied: { type: "image" } },
		{ type: "text", text: "", emptied: { type: "text", chars: "</mention>".length } },
	];

	it("empties a committed input's expansion blocks in their places; the said text and the user image keep theirs", () => {
		const shown = shownEntry(input as unknown as EntryRecord) as unknown as typeof input;
		const parts = shown.model[0]!.content as readonly object[];
		assert.equal(parts.length, content.length, "every block keeps its place");
		assert.deepEqual(parts.slice(3), EMPTIED, "the expansion's blocks, image included, emptied, their sizes kept");
		assert.deepEqual((parts[2] as ImageReference).ref, { kind: "entry", entry: ids.entry(4), message: 0, part: 2 });
		assert.deepEqual(saidParts(parts, input).slice(0, 1), [{ type: "text", text: "@Plan and this" }]);
	});

	it("empties a queued input's expansion blocks, in the view's entries and its inbox alike", () => {
		const mapped = viewMapper();
		const queued = { id: 9, mode: "followUp", content, entry: { kind: INPUT_ENTRY, data } };
		const shown = mapped(view([input], { "pi.inbox": { items: [queued] } })) as unknown as {
			entries: { model: { content: object[] }[] }[];
			docs: { "pi.inbox": { items: { content: object[] }[] } };
		};
		assert.deepEqual(shown.entries[0]!.model[0]!.content.slice(3), EMPTIED);
		const items = shown.docs["pi.inbox"].items;
		assert.deepEqual(items[0]!.content.slice(3), EMPTIED);
		assert.deepEqual((items[0]!.content[2] as ImageReference).ref, { kind: "queued", item: 9, part: 2 });
	});
});
