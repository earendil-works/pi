// Super Admin's tabs (admin-tabs.tsx): one tab per target, opened or focused by a click (a history step), closed by hand
// (a replace); View | Settings keeps the tab and restores the view's piece; Back and Forward render the address's face;
// reload restores the grid; an unfocused tab renders its stored piece and a push from it focuses it; a copied address
// opens its focused tab for another reader present on its path; a target the reader may not open shows "Not
// available" naming nothing; a hosted part's `openTarget` opens that target's tab.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, at, press, shows } from "./admin-page.ts";

/** The open tabs' pane ids, as the pane grid shows them. */
const TABS = `[...document.querySelectorAll("[data-pane-tab]")].map((tab) => tab.dataset.paneTab)`;

describe("Super Admin's tabs", { skip: BROWSER_SKIP }, () => {
	it("opens a target's tab or focuses it, never twice, each a history step (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=admin.app");
			await shows(page, `[data-admin-node='${world.coding}']`);
			const start = (await page.browser.history()).urls.length;
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `/-/w.${world.coding}~settings?app=admin.app`);
			await press(page, `[data-admin-node='${world.family}']`);
			await at(page, `/-/w.${world.family}~settings?app=admin.app`);
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `/-/w.${world.coding}~settings?app=admin.app`);
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.coding}`, `w.${world.family}`]);
			const { urls } = await page.browser.history();
			assert.equal(urls.length, start + 3, urls.join("\n"));
		});
	});

	it("closes a tab by hand in place, the focus to the next; Back reopens a closed one (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-node='${world.coding}']`);
			await press(page, `[data-admin-node='${world.family}']`);
			await at(page, `/-/w.${world.family}~settings?app=admin.app`);
			const before = (await page.browser.history()).urls.length;
			await press(page, `[data-pane-close='w.${world.family}']`);
			await at(page, `/-/w.${world.coding}~settings?app=admin.app`);
			assert.equal((await page.browser.history()).urls.length, before, "closing a tab adds no history entry");
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.coding}`]);
			// An unfocused tab closed: the address stays; Back to an entry naming it opens it again.
			await press(page, `[data-admin-node='${world.family}']`);
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `/-/w.${world.coding}~settings?app=admin.app`);
			await press(page, `[data-pane-close='w.${world.family}']`);
			await page.browser.wait(`${TABS}.length === 1`);
			await page.browser.back();
			await at(page, `/-/w.${world.family}~settings?app=admin.app`);
			await page.browser.wait(`${TABS}.length === 2`);
		});
	});

	it("switches View | Settings in the tab, restoring the view, and Back renders the face before (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open("/?app=admin.app");
				await press(page, `[data-admin-thing='${world.recipes}']`);
				await at(page, `/-/t.${world.pi}.${world.recipes}~v.notes.notes?app=admin.app`);
				await shows(page, "[data-admin-tab-view='notes.notes']");
				await press(page, "[data-admin-face='settings']");
				await at(page, `/-/t.${world.pi}.${world.recipes}~settings?app=admin.app`);
				await shows(page, "[data-admin-tab-settings]");
				await press(page, "[data-admin-face='view']");
				await at(page, `/-/t.${world.pi}.${world.recipes}~v.notes.notes?app=admin.app`);
				await page.browser.back();
				await at(page, `/-/t.${world.pi}.${world.recipes}~settings?app=admin.app`);
				await shows(page, "[data-admin-tab-settings]");
				assert.deepEqual(await page.browser.evaluate(TABS), [`t.${world.pi}.${world.recipes}`]);
			},
			"tab-thing-desktop",
		);
	});

	it("restores the grid and the focus on a reload (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-node='${world.coding}']`);
			await press(page, `[data-admin-thing='${world.recipes}']`);
			await at(page, `/-/t.${world.pi}.${world.recipes}~v.notes.notes?app=admin.app`);
			await page.browser.reload();
			await shows(page, "[data-admin-tab-view='notes.notes']");
			await page.browser.wait(`${TABS}.length === 2`);
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.coding}`, `t.${world.pi}.${world.recipes}`]);
		});
	});

	it("renders an unfocused tab's stored piece, and a push from it focuses that tab (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP, plugins: ["test/plugins/test-app"] },
			async (page, world) => {
				const family = `w.${world.family}`;
				const coding = `w.${world.coding}`;
				// This device's stored grid: Family's tab beside Coding's, Family's items view last on its pane p2.
				const grid = {
					tree: {
						kind: "split",
						direction: "row",
						children: [
							{ kind: "group", id: "g1", tabs: [family], active: family },
							{ kind: "group", id: "g2", tabs: [coding], active: coding },
						],
						sizes: [0.5, 0.5],
					},
					tabs: {
						[family]: { settings: false, view: "test-app.items", piece: ["p2"] },
						[coding]: { settings: true, piece: [] },
					},
				};
				await page.open("/?app=admin.app");
				await shows(page, "[data-admin-app]");
				await page.browser.evaluate(
					`localStorage.setItem(${JSON.stringify(`p4.grid.${world.person.anna}.admin.home`)}, ${JSON.stringify(
						JSON.stringify({ lastUse: 1, grid }),
					)})`,
				);
				await page.open(`/-/${coding}~settings?app=admin.app`);
				await shows(page, `[data-items='${world.family}'][data-focused='p2']`);
				await shows(page, "[data-admin-tab-settings]");
				// The items' own grid shows p1 active (its stored tree); a pick of p2 there is the items view's push.
				await page.browser.click(`[data-items='${world.family}'] [data-pane-tab='p2'] [role='tab']`);
				await at(page, `/-/${family}~v.test-app.items/p2?app=admin.app`);
				await page.browser.back();
				await at(page, `/-/${coding}~settings?app=admin.app`);
			},
			"tabs-unfocused-desktop",
		);
	});

	it("opens a copied address's focused tab for another reader present on its path (desktop)", async () => {
		const copied = (world: { readonly p3: string; readonly plan: string }) =>
			`/-/t.${world.p3}.${world.plan}~v.notes.notes?app=admin.app`;
		await adminPage("leo", { viewport: DESKTOP }, async (page, world) => {
			await page.open(copied(world));
			await shows(page, "[data-admin-tab-view='notes.notes']");
			await shows(page, `[data-admin-focused][data-admin-thing='${world.plan}']`);
			assert.deepEqual(await page.browser.evaluate(TABS), [`t.${world.p3}.${world.plan}`]);
		});
		// Kim isn't present in p3: the same address names nothing for her.
		await adminPage("kim", { viewport: DESKTOP }, async (page, world) => {
			await page.open(copied(world));
			await shows(page, "[data-admin-not-available]");
			const text = await page.browser.evaluate<string>("document.body.innerText");
			assert.ok(!text.includes("Plan"), text);
		});
	});

	it("resolves a typed key's face in place, with no Back step (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/t.${world.pi}.${world.recipes}?app=admin.app`);
			await at(page, `/-/t.${world.pi}.${world.recipes}~v.notes.notes?app=admin.app`);
			const { urls } = await page.browser.history();
			assert.ok(
				urls.every((url) => !url.endsWith(`/-/t.${world.pi}.${world.recipes}?app=admin.app`)),
				String(urls),
			);
		});
	});

	it("shows a target the reader may not open as Not available, naming nothing (desktop)", async () => {
		await adminPage(
			"kim",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open(`/-/w.${world.family}~settings?app=admin.app`);
				await shows(page, "[data-admin-not-available]");
				const text = await page.browser.evaluate<string>("document.body.innerText");
				assert.ok(!text.includes("Family"), text);
			},
			"not-available-desktop",
		);
	});

	it("opens a target a hosted part opens in its own tab (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/w.${world.p3}~settings?app=admin.app`);
			await shows(page, `[data-things-open='${world.plan}']`);
			await press(page, `[data-things-open='${world.plan}']`);
			await at(page, `/-/t.${world.p3}.${world.plan}~v.notes.notes?app=admin.app`);
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.p3}`, `t.${world.p3}.${world.plan}`]);
		});
	});

	it("shows a tab under the chips, its View | Settings in the View sheet (phone)", async () => {
		await adminPage(
			"anna",
			{ viewport: PHONE },
			async (page, world) => {
				await page.open(`/-/t.${world.pi}.${world.recipes}~v.notes.notes?app=admin.app`);
				await shows(page, `[data-pane-chip='t.${world.pi}.${world.recipes}']`);
				await shows(page, "[data-admin-tab-view='notes.notes']");
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-pane-chips] [data-admin-tab-header]")`),
					null,
				);
			},
			"tab-phone",
		);
	});
});
