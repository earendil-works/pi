// The workspace switcher (`workspace-switcher.tsx`) in a browser: Home and the person's topmost workspaces, the
// current one on its trigger; a pick goes to the workspace's own address or home; "More" pages the list; the list is
// the page's own (`p4.page`): one list object for the page across navigations; where the page is denied (or still
// loading) its trigger says "Workspaces", never Home. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { at, chromePage } from "./chrome-page.ts";

describe("the workspace switcher", { skip: BROWSER_SKIP }, () => {
	it("goes to a root's own address or home; one roots list for the page across navigations", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await recordFrames(page);
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "App"`);
			await page.browser.click("[data-switcher]");
			await page.browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			await page.browser.click("[data-switcher]");
			await page.browser.click("[data-switcher-home]");
			await at(page, "/?view=test-app.home");
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Home"`);
			const held = (await sentHolds(page)).filter(({ contract }) => contract === "things.roots-list");
			assert.equal(held.length, 1);
		});
	});

	it("pages the roots with More", async () => {
		await chromePage("anna", async (page, tree) => {
			const many = Array.from({ length: 60 }, (_, i) => child(`w${String(i).padStart(2, "0")}`, `W${i}`));
			await roots(page, page.as, many);
			await roots(page, tree, "anna", many);
		await chromePage("anna", async (page, tree, writes) => {
			// Anna's A and 59 workspaces she is put into right below Pi, where she isn't: 60 roots.
			for (let i = 1; i < 60; i++) {
				const workspace = await writes.workspace(`W${String(i).padStart(2, "0")}`, tree.pi);
				await writes.putIn({ kind: "person", person: tree.person.anna }, workspace);
			}
			await page.open("/");
			await page.browser.click("[data-switcher]");
			await page.browser.wait(`document.querySelector("[data-switcher-more]") !== null`);
			const before = await page.browser.evaluate<number>(`document.querySelectorAll("[data-switcher-root]").length`);
			await page.browser.click("[data-switcher-more]");
			await page.browser.wait(`document.querySelectorAll("[data-switcher-root]").length === 60`);
			assert.ok(before < 60);
		});
	});

	// Opus, ERNDL-1271 round 1, N5: the trigger said Home on a workspace's page until its place was known.
	it("says Workspaces, not Home, on a page whose place is denied", async () => {
		await chromePage("anna", async (page, { A }) => {
			await page.open(`/w/${A}/p/nobody`);
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Workspaces"`);
		});
	});
});
