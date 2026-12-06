// The name with Rename (`rename-field.tsx`, Settings' General and a person's own details) in a browser, on a person's
// own page (the components probe's `person`): text typed while a save is on its way is kept when its answer comes (only
// the draft saved is cleared), and a refused rename shows its refusal under the field. Settings' General is the same
// component (its own cases in `settings-view.test.ts`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { gatedFrames, gateFrames, pageWorld, releaseFrames } from "./page-world.ts";

const INPUT = "[data-things-rename-input]";
const SAVE = "[data-things-rename]";

describe("the Rename field", { skip: BROWSER_SKIP }, () => {
	it("keeps text typed while the save is on its way", async () => {
		// Astra, ERNDL-1273 round 1: the save's answer cleared the draft, erasing the later text.
		const w = await pageWorld();
		try {
			await w.recordFrames();
			await w.probe("person", { p: w.page.as.person });
			const browser = w.page.browser;
			await w.shows(INPUT);
			await browser.type(INPUT, " Marie");
			await gateFrames(w.page, "");
			await browser.click(SAVE);
			await gatedFrames(w.page);
			await browser.type(INPUT, " Louise");
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("[data-things-person] h1")?.textContent.startsWith("Anna Marie")`);
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(INPUT)}).value`),
				"Anna Marie Louise",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows a refused rename under the field and keeps the draft", async () => {
		const w = await pageWorld();
		try {
			await w.probe("person", { p: w.page.as.person });
			const browser = w.page.browser;
			await w.shows(INPUT);
			// Past the name's bound (200): the server refuses it.
			await browser.type(INPUT, "x".repeat(200));
			await browser.click(SAVE);
			await w.shows("[data-things-person-details] [data-things-error]");
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(INPUT)}).value.length`),
				"Anna".length + 200,
			);
		} finally {
			await w.close();
		}
	});
});
