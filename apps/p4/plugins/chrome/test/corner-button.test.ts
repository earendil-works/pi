// The corner button (`corner-button.tsx`) in a browser: a view that takes the whole page, a workspace's or a thing's,
// gets no bar, only the corner button (Elanor's secondary icon button, the surface behind it): on a wide viewport a
// menu with the crumbs, the View menu's choices and the account's entries; on a phone the places sheet with the same;
// the viewport widening with the sheet open takes the sheet and its history entry with it; no view's own layers cover
// it. A failed Sign out shows under it, in the menu on a wide viewport (it stays open) and in the sheet on a phone, the
// page staying signed in; a second click signs out. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage, ERROR_TEXT, failSignOut, locate, restoreSignOut, SIGN_OUT_FAILED } from "./chrome-page.ts";

describe("the corner button", { skip: BROWSER_SKIP }, () => {
	it("stands alone over a whole-page view: crumbs, the View menu's choices and the account in its menu", async () => {
		await chromePage("anna", async (page, { A }) => {
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-top-bar]") === null`), true);
			// Mario on his phone, ERNDL-1271: with no background it got lost over a view's content.
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-corner-button]").dataset.hierarchy`),
				"secondary",
			);
			await page.browser.click("[data-corner-button]");
			await page.browser.wait(`document.querySelector("[data-corner-popup] [data-crumb]") !== null`);
			await page.browser.wait(`document.querySelector("[data-corner-popup] [data-account-sign-out]") !== null`);
			await page.browser.click(`[data-corner-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${A}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
		});
	});

	// keeper-p3, piece B's docs pass: test 5's thing view.
	it("stands alone over a thing's whole-page view too, its menu the thing's choices", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await locate(
					page,
					A,
					{ thing: "c1" },
					{
						kind: "ready",
						placement: "here",
						path: [],
						row: {
							thing: "c1",
							kind: "chrome-kinds.card",
							implements: "chrome-kinds.shape",
							name: "Card",
							sort: "card",
							view: null,
							from: { kind: "here" },
							hidden: false,
							available: true,
							letIn: true,
							fixed: false,
							onlyHere: false,
						},
					},
				);
				await page.open(`/w/${A}/t/c1?view=chrome-kinds.poster`);
				await page.browser.wait(`document.querySelector('[data-frame][data-area="page"]') !== null`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-top-bar]") === null`), true);
				await page.browser.click("[data-corner-button]");
				await page.browser.wait(
					`document.querySelector('[data-corner-popup] [data-view-choice="view:chrome-kinds.front"]') !== null`,
				);
				await page.browser.click(`[data-corner-popup] [data-view-choice="view:chrome-kinds.front"]`);
				await at(page, `/w/${A}/t/c1?view=chrome-kinds.front`);
				await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
			},
			{ plugins: ["test/plugins/chrome-kinds"] },
		);
	});

	it("opens the places sheet on a phone, with the account's entries", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.whole`);
				await page.browser.click("[data-corner-button]");
				await page.browser.wait(`document.querySelector("[data-places-sheet] [data-account-me]") !== null`);
				await page.browser.back();
				await page.browser.wait(`document.querySelector("[data-places-sheet]") === null`);
				await at(page, `/w/${A}?view=test-app.whole`);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 2: the desktop corner never showed its action's error.
	it("shows a failed Sign out under it in the corner's menu on a wide viewport, and signs out on a second click", async () => {
		await chromePage("anna", async (page, { A }) => {
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			await failSignOut(page, "network");
			await page.browser.click("[data-corner-button]");
			await page.browser.click("[data-corner-popup] [data-account-sign-out]");
			// The menu stays open, the failure under Sign out.
			await page.browser.wait(
				`document.querySelector("[data-corner-popup] [data-chrome-error]")?.textContent === ${JSON.stringify(SIGN_OUT_FAILED)}`,
			);
			assert.equal(await page.browser.evaluate(`document.querySelector(".p4-signed-out") === null`), true);
			await restoreSignOut(page);
			await page.browser.click("[data-corner-popup] [data-account-sign-out]");
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
		});
	});

	it("shows a failed Sign out in the places sheet on a phone, and signs out on a second click", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.whole`);
				await failSignOut(page, 500);
				await page.browser.click("[data-corner-button]");
				await page.browser.click("[data-places-sheet] [data-account-sign-out]");
				await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_FAILED)}`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-places-sheet]") !== null`), true);
				await restoreSignOut(page);
				await page.browser.click("[data-places-sheet] [data-account-sign-out]");
				await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, should 6: the sheet stayed open unseen on a desktop, and showed again on a phone.
	it("closes the places sheet and its history entry when the viewport widens", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.whole`);
				await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				const before = (await page.browser.history()).index;
				await page.browser.click("[data-corner-button]");
				await page.browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
				await page.browser.size(DESKTOP);
				await page.browser.wait(`document.querySelector('[data-corner-button="desktop"]') !== null`);
				await page.browser.wait(`history.state?.p4sheet === undefined`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-places-sheet]") === null`), true);
				assert.equal((await page.browser.history()).index, before);
				// The phone's corner renders its sheet with it when the sheet is open: once it is back, none is.
				await page.browser.size(PHONE);
				await page.browser.wait(`document.querySelector('[data-corner-button="phone"]') !== null`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-places-sheet]") === null`), true);
				assert.equal((await page.browser.history()).index, before);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 3: a view's fixed toolbar at z-index 2 covered the corner (here the highest).
	it("stays above whatever a whole-page view layers, a fixed toolbar with a z-index of its own", async () => {
		await chromePage("anna", async (page, { A }) => {
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			const hit = await page.browser.evaluate(`(() => {
				const toolbar = document.createElement("header");
				toolbar.style.cssText = "position: fixed; inset: 0 0 auto; height: 64px; z-index: 2147483647";
				document.querySelector("[data-whole]").append(toolbar);
				const corner = document.querySelector("[data-corner-button]");
				const box = corner.getBoundingClientRect();
				return corner.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
			})()`);
			assert.equal(hit, true);
		});
	});
});
