import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lexMarkdown, lexMarkdownIncremental, Markdown } from "../src/components/markdown.ts";
import { defaultMarkdownTheme } from "./test-themes.ts";

/** Fragments that together cover every block and inline structure the lexer post-processes. */
const fragments = [
	"# Heading\n\n",
	"## Sub heading\n\n",
	"Paragraph with **bold**, *italic*, `inline code`, and a [link](https://example.com/a).\n\n",
	"- item one\n- item two with `code`\n  - nested item\n\n",
	"1. first\n2. second\n\n",
	"> quote line\n>\n> second paragraph with *emphasis*\n\n",
	"> - quoted list\n> - second\n\n",
	"```ts\nconst x = 1;\n```\n\n",
	"```\nunclosed body\n\n",
	"| a | b |\n|---|---|\n| 1 | 2 |\n\n",
	"| a | b |\n|---|---|\n",
	"    indented code\n\n",
	"---\n\n",
	"Text with <span>html</span> and <!-- inline comment --> tail.\n\n",
	"<!-- block comment -->\n\n",
	"[ref link][id] and text.\n\n",
	"Term\n: definition\n\n",
	"<div>\nhtml block\n</div>\n\n",
	"Line one  \nhard break\n\n",
	"\\* escaped \\\\ stars\n\n",
	"$$x + y$$\n\n",
	"行内 $a+b$ 公式\n\n",
];

/** Documents whose streaming prefixes exercise a block that only a later character settles. */
const streamingFixtures = [
	"# heading\n\ntext\n\n",
	"setext\n---\n",
	"| a | b |\n|---|---|\n| 1 | 2 |\n\n",
	"```ts\nconst x = 1;\n```\n\nafter\n\n",
	"~~~\ncode\n~~~\n",
	"```\ncode\n``\n",
	"> quote\nlazy continuation\n\nafter\n\n",
	"> quote\n>\n> - nested\n>   - deeper\n\n",
	"- item\n\n  continuation paragraph\n\n- next\n\n",
	"1. one\n\n2. two\n\n    code in item\n\n",
	"    indented\n\n    code\n\n",
	"<div>\nhtml\n\n",
	"<!-- streaming comment -->\n\nafter\n\n",
	"<!-- a -->\n\n<!-- b",
	"text\n\n<!-- c -->\n\nmore\n\n",
	"[ref][id]\n\n[id]: https://example.com/x\n\n[again][id]\n\n",
	"inline $a+b$ and $$x+y$$\n\n",
	"$$display\nmath\n$$\n\n",
	"line  \nhard break\n\n",
	"<span>inline</span> <!-- c --> tail\n\n",
];

function mulberry32(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function randomDoc(seed: number, targetLength: number): string {
	const rand = mulberry32(seed);
	let doc = "";
	while (doc.length < targetLength) doc += fragments[Math.floor(rand() * fragments.length)];
	return doc.slice(0, targetLength);
}

/** A document with every block type, ending in a paragraph, so appends stay in one small block. */
function mixedDoc(targetLength: number): string {
	let doc = "";
	for (let index = 0; doc.length < targetLength; index++) {
		doc += fragments[index % fragments.length];
	}
	return `${doc.slice(0, targetLength)}\n\nstreamed tail`;
}

/** Append one character at a time and compare every step with a full lex. */
function assertCharByChar(doc: string): void {
	let source = "";
	let incremental = lexMarkdown(source);
	for (let offset = 0; offset < doc.length; offset++) {
		source += doc[offset];
		incremental = lexMarkdownIncremental(incremental, source);
		assert.deepStrictEqual(
			incremental.tokens,
			lexMarkdown(source).tokens,
			`tokens differ at offset ${offset}: ${JSON.stringify(source.slice(-40))}`,
		);
	}
}

/** Append fixed-size chunks and compare every step with a full lex. */
function assertChunks(doc: string, chunkSize: number): void {
	let source = "";
	let incremental = lexMarkdown(source);
	for (let offset = 0; offset < doc.length; offset += chunkSize) {
		source += doc.slice(offset, offset + chunkSize);
		incremental = lexMarkdownIncremental(incremental, source);
		assert.deepStrictEqual(
			incremental.tokens,
			lexMarkdown(source).tokens,
			`tokens differ at offset ${offset}: ${JSON.stringify(source.slice(-40))}`,
		);
	}
}

describe("incremental markdown lexing", () => {
	it("matches a full lex at every character of random mixed documents", () => {
		for (let seed = 1; seed <= 16; seed++) {
			assertCharByChar(randomDoc(seed, 400 + (seed % 4) * 150));
		}
	});

	it("matches a full lex at every character of documents that settle late", () => {
		for (const doc of streamingFixtures) {
			assertCharByChar(doc);
		}
	});

	it("matches a full lex at every character of random markdown noise", () => {
		const alphabet = [
			"\n",
			"\n\n",
			" ",
			"# ",
			"> ",
			"- ",
			"-",
			"+",
			"*",
			")",
			"1",
			"2",
			"12.",
			"1. ",
			"    ",
			"```",
			"~~~",
			"| ",
			"---",
			"`",
			"**",
			"*",
			"[",
			"](",
			")",
			"$",
			"$$",
			"\\",
			"<!--",
			"-->",
			"<div>",
			"text",
			"字",
			"\t",
		];
		for (let seed = 1; seed <= 10; seed++) {
			const rand = mulberry32(seed * 101);
			let doc = "";
			for (let index = 0; index < 240; index++) {
				doc += alphabet[Math.floor(rand() * alphabet.length)];
			}
			assertCharByChar(doc);
		}
	});

	it("matches a full lex when appends are larger than one character", () => {
		for (let seed = 1; seed <= 6; seed++) {
			const doc = randomDoc(seed * 17, 1200);
			let source = "";
			let incremental = lexMarkdown(source);
			for (let offset = 0; offset < doc.length; ) {
				const step = 1 + ((seed + offset) % 7);
				source += doc.slice(offset, offset + step);
				offset += step;
				incremental = lexMarkdownIncremental(incremental, source);
				assert.deepStrictEqual(incremental.tokens, lexMarkdown(source).tokens, `tokens differ at offset ${offset}`);
			}
		}
	});

	it("matches a full lex across a large document appended 100 bytes at a time", () => {
		assertChunks(mixedDoc(16 * 1024), 100);
	});

	it("reuses the settled prefix of an appended document", () => {
		const doc = mixedDoc(100 * 1024);
		const first = lexMarkdown(doc);
		const grown = lexMarkdownIncremental(first, `${doc}\nappended line\n`);
		let reused = 0;
		while (reused < first.tokens.length && grown.tokens[reused] === first.tokens[reused]) reused++;
		// Only the last block and, when present, the blank line before it are lexed again.
		assert.ok(first.tokens.length - reused <= 2, `re-lexed ${first.tokens.length - reused} trailing tokens`);
		assert.ok(reused > first.tokens.length * 0.99, `reused only ${reused} of ${first.tokens.length} tokens`);
	});

	it("falls back to a full lex when an appended link definition resolves an earlier reference", () => {
		const linked = "[ref link][id] and text.\n\n";
		const def = "[id]: https://example.com/target\n\n";
		const first = lexMarkdown(linked);
		const second = lexMarkdownIncremental(first, linked + def);
		assert.deepStrictEqual(second.tokens, lexMarkdown(linked + def).tokens);
		// A later reference after an already defined link is also compared whole.
		const third = lexMarkdownIncremental(second, `${linked}${def}[again][id]\n\n`);
		assert.deepStrictEqual(third.tokens, lexMarkdown(`${linked}${def}[again][id]\n\n`).tokens);
	});

	it("falls back to a full lex for a source that is not an append", () => {
		const first = lexMarkdown("alpha\n\nbeta\n\n");
		const replaced = lexMarkdownIncremental(first, "gamma\n\n");
		assert.deepStrictEqual(replaced.tokens, lexMarkdown("gamma\n\n").tokens);
	});

	it("returns the previous lex for an unchanged source", () => {
		const first = lexMarkdown("same\n\ntext\n\n");
		assert.equal(lexMarkdownIncremental(first, first.source), first);
	});
});

function renderFresh(text: string, width: number): string {
	return new Markdown(text, 0, 0, defaultMarkdownTheme).render(width).join("\n");
}

/** Stream the document into one component and compare every render with a fresh component. */
function assertStreamedRender(doc: string, chunkSize: number, widths: readonly number[]): void {
	const markdown = new Markdown("", 0, 0, defaultMarkdownTheme);
	let source = "";
	for (let offset = 0; offset < doc.length; offset += chunkSize) {
		source += doc.slice(offset, offset + chunkSize);
		markdown.setText(source);
		const width = widths[Math.floor(offset / chunkSize) % widths.length];
		assert.equal(
			markdown.render(width).join("\n"),
			renderFresh(source, width),
			`render differs at offset ${offset} width ${width}: ${JSON.stringify(source.slice(-40))}`,
		);
	}
}

describe("incremental markdown rendering", () => {
	it("renders streamed text exactly like a fresh component at every step", () => {
		assertStreamedRender(randomDoc(7, 900), 3, [60]);
	});

	it("renders the late-settling documents exactly like a fresh component", () => {
		for (const doc of streamingFixtures) {
			assertStreamedRender(doc, 1, [40]);
		}
	});

	it("renders across width changes exactly like a fresh component", () => {
		assertStreamedRender(mixedDoc(4 * 1024), 50, [80, 24, 120, 40]);
	});

	it("renders tab-normalized text exactly like a fresh component", () => {
		assertStreamedRender("code:\n\n\tindented\tline\n\n| a\t| b |\n|---|---|\n| 1\t| 2 |\n\n", 4, [50]);
	});

	it("renders after invalidate exactly like a fresh component", () => {
		const doc = randomDoc(11, 700);
		const markdown = new Markdown("", 0, 0, defaultMarkdownTheme);
		let source = "";
		for (let offset = 0; offset < doc.length; offset += 20) {
			source += doc.slice(offset, offset + 20);
			markdown.setText(source);
			markdown.render(70);
		}
		markdown.invalidate();
		assert.equal(markdown.render(70).join("\n"), renderFresh(source, 70));
	});

	it("updates an earlier reference when its definition is appended", () => {
		const markdown = new Markdown("[ref link][id]\n\n", 0, 0, defaultMarkdownTheme);
		assert.doesNotMatch(markdown.render(80).join("\n"), /target/);
		markdown.setText("[ref link][id]\n\n[id]: https://example.com/target\n\n");
		const rendered = markdown.render(80).join("\n");
		assert.match(rendered, /target/);
		assert.equal(rendered, renderFresh("[ref link][id]\n\n[id]: https://example.com/target\n\n", 80));
	});
});
