// The rules: parsing a text, and the verdict for a command line.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_RULES, decide, parseRules, simpleCommands } from "../rules.ts";

const rules = parseRules(`
# a comment
allow git *
allow ls *
allow npm test *
ask git push *
deny rm -rf *
otherwise ask
`);

const verdict = (command: string, texts = [rules]) => decide(texts, command).verdict;

describe("parsing", () => {
	it("reads the rules in order, `otherwise`, and names the lines it can't read", () => {
		const parsed = parseRules("allow ls *\nnonsense here\nallow\notherwise deny\n");
		assert.deepEqual(
			parsed.rules.map(({ verdict, pattern }) => [verdict, pattern]),
			[["allow", "ls *"]],
		);
		assert.equal(parsed.otherwise, "deny");
		assert.deepEqual(parsed.problems, [
			{ line: 2, text: "nonsense here" },
			{ line: 3, text: "allow" },
		]);
	});

	it("asks for an unmatched command without an `otherwise` line", () => {
		assert.equal(parseRules("allow ls").otherwise, "ask");
	});

	it("reads the default rules without a problem", () => {
		assert.deepEqual(parseRules(DEFAULT_RULES).problems, []);
	});
});

describe("a pattern", () => {
	it("matches the whole command; a trailing ` *` also matches it without arguments", () => {
		assert.equal(verdict("git"), "allow", "`git *` with no arguments");
		assert.equal(verdict("git status"), "allow");
		assert.equal(verdict("gitk"), "ask");
		assert.equal(verdict("ls"), "allow");
		assert.equal(verdict("ls -la src"), "allow");
	});

	it("compares words with whitespace collapsed", () => {
		assert.equal(verdict("  git    status  "), "allow");
		assert.equal(verdict("npm\ttest   --watch"), "allow");
	});

	it("takes `*` in the middle as any text", () => {
		assert.equal(verdict("cat a.txt", [parseRules("allow cat *.txt")]), "allow");
		assert.equal(verdict("cat a.md", [parseRules("allow cat *.txt")]), "ask");
	});

	it("matches special characters literally", () => {
		assert.equal(verdict("echo a+b", [parseRules("allow echo a+b")]), "allow");
		assert.equal(verdict("echo aab", [parseRules("allow echo a+b")]), "ask");
	});
});

describe("the verdict", () => {
	it("prefers deny over ask over allow within a command", () => {
		assert.equal(verdict("git push origin main"), "ask", "ask git push * over allow git *");
		assert.equal(verdict("rm -rf build"), "deny");
	});

	it("checks every simple command of a line and takes the strictest", () => {
		assert.equal(verdict("git status && ls"), "allow");
		assert.equal(verdict("git status && git push"), "ask");
		assert.equal(verdict("ls; rm -rf /"), "deny");
		assert.equal(verdict("ls | head"), "ask", "head has no rule: otherwise ask");
		assert.equal(verdict("ls\nrm -rf x"), "deny");
		assert.equal(verdict("ls & rm -rf x"), "deny");
		assert.equal(verdict("ls || rm -rf x"), "deny");
	});

	it("asks at least for a command it can't see into", () => {
		assert.equal(verdict("ls $(rm -rf x)"), "ask", "not matched inside: asked");
		assert.equal(verdict("ls $(whoami)", [parseRules("allow ls *\notherwise deny")]), "deny", "otherwise deny");
		assert.equal(verdict("ls $(whoami)"), "ask");
		assert.equal(verdict("ls `whoami`"), "ask");
		assert.equal(verdict("diff <(ls a) <(ls b)", [parseRules("allow diff *\nallow ls *")]), "ask");
	});

	it("skips assignments and grouping in front of a command", () => {
		assert.equal(verdict("CI=1 FOO=bar npm test"), "allow");
		assert.equal(verdict("(git status)"), "allow");
		assert.equal(verdict("{ ls; }"), "allow");
	});

	it("is the strictest of several rules texts", () => {
		const lenient = parseRules("allow *");
		assert.equal(verdict("git push", [lenient]), "allow");
		assert.equal(verdict("git push", [lenient, rules]), "ask");
		assert.equal(verdict("rm -rf x", [rules, lenient]), "deny");
	});

	it("names the rule that decided", () => {
		assert.deepEqual(decide([rules], "git push"), { verdict: "ask", because: "ask git push *" });
		assert.deepEqual(decide([rules], "make"), { verdict: "ask", because: "otherwise ask" });
	});
});

describe("splitting a line", () => {
	it("splits at separators and ignores quotes, which can only make it stricter", () => {
		assert.deepEqual(simpleCommands("git status '; rm -rf /'"), ["git status '", "rm -rf /'"]);
		assert.equal(verdict("git status '; rm -rf /'"), "deny");
	});
});
