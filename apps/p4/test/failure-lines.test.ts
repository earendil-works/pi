// Failures as `@earendil-works/p4-control.plugins` and `p4 apply` show them (`src/failure-lines.ts`): an error's
// message a line each, as Chord formats it, nothing parsed out.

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
});
