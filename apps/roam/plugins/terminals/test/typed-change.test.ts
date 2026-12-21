// What typing into a terminal's hidden field sends (`typed-change.ts`): an insertion as typed, a correction of an
// earlier word as Backspaces and the retyped rest, code points as single characters, a newline as Enter; and the key a
// character typed with the key row's sticky Ctrl or Alt stands for.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stickyKey, typedChange } from "../typed-change.ts";

describe("a change of the field", () => {
	it("sends an insertion at the end as typed", () => {
		assert.deepEqual(typedChange("ls", "ls -la"), { deleted: 0, inserted: " -la" });
	});

	it("retypes from the first changed character: Gboard correcting teh to the", () => {
		assert.deepEqual(typedChange("teh", "the "), { deleted: 2, inserted: "he " });
	});

	it("deletes as many characters as went", () => {
		assert.deepEqual(typedChange("echo", "ec"), { deleted: 2, inserted: "" });
	});

	it("counts code points, as a line editor deletes them", () => {
		assert.deepEqual(typedChange("a😀", "a"), { deleted: 1, inserted: "" });
	});

	it("sends a newline as Enter", () => {
		assert.deepEqual(typedChange("", "ls\n"), { deleted: 0, inserted: "ls\r" });
		assert.deepEqual(typedChange("", "a\r\nb"), { deleted: 0, inserted: "a\rb" });
	});
});

describe("a character with the key row's modifiers", () => {
	it("is its key with Ctrl or Alt", () => {
		assert.deepEqual(stickyKey("c", { ctrl: true, alt: false }), { code: "KeyC", key: "c", ctrl: true, alt: false });
		assert.deepEqual(stickyKey("7", { ctrl: false, alt: true }), {
			code: "Digit7",
			key: "7",
			ctrl: false,
			alt: true,
		});
		assert.deepEqual(stickyKey("[", { ctrl: true, alt: false }), { code: "", key: "[", ctrl: true, alt: false });
	});

	it("is no key without a modifier, or for more than one character", () => {
		assert.equal(stickyKey("c", { ctrl: false, alt: false }), undefined);
		assert.equal(stickyKey("ls", { ctrl: true, alt: false }), undefined);
	});
});
