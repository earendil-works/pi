// The frame (`frame.tsx`) in a browser: the page host asked once, the bar around the main area, the view keeping its
// place, inset as the bar is (a whole-page view to the window's edges), at both widths; `/me` and an unknown path the
// chrome's own; home without a home view says there is nothing yet, its address as it is; the things plugin's page
// hold of the install's default home view is held from the page's start, whatever the address. (The page's
// holds across navigations: `workspace-switcher.test.ts`, `hold-boundary.test.ts`.) Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { at, chromePage } from "./chrome-page.ts";

describe("the frame", { skip: BROWSER_SKIP }, () => {
	it("shows the bar around the page's view", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
			await page.browser.wait(`document.querySelector("[data-child-pane]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "target");
		});
	});

	it("draws /me and an unknown path itself", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/me");
			await page.browser.wait(`document.querySelector("[data-me]") !== null`);
			await page.open("/me/elsewhere");
			await page.browser.wait(`document.querySelector("[data-note='notFound']") !== null`);
			await at(page, "/me/elsewhere");
		});
	});

	it("holds the install's default home view from the page's start, whatever the address", async () => {
		await chromePage("anna", async (page, { A }) => {
			await recordFrames(page);
			await page.open(`/w/${A}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
			const holds = (await sentHolds(page)).filter(({ contract }) => contract === "things.home-default");
			assert.equal(holds.length, 1);
		});
	});

	it("says there is nothing yet at home when no home view is registered", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/things-fixtures"],
				as: { kind: "person", id: "anna", name: "anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-note='nothingToShow']") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "home");
			// No home view to pin: the address stays as it is.
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), "/");
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	// b1311's real-frame screenshots, ERNDL-1271 round 2: main-area views sat flush against the window's edge.
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`insets a main-area view as the bar is, and a whole-page view not at all (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { A }) => {
					const padding = `(() => {
						const main = getComputedStyle(document.querySelector("[data-frame] > main"));
						const bar = document.querySelector("[data-top-bar]");
						return {
							inline: main.paddingInlineStart,
							end: main.paddingInlineEnd,
							block: main.paddingBlockStart,
							bar: bar === null ? null : getComputedStyle(bar).paddingInlineStart,
						};
					})()`;
					await page.open(`/w/${A}?view=test-app.wide`);
					await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
					const main = await page.browser.evaluate<{ inline: string; end: string; block: string; bar: string }>(
						padding,
					);
					assert.equal(main.inline, main.bar, JSON.stringify(main));
					assert.equal(main.end, main.bar, JSON.stringify(main));
					assert.notEqual(main.inline, "0px", JSON.stringify(main));
					assert.notEqual(main.block, "0px", JSON.stringify(main));
					await page.open(`/w/${A}?view=test-app.whole`);
					await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
					const whole = await page.browser.evaluate<{ inline: string; block: string }>(padding);
					assert.deepEqual([whole.inline, whole.block], ["0px", "0px"]);
				},
				{ viewport },
			);
		});
	}
});
