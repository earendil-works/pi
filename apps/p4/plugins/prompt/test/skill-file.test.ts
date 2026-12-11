// `skillFile` (`skill-file.ts`): a `SKILL.md` read as pi reads it. Pins: the frontmatter's name, description and
// `disable-model-invocation`; the body after it, trimmed; plain, quoted and block values; a value spread over indented
// lines; a comment after a plain value dropped; a blank value counted as none; no frontmatter at all; other keys ignored.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { skillFile } from "../skill-file.ts";

describe("a skill file", () => {
	it("gives its name, description and whether the model may invoke it, and its body", () => {
		const file = skillFile(
			"---\nname: commit\ndescription: Writes a commit message.\ndisable-model-invocation: true\n---\n\n# Commit\nDo it.\n",
		);
		assert.deepEqual(file, {
			name: "commit",
			description: "Writes a commit message.",
			disableModelInvocation: true,
			body: "# Commit\nDo it.",
		});
	});

	it("leaves the model free to invoke it unless the file says true", () => {
		assert.equal(
			skillFile("---\ndescription: x\ndisable-model-invocation: false\n---\n").disableModelInvocation,
			false,
		);
		assert.equal(skillFile("---\ndescription: x\n---\n").disableModelInvocation, false);
	});

	it("reads quoted values, their escapes too", () => {
		const file = skillFile(`---\nname: 'it''s'\ndescription: "Says \\"hi\\": twice"\n---\n`);
		assert.equal(file.name, "it's");
		assert.equal(file.description, 'Says "hi": twice');
	});

	it("reads a block value: a literal one keeps its lines, a folded one joins them", () => {
		const literal = skillFile("---\ndescription: |\n  First line.\n  Second line.\n---\n");
		assert.equal(literal.description, "First line.\nSecond line.");
		const folded = skillFile("---\ndescription: >-\n  First line,\n  same sentence.\n---\n");
		assert.equal(folded.description, "First line, same sentence.");
	});

	it("joins a plain value spread over indented lines", () => {
		const file = skillFile("---\ndescription: Reviews code\n  for bugs.\nname: review\n---\n");
		assert.equal(file.description, "Reviews code for bugs.");
		assert.equal(file.name, "review");
	});

	it("drops a comment after a plain value", () => {
		assert.equal(skillFile("---\nname: review # the short one\ndescription: x\n---\n").name, "review");
	});

	it("counts a blank description as none", () => {
		assert.equal(skillFile("---\ndescription: '  '\n---\n").description, undefined);
		assert.equal(skillFile("---\ndescription:\n---\n").description, undefined);
	});

	it("without frontmatter, has no fields and is all body", () => {
		assert.deepEqual(skillFile("# Just text\n"), {
			name: undefined,
			description: undefined,
			disableModelInvocation: false,
			body: "# Just text\n",
		});
	});

	it("ignores other keys, nested ones too", () => {
		const file = skillFile("---\nlicense: MIT\nmetadata:\n  name: nested\ndescription: x\n---\nBody");
		assert.equal(file.name, undefined);
		assert.equal(file.description, "x");
	});

	it("reads a file with Windows line ends and a byte-order mark", () => {
		const file = skillFile("\uFEFF---\r\nname: win\r\ndescription: x\r\n---\r\nBody\r\n");
		assert.deepEqual([file.name, file.body], ["win", "Body"]);
	});
});
