// The connection's chip (`connection.tsx`) in a browser, in the desktop's bar and the phone's: nothing while connected,
// the chip with its word, its accessible name, once the server goes. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { chromePage, statusNames } from "./chrome-page.ts";

/** A page expression: the chip's word, `null` while none is drawn. */
const WORD = `(document.querySelector("[data-connection]")?.textContent ?? null)`;

describe("the connection's chip", { skip: BROWSER_SKIP }, () => {
	// Mario, ERNDL-1271 polish: a tiny green pill with a check said nothing on a phone; the owner's decision: nothing
	// while connected, on a desktop too.
	for (const viewport of [DESKTOP, PHONE])
		it(`shows nothing while connected, and the chip with its word once offline (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					await page.open("/");
					// The account draws once the person's hold answered: connected by then, so no chip.
					await page.browser.wait(`document.querySelector("[data-title-bar] [data-account]") !== null`);
					await page.browser.wait(`${WORD} === null`);
					await page.server.stop(context);
					await page.browser.wait(
						`${WORD} !== null && ${WORD} === document.querySelector("[data-connection]").getAttribute("aria-label")`,
					);
					// Astra, ERNDL-1271 round 1, should 8: a status names itself only by its label, not by its text.
					const names = await statusNames(page);
					assert.ok(
						names.some((name) => name === "Offline" || name === "Connecting…"),
						JSON.stringify(names),
					);
					// The page logs its link's failures while the server is gone.
					page.browser.errors.splice(0);
				},
				{ viewport },
			);
		});
});
