// The rail's foot (`rail-foot.tsx`) in the coding app in a browser: on a desktop the person's account menu opens upward
// (the foot sits at the window's bottom); on a phone ⚙ in the rail's drawer opens Pi's Settings face in the app taking
// the drawer's entry (one replace). Its rules on page stand-ins, in milliseconds (the account menu and sheet, ⚙ in one
// push and pressed there, none for a reader inert at Pi): `rail-foot.test.tsx`.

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

describe("the rail's foot, in a browser", { skip: BROWSER_SKIP }, () => {
	it("opens the person's account menu upward (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const owner = await machineOwner(w.page.server, context);
			await w.page.open(w.at([w.pi]));
			await browser.wait(
				`document.querySelector("${FOOT} [data-account-menu]")?.textContent.endsWith(${JSON.stringify(owner.name)})`,
			);
			await browser.click(`${FOOT} [data-account-menu]`);
			await browser.wait(`document.querySelector("[data-account-popup] [data-account-me]") !== null`);
			// Upward: the foot sits at the window's bottom.
			const popup = await browser.box("[data-account-popup]");
			const trigger = await browser.box(`${FOOT} [data-account-menu]`);
			assert.ok(popup.y + popup.height <= trigger.y + 1, "the account menu opens above its trigger");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`the gear goes from session settings to Global, then closes back to the session (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				const session = w.at([w.pi, w.p3, w.deployFix]);
				await w.page.open(session);
				await browser.click("[data-coding-settings-gear]");
				await browser.wait(`document.querySelector('[data-coding-place-settings="${w.deployFix}"]') !== null`);
				for (const pressed of [false, true]) {
					if (viewport.phone) {
						await browser.click("[data-coding-rail-open]");
						await browser.settled("[data-coding-drawer]");
					}
					await browser.click(`${GEAR}[aria-pressed="${pressed}"]`);
					if (!pressed)
						await browser.wait(`document.querySelector('[data-coding-place-settings="${w.pi}"]') !== null`);
				}
				await browser.wait(
					`${HERE} === ${JSON.stringify(session)} && document.querySelector("[data-coding-session]") !== null`,
				);
				assert.equal(await browser.evaluate(`document.querySelector("[data-coding-drawer]") === null`), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("opens Pi's Settings face from the rail's drawer, taking the drawer's entry (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			await browser.click("[data-coding-rail-open]");
			// The drawer slides in: a tap aimed while it moves lands elsewhere.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector(${JSON.stringify(GEAR)}) !== null`);
			await browser.evaluate(RECORD_NAVS);
			await browser.click(GEAR);
			const settings = pathTo([w.pi], "/-/~settings?app=pi.coding.app");
			await browser.wait(`${HERE} === ${JSON.stringify(settings)}`);
			assert.deepEqual(await browser.evaluate("window.navs"), ["replace"], "Pi's Settings in one move");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
