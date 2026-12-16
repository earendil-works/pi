// The canvas store (`CanvasStore`) on its own, as server code calls it: an add stacks its items above the board's, in
// order, by its author, and answers the ids taken, an id already there taken as it is (a retried add, the same id twice
// in one call); a board holds `ITEMS_MAX` items and `POINTS_MAX` pencil points, an add past either refused whole, and
// an erase gives its room back; a stroke's coordinates pair up; each change names what it changes and answers what it
// applied (a box, a look's given fields, a text's words, the stacking order to the front or the back), an item that
// isn't there skipped; a snapshot keeps the items as they were (the list reading none of them), `SNAPSHOTS_MAX` a
// board, the oldest first; `TEXT_TOTAL_MAX` characters of text and `SNAPSHOT_BYTES_MAX` bytes of snapshots a board,
// each refused past and given back; a clear keeps the stacking order going and the snapshots, a drop forgets the board and its
// snapshots, and both are safe to repeat; an erased item restored as it was (author, stacking position), once, never
// after a clear, the newest `ERASED_MAX` erased kept;
// one board's writes leave another's items alone.
//
// One server for the file: every case works on boards of its own.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { ids, type KindServer, kindServer, refused } from "@earendil-works/p4/v1/testing";
import {
	type BoardId,
	BoardKind,
	ERASED_MAX,
	ITEMS_MAX,
	ITEMS_PER_CALL,
	type ItemBody,
	type ItemId,
	type NewItem,
	POINTS_MAX,
	SNAPSHOTS_MAX,
	STROKE_POINTS_MAX,
	TEXT_MAX,
	TEXT_TOTAL_MAX,
} from "../contract.ts";
import canvasServer from "../server.ts";
import { CanvasStore } from "../store.ts";

/** A person as an author. */
const ANN = { kind: "person", person: ids.person("ann") } as const;

/** A session's agents as an author. */
const AGENTS = { kind: "agent", session: ids.session("s1") } as const;

let n: KindServer<typeof BoardKind>;
let store: Reference<typeof CanvasStore>;
let boards = 0;

before(async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	n = await kindServer({ name: "pi.canvas", root, server: canvasServer }, BoardKind, context);
	store = await n.host.get(CanvasStore, {}, context);
});

after(() => n?.close());

/** A board of the case's own. */
const board = (): BoardId => ids.thing(`b${++boards}`, BoardKind);

/** An item id as a page mints one: the test names its own. */
const item = (name: string) => name as ItemId;

/** A rectangle item `id` at `x`, 10 by 10. */
function rect(id: string, x = 0): NewItem {
	return {
		id: item(id),
		x,
		y: 0,
		w: 10,
		h: 10,
		rotation: 0,
		style: { color: "ink", stroke: "medium", fill: "none" },
		body: { kind: "rect" },
	};
}

/** A pencil stroke `id` of `points` points. */
function stroke(id: string, points: number): NewItem {
	const body: ItemBody = { kind: "pencil", points: Array.from({ length: 2 * points }, (_, i) => (i % 7) / 7) };
	return { ...rect(id), body };
}

/** Board `on`'s items, by `z`: their ids. */
async function onBoard(on: BoardId): Promise<string[]> {
	return (await store.items.ofBoard.page({ board: on }, ITEMS_MAX + 10, context)).items.map(({ id }) => id);
}

/** Board `on`'s items as stored, by `z`. */
async function rows(on: BoardId) {
	return (await store.items.ofBoard.page({ board: on }, ITEMS_MAX + 10, context)).items;
}

describe("an add", () => {
	it("stacks its items above the board's, in order, by its author, and answers their ids", async () => {
		const b = board();
		assert.deepEqual(await store.add({ board: b, items: [rect("a"), rect("b")], author: ANN }, context), ["a", "b"]);
		await store.add({ board: b, items: [rect("c")], author: AGENTS }, context);
		const stored = await rows(b);
		assert.deepEqual(
			stored.map(({ id, author }) => [id, author.kind]),
			[
				["a", "person"],
				["b", "person"],
				["c", "agent"],
			],
		);
		assert.ok(stored[0]!.z < stored[1]!.z && stored[1]!.z < stored[2]!.z, "each above the last");
	});

	it("takes an id already on the board as it is: a retried add changes nothing, the same id twice is one item", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a", 0)], author: ANN }, context);
		assert.deepEqual(
			await store.add({ board: b, items: [rect("a", 99), rect("b"), rect("b", 5)], author: AGENTS }, context),
			["a", "b"],
		);
		const stored = await rows(b);
		assert.deepEqual(
			stored.map(({ id, x, author }) => [id, x, author.kind]),
			[
				["a", 0, "person"],
				["b", 0, "agent"],
			],
		);
	});

	it("refuses a stroke whose coordinates don't pair up, adding nothing", async () => {
		const b = board();
		const odd: NewItem = { ...rect("odd"), body: { kind: "pencil", points: [0, 0, 1, 1, 0.5] } };
		await refused(store.add({ board: b, items: [rect("a"), odd], author: ANN }, context), "invalid");
		assert.deepEqual(await onBoard(b), []);
	});
});

describe("a board's bounds", () => {
	it("hold `ITEMS_MAX` items: an add past them is refused whole, an erase gives room back", async () => {
		const b = board();
		for (let call = 0; call < ITEMS_MAX / ITEMS_PER_CALL; call++) {
			const items = Array.from({ length: ITEMS_PER_CALL }, (_, i) => rect(`i${call * ITEMS_PER_CALL + i}`));
			await store.add({ board: b, items, author: ANN }, context);
		}
		await refused(store.add({ board: b, items: [rect("over")], author: ANN }, context), "invalid", "fullItems");
		assert.equal((await onBoard(b)).length, ITEMS_MAX);
		await store.erase({ board: b, items: [item("i0")] }, context);
		assert.deepEqual(await store.add({ board: b, items: [rect("fits")], author: ANN }, context), ["fits"]);
	});

	it("hold `POINTS_MAX` pencil points over all strokes: an add past them is refused whole, an erase gives room back", async () => {
		const b = board();
		const strokes = POINTS_MAX / STROKE_POINTS_MAX;
		for (let at = 0; at < strokes; at += 10) {
			const items = Array.from({ length: 10 }, (_, i) => stroke(`s${at + i}`, STROKE_POINTS_MAX));
			await store.add({ board: b, items, author: ANN }, context);
		}
		await refused(
			store.add({ board: b, items: [rect("box"), stroke("over", 2)], author: ANN }, context),
			"invalid",
			"fullPoints",
		);
		assert.equal((await onBoard(b)).length, strokes, "the box with it added nothing");
		assert.deepEqual(
			await store.add({ board: b, items: [rect("box")], author: ANN }, context),
			["box"],
			"a box has no points",
		);
		await store.erase({ board: b, items: [item("s0")] }, context);
		assert.deepEqual(await store.add({ board: b, items: [stroke("fits", 2)], author: ANN }, context), ["fits"]);
	});
});

describe("a board's text and snapshot budgets", () => {
	/** A text item `id` of `chars` characters. */
	const text = (id: string, chars: number): NewItem => ({
		...rect(id),
		body: { kind: "text", text: "a".repeat(chars), size: 20 },
	});

	it("hold `TEXT_TOTAL_MAX` characters of text: an add or a retext past them refused, an erase gives room back", async () => {
		const b = board();
		const count = TEXT_TOTAL_MAX / TEXT_MAX;
		await store.add(
			{ board: b, items: Array.from({ length: count }, (_, i) => text(`t${i}`, TEXT_MAX)), author: ANN },
			context,
		);
		await refused(store.add({ board: b, items: [text("over", 1)], author: ANN }, context), "invalid", "fullText");
		await store.erase({ board: b, items: [item("t0")] }, context);
		await store.add({ board: b, items: [text("short", 10), text("fill", TEXT_MAX - 10)], author: ANN }, context);
		await refused(
			store.retext({ board: b, item: item("short"), text: "a".repeat(11) }, context),
			"invalid",
			"fullText",
		);
		assert.equal(await store.retext({ board: b, item: item("short"), text: "b".repeat(5) }, context), true);
	});

	it("keep `SNAPSHOT_BYTES_MAX` bytes of snapshots: one more refused, a removal gives room back", async () => {
		const b = board();
		const strokes = POINTS_MAX / STROKE_POINTS_MAX;
		for (let at = 0; at < strokes; at += 10) {
			const items = Array.from({ length: 10 }, (_, i) => stroke(`s${at + i}`, STROKE_POINTS_MAX));
			await store.add({ board: b, items, author: ANN }, context);
		}
		const taken = [];
		for (;;) {
			const next = await store
				.takeSnapshot({ board: b, name: "full", by: ANN }, context)
				.catch((error: unknown) => error);
			if (typeof next !== "string") {
				await refused(Promise.reject(next), "invalid", "fullSnapshotBytes");
				break;
			}
			taken.push(next);
		}
		assert.ok(taken.length > 1 && taken.length < SNAPSHOTS_MAX, `${taken.length} full boards fit`);
		await store.removeSnapshot({ board: b, snapshot: taken[0]! as never }, context);
		await store.takeSnapshot({ board: b, name: "again", by: ANN }, context);
	});
});

describe("a change", () => {
	it("moves, resizes and rotates the items there, skipping one that isn't, and answers those applied", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a"), rect("b")], author: ANN }, context);
		const box = { x: 5, y: 6, w: 7, h: 8, rotation: 1 };
		assert.deepEqual(
			await store.transform(
				{
					board: b,
					placements: [
						{ item: item("gone"), ...box },
						{ item: item("b"), ...box },
					],
				},
				context,
			),
			["b"],
		);
		const [a, moved] = await rows(b);
		assert.deepEqual([a!.x, moved!.x, moved!.y, moved!.w, moved!.h, moved!.rotation], [0, 5, 6, 7, 8, 1]);
	});

	it("changes only the fields of a look it is given", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a")], author: ANN }, context);
		assert.deepEqual(
			await store.restyle({ board: b, items: [item("a"), item("gone")], style: { color: "red" } }, context),
			["a"],
		);
		await store.restyle({ board: b, items: [item("a")], style: { fill: "tint" } }, context);
		assert.deepEqual((await rows(b))[0]!.style, { color: "red", stroke: "medium", fill: "tint" });
	});

	it("changes a text's words; refuses an item that is no text, and answers false for one that isn't there", async () => {
		const b = board();
		const text: NewItem = { ...rect("t"), body: { kind: "text", text: "Hi", size: 24 } };
		await store.add({ board: b, items: [text, rect("box")], author: ANN }, context);
		assert.equal(await store.retext({ board: b, item: item("t"), text: "Hello" }, context), true);
		assert.deepEqual((await rows(b))[0]!.body, { kind: "text", text: "Hello", size: 24 });
		await refused(store.retext({ board: b, item: item("box"), text: "x" }, context), "invalid", "notText");
		assert.equal(await store.retext({ board: b, item: item("gone"), text: "x" }, context), false);
	});

	it("brings items to the front or sends them to the back, in the order given", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a"), rect("b"), rect("c"), rect("d")], author: ANN }, context);
		assert.deepEqual(await store.reorder({ board: b, items: [item("b"), item("a")], to: "front" }, context), [
			"b",
			"a",
		]);
		assert.deepEqual(await onBoard(b), ["c", "d", "b", "a"]);
		await store.reorder({ board: b, items: [item("a"), item("d")], to: "back" }, context);
		assert.deepEqual(await onBoard(b), ["a", "d", "c", "b"]);
		await store.add({ board: b, items: [rect("e")], author: ANN }, context);
		assert.equal((await onBoard(b)).at(-1), "e", "a new item above the ones brought to the front");
	});

	it("erases anyone's items, answering those removed", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a")], author: ANN }, context);
		await store.add({ board: b, items: [rect("b")], author: AGENTS }, context);
		assert.deepEqual(await store.erase({ board: b, items: [item("a"), item("b"), item("gone")] }, context), [
			"a",
			"b",
		]);
		assert.deepEqual(await onBoard(b), []);
	});
});

describe("an erased item", () => {
	it("comes back as it was: its author and its place in the stacking order", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a"), rect("b"), rect("c")], author: ANN }, context);
		await store.erase({ board: b, items: [item("b")] }, context);
		await store.add({ board: b, items: [rect("d")], author: { kind: "server" } }, context);
		assert.deepEqual(await store.restore({ board: b, items: [item("b")] }, context), ["b"]);
		const back = (await rows(b)).find(({ id }) => id === "b");
		assert.deepEqual([back?.z, back?.author], [1, ANN]);
		assert.deepEqual(await onBoard(b), ["a", "b", "c", "d"], "under the item added after its erase");
	});

	it("comes back once for two restores, and not at all while it is on the board again", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a")], author: ANN }, context);
		await store.erase({ board: b, items: [item("a")] }, context);
		assert.deepEqual(await store.restore({ board: b, items: [item("a")] }, context), ["a"]);
		assert.deepEqual(await store.restore({ board: b, items: [item("a")] }, context), [], "the second does nothing");
		assert.deepEqual(await onBoard(b), ["a"]);
	});

	it("is not kept by a clear: nothing comes back after it", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a")], author: ANN }, context);
		await store.erase({ board: b, items: [item("a")] }, context);
		await store.clear({ board: b }, context);
		assert.deepEqual(await store.restore({ board: b, items: [item("a")] }, context), []);
	});

	it("is kept for the newest erased only: past the bound the oldest erased goes", async () => {
		const b = board();
		const many = Array.from({ length: ERASED_MAX + 1 }, (_, i) => rect(`r${i}`));
		for (let at = 0; at < many.length; at += ITEMS_PER_CALL) {
			const part = many.slice(at, at + ITEMS_PER_CALL);
			await store.add({ board: b, items: part, author: ANN }, context);
			await store.erase({ board: b, items: part.map(({ id }) => id) }, context);
		}
		assert.deepEqual(await store.restore({ board: b, items: [item("r0")] }, context), [], "the oldest went");
		assert.deepEqual(await store.restore({ board: b, items: [item(`r${ERASED_MAX}`)] }, context), [`r${ERASED_MAX}`]);
	});
});

describe("a snapshot", () => {
	it("keeps the board's items as they were, by `z`, whatever the board does since; the list reads no items", async () => {
		const b = board();
		await store.add({ board: b, items: [rect("a"), rect("b")], author: ANN }, context);
		const snapshot = await store.takeSnapshot({ board: b, name: "First", by: ANN }, context);
		await store.erase({ board: b, items: [item("a")] }, context);
		await store.add({ board: b, items: [rect("c")], author: ANN }, context);
		const read = await store.readSnapshot({ board: b, snapshot }, context);
		assert.deepEqual([read.name, read.by, read.items.map(({ id }) => id)], ["First", ANN, ["a", "b"]]);
		const [listed] = (await store.snapshots.ofBoard.page({ board: b }, 10, context)).items;
		assert.deepEqual([listed?.snapshot, listed?.items], [snapshot, 2]);
	});

	it("is kept `SNAPSHOTS_MAX` times a board, the oldest first: one more refused until one is removed", async () => {
		const b = board();
		const taken = [];
		for (let i = 0; i < SNAPSHOTS_MAX; i++)
			taken.push(await store.takeSnapshot({ board: b, name: `s${i}`, by: ANN }, context));
		await refused(store.takeSnapshot({ board: b, name: "over", by: ANN }, context), "invalid", "fullSnapshots");
		const listed = (await store.snapshots.ofBoard.page({ board: b }, SNAPSHOTS_MAX + 1, context)).items;
		assert.deepEqual(
			listed.map(({ snapshot }) => snapshot),
			taken,
			"the oldest first",
		);
		await store.removeSnapshot({ board: b, snapshot: taken[0]! }, context);
		await store.removeSnapshot({ board: b, snapshot: taken[0]! }, context);
		await store.takeSnapshot({ board: b, name: "fits", by: ANN }, context);
		await refused(store.readSnapshot({ board: b, snapshot: taken[0]! }, context), "invalid", "noSnapshot");
	});
});

describe("a clear and a drop", () => {
	it("clear the board's items only (a clear keeps its snapshots), the next item still above every earlier one; both safe to repeat", async () => {
		const [b, other] = [board(), board()];
		await store.add({ board: b, items: [rect("a"), rect("b")], author: ANN }, context);
		await store.takeSnapshot({ board: b, name: "kept", by: ANN }, context);
		await store.add({ board: other, items: [rect("x")], author: ANN }, context);
		const [, top] = await rows(b);
		await store.clear({ board: b }, context);
		await store.clear({ board: b }, context);
		assert.deepEqual(await onBoard(b), []);
		assert.equal((await store.snapshots.ofBoard.page({ board: b }, 10, context)).items.length, 1, "kept by a clear");
		await store.add({ board: b, items: [rect("c")], author: ANN }, context);
		assert.ok((await rows(b))[0]!.z > top!.z, "the stacking order goes on");
		await store.drop({ board: b }, context);
		await store.drop({ board: b }, context);
		assert.deepEqual(await onBoard(b), []);
		assert.equal((await store.snapshots.ofBoard.page({ board: b }, 10, context)).items.length, 0, "gone with a drop");
		assert.deepEqual(await onBoard(other), ["x"], "another board's items stay");
	});
});
