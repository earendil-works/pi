// The workspace switcher (`workspace-switcher.tsx`) in a browser: Home and the person's topmost workspaces (Pi's
// children they are present in, and in place of each inert one the places below it; whole, in one list by name), the
// current one on its trigger; a pick goes to the workspace's own address or home; the list is the page's own: one hold
// of Pi (and of each inert level) for the page across navigations, none more on opening; where the page is denied (or
// still loading) its trigger says "Workspaces", never Home. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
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

	it("lists every root at once, and in place of a workspace leading to where the person is present, what is below", async () => {
		await chromePage("anna", async (page, tree, writes) => {
			// Anna's A and 59 workspaces she is put into right below Pi, where she isn't: 60 roots, whole.
			for (let i = 1; i < 60; i++) {
				const workspace = await writes.workspace(`W${String(i).padStart(2, "0")}`, tree.pi);
				await writes.putIn({ kind: "person", person: tree.person.anna }, workspace);
			}
			// Deep below a new root she isn't in: that root (inert for her) is no place; Inner, below it, is.
			const outer = await writes.workspace("Outer", tree.pi);
			const inner = await writes.workspace("Inner", outer);
			await writes.putIn({ kind: "person", person: tree.person.anna }, inner);
			await recordFrames(page);
			await page.open("/");
			// Opus N3, round 2: the frame holds the inert level for the page's life, so opening the menu fetches nothing.
			const outerHolds = async () =>
				(await sentHolds(page)).filter(
					({ contract, params }) => contract === "things.workspace" && JSON.parse(params).workspace === outer,
				).length;
			await eventually(outerHolds, (n) => n === 1);
			await page.browser.click("[data-switcher]");
			await page.browser.wait(`document.querySelectorAll("[data-switcher-root]").length === 61`);
			const listed = await page.browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-switcher-root]")].map((e) => e.getAttribute("data-switcher-root"))`,
			);
			assert.ok(listed.includes(inner) && !listed.includes(outer));
			assert.equal(await outerHolds(), 1);
			// One list by name: Inner, below inert Outer, between App (A) and the W's.
			const names = await page.browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-switcher-root]")].map((e) => e.textContent)`,
			);
			assert.deepEqual(names.slice(0, 3), ["App", "Inner", "W01"]);
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-switcher-more]") === null`),
				true,
			);
		});
	});

	// Opus M1 and Astra 1, round 1: Kim, present only in C below A, was offered A (inert): a dead end.
	it("offers a person present only below a top-level workspace their topmost present place, which opens", async () => {
		await chromePage("kim", async (page, { A, C }) => {
			await page.open("/");
			await page.browser.click("[data-switcher]");
			await page.browser.wait(`document.querySelectorAll("[data-switcher-root]").length > 0`);
			const roots = await page.browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-switcher-root]")].map((e) => e.getAttribute("data-switcher-root"))`,
			);
			assert.deepEqual(roots, [C]);
			assert.ok(!roots.includes(A));
			await page.browser.click(`[data-switcher-root="${C}"]`);
			// C's own address: the page host writes it with the app C inherits from A (`/w/<A>/<C>`), and C opens.
			await page.browser.wait(`location.pathname.endsWith("/${C}")`);
			assert.equal(
				await page.browser.evaluate<boolean>(`document.querySelector("[data-things-not-available]") === null`),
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
