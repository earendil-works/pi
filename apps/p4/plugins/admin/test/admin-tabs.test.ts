// Super Admin's tabs (admin-tabs.tsx): one tab per target, opened or focused by a click (a history step), closed by
// hand (a replace); View | Settings keeps the tab and restores the view's piece; Back and Forward render the address's
// face; reload restores the grid; an unfocused tab renders its stored piece and a push from it focuses it; a copied
// address opens its focused tab for another reader present on its path; a target the reader may not open shows "Not
// available" naming nothing (its chip and close label too); a hosted part's `openTarget` opens that target's tab; a
// path's saved grid survives Back to it; a face is resolved in place (View from a copied Settings face, an asked view
// no longer offered); a tab the address named stays closed once closed; a closed tab's name goes with it; the phone's
// View sheet holds the tab's View | Settings, and shows only with a choice.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, at, PAINTED, press, shows } from "./admin-page.ts";

/** A user-root plugin offering the all-workspace view `wide-probe.wide` (test code), and the same plugin without it. */
const WIDE = `import { defineFacet, defineMessages, Translations } from "@earendil-works/p4/v1";
import { workspaceView } from "@earendil-works/p4/v1/web";
const messages = defineMessages("wide-probe", { en: { wide: "Wide" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, {
		view: "wide-probe.wide",
		title: messages.message("wide"),
		View: () => <p data-wide-probe="" />,
	});
});
`;
const GONE = `import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n`;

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

	it("keeps a path's saved grid when Back returns to it: the record as stored (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 1: the grid's record was written over before it was read.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const path = `/w/${world.pi}/${world.family}`;
			await page.open(`${path}?app=admin.app`);
			await at(page, `${path}/-/w.${world.family}~settings?app=admin.app`);
			await press(page, `[data-admin-node='${world.coding}']`);
			await at(page, `${path}/-/w.${world.coding}~settings?app=admin.app`);
			await press(page, `[data-crumb='${world.pi}']`);
			await at(page, `/w/${world.pi}/-/w.${world.pi}~settings?app=admin.app`);
			await page.browser.back();
			await at(page, `${path}/-/w.${world.coding}~settings?app=admin.app`);
			await page.browser.wait(`${TABS}.length === 2`);
			await page.browser.evaluate(PAINTED);
			const record = `p4.grid.${world.person.anna}.admin.${world.family}`;
			assert.deepEqual(
				await page.browser.evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(record)})).grid.tree.tabs`),
				[`w.${world.family}`, `w.${world.coding}`],
				"a path's grid kept as stored",
			);
		});
	});

	it("switches a copied Settings face to View on a fresh grid (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 2.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const base = `/-/t.${world.pi}.${world.recipes}`;
			await page.open(`${base}~settings?app=admin.app`);
			await shows(page, "[data-admin-tab-settings]");
			await press(page, "[data-admin-face='view']");
			await at(page, `${base}~v.notes.notes?app=admin.app`);
			await shows(page, "[data-admin-tab-view='notes.notes']");
		});
	});

	it("replaces an asked view no longer offered with the one shown, in place (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 6; Opus should 1.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const base = `/-/t.${world.pi}.${world.recipes}`;
			await page.open(`${base}~v.uninstalled.old?app=admin.app`);
			await shows(page, "[data-admin-tab-view='notes.notes']");
			await at(page, `${base}~v.notes.notes?app=admin.app`);
			const { urls } = await page.browser.history();
			assert.ok(
				urls.every((url) => !url.includes("uninstalled.old")),
				urls.join("\n"),
			);
		});
	});

	it("corrects every unfocused tab whose view went away in a live apply, and their addresses (desktop)", async () => {
		// Astra, ERNDL-1274 round 1 recheck, must 8: two unfocused tabs on a view a live apply removes.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const plugin = join(page.server.userRoot, "wide.web.tsx");
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(plugin, WIDE);
			await page.server.apply(context);
			await page.open("/?app=admin.app");
			for (const id of [world.family, world.coding]) {
				// An all-workspace view comes before Settings in the order: the tab opens on it.
				await press(page, `[data-admin-node='${id}']`);
				await at(page, `/-/w.${id}~v.wide-probe.wide?app=admin.app`);
			}
			await press(page, "[data-admin-plugins-node]");
			await shows(page, "[data-admin-plugins]");
			const record = JSON.stringify(`p4.grid.${world.person.anna}.admin.home`);
			const states = `Object.entries(JSON.parse(localStorage.getItem(${record})).grid.tabs)
				.filter(([key]) => key.startsWith("w."))
				.map(([, state]) => state.settings)`;
			await writeFile(plugin, GONE);
			await page.server.apply(context);
			await page.browser.wait(`(${states}).every((settings) => settings)`);
			await press(page, `[data-admin-node='${world.family}']`);
			await shows(page, "[data-admin-tab-settings]");
			await at(page, `/-/w.${world.family}~settings?app=admin.app`);
		});
	});

	it("closes a tab a copied path address named, and it stays closed (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 3.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const path = `/w/${world.pi}/${world.family}`;
			await page.open(`${path}/-/w.${world.family}~settings?app=admin.app`);
			await shows(page, "[data-admin-tab-settings]");
			await press(page, `[data-pane-close='w.${world.family}']`);
			await at(page, `${path}?app=admin.app`);
			await page.browser.evaluate(PAINTED);
			assert.equal(await page.browser.evaluate(`${TABS}.length`), 0);
			await at(page, `${path}?app=admin.app`);
		});
	});

	it("names a denied tab Not available in its chip and its close label (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 5: a Link holder's bare row, its tab denied.
		await adminPage("leo", { viewport: DESKTOP }, async (page, world, writes) => {
			const secret = await writes.thing("Private notebook", {
				workspace: world.coding,
				without: { everyone: "all" },
			});
			await writes.tick(world.coding, "link", {
				workspace: world.coding,
				party: { kind: "person", person: world.person.leo },
			});
			await page.open(`/-/t.${world.coding}.${secret}?app=admin.app`);
			await shows(page, "[data-admin-not-available]");
			await page.browser.wait(
				`document.querySelector("[data-pane-tab] [role='tab']")?.textContent === "Not available"`,
			);
			const labels = await page.browser.evaluate<string>(
				`[...document.querySelectorAll("[data-pane-tab] [aria-label]")].map((e) => e.getAttribute("aria-label")).join()`,
			);
			assert.ok(!labels.includes("Private notebook"), labels);
		});
	});

	it("drops a closed tab's name with the tab (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 9: the current map of names, held through a WeakRef, collected.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=admin.app");
			await shows(page, `[data-admin-node='${world.family}']`);
			await page.browser.evaluate(`(() => {
				const set = Map.prototype.set;
				Map.prototype.set = function (key, value) {
					if ((key === "w.${world.family}" && value === "Family") || (key === "w.${world.coding}" && value === "Coding"))
						window.nameMap = new WeakRef(this);
					return set.call(this, key, value);
				};
			})()`);
			await press(page, `[data-admin-node='${world.family}']`);
			await page.browser.wait("window.nameMap?.deref() !== undefined");
			await press(page, `[data-pane-close='w.${world.family}']`);
			await page.browser.wait(`${TABS}.length === 0`);
			await press(page, `[data-admin-node='${world.coding}']`);
			await page.browser.wait(`window.nameMap?.deref()?.get("w.${world.coding}") === "Coding"`);
			await page.browser.call("HeapProfiler.collectGarbage");
			assert.equal(await page.browser.evaluate(`window.nameMap.deref()?.has("w.${world.family}")`), false);
		});
	});

	it("offers no View sheet on a phone with nothing to choose: the Plugins tab at home (phone)", async () => {
		// Astra, ERNDL-1274 round 1, should 3.
		await adminPage("anna", { viewport: PHONE }, async (page) => {
			await page.open("/-/plugins?app=admin.app");
			await shows(page, "[data-admin-plugins]");
			await page.browser.evaluate(PAINTED);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-button]") === null`), true);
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
				// Opus, ERNDL-1274 round 1, should 6: the tab's View | Settings is in the View sheet's "This tab".
				await press(page, "[data-view-button]");
				await shows(page, "[data-view-sheet-tab] [data-admin-face='settings']");
				await press(page, "[data-view-sheet-tab] [data-admin-face='settings']");
				await at(page, `/-/t.${world.pi}.${world.recipes}~settings?app=admin.app`);
			},
			"tab-phone",
		);
	});
});
