// The app switcher (`app-switcher.tsx`, `switcher.ts`) in a browser: π, a link Home, then the trigger naming the app
// drawing the page, its menu every listed app in plugin order, named by its title, the drawing one marked current, the
// same on a desktop and a phone; a pick keeps the path with `?pick=` (the coding app, a built-in app, opening at the
// current place with its rail rooted at Pi, in a world that has it), also where the place opens with another app (the
// explicit choice), the place's own app with `?app=`, and at home goes to home with `?pick=`; every entry a link, a
// Ctrl or middle click on it the browser's; the trigger names the app drawing the page by its title, "Apps" where the
// page is denied; everything it reads is a page-wide hold: one hold of Pi for the page across navigations, none on
// opening. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { at, chromePage, clickElsewhere, openPages, pathTo } from "./chrome-page.ts";

/** The open switcher's app entries, in order. */
const ENTRIES = `[...document.querySelectorAll("[data-switcher-popup] [data-switcher-app]")].map((e) => e.dataset.switcherApp).join(" ")`;

/** A second plugin's app, listed after the test app's three. */
const LAUNCHER = { plugins: ["test/plugins/test-home"] };

/** Every app of the test world, in plugin order. */
const EVERY = "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher";

/** The trigger's text. */
const TRIGGER = `document.querySelector("[data-switcher]")?.textContent`;

/** Opens the switcher and waits until its entries are `expected`. */
async function entries(page: OpenedPage, expected: string): Promise<void> {
	await page.browser.click("[data-switcher]");
	await page.browser.wait(`${ENTRIES} === ${JSON.stringify(expected)}`);
}

/** The open switcher's entry marked current (the app drawing the page). */
const CURRENT = `document.querySelector('[data-switcher-popup] [data-switcher-app][aria-current="page"]')?.dataset.switcherApp ?? null`;

describe("the app switcher", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`lists every app in plugin order, named by its title, the drawing one current (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C }, writes) => {
					// Named apart from the apps' titles: the trigger names the app drawing, not its place.
					await writes.rename(A, "Team");
					await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
					await page.browser.wait(`document.querySelector('[data-app="p4-test-app.app"]') !== null`);
					await page.browser.wait(`${TRIGGER} === "App"`);
					await entries(page, EVERY);
					assert.equal(
						await page.browser.evaluate(
							`[...document.querySelectorAll("[data-switcher-popup] [data-switcher-app]")].map((e) => e.textContent).join(",")`,
						),
						"Global,App,Nested,Launcher",
					);
					assert.equal(await page.browser.evaluate(CURRENT), "p4-test-app.app");
				},
				{ ...LAUNCHER, viewport },
			);
		});
	}

	it("at home lists every app, home's the current one, a pick going home with ?pick=", async () => {
		await chromePage(
			"kim",
			async (page) => {
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				await entries(page, EVERY);
				assert.equal(await page.browser.evaluate(CURRENT), "p4-test-app.global");
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`);
				await at(page, "/?pick=p4-test-app.app");
			},
			LAUNCHER,
		);
	});

	it("leaves a Ctrl+click or a middle click on an entry to the browser: another tab, this screen unmoved", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const start = pathTo([pi, A, C], "?app=p4-test-app.app");
				await page.open(start);
				for (const how of ["new-tab", "middle"] as const) {
					const before = { pages: await openPages(page), urls: (await page.browser.history()).urls };
					await page.browser.click("[data-switcher]");
					await page.browser.settled("[data-switcher-popup]");
					await clickElsewhere(page, `[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`, how);
					await eventually(
						() => openPages(page),
						(pages) => pages === before.pages + 1,
					).catch(() => {
						throw new Error(`a ${how} click opened no other tab`);
					});
					assert.equal(await page.browser.evaluate("location.pathname + location.search"), start, how);
					assert.deepEqual((await page.browser.history()).urls, before.urls, how);
					await page.browser.escape();
					await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
				}
			},
			LAUNCHER,
		);
	});

	// Astra, round 2, should 2: the desktop's entries weren't links, so their addresses couldn't be copied.
	it("makes every entry a link to its destination, a pick going there on the page", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await entries(page, EVERY);
				const href = (selector: string) =>
					page.browser.evaluate(
						`document.querySelector('[data-switcher-popup] ${selector}')?.closest("a")?.getAttribute("href")`,
					);
				// A opens with the test app: its entry names it with `?app=`, every other app is picked.
				for (const app of EVERY.split(" ")) {
					const choice = app === "p4-test-app.app" ? "app" : "pick";
					assert.equal(await href(`[data-switcher-app="${app}"]`), pathTo([pi, A, C], `?${choice}=${app}`), app);
				}
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-switcher-pi]").getAttribute("href")`),
					"/",
					"π is Home",
				);
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?pick=p4-test-home.launcher"));
				assert.equal((await page.browser.history()).urls.length, before + 1, "one entry, no reload");
				await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
			},
			LAUNCHER,
		);
	});

	it("keeps the path for a pick, also where the place opens with another app, π goes home; Pi held once, nothing on opening", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await recordFrames(page);
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(`${TRIGGER} === "App"`);
				const held = (await sentHolds(page)).length;
				await entries(page, EVERY);
				assert.equal((await sentHolds(page)).length, held, "opening the switcher holds nothing");
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?pick=p4-test-home.launcher"));
				await page.browser.wait(`${TRIGGER} === "Launcher"`);
				// The nested app at C, which A opens with the test app: the switcher's pick is the explicit choice.
				await page.browser.click("[data-switcher]");
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.nested"]`);
				await at(page, pathTo([pi, A, C], "?pick=p4-test-app.nested"));
				await page.browser.wait(`document.querySelector('[data-app="p4-test-app.nested"]')?.dataset.root === ""`);
				await page.browser.wait(`${TRIGGER} === "Nested"`);
				await page.browser.click("[data-switcher-pi]");
				await at(page, "/?app=p4-test-app.global");
				// Pi held as `useWorkspace()` does (`""`), once for the page.
				const pis = (await sentHolds(page)).filter(
					({ contract, params }) => contract === "p4.things.workspace" && JSON.parse(params).workspace === "",
				);
				assert.equal(pis.length, 1);
			},
			LAUNCHER,
		);
	});

	it("opens the coding app, a global app, at the current place, its rail rooted at Pi", async () => {
		// The coding app kept (Home left out): the owner on Pi with the launcher.
		const page = await openPage(
			{ plugins: ["test/plugins/test-home"], leaveOut: ["home"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const pi = await page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(ThingsStore, {})).workspaces.children.page({ parent: NO_PARENT }, 1, ctx))
						.items[0]!.workspace,
				context,
			);
			await page.open(pathTo([pi], "?app=p4-test-home.launcher"));
			await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
			await page.browser.click("[data-switcher]");
			const coding = `[data-switcher-popup] [data-switcher-app="p4.coding.app"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(coding)}) !== null`);
			await page.browser.click(coding);
			await at(page, pathTo([pi], "?app=p4.coding.app"));
			await page.browser.wait(`document.querySelector("[data-coding-rail='${pi}']") !== null`);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	// Opus, ERNDL-1271 round 1, N5: the trigger said Home on a workspace's page until its place was known.
	it("says Apps, not Home, on a page whose place is denied", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(pathTo([pi, A], "/p/nobody"));
			await page.browser.wait(`${TRIGGER} === "Apps"`);
		});
	});
});
