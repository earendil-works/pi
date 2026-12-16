// pi's grammar of a configured value (`config-value.ts`), case by case as pi's `resolve-config-value.ts` reads it: a
// leading `!` is a command (the rest its text), `$NAME` and `${NAME}` read a variable, `$$` and `$!` are a literal `$`
// and `!`, a `$` before no name and an unclosed or invalid `${…}` stay literal; a reference (what Pi refuses) is a
// command or a template reading a variable.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: pi's grammar reads `${NAME}` in plain strings: the cases are those texts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isReference, parseConfigValue } from "../config-value.ts";

describe("parsing", () => {
	it("reads a leading ! as a command, its text the rest", () => {
		assert.deepEqual(parseConfigValue("!cat /run/agenix/anthropic"), {
			kind: "command",
			command: "cat /run/agenix/anthropic",
		});
	});

	it("reads $NAME and ${NAME} as variables, literals and escapes as literal text", () => {
		assert.deepEqual(parseConfigValue("Bearer $TOKEN-${TEAM}x$$y$!z"), {
			kind: "template",
			parts: [
				{ kind: "literal", value: "Bearer " },
				{ kind: "variable", name: "TOKEN" },
				{ kind: "literal", value: "-" },
				{ kind: "variable", name: "TEAM" },
				{ kind: "literal", value: "x$y!z" },
			],
		});
	});
});

describe("references", () => {
	it("are commands and templates reading a variable; escapes and a lone or invalid $ are literals", () => {
		for (const text of ["!pass show key", "$KEY", "${KEY}", "x-${KEY}", "$KEY_2x"]) {
			assert.equal(isReference(text), true, text);
		}
		for (const text of ["plain", "$$5 and $!", "cost $5", "${not valid}", "${UNCLOSED", "trailing $"]) {
			assert.equal(isReference(text), false, text);
		}
	});
});
