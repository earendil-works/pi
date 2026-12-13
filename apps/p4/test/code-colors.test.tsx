// The page's code colors (`src/api/v1/web/code-colors.ts`, `code-lines.ts`) on page stand-ins: `CodeText` colors code
// in its language with the page's Shiki once it and the grammar loaded, leaves code plain in a language Shiki doesn't
// color and without one, and colors only the blocks on screen (the first, until an observer tells: jsdom has none);
// `useCodeColors` over a stand-in tokenizer colors a task at a time, keeps where the grammar stood every block, so a
// window further down, also in code that grew, starts from there, but only for code that starts with those lines whole
// (a last line grown changes the state after it); a failed
// load is reported, the code stays plain, and the next use loads again; `codeLanguage` reads a file's name.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type CodeColors, CodeText, codeLanguage, type ShownLines, useCodeColors } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { GrammarState } from "shiki/core";
import { type CodeTokenizer, CodeTokenizerContext, type Tokenize } from "../src/api/v1/web/code-colors.ts";

/** The spans `root` colors in the code theme's `role` (`keyword`, `string`), by their text. */
function colored(root: Element, role: string): string[] {
	return [...root.querySelectorAll<HTMLElement>("span[style]")]
		.filter((span) => span.style.color.includes(`--semantic-color-text-code-${role}`))
		.map((span) => span.textContent ?? "");
}

describe("CodeText with the page's Shiki", () => {
	it("colors code in its language once Shiki and the grammar load, plain in one it doesn't color or none", async () => {
		const page = await pageStandIns({}, context);
		try {
			page.render(
				<>
					<pre data-case="ts">
						<CodeText code={"export const a = `b`;\n// done"} language="TS" />
					</pre>
					<pre data-case="txt">
						<CodeText code="export const a = 1;" language="txt" />
					</pre>
					<pre data-case="none">
						<CodeText code="export const a = 1;" language={undefined} />
					</pre>
				</>,
			);
			const ts = await waitFor(() => {
				const shown = document.querySelector('[data-case="ts"]');
				assert.ok(shown !== null);
				return shown;
			});
			// Plain until then: the text as it is.
			assert.equal(ts.textContent, "export const a = `b`;\n// done");
			await waitFor(() => assert.deepEqual(colored(ts, "keyword"), ["export", "const"]), { timeout: 30_000 });
			assert.ok(colored(ts, "comment").includes("// done"));
			assert.equal(ts.textContent, "export const a = `b`;\n// done", "the text reads as it is");
			for (const name of ["txt", "none"]) {
				const plain = document.querySelector(`[data-case="${name}"]`)!;
				assert.equal(plain.querySelector("span[style]") === null, true, name);
				assert.equal(plain.textContent, "export const a = 1;");
			}
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("colors the first block only until the blocks on screen are told", async () => {
		const page = await pageStandIns({}, context);
		try {
			const code = Array.from({ length: 200 }, (_, line) => `export const a${line} = ${line};`).join("\n");
			page.render(
				<pre>
					<CodeText code={code} language="ts" />
				</pre>,
			);
			const blocks = () => [...document.querySelectorAll("[data-code-block]")];
			await waitFor(() => assert.equal(colored(blocks()[0]!, "keyword").length, 128), { timeout: 30_000 });
			assert.equal(blocks().length, 4, "blocks of 64 lines");
			for (const block of blocks().slice(1))
				assert.equal(block.querySelector("span[style]") === null, true, "a block not shown stays plain");
			assert.equal(document.querySelector("pre")?.textContent, code);
		} finally {
			await page.close(context);
		}
	});
});

/** A stand-in tokenizer: each line one token in red, each call recorded with the line it starts at. */
function standInTokenizer(options: { readonly costMs?: number; readonly failLoads?: number } = {}) {
	const calls: string[] = [];
	let loads = 0;
	let loaded = false;
	const tokenize: Tokenize = (code) => {
		calls.push(code.split("\n")[0] ?? "");
		const until = performance.now() + (options.costMs ?? 0);
		while (performance.now() < until);
		// SAFETY: the hook only hands a state back to the tokenizer that made it.
		const state = { calls: calls.length } as unknown as GrammarState;
		return { lines: code.split("\n").map((line) => [{ content: line, color: "red" }]), state };
	};
	const tokenizer: CodeTokenizer = {
		ready: () => (loaded ? tokenize : undefined),
		load: async () => {
			loads++;
			if (loads <= (options.failLoads ?? 0)) throw new Error("the grammar's chunk failed");
			loaded = true;
			return tokenize;
		},
	};
	return { tokenizer, calls, loads: () => loads };
}

/** `useCodeColors`' answers, each one it gave (a new object is a new answer). */
function Probe(props: { readonly code: string; readonly shown?: ShownLines; readonly answers: CodeColors[] }) {
	const colors = useCodeColors(props.code, "x", props.shown);
	if (props.answers.at(-1) !== colors) props.answers.push(colors);
	return null;
}

/** Lines `l0` to `l<count - 1>`. */
const linesTo = (count: number) => Array.from({ length: count }, (_, line) => `l${line}`).join("\n");

describe("useCodeColors' tokenizing", () => {
	it("colors a task at a time, the page's turn between, until the lines shown are colored", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer } = standInTokenizer({ costMs: 3 });
		const answers: CodeColors[] = [];
		try {
			const render = (code: string) =>
				page.render(
					<CodeTokenizerContext value={tokenizer}>
						<Probe code={code} shown={{ from: 0, to: 400 }} answers={answers} />
					</CodeTokenizerContext>,
				);
			render("first");
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 1));
			answers.length = 0;
			render(linesTo(400));
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 400));
			// 8 lines a call at 3 ms: about 4 calls a task of 10 ms.
			const counts = answers.map((each) => each.lines.length).filter((count) => count > 0);
			assert.ok(counts.length >= 5, `colored in ${counts.length} tasks: ${counts.join(", ")}`);
			assert.ok(counts[0]! < 100, `the first task colored ${counts[0]} lines`);
		} finally {
			await page.close(context);
		}
	});

	it("goes on from where it stood every block: code that grows, a window further down", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer, calls } = standInTokenizer();
		const answers: CodeColors[] = [];
		const render = (code: string, shown: ShownLines) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={code} shown={shown} answers={answers} />
				</CodeTokenizerContext>,
			);
		try {
			render(linesTo(130), { from: 0, to: 130 });
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 130));
			calls.length = 0;
			// Its last line grown and a line more, shown from line 128: on from there, kept as line 127 was not the last.
			render(`${linesTo(130)}0\nmore`, { from: 128, to: 192 });
			await waitFor(() => assert.equal(answers.at(-1)?.from, 128));
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 3));
			assert.equal(calls[0], "l128", "code that grew: from the state kept above its window");
			assert.equal(answers.at(-1)?.lines[1]?.[0]?.content, "l1290");

			calls.length = 0;
			render(linesTo(300), { from: 192, to: 256 });
			await waitFor(() => assert.equal(answers.at(-1)?.from, 192));
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 64));
			assert.equal(calls[0], "l128", "a window further down: from the last state kept above it");
			assert.equal(answers.at(-1)?.lines[0]?.[0]?.content, "l192");
			calls.length = 0;
			render(linesTo(300), { from: 64, to: 128 });
			await waitFor(() => assert.equal(answers.at(-1)?.from, 64));
			assert.equal(calls[0], "l64", "from the state kept at its block");
		} finally {
			await page.close(context);
		}
	});

	it("goes on from a kept state only for code that starts with its lines, whole", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer, calls } = standInTokenizer();
		const answers: CodeColors[] = [];
		const render = (code: string, shown: ShownLines) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={code} shown={shown} answers={answers} />
				</CodeTokenizerContext>,
			);
		const lines = Array.from({ length: 130 }, (_, line) => `l${line}`);
		try {
			render(lines.join("\n"), { from: 0, to: 130 });
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 130));
			// Line 127, the last before the state kept at 128, grown: that state is another code's.
			calls.length = 0;
			const grown = lines.with(127, "l127x").join("\n");
			render(grown, { from: 128, to: 130 });
			await waitFor(() => assert.equal(answers.at(-1)?.from, 128));
			assert.equal(calls[0], "l64", "a line grown before a kept state: from the state before it");
			// Line 5 changed, its length the same (the kept states' line breaks where they were): none holds.
			calls.length = 0;
			render(lines.with(5, "x5").join("\n"), { from: 64, to: 128 });
			await waitFor(() => assert.equal(answers.at(-1)?.from, 64));
			assert.equal(calls[0], "l0", "a line changed above every kept state: from the start");
		} finally {
			await page.close(context);
		}
	});

	it("reports a failed load, leaves the code plain, and loads again at the next use", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer, loads } = standInTokenizer({ failLoads: 1 });
		const answers: CodeColors[] = [];
		const render = (code: string) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={code} answers={answers} />
				</CodeTokenizerContext>,
			);
		try {
			render("a");
			await waitFor(() => assert.equal(page.errors.length, 1));
			assert.match(
				String(page.errors[0]),
				/p4 web: the code colors could not load: Error: the grammar's chunk failed/,
			);
			assert.deepEqual(
				answers.map((each) => each.lines.length),
				[0],
			);
			render("b");
			await waitFor(() => assert.equal(answers.at(-1)?.lines[0]?.[0]?.content, "b"));
			assert.equal(loads(), 2);
		} finally {
			(page.errors as unknown[]).length = 0;
			await page.close(context);
		}
	});
});

describe("codeLanguage", () => {
	it("reads a file's language from its extension, as Shiki names it", () => {
		assert.equal(codeLanguage("src/app.ts"), "ts");
		assert.equal(codeLanguage("Component.TSX"), "tsx");
		assert.equal(codeLanguage("/srv/a.b/config.yml"), "yml");
		assert.equal(codeLanguage("index.htm"), "html");
		assert.equal(codeLanguage("vector.h"), "c");
		assert.equal(codeLanguage("notes.txt"), "txt", "a language Shiki doesn't know stays plain");
	});

	it("reads a whole name where it names one, none for a name without an extension", () => {
		assert.equal(codeLanguage("deploy/Dockerfile"), "docker");
		assert.equal(codeLanguage("Makefile"), "make");
		assert.equal(codeLanguage(".env"), "dotenv");
		assert.equal(codeLanguage("LICENSE"), undefined);
		assert.equal(codeLanguage(".hidden"), undefined);
		assert.equal(codeLanguage(""), undefined);
	});
});
