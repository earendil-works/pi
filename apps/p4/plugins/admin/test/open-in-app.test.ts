// Super Admin's "Open in app" (ERNDL-1509): a tab whose target an app draws offers Open in {app} in its header (on a
// phone in the View sheet's "This tab"): the target's full page in that app, a push, so Back returns to the tab; a tab
// no app draws offers none. A tab itself still never applies an app (target §21).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { address, adminPage, at, PAINTED, press, shows } from "./admin-page.ts";

/** The test app's anchored app, rooted at workspaces of its kind. */
const APP = "test-app.app";

/**
 * A case whose wait a broken rule leaves hanging ends here (the mutation check runs the file without the suite's
 * `--test-timeout`), printing the expression it gave up on.
 */
const CASE_MS = 90_000;

describe("Super Admin's Open in app", { skip: BROWSER_SKIP }, () => {
	it(
		"opens a tab's target in the app that draws it, Back returning to the tab; none where no app draws (desktop)",
		{ timeout: CASE_MS },
		async () => {
			await adminPage(
				"anna",
				{ viewport: DESKTOP, plugins: ["test/plugins/test-app"] },
				async (page, world, writes) => {
					const apps = await writes.workspace("Apps", world.pi, APP);
					await page.open("/?app=admin.app");
					await press(page, `[data-admin-node='${apps}']`);
					await shows(page, `[data-admin-open-app='${APP}']`);
					assert.equal(await page.browser.text(`[data-admin-open-app='${APP}']`), "Open in App");
					const tab = await address(page);
					await press(page, `[data-admin-open-app='${APP}']`);
					await at(page, `/w/${world.pi}/${apps}?app=${APP}`);
					await shows(page, `[data-app='${APP}'][data-root='${apps}']`);
					await page.browser.back();
					await at(page, tab);
					// Family is a plain workspace: its header has its view choices and no app to open in.
					await press(page, `[data-admin-node='${world.family}']`);
					await shows(page, `[data-admin-tab-header='w.${world.family}']`);
					await page.browser.evaluate(PAINTED);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-admin-open-app]") === null`),
						true,
						"a plain workspace's tab offers no app",
					);
				},
			);
		},
	);

	it("offers Open in app in the View sheet's This tab (phone)", { timeout: CASE_MS }, async () => {
		await adminPage("anna", { viewport: PHONE, plugins: ["test/plugins/test-app"] }, async (page, world, writes) => {
			const apps = await writes.workspace("Apps", world.pi, APP);
			await page.open(`/-/w.${apps}~settings?app=admin.app`);
			await shows(page, "[data-admin-tab-settings]");
			await press(page, "[data-view-button]");
			await press(page, `[data-view-sheet-tab] [data-admin-open-app='${APP}']`);
			await at(page, `/w/${world.pi}/${apps}?app=${APP}`);
			await shows(page, `[data-app='${APP}']`);
		});
	});
});
