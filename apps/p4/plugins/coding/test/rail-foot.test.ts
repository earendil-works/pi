// The rail's foot (`rail-foot.tsx`) in the coding app in a browser, on a phone: ⚙ in the rail's drawer opens Pi's
// Settings face in the app taking the drawer's entry (one replace); the gear from session settings to Global and back to
// the session through the real drawer twice. Its rules on page stand-ins, in milliseconds (its controls in order, ⚙ in
// one push and pressed there, none for a reader inert at Pi; the desktop's gear back to the session):
// `rail-foot.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";

/** The page's address. */
const HERE = "location.pathname + location.search";

/** Records each navigation's type in `window.navs`. */
const RECORD_NAVS = `void (window.navs = [], navigation.addEventListener("navigate", (e) => window.navs.push(e.navigationType)))`;

const FOOT = "[data-coding-rail-foot]";
const GEAR = `${FOOT} [data-coding-pi-settings]`;

describe("the rail's foot, in a browser", { skip: BROWSER_SKIP }, () => {
	it("the gear goes from session settings to Global, then closes back to the tab (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const session = w.at([w.pi, w.p3, w.deployFix]);
			const settings = pathTo([w.pi, w.p3, w.deployFix], "/-/~side/pi.coding.session-settings?app=pi.coding.app");
			const overview = '[data-coding-session-settings="things"]';
			await w.page.open(session);
			// The session's Settings from its rail row's ⋯ in the drawer, once the session is drawn for good: its arrival
			// closes a drawer opened before it.
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			await browser.settled("[data-coding-rail-toggle]");
			await browser.click("[data-coding-rail-toggle]");
			// The drawer slides in: click its ⋯ once it stopped moving with its rail drawn.
			await browser.settled("[data-coding-drawer]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-rail]") !== null`);
			await browser.settled("[data-coding-drawer]");
			await browser.click(`[data-coding-drawer] [data-coding-item='${w.deployFix}'] [data-coding-more]`);
			await browser.click("[data-coding-action='pi.coding.settings']");
			await browser.wait(`document.querySelector('${overview}') !== null`);
			for (const pressed of [false, true]) {
				await browser.click("[data-coding-rail-toggle]");
				await browser.settled("[data-coding-drawer]");
				await browser.click(`${GEAR}[aria-pressed="${pressed}"]`);
				if (!pressed)
					await browser.wait(`document.querySelector('[data-coding-place-settings="${w.pi}"]') !== null`);
			}
			await browser.wait(
				`${HERE} === ${JSON.stringify(settings)} && document.querySelector('${overview}') !== null`,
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
			await browser.click("[data-coding-rail-toggle]");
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
