// The scrollers' positions per entry as kept in session storage (`scrollers.ts`'s record, over `entry-positions.ts`'s
// `EntryRecord`, whose keeping and limits `entry-positions.test.ts` covers): under the chrome's own name, beside the
// main area's record; read back as written; an entry any page code mangled (not a list, a scroller not a place, two
// numbers, an end mark and a list of rows, a place step not a tag, a class and a whole index, a row not a key and a
// number; a record of the four-field form before rows were kept) reads as none. The scrollers in a
// browser: `entry-scrollers.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EntryPositions, type EntryStorage } from "../entry-positions.ts";
import { type KeptScroller, scrollerRecord } from "../scrollers.ts";

/** A `Storage` in memory. */
class FakeStorage implements EntryStorage {
	readonly items = new Map<string, string>();

	getItem(name: string): string | null {
		return this.items.get(name) ?? null;
	}

	setItem(name: string, value: string): void {
		this.items.set(name, value);
	}
}

const PANE: KeptScroller = [
	[
		["DIV", "app", 0],
		["DIV", "", 1],
	],
	300,
	0,
	false,
	[
		["row-4", -12],
		["row-5", 80],
	],
];

describe("the scrollers' record", () => {
	it("keeps an entry's scrollers under the chrome's name, beside the main area's positions", () => {
		const storage = new FakeStorage();
		const record = scrollerRecord(storage);
		new EntryPositions(storage).set("a", [800, 0]);
		record.set("a", [PANE]);
		assert.deepEqual(record.get("a"), [PANE]);
		assert.deepEqual(scrollerRecord(storage).get("a"), [PANE], "another frame reads it");
		assert.deepEqual([...storage.items.keys()], ["pi.chrome.scroll", "pi.chrome.scrollers"]);
	});

	it("reads a mangled entry as none, the others as written", () => {
		const storage = new FakeStorage();
		const broken = {
			list: { not: "a list" },
			place: [["DIV", 300, 0, false, []]],
			numbers: [[[], "300", 0, false, []]],
			end: [[[], 300, 0, 1, []]],
			short: [[[], 300, 0, false]],
			step: [[[["DIV", "app"]], 300, 0, false, []]],
			index: [[[["DIV", "app", 0.5]], 300, 0, false, []]],
			tag: [[[[1, "app", 0]], 300, 0, false, []]],
			rows: [[[], 300, 0, false, { not: "a list" }]],
			row: [[[], 300, 0, false, [["row-4"]]]],
			key: [[[], 300, 0, false, [[4, 0]]]],
			offset: [[[], 300, 0, false, [["row-4", "0"]]]],
		};
		storage.setItem("pi.chrome.scrollers", JSON.stringify({ ...broken, good: [PANE] }));
		const record = scrollerRecord(storage);
		for (const id of Object.keys(broken)) assert.equal(record.get(id), undefined, id);
		assert.deepEqual(record.get("good"), [PANE]);
	});
});
