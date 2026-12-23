// The corner button (`corner-button.tsx`) in a browser: over a whole-page view, the viewport widening with the apps
// sheet open takes the sheet and its history entry with it; no view's own layers cover it (its menu and sheet, a
// workspace's and a thing's whole-page view, the secondary button, its apps' order and a pick keeping the path:
// `corner-button.component.test.tsx`, ERNDL-1768). Its menu's app entries are links to their destinations, a pick
// going there on the page, a Ctrl or middle click on one the browser's; the coding app, a built-in app, opens at the
// current place with its rail rooted at Pi, in a world that has it (the apps sheet's links: `page-sheets*.test.ts*`).
// Its "Your settings" opens the person's own modal route over the view, where a failed Sign out shows under it (at the
// side navigation's foot on a wide viewport, below the sections' rows on a phone), the page staying signed in; a
// second click signs out. In an app (ERNDL-1209) it keeps to the titlebar area's top and end,
// at both widths. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (signing out after a failure)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { setTitlebarArea, titlebarAreas, token } from "../../../test/titlebar-area.ts";
import { eventually } from "../../../test/until.ts";
import {
	at,
	chromePage,
	clickElsewhere,
	failSignOut,
	openPages,
	pathTo,
	restoreSignOut,
	SIGN_OUT_FAILED,
} from "./chrome-page.ts";

/** The open corner menu's app entries, in order. */
const ENTRIES = `[...document.querySelectorAll("[data-corner-popup] [data-switcher-app]")].map((e) => e.dataset.switcherApp).join(" ")`;

/** A second plugin's app, listed after the test app's three. */
const LAUNCHER = { plugins: ["test/plugins/test-home"] };

/** Every app of the test world, in plugin order. */
const EVERY = "roam-test-app.global roam-test-app.app roam-test-app.nested roam-test-home.launcher";

describe("the corner button", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const size = viewport.phone ? "phone" : "desktop";
		it(`keeps to an app's titlebar area, its top and end (${size}; ERNDL-1209)`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					await page.open(`/w/${pi}/${A}?view=roam-test-app.whole`);
					await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
					const inset = await token(browser, "--semantic-dimension-space-padding-medium");
					for (const area of [undefined, ...titlebarAreas(viewport.width)]) {
						await setTitlebarArea(browser, area);
						const corner = await browser.box("[data-corner-button]");
						const { x, y, width } = area ?? { x: 0, y: 0, width: viewport.width };
						assert.deepEqual(
							[corner.y, corner.x + corner.width],
							[y + inset, x + width - inset],
							`area ${JSON.stringify(area)}`,
						);
					}
				},
				{ viewport },
			);
		});
	}

	it("leaves a Ctrl+click or a middle click on an app entry to the browser: another tab, this screen unmoved", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const start = pathTo([pi, A, C], "?view=roam-test-app.whole");
				await page.open(start);
				for (const how of ["new-tab", "middle"] as const) {
					const before = { pages: await openPages(page), urls: (await page.browser.history()).urls };
					await page.browser.click("[data-corner-button]");
					await page.browser.settled("[data-corner-popup]");
					await clickElsewhere(page, `[data-corner-popup] [data-switcher-app="roam-test-home.launcher"]`, how);
					await eventually(
						() => openPages(page),
						(pages) => pages === before.pages + 1,
					).catch(() => {
						throw new Error(`a ${how} click opened no other tab`);
					});
					assert.equal(await page.browser.evaluate("location.pathname + location.search"), start, how);
					assert.deepEqual((await page.browser.history()).urls, before.urls, how);
					await page.browser.escape();
					await page.browser.wait(`document.querySelector("[data-corner-popup]") === null`);
				}
			},
			LAUNCHER,
		);
	});

	// Astra, round 2, should 2: the desktop's entries weren't links, so their addresses couldn't be copied.
	it("makes every app entry a link to its destination, a pick going there on the page", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?view=roam-test-app.whole"));
				await page.browser.click("[data-corner-button]");
				await page.browser.wait(`${ENTRIES} === ${JSON.stringify(EVERY)}`);
				const href = (selector: string) =>
					page.browser.evaluate(
						`document.querySelector('[data-corner-popup] ${selector}')?.closest("a")?.getAttribute("href")`,
					);
				// Every entry shows C in its app: C's arrival address with `?app=`, replaced by the full one on arrival.
				for (const app of EVERY.split(" "))
					assert.equal(await href(`[data-switcher-app="${app}"]`), `/at/w/${C}?app=${app}`, app);
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-corner-popup] [data-switcher-app="roam-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?app=roam-test-home.launcher"));
				assert.equal((await page.browser.history()).urls.length, before + 1, "one entry, no reload");
				await page.browser.wait(`document.querySelector("[data-corner-popup]") === null`);
			},
			LAUNCHER,
		);
	});

	it("opens the coding app, a global app, at the current place, its rail rooted at Pi", async () => {
		// The coding app kept (Home left out): the owner on Pi with the test app's whole-page view.
		const page = await openPage(
			{ plugins: ["test/plugins/test-app"], leaveOut: ["home", "onboarding"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const { pi } = await thingsStore(page.server.host, context);
			await page.open(pathTo([pi], "?view=roam-test-app.whole"));
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			await page.browser.click("[data-corner-button]");
			const coding = `[data-corner-popup] [data-switcher-app="pi.coding.app"]`;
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

	// Astra, ERNDL-1271 round 1, must 2: the desktop corner never showed its action's error.
	for (const viewport of [DESKTOP, PHONE])
		it(`opens the person's own modal route, where a failed Sign out shows under it and a second click signs out (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					await page.open(`/w/${pi}/${A}?view=roam-test-app.whole`);
					await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
					await failSignOut(page, viewport.phone ? 500 : "network");
					await page.browser.click("[data-corner-button]");
					await page.browser.click(
						`${viewport.phone ? "[data-apps-sheet]" : "[data-corner-popup]"} [data-account-me]`,
					);
					await page.browser.click("[data-me] [data-me-sign-out]");
					await page.browser.wait(
						`document.querySelector("[data-me] [data-error-line]")?.textContent === ${JSON.stringify(SIGN_OUT_FAILED)}`,
					);
					assert.equal(
						await page.browser.evaluate(`document.querySelector(".pi-roam-signed-out") === null`),
						true,
					);
					await restoreSignOut(page);
					await page.browser.click("[data-me] [data-me-sign-out]");
					await page.browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
				},
				{ viewport },
			);
		});

	// Astra, ERNDL-1271 round 1, should 6: the sheet stayed open unseen on a desktop, and showed again on a phone.
	it("closes the apps sheet and its history entry when the viewport widens", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await page.open(`/w/${pi}/${A}?view=roam-test-app.whole`);
				await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				const before = (await page.browser.history()).index;
				await page.browser.click("[data-corner-button]");
				await page.browser.wait(`document.querySelector("[data-apps-sheet]") !== null`);
				await page.browser.size(DESKTOP);
				await page.browser.wait(`document.querySelector('[data-corner-button="desktop"]') !== null`);
				await page.browser.wait(`history.state?.roamSheet === undefined`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-apps-sheet]") === null`), true);
				assert.equal((await page.browser.history()).index, before);
				// The phone's corner renders its sheet with it when the sheet is open: once it is back, none is.
				await page.browser.size(PHONE);
				await page.browser.wait(`document.querySelector('[data-corner-button="phone"]') !== null`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-apps-sheet]") === null`), true);
				assert.equal((await page.browser.history()).index, before);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 3: a view's fixed toolbar at z-index 2 covered the corner (here the highest).
	it("stays above whatever a whole-page view layers, a fixed toolbar with a z-index of its own", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(`/w/${pi}/${A}?view=roam-test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
			const hit = await page.browser.evaluate(`(() => {
				const toolbar = document.createElement("header");
				toolbar.style.cssText = "position: fixed; inset: 0 0 auto; height: 64px; z-index: 2147483647";
				document.querySelector("[data-whole]").append(toolbar);
				const corner = document.querySelector("[data-corner-button]");
				const box = corner.getBoundingClientRect();
				return corner.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
			})()`);
			assert.equal(hit, true);
		});
	});
});
