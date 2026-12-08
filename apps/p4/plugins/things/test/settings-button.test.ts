// The Settings button (`settings-button.tsx`) in a browser: named after its workspace, it asks the page host (no view
// host above it) to open that workspace's Settings: a history step to `/w/<ws>/settings`, Back returning. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { onEveryPage, pageWorld } from "./page-world.ts";

describe("SettingsButton", { skip: BROWSER_SKIP }, () => {
	it("opens its workspace's Settings through the page host; Back returns", async () => {
		const w = await pageWorld();
		try {
			await w.probe("button");
			await w.page.browser.wait(
				`document.querySelector("[data-things-settings-button]")?.getAttribute("aria-label") === "Settings of Team"`,
			);
			const at = await w.page.browser.evaluate<string>("location.pathname + location.search");
			await w.page.browser.click("[data-things-settings-button]");
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/settings"`);
			await w.page.browser.back();
			await w.page.browser.wait(`location.pathname + location.search === ${JSON.stringify(at)}`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("SettingsButton on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("settings-button", async (w) => {
		await w.probe("button");
		await w.page.browser.click("[data-things-settings-button]");
		await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/settings"`);
	});
});
