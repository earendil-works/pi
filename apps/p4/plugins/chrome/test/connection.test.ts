// The connection's chip (`connection.tsx`) in a browser: connected, then offline when the server goes, its word its
// accessible name; on a phone its icon alone, its word its name. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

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

	it("is its icon alone on a phone, its word its name", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/");
				await page.browser.wait(
					`document.querySelector("[data-connection]")?.getAttribute("aria-label") === "Connected"`,
				);
				await page.browser.wait(`document.querySelector("[data-connection]")?.textContent === ""`);
			},
			{ viewport: PHONE },
		);
	});
});
