// Super Admin's tabs (admin-tabs.tsx, admin-grid.ts): one tab per target, opened or focused by a click (a history
// step), closed by hand (a replace), a tab the address named staying closed once closed; Back to a closed tab reopens
// it; reload restores the grid, and a path's saved grid survives Back to it; an unfocused tab renders its stored piece
// and a push from it focuses it; a copied address opens its focused tab for another reader present on its path; a
// target the reader may not open shows "Not available" naming nothing; a hosted part's `openTarget` opens that
// target's tab. The faces are `tab-faces.test.ts`'s.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { address, adminPage, adminRecord, at, PAINTED, press, shows } from "./admin-page.ts";

/**
 * A case whose wait a broken rule leaves hanging ends here (the mutation check runs the file without the suite's
 * `--test-timeout`), printing the expression it gave up on; inside the check's limit with the file's other cases.
 */
const CASE_MS = 90_000;

/** The open tabs' pane ids, as the pane grid shows them. */
const TABS = `[...document.querySelectorAll("[data-pane-tab]")].map((tab) => tab.dataset.paneTab)`;

describe("Super Admin's tabs", { skip: BROWSER_SKIP }, () => {
	// First in the file: a broken stored grid hangs several cases, and the mutation check's limit is the file's.
	it(
		"keeps a path's saved grid when Back returns to it: the record as stored (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 round 1, must 1: the grid's record was written over before it was read.
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				const path = `/w/${world.pi}/${world.family}`;
				await page.open(`${path}?app=@earendil-works/p4-admin.app`);
				await at(page, `${path}/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
				await press(page, `[data-admin-node='${world.coding}']`);
				await at(page, `${path}/-/w.${world.coding}~settings?app=@earendil-works/p4-admin.app`);
				await press(page, `[data-crumb='${world.pi}']`);
				await at(page, `/w/${world.pi}/-/w.${world.pi}~settings?app=@earendil-works/p4-admin.app`);
				await page.browser.back();
				await at(page, `${path}/-/w.${world.coding}~settings?app=@earendil-works/p4-admin.app`);
				await page.browser.wait(`${TABS}.length === 2`);
				await page.browser.evaluate(PAINTED);
				const record = adminRecord(world.person.anna, world.family);
				assert.deepEqual(
					await page.browser.evaluate(
						`JSON.parse(localStorage.getItem(${JSON.stringify(record)})).grid.tree.tabs`,
					),
					[`w.${world.family}`, `w.${world.coding}`],
					"a path's grid kept as stored",
				);
			});
		},
	);

	it("opens a target's tab or focuses it, never twice, each a history step (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=@earendil-works/p4-admin.app");
			await shows(page, `[data-admin-node='${world.coding}']`);
			const start = (await page.browser.history()).urls.length;
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `/-/w.${world.coding}~settings?app=@earendil-works/p4-admin.app`);
			await press(page, `[data-admin-node='${world.family}']`);
			await at(page, `/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `/-/w.${world.coding}~settings?app=@earendil-works/p4-admin.app`);
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.coding}`, `w.${world.family}`]);
			const { urls } = await page.browser.history();
			assert.equal(urls.length, start + 3, urls.join("\n"));
		});
	});

	it("closes a tab by hand in place, the focus to the next; Back reopens a closed one (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=@earendil-works/p4-admin.app");
			await press(page, `[data-admin-node='${world.coding}']`);
			await press(page, `[data-admin-node='${world.family}']`);
			await at(page, `/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
			const before = (await page.browser.history()).urls.length;
			await press(page, `[data-pane-close='w.${world.family}']`);
			await at(page, `/-/w.${world.coding}~settings?app=@earendil-works/p4-admin.app`);
			assert.equal((await page.browser.history()).urls.length, before, "closing a tab adds no history entry");
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.coding}`]);
			// An unfocused tab closed: the address stays; Back to an entry naming it opens it again.
			await press(page, `[data-admin-node='${world.family}']`);
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `/-/w.${world.coding}~settings?app=@earendil-works/p4-admin.app`);
			await press(page, `[data-pane-close='w.${world.family}']`);
			await page.browser.wait(`${TABS}.length === 1`);
			await page.browser.back();
			await at(page, `/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
			await page.browser.wait(`${TABS}.length === 2`);
		});
	});

	it("restores the grid and the focus on a reload (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=@earendil-works/p4-admin.app");
			await press(page, `[data-admin-node='${world.coding}']`);
			await press(page, `[data-admin-thing='${world.recipes}']`);
			await at(
				page,
				`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
			);
			await page.browser.reload();
			await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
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
							{ kind: "group", paneGroup: "g1", tabs: [family], active: family },
							{ kind: "group", paneGroup: "g2", tabs: [coding], active: coding },
						],
						sizes: [0.5, 0.5],
					},
					tabs: {
						[family]: { settings: false, view: "p4-test-app.items", piece: ["p2"] },
						[coding]: { settings: true, piece: [] },
					},
				};
				await page.open("/?app=@earendil-works/p4-admin.app");
				await shows(page, "[data-admin-app]");
				await page.browser.evaluate(
					`localStorage.setItem(${JSON.stringify(adminRecord(world.person.anna))}, ${JSON.stringify(
						JSON.stringify({ lastUse: 1, grid }),
					)})`,
				);
				await page.open(`/-/${coding}~settings?app=@earendil-works/p4-admin.app`);
				await shows(page, `[data-items='${world.family}'][data-focused='p2']`);
				await shows(page, "[data-admin-tab-settings]");
				// The items' own grid shows p1 active (its stored tree); a pick of p2 there is the items view's push.
				await page.browser.click(`[data-items='${world.family}'] [data-pane-tab='p2'] [role='tab']`);
				await at(page, `/-/${family}~v.p4-test-app.items/p2?app=@earendil-works/p4-admin.app`);
				await page.browser.back();
				await at(page, `/-/${coding}~settings?app=@earendil-works/p4-admin.app`);
			},
			"tabs-unfocused-desktop",
		);
	});

	it("opens a copied address's focused tab for another reader present on its path (desktop)", async () => {
		const copied = (world: { readonly p3: string; readonly plan: string }) =>
			`/-/t.${world.p3}.${world.plan}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`;
		await adminPage("leo", { viewport: DESKTOP }, async (page, world) => {
			await page.open(copied(world));
			await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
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

	it("shows a target the reader may not open as Not available, naming nothing (desktop)", async () => {
		await adminPage(
			"kim",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open(`/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
				await shows(page, "[data-admin-not-available]");
				const text = await page.browser.evaluate<string>("document.body.innerText");
				assert.ok(!text.includes("Family"), text);
			},
			"not-available-desktop",
		);
	});

	it("opens a target a hosted part opens in its own tab (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/w.${world.p3}~settings?app=@earendil-works/p4-admin.app`);
			await shows(page, `[data-things-open='${world.plan}']`);
			await press(page, `[data-things-open='${world.plan}']`);
			await at(
				page,
				`/-/t.${world.p3}.${world.plan}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
			);
			assert.deepEqual(await page.browser.evaluate(TABS), [`w.${world.p3}`, `t.${world.p3}.${world.plan}`]);
		});
	});

	it("closes a tab a copied path address named, and it stays closed (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 3.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const path = `/w/${world.pi}/${world.family}`;
			await page.open(`${path}/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
			await shows(page, "[data-admin-tab-settings]");
			await press(page, `[data-pane-close='w.${world.family}']`);
			await at(page, `${path}?app=@earendil-works/p4-admin.app`);
			await page.browser.evaluate(PAINTED);
			assert.equal(await page.browser.evaluate(`${TABS}.length`), 0);
			await at(page, `${path}?app=@earendil-works/p4-admin.app`);
		});
	});

	it(
		"focuses a thing's open tab when the thing is clicked where it comes from above (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Mario, 2026-12-04: one thing opened from Pi and from a workspace below had two tabs.
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				await page.open("/?app=@earendil-works/p4-admin.app");
				await press(page, `[data-admin-things='${world.pi}'] [data-admin-thing='${world.recipes}']`);
				await at(
					page,
					`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await press(page, `[data-admin-node='${world.family}']`);
				await at(page, `/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
				await press(page, `[data-admin-fold='above.${world.family}']`);
				await press(page, `[data-admin-things='${world.family}'] [data-admin-thing='${world.recipes}']`);
				await page.browser.wait(`location.pathname.startsWith("/-/t.")`);
				assert.equal(
					await address(page),
					`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
					"Recipes' open tab focused",
				);
				assert.deepEqual(await page.browser.evaluate(TABS), [
					`t.${world.pi}.${world.recipes}`,
					`w.${world.family}`,
				]);
			});
		},
	);

	it(
		"keeps one tab for a thing when a copied address names it from another workspace (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 after-landing review, finding 3: the address took its own key beside the open tab.
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				await page.open(
					`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await page.open(
					`/-/t.${world.family}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await page.browser.wait(`${TABS}.length === 1 && ${TABS}[0] === "t.${world.family}.${world.recipes}"`);
			});
		},
	);

	it(
		"retargets a thing's tab the reader may no longer open to the occurrence clicked (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 after-landing review, finding 2: the stale denied tab captured the click.
			await adminPage("leo", { viewport: DESKTOP }, async (page, world, writes) => {
				await page.open(
					`/-/t.${world.family}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await writes.takeOut({ kind: "person", person: world.person.leo }, world.family);
				await shows(page, "[data-admin-not-available]");
				await press(page, `[data-admin-node='${world.coding}']`);
				await press(page, `[data-admin-fold='above.${world.coding}']`);
				await press(page, `[data-admin-things='${world.coding}'] button[data-admin-thing='${world.recipes}']`);
				await page.browser.wait(`location.pathname.startsWith("/-/t.")`);
				assert.equal(
					await address(page),
					`/-/t.${world.coding}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
					"the occurrence clicked opened",
				);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await page.browser.wait(`${TABS}.length === 2 && ${TABS}.includes("t.${world.coding}.${world.recipes}")`);
				assert.ok(!(await page.browser.evaluate<string[]>(TABS)).includes(`t.${world.family}.${world.recipes}`));
			});
		},
	);

	it(
		"retargets a denied tab when the admitted occurrence is tapped on a phone's tree level (phone)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 recheck: the phone's tree level unmounted the tabs and forgot the denial.
			await adminPage("leo", { viewport: PHONE }, async (page, world, writes) => {
				await page.open("/?app=@earendil-works/p4-admin.app");
				await press(page, `[data-admin-node='${world.family}']`);
				await at(page, `/-/w.${world.family}~tree?app=@earendil-works/p4-admin.app`);
				await press(page, `[data-admin-fold='above.${world.family}']`);
				await press(page, `[data-admin-things='${world.family}'] button[data-admin-thing='${world.recipes}']`);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await writes.takeOut({ kind: "person", person: world.person.leo }, world.family);
				await shows(page, "[data-admin-not-available]");
				await page.browser.back();
				await at(page, `/-/w.${world.family}~tree?app=@earendil-works/p4-admin.app`);
				await page.browser.back();
				await at(page, "/?app=@earendil-works/p4-admin.app");
				await press(page, `[data-admin-node='${world.coding}']`);
				await press(page, `[data-admin-fold='above.${world.coding}']`);
				await press(page, `[data-admin-things='${world.coding}'] button[data-admin-thing='${world.recipes}']`);
				await page.browser.wait(`location.pathname.startsWith("/-/t.")`);
				assert.equal(
					await address(page),
					`/-/t.${world.coding}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
					"the occurrence tapped opened",
				);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
			});
		},
	);
});
