// The main area's positions per history entry (`entry-positions.ts`) over a fake `Storage`: one record (under the
// chrome's name), each write merged into what is stored (another frame of the origin in the tab keeps its entries), the
// latest 100 kept, the oldest dropped first, an entry written again the latest, a position moved to the entry a replace
// put in its place; a record any page code mangled reads as none, its broken entries (no two finite numbers) skipped;
// where storage refuses or is full, the position is the frame's own (the latest 100 there too), and a later write
// storage takes makes it the record's again; without storage, a position is the frame's own.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EntryPositions, type EntryStorage } from "../entry-positions.ts";
import { chromePlugin } from "../plugin.ts";

/** A `Storage` that refuses (throws) while `refusing` is set. */
class FakeStorage implements EntryStorage {
	readonly items = new Map<string, string>();
	refusing = false;

	getItem(name: string): string | null {
		return this.items.get(name) ?? null;
	}

	setItem(name: string, value: string): void {
		if (this.refusing) throw new DOMException("full", "QuotaExceededError");
		this.items.set(name, value);
	}
}

const RECORD = chromePlugin.id("scroll");

/** The ids of the stored record, oldest first. */
function stored(storage: FakeStorage): readonly string[] {
	return Object.keys(JSON.parse(storage.items.get(RECORD) ?? "{}"));
}

describe("the positions per entry", () => {
	it("keeps each entry's position in one record, merged with what another frame wrote", () => {
		const storage = new FakeStorage();
		const one = new EntryPositions(storage);
		const two = new EntryPositions(storage);
		one.set("a", [800, 0]);
		two.set("b", [350, 20]);
		assert.deepEqual(one.get("a"), [800, 0]);
		assert.deepEqual(one.get("b"), [350, 20], "one frame reads another's");
		assert.deepEqual(two.get("a"), [800, 0], "another frame's write keeps the first frame's entry");
		// Adaptation review round 1: a name in the space plugins share is the plugin's own (names.md).
		assert.deepEqual([...storage.items.keys()], ["p4.chrome.scroll"], "the record under the chrome's name");
		assert.equal(one.get("c"), undefined);
	});

	it("keeps the latest 100 positions, an entry written again the latest", () => {
		const storage = new FakeStorage();
		const positions = new EntryPositions(storage);
		for (let index = 0; index < 100; index++) positions.set(`e${index}`, [index, 0]);
		positions.set("e0", [5, 0]);
		positions.set("new", [1, 0]);
		const ids = stored(storage);
		assert.equal(ids.length, 100);
		assert.equal(positions.get("e1"), undefined, "the oldest dropped");
		assert.deepEqual(positions.get("e0"), [5, 0], "written again, kept");
		assert.deepEqual(ids.slice(-2), ["e0", "new"]);
	});

	it("reads a mangled record as none, and skips its broken entries", () => {
		const storage = new FakeStorage();
		const positions = new EntryPositions(storage);
		for (const text of ["not json", "null", "[1,2]", '"text"']) {
			storage.items.set(RECORD, text);
			assert.equal(positions.get("a"), undefined, text);
		}
		storage.items.set(RECORD, '{"a":[1,2],"b":"x","c":[1],"d":["1",2],"e":null,"f":[1e309,0]}');
		assert.deepEqual(positions.get("a"), [1, 2]);
		for (const id of ["b", "c", "d", "e", "f"]) assert.equal(positions.get(id), undefined, `broken entry ${id}`);
		positions.set("g", [3, 4]);
		assert.deepEqual(stored(storage), ["a", "g"], "a write keeps the good entries only");
	});

	it("keeps a position storage refuses as the frame's own, until storage takes a write again", () => {
		const storage = new FakeStorage();
		const positions = new EntryPositions(storage);
		storage.refusing = true;
		positions.set("a", [800, 0]);
		assert.deepEqual(positions.get("a"), [800, 0], "the frame's own");
		assert.equal(new EntryPositions(storage).get("a"), undefined, "not another frame's");
		storage.refusing = false;
		positions.set("a", [900, 0]);
		assert.deepEqual(new EntryPositions(storage).get("a"), [900, 0], "the record's again");
		assert.deepEqual(positions.get("a"), [900, 0]);
	});

	it("moves a position to the entry a replace put in its place, in one write", () => {
		const storage = new FakeStorage();
		const positions = new EntryPositions(storage);
		positions.set("a", [800, 0]);
		positions.set("b", [100, 0]);
		positions.move("a", "c");
		assert.equal(positions.get("a"), undefined, "the replaced entry's position gone");
		assert.deepEqual(positions.get("c"), [800, 0]);
		assert.deepEqual(stored(storage), ["b", "c"]);
		positions.move("none", "d");
		assert.equal(positions.get("d"), undefined, "nothing to move");
	});

	it("keeps the latest 100 positions as the frame's own too", () => {
		const storage = new FakeStorage();
		storage.refusing = true;
		const positions = new EntryPositions(storage);
		for (let index = 0; index < 101; index++) positions.set(`e${index}`, [index, 0]);
		assert.equal(positions.get("e0"), undefined, "the frame's oldest dropped");
		assert.deepEqual(positions.get("e100"), [100, 0]);
	});

	it("keeps a position as the frame's own without storage", () => {
		const positions = new EntryPositions(undefined);
		positions.set("a", [800, 10]);
		assert.deepEqual(positions.get("a"), [800, 10]);
	});
});
