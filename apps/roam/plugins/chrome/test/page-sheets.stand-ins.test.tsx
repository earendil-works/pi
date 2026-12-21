// The chrome's sheets on a phone, on page stand-ins (`chrome-stand-ins.tsx`; the browser's `page-sheets.test.ts`,
// ERNDL-1768): the apps sheet's app entries are links to their destinations (the place's arrival address in each app),
// a tap going there; Pi is held by the frame, the apps sheet's open adding no hold.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** Clicks what `selector` matches, once drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await drawn(selector);
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** Pi's holds as `useWorkspace(PI_WORKSPACE)` makes them (`""`). */
const piHolds = (page: PageStandIns) =>
	page.frames
		.holds()
		.filter(({ contract, params }) => contract === "pi.things.workspace" && JSON.parse(params).workspace === "")
		.length;

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("the chrome's sheets on a phone, on stand-ins", () => {
	// Astra, round 1, should 7: the app entries' links held `#`, so a copied link was the current page.
	it("the apps sheet's app entries are links to their destinations, a tap going there", async () => {
		page = await chromeStandIns(
			{
				who: "kim",
				address: `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
				plugins: ["test-home"],
				viewport: PHONE,
			},
			context,
		);
		await press(page, '[data-corner-button="phone"]');
		const href = (app: string) =>
			document.querySelector(`[data-apps-sheet] [data-switcher-app="${app}"]`)?.getAttribute("href");
		// Each entry links to C's arrival address in its app.
		await waitFor(() => assert.equal(href("roam-test-home.launcher"), `/at/w/${C}?app=roam-test-home.launcher`));
		assert.equal(href("roam-test-app.nested"), `/at/w/${C}?app=roam-test-app.nested`);
		await press(page, '[data-apps-sheet] [data-switcher-app="roam-test-home.launcher"]');
		await waitFor(() => assert.equal(page!.history.url, `/w/${PI}/${A}/${C}?app=roam-test-home.launcher`, "the app"));
	});

	it("holds Pi by the frame: the apps sheet's open adds no hold", async () => {
		page = await chromeStandIns(
			{
				who: "kim",
				address: `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
				plugins: ["test-home"],
				viewport: PHONE,
			},
			context,
		);
		await drawn('[data-corner-button="phone"]');
		// By the frame, before the sheet opens.
		await waitFor(() => assert.ok(piHolds(page!) >= 1, "Pi held by the frame"));
		const before = piHolds(page);
		await press(page, '[data-corner-button="phone"]');
		await drawn("[data-apps-sheet] [data-account-me]", "the apps sheet");
		assert.equal(piHolds(page), before, "the apps sheet's open adds no hold of Pi");
	});
});
