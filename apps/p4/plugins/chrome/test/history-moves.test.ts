// The chrome's history moves in a browser: every flow that opens, closes or navigates from a menu or a sheet moves the
// history only while no popup is shown or hit-testable, at the desktop's width (the account menu's own page, a View
// choice, the switcher's root and Home, the corner's crumb, choice and own page) and at the phone's (the places sheet
// opened, closed and picked from, the View sheet's choice, the corner sheet's own page, the account menu). A browser's
// back transition (Chrome on Android) shows an entry as it was last painted; that transition itself plays only on a
// phone and is checked there by hand: headless Chromium plays none. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage, historyMoves, recordHistory } from "./chrome-page.ts";

/** Asserts the page moved its history since the last check, and never with a popup shown; answers how many moves so far. */
async function noneWithPopup(page: OpenedPage, since: number, flow: string): Promise<number> {
	const moves = await historyMoves(page);
	const these = moves.slice(since);
	assert.ok(these.length > 0, `${flow}: no history move`);
	assert.deepEqual(
		these.filter((move) => move.popup),
		[],
		`${flow}: ${JSON.stringify(these)}`,
	);
	return moves.length;
}

describe("the chrome's history moves", { skip: BROWSER_SKIP }, () => {
	it("leave no menu shown on a wide viewport: the account menu, the View menu, the switcher, the corner", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await recordHistory(page);
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-view-menu]") !== null`);
			let seen = (await historyMoves(page)).length;
			await page.browser.click("[data-account-menu]");
			await page.browser.click("[data-account-popup] [data-account-me]");
			await at(page, "/me");
			seen = await noneWithPopup(page, seen, "the account menu's own page");
			await page.browser.back();
			await at(page, `/w/${A}/${C}?view=test-app.app`);
			await page.browser.click("[data-view-menu]");
			await page.browser.click(`[data-view-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${C}?view=test-app.wide`);
			seen = await noneWithPopup(page, seen, "a View choice");
			await page.browser.click("[data-switcher]");
			await page.browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			seen = await noneWithPopup(page, seen, "the switcher's root");
			await page.browser.click("[data-switcher]");
			await page.browser.click("[data-switcher-home]");
			await at(page, "/");
			seen = await noneWithPopup(page, seen, "the switcher's Home");
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			seen = (await historyMoves(page)).length;
			await page.browser.click("[data-corner-button]");
			await page.browser.click(`[data-corner-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${A}?view=test-app.wide`);
			seen = await noneWithPopup(page, seen, "the corner's View choice");
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			await page.browser.click("[data-corner-button]");
			await page.browser.click(`[data-corner-popup] [data-crumb="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			seen = await noneWithPopup(page, seen, "the corner's crumb");
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			await page.browser.click("[data-corner-button]");
			await page.browser.click("[data-corner-popup] [data-account-me]");
			await at(page, "/me");
			await noneWithPopup(page, seen, "the corner's own page");
		});
	});

	it("leave no sheet or menu shown on a phone: the places sheet, the View sheet, the corner sheet, the account menu", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				await recordHistory(page);
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(`document.querySelector("[data-place]") !== null`);
				let seen = (await historyMoves(page)).length;
				await page.browser.click("[data-place]");
				await page.browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
				seen = await noneWithPopup(page, seen, "the places sheet opened");
				await page.browser.click("[data-sheet-close]");
				await page.browser.wait(`history.state?.p4sheet === undefined`);
				seen = await noneWithPopup(page, seen, "the places sheet closed");
				await page.browser.click("[data-place]");
				await page.browser.click(`[data-places-sheet] [data-crumb="${A}"]`);
				await at(page, `/w/${A}?view=test-app.app`);
				seen = await noneWithPopup(page, seen, "a crumb from the places sheet");
				await page.browser.click("[data-view-button]");
				await page.browser.click(`[data-view-sheet-workspace] [data-view-choice="view:test-app.wide"]`);
				await at(page, `/w/${A}?view=test-app.wide`);
				seen = await noneWithPopup(page, seen, "a choice from the View sheet");
				await page.browser.click("[data-account-menu]");
				await page.browser.click("[data-account-popup] [data-account-me]");
				await at(page, "/me");
				seen = await noneWithPopup(page, seen, "the account menu's own page");
				await page.open(`/w/${A}?view=test-app.whole`);
				await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				seen = (await historyMoves(page)).length;
				await page.browser.click("[data-corner-button]");
				await page.browser.click("[data-places-sheet] [data-account-me]");
				await at(page, "/me");
				await noneWithPopup(page, seen, "the corner sheet's own page");
			},
			{ viewport: PHONE },
		);
	});
});
