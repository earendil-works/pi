// A doc's text rules (`doc-text.ts`): a head's title and summary; headings as Marked reads them (none in code, lists or
// quotes; in lists, fences at their items' content, as Marked reads them; setext too; every shipped doc's at its line),
// with their keys `h<n>`;
// a section by key or by its one heading's text, to the next heading of its level; a section-only doc's title answering
// only its introduction, and every section within one method answer (against the real `target-api.md`, `things.md`,
// `sessions.md`); lossless parts (the real `recipes.md`, a section of it, one 100,000-character line with surrogate
// pairs); outlines whose sizes add up to the doc, paged within their limit, long headings cut; one short refusal for an
// unknown section; a read keeps no parsed document once it answered.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { isChordError } from "@earendil-works/pi-roam/v1";
import { Marked, SHIPPED_DOCS } from "@earendil-works/pi-roam/v1/server";
import { collected } from "../../../test/until.ts";
import {
	HEADING_CHARS,
	headOf,
	OUTLINE_PAGE_CHARS,
	outlineOf,
	PART_CHARS,
	partOf,
	partsOf,
	SUMMARY_CHARS,
	sectionOf,
	treeOf,
} from "../doc-text.ts";

/** A doc of Pi Roam's `docs/`. */
const doc = (name: string) => readFile(new URL(`../../../docs/${name}.md`, import.meta.url), "utf8");

/**
 * One method answer's bound (the plugin-file reader's text bound): a section-only doc is read as large as it is, and
 * each of its sections, answered whole, keeps within this.
 */
const ANSWER_MAX = 1024 * 1024;

/** Every part of `text`, in order. */
function allParts(text: string): string[] {
	const parts = partsOf(text);
	return Array.from({ length: parts }, (_, index) => partOf(text, index + 1).text);
}

/** Whether `error` is an `invalid` refusal whose text matches `pattern`. */
const refused = (pattern: RegExp) => (error: unknown) => isChordError(error, "invalid") && pattern.test(error.message);

describe("a head", () => {
	it("gives the title and the paragraph after it, on one line", () => {
		assert.deepEqual(headOf("# Polls\n\nVotes people cast.\nOne per person.\n\n## More\n", "x"), {
			title: "Polls",
			summary: "Votes people cast. One per person.",
		});
	});

	it("gives no summary when a list, code or a heading follows the title, and the id as the title without one", () => {
		assert.deepEqual(headOf("# A\n\n- a list\n", "x"), { title: "A", summary: "" });
		assert.deepEqual(headOf("# A\n\n```ts\ncode\n```\n", "x"), { title: "A", summary: "" });
		assert.deepEqual(headOf("# A\n## B\n", "x"), { title: "A", summary: "" });
		assert.deepEqual(headOf("No title here.\n", "pi:x"), { title: "pi:x", summary: "No title here." });
	});

	it("ends a long paragraph at a word within SUMMARY_CHARS, with an ellipsis", () => {
		const { summary } = headOf(`# A\n\n${"word ".repeat(400)}\n`, "x");
		assert.ok(summary.length <= SUMMARY_CHARS && summary.endsWith("word…"), summary.slice(-20));
	});
});

describe("headings", () => {
	it("are ATX lines outside fenced code, keyed by their index", () => {
		const tree = treeOf(
			"intro\n# A\n```sh\n# set the broken edit aside\n```\n~~~\n# not either\n~~~\n## B ##\n  ### C\n    # code\n#no\n",
		);
		assert.deepEqual(
			tree.headings.map(({ key, level, title }) => ({ key, level, title })),
			[
				{ key: "h1", level: 1, title: "A" },
				{ key: "h2", level: 2, title: "B" },
				{ key: "h3", level: 3, title: "C" },
			],
		);
	});

	it("a line four columns in is indented code: it opens no fence and hides no later heading", () => {
		const tree = treeOf("# Guide\n\nHere is how to open a JS fence:\n\n    ```js\n\n## Examples\n");
		assert.deepEqual(
			tree.headings.map(({ title }) => title),
			["Guide", "Examples"],
		);
	});

	it("a fence line four columns in closes no fence, so a comment in the code is no heading", () => {
		const text = "# Guide\n\n## Install\n```sh\ncat <<'EOF'\n    ```\n# example\nEOF\n```\n\n## Run\nStart.\n";
		const tree = treeOf(text);
		assert.deepEqual(
			tree.headings.map(({ title }) => title),
			["Guide", "Install", "Run"],
		);
		assert.equal(sectionOf(tree, "Install", true).end, text.indexOf("## Run"));
	});

	it("a fence inside a list item opens past three columns of the top level, relative to the item's content", () => {
		const text = "# Steps\n\n- Run:\n\n    ```sh\n    # a comment\n    ```\n\n## After\n";
		assert.deepEqual(
			treeOf(text).headings.map(({ title }) => title),
			["Steps", "After"],
		);
	});

	for (const [rule, sample] of [
		[
			"a closing fence four columns in closes a list item's opener two columns in",
			"- Run:\n\n  ```sh\n  echo OK\n    ```",
		],
		[
			"an opening fence four columns in pairs with a closer two columns in",
			"- Run:\n\n    ```sh\n    echo OK\n  ```",
		],
		["a fence opens on the list item's marker line", "- ```sh\n  # comment\n  ```"],
		["a list item's fence ends where the item does", "- Run:\n\n  ```sh\n  echo OK"],
		[
			"a number on a wrapped paragraph's next line starts no list: the top-level fence closes at column 0",
			"Use version\n2. Then run:\n\n   ```sh\n   make install\n```",
		],
		["an ordered item starting a list at 2 opens a fence on its marker line", "2. ```sh\n   # comment\n   ```"],
		[
			"an ordered item after a sibling opens a fence on its marker line",
			"1. Prepare\n2. ```sh\n   # comment\n   ```",
		],
		[
			"an ordered item after a sibling wrapped lazily (unindented) opens a fence on its marker line",
			"1. Prepare the\nworking directory.\n2. ```sh\n   # comment\n   ```",
		],
		[
			"an ordered item after a sibling's indented continuation opens a fence on its marker line",
			"1. Prepare the\n   working directory.\n2. ```sh\n   # comment\n   ```",
		],
		[
			"a number after a wrapped top-level paragraph is its text",
			"Prepare the\nworking directory for version\n2. Then run:\n\n   ```sh\n   make install\n```",
		],
		[
			"a nested sibling four columns in opens a fence on its marker line",
			"- Setup:\n    1. Prepare\n    2. ```sh\n       # comment\n       ```",
		],
		[
			"a nested sibling two columns in opens a fence on its marker line",
			"- Setup:\n  1. Prepare\n  2. ```sh\n     # comment\n     ```",
		],
		["a bullet item interrupting a paragraph opens a fence on its marker line", "Run:\n- ```sh\n  # comment\n  ```"],
		[
			"a fence in a nested list item is read at the nested item's content",
			"1. One\n   - Two:\n\n     ```sh\n     # x\n       ```",
		],
	] as const)
		it(`in a list, ${rule}, as Marked reads it`, () => {
			const text = `# Steps\n\n## Install\n\n${sample}\n\n## After\nNext.\n`;
			const marked = new Marked().lexer(text).flatMap((token) => (token.type === "heading" ? [token.text] : []));
			assert.deepEqual(marked, ["Steps", "Install", "After"]);
			const tree = treeOf(text);
			assert.deepEqual(
				tree.headings.map(({ title }) => title),
				marked,
			);
			assert.equal(sectionOf(tree, "Install", true).end, text.indexOf("## After"));
		});

	it("a thematic break is no list item, and a marker with no space after it none either", () => {
		const text = "# A\n\n- - -\n\n```\n# in code\n```\n\n-1 is a number\n## B\n";
		assert.deepEqual(
			treeOf(text).headings.map(({ title }) => title),
			["A", "B"],
		);
	});

	it("a backtick fence's info string holds no backtick; a tilde fence's may; a shorter run closes nothing", () => {
		const text = "# A\n``` js`x\n## B\n~~~~ a`b\n# not\n~~~\n# still not\n~~~~\n## C\n";
		assert.deepEqual(
			treeOf(text).headings.map(({ title }) => title),
			["A", "B", "C"],
		);
	});

	it("a setext heading is a heading too, at its text's line; one inside a quote or a list item none", () => {
		const text = "Guide\r\n=====\r\n\r\n> # Quoted\r\n\r\n- # Listed\r\n\r\nInstall\r\n-------\r\nSteps.\r\n";
		assert.deepEqual(
			treeOf(text).headings.map(({ level, title, at }) => [level, title, at]),
			[
				[1, "Guide", 0],
				[2, "Install", text.indexOf("Install")],
			],
		);
	});

	it("lines end at CRLF, LF or a lone CR, the offsets the text's own", () => {
		const text = "# Guide\r\r## Install\r\nSteps.\n## Run\r";
		const tree = treeOf(text);
		assert.deepEqual(
			tree.headings.map(({ title, at }) => [title, at]),
			[
				["Guide", 0],
				["Install", text.indexOf("## Install")],
				["Run", text.indexOf("## Run")],
			],
		);
		assert.equal(headOf(text, "x").title, "Guide");
	});

	for (const { topic, file } of SHIPPED_DOCS)
		it(`in pi:${topic}, are the top-level headings Marked reads, each at its line`, async () => {
			const text = await readFile(new URL(`../../../${file}`, import.meta.url), "utf8");
			const ours = treeOf(text).headings.map(({ at }) => text.slice(at).split(/\r\n|\n|\r/, 1)[0]);
			const marked = new Marked()
				.lexer(text)
				.flatMap((token) => (token.type === "heading" ? [token.raw.split(/\r\n|\n|\r/, 1)[0]] : []));
			assert.deepEqual(ours, marked);
		});

	it("ignore developing.md's shell comments in fences", async () => {
		const tree = treeOf(await doc("developing"));
		assert.ok(!tree.headings.some(({ title }) => title.startsWith("set the broken edit aside")));
	});
});

describe("a read's memory", () => {
	it("keeps no parsed document once a section is read", async (test) => {
		const text = await doc("target-api");
		const lexer = test.mock.method(Marked.prototype, "lexer");
		sectionOf(treeOf(text), "h1", false);
		const parsed = new WeakRef(lexer.mock.calls.at(-1)!.result!);
		// The mock's record holds the call's result and its instance: dropped, so only the read could keep them.
		lexer.mock.resetCalls();
		lexer.mock.restore();
		assert.ok(parsed.deref()!.length > 0);
		assert.ok(await collected([parsed]), "the document's tokens are collected without another read");
	});
});

describe("a section", () => {
	const text = "# Doc\nintro\n## h3\none\n### Tests\ndeep\n## Tests\ntwo\n# Next\nend\n";
	const tree = treeOf(text);
	const answered = (section: string) => {
		const span = sectionOf(tree, section, true);
		return text.slice(span.start, span.end);
	};

	it("by key ends at the next heading of its level or a higher one", () => {
		assert.equal(answered("h2"), "## h3\none\n### Tests\ndeep\n");
		assert.equal(answered("h1"), "# Doc\nintro\n## h3\none\n### Tests\ndeep\n## Tests\ntwo\n");
	});

	it("named h3 is read by its key; `h3` is always a key", () => {
		assert.equal(answered("h3"), "### Tests\ndeep\n");
	});

	it("by text answers the one heading of that text, refuses several", () => {
		assert.equal(answered("Next"), "# Next\nend\n");
		assert.throws(() => answered("Tests"), refused(/2 headings read "Tests": use a key from the outline/));
	});

	it("unknown is one short refusal for any doc and any argument", () => {
		const messages = [
			() => sectionOf(tree, "Nope", true),
			() => sectionOf(tree, "h99", true),
			() => sectionOf(treeOf("plain"), "x".repeat(1000), false),
		].map((read) => {
			try {
				read();
			} catch (error) {
				return (error as Error).message;
			}
			return "answered";
		});
		assert.equal(new Set(messages).size, 1);
		assert.ok(messages[0]!.length < 120, messages[0]);
	});
});

describe("a section-only doc", () => {
	for (const name of ["target-api", "things", "sessions"])
		it(`${name}: its title by key or text answers only the introduction, a child its span, no key the whole`, async () => {
			const text = await doc(name);
			const tree = treeOf(text);
			const [title, child] = tree.headings;
			const intro = sectionOf(tree, "h1", false);
			assert.deepEqual(intro, { key: "h1", start: title!.at, end: child!.at });
			assert.deepEqual(sectionOf(tree, title!.title, false), intro);
			const outline = outlineOf(name, title!.title, tree, false, 1);
			assert.equal(outline.headings.find(({ key }) => key === "h1")!.span, intro.end - intro.start);
			const span = sectionOf(tree, child!.key, false);
			assert.equal(span.start, child!.at);
			assert.ok(span.end > span.start);
			for (const { key } of tree.headings) {
				const any = sectionOf(tree, key, false);
				assert.ok(any.end - any.start < text.length, key);
				const bytes = Buffer.byteLength(text.slice(any.start, any.end));
				assert.ok(bytes <= ANSWER_MAX, `${name}'s section ${key} (${bytes} bytes) is answered whole: split it`);
			}
		});
});

describe("parts", () => {
	it("of recipes.md join to the file exactly, each within PART_CHARS and ending at a line break", async () => {
		const text = await doc("recipes");
		const parts = allParts(text);
		assert.ok(parts.length > 1);
		assert.equal(parts.join(""), text);
		for (const part of parts.slice(0, -1)) assert.ok(part.length <= PART_CHARS && part.endsWith("\n"));
	});

	it("of a section join to the section exactly", async () => {
		const text = await doc("recipes");
		const tree = treeOf(text);
		const longest = tree.headings
			.map(({ key }) => sectionOf(tree, key, true))
			.filter(({ key }) => key !== "h1")
			.sort((a, b) => b.end - b.start - (a.end - a.start))[0]!;
		const section = text.slice(longest.start, longest.end);
		assert.equal(allParts(section).join(""), section);
	});

	it("of a 100,000-character line split off surrogate pairs and join exactly", () => {
		const line = `a${"😀".repeat(49_999)}b`;
		const parts = allParts(line);
		assert.equal(parts.join(""), line);
		for (const part of parts) {
			assert.ok(part.length <= PART_CHARS);
			const last = part.charCodeAt(part.length - 1);
			assert.ok(last < 0xd800 || last > 0xdbff, "no part ends inside a pair");
		}
	});

	it("of an empty text is one empty part; a part past the last is refused", () => {
		assert.deepEqual(partOf("", 1), { text: "", parts: 1 });
		assert.throws(() => partOf("abc", 2), refused(/no part 2: the text makes 1 part/));
	});
});

describe("an outline", () => {
	it("sizes add up to the doc, the text before the first heading as h0", async () => {
		const text = `preamble\n${await doc("recipes")}`;
		const outline = outlineOf("pi:recipes", "Recipes", treeOf(text), true, 1);
		assert.equal(outline.headings[0]!.key, "h0");
		assert.equal(
			outline.headings.reduce((sum, { own }) => sum + own, 0),
			text.length,
		);
	});

	it("of 5,000 headings pages within OUTLINE_PAGE_CHARS, keys complete, long headings cut", () => {
		const long = "y".repeat(5000);
		const text = Array.from(
			{ length: 5000 },
			(_, index) => `## ${index === 0 ? long : `Heading ${index}`}\ntext\n`,
		).join("");
		const tree = treeOf(text);
		const first = outlineOf("x:y", "Y", tree, true, 1);
		assert.ok(first.pages > 1);
		const keys: string[] = [];
		for (let page = 1; page <= first.pages; page++) {
			const answer = outlineOf("x:y", "Y", tree, true, page);
			assert.ok(JSON.stringify(answer).length <= OUTLINE_PAGE_CHARS, `page ${page}`);
			keys.push(...answer.headings.map(({ key }) => key));
		}
		assert.deepEqual(
			keys,
			Array.from({ length: 5000 }, (_, index) => `h${index + 1}`),
		);
		assert.equal(first.headings[0]!.title.length, HEADING_CHARS);
		assert.ok(first.headings[0]!.title.endsWith("…"));
		assert.throws(() => outlineOf("x:y", "Y", tree, true, first.pages + 1), refused(/no page/));
	});

	it("of target-api.md is one page", async () => {
		const text = await doc("target-api");
		const tree = treeOf(text);
		assert.equal(outlineOf("pi:target-api", "Target", tree, false, 1).pages, 1);
	});
});
