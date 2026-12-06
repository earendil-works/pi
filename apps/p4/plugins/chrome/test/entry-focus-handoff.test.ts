// The main area's focus handed on (`entry-scroll.ts`) in a browser: holding the focus from an arrival, the main area is
// focusable no more once another element takes the focus, however a view's control takes it: one whose focus events a
// view stops before they reach the document's bubbling listeners, one a view takes away as it is focused (no `focusin`
// comes), and an input in a frame inside the view (the frame gets no focus event in the page). The views are
// `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";
import { drawn, focusWindow, MAIN, PLUGINS, tall } from "./tall-page.ts";

/** The tall view's control. */
const FIELD = `document.querySelector("[data-tall-field]")`;

describe("the main area's focus handed on (ERNDL-1186)", { skip: BROWSER_SKIP }, () => {
	// Astra, adaptation review round 4: a bubbling `focusin` listener missed the first two, and no focus event at all
	// marks the third.
	for (const [what, take] of [
		[
			"a control whose focus events a view stops",
			`${FIELD}.parentElement.addEventListener("focusin", (event) => event.stopPropagation());
			${FIELD}.focus();`,
		],
		[
			"a control a view takes away as it is focused",
			`${FIELD}.addEventListener("focus", (event) => event.target.remove(), { once: true });
			${FIELD}.focus();`,
		],
		[
			"an input in a frame inside the view",
			`const frame = Object.assign(document.createElement("iframe"), { srcdoc: "<input>" });
			const loaded = new Promise((done) => frame.addEventListener("load", done, { once: true }));
			${FIELD}.after(frame);
			await loaded;
			frame.contentWindow.focus();
			frame.contentDocument.querySelector("input").focus();`,
		],
	] as const) {
		it(`is focusable no more once another element takes the focus: ${what}`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					await focusWindow(browser);
					await page.open(tall([pi, A]));
					await drawn(browser, A);
					await browser.wait(`document.activeElement === ${MAIN}`);
					await browser.evaluate(`(async () => { ${take} })()`);
					assert.equal(
						await browser.evaluate(`${MAIN}.hasAttribute("tabindex")`),
						false,
						`focusable no more: ${what}`,
					);
				},
				{ viewport: DESKTOP, plugins: PLUGINS },
			);
		});
	}
});
