// A megabyte of code in the text viewer (`text-viewer.tsx`, the base's `CodeText`), in Chromium at a phone's width
// (light) and a desktop's (dark): the File pane shows the whole text at once, colored only where it shows (a block or
// two of 64 lines, never the file's quarter of a million tokens as spans); scrolled to its end, the end is colored and
// the start no longer. Shots in `SHOTS` (`files-big-text-<width>-<scheme>`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { address } from "../../../test/coding-area.ts";
import { FILE, filesWorld, noErrors, piece } from "./files-world.ts";

/** A TypeScript module's lines: comments, a type, strings, a function. */
const MODULE = [
	"// Prices in the webshop's currency, rounded as the till rounds them.",
	"export type Price = { readonly cents: number; readonly currency: string };",
	"",
	"/** `price` with `rate` applied, rounded half up. */",
	"export function discounted(price: Price, rate: number): Price {",
	'\tif (rate < 0 || rate > 1) throw new RangeError("a rate is a share of 1");',
	"\treturn { cents: Math.round(price.cents * (1 - rate)), currency: price.currency };",
	"}",
	"",
].join("\n");

/** About a megabyte of the module, over and over (`FILES_TEXT_MAX` is 1 MiB). */
const BIG = MODULE.repeat(Math.floor(1_000_000 / MODULE.length));

/** An expression: the text's blocks colored, as their indexes. */
const COLORED_BLOCKS = `[...document.querySelectorAll("[data-files-text] [data-code-block]")]
	.filter((block) => block.querySelector("span[style*='--semantic-color-text-code-keyword']") !== null)
	.map((block) => Number(block.dataset.codeBlock))`;

for (const [viewport, colorScheme] of [
	[PHONE, "light"],
	[DESKTOP, "dark"],
] as const) {
	const width = viewport.phone ? 400 : 1300;
	describe(`a megabyte of code in the text viewer at ${width} px`, { skip: BROWSER_SKIP }, () => {
		it("shows the whole text, colored only where it shows, at its start and once scrolled at its end", async () => {
			const w = await filesWorld(viewport, "at", colorScheme);
			try {
				const { page } = w;
				await writeFile(join(w.dir, "prices.ts"), BIG);
				await page.open(address(w.path, piece(w, join(w.dir, "prices.ts"), FILE)));
				await page.browser.wait(
					`document.querySelector("[data-files-text]")?.textContent.length === ${BIG.length}`,
				);
				await page.browser.wait(`${COLORED_BLOCKS}.includes(0)`);
				const blocks = await page.browser.evaluate<number>(
					`document.querySelectorAll("[data-files-text] [data-code-block]").length`,
				);
				assert.equal(blocks, Math.ceil(BIG.split("\n").length / 64));
				const top = await page.browser.evaluate<number[]>(COLORED_BLOCKS);
				assert.ok(top.length <= 3, `colored at the start: ${top.join(", ")}`);
				await page.browser.screenshot(join(SHOTS, `files-big-text-${width}-${colorScheme}.png`));

				await page.browser.evaluate(`(() => {
					const text = document.querySelector("[data-files-text]");
					let scroller = text.parentElement;
					while (scroller.scrollHeight <= scroller.clientHeight || getComputedStyle(scroller).overflowY === "visible")
						scroller = scroller.parentElement;
					scroller.scrollTop = scroller.scrollHeight;
				})()`);
				await page.browser.wait(`${COLORED_BLOCKS}.includes(${blocks - 1})`);
				const end = await page.browser.evaluate<number[]>(COLORED_BLOCKS);
				assert.ok(!end.includes(0), "the start no longer colored");
				assert.ok(end.length <= 3, `colored at the end: ${end.join(", ")}`);
				// The whole text reads as it is.
				assert.equal(
					await page.browser.evaluate<boolean>(
						`document.querySelector("[data-files-text]").textContent === ${JSON.stringify(BIG)}`,
					),
					true,
				);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	});
}
