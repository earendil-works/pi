// The page signed out (`src/web/signed-out.tsx`) in a browser, at the desktop's and the phone's widths, light and dark:
// Elanor's empty state on the brand's canvas, its title and how to sign in from the page's messages, within the
// window's width, its UI type in the brand's sans-serif primitive (p4's override of the brand's serif UI token, prose
// left in the serif). In a browser without the Navigation API (`too-old.tsx`) the page says so in its messages and
// starts nothing. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { messages } from "../src/web/messages.ts";

/** What the page's notice `view` shows: its Elanor parts, its words, its colours and its width. */
const shown = (view: string) => `(() => {
	const view = document.querySelector(${JSON.stringify(view)});
	const title = view.querySelector("h1");
	const canvas = getComputedStyle(document.documentElement).getPropertyValue("--semantic-color-background-canvas");
	const probe = document.createElement("div");
	probe.style.background = canvas;
	document.body.append(probe);
	const expected = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return {
		elanor: [...view.querySelectorAll("[class]")].some((part) => /empty-state/.test(part.className)),
		title: title?.textContent,
		descriptions: [...view.querySelectorAll("p")].map((line) => line.textContent),
		canvas: getComputedStyle(view).backgroundColor === expected,
		// The UI in the brand's sans-serif primitive (p4's override of the UI token), prose still in its serif.
		fonts: [getComputedStyle(title).fontFamily.split(",")[0].replaceAll('"', ""), getComputedStyle(document.documentElement).getPropertyValue("--semantic-font-family-prose").includes("Mallos Serif")],
		fits: document.documentElement.scrollWidth === innerWidth,
	};
})()`;

describe("the page signed out", { skip: BROWSER_SKIP }, () => {
	// t1271, ERNDL-1271 round 1: plain HTML in the brand's serif, backticks around `p4`, nothing of Elanor.
	for (const [at, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			it(`is Elanor's empty state in the page's words, ${at}, ${colorScheme}`, async () => {
				const page = await openPage(
					{ plugins: [], as: { kind: "person", id: "anna", name: "Anna" }, viewport, colorScheme },
					context,
				);
				try {
					await page.browser.evaluate(`localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
					await page.open("/");
					await page.browser.wait(`document.querySelector(".p4-signed-out h1") !== null`);
					assert.deepEqual(await page.browser.evaluate(shown(".p4-signed-out")), {
						elanor: true,
						title: messages("signedOut"),
						descriptions: [messages("signInHere"), messages("ownerLink")],
						canvas: true,
						fonts: ["Inter", true],
						fits: true,
					});
					assert.deepEqual(page.browser.errors, []);
				} finally {
					await page.close(context);
				}
			});
		}
	}

	// Mario, ERNDL-1271 polish: the page's history needs the Navigation API (Chrome 102, Safari 26.2, Firefox 147).
	it("says the browser is too old where it has no Navigation API, and starts nothing", async () => {
		const page = await openPage(
			{ plugins: [], as: { kind: "person", id: "anna", name: "Anna" }, viewport: PHONE },
			context,
		);
		try {
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: "delete Window.prototype.navigation; delete window.navigation;",
			});
			await page.open("/");
			await page.browser.wait(`document.querySelector(".p4-too-old h1") !== null`);
			assert.deepEqual(await page.browser.evaluate(shown(".p4-too-old")), {
				elanor: true,
				title: messages("tooOld"),
				descriptions: [messages("updateBrowser")],
				canvas: true,
				fonts: ["Inter", true],
				fits: true,
			});
			// No entry keyed, no link opened: nothing of the page started.
			assert.deepEqual(await page.browser.evaluate(`[history.state, "navigation" in window]`), [null, false]);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
