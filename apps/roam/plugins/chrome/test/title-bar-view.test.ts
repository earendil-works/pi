// The desktop's bar (`title-bar-view.tsx`) in a browser: a long account name, capped by the sidebar's width, leaves the
// screen's items their share, each visible and clickable, the page never scrolling sideways, at 768 and 1280 px; the
// end items (the account) end at the bar's own end, on a page no app draws (a place's Settings face) and in an app.
// What the bar holds (the account, no switcher, no command menu's button, no connection icon while connected) is
// `title-bar-view.component.test.tsx`'s (ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { TestFilledApp } from "../../../test/plugins/test-app/contract.ts";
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
		first: shown(document.querySelector("[data-top-bar] [data-filled-bar]")),
		item: shown(document.querySelector("[data-top-bar] [data-filled-action]")),
		account: shown(document.querySelector("[data-top-bar] [data-account]")),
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
	// Astra, ERNDL-1271 round 3, must: a long account name took 1188 of 1280 px, the navigation at 0 px.
	for (const width of [768, 1280]) {
		it(`leaves a screen's items their share beside a long account name (${width} px)`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					await page.open(`/?app=${TestFilledApp}`);
					await page.browser.wait(`document.querySelector("[data-top-bar] [data-account]") !== null`);
					await page.browser.wait(`document.querySelector("[data-top-bar] [data-filled-action]") !== null`);
					const parts = await page.browser.evaluate<Record<string, number>>(SHOWN);
					for (const part of ["first", "item", "account"]) {
						assert.ok(parts[part]! > 0, `${part}: ${JSON.stringify(parts)}`);
					}
					assert.equal(parts.overflow, 0, JSON.stringify(parts));
					// The account's name is capped by the sidebar's width (the token), whatever room is left.
					assert.ok(parts.account! <= parts.cap!, JSON.stringify(parts));
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-account]").textContent.length`),
						115,
					);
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
					for (const path of [`/w/${pi}/${A}/settings`, `/w/${pi}/${A}?app=roam-test-app.app`]) {
						await page.open(path);
						await page.browser.wait(`document.querySelector("[data-account]") !== null`);
						const gap = await page.browser.evaluate<number>(`(() => {
							const bar = document.querySelector("[data-top-bar]");
							const end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingInlineEnd);
							return Math.round(end - document.querySelector("[data-account]").getBoundingClientRect().right);
						})()`);
						assert.equal(gap, 0, path);
					}
				},
				{ viewport: { ...DESKTOP, width } },
			);
		});
	}
});
