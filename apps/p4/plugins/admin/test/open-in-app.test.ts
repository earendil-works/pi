// Super Admin's "Open in app" (ERNDL-1509): a tab whose target an app draws offers Open in {app} in its header (on a
// phone in the View sheet's "This tab"): the target's full page in that app, a push, so Back returns to the tab; a tab
// no app draws offers none (a plain workspace below Pi, which opens with the coding app, offers Open in Coding until
// Pi opens with nothing); a phone's View sheet showing only it closes, its entry with it, once the app goes. A tab
// itself still never applies an app (target §21).

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { address, adminPage, at, PAINTED, press, shows } from "./admin-page.ts";

/** The test app's anchored app, rooted at workspaces of its kind. */
const APP = ids.kind("p4-test-app.app");

/** A user-root plugin's app anchored on plain workspaces (test code), and the same plugin without it. */
const PLAIN_APP = `import { defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { appView, FolderIcon } from "@earendil-works/p4/v1/web";
const plainApp = plugin("plain-app");
const messages = plainApp.messages({ en: { plain: "Plain" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { app: "plain-app.one", title: messages.message("plain"), Icon: FolderIcon, View: () => null, root: { name: "pi.things.plain" } });
});
`;
const NO_APP = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

/**
 * Pi opening with nothing, as its owner may set it in Pi's Settings, once the coding plugin's starter pass set it to
 * the coding app: then no app draws a plain workspace (a case's "no app draws" needs it).
 */
async function piOpensWithNothing(page: OpenedPage, pi: WorkspaceId): Promise<void> {
	await page.server.host.root(async (ctx) => {
		const store = await ctx.get(ThingsStore, {});
		await starterOpensWith(store, pi, ctx);
		await store.setOpensWith({ workspace: pi, opensWith: null }, ctx);
	}, context);
}

/**
 * A case whose wait a broken rule leaves hanging ends here (the mutation check runs the file without the suite's
 * `--test-timeout`), printing the expression it gave up on.
 */
const CASE_MS = 90_000;

describe("Super Admin's Open in app", { skip: BROWSER_SKIP }, () => {
	it(
		"opens a tab's target in the app that draws it, Back returning to the tab; none where no app draws (desktop)",
		{ timeout: CASE_MS },
		async () => {
			await adminPage(
				"anna",
				{ viewport: DESKTOP, plugins: ["test/plugins/test-app"] },
				async (page, world, writes) => {
					const apps = await writes.workspace("Apps", world.pi, APP);
					await page.open("/?app=pi.admin.app");
					await press(page, `[data-admin-node='${apps}']`);
					await shows(page, `[data-admin-open-app='${APP}']`);
					assert.equal(await page.browser.text(`[data-admin-open-app='${APP}']`), "Open in App");
					const tab = await address(page);
					await press(page, `[data-admin-open-app='${APP}']`);
					await at(page, `/w/${world.pi}/${apps}?app=${APP}`);
					await shows(page, `[data-app='${APP}'][data-root='${apps}']`);
					// Back returns to Super Admin with its tabs.
					await page.browser.back();
					await at(page, tab);
					await shows(page, `[data-pane-tab='w.${apps}']`);
					// Family is a plain workspace below Pi, which opens with the coding app (the coding plugin's starter).
					await press(page, `[data-admin-node='${world.family}']`);
					await shows(page, `[data-admin-tab-header='w.${world.family}']`);
					// Its title comes from the same path rows Open in app is picked from: they are there.
					await page.browser.wait(
						`document.querySelector("[data-pane-tab='w.${world.family}'] [role='tab']")?.textContent === "Family"`,
					);
					await shows(page, "[data-admin-open-app='pi.coding.app']");
					assert.equal(await page.browser.text("[data-admin-open-app='pi.coding.app']"), "Open in Coding");
					// Pi opening with nothing: no app draws Family, so its header has its view choices and no app to open in.
					await piOpensWithNothing(page, world.pi);
					await page.browser.wait(`document.querySelector("[data-admin-open-app]") === null`);
				},
			);
		},
	);

	it(
		"offers Open in app in the View sheet's This tab, Back returning to the tab (phone)",
		{ timeout: CASE_MS },
		async () => {
			await adminPage(
				"anna",
				{ viewport: PHONE, plugins: ["test/plugins/test-app"] },
				async (page, world, writes) => {
					const apps = await writes.workspace("Apps", world.pi, APP);
					const tab = `/-/w.${apps}~settings?app=pi.admin.app`;
					await page.open(tab);
					await shows(page, "[data-admin-tab-settings]");
					await press(page, "[data-view-button]");
					const open = `[data-view-sheet-tab] [data-admin-open-app='${APP}']`;
					await shows(page, open);
					// Astra, ERNDL-1509 review, must 3: a 48 px touch target, as the bar's other controls.
					const height = await page.browser.evaluate<number>(
						`document.querySelector(${JSON.stringify(open)}).getBoundingClientRect().height`,
					);
					assert.ok(height >= 48, `Open in App is ${height} px high`);
					await press(page, open);
					await at(page, `/w/${world.pi}/${apps}?app=${APP}`);
					await shows(page, `[data-app='${APP}']`);
					// Back returns to Super Admin with its tab.
					await page.browser.back();
					await at(page, tab);
					await shows(page, `[data-pane-chip='w.${apps}']`);
					await shows(page, "[data-admin-tab-settings]");
				},
			);
		},
	);
	it(
		"closes the View sheet, its entry with it, when its only Open in app goes with the app (phone)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1509 review, must 2: the sheet stayed open and empty, its history entry kept.
			await adminPage("anna", { viewport: PHONE }, async (page, world) => {
				await piOpensWithNothing(page, world.pi);
				const plugin = join(page.server.userRoot, "plain-app.web.tsx");
				await mkdir(page.server.userRoot, { recursive: true });
				await writeFile(plugin, PLAIN_APP);
				await page.server.apply(context);
				await page.open(`/-/w.${world.family}~settings?app=pi.admin.app`);
				await press(page, "[data-view-button]");
				await shows(page, "[data-view-sheet-tab] [data-admin-open-app='plain-app.one']");
				await writeFile(plugin, NO_APP);
				await page.server.apply(context);
				await page.browser.wait(`document.querySelector("[data-view-button]") === null`);
				// No empty View sheet nor its entry left.
				await page.browser.wait(`document.querySelector("[data-view-sheet]") === null && !history.state?.p4sheet`);
			});
		},
	);
	it(
		"cancels a View sheet still opening when its only Open in app goes with the app: it never shows (phone)",
		{ timeout: CASE_MS },
		async () => {
			// The view a View sheet was asked for on is kept while it opens: with nothing left to offer there (the page's
			// address unchanged, so no navigation ends it), the opening is cancelled, never retargeted and shown.
			await adminPage("anna", { viewport: PHONE }, async (page, world) => {
				await piOpensWithNothing(page, world.pi);
				const { browser } = page;
				const plugin = join(page.server.userRoot, "plain-app.web.tsx");
				await mkdir(page.server.userRoot, { recursive: true });
				await writeFile(plugin, PLAIN_APP);
				await page.server.apply(context);
				await page.open(`/-/w.${world.family}~settings?app=pi.admin.app`);
				await shows(page, "[data-view-button]");
				const start = (await browser.history()).index;
				// An open waits to push only behind a close on its way: the places sheet's close, held.
				await press(page, "[data-place]");
				await shows(page, "[data-places-sheet]");
				await browser.settled("[data-sheet-frame]");
				await browser.evaluate(HOLD_TRAVERSALS);
				await press(page, "[data-sheet-close]");
				await browser.wait(`document.querySelector("[data-places-sheet]") === null`);
				await press(page, "[data-view-button]");
				await writeFile(plugin, NO_APP);
				await page.server.apply(context);
				await browser.wait(`document.querySelector("[data-view-button]") === null`);
				// Whether the sheet ever shows from here on: it must not.
				await browser.evaluate(`(() => {
					window.sheetShown = false;
					new MutationObserver(() => {
						if (document.querySelector("[data-view-sheet]") !== null) window.sheetShown = true;
					}).observe(document.body, { childList: true, subtree: true });
				})()`);
				await browser.evaluate(TRACK_TRAVERSALS);
				await browser.evaluate("window.releaseTraversals()");
				await browser.evaluate(TRAVERSALS_SETTLED);
				await browser.evaluate(PAINTED);
				assert.deepEqual(
					[
						await browser.evaluate("window.sheetShown"),
						await browser.evaluate(`document.querySelector("[data-view-sheet]") === null`),
						await browser.evaluate("history.state?.p4sheet === undefined"),
						(await browser.history()).index,
					],
					[false, true, true, start],
					"the View sheet still opening was cancelled, never shown",
				);
			});
		},
	);

	it(
		"offers no Open in app for a thing seen from below its app's root, only where it is linked (desktop)",
		{ timeout: CASE_MS },
		async () => {
			// Mario, 2026-12-04: Pi's built-in key vault seen from a Coding workspace offered Open in Coding.
			await adminPage(
				"anna",
				{ viewport: DESKTOP, plugins: ["test/plugins/test-app"] },
				async (page, world, writes) => {
					await piOpensWithNothing(page, world.pi);
					const apps = await writes.workspace("Apps", world.pi, APP);
					const inside = await writes.thing("Inside", { workspace: apps });
					await page.open(`/-/t.${apps}.${inside}~v.pi.notes.notes?app=pi.admin.app`);
					await shows(page, `[data-admin-open-app='${APP}']`);
					// Recipes is linked in Pi: seen from Apps (from above there) no app draws it.
					await page.open(`/-/t.${apps}.${world.recipes}~v.pi.notes.notes?app=pi.admin.app`);
					await shows(page, "[data-admin-tab-view='pi.notes.notes']");
					await page.browser.wait(
						`document.querySelector("[data-pane-tab='t.${apps}.${world.recipes}'] [role='tab']")?.textContent === "Recipes"`,
					);
					await page.browser.evaluate(PAINTED);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-admin-open-app]") === null`),
						true,
						"a thing linked above the app's root offers no app",
					);
				},
			);
		},
	);

	it(
		"opens an inherited thing in its app at the occurrence the reader is admitted to (phone)",
		{ timeout: CASE_MS },
		async () => {
			// Astra, ERNDL-1274 after-landing review, finding 1: the linked workspace's address said Not available.
			await adminPage(
				"leo",
				{ viewport: PHONE, plugins: ["test/plugins/test-app"] },
				async (page, world, writes) => {
					const root = await writes.workspace("Root", world.pi, APP);
					const child = await writes.workspace("Child", root);
					const thing = await writes.thing("Shared manual", { workspace: root });
					await writes.role({ kind: "person", person: world.person.leo }, "editor", { workspace: child });
					await page.open(`/-/t.${child}.${thing}~v.pi.notes.notes?app=pi.admin.app`);
					await shows(page, "[data-admin-tab-view='pi.notes.notes']");
					await press(page, "[data-view-button]");
					await press(page, `[data-view-sheet-tab] [data-admin-open-app='${APP}']`);
					await at(page, `/w/${world.pi}/${root}/${child}/t/${thing}?app=${APP}`);
					await shows(page, `[data-app='${APP}'][data-root='${root}']`);
					assert.equal(await page.browser.evaluate(`document.querySelector("[data-things-not-available]")`), null);
				},
			);
		},
	);
});
