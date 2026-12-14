// The start screen's Where (`place-picker.tsx`) at both widths: its trigger names the screen's place; it opens the one
// picker frame (a popover on a desktop, a sheet on a phone) listing the places at and below the rail's root where the
// person may make a session, by path and name, the chosen one current; its search (focused on a desktop only, a
// phone's keyboard would rise) narrows the list by words; a pick closes it, names the place and moves no history; on a
// phone Back closes the sheet first, the start screen staying.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";

/** The places the open list shows, in order. */
const LISTED = `[...document.querySelectorAll("[data-coding-where-popup] [data-coding-where-place]")].map((row) => row.dataset.codingWherePlace).join(" ")`;

/** The place the list marks as chosen (a chosen option is `aria-current="true"`, not the page shown). */
const CURRENT = `document.querySelector('[data-coding-where-popup] [data-coding-where-place][aria-current="true"]')?.dataset.codingWherePlace ?? null`;

describe("the start screen's Where", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`lists where a session may be made, searched by words; a pick names it and moves no history (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi]));
				await browser.wait(`document.querySelector('[data-coding-where="${w.pi}"]')?.textContent === "Global"`);
				const before = await browser.history();
				await browser.click("[data-coding-where]");
				await browser.wait(
					`document.querySelector("[data-coding-where-popup] [data-coding-where-query]") !== null`,
				);
				// Pi first (nothing above it), then the project below it; the sessions are no place to make one in.
				await browser.wait(`${LISTED} === ${JSON.stringify(`${w.pi} ${w.p3}`)}`);
				assert.equal(await browser.evaluate(CURRENT), w.pi);
				const focused = await browser.evaluate<boolean>(
					`document.activeElement === document.querySelector("[data-coding-where-query]")`,
				);
				assert.equal(focused, !viewport.phone, "the search takes the focus on a desktop only");
				await browser.type("[data-coding-where-query]", "p3");
				await browser.wait(`${LISTED} === ${JSON.stringify(w.p3)}`);
				await browser.click(`[data-coding-where-place="${w.p3}"]`);
				await browser.wait(`document.querySelector("[data-coding-where-popup]") === null`);
				await browser.wait(`document.querySelector('[data-coding-where="${w.p3}"]')?.textContent === "p3"`);
				// Opened again: afresh, the whole list, the pick current.
				await browser.click("[data-coding-where]");
				await browser.wait(`${LISTED} === ${JSON.stringify(`${w.pi} ${w.p3}`)}`);
				assert.equal(await browser.evaluate(CURRENT), w.p3);
				if (viewport.phone) {
					// A sheet: Back closes it, the start screen stays.
					await browser.back();
					await browser.wait(`document.querySelector("[data-coding-where-popup]") === null`);
				} else {
					await browser.escape();
					await browser.wait(`document.querySelector("[data-coding-where-popup]") === null`);
				}
				await browser.wait(`document.querySelector('[data-coding-where="${w.p3}"]') !== null`);
				const after = await browser.history();
				// Back off a phone's sheet leaves its entry ahead, as Back does.
				assert.equal(after.index, before.index, "the picker leaves the page on its entry");
				assert.equal(after.urls[after.index], before.urls[before.index]);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
