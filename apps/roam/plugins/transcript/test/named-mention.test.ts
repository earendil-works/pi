// Which mention item a trigger's text names (`named-mention.ts`): an item is named by its label or its `typed` text, a
// folder's also without its slash; two items sharing a text name none; items stay seen after later queries; at a
// space, an item going on past it names none; a chip goes in place of the trigger's text only while the message still
// says it there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import type { Message, MessageChip } from "../chips.tsx";
import { type Naming, namedAtSpace, namedBy, noneSeen, seenWith, withChipAt } from "../named-mention.ts";

const agent: Naming = { key: "m /w/pi/packages/agent", label: "packages/agent/", typed: "~/pi/packages/agent/" };
const notes: Naming = { key: "m /w/notes", label: "notes" };
const notesFolder: Naming = { key: "m /w/notes-dir", label: "notes/" };
const anna: Naming = { key: "p anna", label: "Anna" };
const annaSmith: Naming = { key: "p anna-smith", label: "Anna Smith" };

describe("a text naming an item", () => {
	it("is its label or typed text, or a folder's without the slash", () => {
		const seen = seenWith(noneSeen<Naming>(), [agent]);
		assert.equal(namedBy(seen, "packages/agent/"), agent);
		assert.equal(namedBy(seen, "~/pi/packages/agent/"), agent);
		assert.equal(namedBy(seen, "~/pi/packages/agent"), agent, "a folder named without its slash");
		assert.equal(namedBy(seen, "packages/age"), undefined, "a start names nothing");
	});

	it("names none when two items share it, but the exact name wins over a folder's without its slash", () => {
		const other: Naming = { key: "m elsewhere", label: "packages/agent/" };
		assert.equal(namedBy(seenWith(noneSeen<Naming>(), [agent, other]), "packages/agent/"), undefined);
		const both = seenWith(noneSeen<Naming>(), [notes, notesFolder]);
		assert.equal(namedBy(both, "notes"), notes, "the file named exactly");
		assert.equal(namedBy(both, "notes/"), notesFolder);
	});

	it("stays named after later queries reported other items, and an item seen twice is one", () => {
		const first = seenWith(noneSeen<Naming>(), [agent]);
		const later = seenWith(first, [notes, agent]);
		assert.equal(namedBy(later, "~/pi/packages/agent"), agent);
		assert.equal(seenWith(later, [agent]), later, "nothing new: the same object");
	});
});

describe("a space after a text", () => {
	it("names its item, unless an item seen goes on past the space", () => {
		assert.equal(namedAtSpace(seenWith(noneSeen<Naming>(), [anna]), "Anna "), anna);
		assert.equal(namedAtSpace(seenWith(noneSeen<Naming>(), [anna, annaSmith]), "Anna "), undefined);
		assert.equal(namedAtSpace(seenWith(noneSeen<Naming>(), [anna]), "Anna"), undefined, "no space yet");
		assert.equal(namedAtSpace(seenWith(noneSeen<Naming>(), [anna]), " "), undefined, "no text");
	});
});

describe("a chip in place of the trigger's text", () => {
	const chip: MessageChip = { kind: "mention", id: "c1", label: "Anna", type: PartyMention.name, subject: null };
	const earlier: MessageChip = { kind: "paste", id: "p1", label: "3 lines", text: "a\nb\nc" };

	it("replaces the text where the message still says it, after an earlier chip too", () => {
		const value: Message = ["see ", earlier, " and @Anna now"];
		assert.deepEqual(withChipAt(value, { start: 10, end: 15, text: "@Anna" }, chip), [
			"see ",
			earlier,
			" and ",
			chip,
			" now",
		]);
		assert.deepEqual(withChipAt(["@Anna"], { start: 0, end: 5, text: "@Anna" }, chip), [chip]);
	});

	it("is none where the message says something else there", () => {
		assert.equal(withChipAt(["hi @Ann"], { start: 3, end: 8, text: "@Anna" }, chip), undefined);
		assert.equal(withChipAt([], { start: 0, end: 5, text: "@Anna" }, chip), undefined);
	});
});
