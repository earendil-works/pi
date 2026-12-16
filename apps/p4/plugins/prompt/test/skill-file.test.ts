// `skillFile` (`skill-file.ts`): a `SKILL.md` read as pi reads it. Pins: the frontmatter's name, description and
// `disable-model-invocation`; the body after it, trimmed; a blank value counted as none; no frontmatter at all; other
// keys ignored. How the frontmatter's values are read: `frontmatter.test.ts`.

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
});
