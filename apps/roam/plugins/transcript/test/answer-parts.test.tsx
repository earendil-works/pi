// A long answer in parts (`answer-parts.ts`) in Chromium: every block at the place it has where the answer is one text in
// Elanor's Markdown, whatever stands before it, on a desktop and a phone; and the cut itself.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarkdownBlocks } from "@earendil-works/elanor-markdown/core";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useRef } from "react";
import { AnswerMarkdown, AnswerParts } from "../answer-markdown.tsx";
import { isLong, partsOf } from "../answer-parts.ts";
import { AnswerReveal } from "../answer-reveal.ts";
import rowStyles from "../rows/rows.module.css";
import { ANSWER_TAGS } from "../rows.ts";

/** A block of each kind an answer can have, in the words that write it. */
const KINDS: readonly ((at: number) => string)[] = [
	(at) => `Paragraph ${at} with **words** and \`code\`, which goes on for a while so that it may wrap on a phone.`,
	(at) => `# First ${at}`,
	(at) => `## Second ${at}`,
	(at) => `### Third ${at}`,
	(at) => `##### Fifth ${at}`,
	(at) => `- one ${at}\n- two\n  - three`,
	(at) => `1. one ${at}\n\n2. two`,
	(at) => `\`\`\`ts\nconst a = ${at};\n\`\`\``,
	(at) => `| a | b |\n| --- | --- |\n| ${at} | 2 |`,
	(at) => `> Quoted ${at}\n>\n> twice`,
	() => "---",
	(at) => `<details><summary>More ${at}</summary>\n\nInside.\n\n</details>`,
	(at) => `<div align="center"><h2>In a box ${at}</h2></div>`,
	(at) => `<h3 align="center">Centred ${at}</h3>`,
	(at) => `<!-- nothing ${at} -->`,
	(at) => `[ref${at}]: https://example.com/${at}`,
	(at) => `$$\nx^${at}\n$$`,
	(at) => `\`\`\`mermaid\ngraph LR\n  A[Start] --> B[Part ${at}]\n\`\`\``,
];

/** An answer in which each kind of block follows each, itself too. */
const TEXT = KINDS.flatMap((first, a) => KINDS.map((second, b) => `${first(a)}\n\n${second(b)}`)).join("\n\n");

/** Where each element of a block under `root` stands, from the first one's top. */
function places(root: Element): string[] {
	const blocks = "p, h2, h3, h4, h5, h6, li, pre, table, blockquote, hr, details, figure, [role=separator]";
	// What stands above a part's first block for the rules alone isn't drawn.
	const parts = [...root.querySelectorAll(blocks)].filter((part) => part.getClientRects().length > 0);
	const top = parts[0]!.getBoundingClientRect().top;
	return parts.map((part) => {
		const box = part.getBoundingClientRect();
		return `${part.localName} ${(box.top - top).toFixed(1)} ${box.left.toFixed(1)} ${box.width.toFixed(1)} ${box.height.toFixed(1)}`;
	});
}

/** How the plugin ultimate (2.202701.6, its `transcript.css`) spaces an answer's blocks, by what stands beside them. */
const ULTIMATE = `
	[data-transcript-markdown] > div > * + * { margin-block-start: 0.75rem; }
	[data-transcript-markdown] > div > * + [role="separator"],
	[data-transcript-markdown] > div > [role="separator"] + * { margin-block-start: 1.25rem; }
	[data-transcript-markdown] :not(:first-child):is(h2, h3, h4, h5, h6) { margin-block-start: 1.4em; }`;

describe("a long answer in parts", () => {
	const looks = [
		{ name: "on a desktop", viewport: DESKTOP, rules: "" },
		{ name: "on a phone", viewport: PHONE, rules: "" },
		{ name: "where a plugin spaces its blocks", viewport: DESKTOP, rules: ULTIMATE },
	];
	for (const { name, viewport, rules } of looks)
		it(`stands where it stands as one text, ${name}`, async (t) => {
			const page = await componentPage({ viewport, builtIns: [] });
			const sheet = new CSSStyleSheet();
			sheet.replaceSync(rules);
			document.adoptedStyleSheets.push(sheet);
			t.after(() => document.adoptedStyleSheets.splice(document.adoptedStyleSheets.indexOf(sheet), 1));
			page.render(
				<>
					<div className={rowStyles.answer} data-case="parts">
						<AnswerParts text={TEXT} writing={false} reveal={undefined} full={1} />
					</div>
					<div className={rowStyles.answer} data-case="whole">
						<AnswerMarkdown text={TEXT} />
					</div>
				</>,
			);
			const box = (name: string) => document.querySelector(`[data-case="${name}"]`)!;
			// Each in both, before and after every kind.
			const drawn = 2 * 2 * KINDS.length;
			await waitFor(() => assert.equal(document.querySelectorAll(".katex").length, drawn, "the formulas drawn"));
			await waitFor(
				() => assert.equal(document.querySelectorAll("figure svg").length, drawn, "the diagrams drawn"),
				{
					timeout: 20_000,
				},
			);
			const count = box("parts").querySelector("[data-transcript-markdown]")!.childElementCount;
			assert.ok(count > 500, `${count} parts`);
			assert.equal(box("parts").textContent, box("whole").textContent, "the same words in one element");
			const whole = places(box("whole"));
			assert.ok(whole.length > 700, `${whole.length} elements`);
			const cut = places(box("parts"));
			// A place that differs moves all below it: the first with what stands before it says which pair it is.
			const at = cut.findIndex((place, index) => place !== whole[index]);
			assert.deepEqual(at === -1 ? [] : cut.slice(at - 2, at + 1), at === -1 ? [] : whole.slice(at - 2, at + 1));
			assert.equal(
				box("parts").getBoundingClientRect().height.toFixed(1),
				box("whole").getBoundingClientRect().height.toFixed(1),
			);
		});

	it("is cut the same while it is written and once it is all there, at any letter", () => {
		const text = TEXT.slice(0, 9_000);
		const cutOf = (written: string, writing: boolean) => {
			const { settled, open, growing } = new MarkdownBlocks({ allowedTags: ANSWER_TAGS }).update(written, {
				writing,
			});
			return partsOf([...settled, ...open], growing).map(({ blocks, after }) => `${blocks[0]!.start} ${after}`);
		};
		const whole = cutOf(text, false);
		assert.ok(whole.length > 5, `${whole.length} parts`);
		for (let to = 1; to < text.length; to += 37) {
			const now = cutOf(text.slice(0, to), true);
			// All but the part being written in, and the one before it, whose last block the next may still join.
			assert.deepEqual(now.slice(0, -2), whole.slice(0, Math.max(0, now.length - 2)), `at ${to}`);
		}
	});

	it("is written in from part to part, and done with each it passed", async () => {
		const page = await componentPage({ builtIns: [] });
		const text = Array.from({ length: 40 }, (_, at) => `Paragraph ${at}, said in ${"a few more words ".repeat(9)}.`);
		const reveal = new AnswerReveal("start");
		const draw = (to: number, writing: boolean) =>
			page.render(<AnswerParts text={text.slice(0, to).join("\n\n")} writing={writing} reveal={reveal} />);
		const parts = () => [...document.querySelector("[data-transcript-markdown]")!.children] as HTMLElement[];
		const waiting = () => parts().map((part) => part.hasAttribute("data-revealing"));
		const hidden = () => [...CSS.highlights.get("elanor-reveal-hidden")!][0]!.toString();
		draw(30, true);
		await waitFor(() =>
			assert.ok(hidden().startsWith("Paragraph 0") || hidden().length > 3_000, "its first letters"),
		);
		assert.ok(parts().length >= 3 && waiting().every(Boolean), "all of its parts wait");
		await waitFor(() => assert.ok(!waiting()[0] && waiting().at(-1), "the first is passed, the last still waits"), {
			timeout: 10_000,
		});
		draw(40, false);
		await waitFor(() => assert.ok(waiting().at(-1), "and the one that came after"));
		assert.ok(reveal.revealing());
		reveal.complete();
		await waitFor(() => assert.ok(!reveal.revealing()), { timeout: 10_000 });
		assert.ok(!waiting().some(Boolean));
		assert.equal(CSS.highlights.get("elanor-reveal-hidden"), undefined, "nothing of it is left");
	});

	it("has highlights in the page only while the reader sees the words that come", async () => {
		const page = await componentPage({ builtIns: [] });
		const names = () => [...CSS.highlights.keys()].filter((name) => name.startsWith("elanor-reveal"));
		const reveal = new AnswerReveal("start");
		const draw = (text: string, above: number) =>
			page.render(
				<div data-transcript-scroller="" style={{ height: 400, overflow: "auto" }}>
					<div style={{ height: above }} />
					<AnswerParts text={text} writing={true} reveal={reveal} />
				</div>,
			);
		const words = "A few words come in. ".repeat(10);
		const shown = () => document.querySelector("[data-transcript-markdown]")!.textContent;
		draw(words, 0);
		await waitFor(() => assert.equal(names().length, 7, "the letters that wait, and those that fade in"));
		// The reader far above it: what comes is there at once.
		draw(words, 4_000);
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.deepEqual(names(), []);
		const seen = new Set<string>();
		const before = performance.now();
		draw(words.repeat(3), 4_000);
		while (performance.now() - before < 400) {
			await new Promise((resolve) => requestAnimationFrame(resolve));
			for (const name of names()) seen.add(name);
		}
		assert.equal(shown(), words.repeat(3).trim());
		assert.deepEqual([...seen], []);
		// Back at it, the next ones are written in again.
		document.querySelector("[data-transcript-scroller]")!.scrollTop = 4_000;
		await new Promise((resolve) => setTimeout(resolve, 100));
		draw(words.repeat(5), 4_000);
		await waitFor(() => assert.equal(names().length, 7));
		reveal.complete();
		await waitFor(() => assert.ok(!reveal.revealing()), { timeout: 5_000 });
		assert.deepEqual(names(), []);
	});

	it("shows as it comes, and ends, in a browser that paints no highlights", async (t) => {
		const page = await componentPage({ builtIns: [] });
		Object.defineProperty(CSS, "highlights", { value: undefined, configurable: true });
		t.after(() => Reflect.deleteProperty(CSS, "highlights"));
		const reveal = new AnswerReveal("start");
		page.render(<AnswerParts text="Words." writing={false} reveal={reveal} />);
		await waitFor(() => assert.equal(document.querySelector("[data-transcript-markdown]")?.textContent, "Words."));
		reveal.complete();
		assert.ok(!reveal.revealing(), "its foot comes");
	});

	it("has its height in the commit that draws it, where its words are there already: Back puts a reader above it", async () => {
		const page = await componentPage({ builtIns: [] });
		const table = ["| a | b |", "| --- | --- |", ...Array.from({ length: 12 }, (_, at) => `| ${at} | row |`)].join(
			"\n",
		);
		const words = Array.from({ length: 20 }, (_, at) => `Paragraph ${at}, said in ${"a few more words ".repeat(9)}.`);
		const heights: number[] = [];
		function Measured() {
			const root = useRef<HTMLDivElement>(null);
			useLayoutEffect(() => {
				heights.push(root.current!.offsetHeight);
			});
			return (
				<div ref={root}>
					<AnswerParts
						text={[...words, table, ...words].join("\n\n")}
						writing={true}
						reveal={new AnswerReveal("now")}
					/>
				</div>
			);
		}
		page.render(<Measured />);
		await waitFor(() => assert.ok(document.querySelector("[data-revealing]") !== null, "more of it may come"));
		assert.ok(document.querySelectorAll("tr").length === 13 && heights[0]! > 1_000);
		assert.deepEqual(heights, [document.querySelector<HTMLElement>("[data-transcript-markdown]")!.offsetHeight]);
	});

	it("is long by what may be more than one part", () => {
		assert.equal(isLong("A few words.\n\nAnd more."), false);
		assert.equal(isLong("A line.\n\n".repeat(30)), true);
	});
});
