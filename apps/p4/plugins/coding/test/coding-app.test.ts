// The coding app (ERNDL-1275 tests 4 and 5): chosen by the address (written in place as `?app=coding.app` for a
// member at a session's address with no choice), the main area by focus: the start at Coding, a project's screen, a
// session's frame; at desktop and phone.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { pathTo } from "../../things/test/test-app-page.ts";
import { codingWorld } from "./world.ts";

describe("the coding app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`draws the session, the project and the start (${form})`, async () => {
			const w = await codingWorld(viewport, viewport.phone ? "dark" : "light");
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.coding, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
				await browser.wait(`document.querySelector("[data-coding-session] [data-transcript-edge='start']") !== null`);
				assert.equal(await browser.evaluate("location.search"), "?app=coding.app");
				await browser.screenshot(join(SHOTS, `coding-session-${form}.png`));
				await w.page.open(w.at([w.pi, w.coding, w.p3]));
				await browser.wait(
					`document.querySelector("[data-coding-project-folder]")?.textContent.includes("/home/anna/p3")`,
				);
				await browser.screenshot(join(SHOTS, `coding-project-${form}.png`));
				await w.page.open(w.at([w.pi, w.coding]));
				await browser.wait(`document.querySelector("[data-coding-session-row]") !== null`);
				await browser.screenshot(join(SHOTS, `coding-start-${form}.png`));
				if (viewport.phone) {
					await w.page.open(w.at([w.pi, w.coding, w.p3]));
					await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
					await browser.click("[data-coding-rail-open]");
					await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-session-row]") !== null`);
					await browser.screenshot(join(SHOTS, `coding-drawer-${form}.png`));
				}
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
