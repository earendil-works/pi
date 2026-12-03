// Super Admin's tabs render only what changed (ERNDL-1509, Mario: "if i add a tab in super admin, all open tabs
// redraw"): opening, focusing or closing one tab renders the bar and that tab, never another tab's contents. Each tab
// shows the render probe's view (`test/plugins/render-probe`), which counts its renders per workspace; a count that
// moves for a tab nothing happened to is a tab rendered again for another's change.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, at, PAINTED, press, shows } from "./admin-page.ts";

/** The probe's view. */
const PROBE = "render-probe.count";

/** A stored tab on the probe's view. */
const ON_PROBE = { settings: false, view: PROBE, piece: [] };

/** Workspace `workspace`'s renders so far. */
function renders(page: OpenedPage, workspace: string): Promise<number> {
	return page.browser.evaluate(`window.renderProbe?.[${JSON.stringify(workspace)}] ?? 0`);
}

/** Stores Anna's grid at home as `grid` (before the page that reads it opens). */
async function storeGrid(page: OpenedPage, anna: string, grid: object): Promise<void> {
	await page.open("/?app=admin.app");
	await shows(page, "[data-admin-app]");
	await page.browser.evaluate(
		`localStorage.setItem(${JSON.stringify(`p4.grid.${anna}.admin.home`)}, ${JSON.stringify(
			JSON.stringify({ lastUse: 1, grid }),
		)})`,
	);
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
				await storeGrid(page, world.person.anna, {
					tree: {
						kind: "split",
						direction: "row",
						children: [
							{ kind: "group", id: "g1", tabs: [family], active: family },
							{ kind: "group", id: "g2", tabs: [coding], active: coding },
						],
						sizes: [0.5, 0.5],
					},
					tabs: { [family]: ON_PROBE, [coding]: ON_PROBE },
				});
				await page.open(`/-/${family}~v.${PROBE}?app=admin.app`);
				await shows(page, `[data-render-probe='${world.family}']`);
				await shows(page, `[data-render-probe='${world.coding}']`);
				await settled(page);
				const codingBefore = await renders(page, world.coding);
				// Recipes opens in the first group, beside Family.
				await press(page, `[data-admin-thing='${world.recipes}']`);
				await at(page, `/-/${recipes}~v.notes.notes?app=admin.app`);
				await shows(page, "[data-admin-tab-view='notes.notes']");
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
				await at(page, `/-/${coding}~v.${PROBE}?app=admin.app`);
				await settled(page);
				assert.equal(await renders(page, world.family), familyBefore, "Family's tab rendered for Coding's focus");
				await press(page, `[data-admin-node='${world.family}']`);
				await at(page, `/-/${family}~v.${PROBE}?app=admin.app`);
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
				tree: { kind: "group", id: "g1", tabs: [family, coding, p3], active: family },
				tabs: { [family]: ON_PROBE, [coding]: ON_PROBE, [p3]: ON_PROBE },
			});
			await page.open(`/-/${family}~v.${PROBE}?app=admin.app`);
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
			await at(page, `/-/${family}~v.${PROBE}?app=admin.app`);
		});
	});
});
