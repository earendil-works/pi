// A Settings picker on the real store: Opens with keeps the current view in place at both widths.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { gatedFrames, gateFrames, heldFrames, press, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { paging } from "../../../test/test-app-page.ts";
import { eventually } from "../../../test/until.ts";

const ROW = "[data-things-opens-with]";
const TRIGGER = `${ROW} [role="combobox"]`;

describe("a pick row", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		it(`keeps Opens with anchored, restores focus, and saves the latest of overlapping picks (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await paging(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					await recordFrames(page);
					await page.open(`/w/${pi}/${A}/settings`);
					const opensWith = () =>
						thingsStore(page.server.host, context).then(
							async (store) => (await store.workspace(ids.workspace(A), context))?.opensWith,
						);
					const initial = await opensWith();
					await browser.wait('document.querySelector("[data-things-share-row]") !== null');
					const before = (await browser.history()).index;
					await press({ page }, TRIGGER);
					await browser.settled(
						'[data-open] [role="option"][data-pick-option="app roam-test-app.app"][aria-selected="true"]',
					);
					assert.equal(await browser.evaluate('document.querySelector("[data-pick-sheet]") === null'), true);
					assert.equal((await browser.history()).index, before);
					await browser.escape();
					const focused = `document.activeElement?.matches('${TRIGGER}[aria-expanded="false"]')`;
					await browser.wait(focused);
					assert.deepEqual(await opensWith(), initial, "nothing picked");
					await press({ page }, TRIGGER);
					await gateFrames(page, "roam-test-app.global");
					await press({ page }, '[data-open] [data-pick-option="app roam-test-app.global"]');
					await gatedFrames(page);
					await browser.wait(focused);
					assert.equal(await browser.text(TRIGGER), "App");
					// Choose the default before the first pick can reach the store. Both calls must already be out.
					await press({ page }, TRIGGER);
					await press({ page }, '[data-open] [data-pick-option=""]');
					await eventually(
						() => heldFrames(page),
						(frames) => frames.filter((frame) => frame.kind === "call").length === 2,
					);
					await releaseFrames(page);
					await eventually(opensWith, (value) => value === null);
					await browser.wait(`${focused} && document.activeElement.textContent.includes("Its default view")`);
					assert.deepEqual(browser.errors, []);
				},
				{ viewport },
			);
		});
	}
});
