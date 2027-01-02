// What of a settled row takes a layer in the browser, in Chromium. Safari keeps one for each box that is positioned, clips,
// fades or is see-through, and walks all of them at each scroll: a chat full of paths had over forty a row. The boxes
// that need one get it back as a pointer comes.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { transcriptPage } from "./transcript-page.tsx";

/** What makes `row`'s boxes layers, each as its element and why. */
function layers(row: Element): string[] {
	const found: string[] = [];
	for (const element of row.querySelectorAll("*"))
		for (const pseudo of [undefined, "::before", "::after"]) {
			if (element.closest("svg") !== null && element.nodeName !== "svg") continue;
			const style = getComputedStyle(element, pseudo);
			if (style.display === "none" || (pseudo !== undefined && style.content === "none")) continue;
			const why = [
				style.position === "static" ? "" : style.position,
				style.display === "inline" || style.overflow === "visible" ? "" : "clips",
				style.maskImage === "none" ? "" : "mask",
				style.clipPath === "none" ? "" : "clip-path",
				style.opacity === "1" ? "" : "see-through",
				style.zIndex === "auto" ? "" : "z-index",
			].filter((each) => each !== "");
			if (why.length > 0) found.push(`${element.nodeName.toLowerCase()}${pseudo ?? ""}: ${why.join(", ")}`);
		}
	return found;
}

/** The row `part` is in. */
const rowOf = (part: string) => document.querySelector(part)!.closest("[data-row-key]")!;

describe("a settled row's layers", () => {
	it("are the clip of a run's line, none of an answer's words, and a code block's three", async () => {
		const { show, page, reader, probe } = await transcriptPage(
			{ name: "Layers", viewport: DESKTOP },
			async () => ({}),
		);
		const writer = await probe();
		await writer.say({ text: "Go.", from: reader }, context);
		for (const what of ["a", "b"]) await writer.call({ tool: "bash", what, result: "ok" }, context);
		await writer.stream({ text: "Done.\n\n- one\n- two", deltas: 1 }, context);
		await writer.say({ text: "And now?", from: reader }, context);
		await writer.stream({ text: "~~~\ncode\n~~~", deltas: 1 }, context);
		show();
		await page.loaded();
		await waitFor(() => assert.equal(document.querySelectorAll('[data-transcript-answer="final"]').length, 3));
		const line = "[data-transcript-activity]";
		const mouse = matchMedia("(hover: hover)").matches;
		assert.deepEqual(layers(rowOf(line)), ["span: clips"], "the line: its words, cut where they are too long");
		const [words, list, code] = [...document.querySelectorAll('[data-transcript-answer="final"]')].map(
			(block) => block.closest("[data-row-key]")!,
		);
		assert.deepEqual([layers(words!), layers(list!)], [[], []], "words, a list and their foot");
		assert.deepEqual(
			layers(code!).filter((each) => !each.startsWith("article")),
			// With a mouse the copy button waits unseen over the code; without one (a headless Chromium may say it has none)
			// it stands beside it.
			["div: relative", "div: clips, mask", ...(mouse ? ["span: absolute, see-through"] : [])],
			"code: its block, its scroller, its copy button",
		);
		await page.user.hover(document.querySelector(line)!);
		await waitFor(() =>
			assert.ok(
				layers(rowOf(line)).some((each) => each.includes("mask")),
				"the line turns under a pointer: Elanor's drum",
			),
		);
	});
});
