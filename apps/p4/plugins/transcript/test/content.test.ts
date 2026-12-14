// A message's content as rows draw it (`content.ts`): here a thought's words below its run's line, plain lines without
// Markdown's markers (also those of a span still open as it streams) or blank lines, single line breaks kept.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { thoughtWords } from "../content.ts";

describe("a thought's words", () => {
	it("takes out Markdown's markers and blank lines, keeping single line breaks", () => {
		const thinking =
			"\n## Plan\n\nRead **build.mjs** and `theme.css`, then *fix* the [import](https://x.y/z).\n- run the tests\n> a quote\n\n\n```ts\nconst x = 1;\n```\n";
		assert.equal(
			thoughtWords(thinking),
			"Plan\nRead build.mjs and theme.css, then fix the import.\nrun the tests\na quote\nconst x = 1;",
		);
	});

	it("never shows the marker of a span still open as it streams", () => {
		assert.equal(thoughtWords("The **theme"), "The theme");
		assert.equal(thoughtWords("Read `build.mjs"), "Read build.mjs");
		assert.equal(thoughtWords("struck ~~out"), "struck out");
	});

	it("keeps words that only look like markers: a name's underscores, a lone star", () => {
		assert.equal(thoughtWords("snake_case and 2 * 3"), "snake_case and 2 * 3");
	});
});
