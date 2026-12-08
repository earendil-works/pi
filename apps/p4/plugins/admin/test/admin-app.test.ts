// Super Admin as a global app (admin-app.tsx): home draws it by its tile's address
// (`/?app=p4.admin.app`), `?app=p4.admin.app` opens it on any path with its `AppProps`,
// the app switcher lists it under Apps (its pick keeping the path), opened on a path it opens the path's nodes and the
// focus's tab with its face written in place, and on a phone it shows one tree level or one tab at a time. It fills the
// page's main area below the bar, in a browser and in an app's titlebar area (ERNDL-1186).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { fills, setTitlebarArea, titlebarAreas } from "../../chrome/test/titlebar-area.ts";
import { adminPage, at, press, shows } from "./admin-page.ts";

describe("Super Admin as a global app", { skip: BROWSER_SKIP }, () => {
	// ERNDL-1186: a height computed from the window's ran past the main area in an app's titlebar area.
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`fills the page's main area below the bar, in a browser and in an app's window (${form})`, async () => {
			await adminPage("anna", { viewport }, async (page) => {
				await page.open("/?app=p4.admin.app");
				await shows(page, `[data-admin-app='${form}']`);
				for (const area of [undefined, ...titlebarAreas(viewport.width)]) {
					await setTitlebarArea(page.browser, area);
					assert.deepEqual(
						await page.browser.evaluate(fills("[data-admin-app]")),
						{ scrolls: 0, gap: 0 },
						`Super Admin fills the main area: ${JSON.stringify(area)}`,
					);
				}
			});
		});
	}

	it("on a phone, a tree level longer than the screen scrolls inside Super Admin, not the page", async () => {
		await adminPage("anna", { viewport: PHONE }, async (page, world, writes) => {
			// Thirty workspaces in Pi make its level longer than a phone's screen.
			let last = world.pi;
			for (let n = 1; n <= 30; n++) last = await writes.workspace(`Extra ${n}`, world.pi);
			await page.open("/?app=p4.admin.app");
			await shows(page, `[data-admin-node='${last}']`);
			assert.deepEqual(await page.browser.evaluate(fills("[data-admin-app]")), { scrolls: 0, gap: 0 });
			const level = `document.querySelector("[data-admin-level]")`;
			assert.ok(await page.browser.evaluate<boolean>(`${level}.scrollHeight > ${level}.clientHeight`));
		});
	});

	// Home is the home app's launcher (things-decisions 217): Super Admin draws at home by its tile's address.
	it("draws at home by its tile's address for the owner: the tree from Pi, a click opening a tab (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open("/?app=p4.admin.app");
				await shows(page, "[data-admin-app='desktop']");
				await shows(page, `[data-admin-node='${world.coding}']`);
				await press(page, `[data-admin-node='${world.coding}']`);
				await shows(page, `[data-admin-tab-settings]`);
				await at(page, `/-/w.${world.coding}~settings?app=p4.admin.app`);
			},
			"home-owner-desktop",
		);
	});

	it("leaves Pi to the view order without ?app= (no Super Admin view on Pi any more) (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/w/${world.pi}`);
			await page.browser.wait(`location.pathname + location.search !== "/w/${world.pi}"`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-admin-app]")`), null);
			assert.doesNotMatch(await page.browser.evaluate<string>("location.search"), /app=p4\.admin\.app/);
		});
	});

	it("falls back to no tab, in place, from a malformed piece (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page) => {
			await page.open("/-/nonsense~x?app=p4.admin.app");
			await at(page, "/?app=p4.admin.app");
			await shows(page, "[data-admin-app='desktop']");
		});
	});

	it("is listed in the app switcher under Apps, its pick keeping the path (desktop, dark)", async () => {
		// Opus, ERNDL-1274 round 1, should 6: the switcher with Super Admin installed; a dark case.
		await adminPage(
			"anna",
			{ viewport: DESKTOP, colorScheme: "dark" },
			async (page, world) => {
				await page.open(`/w/${world.pi}/${world.coding}`);
				await press(page, "[data-switcher]");
				// The entry links to its destination once the switcher knows the page's path (its page hold).
				const entry = "[data-switcher-popup] [data-switcher-app='p4.admin.app']";
				await page.browser.wait(
					`document.querySelector(${JSON.stringify(entry)})?.getAttribute("href")
						?.startsWith("/w/${world.pi}/${world.coding}") === true`,
				);
				await press(page, entry);
				await page.browser.wait(
					`location.pathname.startsWith("/w/${world.pi}/${world.coding}") && location.search === "?pick=p4.admin.app"`,
				);
				await shows(page, "[data-admin-app='desktop']");
			},
			"switcher-dark-desktop",
		);
	});

	it("opened on a path, opens the path's nodes and the focus's tab in place (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open(`/w/${world.pi}/${world.coding}/${world.p3}?app=p4.admin.app`);
				await at(page, `/w/${world.pi}/${world.coding}/${world.p3}/-/w.${world.p3}~settings?app=p4.admin.app`);
				await shows(page, `[data-admin-node='${world.deploy}']`);
				await shows(page, `[data-admin-focused][data-admin-node='${world.p3}']`);
			},
			"path-owner-desktop",
		);
	});

	it("shows Kim, a guest of one session, her way from Pi, the ancestors inert (desktop)", async () => {
		await adminPage(
			"kim",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open(`/w/${world.pi}/${world.coding}/${world.p3}/${world.deploy}?app=p4.admin.app`);
				await shows(page, `[data-admin-node='${world.deploy}']`);
				for (const inert of [world.pi, world.coding, world.p3])
					await shows(page, `[data-admin-inert][data-admin-node='${inert}']`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-admin-node='${world.family}']")`),
					null,
				);
			},
			"guest-desktop",
		);
	});

	it("shows one tree level at a time on a phone, a workspace a level down (phone)", async () => {
		await adminPage(
			"anna",
			{ viewport: PHONE },
			async (page, world) => {
				await page.open("/?app=p4.admin.app");
				await shows(page, "[data-admin-app='phone']");
				await shows(page, `[data-admin-node='${world.coding}']`);
				await press(page, `[data-admin-node='${world.coding}']`);
				await at(page, `/-/w.${world.coding}~tree?app=p4.admin.app`);
				await shows(page, `[data-admin-open-level='${world.coding}']`);
				await press(page, `[data-admin-open-level='${world.coding}']`);
				await shows(page, "[data-admin-tab-settings]");
			},
			"level-owner-phone",
		);
	});
});
