import assert from "node:assert";
import { describe, it } from "node:test";
import { Markdown } from "../src/components/markdown.ts";
import { defaultMarkdownTheme } from "./test-themes.ts";

interface LexedSource {
	source: string;
	tokens: Array<{ raw: string; type: string }>;
	ends: number[];
}

function lexCacheOf(markdown: Markdown): LexedSource | undefined {
	const cache = (markdown as unknown as { lexCache?: WeakRef<LexedSource> }).lexCache?.deref();
	return cache;
}

/** Render `text` fresh, the way a non-streaming render would. */
function freshLines(text: string, width = 80): readonly string[] {
	return new Markdown(text, 1, 0, defaultMarkdownTheme).render(width);
}

/**
 * Feed `text` to one Markdown in growing prefixes, as streaming does, and return the final
 * render. Every prefix is rendered, so each frame takes the same path a streamed answer takes.
 */
function streamedLines(text: string, width = 80, step = 64): readonly string[] {
	const markdown = new Markdown("", 1, 0, defaultMarkdownTheme);
	let lines: readonly string[] = [];
	for (let end = step; end < text.length; end += step) {
		markdown.setText(text.slice(0, end));
		lines = markdown.render(width);
	}
	markdown.setText(text);
	lines = markdown.render(width);
	return lines;
}

// #6665: corpus of documents whose block structure is context-sensitive across the split point.
// Each one is streamed in growing prefixes and must render byte-identically to a fresh render.
const CORPUS: Array<[string, string]> = [
	[
		"prose",
		"# Title\n\nFirst paragraph with **bold** and `code` and a [link](https://example.com).\n\nSecond paragraph that keeps going with more text so the tail is not trivial.\n",
	],
	["long single paragraph", `A very long paragraph ${"with words ".repeat(60)}that never breaks into blocks.\n`],
	["lists", "- one\n- two\n\n1. first\n2. second\n\n- loose one\n\n- loose two\n"],
	["nested list", "- parent\n  - child one\n  - child two\n    - grandchild\n- sibling\n"],
	["growing list", "- a\n- b\n- c\n- d\n- e\n- f\n- g\n- h\n"],
	["fenced code", "```ts\nconst a = 1;\nconst b = 2;\n```\n\nAfter the code block.\n"],
	["unclosed fence", "Intro text.\n\n```ts\nconst a = 1;\nconst b = 2;\n"],
	["partial closing fence", "Intro text.\n\n```ts\nconst a = 1;\n``\n"],
	["fence then more fence", "```\ncode\n```\n\n```js\nmore();\n```\n"],
	["indented code", "A paragraph.\n\n    const indented = true;\n\nBack to prose.\n"],
	["indented code growing", "    const first = 1;\n\n    const second = 2;\n\n    const third = 3;\n"],
	["indented code after paragraph", "A paragraph.\n    const indented = true;\n"],
	["blockquote", "> quoted line one\n> quoted line two\n\n> second quote\n"],
	["nested blockquote", "> outer\n> > inner\n> > more inner\n"],
	["table", "| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n\nAfter the table.\n"],
	["growing table", "| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |\n"],
	["setext heading", "A heading\n=========\n\nBody text.\n\nAnother\n---------\n"],
	["setext forming late", "Some text\n"],
	["hr", "Before.\n\n---\n\nAfter.\n"],
	["link reference, def first", "[foo]: https://example.com\n\nSee [foo] for details.\n"],
	["link reference, def last", "See [foo] for details.\n\n[foo]: https://example.com\n"],
	["link reference, def after paragraph", "A paragraph.\n[foo]: https://example.com\n\nSee [foo].\n"],
	["inline link and image", "An ![image](https://example.com/x.png) and a [link](https://example.com).\n"],
	["html block", "<div>\nSome html content.\n</div>\n\nAfter.\n"],
	["html comment closed", "Before.\n\n<!-- a comment -->\n\nAfter.\n"],
	["html comment unclosed", "Before.\n\n<!-- a comment that never closes\n\nAfter.\n"],
	["comment between blocks", "One.\n\n<!-- c1 -->\n\nTwo.\n\n<!-- c2 -->\n\nThree.\n"],
	["latex inline", "The formula $x^2 + y^2$ sits inline.\n"],
	["latex block closed", "Before.\n\n$$\n\\frac{1}{2}\n$$\n\nAfter.\n"],
	["latex block pending", "Before.\n\n$$\n\\frac{1}{2}\n"],
	["latex bracket", "Before.\n\n\\[\nE = mc^2\n\\]\n\nAfter.\n"],
	["cjk and emoji", "这是一段中文文本，混合 English words。\n\n第二段也有中文和 emoji 👋🏽 🌍。\n"],
	["tabs", "A\tparagraph\twith\ttabs.\n\n- item\twith\ttab\n"],
	["crlf", "First line.\r\n\r\nSecond line.\r\n"],
	["trailing blank lines", "Text.\n\n\n\n"],
	["empty then text", ""],
	["strikethrough", "Some ~~struck~~ text and **bold _nested_** emphasis.\n"],
];

describe("Markdown incremental lex (#6665)", () => {
	it("renders streaming prefixes byte-identically to a fresh full render", () => {
		for (const [name, text] of CORPUS) {
			for (const step of [1, 7, 64]) {
				// One-character steps only for short documents, to keep the test fast.
				if (step === 1 && text.length > 400) continue;
				const streamed = streamedLines(text, 80, step);
				assert.deepStrictEqual(streamed, freshLines(text), `${name} (step ${step})`);
			}
		}
	});

	it("renders a long mixed answer byte-identically while streaming", () => {
		const parts = CORPUS.map(([, text]) => text);
		const text = `# Streaming answer\n\n${parts.join("\n")}`;
		for (const step of [13, 200]) {
			assert.deepStrictEqual(streamedLines(text, 100, step), freshLines(text, 100), `step ${step}`);
		}
	});

	it("reuses prefix tokens across streaming renders", () => {
		const markdown = new Markdown("", 1, 0, defaultMarkdownTheme);
		const firstText = "# Title\n\nFirst paragraph.\n\nSecond paragraph starts here";
		markdown.setText(firstText);
		markdown.render(80);
		const first = lexCacheOf(markdown);
		assert.ok(first, "expected the first lex to be recorded");

		markdown.setText(`${firstText} and keeps growing.\n\nA third paragraph.\n`);
		markdown.render(80);
		const second = lexCacheOf(markdown);
		assert.ok(second, "expected the second lex to be recorded");
		// The shared prefix is the same token objects, not a fresh lex: only the last token
		// (the growing paragraph) is re-lexed.
		assert.strictEqual(second.tokens[0], first.tokens[0]);
		assert.strictEqual(second.ends[0], first.ends[0]);
		assert.strictEqual(second.source, `${firstText} and keeps growing.\n\nA third paragraph.\n`);
		assert.strictEqual(second.ends.at(-1), second.source.length);
	});

	it("falls back to a full lex for link reference definitions", () => {
		const markdown = new Markdown("", 1, 0, defaultMarkdownTheme);
		const firstText = "[foo]: https://example.com\n\nSee [foo]";
		markdown.setText(firstText);
		markdown.render(80);
		const first = lexCacheOf(markdown);
		assert.ok(first, "expected the first lex to be recorded");

		// A reference definition in the prefix can change how later text resolves, so the
		// incremental path must not run: the second lex is a fresh full lex.
		markdown.setText(`${firstText} for details.\n`);
		markdown.render(80);
		const second = lexCacheOf(markdown);
		assert.ok(second, "expected the second lex to be recorded");
		assert.notStrictEqual(second.tokens[0], first.tokens[0]);
		assert.deepStrictEqual(markdown.render(80), freshLines(`${firstText} for details.\n`));
	});

	it("falls back to a full lex when the text is edited, not appended", () => {
		const markdown = new Markdown("", 1, 0, defaultMarkdownTheme);
		const text = "# Title\n\nFirst paragraph.\n\nSecond paragraph.\n";
		markdown.setText(text);
		assert.deepStrictEqual(markdown.render(80), freshLines(text));

		// An edit in the middle is not an append: the incremental path must not run, and the
		// render must still match a fresh render.
		const edited = "# Title\n\nFirst paragraph, edited.\n\nSecond paragraph.\n";
		markdown.setText(edited);
		assert.deepStrictEqual(markdown.render(80), freshLines(edited));

		// Streaming can resume after the edit.
		const grown = `${edited}\nThird paragraph.\n`;
		markdown.setText(grown);
		assert.deepStrictEqual(markdown.render(80), freshLines(grown));
	});
});
