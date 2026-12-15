// A `PickRow` (`rows.tsx`) in a browser at a phone's width (the desktop's menu on page stand-ins:
// `pick-row.stand-ins.test.tsx`), over a place's Opens with: a small sheet titled by the row's label, one choice per
// value, the chosen one ✓, its own history entry (Back closes it choosing nothing); a pick applies at once and closes
// it, the row then reading the value stored.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, PHONE, thingsStore } from "@earendil-works/p4/v1/testing";
import { paging } from "../../../test/test-app-page.ts";
import { eventually } from "../../../test/until.ts";

const ROW = "[data-things-opens-with]";

/** The open pick's options: a phone's sheet's rows, a desktop's menu items. */
const OPTIONS = `[...document.querySelectorAll("[data-pick-option]")].map((option) => option.dataset.pickOption)`;

describe("a pick row", { skip: BROWSER_SKIP }, () => {
	// The desktop's run: `pick-row.stand-ins.test.tsx`.
	for (const viewport of [PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`picks a value from ${viewport.phone ? "its sheet" : "its menu"}, applied at once (${form})`, async () => {
			await paging(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					await page.open(`/w/${pi}/${A}/settings`);
					await browser.wait(`document.querySelector(${JSON.stringify(ROW)}) !== null`);
					const opensWith = () =>
						thingsStore(page.server.host, context).then(
							async (store) => (await store.workspace(ids.workspace(A), context))?.opensWith,
						);
					const initial = await opensWith();
					// The Share rows above it come in late, and the row is words alone until the Rename tick is known: pressed
					// once they are drawn, it is a button and it is still.
					await browser.wait(`document.querySelector("[data-things-share-row]") !== null`);
					await browser.wait(`document.querySelector(${JSON.stringify(ROW)})?.tagName === "BUTTON"`);
					// Below Global's things on a phone: brought into view before it is pressed.
					await browser.evaluate(
						`document.querySelector(${JSON.stringify(ROW)}).scrollIntoView({ block: "center" })`,
					);
					await browser.settled(ROW);
					await browser.click(ROW);
					await browser.wait(`${OPTIONS}.includes("app p4-test-app.global")`);
					if (viewport.phone) {
						// A sheet of its own, titled by the row, Default chosen: Back closes it, nothing picked.
						await browser.wait(
							`document.querySelector("[data-pick-sheet]")?.textContent.startsWith("Opens with")`,
						);
						const before = (await browser.history()).index;
						await browser.back();
						await browser.wait(`document.querySelector("[data-pick-sheet]") === null`);
						assert.equal((await browser.history()).index, before - 1, "the sheet was one entry");
						assert.deepEqual(await opensWith(), initial, "nothing picked");
						await browser.settled(ROW);
						await browser.click(ROW);
						await browser.wait(`document.querySelector("[data-pick-sheet]") !== null`);
					}
					await browser.click('[data-pick-option="app p4-test-app.global"]');
					await eventually(opensWith, (value) => value?.kind === "app" && value.app === "p4-test-app.global");
					await browser.wait(`document.querySelector("[data-pick-sheet], [data-pick-option]") === null`);
					await browser.wait(`document.querySelector(${JSON.stringify(ROW)})?.textContent.includes("Global")`);
					assert.deepEqual(browser.errors, []);
				},
				{ viewport },
			);
		});
	}
});
