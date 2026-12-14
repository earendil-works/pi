// The app switcher (`app-switcher.tsx`, `switcher.ts`) in a browser: every entry a link, a pick going there on the
// page, a Ctrl or middle click on it the browser's; the coding app, a built-in app, opening at the current place with
// its rail rooted at Pi, in a world that has it. Its menu's order, names and current entry, a pick keeping the path,
// home's, Pi held once and "Apps" where the page is denied are `workspace-switcher.stand-ins.test.tsx`'s (ERNDL-1768). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, owner, thingsStore } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { at, chromePage, clickElsewhere, openPages, pathTo } from "./chrome-page.ts";

/** The open switcher's app entries, in order. */
const ENTRIES = `[...document.querySelectorAll("[data-switcher-popup] [data-switcher-app]")].map((e) => e.dataset.switcherApp).join(" ")`;

/** A second plugin's app, listed after the test app's three. */
const LAUNCHER = { plugins: ["test/plugins/test-home"] };

/** Every app of the test world, in plugin order. */
const EVERY = "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher";

/** Opens the switcher and waits until its entries are `expected`. */
async function entries(page: OpenedPage, expected: string): Promise<void> {
	await page.browser.click("[data-switcher]");
	await page.browser.wait(`${ENTRIES} === ${JSON.stringify(expected)}`);
}

describe("the app switcher", { skip: BROWSER_SKIP }, () => {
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
				// Every entry shows C in its app: C's arrival address with `?app=`, replaced by the full one on arrival.
				for (const app of EVERY.split(" "))
					assert.equal(await href(`[data-switcher-app="${app}"]`), `/at/w/${C}?app=${app}`, app);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-switcher-pi]").getAttribute("href")`),
					"/",
					"π is Home",
				);
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-home.launcher"));
				assert.equal((await page.browser.history()).urls.length, before + 1, "one entry, no reload");
				await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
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
			const { pi } = await thingsStore(page.server.host, context);
			await page.open(pathTo([pi], "?app=p4-test-home.launcher"));
			await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
			await page.browser.click("[data-switcher]");
			const coding = `[data-switcher-popup] [data-switcher-app="pi.coding.app"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(coding)}) !== null`);
			await page.browser.click(coding);
			await at(page, pathTo([pi], "?app=pi.coding.app"));
			await page.browser.wait(`document.querySelector("[data-coding-rail='${pi}']") !== null`);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
