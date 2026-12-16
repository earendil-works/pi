// Where a config value comes from (`src/config/config-origin.ts`): the strongest layer setting a pointer and its last
// source setting it (a drop-in after the file; an array a later source replaced is that source's), a held value while a
// layer is unreadable, none where nothing sets it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/chord/json";
import type { ConfigState } from "../../src/config/config-file.ts";
import { configOrigin } from "../../src/config/config-origin.ts";

const file = (path: string) => ({ kind: "file", path }) as const;

const STATE: ConfigState<JsonValue, JsonValue> = {
	name: "pi.json",
	generation: 1,
	layers: {
		admin: {
			kind: "read",
			value: { kinds: { a: { lock: true } }, deny: ["x"] },
			sources: [
				{ source: file("/etc/pi/pi.json"), value: { deny: ["x"] }, kept: false },
				{ source: file("/etc/pi/pi.d/10.json"), value: { kinds: { a: { lock: true } } }, kept: false },
			],
		},
		pi: {
			kind: "unreadable",
			problems: [],
			held: { value: { port: 9000 }, sources: [{ source: file("/c/pi.json"), value: { port: 9000 }, kept: false }] },
		},
	},
	problems: [],
};

describe("a config value's origin", () => {
	it("is the strongest layer setting it and its last source setting it", () => {
		assert.deepEqual(configOrigin(STATE, "/kinds/a/lock"), { layer: "admin", source: file("/etc/pi/pi.d/10.json") });
		assert.deepEqual(configOrigin(STATE, "/deny/0"), { layer: "admin", source: file("/etc/pi/pi.json") });
	});

	it("is a held value's while its layer is unreadable, and none where nothing sets it", () => {
		assert.deepEqual(configOrigin(STATE, "/port"), { layer: "pi", source: file("/c/pi.json") });
		assert.equal(configOrigin(STATE, "/kinds/b"), undefined);
		assert.deepEqual(configOrigin(STATE, "/port", ["pi", "admin"]), { layer: "pi", source: file("/c/pi.json") });
	});

	// Astra, code review: an item of an array a later source replaced was ascribed to the source that had it.
	it("is the source whose array replaced the one before, and none for an item no array has now", () => {
		const replaced = (later: JsonValue): ConfigState<JsonValue, JsonValue> => ({
			...STATE,
			layers: {
				admin: {
					kind: "read",
					value: { keys: later },
					sources: [
						{ source: file("/etc/pi/a.json"), value: { keys: ["f1"] }, kept: false },
						{ source: file("/etc/pi/pi.d/b.json"), value: { keys: later }, kept: false },
					],
				},
				pi: { kind: "absent" },
			},
		});
		assert.equal(configOrigin(replaced([]), "/keys/0"), undefined, "the item is gone");
		assert.deepEqual(configOrigin(replaced(["f2"]), "/keys/0"), {
			layer: "admin",
			source: file("/etc/pi/pi.d/b.json"),
		});
	});
});
