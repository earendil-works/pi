// The manage dialog (`manage-dialog.tsx`) in a browser: What is here or a thing's Share dialog in a sheet (a modal on a
// desktop, a full-screen drawer on a phone), opened as a history step with the same address; its close button and Back
// close it and call `onClose`; a row's name followed from inside takes the sheet's entry for the host's page; a dialog
// whose opening Back dropped while it waited behind a close opens again, and so does one tapped while another waited
// to open. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { onEveryPage, pageWorld, thingRow } from "./page-world.ts";

describe("ManageDialog", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`What is here in a ${viewport.phone ? "drawer" : "modal"}; closed by its button and by Back`, async () => {
			const w = await pageWorld({ viewport });
			try {
				await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "here" }, [
					thingRow("a", "Plan"),
				]);
				await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "above" }, []);
				await w.probe("manage-what");
				await w.shows(
					`[data-sheet-frame="${viewport.phone ? "drawer" : "modal"}"] [data-things-manage="what"] [data-things-row="a"]`,
				);
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.click("[data-sheet-close]");
				await w.shows("[data-closed]");
				await w.page.browser.click("[data-open-dialog]");
				await w.shows(`[data-things-manage="what"]`);
				await w.page.browser.back();
				await w.shows("[data-closed]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("following a row's name out of the dialog finishes its sheet first: the history ends on the thing, no sheet under it", async () => {
		const w = await pageWorld();
		try {
			await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "here" }, [
				thingRow("a", "Plan"),
			]);
			await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "above" }, []);
			await w.probe("manage-what");
			await w.page.browser.settled("[data-sheet-frame]");
			const before = await w.page.browser.history();
			await w.page.browser.click(`[data-things-open="a"]`);
			await w.page.browser.wait(`location.pathname === "/w/${w.team}/t/a"`);
			const after = await w.page.browser.history();
			assert.equal(after.urls.length, before.urls.length, "the sheet's entry is replaced, not stepped over");
			assert.equal(new URL(after.urls[after.index - 1]!).pathname, `/w/${w.team}`);
		} finally {
			await w.close();
		}
	});
});

// Astra, ERNDL-1271 polish round 2: Back before Add showed left Add unable to open again.
describe("a dialog opened over What is here", { skip: BROWSER_SKIP }, () => {
	/** How many commits of the probe's dialog `name` have run their effects (its open among them). */
	const effects = (name: string) =>
		`Number(document.querySelector('[data-dialog-effects-of="${name}"]').dataset.dialogEffects ?? 0)`;

	it("opens again after Back dropped its opening while it waited behind a close", async () => {
		const w = await pageWorld({ ticks: ["link"], viewport: PHONE });
		try {
			const { browser } = w.page;
			await w.probe("manage-what");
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
			await browser.wait(`history.state?.p4sheet === undefined && document.querySelector("[data-closed]") !== null`);
			await browser.evaluate("window.releaseTraversals()");
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-things-manage]") === null`),
				true,
				"dropped",
			);
			await browser.click("[data-open-dialog]");
			await w.shows("[data-things-manage]");
			assert.equal(await browser.evaluate("history.state?.p4sheet !== undefined"), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
	// Astra, ERNDL-1271 polish round 3: Add tapped while Share was opening was ignored and stayed dead.
	it("a dialog tapped while another waits to open is told it ended, and opens on the next tap", async () => {
		const w = await pageWorld({ ticks: ["link"], viewport: PHONE });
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
				`history.state?.p4sheet === undefined && document.querySelector("[data-sheet-frame]") === null`,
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
	onEveryPage("manage-dialog", async (w) => {
		await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "here" }, [thingRow("a", "Plan")]);
		await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "above" }, []);
		await w.probe("manage-what");
		await w.shows(`[data-sheet-frame] [data-things-manage="what"] [data-things-row="a"]`);
		await w.page.browser.settled("[data-sheet-frame]");
	});
});
