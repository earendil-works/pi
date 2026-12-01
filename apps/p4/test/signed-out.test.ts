// The page signed out (`src/web/signed-out.tsx`) in a browser, at the desktop's and the phone's widths, light and dark:
// Elanor's empty state on the brand's canvas, its title and how to sign in from the page's messages, within the
// window's width. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { messages } from "../src/web/messages.ts";

/** What the page signed out shows: its Elanor parts, its words, its colours and its width. */
const SHOWN = `(() => {
	const view = document.querySelector(".p4-signed-out");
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
					assert.deepEqual(await page.browser.evaluate(SHOWN), {
						elanor: true,
						title: messages("signedOut"),
						descriptions: [messages("signInHere"), messages("ownerLink")],
						canvas: true,
						fits: true,
					});
					assert.deepEqual(page.browser.errors, []);
				} finally {
					await page.close(context);
				}
			});
		}
	}
});
