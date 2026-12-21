// The manage dialog (`manage-dialog.tsx`) in a browser: a workspace's or a thing's Share in a sheet (a modal on a
// desktop, a full-screen drawer on a phone), opened as a history step with the same address; its close button and Back
// close it and call `onClose`; a dialog whose opening Back dropped while it waited behind a close opens again, and so
// does one tapped while another waited to open. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";

import { onPages, THINGS_PROBE } from "../../../test/page-tools.ts";

describe("ManageDialog", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`Share in a ${viewport.phone ? "drawer" : "modal"}; closed by its button and by Back`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await w.probe("manage-share");
				await w.shows(`[data-sheet-frame="${viewport.phone ? "drawer" : "modal"}"] [data-things-manage="share"]`);
				// Its people shown first: a centred modal grows as they come, moving its close button.
				await w.shows("[data-sheet-frame] [data-things-share-row]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.click("[data-sheet-close]");
				await w.shows("[data-closed]");
				await w.page.browser.click("[data-open-dialog]");
				await w.shows(`[data-things-manage="share"]`);
				await w.page.browser.back();
				await w.shows("[data-closed]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

// Astra, ERNDL-1271 polish round 2: Back before Add showed left Add unable to open again.
describe("a dialog opened over another", { skip: BROWSER_SKIP }, () => {
	/** How many commits of the probe's dialog `name` have run their effects (its open among them). */
	const effects = (name: string) =>
		`Number(document.querySelector('[data-dialog-effects-of="${name}"]').dataset.dialogEffects ?? 0)`;

	it("opens again after Back dropped its opening while it waited behind a close", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const { browser } = w.page;
			await w.probe("manage-share");
			await w.shows("[data-things-manage]");
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(HOLD_TRAVERSALS);
			await browser.evaluate(TRACK_TRAVERSALS);
			await browser.click("[data-sheet-close]");
			await browser.wait(`document.querySelector("[data-closed]") !== null`);
			// Its open is asked (the dialog's effects ran) and waits behind the close held: Back drops it, and the dialog
			// is told it ended.
			const before = await browser.evaluate<number>(effects(""));
			await browser.click("[data-open-dialog]");
			await browser.wait(`${effects("")} > ${before}`);
			await browser.back();
			await browser.wait(
				`history.state?.roamSheet === undefined && document.querySelector("[data-closed]") !== null`,
			);
			await browser.evaluate("window.releaseTraversals()");
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-things-manage]") === null`),
				true,
				"dropped",
			);
			await browser.click("[data-open-dialog]");
			await w.shows("[data-things-manage]");
			assert.equal(await browser.evaluate("history.state?.roamSheet !== undefined"), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
	// Astra, ERNDL-1271 polish round 3: Add tapped while Share was opening was ignored and stayed dead.
	it("a dialog tapped while another waits to open is told it ended, and opens on the next tap", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const { browser } = w.page;
			await w.probe("two-dialogs");
			await browser.click(`[data-open-dialog="manage"]`);
			await w.shows("[data-things-manage]");
			await browser.settled("[data-sheet-frame]");
			await browser.evaluate(HOLD_TRAVERSALS);
			await browser.click("[data-sheet-close]");
			await browser.wait(`document.querySelector('[data-closed="manage"]') !== null`);
			// Add's open waits behind the close held; Manage's, asked meanwhile, is ignored and told it ended.
			const addBefore = await browser.evaluate<number>(effects("add"));
			await browser.click(`[data-open-dialog="add"]`);
			await browser.wait(`${effects("add")} > ${addBefore}`);
			const manageBefore = await browser.evaluate<number>(effects("manage"));
			await browser.click(`[data-open-dialog="manage"]`);
			await browser.wait(`${effects("manage")} > ${manageBefore}`);
			await browser.wait(`document.querySelector('[data-closed="manage"]') !== null`);
			await browser.evaluate("window.releaseTraversals()");
			await w.shows("[data-things-add-thing]");
			assert.equal(await browser.evaluate(`document.querySelector("[data-things-manage]") === null`), true);
			await browser.back();
			await browser.wait(
				`history.state?.roamSheet === undefined && document.querySelector("[data-sheet-frame]") === null`,
			);
			await browser.click(`[data-open-dialog="manage"]`);
			await w.shows("[data-things-manage]");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("ManageDialog on every page", { skip: BROWSER_SKIP }, () => {
	onPages("manage-dialog", [{ as: "owner", look: { viewport: PHONE, colorScheme: "light" } }], async (w) => {
		await w.probe("manage-share");
		await w.shows(`[data-sheet-frame] [data-things-manage="share"]`);
		await w.page.browser.settled("[data-sheet-frame]");
	});
});
