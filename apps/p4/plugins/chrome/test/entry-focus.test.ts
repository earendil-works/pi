// The main area's focus at an arrival (`entry-scroll.ts`) in a browser: at each arrival at a view in the main area with
// nothing focused (Back to an entry again too), the main area takes the focus, so the keyboard's scrolling keys scroll
// it, not the document; it shows no outline, and is focusable until another element takes the focus, also one that took
// it while the window was away (and still over a host's inert cover, which took its focus to nothing and gives it
// back), or the person presses in it (a press in a view's own pane lets the keys scroll that pane, and gives up a focus
// owed); a focus somewhere stays where it is (a body a script focused too, until it gives the focus up), and one a
// replace keeping the view took away (its control gone) goes to the main area; where the page's document lacks the
// focus (a host's control or a framing page has the keyboard), the main area takes it only once the document gets it.
// How a view's control takes the focus: `entry-focus-handoff.test.ts`. The views are `test/plugins/tall-view`'s
// (`tall-page.ts`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { chromePage, pathTo } from "./chrome-page.ts";
import { drawn, focusWindow, go, MAIN, PLUGINS, tall } from "./tall-page.ts";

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

	it("takes the focus at the page's load, so the keyboard's scrolling keys scroll it, until another element takes it", async () => {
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
					"focusable no more: another element has the focus",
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

	// Astra, adaptation review round 2: a body a script made focusable and focused holds the focus, unlike the body the
	// document answers for nothing focused.
	it("leaves the focus with a body a script focused, at an arrival, also with the window away", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await focusWindow(browser);
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: playedFocus({ away: false }) });
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`document.activeElement === ${MAIN}`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.away"))`);
				await browser.evaluate(`void (document.body.tabIndex = -1, document.body.focus())`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.back"))`);
				assert.equal(
					await browser.evaluate(`${MAIN}.hasAttribute("tabindex")`),
					false,
					"focusable no more: the body has the focus",
				);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				assert.equal(
					await browser.evaluate(`document.body.matches(":focus")`),
					true,
					"the body's focus stays at an arrival",
				);
				// Opus, adaptation review round 3: at the window's focus event the body is not `:focus` yet (Chrome).
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.away"))`);
				await go(page, tall([pi, A]));
				await drawn(browser, A);
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.back"))`);
				assert.equal(
					await browser.evaluate(`document.activeElement === document.body`),
					true,
					"the body's focus stays at an arrival with the window away",
				);
				// Opus, adaptation review round 4: the body's focus given up, an arrival takes the focus again, whether
				// another element took it from the body with the window away (the body's blur then is the window's) or the
				// body let it go.
				for (const [how, step, to] of [
					[
						"another element with the window away",
						`dispatchEvent(new CustomEvent("entry-focus.away"));
						document.querySelector("[data-tall-field]").focus();
						dispatchEvent(new CustomEvent("entry-focus.back"));`,
						[pi, A, C],
					],
					["the body letting it go", `document.body.focus();`, [pi, A]],
				] as const) {
					await browser.evaluate(`{ ${step} document.activeElement.blur(); }`);
					await go(page, tall(to));
					await drawn(browser, to.at(-1)!);
					assert.equal(
						await browser.evaluate(`document.activeElement === ${MAIN}`),
						true,
						`the body's focus given up to ${how}, the main area takes it at an arrival`,
					);
				}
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
				await focusWindow(browser);
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: playedFocus({ away: true }) });
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				assert.equal(
					await browser.evaluate(`document.hasFocus() || document.activeElement !== document.body`),
					false,
					"the document lacking the focus, the main area takes none",
				);
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.back"))`);
				await browser.wait(`document.hasFocus() && document.activeElement === ${MAIN}`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, adaptation review round 4: a press bringing the window's focus back to a framed page took the focus owed
	// after the press gave up the main area's focusability.
	it("gives up the focus owed at a press in the main area", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await focusWindow(browser);
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: playedFocus({ away: true }) });
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.click("[data-tall-row='3']");
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.back"))`);
				assert.deepEqual(
					await browser.evaluate(
						`({ focused: document.activeElement === ${MAIN}, focusable: ${MAIN}.hasAttribute("tabindex") })`,
					),
					{ focused: false, focusable: false },
					"a press gives up the focus owed",
				);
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
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: playedFocus({ away: false }) });
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`document.activeElement === ${MAIN}`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.away"))`);
				assert.equal(
					await browser.evaluate(`${MAIN}.hasAttribute("tabindex")`),
					true,
					"the window away, still its",
				);
				await browser.evaluate(`document.querySelector("[data-tall-field]").focus()`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.back"))`);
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

	// Astra, adaptation review rounds 1 and 3: the Windows app's cover makes the document inert with the window away,
	// which takes the main area's focus, and gives the window back before the document is inert no more; the main area
	// then lost its focusability, and the focus the host gives back (the element that had it) went nowhere. The blur the
	// inert root causes may also come only once the window is back.
	for (const [order, cover] of [
		["the blur before the window is back", ["inert", "blurred", "back"]],
		["the window back before the blur", ["inert", "back", "blurred"]],
	] as const) {
		it(`keeps the main area focusable over a host's inert cover, so the focus given back lands (${order})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					await focusWindow(browser);
					await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: playedFocus({ away: false }) });
					await page.open(tall([pi, A]));
					await drawn(browser, A);
					await browser.wait(`document.activeElement === ${MAIN}`);
					// Too short to scroll: the main area is focusable only through its tabindex.
					await browser.evaluate(`dispatchEvent(new CustomEvent("tall-view.rows", { detail: 3 }))`);
					await browser.wait(`${MAIN}.scrollHeight <= ${MAIN}.clientHeight`);
					// The cover's order (apps/p4-windows, PiWindow.xaml.cs and PageInert.cs): the keyboard away, the
					// document inert; the keyboard back, then the document inert no more and the kept element focused again.
					// The steps after the keyboard went run in one task, as the browser defers the blur an inert root causes.
					await browser.evaluate(`dispatchEvent(new CustomEvent("entry-focus.away"))`);
					const steps = {
						inert: `document.documentElement.inert = true;`,
						back: `dispatchEvent(new CustomEvent("entry-focus.back"));`,
					};
					await browser.evaluate(`(async () => {
						// Only a blur that can still come: a main area that lost the focus already fails at the assertion.
						const blurred = document.activeElement === ${MAIN}
							? new Promise((done) => ${MAIN}.addEventListener("blur", done, { once: true }))
							: Promise.resolve();
						${cover.map((step) => (step === "blurred" ? "await blurred;" : steps[step])).join("\n")}
					})()`);
					await browser.evaluate(
						`void (document.documentElement.inert = false, ${MAIN}.focus({ preventScroll: true }))`,
					);
					assert.equal(
						await browser.evaluate(`document.activeElement === ${MAIN}`),
						true,
						`the main area's focus given back after the cover: ${order}`,
					);
				},
				{ viewport: DESKTOP, plugins: PLUGINS },
			);
		});
	}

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

/**
 * Plays the window's focus, `away` or not at first: a shell may give every page the focus, also with its emulation off
 * (chrome-headless-shell 1234 does). While away, `document.hasFocus()` answers false; `entry-focus.away` takes the
 * window's focus and fires `blur` and `focusout` on the focused element, then `blur` on the window; `entry-focus.back`
 * stops withholding it and fires the window's `focus` event, then `focus` and `focusin` on the focused element, as
 * Chrome does (the test gives the document the real focus with `focusWindow`). The focused element: the active one, but
 * a body that only stands in for nothing focused (not `:focus`, which a headless shell's page always has meanwhile).
 */
const playedFocus = ({ away }: { readonly away: boolean }) => `{
	const own = Document.prototype.hasFocus;
	let away = ${away};
	Document.prototype.hasFocus = function () {
		return !away && own.call(this);
	};
	const focused = () => {
		const active = document.activeElement;
		return active === document.body && !active.matches(":focus") ? null : active;
	};
	addEventListener("entry-focus.away", () => {
		away = true;
		const element = focused();
		element?.dispatchEvent(new FocusEvent("blur"));
		element?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		dispatchEvent(new FocusEvent("blur"));
	});
	addEventListener("entry-focus.back", () => {
		away = false;
		dispatchEvent(new FocusEvent("focus"));
		const element = focused();
		element?.dispatchEvent(new FocusEvent("focus"));
		element?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
	});
}`;
