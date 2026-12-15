// The rail's foot (`rail-foot.tsx`) in the coding app in a browser: on a desktop the person opens their own modal route
// over the page shown, the account a rail's row in proportion (its initial an icon's 20 px in the icon column of the
// rail's "+ New", its name where that row's label starts); on a phone ⚙ in the rail's drawer opens Pi's Settings face
// in the app taking the drawer's entry (one replace); the gear from session settings (opened from the session's rail
// row's ⋯) to Global and back to the session through the real drawer twice (phone). Its rules on page stand-ins, in milliseconds (the account's link, ⚙ in one
// push and pressed there, none for a reader inert at Pi; the desktop's gear back to the session):
// `rail-foot.stand-ins.test.tsx`.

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
	it("opens the person's own modal route over the page shown (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const owner = await machineOwner(w.page.server, context);
			await w.page.open(w.at([w.pi]));
			await browser.wait(
				`document.querySelector("${FOOT} [data-account]")?.textContent.endsWith(${JSON.stringify(owner.name)})`,
			);
			// Review round 2 (the rail foot): a rail's row, the box of the rail's "+ New".
			const [initial, name, icon, label] = await Promise.all(
				[
					`${FOOT} [data-account] [data-person-initial]`,
					`${FOOT} [data-account] [data-person-initial] + *`,
					"[data-coding-new] svg",
					"[data-coding-new] span",
				].map((selector) => browser.box(selector)),
			);
			assert.deepEqual(
				[initial.width, initial.height, initial.x, name.x],
				[20, 20, icon.x, label.x],
				"its initial in the icon column, its name where the labels start",
			);
			await browser.click(`${FOOT} [data-account]`);
			await browser.wait(`document.querySelector('[data-me="modal"]') !== null`);
			assert.equal(await browser.evaluate(`location.search.endsWith("modal=pi.chrome.me")`), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the gear goes from session settings to Global, then closes back to the session (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const session = w.at([w.pi, w.p3, w.deployFix]);
			await w.page.open(session);
			// The session's Settings from its rail row's ⋯ in the drawer (its header has no gear).
			await browser.click("[data-coding-rail-open]");
			await browser.settled("[data-coding-drawer]");
			await browser.click(`[data-coding-drawer] [data-coding-item='${w.deployFix}'] [data-coding-more]`);
			await browser.click("[data-coding-action='pi.coding.settings']");
			await browser.wait(`document.querySelector('[data-coding-place-settings="${w.deployFix}"]') !== null`);
			for (const pressed of [false, true]) {
				await browser.click("[data-coding-rail-open]");
				await browser.settled("[data-coding-drawer]");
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
