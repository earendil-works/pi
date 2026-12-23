// The chrome's sheets on a phone, in a page of its own (`chrome-world.tsx`; the browser's `page-sheets.test.ts`,
// ERNDL-1768): the apps sheet's app entries are links to their destinations (the place's arrival address in each app),
// a tap going there; Pi is held by the frame, the apps sheet's open adding no hold.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { chromePage, here, press } from "./chrome-world.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** Pi's holds as `useWorkspace(PI_WORKSPACE)` makes them (`""`). */
const piHolds = (page: ComponentPage) =>
	page.frames
		.holds()
		.filter(({ contract, params }) => contract === "pi.things.workspace" && JSON.parse(params).workspace === "")
		.length;

describe("the chrome's sheets on a phone", () => {
	// Astra, round 1, should 7: the app entries' links held `#`, so a copied link was the current page.
	it("the apps sheet's app entries are links to their destinations, a tap going there", async () => {
		const {
			page,
			tree: { PI, A, C },
		} = await chromePage({
			in: "C",
			address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
			plugins: ["test-home"],
			viewport: PHONE,
		});
		await press(page, '[data-corner-button="phone"]');
		const href = (app: string) =>
			document.querySelector(`[data-apps-sheet] [data-switcher-app="${app}"]`)?.getAttribute("href");
		// Each entry links to C's arrival address in its app.
		await waitFor(() => assert.equal(href("roam-test-home.launcher"), `/at/w/${C}?app=roam-test-home.launcher`));
		assert.equal(href("roam-test-app.nested"), `/at/w/${C}?app=roam-test-app.nested`);
		await press(page, '[data-apps-sheet] [data-switcher-app="roam-test-home.launcher"]');
		await waitFor(() => assert.equal(here(), `/w/${PI}/${A}/${C}?app=roam-test-home.launcher`, "the app"));
	});

	it("holds Pi by the frame: the apps sheet's open adds no hold", async () => {
		const { page } = await chromePage({
			in: "C",
			address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
			plugins: ["test-home"],
			viewport: PHONE,
		});
		await drawn('[data-corner-button="phone"]');
		// By the frame, before the sheet opens.
		await waitFor(() => assert.ok(piHolds(page) >= 1, "Pi held by the frame"));
		const before = piHolds(page);
		await press(page, '[data-corner-button="phone"]');
		await drawn("[data-apps-sheet] [data-account-me]", "the apps sheet");
		assert.equal(piHolds(page), before, "the apps sheet's open adds no hold of Pi");
	});
});
