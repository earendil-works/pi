// The chrome's history moves in a browser, made when asked (target §21 "Back, reload, links"). Each flow makes exactly
// its calls, and no entry is left behind it (at the desktop's width a menu's pick, one push then a resolve in place,
// and an open menu closing at Back: `history-moves.stand-ins.test.tsx`, ERNDL-1768): at the phone's the account's link
// is one push (the person's own modal route over the page shown); a sheet's open is one push, its close one traversal
// back, and a pick from it replaces the sheet's entry with the new page (the apps sheet's app, arriving and then
// resolved in place, and its own modal route). End to end at both widths: from Home or a whole-page view, the account's
// link, or a sheet or a menu and a pick, Back, Back leaves the page's entries (the account's own modal route, the
// switcher's app, the corner's app). Forward onto a closed sheet's entry after a reload at a width that mounts no sheet
// goes back to its base, and with an address typed while a sheet was open (a place's Settings face, drawn by no app,
// its address never corrected), Back then Forward reaches the typed page. Nothing waits for a paint or a closed menu:
// with the page's animation frames held, a pick navigates and a sheet's entry is pushed in the task of the click, and
// the sheet is drawn with no frame painted. A browser's back transition (Chrome on Android) may show an entry as it was
// last painted, a menu or sheet in it; that is accepted, and it plays only on a phone (checked there by hand). Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import type { HistoryMove } from "../../../test/page-tools.ts";
import { at, chromePage, historyMoves, holdFrames, meOver, pathTo, recordHistory } from "./chrome-page.ts";

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
async function moved(page: OpenedPage, since: number, calls: readonly HistoryMove[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

describe("the chrome's history moves", { skip: BROWSER_SKIP }, () => {
	it("a sheet's open is a push, its close a traversal, a pick from it a replace, on a phone", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await recordHistory(page);
				await page.open(`/w/${pi}/${A}/${C}?app=p4-test-app.app`);
				await browser.wait(`document.querySelector("[data-account]") !== null`);
				let seen = (await historyMoves(page)).length;
				// The account is a link, no sheet: one push to the person's own modal route.
				await browser.click("[data-account]");
				await at(page, meOver(`/w/${pi}/${A}/${C}?app=p4-test-app.app`));
				seen = await moved(page, seen, ["pushState"], "the account's own modal route");
				await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				seen = (await historyMoves(page)).length;
				await browser.click("[data-corner-button]");
				await browser.wait(`document.querySelector("[data-apps-sheet]") !== null`);
				seen = await moved(page, seen, ["pushState"], "the apps sheet opened");
				await browser.click("[data-sheet-close]");
				await browser.wait(`history.state?.p4sheet === undefined`);
				seen = await moved(page, seen, ["traverseTo"], "the apps sheet closed");
				await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				seen = (await historyMoves(page)).length;
				await browser.click("[data-corner-button]");
				await browser.click(`[data-apps-sheet] [data-switcher-app="p4-test-app.global"]`);
				await at(page, `/w/${pi}/${A}?app=p4-test-app.global`);
				// The sheet's entry replaced by the arrival address, then that by the full one.
				seen = await moved(page, seen, ["pushState", "replaceState", "replaceState"], "the apps sheet's app");
				await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				seen = (await historyMoves(page)).length;
				await browser.click("[data-corner-button]");
				await browser.click("[data-apps-sheet] [data-account-me]");
				await at(page, meOver(`/w/${pi}/${A}?view=p4-test-app.whole`));
				await moved(page, seen, ["pushState", "replaceState"], "the apps sheet's own page");
			},
			{ viewport: PHONE },
		);
	});
});

/**
 * One flow end to end: from `start` (waiting for `ready`), `clicks` (a link, or a sheet's or a menu's opener and a pick)
 * land on `to` with one entry more than before; Back is `start` with no sheet on it; Back again leaves the page's
 * entries (the entry the test's sign-in left before them).
 */
async function roundTrip(
	page: OpenedPage,
	flow: {
		readonly start: string;
		readonly ready: string;
		readonly clicks: readonly string[];
		readonly to: string;
	},
): Promise<void> {
	const { browser } = page;
	await page.open(flow.start);
	await browser.wait(`document.querySelector(${JSON.stringify(flow.ready)}) !== null`);
	const before = await browser.history();
	for (const click of flow.clicks) await browser.click(click);
	await at(page, flow.to);
	const after = await browser.history();
	assert.deepEqual(
		[after.index, after.urls.length, after.urls.slice(0, before.index + 1)],
		[before.index + 1, before.index + 2, before.urls.slice(0, before.index + 1)],
		`${flow.to}: one entry more`,
	);
	await browser.back();
	await at(page, flow.start);
	assert.deepEqual(
		[(await browser.history()).index, await browser.evaluate("history.state?.p4sheet ?? null")],
		[before.index, null],
		`${flow.to}: Back`,
	);
	await browser.back();
	await browser.wait(`location.pathname === "/_p4/signed-in"`);
	assert.equal((await browser.history()).index, before.index - 1, `${flow.to}: Back again leaves`);
}

// Mario on his phone, ERNDL-1271: Home, the account sheet (now a link), Your settings, Back, Back showed Home twice.
describe("the chrome's history, end to end", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		const width = viewport.phone ? "a phone" : "a wide viewport";
		it(`Home, the account's own modal route, Back, Back leaves the page on ${width}`, async () => {
			await chromePage(
				"anna",
				(page) =>
					roundTrip(page, {
						start: "/?app=p4-test-app.global",
						ready: "[data-account]",
						clicks: ["[data-account]"],
						to: meOver("/?app=p4-test-app.global"),
					}),
				{ viewport },
			);
		});

		it(`Home, an app from the switcher, Back, Back leaves the page on ${width}`, async () => {
			await chromePage(
				"anna",
				(page) =>
					roundTrip(page, {
						start: "/?app=p4-test-app.global",
						ready: "[data-switcher]",
						clicks: ["[data-switcher]", `[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`],
						to: "/?app=p4-test-app.app",
					}),
				{ viewport },
			);
		});

		it(`a whole-page view, an app from the corner's ${viewport.phone ? "apps sheet" : "menu"}, Back, Back leaves the page on ${width}`, async () => {
			await chromePage(
				"anna",
				(page, { pi, A, C }) =>
					roundTrip(page, {
						start: `/w/${pi}/${A}/${C}?view=p4-test-app.whole`,
						ready: "[data-corner-button]",
						clicks: [
							"[data-corner-button]",
							`${viewport.phone ? "[data-apps-sheet]" : "[data-corner-popup]"} [data-switcher-app="p4-test-app.global"]`,
						],
						to: `/w/${pi}/${A}/${C}?app=p4-test-app.global`,
					}),
				{ viewport },
			);
		});
	}
});

// Astra, ERNDL-1271 follow-up round 1: a reload at a width that mounts no sheet had no coordinator to repair Forward.
describe("the chrome's history after a reload", { skip: BROWSER_SKIP }, () => {
	it("Forward onto a closed apps sheet's entry, after a reload at the desktop's width, goes back to its base", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await page.open(pathTo([pi, A, C], "?view=p4-test-app.whole"));
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				const base = (await browser.history()).index;
				await browser.click("[data-corner-button]");
				await browser.settled("[data-apps-sheet]");
				await browser.size(DESKTOP);
				await browser.wait(
					`document.querySelector('[data-corner-button="desktop"]') !== null && !history.state?.p4sheet`,
				);
				assert.equal((await browser.history()).index, base);
				await browser.reload();
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				await browser.evaluate(
					`window.landings = 0; navigation.addEventListener("currententrychange", () => { window.landings += 1; })`,
				);
				await browser.forward();
				// Two landings: Forward's on the closed sheet's entry, then the repair's on its base.
				await browser.wait("window.landings === 2 && history.state?.p4sheet === undefined");
				assert.equal((await browser.history()).index, base, "back on the base entry");
			},
			{ viewport: PHONE },
		);
	});
});

// Astra, ERNDL-1271 follow-up round 5: an address typed while a sheet was open; Forward from Home was sent back.
describe("the chrome's history, an address typed", { skip: BROWSER_SKIP }, () => {
	for (const sheet of [false, true])
		it(`a whole-page view${sheet ? " with the apps sheet open" : ""}, a page typed, Back, Forward reaches it`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C }) => {
					const { browser } = page;
					// A place's Settings face: drawn in the main area by no app, its address never corrected.
					const typed = pathTo([pi, A], "/settings");
					const start = pathTo([pi, A, C], "?view=p4-test-app.whole");
					await page.open(start);
					await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
					const base = await browser.evaluate<string>("navigation.currentEntry.key");
					if (sheet) {
						await browser.click("[data-corner-button]");
						await browser.settled("[data-apps-sheet]");
					}
					await browser.open(`${page.origin}${typed}`);
					await browser.wait(
						`location.pathname === ${JSON.stringify(typed)} && document.querySelector("[data-account]") !== null`,
					);
					await browser.back();
					await browser.wait(
						`location.pathname + location.search === ${JSON.stringify(start)} && document.querySelector("[data-corner-button]") !== null`,
					);
					// A document restored from the back-forward cache still shows its sheet: its close goes back.
					if (await browser.evaluate(`document.querySelector("[data-apps-sheet]") !== null`))
						await browser.click("[data-sheet-close]");
					await browser.wait(`navigation.currentEntry.key === ${JSON.stringify(base)}`);
					await browser.forward();
					await browser.wait(`location.pathname === ${JSON.stringify(typed)}`);
				},
				{ viewport: PHONE },
			);
		});
});

describe("the chrome's history moves, made when asked", { skip: BROWSER_SKIP }, () => {
	it("a menu's pick navigates in the task of its click, with no frame painted", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			const { browser } = page;
			const start = pathTo([pi, A, C], "?view=p4-test-app.whole");
			await page.open(start);
			await browser.click("[data-corner-button]");
			await browser.settled("[data-corner-popup]");
			await holdFrames(browser);
			assert.equal(
				await browser.evaluate(
					`(() => { document.querySelector("[data-corner-popup] [data-account-me]").click(); return location.pathname + location.search; })()`,
				),
				meOver(start),
			);
		});
	});

	it("a sheet's entry is pushed in the task of its click, its sheet drawn with no frame painted, and a pick from it navigates in its click", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				const start = pathTo([pi, A, C], "?view=p4-test-app.whole");
				await page.open(start);
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				await holdFrames(browser);
				assert.equal(
					await browser.evaluate(
						`(() => { document.querySelector("[data-corner-button]").click(); return history.state?.p4sheet !== undefined; })()`,
					),
					true,
					"the sheet's entry pushed in the click's task",
				);
				// The frames still held: the sheet and its rows are drawn with none painted.
				await browser.wait(`document.querySelector("[data-apps-sheet] [data-account-me]") !== null`);
				assert.equal(await browser.evaluate("window.framesWaiting.length > 0"), true, "frames still held");
				assert.equal(
					await browser.evaluate(
						`(() => { document.querySelector("[data-apps-sheet] [data-account-me]").click(); return location.pathname + location.search; })()`,
					),
					meOver(start),
				);
			},
			{ viewport: PHONE },
		);
	});
});
