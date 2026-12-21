// What a holder of a skills or prompt templates list offers (`offered.ts`). Pins: only the entries whose switch is on;
// the first of a name kept, so a project entry beats a user one; a later one of a taken name left out, naming the kept
// one's file; a name clash settled after the switches, so with the project switch off the user's entry of a name both
// have is offered.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { offered, type Source } from "../offered.ts";

/** An entry named `name` from `source`'s folder. */
const entry = (name: string, source: Source) => ({ name, path: `/${source}/${name}.md`, source });

/** `review` in both folders, the project's first (as the server lists them), and the user's `commit`. */
const ENTRIES = [entry("review", "project"), entry("review", "user"), entry("commit", "user")];

describe("what a list offers", () => {
	it("offers the project's entry of a name both folders have, leaving the user's out", () => {
		assert.deepEqual(offered(ENTRIES, { user: true, project: true }), {
			offered: [entry("review", "project"), entry("commit", "user")],
			taken: [{ path: "/user/review.md", source: "user", by: "/project/review.md" }],
		});
	});

	it("offers the user's entry of a name both folders have while the project switch is off", () => {
		assert.deepEqual(offered(ENTRIES, { user: true, project: false }), {
			offered: [entry("review", "user"), entry("commit", "user")],
			taken: [],
		});
	});

	it("leaves out the entries of a switch that is off", () => {
		assert.deepEqual(offered(ENTRIES, { user: false, project: true }), {
			offered: [entry("review", "project")],
			taken: [],
		});
	});

	it("leaves out a second entry of a name from the same folder too", () => {
		const twice = [entry("review", "project"), { ...entry("review", "project"), path: "/project/b/review.md" }];
		assert.deepEqual(offered(twice, { user: true, project: true }).taken, [
			{ path: "/project/b/review.md", source: "project", by: "/project/review.md" },
		]);
	});
});
