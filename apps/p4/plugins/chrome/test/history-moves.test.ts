// The chrome's history moves in a browser: every flow that opens, closes or navigates from a menu or a sheet moves the
// history only while no popup is shown or hit-testable, at the desktop's width (the account menu's own page, a View
// choice, the switcher's root and Home, the corner's crumb, choice and own page) and at the phone's (the places sheet
// opened, closed and picked from, the View sheet's choice, the corner sheet's own page, the account menu). A browser's
// back transition (Chrome on Android) shows an entry as it was last painted; that transition itself plays only on a
// phone and is checked there by hand: headless Chromium plays none. Frame by frame (the page's animation frames held,
// so a click, a Back or a rotation lands inside a wait): a menu's navigation waits for a painted frame without the
// menu; reopening the menu or Back in that wait drops it; a navigation whose menu went (a rotation) still goes, with
// nothing open; an opening sheet whose bar went leaves no entry; a second tap opens nothing more, Back before it shows
// leaves nothing; a click in a sheet's close wait goes after the close, from the base entry; reopening a menu during
// its closing animation drops its pick; Forward in a pick's wait drops it, a second pick supersedes it; an open menu
// closes when the person goes Back. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { at, chromePage, historyMoves, recordHistory } from "./chrome-page.ts";

/** Asserts the page moved its history since the last check, never with a popup shown; answers how many moves so far. */
async function noneWithPopup(page: OpenedPage, since: number, flow: string): Promise<number> {
	const moves = await historyMoves(page);
	const these = moves.slice(since);
	assert.ok(these.length > 0, `${flow}: no history move`);
	assert.deepEqual(
		these.filter((move) => move.popup),
		[],
		`${flow}: ${JSON.stringify(these)}`,
	);
	return moves.length;
}

describe("the chrome's history moves", { skip: BROWSER_SKIP }, () => {
	it("leave no menu shown on a wide viewport: the account menu, the View menu, the switcher, the corner", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await recordHistory(page);
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-view-menu]") !== null`);
			let seen = (await historyMoves(page)).length;
			await page.browser.click("[data-account-menu]");
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-me]");
			await at(page, "/me");
			seen = await noneWithPopup(page, seen, "the account menu's own page");
			await page.browser.back();
			await at(page, `/w/${A}/${C}?view=test-app.app`);
			await page.browser.click("[data-view-menu]");
			await page.browser.click(`[data-view-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${C}?view=test-app.wide`);
			seen = await noneWithPopup(page, seen, "a View choice");
			await page.browser.click("[data-switcher]");
			await page.browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			seen = await noneWithPopup(page, seen, "the switcher's root");
			await page.browser.click("[data-switcher]");
			await page.browser.click("[data-switcher-home]");
			await at(page, "/?view=test-app.home");
			seen = await noneWithPopup(page, seen, "the switcher's Home");
			await page.open(`/w/${A}?view=test-app.whole`);
			await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			seen = (await historyMoves(page)).length;
			await page.browser.click("[data-corner-button]");
			await page.browser.click(`[data-corner-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${A}?view=test-app.wide`);
			seen = await noneWithPopup(page, seen, "the corner's View choice");
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			await page.browser.click("[data-corner-button]");
			await page.browser.click(`[data-corner-popup] [data-crumb="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			seen = await noneWithPopup(page, seen, "the corner's crumb");
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			await page.browser.click("[data-corner-button]");
			await page.browser.click("[data-corner-popup] [data-account-me]");
			await at(page, "/me");
			await noneWithPopup(page, seen, "the corner's own page");
		});
	});

	it("leave no sheet or menu shown on a phone: the places sheet, the View sheet, the corner sheet, the account menu", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				await recordHistory(page);
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(`document.querySelector("[data-place]") !== null`);
				let seen = (await historyMoves(page)).length;
				await page.browser.click("[data-place]");
				await page.browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
				seen = await noneWithPopup(page, seen, "the places sheet opened");
				await page.browser.click("[data-sheet-close]");
				await page.browser.wait(`history.state?.p4sheet === undefined`);
				seen = await noneWithPopup(page, seen, "the places sheet closed");
				await page.browser.click("[data-place]");
				await page.browser.click(`[data-places-sheet] [data-crumb="${A}"]`);
				await at(page, `/w/${A}?view=test-app.app`);
				seen = await noneWithPopup(page, seen, "a crumb from the places sheet");
				await page.browser.click("[data-view-button]");
				await page.browser.click(`[data-view-sheet-workspace] [data-view-choice="view:test-app.wide"]`);
				await at(page, `/w/${A}?view=test-app.wide`);
				seen = await noneWithPopup(page, seen, "a choice from the View sheet");
				await page.browser.click("[data-account-menu]");
				await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-me]");
				await at(page, "/me");
				seen = await noneWithPopup(page, seen, "the account menu's own page");
				await page.open(`/w/${A}?view=test-app.whole`);
				await page.browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				seen = (await historyMoves(page)).length;
				await page.browser.click("[data-corner-button]");
				await page.browser.click("[data-places-sheet] [data-account-me]");
				await at(page, "/me");
				await noneWithPopup(page, seen, "the corner sheet's own page");
			},
			{ viewport: PHONE },
		);
	});
});

/**
 * Holds the page's animation frames while `when` (a script) holds: a frame asked then waits until `resumeFrames()`;
 * the browser's own frames (layout, media queries) still run.
 */
async function holdFrames(browser: Browser, when = "true"): Promise<void> {
	await browser.evaluate(`(() => {
		window.framesWaiting = [];
		window.nativeFrame = requestAnimationFrame.bind(window);
		window.requestAnimationFrame = (frame) => ((${when}) ? window.framesWaiting.push(frame) : window.nativeFrame(frame));
		// New frames run again, the held ones still wait.
		window.passFrames = () => {
			window.requestAnimationFrame = window.nativeFrame;
		};
		window.resumeFrames = () => {
			window.requestAnimationFrame = window.nativeFrame;
			for (const frame of window.framesWaiting.splice(0)) window.nativeFrame(frame);
		};
	})()`);
}

/** Three frames from now: whatever a resumed wait asked for has run. */
const AFTER_FRAMES =
	"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))";

/** Whether a menu or sheet is on the page. */
const NO_POPUP = `document.querySelector('[role="menu"], [data-sheet-frame]') === null`;

// Astra, ERNDL-1271 polish round 1: the cases a review found, each landing inside a wait.
describe("the chrome's history moves, frame by frame", { skip: BROWSER_SKIP }, () => {
	it("a menu's navigation waits for a painted frame without the menu", async () => {
		await chromePage("anna", async (page) => {
			const { browser } = page;
			await page.open("/?view=test-app.home");
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			await holdFrames(browser, `!document.querySelector(":is([data-account-popup], [data-account-sheet])")`);
			await browser.click("[data-account-me]");
			await browser.wait(`${NO_POPUP} && window.framesWaiting.length > 0`);
			assert.equal(await browser.evaluate("location.pathname"), "/", "not before the closed menu was painted");
			await browser.evaluate("window.resumeFrames()");
			await at(page, "/me");
		});
	});

	it("reopening the menu in that wait drops the navigation: nothing moves with the menu on screen", async () => {
		await chromePage("anna", async (page) => {
			const { browser } = page;
			await recordHistory(page);
			await page.open("/?view=test-app.home");
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			await holdFrames(browser, `!document.querySelector(":is([data-account-popup], [data-account-sheet])")`);
			await browser.click("[data-account-me]");
			await browser.wait(`${NO_POPUP} && window.framesWaiting.length > 0`);
			await browser.evaluate("window.passFrames()");
			await browser.click("[data-account-menu]");
			await browser.wait(`document.querySelector(":is([data-account-popup], [data-account-sheet])") !== null`);
			await browser.evaluate("window.resumeFrames()");
			await browser.evaluate(AFTER_FRAMES);
			assert.deepEqual(
				(await historyMoves(page)).filter((move) => move.popup),
				[],
			);
			assert.equal(await browser.evaluate("location.pathname"), "/");
		});
	});

	it("Back in that wait drops the navigation: the page stays where Back took it, Forward kept", async () => {
		await chromePage("anna", async (page, { A }) => {
			const { browser } = page;
			await page.open("/?view=test-app.home");
			await browser.click("[data-switcher]");
			await browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			await holdFrames(browser, `!document.querySelector(":is([data-account-popup], [data-account-sheet])")`);
			await browser.click("[data-account-me]");
			await browser.wait(`${NO_POPUP} && window.framesWaiting.length > 0`);
			await browser.back();
			await at(page, "/?view=test-app.home");
			await browser.evaluate("window.resumeFrames()");
			await browser.evaluate(AFTER_FRAMES);
			assert.equal(await browser.evaluate("location.pathname"), "/");
			await browser.forward();
			await at(page, `/w/${A}?view=test-app.app`);
		});
	});

	it("a navigation whose menu went in that wait (a rotation) still goes, with nothing open", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open("/?view=test-app.home");
				await browser.click("[data-account-menu]");
				await browser.settled(":is([data-account-popup], [data-account-sheet])");
				await holdFrames(browser, `!document.querySelector(":is([data-account-popup], [data-account-sheet])")`);
				await browser.click("[data-account-me]");
				await browser.wait(`${NO_POPUP} && window.framesWaiting.length > 0`);
				await browser.size(DESKTOP);
				await browser.wait(`document.querySelector('[data-top-bar="desktop"]') !== null`);
				await browser.evaluate("window.resumeFrames()");
				await at(page, "/me");
				assert.equal(await browser.evaluate(NO_POPUP), true);
			},
			{ viewport: PHONE },
		);
	});

	it("an opening sheet whose bar went (a rotation) leaves no entry", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open("/?view=test-app.home");
				await browser.wait(`document.querySelector("[data-place]") !== null`);
				const start = (await browser.history()).index;
				await holdFrames(browser);
				await browser.click("[data-place]");
				await browser.wait(
					`history.state?.p4sheet !== undefined && document.querySelector("[data-places-sheet]") === null`,
				);
				await browser.size(DESKTOP);
				await browser.wait(`document.querySelector('[data-top-bar="desktop"]') !== null`);
				await browser.evaluate("window.resumeFrames()");
				await browser.wait(`history.state?.p4sheet === undefined`);
				await browser.evaluate(AFTER_FRAMES);
				assert.deepEqual([(await browser.history()).index, await browser.evaluate(NO_POPUP)], [start, true]);
			},
			{ viewport: PHONE },
		);
	});

	it("a second tap opens nothing more; Back before the sheet shows leaves nothing", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open("/?view=test-app.home");
				await browser.wait(`document.querySelector("[data-place]") !== null`);
				const start = (await browser.history()).index;
				await holdFrames(browser);
				await browser.click("[data-place]");
				await browser.click("[data-place]");
				await browser.back();
				await browser.wait(`history.state?.p4sheet === undefined`);
				await browser.evaluate("window.resumeFrames()");
				await browser.evaluate(AFTER_FRAMES);
				assert.deepEqual(
					[
						(await browser.history()).index,
						await browser.evaluate(NO_POPUP),
						await browser.evaluate("history.state?.p4sheet?.depth ?? 0"),
					],
					[start, true, 0],
				);
			},
			{ viewport: PHONE },
		);
	});

	it("a click in a sheet's close wait goes after the close, from the base entry: no dead entry behind it", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				const { browser } = page;
				await page.open(`/w/${A}?view=test-app.tabs`);
				await browser.type("[data-tab-target]", `${C}~test-app.wide`);
				const start = (await browser.history()).index;
				await browser.click("[data-place]");
				await browser.settled("[data-sheet-frame]");
				await holdFrames(browser);
				await browser.click("[data-sheet-close]");
				await browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				await browser.click("[data-tab-open]");
				await browser.evaluate("window.resumeFrames()");
				await browser.wait(`location.pathname === ${JSON.stringify(`/w/${A}/${C}~test-app.wide`)}`);
				await browser.evaluate(AFTER_FRAMES);
				const after = await browser.history();
				assert.deepEqual(
					[await browser.evaluate("location.pathname"), after.index, after.urls.length],
					[`/w/${A}/${C}~test-app.wide`, start + 1, start + 2],
				);
			},
			{ viewport: PHONE },
		);
	});
	// Astra, ERNDL-1271 polish round 2: the menu reopened while its closing animation still ran kept its pick.
	it("reopening the menu during its closing animation drops the pick", async () => {
		await chromePage("anna", async (page) => {
			const { browser } = page;
			await page.open("/?view=test-app.home");
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			// The closing animation held, then finished as usual.
			await browser.evaluate(
				`window.closing = document.querySelector(":is([data-account-popup], [data-account-sheet])").animate([{ opacity: 1 }, { opacity: 0.99 }], { duration: 1000 }); window.closing.pause()`,
			);
			await browser.click("[data-account-me]");
			await browser.wait(
				`document.querySelector("[data-account-menu]").getAttribute("aria-expanded") === "false" && document.querySelector(":is([data-account-popup], [data-account-sheet])") !== null`,
			);
			await browser.click("[data-account-menu]");
			await browser.wait(`document.querySelector("[data-account-menu]").getAttribute("aria-expanded") === "true"`);
			await browser.evaluate("window.closing.finish()");
			await browser.escape();
			await browser.wait(`document.querySelector(":is([data-account-popup], [data-account-sheet])") === null`);
			await browser.evaluate(AFTER_FRAMES);
			assert.equal(await browser.evaluate("location.pathname"), "/");
		});
	});

	// Astra, ERNDL-1271 polish round 2: an open menu followed the browser's Back onto another page.
	it("an open menu closes when the person goes Back", async () => {
		await chromePage("anna", async (page, { A }) => {
			const { browser } = page;
			await page.open("/?view=test-app.home");
			await browser.click("[data-switcher]");
			await browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			await browser.back();
			await at(page, "/?view=test-app.home");
			await browser.wait(`document.querySelector(":is([data-account-popup], [data-account-sheet])") === null`);
		});
	});

	it("Forward in a pick's wait drops the pick; a second pick supersedes the first", async () => {
		await chromePage("anna", async (page, { A }) => {
			const { browser } = page;
			const hold = `(() => {
				const native = requestAnimationFrame.bind(window);
				const held = [];
				window.requestAnimationFrame = (frame) => (document.querySelector(":is([data-account-popup], [data-account-sheet])") ? native(frame) : held.push(frame));
				window.framesWaiting = held;
				window.passFrames = () => { window.requestAnimationFrame = native; };
				window.resumeFrames = () => { window.requestAnimationFrame = native; for (const frame of held.splice(0)) native(frame); };
			})()`;
			await page.open("/?view=test-app.home");
			await browser.click("[data-switcher]");
			await browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			await browser.back();
			await at(page, "/?view=test-app.home");
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			await browser.evaluate(hold);
			await browser.click("[data-account-me]");
			await browser.wait(
				`window.framesWaiting.length > 0 && document.querySelector(":is([data-account-popup], [data-account-sheet])") === null`,
			);
			await browser.forward();
			await at(page, `/w/${A}?view=test-app.app`);
			await browser.evaluate("window.resumeFrames()");
			await browser.evaluate(AFTER_FRAMES);
			await at(page, `/w/${A}?view=test-app.app`);
			await browser.back();
			await at(page, "/?view=test-app.home");
			const start = (await browser.history()).index;
			await browser.click("[data-account-menu]");
			await browser.settled(":is([data-account-popup], [data-account-sheet])");
			await browser.evaluate(hold);
			await browser.click("[data-account-me]");
			await browser.wait(
				`window.framesWaiting.length > 0 && document.querySelector(":is([data-account-popup], [data-account-sheet])") === null`,
			);
			await browser.evaluate("window.passFrames()");
			await browser.click("[data-switcher]");
			await browser.click(`[data-switcher-root="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			await browser.evaluate("window.resumeFrames()");
			await browser.evaluate(AFTER_FRAMES);
			await at(page, `/w/${A}?view=test-app.app`);
			assert.equal((await browser.history()).index, start + 1);
		});
	});
});
