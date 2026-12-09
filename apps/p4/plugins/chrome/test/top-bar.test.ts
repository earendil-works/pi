// The desktop's bar (`top-bar.tsx`) in a browser: the app switcher first (π Home, then at home home's app), the
// connection and the account's name, nothing naming where the page is (that is the main area's); one row whatever the
// names' length (a long workspace name only in the page's title row, truncated; the page never scrolls sideways); a
// long account name, capped by the sidebar's width, leaves π and the switcher their share, each visible and clickable,
// at 768 and 1280 px; the actions (the connection, the account) end at the bar's own end, on `/me` and on a workspace.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

/** Each part's visible, clickable width in the bar (0: hidden or covered), and how far the page overflows sideways. */
const SHOWN = `(() => {
	const shown = (element) => {
		if (element === null) return 0;
		const box = element.getBoundingClientRect();
		const left = Math.max(box.left, 0);
		const right = Math.min(box.right, innerWidth);
		const hit = element.contains(document.elementFromPoint((left + right) / 2, box.top + box.height / 2));
		return right - left > 0 && hit ? right - left : 0;
	};
	return {
		pi: shown(document.querySelector("[data-top-bar] [data-switcher-pi]")),
		switcher: shown(document.querySelector("[data-top-bar] [data-switcher]")),
		account: shown(document.querySelector("[data-top-bar] [data-account-menu]")),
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
})()`;

describe("the desktop's bar", { skip: BROWSER_SKIP }, () => {
	it("at home: π, the switcher on home's app, nothing naming where the page is, the account's name", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Global"`);
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-top-bar] a, [data-top-bar] button")?.hasAttribute("data-switcher-pi")`,
				),
				true,
				"π comes first",
			);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-target-title]") === null`), true);
			await page.browser.wait(`document.querySelector("[data-account-menu]")?.textContent === "anna"`);
			await page.browser.wait(`document.querySelector("[data-connection]")?.textContent === "Connected"`);
		});
	});

	// Found with Astra's round-1 must 5 (the phone's): the same name widened the desktop's bar too.
	it("keeps one row with a long name, the page never scrolling sideways", async () => {
		await chromePage("anna", async (page, { pi, A }, writes) => {
			const name = "Work".repeat(46);
			await writes.rename(A, name);
			await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
			await page.browser.wait(
				`document.querySelector("[data-target-title]")?.textContent.includes(${JSON.stringify(name)})`,
			);
			const sizes = await page.browser.evaluate<{
				bar: number;
				row: number;
				titleEnd: number;
				width: number;
				scrollWidth: number;
			}>(`(() => {
				const box = (selector) => document.querySelector(selector).getBoundingClientRect();
				const page = document.documentElement;
				return {
					bar: box("[data-top-bar]").height,
					row: box("[data-top-bar] [data-account-menu]").height,
					titleEnd: box("[data-target-title]").right,
					width: page.clientWidth,
					scrollWidth: page.scrollWidth,
				};
			})()`);
			assert.equal(await page.browser.text("[data-switcher]"), "Apps", "the bar names no workspace");
			assert.ok(sizes.row <= sizes.bar, JSON.stringify(sizes));
			assert.ok(sizes.titleEnd <= sizes.width, JSON.stringify(sizes));
			assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
		});
	});

	// Astra, ERNDL-1271 round 3, must: a long account name took 1188 of 1280 px, the navigation at 0 px.
	for (const width of [768, 1280]) {
		it(`leaves π and the switcher their share beside a long account name (${width} px)`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					await page.open(`/w/${pi}/${A}?app=p4-test-app.app`);
					await page.browser.wait(`document.querySelector("[data-top-bar] [data-account-menu]") !== null`);
					await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent !== "Apps"`);
					const parts = await page.browser.evaluate<Record<string, number>>(SHOWN);
					for (const part of ["pi", "switcher", "account"]) {
						assert.ok(parts[part]! > 0, `${part}: ${JSON.stringify(parts)}`);
					}
					assert.equal(parts.overflow, 0, JSON.stringify(parts));
					// The account's name is capped by the sidebar's width (the token), whatever room is left.
					assert.ok(parts.account! <= parts.cap!, JSON.stringify(parts));
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-account-menu]").textContent.length`),
						115,
					);
					await page.browser.click("[data-switcher]");
					await page.browser.wait(`document.querySelector("[data-switcher-popup]") !== null`);
				},
				{ viewport: { ...DESKTOP, width }, name: "W".repeat(115) },
			);
		});
	}

	// Main session, ERNDL-1271 polish: the actions' cap bounds their width; it never moves them off the bar's end.
	for (const width of [768, 1280]) {
		it(`ends the actions at the bar's end (${width} px)`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					for (const path of ["/me", `/w/${pi}/${A}?app=p4-test-app.app`]) {
						await page.open(path);
						await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
						const gap = await page.browser.evaluate<number>(`(() => {
							const bar = document.querySelector("[data-top-bar]");
							const end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingInlineEnd);
							return Math.round(end - document.querySelector("[data-account-menu]").getBoundingClientRect().right);
						})()`);
						assert.equal(gap, 0, path);
					}
				},
				{ viewport: { ...DESKTOP, width } },
			);
		});
	}
});
