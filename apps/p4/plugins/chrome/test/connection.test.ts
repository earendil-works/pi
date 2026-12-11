// The connection's chip (`connection.tsx`) in a browser: connected, then offline when the server goes, its word its
// accessible name; on a phone nothing while connected, the chip with its word once offline. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage, statusNames } from "./chrome-page.ts";

describe("the connection's chip", { skip: BROWSER_SKIP }, () => {
	it("says connected, and offline once the server stopped", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-connection]")?.dataset.connection === "connected"`);
			// Astra, ERNDL-1271 round 1, should 8: a status names itself only by its label, not by its text.
			assert.ok((await statusNames(page)).includes("Connected"));
			await page.server.stop(context);
			await page.browser.wait(`document.querySelector("[data-connection]")?.dataset.connection !== "connected"`);
			// The page logs its link's failures while the server is gone.
			page.browser.errors.splice(0);
		});
	});

	// Mario, ERNDL-1271 polish: a tiny green pill with a check said nothing on a phone.
	it("shows nothing on a phone while connected, and the chip with its word once offline", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/");
				// Connecting first (the chip with its word), then connected: nothing.
				await page.browser.wait(`document.querySelector("[data-switcher]") !== null`);
				await page.browser.wait(`document.querySelector("[data-connection]") === null`);
				await page.server.stop(context);
				await page.browser.wait(
					`document.querySelector("[data-connection]") !== null && document.querySelector("[data-connection]").textContent === document.querySelector("[data-connection]").getAttribute("aria-label")`,
				);
				page.browser.errors.splice(0);
			},
			{ viewport: PHONE },
		);
	});
});
