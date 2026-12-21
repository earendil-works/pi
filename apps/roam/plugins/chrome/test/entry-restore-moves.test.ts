// A restore of the main area's position still waiting (`entry-scroll.ts`, `restore.ts`) in a browser, with content
// moving under it: content coming above what the main area shows (the browser's scroll anchoring off meanwhile, the
// view's own on) is waited for, and a clamp as content shrinks is followed, the restore going on. Each case acts in the
// page as the view is drawn (`backTo`). The views are `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { chromePage } from "./chrome-page.ts";
import { backTo, MAIN, PLUGINS } from "./tall-page.ts";

describe("a restore of the main area's position with content moving under it", { skip: BROWSER_SKIP }, () => {
	// Opus and Astra, review round 5: the browser's scroll anchoring moved the main area as content came above what it
	// showed, which ended the restore as someone else's scroll.
	it("waits for content that comes above what the main area shows, with the view's scroll anchoring on", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				await backTo(
					page,
					[pi, A],
					2400,
					30,
					`await observed();
					view().style.overflowAnchor = "auto";
					view().prepend(Object.assign(document.createElement("div"), { style: "block-size: 300px" }));
					await rows(100);`,
				);
				await page.browser.wait(`${MAIN}.scrollTop === 2400`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 4: content shrinking clamps the main area's position, which is no one's scroll.
	it("follows a clamp as content shrinks, and goes on waiting", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				// Shorter rows by a style sheet (no change in the main area; an inline style sheet the page's CSP refuses):
				// the browser clamps the position, the restore sees it (`observed`), then rows enough at their new height.
				await backTo(
					page,
					[pi, A],
					2200,
					30,
					`await observed();
					const sheet = new CSSStyleSheet();
					sheet.replaceSync("[data-tall-row] { block-size: 35px !important; }");
					document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
					await observed();
					await rows(130);`,
				);
				await page.browser.wait(`${MAIN}.scrollTop === 2200`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});
});
