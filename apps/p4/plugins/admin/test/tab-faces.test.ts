// Super Admin's tab faces (admin-tabs.tsx): View | Settings keeps the tab and restores the view's piece, Back renders
// the face before; a face is resolved in place, no Back step (a typed key, View from a copied Settings face, an asked
// view no longer offered, every unfocused tab whose view a live apply removed); a denied tab's title and close label
// say "Not available"; a closed tab's name goes with it; on a phone the tab's View | Settings is the View sheet's "This
// tab", and no View sheet shows with nothing to choose.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, adminRecord, at, PAINTED, press, shows } from "./admin-page.ts";

/**
 * A case whose wait a broken rule leaves hanging ends here (the mutation check runs the file without the suite's
 * `--test-timeout`), printing the expression it gave up on; inside the check's limit with the file's other cases.
 */
const CASE_MS = 90_000;

/** A user-root plugin offering the all-workspace view `wide-probe.wide` (test code), and the same plugin without it. */
const WIDE = `import {
	defineFacet,
	plugin,
	Translations,
} from "@earendil-works/p4/v1";
import {
	workspaceView,
} from "@earendil-works/p4/v1/web";

const wideProbePlugin = plugin("wide-probe");
const messages = wideProbePlugin.messages({ en: { wide: "Wide" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, {
		view: wideProbePlugin.view("wide"),
		title: messages.message("wide"),
		View: () => <p data-wide-probe="" />,
	});
});
`;
const GONE = `import {
	defineFacet,
} from "@earendil-works/p4/v1";
\nexport default defineFacet(() => {});\n`;

/** The open tabs' pane ids, as the pane grid shows them. */
const TABS = `[...document.querySelectorAll("[data-pane-tab]")].map((tab) => tab.dataset.paneTab)`;

describe("Super Admin's tab faces", { skip: BROWSER_SKIP }, () => {
	it("switches View | Settings in the tab, restoring the view, and Back renders the face before (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open("/?app=@earendil-works/p4-admin.app");
				await press(page, `[data-admin-thing='${world.recipes}']`);
				await at(
					page,
					`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await press(page, "[data-admin-face='settings']");
				await at(page, `/-/t.${world.pi}.${world.recipes}~settings?app=@earendil-works/p4-admin.app`);
				await shows(page, "[data-admin-tab-settings]");
				await press(page, "[data-admin-face='view']");
				await at(
					page,
					`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await page.browser.back();
				await at(page, `/-/t.${world.pi}.${world.recipes}~settings?app=@earendil-works/p4-admin.app`);
				await shows(page, "[data-admin-tab-settings]");
				assert.deepEqual(await page.browser.evaluate(TABS), [`t.${world.pi}.${world.recipes}`]);
			},
			"tab-thing-desktop",
		);
	});

	it("resolves a typed key's face in place, with no Back step (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/t.${world.pi}.${world.recipes}?app=@earendil-works/p4-admin.app`);
			await at(
				page,
				`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
			);
			const { urls } = await page.browser.history();
			assert.ok(
				urls.every((url) => !url.endsWith(`/-/t.${world.pi}.${world.recipes}?app=@earendil-works/p4-admin.app`)),
				String(urls),
			);
		});
	});

	it("switches a copied Settings face to View on a fresh grid (desktop)", async () => {
		// Astra, ERNDL-1274 round 1, must 2.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			const base = `/-/t.${world.pi}.${world.recipes}`;
			await page.open(`${base}~settings?app=@earendil-works/p4-admin.app`);
			await shows(page, "[data-admin-tab-settings]");
			await press(page, "[data-admin-face='view']");
			await at(page, `${base}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`);
			await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
		});
	});

	it(
		"replaces an asked view no longer offered with the one shown, in place (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 round 1, must 6; Opus should 1.
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				const base = `/-/t.${world.pi}.${world.recipes}`;
				await page.open(`${base}~v.uninstalled.old?app=@earendil-works/p4-admin.app`);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				await at(page, `${base}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`);
				const { urls } = await page.browser.history();
				assert.ok(
					urls.every((url) => !url.includes("uninstalled.old")),
					urls.join("\n"),
				);
			});
		},
	);

	it(
		"corrects every unfocused tab whose view went away in a live apply, and their addresses (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 round 1 recheck, must 8: two unfocused tabs on a view a live apply removes.
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				const plugin = join(page.server.userRoot, "wide.web.tsx");
				await mkdir(page.server.userRoot, { recursive: true });
				await writeFile(plugin, WIDE);
				await page.server.apply(context);
				await page.open("/?app=@earendil-works/p4-admin.app");
				for (const id of [world.family, world.coding]) {
					// An all-workspace view comes before Settings in the order: the tab opens on it.
					await press(page, `[data-admin-node='${id}']`);
					await at(page, `/-/w.${id}~v.wide-probe.wide?app=@earendil-works/p4-admin.app`);
				}
				await press(page, "[data-admin-plugins-node]");
				await shows(page, "[data-admin-plugins]");
				const record = JSON.stringify(adminRecord(world.person.anna));
				const states = `Object.entries(JSON.parse(localStorage.getItem(${record})).grid.tabs)
				.filter(([key]) => key.startsWith("w."))
				.map(([, state]) => state.settings)`;
				await writeFile(plugin, GONE);
				await page.server.apply(context);
				await page.browser.wait(`(${states}).every((settings) => settings)`);
				await press(page, `[data-admin-node='${world.family}']`);
				await shows(page, "[data-admin-tab-settings]");
				await at(page, `/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`);
			});
		},
	);

	it("names a denied tab Not available in its chip and its close label (desktop)", { timeout: CASE_MS }, async () => {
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
			await page.open(`/-/t.${world.coding}.${secret}?app=@earendil-works/p4-admin.app`);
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
			await page.open("/?app=@earendil-works/p4-admin.app");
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
			await page.open("/-/plugins?app=@earendil-works/p4-admin.app");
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
				await page.open(
					`/-/t.${world.pi}.${world.recipes}~v.@earendil-works:p4-notes.notes?app=@earendil-works/p4-admin.app`,
				);
				await shows(page, `[data-pane-chip='t.${world.pi}.${world.recipes}']`);
				await shows(page, "[data-admin-tab-view='@earendil-works/p4-notes.notes']");
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-pane-chips] [data-admin-tab-header]")`),
					null,
				);
				// Opus, ERNDL-1274 round 1, should 6: the tab's View | Settings is in the View sheet's "This tab".
				await press(page, "[data-view-button]");
				await shows(page, "[data-view-sheet-tab] [data-admin-face='settings']");
				await press(page, "[data-view-sheet-tab] [data-admin-face='settings']");
				await at(page, `/-/t.${world.pi}.${world.recipes}~settings?app=@earendil-works/p4-admin.app`);
			},
			"tab-phone",
		);
	});
});
