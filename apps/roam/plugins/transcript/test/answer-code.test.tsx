// An answer's code as the reader scrolls (`code-ahead.ts`), in Chromium: what shows is colored in every frame, code far
// away is plain text, and neither changes a size. A word a selection ends in stays.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { AnswerMarkdown } from "../answer-markdown.tsx";
import { plainInView } from "../code-ahead.ts";

/** An answer of `blocks` code blocks of `lines` lines, each after a paragraph. */
const answer = (blocks: number, lines: number): string =>
	Array.from({ length: blocks }, (_, block) =>
		[
			`Block ${block}:`,
			"",
			"```ts",
			...Array.from({ length: lines }, (_, line) => `const a${line} = "${block}"; // <b>${line}</b> & more`),
			"```",
		].join("\n"),
	).join("\n\n");

/** The text in a scroller of its own, at its end, its code colored; `blocks` its code blocks, oldest first. */
async function opened(text: string) {
	const page = await componentPage({ builtIns: [] });
	page.render(
		<div data-transcript-scroller="" style={{ blockSize: 700, overflowY: "auto" }}>
			<AnswerMarkdown text={text} />
		</div>,
	);
	const list = await waitFor(() => {
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]");
		assert.ok(scroller !== null && scroller.querySelector("[data-code-snippet]") !== null, "the code drawn");
		return scroller;
	});
	list.scrollTop = list.scrollHeight;
	const blocks = [...list.querySelectorAll<HTMLElement>("[data-code-snippet]")];
	await waitFor(() => assert.ok(colored(blocks.at(-1)!) > 0, "the last block's colors"));
	return { list, blocks };
}

const colored = (block: HTMLElement): number => block.querySelectorAll("[data-code-piece] > span").length;

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe("an answer's code", () => {
	it("is colored in every frame that shows it, and plain far away, its size the same", async () => {
		const { list, blocks } = await opened(answer(90, 12));
		await waitFor(() => assert.equal(colored(blocks[0]!), 0, "the first block, far above, is plain"));
		const text = blocks.map((block) => block.textContent);
		const heights = blocks.map((block) => block.offsetHeight);
		const height = list.scrollHeight;
		const views = list.scrollHeight / list.clientHeight;
		assert.ok(views > 16, `${views} views of code`);
		// Up and down again: in steps a flick makes, and in one jump to the other end.
		const end = list.scrollTop;
		const places: number[] = [];
		for (let top = end; top > 0; top -= 700) places.push(top);
		for (const top of [...places, 0, ...places.toReversed(), 0, end]) {
			list.scrollTop = top;
			await frame();
			assert.equal(plainInView(list), 0, `plain code in view at ${top}`);
		}
		await waitFor(() => assert.equal(colored(blocks[0]!), 0, "the first block plain again"));
		assert.ok(colored(blocks.at(-1)!) > 0, "the last one colored");
		assert.deepEqual(
			blocks.map((block) => block.textContent),
			text,
			"the same text",
		);
		assert.deepEqual(
			blocks.map((block) => block.offsetHeight),
			heights,
			"the same heights",
		);
		assert.equal(list.scrollHeight, height);
	});

	it("colors only the near lines of a long block", async () => {
		const { list, blocks } = await opened(answer(1, 900));
		const pieces = [...blocks[0]!.querySelectorAll("[data-code-piece]")];
		assert.equal(pieces.length, Math.ceil(900 / 32));
		assert.equal(pieces[0]!.childElementCount, 0, "its first lines are plain");
		assert.ok(pieces.at(-1)!.childElementCount > 0, "its last ones colored");
		const code = blocks[0]!.querySelector<HTMLElement>("code")!;
		const line = Number.parseFloat(getComputedStyle(code).lineHeight);
		assert.ok(Math.abs(code.offsetHeight / 900 - line) < 0.1, `${code.offsetHeight} px: no line between the pieces`);
		document.getSelection()!.setBaseAndExtent(pieces[0]!.firstChild!, 0, pieces[3]!.firstChild!, 5);
		assert.equal(
			document.getSelection()!.toString(),
			code.textContent.slice(0, code.textContent.indexOf("const a96") + 5),
		);
		document.getSelection()!.removeAllRanges();
		list.scrollTop = 0;
		await frame();
		assert.ok(pieces[0]!.childElementCount > 0, "the first lines as they show");
		await waitFor(() => assert.equal(pieces.at(-1)!.childElementCount, 0, "the last ones plain"));
	});

	it("keeps the words a selection ends in, until it moves", async () => {
		const { list, blocks } = await opened(answer(90, 12));
		const word = blocks.at(-1)!.querySelector("[data-code-piece] > span")!.firstChild!;
		const selection = document.getSelection()!;
		selection.setBaseAndExtent(word, 1, word, 4);
		const said = selection.toString();
		assert.equal(said.length, 3);
		list.scrollTop = 0;
		await waitFor(() => assert.equal(colored(blocks.at(-3)!), 0, "its neighbour is plain"));
		assert.ok(word.isConnected, "the selected word is still there");
		assert.equal(selection.toString(), said);
		selection.removeAllRanges();
		await waitFor(() => assert.equal(colored(blocks.at(-1)!), 0, "plain once nothing is selected in it"));
		// Selected as a whole, by its element: its ends are still words of its own.
		list.scrollTop = list.scrollHeight;
		await waitFor(() => assert.ok(colored(blocks.at(-1)!) > 0, "colored again"));
		selection.selectAllChildren(blocks.at(-1)!.querySelector("code")!);
		const whole = selection.toString();
		list.scrollTop = 0;
		await waitFor(() => assert.equal(colored(blocks.at(-3)!), 0, "its neighbour is plain"));
		assert.ok(colored(blocks.at(-1)!) > 0, "the selected one stays as it is");
		assert.equal(selection.toString(), whole);
		selection.removeAllRanges();
	});
});
