// The workspace switcher (`workspace-switcher.tsx`) in a browser: Home and the person's topmost workspaces (Pi's
// children as they see them: present, or inert toward where they are present; whole), the current one on its trigger;
// a pick goes to the workspace's own address or home; the list is the page's own: one hold of Pi for the page across
// navigations; where the page is denied (or still loading) its trigger says "Workspaces", never Home. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { at, chromePage } from "./chrome-page.ts";

describe("the workspace switcher", { skip: BROWSER_SKIP }, () => {
	it("goes to a root's own address or home; one hold of Pi for the page across navigations", async () => {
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
			// Pi held as `useWorkspace()` does (`""`), once for the page.
			const held = (await sentHolds(page)).filter(
				({ contract, params }) => contract === "things.workspace" && JSON.parse(params).workspace === "",
			);
			assert.equal(held.length, 1);
		});
	});

	it("lists every root at once, and a workspace leading to where the person is present (inert)", async () => {
		await chromePage("anna", async (page, tree, writes) => {
			// Anna's A and 59 workspaces she is put into right below Pi, where she isn't: 60 roots, whole.
			for (let i = 1; i < 60; i++) {
				const workspace = await writes.workspace(`W${String(i).padStart(2, "0")}`, tree.pi);
				await writes.putIn({ kind: "person", person: tree.person.anna }, workspace);
			}
			// Deep below a new root she isn't in: that root leads toward her presence.
			const outer = await writes.workspace("Outer", tree.pi);
			const inner = await writes.workspace("Inner", outer);
			await writes.putIn({ kind: "person", person: tree.person.anna }, inner);
			await page.open("/");
			await page.browser.click("[data-switcher]");
			await page.browser.wait(`document.querySelectorAll("[data-switcher-root]").length === 61`);
			assert.equal(
				await page.browser.evaluate<boolean>(
					`document.querySelector(${JSON.stringify(`[data-switcher-root="${outer}"]`)}) !== null`,
				),
				true,
			);
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-switcher-more]") === null`),
				true,
			);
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
