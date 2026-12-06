// Super Admin's tabs render only what changed (ERNDL-1509, Mario: "if i add a tab in super admin, all open tabs
// redraw"): opening, focusing or closing one tab renders the bar and that tab, never another tab's contents. Each tab
// shows the render probe's view (`test/plugins/render-probe`), which counts its renders per workspace; a count that
// moves for a tab nothing happened to is a tab rendered again for another's change.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, adminRecord, at, PAINTED, press, shows } from "./admin-page.ts";

/** The probe's view. */
const PROBE = "p4-test-render-probe.count";

/** A stored tab on the probe's view. */
const ON_PROBE = { settings: false, view: PROBE, piece: [] };

/** Workspace `workspace`'s renders so far. */
function renders(page: OpenedPage, workspace: string): Promise<number> {
	return page.browser.evaluate(`window.renderProbe?.[${JSON.stringify(workspace)}] ?? 0`);
}

/** Stores Anna's grid at home as `grid` (before the page that reads it opens). */
async function storeGrid(page: OpenedPage, anna: PersonId, grid: object): Promise<void> {
	await page.open("/?app=@earendil-works/p4-admin.app");
	await shows(page, "[data-admin-app]");
	await page.browser.evaluate(
		`localStorage.setItem(${JSON.stringify(adminRecord(anna))}, ${JSON.stringify(
			JSON.stringify({ lastUse: 1, grid }),
		)})`,
	);
}

/** Family's tab (`a`) in one group and Coding's (`b`) in the other, beside each other, each with `state`. */
function sideBySide(a: string, b: string, state: object): object {
	return {
		tree: {
			kind: "split",
			direction: "row",
			children: [
				{ kind: "group", paneGroup: "g1", tabs: [a], active: a },
				{ kind: "group", paneGroup: "g2", tabs: [b], active: b },
			],
			sizes: [0.5, 0.5],
		},
		tabs: { [a]: state, [b]: state },
	};
}

/** Waits until every tab is named (no "Loading" chip) and the page has painted. */
async function settled(page: OpenedPage): Promise<void> {
	await page.browser.wait(
		`[...document.querySelectorAll("[data-pane-tab], [data-pane-chip]")].every((tab) => !tab.textContent.includes("Loading"))`,
	);
	await page.browser.evaluate(PAINTED);
}

/**
 * A case whose wait a broken rule leaves hanging ends here (the mutation check runs the file without the suite's
 * `--test-timeout`), printing the expression it gave up on.
 */
const CASE_MS = 90_000;

describe("Super Admin's tabs render only what changed", { skip: BROWSER_SKIP }, () => {
	it(
		"renders no other tab's contents when one opens, closes or takes the focus (desktop)",
		{ timeout: CASE_MS },
		async () => {
			await adminPage("anna", { viewport: DESKTOP, plugins: ["test/plugins/render-probe"] }, async (page, world) => {
				const family = `w.${world.family}`;
				const coding = `w.${world.coding}`;
				const recipes = `t.${world.pi}.${world.recipes}`;
				// Family's tab in one group, Coding's in the other, both on the probe's view.
				await storeGrid(page, world.person.anna, sideBySide(family, coding, ON_PROBE));
				await page.open(`/-/${family}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
				await shows(page, `[data-render-probe='${world.family}']`);
				await shows(page, `[data-render-probe='${world.coding}']`);
				await settled(page);
				const codingBefore = await renders(page, world.coding);
				// Recipes opens in the first group, beside Family.
				await press(page, `[data-admin-thing='${world.recipes}']`);
				await at(page, `/-/${recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await settled(page);
				assert.equal(await renders(page, world.coding), codingBefore, "Coding's tab rendered for Recipes' opening");
				// Recipes closes by hand: Family is its group's tab again.
				await press(page, `[data-pane-close='${recipes}']`);
				await shows(page, `[data-render-probe='${world.family}']`);
				await settled(page);
				assert.equal(await renders(page, world.coding), codingBefore, "Coding's tab rendered for Recipes' close");
				// The focus to Coding (from the tree), then back to Family.
				const familyBefore = await renders(page, world.family);
				await press(page, `[data-admin-node='${world.coding}']`);
				await at(page, `/-/${coding}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
				await settled(page);
				assert.equal(await renders(page, world.family), familyBefore, "Family's tab rendered for Coding's focus");
				await press(page, `[data-admin-node='${world.family}']`);
				await at(page, `/-/${family}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
				await settled(page);
				assert.equal(await renders(page, world.coding), codingBefore, "Coding's tab rendered for Family's focus");
			});
		},
	);

	it("renders the shown tab no more when another tab closes (phone)", { timeout: CASE_MS }, async () => {
		await adminPage("anna", { viewport: PHONE, plugins: ["test/plugins/render-probe"] }, async (page, world) => {
			const family = `w.${world.family}`;
			const coding = `w.${world.coding}`;
			const p3 = `w.${world.p3}`;
			await storeGrid(page, world.person.anna, {
				tree: { kind: "group", paneGroup: "g1", tabs: [family, coding, p3], active: family },
				tabs: { [family]: ON_PROBE, [coding]: ON_PROBE, [p3]: ON_PROBE },
			});
			await page.open(`/-/${family}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
			await shows(page, `[data-render-probe='${world.family}']`);
			await shows(page, `[data-pane-chip='${p3}']`);
			await settled(page);
			const before = await renders(page, world.family);
			await press(page, `[data-pane-close='${coding}']`);
			await page.browser.wait(`document.querySelector("[data-pane-chip='${coding}']") === null`);
			await settled(page);
			assert.equal(await renders(page, world.family), before, "Family's tab rendered for Coding's close");
			await press(page, `[data-pane-close='${p3}']`);
			await page.browser.wait(`document.querySelector("[data-pane-chip='${p3}']") === null`);
			await settled(page);
			assert.equal(await renders(page, world.family), before, "Family's tab rendered for p3's close");
			await at(page, `/-/${family}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
		});
	});
	it("keeps a tab mounted when the other side of its split closes (desktop)", { timeout: CASE_MS }, async () => {
		// Astra, ERNDL-1509 review, must 1: the split collapsing to Family's group remounted Family's view.
		await adminPage("anna", { viewport: DESKTOP, plugins: ["test/plugins/render-probe"] }, async (page, world) => {
			const family = `w.${world.family}`;
			const coding = `w.${world.coding}`;
			const probe = `[data-render-probe='${world.family}']`;
			await storeGrid(page, world.person.anna, sideBySide(family, coding, ON_PROBE));
			await page.open(`/-/${family}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
			await shows(page, probe);
			await shows(page, `[data-render-probe='${world.coding}']`);
			await settled(page);
			const before = await renders(page, world.family);
			await page.browser.evaluate(`window.familyNode = document.querySelector("${probe}"); true`);
			await press(page, `[data-pane-close='${coding}']`);
			await page.browser.wait(`document.querySelector("[data-pane-group='g2']") === null`);
			await settled(page);
			assert.equal(
				await page.browser.evaluate(`window.familyNode === document.querySelector("${probe}")`),
				true,
				"Family's view was mounted again when Coding's group closed",
			);
			assert.equal(await renders(page, world.family), before, "Family's tab rendered for Coding's close");
		});
	});

	it("shows a tab's new piece when its view changes it (desktop)", { timeout: CASE_MS }, async () => {
		// Astra, ERNDL-1509 review, must 4: a skip must never keep the old piece on screen.
		await adminPage("anna", { viewport: DESKTOP, plugins: ["test/plugins/test-app"] }, async (page, world) => {
			const items = `[data-items='${world.family}']`;
			const tab = `/-/w.${world.family}~v.p4-test-app.items`;
			await page.open(`${tab}/p1?app=@earendil-works/p4-admin.app`);
			await shows(page, `${items}[data-focused='p1']`);
			await page.browser.click(`${items} [data-pane-tab='p2'] [role='tab']`);
			await at(page, `${tab}/p2?app=@earendil-works/p4-admin.app`);
			await shows(page, `${items}[data-focused='p2']`);
			await page.browser.back();
			await at(page, `${tab}/p1?app=@earendil-works/p4-admin.app`);
			await shows(page, `${items}[data-focused='p1']`);
		});
	});

	it(
		"renders the shown tab once while an unshown tab's face is resolved in place (phone)",
		{ timeout: CASE_MS },
		async () => {
			// Opus, ERNDL-1509 review, should 1. The resolve may land before the first sample: the count is absolute.
			await adminPage("anna", { viewport: PHONE, plugins: ["test/plugins/render-probe"] }, async (page, world) => {
				const family = `w.${world.family}`;
				const coding = `w.${world.coding}`;
				const record = JSON.stringify(adminRecord(world.person.anna));
				await storeGrid(page, world.person.anna, {
					tree: { kind: "group", paneGroup: "g1", tabs: [family, coding], active: family },
					tabs: { [family]: ON_PROBE, [coding]: { settings: false, piece: [] } },
				});
				await page.open(`/-/${family}~v.${PROBE}?app=@earendil-works/p4-admin.app`);
				await shows(page, `[data-render-probe='${world.family}']`);
				await page.browser.wait(
					`JSON.parse(localStorage.getItem(${record})).grid.tabs[${JSON.stringify(coding)}].view !== undefined`,
				);
				await settled(page);
				assert.equal(await renders(page, world.family), 1, "Family's tab rendered for Coding's face resolved");
			});
		},
	);
});
