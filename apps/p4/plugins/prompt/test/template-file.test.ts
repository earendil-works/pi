// `templateFile` (`template-file.ts`): a prompt template file read as pi reads it. Pins: the frontmatter's description
// and argument hint, and the body after it; without a description, the body's first non-empty line, cut to 60
// characters; no description at all; no argument hint; a blank field counted as none; no frontmatter at all.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { templateFile } from "../template-file.ts";

describe("a prompt template file", () => {
	it("gives its description, its argument hint and its body", () => {
		const file = templateFile(
			'---\ndescription: Review the staged changes\nargument-hint: "[focus]"\n---\nReview them. Focus on $1.\n',
		);
		assert.deepEqual(file, {
			description: "Review the staged changes",
			argumentHint: "[focus]",
			body: "Review them. Focus on $1.",
		});
	});

	it("without a description, describes itself by the body's first non-empty line", () => {
		assert.equal(
			templateFile("---\nargument-hint: <file>\n---\n\n\nExplain $1.\nThen stop.\n").description,
			"Explain $1.",
		);
	});

	it("cuts a first line longer than 60 characters, marking the cut", () => {
		const line = "x".repeat(61);
		assert.equal(templateFile(`${line}\n`).description, `${"x".repeat(60)}...`);
		assert.equal(templateFile(`${"y".repeat(60)}\n`).description, "y".repeat(60));
	});

	it("has an empty description with neither a description nor a line", () => {
		assert.equal(templateFile("---\nargument-hint: x\n---\n").description, "");
	});

	it("has no argument hint unless its file gives one", () => {
		assert.equal(templateFile("---\ndescription: x\n---\nBody").argumentHint, undefined);
		assert.equal(templateFile("---\ndescription: x\nargument-hint: '  '\n---\nBody").argumentHint, undefined);
	});

	it("counts a blank description as none", () => {
		assert.equal(templateFile("---\ndescription: ' '\n---\nThe line.").description, "The line.");
	});

	it("without frontmatter, is all body", () => {
		assert.deepEqual(templateFile("Say hi.\n"), {
			description: "Say hi.",
			argumentHint: undefined,
			body: "Say hi.\n",
		});
	});
});
