// The desktop's bar (`top-bar.tsx`) in a browser: the wordmark, the switcher, at home no breadcrumb and no View menu;
// the connection and the account's name; one row whatever the names' length (a long one truncates, the page never
// scrolls sideways); a long account name beside long or short crumbs leaves the navigation its share: every crumb,
// the switcher and the View menu visible and clickable, at 768 and 1280 px. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import {
	child,
	chromePage,
	ERROR_TEXT,
	failSignOut,
	locate,
	restoreSignOut,
	SIGN_OUT_REFUSED,
	sits,
} from "./chrome-page.ts";

describe("the desktop's bar", { skip: BROWSER_SKIP }, () => {
	it("at home: the wordmark, the switcher on Home, no breadcrumb, no View menu, the account's name", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Home"`);
			assert.ok((await page.browser.text("[data-top-bar]")).startsWith("Pi"));
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-crumbs], [data-view-menu]") === null`),
				true,
			);
			await page.browser.wait(`document.querySelector("[data-account-menu]")?.textContent === "anna"`);
			await page.browser.wait(`document.querySelector("[data-connection]")?.textContent === "Connected"`);
		});
	});

	// Found with Astra's round-1 must 5 (the phone's): the same name widened the desktop's bar too.
	it("keeps one row with a long name, the page never scrolling sideways", async () => {
		await chromePage("anna", async (page, { A }) => {
			const name = "Work".repeat(46);
			await locate(page, A, {}, sits([child(A, name, "test-app.app")]));
			await page.open(`/w/${A}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === ${JSON.stringify(name)}`);
			const sizes = await page.browser.evaluate<{
				switcherEnd: number;
				crumbsStart: number;
				accountEnd: number;
				width: number;
				scrollWidth: number;
			}>(`(() => {
				const box = (selector) => document.querySelector(selector).getBoundingClientRect();
				const page = document.documentElement;
				return {
					switcherEnd: box("[data-switcher]").right,
					crumbsStart: box("[data-crumbs]").left,
					accountEnd: box("[data-account-menu]").right,
					width: page.clientWidth,
					scrollWidth: page.scrollWidth,
				};
			})()`);
			assert.ok(sizes.switcherEnd <= sizes.crumbsStart, JSON.stringify(sizes));
			assert.ok(sizes.accountEnd <= sizes.width, JSON.stringify(sizes));
			assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
		});
	});

	// Astra, ERNDL-1271 round 3, must: a long account name took 1188 of 1280 px, every crumb at 0 px.
	for (const width of [768, 1280]) {
		for (const crumbs of ["long", "short"] as const) {
			it(`leaves the navigation its share beside a long account name (${crumbs} crumbs, ${width} px)`, async () => {
				await chromePage(
					"anna",
					async (page, { A, N, M }) => {
						const name = (word: string) =>
							crumbs === "long" ? word.repeat(Math.ceil(151 / word.length)).slice(0, 151) : word;
						await locate(
							page,
							M,
							{},
							sits([
								child(A, name("App"), "test-app.app"),
								child(N, name("Nested"), "test-app.nested"),
								child(M, name("Inner"), "test-app.child"),
							]),
						);
						await page.open(`/w/${M}?view=test-app.wide`);
						await page.browser.wait(`document.querySelectorAll("[data-crumbs] [data-crumb]").length === 3`);
						await page.browser.wait(`document.querySelector("[data-view-menu]") !== null`);
						const parts = await page.browser.evaluate<Record<string, number>>(`(() => {
							const nav = document.querySelector("[data-crumbs]").getBoundingClientRect();
							const shown = (element, within) => {
								const box = element.getBoundingClientRect();
								const left = Math.max(box.left, within?.left ?? 0);
								const right = Math.min(box.right, within?.right ?? innerWidth);
								const hit = element.contains(document.elementFromPoint((left + right) / 2, box.top + box.height / 2));
								return right - left > 0 && hit ? right - left : 0;
							};
							const crumbs = [...document.querySelectorAll("[data-crumbs] [data-crumb]")].map((crumb) => shown(crumb, nav));
							return {
								crumb0: crumbs[0], crumb1: crumbs[1], crumb2: crumbs[2],
								switcher: shown(document.querySelector("[data-switcher]")),
								view: shown(document.querySelector("[data-view-menu]")),
								account: shown(document.querySelector("[data-account-menu]")),
								overflow: document.documentElement.scrollWidth - innerWidth,
								cap: (() => {
									const probe = document.createElement("div");
									probe.style.inlineSize = "var(--semantic-dimension-size-sidebar)";
									document.body.append(probe);
									const width = probe.getBoundingClientRect().width;
									probe.remove();
									return width;
								})(),
							};
						})()`);
						for (const part of ["crumb0", "crumb1", "crumb2", "switcher", "view", "account"]) {
							assert.ok(parts[part]! > 0, `${part}: ${JSON.stringify(parts)}`);
						}
						assert.equal(parts.overflow, 0, JSON.stringify(parts));
						// The account's name is capped by the sidebar's width (the token), whatever room is left.
						assert.ok(parts.account! <= parts.cap!, JSON.stringify(parts));
						assert.equal(
							await page.browser.evaluate(`document.querySelector("[data-account-menu]").textContent.length`),
							115,
						);
						await page.browser.click(`[data-crumbs] [data-crumb="${N}"]`);
						await page.browser.wait(`location.pathname === "/w/${N}"`);
					},
					{ viewport: { ...DESKTOP, width }, name: "W".repeat(115) },
				);
			});
		}
	}

	it("keeps the navigation, the statuses whole and the account reachable beside a failure line and a long name (768 px)", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await page.open(`/w/${A}?view=test-app.wide`);
				await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
				const connection = await page.browser.evaluate<number>(
					`document.querySelector("[data-connection]").getBoundingClientRect().width`,
				);
				await failSignOut(page, 403);
				await page.browser.click("[data-account-menu]");
				await page.browser.click("[data-account-popup] [data-account-sign-out]");
				await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_REFUSED)}`);
				const sizes = await page.browser.evaluate<Record<string, number>>(`(() => {
					const width = (selector) => document.querySelector(selector).getBoundingClientRect().width;
					const bar = width("[data-top-bar]");
					return {
						actions: document.querySelector("[data-top-bar] > :last-child").getBoundingClientRect().width / bar,
						connection: width("[data-connection]"),
						account: width("[data-account-menu]"),
						overflow: document.documentElement.scrollWidth - innerWidth,
					};
				})()`);
				// The actions take at most half the bar: the navigation keeps the other half.
				assert.ok(sizes.actions! <= 0.5, JSON.stringify(sizes));
				assert.equal(sizes.connection, connection, JSON.stringify(sizes));
				assert.ok(sizes.account! > 0 && sizes.overflow === 0, JSON.stringify(sizes));
				await restoreSignOut(page);
				await page.browser.click("[data-account-menu]");
				await page.browser.wait(`document.querySelector("[data-account-popup] [data-account-sign-out]") !== null`);
			},
			{ viewport: { ...DESKTOP, width: 768 }, name: "W".repeat(115) },
		);
	});
});
