// The chrome's phone form by the viewport (`/v1/web`'s `useNarrowViewport`) in a browser: the desktop's bar from
// 48rem, the phone's below, switching as the viewport crosses it, the page's view staying. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { chromePage } from "./chrome-page.ts";

describe("the chrome's form by the viewport", { skip: BROWSER_SKIP }, () => {
	it("switches between the desktop's and the phone's bar as the viewport crosses 48rem", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(`/w/${pi}/${A}?view=roam-test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-top-bar]")?.dataset.topBar === "desktop"`);
			await page.browser.size(PHONE);
			await page.browser.wait(`document.querySelector("[data-top-bar]")?.dataset.topBar === "phone"`);
			await page.browser.size(DESKTOP);
			await page.browser.wait(`document.querySelector("[data-top-bar]")?.dataset.topBar === "desktop"`);
			await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
		});
	});
});
