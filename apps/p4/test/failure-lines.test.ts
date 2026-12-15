// Failures as `pi.control.plugins` and `p4 apply` show them (`src/failure-lines.ts`): an error's
// message a line each, as Chord formats it, nothing parsed out; a thrown value that can't be shown named by its type,
// never a throw (a page's report of its plugins formats what plugin code threw).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { failedPlugins, linesOf } from "../src/failure-lines.ts";

describe("failure lines", () => {
	it("are an error's message a line each: a failed build's located errors as Chord wrote them", () => {
		const error = new Error('plugin "coding": its web facet failed to build:\nrail.tsx:41:12: Expected ";"');
		assert.deepEqual(linesOf(error), [
			'plugin "coding": its web facet failed to build:',
			'rail.tsx:41:12: Expected ";"',
		]);
	});

	it("are anything else as text, and a report's failed plugins each with their lines", () => {
		assert.deepEqual(linesOf("broken"), ["broken"]);
		assert.deepEqual(failedPlugins([{ plugin: "a", error: new Error("a: setup threw") }]), [
			{ plugin: "a", lines: ["a: setup threw"] },
		]);
	});

	it("name a thrown value that can't be shown by its type, never throwing: one per plugin, the others kept", () => {
		const getter = new Error("x");
		Object.defineProperty(getter, "message", {
			get: () => {
				throw new Error("no message");
			},
		});
		assert.deepEqual(linesOf(Object.create(null)), ["a thrown object that can't be shown"]);
		assert.deepEqual(linesOf(getter), ["a thrown object that can't be shown"]);
		assert.deepEqual(
			failedPlugins([
				{ plugin: "a", error: Object.create(null) },
				{ plugin: "b", error: new Error("b: broken") },
			]),
			[
				{ plugin: "a", lines: ["a thrown object that can't be shown"] },
				{ plugin: "b", lines: ["b: broken"] },
			],
		);
	});
});
