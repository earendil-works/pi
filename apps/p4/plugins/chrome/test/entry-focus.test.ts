// The main area's focus at an arrival (`entry-scroll.ts`) in a browser: at each arrival at a view in the main area with
// nothing focused (Back to an entry again too), the main area takes the focus, so the keyboard's scrolling keys scroll
// it, not the document; it shows no outline, and is focusable only while it holds the focus, also when a control took
// it while the window was away, and not once the person presses in it (a press in a view's own pane lets the keys
// scroll that pane); a focus somewhere stays where it is, and one a replace keeping the view took away (its control
// gone) goes to the main area; where the page's document lacks the focus (a host's control or a framing page has the
// keyboard), the main area takes it only once the document gets it. The views are `test/plugins/tall-view`'s
// (`tall-page.ts`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { chromePage, pathTo } from "./chrome-page.ts";
import { blurWindow, drawn, focusWindow, go, MAIN, PLUGINS, tall } from "./tall-page.ts";

describe("the main area's focus at an arrival", { skip: BROWSER_SKIP }, () => {
	// Opus, review round 22: holding the focus, the main area took a press in a view's own pane, whose keys then
	// scrolled the main area, not the pane.
	it("lets the keys scroll a view's own pane pressed, not the main area", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await focusWindow(browser);
				await page.open("/me");
				await browser.wait(`document.querySelector("[data-me]") !== null`);
				await browser.evaluate(`void (document.documentElement.dataset.tallWithPane = "")`);
				await go(page, tall([pi, A]));
				await browser.wait(`document.querySelector("[data-tall-pane]") !== null`);
				await browser.wait(`document.activeElement === ${MAIN}`);
				await browser.click("[data-tall-pane] p");
				for (const type of ["rawKeyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "PageDown",
						code: "PageDown",
						windowsVirtualKeyCode: 34,
						nativeVirtualKeyCode: 34,
					});
				await browser.wait(`document.querySelector("[data-tall-pane]").scrollTop > 0 || ${MAIN}.scrollTop > 0`);
				assert.deepEqual(
					await browser.evaluate(
						`({ pane: document.querySelector("[data-tall-pane]").scrollTop > 0, main: ${MAIN}.scrollTop })`,
					),
					{ pane: true, main: 0 },
					"the keys scroll the pressed pane, not the main area",
				);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	it("takes the focus at the page's load, so the keyboard's scrolling keys scroll it, and only while it holds it", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await focusWindow(browser);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				assert.equal(
					await browser.evaluate(`document.activeElement === ${MAIN}`),
					true,
					"the main area has the focus",
				);
				for (const type of ["rawKeyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "PageDown",
						code: "PageDown",
						windowsVirtualKeyCode: 34,
						nativeVirtualKeyCode: 34,
					});
				await browser.wait(`${MAIN}.scrollTop > 0`);
				assert.equal(await browser.evaluate("scrollY"), 0, "PageDown scrolls the main area, not the document");
				assert.equal(
					await browser.evaluate(`getComputedStyle(${MAIN}).outlineStyle`),
					"none",
					"the main area shows no outline",
				);
				await browser.evaluate(`document.querySelector("[data-tall-field]").focus()`);
				assert.equal(
					await browser.evaluate(`${MAIN}.hasAttribute("tabindex")`),
					false,
					"focusable only while it holds the focus",
				);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	it("never moves a focus that is somewhere", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				const menu = `document.querySelector("[data-top-bar] [data-account-menu]")`;
				await focusWindow(browser);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.evaluate(`${menu}.focus()`);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				assert.equal(await browser.evaluate(`document.activeElement === ${menu}`), true, "a focus somewhere stays");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 3: in a frame, a focus taken while the framing page had the keyboard took it from the page.
	it("takes the focus only once the page's document has it", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				assert.equal(
					await browser.evaluate(`document.hasFocus() || document.activeElement !== document.body`),
					false,
					"the document lacking the focus, the main area takes none",
				);
				await focusWindow(browser);
				await browser.wait(`document.activeElement === ${MAIN}`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 4: a control focused while the window was away fired no blur on the main area, which stayed
	// focusable.
	it("is focusable no more once a control took the focus while the window was away", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await focusWindow(browser);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`document.activeElement === ${MAIN}`);
				await blurWindow(browser);
				assert.equal(
					await browser.evaluate(`${MAIN}.hasAttribute("tabindex")`),
					true,
					"the window away, still its",
				);
				await browser.evaluate(`document.querySelector("[data-tall-field]").focus()`);
				await focusWindow(browser);
				await browser.wait(`document.activeElement === document.querySelector("[data-tall-field]")`);
				assert.equal(
					await browser.evaluate(`${MAIN}.hasAttribute("tabindex")`),
					false,
					"focusable no more: a control has the focus",
				);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 10: a replace handing the arrival on (a closed tab writing its piece in place) took the focused
	// control with it, and the main area took no focus.
	it("takes the focus where a replace keeping the view took the focused control away", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await focusWindow(browser);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`document.documentElement.dataset.tallGo !== undefined`);
				await browser.evaluate(`document.querySelector("[data-tall-field]").focus()`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("tall-view.piece", { detail: "plain" }))`);
				await browser.wait(`document.querySelector("[data-tall-field]") === null`);
				assert.equal(
					await browser.evaluate(`document.activeElement === ${MAIN}`),
					true,
					"the main area has the focus after the replace",
				);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Opus and Astra, review round 11: the focus decided at an entry was not decided again at Back to it after an
	// entry that decided nothing (a whole-page view).
	it("takes the focus again at Back to an entry, after one that decided nothing", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await focusWindow(browser);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`document.activeElement === ${MAIN}`);
				await go(page, pathTo([pi, A], "?view=p4-test-tall-view.whole"));
				await browser.wait(`document.querySelector('[data-area="page"] [data-tall-row="99"]') !== null`);
				await browser.evaluate("document.activeElement.blur()");
				await browser.back();
				await browser.wait(`document.querySelector('[data-area="main"] [data-tall-row="99"]') !== null`);
				assert.equal(
					await browser.evaluate(`document.activeElement === ${MAIN}`),
					true,
					"the main area has the focus again at Back",
				);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});
});
