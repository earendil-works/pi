// The page's code colors (`src/api/v1/web/code-colors.ts`, `code-lines.ts`) on page stand-ins: `CodeText` colors code
// in its language with the page's Shiki once it and the grammar loaded, leaves code plain in a language Shiki doesn't
// color and without one, and colors only the blocks on screen (the first, until an observer tells: jsdom has none);
// `useCodeColors` over a stand-in tokenizer colors a task at a time, about 10 ms of each page task shared by all code
// (each code's first block at once), keeps where the grammar stood every block, so a window further down, also in code
// that grew or changed far above it, starts from there, but only for code that starts with those lines whole (a last
// line grown changes the state after it); starts over once the grammar was replaced, the colors shown staying; splits
// its code once; keeps carriage returns; a failed load is reported, the code stays plain, and the next use loads again.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type CodeColors, CodeLines, CodeText, type ShownLines, useCodeColors } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect, useLayoutEffect, useState } from "react";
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
			await waitFor(() => assert.deepEqual(colored(ts, "keyword"), ["export", "const"]));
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

	// Astra, round 1: Shiki rebuilds a grammar embedding a language loaded later (Markdown's fences, TypeScript), and a
	// state kept of the old grammar failed ("Not supported!").
	it("colors on past a state kept of a grammar that loading another language rebuilt", async () => {
		const page = await pageStandIns({}, context);
		const markdown = ["```ts", ...Array.from({ length: 80 }, (_, line) => `export const v${line} = ${line};`), "```"];
		const answers: CodeColors[] = [];
		const render = (from: number, typescript: boolean) =>
			page.render(
				<>
					<MarkdownProbe code={markdown.join("\n")} from={from} answers={answers} />
					<pre>{typescript ? <CodeText code="const a = 1;" language="ts" /> : null}</pre>
				</>,
			);
		try {
			// Markdown's grammar, TypeScript not loaded: its fence's lines plain, the state at line 64 kept.
			render(0, false);
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 64));
			render(0, true);
			await waitFor(() => assert.ok(document.querySelector("pre span[style]") !== null));
			render(64, true);
			await waitFor(() => assert.equal(answers.at(-1)?.from, 64));
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 18));
			assert.deepEqual(page.errors, [], "colored on, nothing failed");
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
			await waitFor(() => assert.equal(colored(blocks()[0]!, "keyword").length, 128));
			assert.equal(blocks().length, 4, "blocks of 64 lines");
			for (const block of blocks().slice(1))
				assert.equal(block.querySelector("span[style]") === null, true, "a block not shown stays plain");
			assert.equal(document.querySelector("pre")?.textContent, code);
		} finally {
			await page.close(context);
		}
	});
});

/** Markdown's colors of `code`'s lines `from` to `from + 64`, each answer kept. */
function MarkdownProbe(props: { readonly code: string; readonly from: number; readonly answers: CodeColors[] }) {
	const colors = useCodeColors(props.code, "md", { from: props.from, to: props.from + 64 });
	if (props.answers.at(-1) !== colors) props.answers.push(colors);
	return null;
}

/** The stand-in tokenizer's colors, one per grammar it had. */
const COLORS = ["red", "blue"] as const;

/**
 * A stand-in tokenizer: each line one token in red (blue once its grammar was replaced), each call recorded with the
 * line it starts at, `costMs` long; `replace()` replaces its grammar (states it answered before are of the old one).
 */
function standInTokenizer(options: { readonly costMs?: number; readonly failLoads?: number } = {}) {
	const calls: string[] = [];
	let loads = 0;
	let loaded = false;
	let grammar = 0;
	const replaced: number[] = [];
	const tokenize: Tokenize = (code, state) => {
		if (state !== undefined && (state as { readonly grammar: number }).grammar !== grammar) {
			replaced.push(calls.length);
			return { kind: "replaced" };
		}
		calls.push(code.split("\n")[0] ?? "");
		const until = performance.now() + (options.costMs ?? 0);
		while (performance.now() < until);
		const lines = code.split("\n").map((line) => [{ content: line, color: COLORS[grammar % 2] }]);
		return { kind: "tokens", lines, state: { grammar } };
	};
	const tokenizer: CodeTokenizer = {
		grammar: () => (loaded ? { kind: "ready", tokenize } : { kind: "loading" }),
		load: async () => {
			loads++;
			if (loads <= (options.failLoads ?? 0)) throw new Error("the grammar's chunk failed");
			loaded = true;
			return { kind: "ready", tokenize };
		},
		warm: async () => {},
	};
	return {
		tokenizer,
		calls,
		replaced,
		loads: () => loads,
		replace: () => {
			grammar++;
		},
	};
}

/** `useCodeColors`' answers, each one it gave (a new object is a new answer). */
function Probe(props: { readonly code: string; readonly shown?: ShownLines; readonly answers: CodeColors[] }) {
	const colors = useCodeColors(props.code, "x", props.shown);
	if (props.answers.at(-1) !== colors) props.answers.push(colors);
	return null;
}

/** Records the clock and the calls made when its layout effect runs: after its siblings' before it. */
function Mark(props: {
	readonly at: number;
	readonly marks: { readonly at: number; readonly clock: number; readonly calls: number }[];
	readonly clock: () => number;
	readonly calls: readonly unknown[];
}) {
	const { at, marks, clock, calls } = props;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a mark per window asked for, `at` its one input.
	useLayoutEffect(() => {
		// Once per window: StrictMode's replayed mount runs this again.
		if (marks.at(-1)?.at !== at) marks.push({ at, clock: clock(), calls: calls.length });
	}, [at]);
	return null;
}

/** Calls `replace` in its layout effect, after its siblings' first coloring. */
function Replace({ replace }: { readonly replace: () => void }) {
	useLayoutEffect(replace, []);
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

	it("starts over from the start once the grammar was replaced, the colors shown staying until the new ones", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer, calls, replaced, replace } = standInTokenizer();
		const answers: CodeColors[] = [];
		const render = (shown: ShownLines) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={linesTo(130)} shown={shown} answers={answers} />
				</CodeTokenizerContext>,
			);
		try {
			render({ from: 0, to: 130 });
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 130));
			// Loading a language the grammar embeds replaced it: the state kept at line 128 is the old grammar's.
			replace();
			calls.length = 0;
			const before = answers.length;
			render({ from: 128, to: 130 });
			// Told so, it goes on in the same task: from the start.
			await waitFor(() => assert.equal(replaced.length, 1));
			assert.equal(calls[0], "l0", "a replaced grammar: from the start");
			await waitFor(() => assert.equal(answers.at(-1)?.from, 128));
			assert.equal(answers.at(-1)?.lines[0]?.[0]?.color, "blue");
			assert.ok(
				answers.slice(before).every((each) => each.lines.length > 0),
				"the colors shown before stay until the new ones come",
			);
		} finally {
			await page.close(context);
		}
	});

	it("shares about 10 ms of each page task among all code, but each code's first block colors at once", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer } = standInTokenizer({ costMs: 2 });
		const sections = Array.from({ length: 8 }, () => [] as CodeColors[]);
		const render = (code: string) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					{sections.map((answers, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the sections never move.
						<Probe key={index} code={code} shown={{ from: 0, to: 200 }} answers={answers} />
					))}
				</CodeTokenizerContext>,
			);
		try {
			render("first");
			await waitFor(() => assert.ok(sections.every((answers) => answers.at(-1)?.lines.length === 1)));
			for (const answers of sections) answers.length = 0;
			render(linesTo(200));
			await waitFor(() => assert.ok(sections.every((answers) => answers.at(-1)?.lines.length === 200)));
			// 8 lines a call at 2 ms: each first block is 16 ms, past the task's 10 ms, so nothing more in that task.
			assert.deepEqual(
				sections.map((answers) => answers.find((each) => each.lines.length > 0)?.lines.length),
				Array.from({ length: 8 }, () => 64),
				"each code's first block at once, nothing past it in the page task they share",
			);
		} finally {
			await page.close(context);
		}
	});

	// Astra, round 2: a jump to a distant hunk of a warm diff colored 64 unpainted lines per side before any yield.
	it("colors another window of the same code in the page tasks' shared time only", async (t) => {
		const page = await pageStandIns({}, context);
		let clock = 0;
		const calls: string[] = [];
		const tokenize: Tokenize = (code) => {
			clock += 10;
			calls.push(code.split("\n")[0] ?? "");
			return { kind: "tokens", lines: code.split("\n").map((line) => [{ content: line, color: "red" }]), state: 1 };
		};
		const tokenizer: CodeTokenizer = {
			grammar: () => ({ kind: "ready", tokenize }),
			load: async () => ({ kind: "ready", tokenize }),
			warm: async () => {},
		};
		const marks: { readonly at: number; readonly clock: number; readonly calls: number }[] = [];
		const answers: CodeColors[] = [];
		const render = (from: number) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={linesTo(64 * 24)} shown={{ from, to: from + 64 }} answers={answers} />
					<Probe code={linesTo(64 * 24)} shown={{ from, to: from + 64 }} answers={[]} />
					<Mark at={from} marks={marks} clock={() => clock} calls={calls} />
				</CodeTokenizerContext>,
			);
		t.mock.method(performance, "now", () => clock);
		try {
			render(0);
			await waitFor(() => assert.equal(marks.length, 1));
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 64));
			const before = { clock, calls: calls.length };
			render(64 * 20);
			await waitFor(() => assert.equal(marks.length, 2));
			assert.ok(
				(marks[1]?.calls ?? 0) - before.calls <= 1,
				`slices before the page's turn: ${(marks[1]?.calls ?? 0) - before.calls}`,
			);
			await waitFor(() => assert.equal(answers.at(-1)?.from, 64 * 20));
		} finally {
			t.mock.restoreAll();
			await page.close(context);
		}
	});

	// Astra, round 2: a grammar replaced while a coloring waits for its next task.
	it("starts over once the grammar was replaced across a wait for the next task", async (t) => {
		const page = await pageStandIns({}, context);
		let clock = 0;
		let grammar = 1;
		const calls: (readonly [number, string])[] = [];
		const tokenize: Tokenize = (code, state) => {
			if (state !== undefined && state !== grammar) return { kind: "replaced" };
			clock += 10;
			calls.push([grammar, code.split("\n")[0] ?? ""]);
			const color = grammar === 1 ? "red" : "blue";
			return { kind: "tokens", lines: code.split("\n").map((line) => [{ content: line, color }]), state: grammar };
		};
		const tokenizer: CodeTokenizer = {
			grammar: () => ({ kind: "ready", tokenize }),
			load: async () => ({ kind: "ready", tokenize }),
			warm: async () => {},
		};
		const answers: CodeColors[] = [];
		t.mock.method(performance, "now", () => clock);
		try {
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={linesTo(64 * 24)} shown={{ from: 0, to: 128 }} answers={answers} />
					<Replace
						replace={() => {
							grammar = 2;
						}}
					/>
				</CodeTokenizerContext>,
			);
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 128));
			// The first block at once with grammar 1; replaced before the next task: from the start with grammar 2.
			assert.deepEqual(calls[8], [2, "l0"], "replaced across a wait: from the start");
			assert.equal(answers.at(-1)?.lines[0]?.[0]?.color, "blue");
		} finally {
			t.mock.restoreAll();
			await page.close(context);
		}
	});

	it("splits code into lines once, whatever windows it shows", async (t) => {
		const page = await pageStandIns({}, context);
		const { tokenizer } = standInTokenizer();
		const answers: CodeColors[] = [];
		const code = linesTo(300);
		const render = (shown: ShownLines) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={code} shown={shown} answers={answers} />
				</CodeTokenizerContext>,
			);
		const split = String.prototype.split;
		let splits = 0;
		t.mock.method(String.prototype, "split", function (this: string, ...args: Parameters<string["split"]>) {
			if (this === code) splits++;
			return split.apply(this, args);
		});
		try {
			render({ from: 0, to: 64 });
			await waitFor(() => assert.equal(answers.at(-1)?.from, 0));
			// StrictMode calls the memo twice at the mount, both of one render.
			assert.equal(splits, 2, "the mount's split");
			for (const from of [64, 192]) {
				render({ from, to: from + 64 });
				await waitFor(() => assert.equal(answers.at(-1)?.from, from));
			}
			assert.equal(splits, 2, "no split for another window");
		} finally {
			t.mock.restoreAll();
			await page.close(context);
		}
	});

	it("goes on from the last block before a line changed far down", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer, calls } = standInTokenizer();
		const answers: CodeColors[] = [];
		const lines = Array.from({ length: 2048 }, (_, line) => `l${line}`);
		const render = (code: string) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={code} shown={{ from: 1984, to: 2048 }} answers={answers} />
				</CodeTokenizerContext>,
			);
		try {
			render(lines.join("\n"));
			await waitFor(() => assert.equal(answers.at(-1)?.lines.length, 64));
			calls.length = 0;
			const before = answers.length;
			render(lines.with(1000, "x1000").join("\n"));
			await waitFor(() => assert.ok(answers.length > before && answers.at(-1)?.lines.length === 64));
			assert.equal(calls[0], "l960", "from the block the changed line is in");
		} finally {
			await page.close(context);
		}
	});

	it("keeps a line's carriage return in its colors: colored text reads as the code", async () => {
		const page = await pageStandIns({}, context);
		const { tokenizer } = standInTokenizer();
		const code = Array.from({ length: 10 }, (_, line) => `l${line}`).join("\r\n");
		try {
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<pre>
						<CodeText code={code} language="x" />
					</pre>
				</CodeTokenizerContext>,
			);
			await waitFor(() => assert.equal(document.querySelectorAll("pre span[style]").length, 10));
			assert.equal(document.querySelector("pre")?.textContent, code, "every line's carriage return kept");
		} finally {
			await page.close(context);
		}
	});

	it("reports a failed load, leaves the code plain, and loads again at the next use", async () => {
		const page = await pageStandIns({}, context);
		// The mount loads twice, its first failing before StrictMode's replayed mount loads again: both fail, each said.
		const { tokenizer, loads } = standInTokenizer({ failLoads: 2 });
		const answers: CodeColors[] = [];
		const render = (code: string) =>
			page.render(
				<CodeTokenizerContext value={tokenizer}>
					<Probe code={code} answers={answers} />
				</CodeTokenizerContext>,
			);
		try {
			render("a");
			await waitFor(() => assert.equal(page.errors.length, 2));
			for (const error of page.errors)
				assert.match(
					String(error),
					/pi-roam web: the code colors could not load: Error: the grammar's chunk failed/,
				);
			assert.deepEqual(
				answers.map((each) => each.lines.length),
				[0],
			);
			render("b");
			await waitFor(() => assert.equal(answers.at(-1)?.lines[0]?.[0]?.content, "b"));
			assert.equal(loads(), 3);
		} finally {
			(page.errors as unknown[]).length = 0;
			await page.close(context);
		}
	});
});

describe("CodeLines' blocks on screen", () => {
	// Page audit round 2 (base-web P5): an inline `onShown` setting a new range each time recreated the observer at
	// every render, and the new observer told the same block again, without end.
	it("tells an inline `onShown` the lines shown once: a new callback each render keeps its observer", async () => {
		const page = await pageStandIns({}, context);
		let observers = 0;
		// An observer that tells its first block on screen as it starts watching, as a browser's does.
		class Observing {
			readonly #told: (entries: readonly { target: Element; isIntersecting: boolean }[]) => void;
			#stopped = false;
			constructor(told: (entries: readonly { target: Element; isIntersecting: boolean }[]) => void) {
				observers += 1;
				this.#told = told;
			}
			observe(target: Element) {
				if (target.getAttribute("data-code-block") !== "0") return;
				queueMicrotask(() => {
					if (!this.#stopped) this.#told([{ target, isIntersecting: true }]);
				});
			}
			disconnect() {
				this.#stopped = true;
			}
		}
		Object.defineProperty(window, "IntersectionObserver", { value: Observing, configurable: true, writable: true });
		const told: ShownLines[] = [];
		const committed = Promise.withResolvers<void>();
		function Inline() {
			const [shown, setShown] = useState<ShownLines>();
			// The parent's commit after the first report: its passive effect runs after its child's, which recreated the
			// observer then if a new callback made it.
			useEffect(() => {
				if (shown !== undefined) committed.resolve();
			}, [shown]);
			return (
				<pre>
					<CodeLines
						lines={["a", "b"]}
						colors={NO_COLORS}
						onShown={(shown) => {
							told.push(shown);
							setShown(shown);
						}}
					/>
				</pre>
			);
		}
		try {
			page.render(<Inline />);
			await committed.promise;
			// The mount's observer, made again by StrictMode's replayed mount (the first disconnected): none after it.
			assert.deepEqual([observers, told.length], [2, 1], "one observer kept, told once");
		} finally {
			await page.close(context);
		}
	});
});

const NO_COLORS: CodeColors = { from: 0, lines: [] };
