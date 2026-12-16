// The person's key entries as the editor changes them (`key-entries.ts`): + adds to `add` (or brings back a key the
// person removed), × takes their own out of `add` and puts a lower layer's into `remove`, Restore takes it out of
// `remove`, Reset deletes the entry, an entry left empty goes; keys compare by their text written back; a value typed
// or imported is checked whole; what an import changes, per command, a key's args (structurally) and flag included.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	changesBetween,
	readEntries,
	withKey,
	withKeyRemoved,
	withKeyRestored,
	withoutEntry,
	withoutOwnKey,
} from "../key-entries.ts";

const T = "acme.terminal";

describe("the person's entries changed", () => {
	it("adds a key, once, and brings back one the person removed by leaving `remove`", () => {
		assert.deepEqual(withKey({}, T, "mod+t"), { [T]: { add: ["mod+t"] } });
		const added = withKey({}, T, "mod+t");
		assert.equal(withKey(added, T, "mod+t"), added, "a key there already changes nothing");
		assert.deepEqual(withKey({ [T]: { remove: ["shift+mod+t"] } }, T, "mod+shift+t"), {}, "by its text written back");
	});

	it("takes the person's own key out of `add`, a lower layer's into `remove`, and Restore out of it", () => {
		assert.deepEqual(withoutOwnKey({ [T]: { add: ["mod+t", { key: "mod+y" }] } }, T, "mod+y"), {
			[T]: { add: ["mod+t"] },
		});
		assert.deepEqual(withoutOwnKey({ [T]: { add: ["mod+t"] } }, T, "mod+t"), {}, "an entry left empty goes");
		assert.deepEqual(withKeyRemoved({}, T, "mod+shift+t"), { [T]: { remove: ["mod+shift+t"] } });
		assert.deepEqual(withKeyRestored({ [T]: { add: ["mod+t"], remove: ["mod+shift+t"] } }, T, "mod+shift+t"), {
			[T]: { add: ["mod+t"] },
		});
	});

	it("resets a command: its entry deleted", () => {
		assert.deepEqual(withoutEntry({ [T]: { add: ["mod+t"] }, other: { remove: ["f2"] } }, T), {
			other: { remove: ["f2"] },
		});
	});
});

describe("a value typed or imported", () => {
	it("reads entries, dropping $schema, and refuses what isn't one", () => {
		assert.deepEqual(
			readEntries('{ "$schema": "x", "a.b": { "add": ["mod+t", { "key": "f2", "inKeptViews": true }] } }'),
			{
				kind: "entries",
				entries: { "a.b": { add: ["mod+t", { key: "f2", inKeptViews: true }] } },
			},
		);
		for (const text of [
			"[",
			"[]",
			'{ "a.b": [] }',
			'{ "a.b": { "add": ["mod+nope"] } }',
			'{ "a.b": { "drop": [] } }',
		])
			assert.equal(readEntries(text).kind, "invalid", text);
	});

	it("sees a change of a key's args or flag alone, and none where only the writing differs", () => {
		const before = { a: { add: [{ key: "mod+shift+t", args: { n: 1, list: [1, 2] } }] } };
		assert.equal(
			changesBetween(before, { a: { add: [{ key: "mod+shift+t", args: { n: 1, list: [1, 3] } }] } }).length,
			1,
		);
		assert.equal(
			changesBetween(before, {
				a: { add: [{ key: "mod+shift+t", args: { n: 1, list: [1, 2] }, inKeptViews: true }] },
			}).length,
			1,
		);
		assert.deepEqual(
			changesBetween(before, { a: { add: [{ key: "shift+mod+t", args: { list: [1, 2], n: 1 } }] } }),
			[],
		);
	});

	it("says what replacing one value with another changes, per command", () => {
		assert.deepEqual(
			changesBetween(
				{ a: { add: ["mod+t"] }, b: { remove: ["f2"] } },
				{ a: { add: ["mod+t"] }, c: { add: ["f3"] } },
			),
			[
				{ command: "b", before: { remove: ["f2"] }, after: undefined },
				{ command: "c", before: undefined, after: { add: ["f3"] } },
			],
		);
	});
});
