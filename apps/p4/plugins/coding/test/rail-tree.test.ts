// The rail's expansion and its data held by the app's frame (`rail-tree.tsx`; Opus's and Astra's round-1 cases): a
// level on the address's path opens when the path reaches it, then only the person's folds and expansions decide: an
// explicit expansion and an explicit fold survive a cold pick (a target whose path the page still has to load) and a
// pick in another project; the rail stays drawn while the next address loads.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { gatedFrames, gateFrames, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { frames } from "../../transcript/test/page-tools.ts";
import { codingWorld } from "./world.ts";

/** Whether level `id`'s fold says it is expanded. */
const expandedOf = (id: string) =>
	`document.querySelector("[data-coding-fold='${id}']")?.getAttribute("aria-expanded")`;

describe("the rail's expansion", { skip: BROWSER_SKIP }, () => {
	it("keeps an explicitly expanded project expanded through a cold pick outside it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding]));
			await browser.wait(`${expandedOf(w.p3)} === "false"`);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await frames(browser);
			assert.equal(await browser.evaluate(expandedOf(w.p3)), "true");
		} finally {
			await w.close();
		}
	});

	it("expands a level the first time the path reaches it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding]));
			await browser.wait(`${expandedOf(w.p3)} === "false"`);
			await browser.click(`[data-coding-row='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-project='${w.p3}']") !== null`);
			await browser.wait(`${expandedOf(w.p3)} === "true"`);
			// The fold turns at once; the level's rows come with its children's answer, after it.
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
		} finally {
			await w.close();
		}
	});

	it("keeps the project the person was in expanded when they open a session outside it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await frames(browser);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`),
				true,
			);
		} finally {
			await w.close();
		}
	});

	it("keeps an explicit fold of the path's project through a pick in another level (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`${expandedOf(w.p3)} === "true"`);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`${expandedOf(w.p3)} === "false"`);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await frames(browser);
			assert.equal(await browser.evaluate(expandedOf(w.p3)), "false");
		} finally {
			await w.close();
		}
	});

	it("keeps the rail drawn while the next address loads (phone drawer pick)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-row='${w.loose}']") !== null`);
			// The page loads the next address's path; meanwhile the app (and its rail data) stays.
			await gateFrames(w.page, "@earendil-works/p4-things.locate");
			await browser.click(`[data-coding-drawer] [data-coding-row='${w.loose}']`);
			await gatedFrames(w.page);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-app]") !== null`), true);
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(
				`document.querySelector("[data-coding-drawer] [data-coding-row='${w.deployFix}']") !== null`,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
