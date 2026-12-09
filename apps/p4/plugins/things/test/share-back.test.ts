// Back on a phone with Share's sheets (target §21): the open sheets are one history entry, so Back closes every open
// sheet at once; a sheet's own close button closes it alone (no Back step per sheet: the base's rule). Over the
// Settings view the role sheet is the only one; over ManageDialog it closes with the dialog. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { pageWorld } from "./page-world.ts";
import { person, press } from "./share-page.ts";

describe("Back on a phone with Share's sheets", { skip: BROWSER_SKIP }, () => {
	it("closes the role sheet alone over the Settings view, and the role sheet with its dialog over a dialog", async () => {
		const w = await pageWorld({ as: "admin", viewport: PHONE });
		try {
			const kim = await w.person("Kim");
			const key = partyKey(person(kim));
			const address = () => w.page.browser.evaluate<string>("location.pathname + location.search");
			// The Settings view (no dialog): its Share section opened, then the role sheet; Back closes the sheet only.
			await w.probe("settings");
			await press(w, `[data-things-section-toggle="share"]`);
			await w.shows("[data-things-share-ready] [data-things-add-people]");
			await w.shows("[data-things-share-ready] [data-things-links]");
			const settings = await address();
			await press(w, `[data-things-role-menu="${key}"]`);
			await w.shows(`[data-things-role-popup="${key}"]`);
			// A phone's menu is a sheet: the full-screen drawer.
			await w.shows(`[data-sheet-frame="drawer"]`);
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			assert.equal(await address(), settings);
			await w.shows(`[data-things-role-menu="${key}"]`);
			// A dialog (Share in ManageDialog) with the role sheet over it: the sheet's own close leaves the dialog.
			await w.probe("manage-share");
			await w.shows("[data-things-share-ready] [data-things-add-people]");
			await w.shows("[data-things-share-ready] [data-things-links]");
			await press(w, `[data-things-role-menu="${key}"]`);
			const roleSheet = `[data-sheet-frame]:has([data-things-role-popup="${key}"])`;
			await w.page.browser.settled(roleSheet);
			await press(w, `${roleSheet} [data-sheet-close]`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(roleSheet)}) === null`);
			await w.shows("[data-things-manage='share']");
			// Opened again, Back closes the role sheet and the dialog together (one entry), the page staying.
			await press(w, `[data-things-role-menu="${key}"]`);
			await w.page.browser.settled(roleSheet);
			const dialog = await address();
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await w.shows("[data-closed]");
			assert.equal(await address(), dialog);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
