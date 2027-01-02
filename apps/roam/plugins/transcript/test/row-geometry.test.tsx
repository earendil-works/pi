// Safari gives a positioned chip and a clipped icon a layer each. Flatten only the wrappers
// that can do without one. A file's hidden copy text must never escape a scrolling table.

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
			// The chip and the words a copy takes are in the last cell, past the right edge.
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
			const file = 'td [data-mention-copy] [data-mention-type="pi.files.file"]';
			await waitFor(() => assert.ok(list.querySelector(file) !== null, "path chip"), { timeout: 5000 });
			const chip = list.querySelector<HTMLElement>(file)!;
			const icon = chip.querySelector("svg")!;
			const table = chip.closest<HTMLElement>("[data-fade]")!;
			assert.ok(table.scrollWidth > table.clientWidth, "the table scrolls");
			assert.equal(list.scrollWidth, list.clientWidth, "nothing escapes the table");
			assert.equal(getComputedStyle(icon).overflow, viewport.phone ? "hidden" : "visible");
			const picture = list.querySelector('[data-mention-open] [data-mention-type="pi.files.file"]')!;
			assert.equal(getComputedStyle(picture).position, viewport.phone ? "relative" : "static");
			const said = chip.querySelector('[data-file-chip="said"]')!;
			const offset = () => said.getBoundingClientRect().left - chip.getBoundingClientRect().left;
			const before = offset();
			table.scrollLeft = table.scrollWidth;
			assert.ok(table.scrollLeft > 0, "the rightmost cell reached");
			assert.equal(list.scrollWidth, list.clientWidth, "still inside");
			assert.equal(said.textContent, "@scripts/build.mjs");
			assert.equal(offset(), before, "the hidden copy text moved with the drag-only chip");
		});
	}
});
