// Reads original Durable entries with exact ids, neighbors, bounded pages and context tails.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	type Conversation,
	createModels,
	createRegistry,
	type EntryId,
	Harness,
	MemoryStorage,
} from "@earendil-works/pi-roam/v1/worker";
import { rangeCursor, readEntries } from "../history-read.ts";

let durable: Harness;
let root: Conversation;
let committed: EntryId[];

beforeEach(async () => {
	durable = await Harness.open(new MemoryStorage(), { models: createModels(), registry: createRegistry() }, context);
	root = await durable.root(context);
	committed = await root.commit(async (tx) => {
		const ids: EntryId[] = [];
		for (let n = 1; n <= 8; n++) {
			const record = await tx.appendEntry(root.id, {
				kind: n === 8 ? "pi.compaction" : "pi.user",
				model: [{ role: "user", content: `message ${n}`, timestamp: 0 }],
				...(n === 8 ? { head: ids[5] } : {}),
			});
			ids.push(record.id);
		}
		return ids;
	}, context);
});

afterEach(async () => durable.close(context));

it("uses exact ids for around zero, deduplicates neighbors and does not read another conversation", async () => {
	const other = await durable.commit((tx) => tx.createConversation({ ownership: { kind: "ownerless" } }), context);
	const foreign = await durable.commit((tx) => tx.appendEntry(other.id, { kind: "test.marker" }), context);
	const exact = await root.commit(
		(tx) => readEntries(tx, root.id, { mode: "items", entries: [committed[2]!], around: 0 }),
		context,
	);
	assert.deepEqual(
		exact.records.map(({ id }) => id),
		[committed[2]],
	);
	const near = await root.commit(
		(tx) =>
			readEntries(tx, root.id, { mode: "items", entries: [committed[2]!, committed[3]!, foreign.id], around: 1 }),
		context,
	);
	assert.deepEqual(
		near.records.map(({ id }) => id),
		committed.slice(1, 5),
	);
	assert.equal(near.note, `Not in this conversation: #${foreign.id}.`);
});

it("continues a range without skipping entries or losing the upper bound", async () => {
	const first = await root.commit(
		(tx) => readEntries(tx, root.id, { mode: "range", from: committed[1]!, to: committed[5]!, limit: 3 }),
		context,
	);
	assert.deepEqual(
		first.records.map(({ id }) => id),
		committed.slice(1, 4),
	);
	assert.ok(first.next);
	const cursor = rangeCursor(first.next, first.to);
	const second = await root.commit((tx) => readEntries(tx, root.id, { mode: "range", cursor, limit: 3 }), context);
	assert.deepEqual(
		second.records.map(({ id }) => id),
		committed.slice(4, 6),
	);
	assert.equal(second.next, undefined);
	await assert.rejects(
		root.commit((tx) => readEntries(tx, root.id, { mode: "range", cursor: "bad" }), context),
		/invalid range cursor/,
	);
});

it("takes the tail from before the head, not before where the compaction marker was appended", async () => {
	const tail = await root.commit((tx) => readEntries(tx, root.id, { mode: "tail", count: 3 }), context);
	assert.equal(tail.boundary, committed[5]);
	assert.deepEqual(
		tail.records.map(({ id }) => id),
		committed.slice(2, 5),
	);
});
