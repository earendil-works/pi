// The rail's foot (`rail-foot.tsx`) at both widths: the person (the chrome's `Account`: on a desktop their account
// menu opening upward, on a phone the account sheet, Back closing it); ⚙ for a reader present at Pi, opening Pi's
// Settings face in the app in one push, shown pressed while it shows and then moving nothing; none for a reader inert at
// Pi (Leo, a member of p3).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, owner as machineOwner, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";

/** The page's address. */
const HERE = "location.pathname + location.search";

/** Records each navigation's type in `window.navs`. */
const RECORD_NAVS = `void (window.navs = [], navigation.addEventListener("navigate", (e) => window.navs.push(e.navigationType)))`;

const FOOT = "[data-coding-rail-foot]";
const GEAR = `${FOOT} [data-coding-pi-settings]`;

describe("the rail's foot", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`holds the person and Pi's ⚙, which opens Pi's Settings face in the app, pressed there (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				// The machine's owner, by the name the store gave them.
				const owner = await machineOwner(w.page.server, context);
				await w.page.open(w.at([w.pi]));
				const openRail = async () => {
					if (viewport.phone) await browser.click("[data-coding-rail-open]");
					await browser.wait(`document.querySelector(${JSON.stringify(GEAR)}) !== null`);
				};
				await openRail();
				await browser.wait(
					`document.querySelector("${FOOT} [data-account-menu]")?.textContent.endsWith(${JSON.stringify(owner.name)})`,
				);
				await browser.click(`${FOOT} [data-account-menu]`);
				if (viewport.phone) {
					await browser.wait(`document.querySelector("[data-account-sheet] [data-account-me]") !== null`);
					await browser.back();
					await browser.wait(`document.querySelector("[data-account-sheet]") === null`);
				} else {
					await browser.wait(`document.querySelector("[data-account-popup] [data-account-me]") !== null`);
					// Upward: the foot sits at the window's bottom.
					const popup = await browser.box("[data-account-popup]");
					const trigger = await browser.box(`${FOOT} [data-account-menu]`);
					assert.ok(popup.y + popup.height <= trigger.y + 1, "the account menu opens above its trigger");
					await browser.escape();
					await browser.wait(`document.querySelector("[data-account-popup]") === null`);
				}
				await openRail();
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(GEAR)}).dataset.codingPiSettings`),
					"off",
				);
				await browser.evaluate(RECORD_NAVS);
				await browser.click(GEAR);
				const settings = pathTo([w.pi], "/-/~settings?app=pi.coding.app");
				await browser.wait(`${HERE} === ${JSON.stringify(settings)}`);
				// One move: a push; from a phone's drawer it takes the drawer's entry.
				const move = viewport.phone ? "replace" : "push";
				assert.deepEqual(await browser.evaluate("window.navs"), [move], "Pi's Settings in one move");
				await openRail();
				await browser.wait(`document.querySelector(${JSON.stringify(GEAR)}).dataset.codingPiSettings === "on"`);
				await browser.evaluate("void (window.navs = [])");
				await browser.click(GEAR);
				await browser.wait(`${HERE} === ${JSON.stringify(settings)}`);
				assert.deepEqual(await browser.evaluate("window.navs"), [], "pressed, it moves nothing");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("has no ⚙ for a reader inert at Pi, the person still there (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "member");
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("${FOOT} [data-account-menu]")?.textContent.endsWith("Leo")`);
			// The rail drew its root: the foot's ⚙ would be there by now.
			await browser.wait(`document.querySelector("[data-coding-item='${w.p3}']") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(GEAR)}) === null`), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
