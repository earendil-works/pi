// An answer's code as the reader scrolls (`code-ahead.ts`), in Chromium: what shows is colored in every frame, code far
// away is plain text, and neither changes a size. A word a selection ends in stays.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type CodeTokenizer, colorAhead, plainInView, type Tokenize } from "../code-ahead.ts";
import { GrowingCode } from "../code-growing.ts";
import { transcriptPage } from "./transcript-page.tsx";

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

/** The answer's page, scrolled to its end, its code colored; `blocks` its code blocks, oldest first. */
async function opened(text: string) {
	const { show, page, probe } = await transcriptPage({ name: "Code" }, async () => ({}));
	const writer = await probe();
	await writer.stream({ text, deltas: 1 }, context);
	show();
	await page.loaded();
	const list = await waitFor(() => document.querySelector<HTMLElement>("[data-transcript-scroller]")!);
	const blocks = [...list.querySelectorAll<HTMLElement>("[data-transcript-markdown] [data-code-snippet]")];
	await waitFor(() => assert.ok(colored(blocks.at(-1)!) > 0, "the last block's colors"));
	return { list, blocks, writer };
}

const colored = (block: HTMLElement): number => block.querySelectorAll("[data-code-piece] > span").length;

/** Scrolls `list` to `top`: the next frame shows no plain code. */
async function shownAt(list: HTMLElement, top: number): Promise<void> {
	list.scrollTop = top;
	await frame();
	const { top: from, bottom: to } = list.getBoundingClientRect();
	for (const piece of list.querySelectorAll("[data-code-piece]")) {
		const { top, bottom } = piece.getBoundingClientRect();
		if (bottom > from && top < to) assert.ok(piece.childElementCount > 0, `plain at ${list.scrollTop}`);
	}
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

describe("an answer's code", () => {
	it("is colored in every frame that shows it, and plain far away, its size the same", async () => {
		const { list, blocks } = await opened(answer(90, 12));
		assert.equal(colored(blocks[0]!), 0, "the first block, far above, is plain");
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

	// Chromium's observer calls nothing near in a row it skips (`content-visibility`), until a frame shows it.
	it("is colored in the first frame that shows its row, however hard the throw", async () => {
		const { list, writer } = await opened(answer(1, 24));
		for (let at = 0; at < 26; at++) await writer.stream({ text: answer(1, 24), deltas: 1 }, context);
		const codes = () => [...list.querySelectorAll<HTMLElement>("[data-code-snippet]")];
		await waitFor(() => assert.ok(codes().length >= 26 && colored(codes().at(-1)!) > 0));
		const end = list.scrollTop;
		assert.ok(end > 12 * list.clientHeight, `${end} px of rows`);
		for (const step of [1, 2, 3, 4, 5]) {
			const by = step * list.clientHeight;
			for (let top = end; top > 0; top -= by) await shownAt(list, top);
			for (let top = 0; top < end; top += by) await shownAt(list, top);
		}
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

	it("colors far code that Find brings up, the hit still selected", async () => {
		const { list, blocks } = await opened(answer(90, 12));
		const selection = document.getSelection()!;
		for (const [at, hit] of [
			[0, "const a3"],
			[4, '= "4"; // <b>7'],
		] as const) {
			const text = blocks[at]!.querySelector("[data-code-piece]")!.firstChild!;
			assert.equal(colored(blocks[at]!), 0, "plain, far above");
			const from = text.textContent!.indexOf(hit);
			selection.setBaseAndExtent(text, from, text, from + hit.length);
			const top = selection.getRangeAt(0).getBoundingClientRect().top;
			list.scrollTop += top - list.getBoundingClientRect().top - 200;
			await frame();
			assert.equal(plainInView(list), 0, "colored in the frame that shows it");
			assert.equal(selection.toString(), hit);
			assert.ok(blocks[at]!.contains(selection.anchorNode) && colored(blocks[at]!) > 0);
			selection.removeAllRanges();
			list.scrollTop = list.scrollHeight;
			await waitFor(() => assert.equal(colored(blocks[0]!), 0, "far again"));
		}
	});

	it("is colored while it is written, line by line, in every frame, what stands there staying as it is", async () => {
		const { list, writer } = await opened(answer(1, 12));
		const code = Array.from({ length: 70 }, (_, at) => `const b${at} = { on: "${at}" }; // <b>\u0026</b>`).join("\n");
		const frames: string[] = [];
		const kept = new Map<number, Node>();
		const look = () => {
			const block = [...list.querySelectorAll<HTMLElement>("[data-code-snippet]")][1];
			if (block === undefined) return;
			const pieces = [...block.querySelectorAll<HTMLElement>("[data-code-piece]")];
			const text = pieces.map((piece) => piece.textContent).join("");
			frames.push(text);
			assert.equal(code.slice(0, text.length), text, "the code so far, to the letter");
			for (const piece of pieces) {
				for (const node of piece.childNodes)
					if (node instanceof Text) assert.doesNotMatch(node.data, /\bconst\b/, "a keyword in its color");
			}
			// The first word of each finished line stays the same node.
			for (const [at, piece] of pieces.entries()) {
				if (at === pieces.length - 1) continue;
				const first = piece.firstChild!;
				assert.ok((kept.get(at) ?? first) === first, "a full piece isn't written again");
				kept.set(at, first);
			}
		};
		let running = true;
		const { port1, port2 } = new MessageChannel();
		const failures: unknown[] = [];
		// Right after each frame painted.
		port1.onmessage = () => {
			try {
				look();
			} catch (error) {
				failures.push(error);
			}
			if (running) requestAnimationFrame(() => port2.postMessage(undefined));
		};
		requestAnimationFrame(() => port2.postMessage(undefined));
		const fence = "Now this:\n\n```ts\n";
		await writer.stream(
			{ text: `${fence}${code}`, deltas: 60, every: 30, startedAt: ids.epochMs(9), commit: false },
			context,
		);
		const block = () => [...list.querySelectorAll<HTMLElement>("[data-code-snippet]")][1]!;
		await waitFor(() => assert.equal(block()?.querySelector("code")?.textContent, code));
		const written = [...block().querySelectorAll("[data-code-piece]")].map((piece) => piece.firstChild);
		const height = block().offsetHeight;
		await writer.stream({ text: `${fence}${code}\n\`\`\`\n\nDone.`, deltas: 1, startedAt: ids.epochMs(9) }, context);
		await waitFor(() => assert.ok(list.textContent.includes("Done.")));
		await frame();
		await frame();
		running = false;
		// The look on its way is the last.
		await frame();
		await new Promise((resolve) => setTimeout(resolve, 50));
		port1.close();
		if (failures.length > 0) throw failures[0];
		assert.ok(new Set(frames).size > 20, `${new Set(frames).size} states of it seen`);
		const pieces = [...block().querySelectorAll("[data-code-piece]")];
		assert.ok(
			pieces.length === 3 && pieces.every((piece, at) => piece.firstChild === written[at]),
			"settled, it keeps what was written",
		);
		assert.equal(block().offsetHeight, height);
		assert.equal(block().querySelector("code")!.textContent, code);
	});
});

describe("code being written", () => {
	/** A tokenizer of words: each `k…` is a keyword, and it counts the letters it reads. */
	function words(ready = true) {
		const read = { letters: 0 };
		let now = ready;
		let loaded: (() => void) | undefined;
		const tokenize: Tokenize = (code, state) => {
			read.letters += code.length;
			const lines = code.split("\n").map((line) =>
				line.split(/(?= )/).map((content) => ({
					content,
					color: /^ ?k/.test(content)
						? "var(--semantic-color-text-code-keyword)"
						: "var(--semantic-color-text-code)",
				})),
			);
			return { kind: "tokens", lines: lines as never, state: Number(state ?? 0) + lines.length };
		};
		const tokenizer: CodeTokenizer = {
			grammar: () => (now ? { kind: "ready", tokenize } : { kind: "loading" }),
			load: () =>
				new Promise((done) => {
					loaded = () => {
						now = true;
						done({ kind: "ready", tokenize });
					};
				}),
		};
		return { read, tokenizer, arrive: () => loaded?.() };
	}

	/** A code block's element with room for `lines` lines, outside a list. */
	async function drawn(lines: number) {
		await componentPage({ builtIns: [] });
		const element = document.body.appendChild(document.createElement("div"));
		const pieces = Array.from({ length: Math.floor(lines / 32) + 1 }, () => "<span data-code-piece></span>");
		element.innerHTML = `<pre><code>${pieces.join("")}</code></pre>`;
		return element;
	}

	it("costs a word its line, however long the code is", async () => {
		const element = await drawn(200);
		const { read, tokenizer } = words();
		const growing = new GrowingCode(element, "x", tokenizer);
		const line = "key of some words";
		growing.write(Array.from({ length: 200 }, () => line).join("\n"));
		read.letters = 0;
		for (let to = 1; to <= line.length; to++)
			growing.write(`${Array.from({ length: 200 }, () => line).join("\n")}\n${line.slice(0, to)}`);
		assert.ok(read.letters < 2 * line.length * line.length, `${read.letters} letters read`);
		assert.equal(element.textContent, `${Array.from({ length: 201 }, () => line).join("\n")}`);
	});

	it("gets its colors as its grammar comes, and begins anew where the code is another", async () => {
		const element = await drawn(4);
		const { tokenizer, arrive } = words(false);
		const growing = new GrowingCode(element, "x", tokenizer);
		growing.write("a kea\nb <kiwi>\nc k");
		assert.equal(element.textContent, "a kea\nb <kiwi>\nc k");
		const piece = element.querySelector("[data-code-piece]")!;
		assert.equal(piece.childElementCount, 0, "no colors while it loads");
		assert.equal(element.dataset.colors, "coming", "nor words that would change theirs");
		arrive();
		await waitFor(() =>
			assert.deepEqual(
				[...piece.children].map((word) => word.textContent),
				[" kea\n", " k"],
			),
		);
		assert.equal(element.textContent, "a kea\nb <kiwi>\nc k");
		// A fence at its end: what looked like a line of code goes.
		growing.write("a kea\nb");
		assert.equal(element.textContent, "a kea\nb");
		growing.write("a kea");
		assert.equal(element.textContent, "a kea");
		assert.deepEqual(
			[...piece.children].map((word) => word.textContent),
			[" kea"],
		);
	});

	it("shows its words plain where its grammar doesn't come", async () => {
		const element = await drawn(4);
		const { tokenizer } = words(false);
		const growing = new GrowingCode(element, "x", tokenizer);
		growing.write("a kea");
		assert.equal(element.dataset.colors, "coming");
		await waitFor(() => assert.equal(element.dataset.colors, undefined), { timeout: 4_000 });
		assert.equal(element.textContent, "a kea");
		growing.end();
		// Code that is all there alike.
		const stop = colorAhead(element, ["a kea"], "x", tokenizer);
		assert.equal(element.dataset.colors, "coming");
		stop();
		assert.equal(element.dataset.colors, undefined);
	});
});
