// pi's grammar of a configured value (`config-value.ts`), case by case as pi's `resolve-config-value.ts` reads it: a
// leading `!` is a command (the rest its text), `$NAME` and `${NAME}` read a variable, `$$` and `$!` are a literal `$`
// and `!`, a `$` before no name and an unclosed or invalid `${…}` stay literal; an unset or empty variable is missing,
// each named once; a reference is a command or a template reading a variable.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: pi's grammar reads `${NAME}` in plain strings: the cases are those texts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isReference, parseConfigValue, resolveTemplate, variablesOf } from "../config-value.ts";

/** `text` resolved as a template with variables `vars`. */
function resolved(text: string, vars: Record<string, string> = {}) {
	const ref = parseConfigValue(text);
	assert.equal(ref.kind, "template");
	return ref.kind === "template" ? resolveTemplate(ref.parts, (name) => vars[name]) : undefined;
}

describe("parsing", () => {
	it("reads a leading ! as a command, its text the rest", () => {
		assert.deepEqual(parseConfigValue("!cat /run/agenix/anthropic"), {
			kind: "command",
			command: "cat /run/agenix/anthropic",
		});
	});

	it("reads $NAME and ${NAME} as variables, in order, each named once", () => {
		const ref = parseConfigValue("Bearer $TOKEN-${TEAM}x$TOKEN");
		assert.deepEqual(variablesOf(ref), ["TOKEN", "TEAM"]);
		assert.deepEqual(variablesOf(parseConfigValue("!echo $TOKEN")), [], "a command reads none itself");
	});
});

describe("resolving", () => {
	it("as pi: literals, escapes, variables", () => {
		const cases: [string, Record<string, string>, string][] = [
			["sk-literal", {}, "sk-literal"],
			["$KEY", { KEY: "v" }, "v"],
			["${KEY}", { KEY: "v" }, "v"],
			["a${KEY}b", { KEY: "v" }, "avb"],
			["$KEY_2x", { KEY_2x: "v" }, "v"],
			["$$KEY", { KEY: "v" }, "$KEY"],
			["$!x", {}, "!x"],
			["cost $5", {}, "cost $5"],
			["${not valid}", {}, "${not valid}"],
			["${UNCLOSED", {}, "${UNCLOSED"],
			["trailing $", {}, "trailing $"],
		];
		for (const [text, vars, value] of cases) {
			assert.deepEqual(resolved(text, vars), { kind: "value", value }, text);
		}
	});

	it("names each unset or empty variable as missing, once", () => {
		assert.deepEqual(resolved("$A-$B-$A", { B: "" }), { kind: "missing", names: ["A", "B"] });
	});
});

describe("references", () => {
	it("are commands and templates reading a variable; escapes alone are literals", () => {
		assert.equal(isReference("!pass show key"), true);
		assert.equal(isReference("$KEY"), true);
		assert.equal(isReference("x-${KEY}"), true);
		assert.equal(isReference("plain"), false);
		assert.equal(isReference("$$5 and $!"), false);
		assert.equal(isReference("cost $5"), false);
	});
});
