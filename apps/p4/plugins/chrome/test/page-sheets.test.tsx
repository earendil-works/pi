// The chrome's sheets on a phone, on page stand-ins (`chrome-stand-ins.tsx`; the browser's `page-sheets.test.ts`,
// ERNDL-1768): the apps sheet's app entries are links to their destinations (the place's arrival address in each app),
// a tap going there; Pi is held once, by the frame, the account sheet's open adding no hold. The View sheet stays a
// browser case (`page-sheets.test.ts`): jsdom renders no change of the slot as the sheet mounts.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI, Root } from "./chrome-stand-ins.tsx";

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
			{ who: "kim", address: `/w/${PI}/${A}/${C}?view=p4-test-app.whole`, plugins: ["test-home"], viewport: PHONE },
			context,
		);
		await press(page, '[data-corner-button="phone"]');
		const href = (app: string) =>
			document.querySelector(`[data-apps-sheet] [data-switcher-app="${app}"]`)?.getAttribute("href");
		// Each entry links to C's arrival address in its app.
		await waitFor(() => assert.equal(href("p4-test-home.launcher"), `/at/w/${C}?app=p4-test-home.launcher`));
		assert.equal(href("p4-test-app.nested"), `/at/w/${C}?app=p4-test-app.nested`);
		await press(page, '[data-apps-sheet] [data-switcher-app="p4-test-home.launcher"]');
		await waitFor(() => assert.equal(page!.history.url, `/w/${PI}/${A}/${C}?app=p4-test-home.launcher`, "the app"));
	});

	it("holds Pi once, by the frame: the account sheet's open adds no hold", async () => {
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: PI, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["chrome", "things", "layout", "preferences"],
				address: "/",
				viewport: PHONE,
			},
			context,
		);
		page.render(<Root />);
		// By the frame, with no app to reach, before the sheet opens.
		await waitFor(() => assert.equal(piHolds(page!), 1, "Pi held by the frame"));
		await press(page, "[data-account-menu]");
		await drawn("[data-account-sheet] [data-account-me]", "the account sheet");
		assert.equal(piHolds(page), 1, "the account sheet's open adds no hold of Pi");
	});
});
