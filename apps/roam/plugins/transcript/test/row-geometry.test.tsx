// Safari gives a positioned chip and a clipped icon a layer each: a sent file's chip has neither. In the last cell of a
// wide table it stays inside the table that scrolls, and moves with it.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { transcriptPage } from "./transcript-page.tsx";

describe("icons and file chips in a transcript", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`in WebKit keeps a file inside its wide table on a ${viewport.phone ? "phone" : "desktop"}`, async (t) => {
			const supports = CSS.supports.bind(CSS);
			t.mock.method(CSS, "supports", (key: string, value?: string) =>
				value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
			);
			const { show, page, probe } = await transcriptPage(
				{ name: "Chips", viewport, builtIns: ["files"] },
				async () => ({}),
			);
			// The chip is in the last cell, past the right edge.
			const text = [
				"`images/icon.png`",
				"",
				"| Wide | File |",
				"| --- | --- |",
				`| ${"x".repeat(240)} | \`scripts/build.mjs\` |`,
			].join("\n");
			await (await probe()).stream({ text, deltas: 1 }, context);
			show();
			await page.loaded();
			const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
			const file = 'td [data-mention-copy][data-mention-type="pi.files.file"]';
			await waitFor(() => assert.ok(list.querySelector(file) !== null, "path chip"), { timeout: 5000 });
			const chip = list.querySelector<HTMLElement>(file)!;
			const table = chip.closest<HTMLElement>("[data-fade]")!;
			const cell = chip.closest("td")!;
			assert.ok(table.scrollWidth > table.clientWidth, "the table scrolls");
			assert.equal(list.scrollWidth, list.clientWidth, "nothing escapes the table");
			assert.equal(getComputedStyle(chip.querySelector("svg")!).overflow, "visible");
			const picture = list.querySelector('[data-mention-open][data-mention-type="pi.files.file"]')!;
			assert.equal(getComputedStyle(picture).position, "static");
			const offset = () => chip.getBoundingClientRect().left - cell.getBoundingClientRect().left;
			const before = offset();
			const edge = () => table.getBoundingClientRect().right;
			assert.ok(chip.getBoundingClientRect().left > edge(), "past the right edge");
			table.scrollLeft = table.scrollWidth;
			assert.ok(table.scrollLeft > 0, "the rightmost cell reached");
			assert.ok(chip.getBoundingClientRect().right <= edge(), "the chip in view");
			assert.equal(list.scrollWidth, list.clientWidth, "still inside");
			assert.equal(chip.textContent, "scripts/build.mjs");
			assert.equal(offset(), before, "moved with its cell");
		});
	}
});
