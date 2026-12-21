// The provider's tab (`provider-tab.ts`) in a browser, over the redirect probe's login flow
// (`test/plugins/redirect-probe`): one press on a browser method opens the provider's page in a new tab, its link row
// staying; a browser method showing a device code first closes the tab it opened; a method that isn't a browser one
// opens none; a browser refusing the tab leaves the link row as the way there. Skipped without `PI_ROAM_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { loginForm, otherTabs, PROBE, press } from "./form-page.ts";

const PROVIDER = "https://provider.invalid/login";

describe("the provider's tab", { skip: BROWSER_SKIP }, () => {
	it("opens the provider's page in a new tab on one press", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		try {
			await loginForm(w, "oauth");
			assert.deepEqual(await otherTabs(w), []);
			await press(w);
			await eventually(
				() => otherTabs(w),
				(tabs) => tabs.includes(PROVIDER),
			);
			await w.shows("[data-providers-open]");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("closes its tab when the flow shows a device code first", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		try {
			await loginForm(w, "device");
			await press(w);
			await w.shows("[data-providers-device-code]");
			await eventually(
				() => otherTabs(w),
				(tabs) => tabs.length === 0,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens no tab for a method that isn't a browser one", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		try {
			await loginForm(w, "key");
			await press(w);
			await w.shows(`[data-providers-prompt="secret"]`);
			assert.deepEqual(await otherTabs(w), []);
		} finally {
			await w.close();
		}
	});

	it("leaves the link row when the browser refuses the tab", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		try {
			await loginForm(w, "oauth");
			await w.page.browser.evaluate(`window.open = () => null`);
			await press(w);
			await w.shows("[data-providers-open]");
			assert.equal(await w.page.browser.evaluate(`document.querySelector("[data-providers-open]").href`), PROVIDER);
			assert.deepEqual(await otherTabs(w), []);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
