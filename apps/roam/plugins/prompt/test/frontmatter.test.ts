// `frontmatterOf` (`frontmatter.ts`): a Markdown file's frontmatter read as pi reads it. Pins: the fields and the body
// after them, trimmed; plain, quoted and block values; a value spread over indented lines; a comment after a plain
// value dropped; no frontmatter at all; a nested key no field; Windows line ends and a byte-order mark.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { frontmatterOf } from "../frontmatter.ts";

/** The fields of `text`'s frontmatter, as an object. */
const fields = (text: string) => Object.fromEntries(frontmatterOf(text).fields);

describe("a file's frontmatter", () => {
	it("gives its fields and the body after them, trimmed", () => {
		const file = frontmatterOf("---\nname: commit\ndescription: Writes a commit message.\n---\n\n# Commit\nDo it.\n");
		assert.deepEqual(Object.fromEntries(file.fields), { name: "commit", description: "Writes a commit message." });
		assert.equal(file.body, "# Commit\nDo it.");
	});

	it("reads quoted values, their escapes too", () => {
		assert.deepEqual(fields(`---\nname: 'it''s'\ndescription: "Says \\"hi\\": twice"\n---\n`), {
			name: "it's",
			description: 'Says "hi": twice',
		});
	});

	it("reads a block value: a literal one keeps its lines, a folded one joins them", () => {
		assert.equal(
			fields("---\ndescription: |\n  First line.\n  Second line.\n---\n").description,
			"First line.\nSecond line.",
		);
		assert.equal(
			fields("---\ndescription: >-\n  First line,\n  same sentence.\n---\n").description,
			"First line, same sentence.",
		);
	});

	it("joins a plain value spread over indented lines", () => {
		assert.deepEqual(fields("---\ndescription: Reviews code\n  for bugs.\nname: review\n---\n"), {
			description: "Reviews code for bugs.",
			name: "review",
		});
	});

	it("drops a comment after a plain value", () => {
		assert.equal(fields("---\nname: review # the short one\n---\n").name, "review");
	});

	it("without frontmatter, has no fields and is all body, untrimmed", () => {
		const file = frontmatterOf("# Just text\n");
		assert.deepEqual([file.fields.size, file.body], [0, "# Just text\n"]);
	});

	it("keeps a nested key out of the top-level fields", () => {
		assert.deepEqual(fields("---\nlicense: MIT\nmetadata:\n  name: nested\ndescription: x\n---\nBody"), {
			license: "MIT",
			metadata: "name: nested",
			description: "x",
		});
	});

	it("reads a file with Windows line ends and a byte-order mark", () => {
		const file = frontmatterOf("\uFEFF---\r\nname: win\r\n---\r\nBody\r\n");
		assert.deepEqual([file.fields.get("name"), file.body], ["win", "Body"]);
	});
});
