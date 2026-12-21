// Failures as `pi.control.plugins`, `pi-roam apply` and the server's log show them (`src/failure-lines.ts`): an error's
// message a line each, as Chord formats it, nothing parsed out; a Chord error with its code; a thrown value that can't
// be shown named by its type, never a throw (a page's report of its plugins formats what plugin code threw).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ChordError } from "@earendil-works/pi-roam/v1";
import { failedPlugins, failureLines } from "../src/failure-lines.ts";

describe("failure lines", () => {
	it("are an error's message a line each: a failed build's located errors as Chord wrote them", () => {
		const error = new Error('plugin "coding": its web facet failed to build:\nrail.tsx:41:12: Expected ";"');
		assert.deepEqual(failureLines(error), [
			'plugin "coding": its web facet failed to build:',
			'rail.tsx:41:12: Expected ";"',
		]);
	});

	it("are a Chord error by its code and message", () => {
		assert.deepEqual(failureLines(new ChordError({ code: "unavailable", message: "gone" })), ["unavailable: gone"]);
	});

	it("are anything else as text, and a report's failed plugins each with their lines", () => {
		assert.deepEqual(failureLines("broken"), ["broken"]);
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
		const throwingString = {
			toString: () => {
				throw new Error("no text");
			},
		};
		// An ordinary object: `String` reaches `Object.prototype.toString`, which reads the tag.
		const throwingTag = Object.create(Object.prototype, {
			[Symbol.toStringTag]: {
				get: () => {
					throw new Error("no tag");
				},
			},
		});
		for (const value of [Object.create(null), getter, throwingString, throwingTag]) {
			assert.doesNotThrow(() => failureLines(value), "printing a failure never throws");
			assert.deepEqual(failureLines(value), ["[an unprintable object]"]);
		}
		assert.deepEqual(
			failedPlugins([
				{ plugin: "a", error: Object.create(null) },
				{ plugin: "b", error: new Error("b: broken") },
			]),
			[
				{ plugin: "a", lines: ["[an unprintable object]"] },
				{ plugin: "b", lines: ["b: broken"] },
			],
		);
	});
});
