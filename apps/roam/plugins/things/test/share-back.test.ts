// Back on a phone with Share's sheets (target §21): the open sheets are one history entry, so Back closes every open
// sheet at once; a sheet dismissed on its own (Escape) closes alone (no Back step per sheet: the base's rule). Over
// the workspace's Settings face a party's sheet is the only one; over ManageDialog it closes with the dialog. Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { closeParty, holder, openParty, person, sheetOf } from "./share-page.ts";

describe("Back on a phone with Share's sheets", { skip: BROWSER_SKIP }, () => {
	it("closes a party's sheet alone over the Settings face, and the sheet with its dialog over a dialog", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport: PHONE });
		try {
			const kim = await w.person("Kim");
			const key = partyKey(person(kim));
			const address = () => w.page.browser.evaluate<string>("location.pathname + location.search");
			const gone = (selector: string) =>
				w.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) === null`);
			// The Settings face (no dialog): Share's rows on it, then Kim's sheet; Back closes the sheet only.
			await w.probe("settings");
			await holder(w);
			const settings = await address();
			await openParty(w, key);
			await w.page.browser.back();
			await gone(sheetOf(key));
			assert.equal(await address(), settings);
			await w.shows(`[data-things-workspace-settings] [data-things-share-row="${key}"]`);
			// A dialog (Share in ManageDialog) with Kim's sheet over it: the sheet dismissed alone leaves the dialog.
			await w.probe("manage-share");
			// A phone's dialog is the full-screen drawer.
			await w.shows(`[data-sheet-frame="drawer"] [data-things-manage='share']`);
			await holder(w);
			await openParty(w, key);
			await closeParty(w, key);
			await w.page.browser.settled("[data-things-manage='share']");
			// Opened again, Back closes Kim's sheet and the dialog together (one entry), the page staying.
			await openParty(w, key);
			const dialog = await address();
			await w.page.browser.back();
			await gone(sheetOf(key));
			await gone("[data-sheet-frame]");
			await w.shows("[data-closed]");
			assert.equal(await address(), dialog);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
