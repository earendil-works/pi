// The chrome's history moves in a browser, made when asked (target §21 "Back, reload, links"). Each flow makes exactly
// its calls, and no entry is left behind it: at the desktop's width a menu's pick is one push (the account menu's own
// page, a View choice, the switcher's app and Home, the corner's View choice, crumb and own page; a bare address (a
// workspace's, home's) then resolves its view in place, a replace); at the phone's a sheet's open is one push, its
// close one traversal back, and a pick from it replaces the sheet's entry with the new page (the places sheet's crumb,
// the View sheet's choice, the account sheet's own page, the corner sheet's own page). End to end at both widths: from
// Home or a workspace, a sheet or a menu, a pick, Back, Back leaves the page's entries (the account sheet's or menu's
// own page, the places sheet's or the switcher's app, the View sheet's or menu's choice). Forward onto a closed
// sheet's entry after a reload at a width that mounts no sheet goes back to its base, and with an address typed while a
// sheet was open, Back then Forward reaches the typed page. Nothing waits for a paint or a closed menu: with the page's
// animation frames held, a pick navigates and a sheet's entry is pushed in the task of the click, and the sheet is
// drawn with no frame painted. An open menu closes when the person goes Back. A browser's back transition (Chrome on
// Android) may show an entry as it was last painted, a menu or sheet in it; that is accepted, and it plays only on a
// phone (checked there by hand). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import type { HistoryMove } from "../../things/test/test-app-page.ts";
import { at, chromePage, historyMoves, holdFrames, recordHistory } from "./chrome-page.ts";

/** Asserts the page's history calls since `since` are `calls`; answers how many there are so far. */
async function moved(page: OpenedPage, since: number, calls: readonly HistoryMove[], flow: string): Promise<number> {
	const moves = await historyMoves(page);
	assert.deepEqual(moves.slice(since), calls, flow);
	return moves.length;
}

/** The account menu's or sheet's own-page entry. */
const ACCOUNT_ME = ":is([data-account-popup], [data-account-sheet]) [data-account-me]";

describe("the chrome's history moves", { skip: BROWSER_SKIP }, () => {
	it("a menu's pick is one push on a wide viewport: the account menu, the View menu, the switcher, the corner", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			const { browser } = page;
			await recordHistory(page);
			await page.open(`/w/${pi}/${A}/${C}?app=p4-test-app.app`);
			await browser.wait(`document.querySelector("[data-view-menu]") !== null`);
			let seen = (await historyMoves(page)).length;
			await browser.click("[data-account-menu]");
			await browser.click(ACCOUNT_ME);
			await at(page, "/me");
			seen = await moved(page, seen, ["pushState"], "the account menu's own page");
			await browser.back();
			await at(page, `/w/${pi}/${A}/${C}?app=p4-test-app.app`);
			await browser.click("[data-view-menu]");
			await browser.click(`[data-view-popup] [data-view-choice="view:p4-test-app.wide"]`);
			await at(page, `/w/${pi}/${A}/${C}?view=p4-test-app.wide`);
			seen = await moved(page, seen, ["pushState"], "a View choice");
			await browser.click("[data-switcher]");
			// An app picked: the path kept, the app named, nothing resolved after.
			await browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`);
			await at(page, `/w/${pi}/${A}/${C}?app=p4-test-app.app`);
			seen = await moved(page, seen, ["pushState"], "the switcher's app");
			await browser.click("[data-switcher]");
			await browser.click("[data-switcher-home]");
			await at(page, "/?app=p4-test-app.global");
			seen = await moved(page, seen, ["pushState", "replaceState"], "the switcher's Home");
			await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
			await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			seen = (await historyMoves(page)).length;
			await browser.click("[data-corner-button]");
			await browser.click(`[data-corner-popup] [data-view-choice="view:p4-test-app.wide"]`);
			await at(page, `/w/${pi}/${A}?view=p4-test-app.wide`);
			seen = await moved(page, seen, ["pushState"], "the corner's View choice");
			await browser.back();
			await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			await browser.click("[data-corner-button]");
			await browser.click(`[data-corner-popup] [data-crumb="${A}"]`);
			await at(page, `/w/${pi}/${A}?app=p4-test-app.app`);
			seen = await moved(page, seen, ["pushState", "replaceState"], "the corner's crumb");
			await browser.back();
			await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
			await browser.click("[data-corner-button]");
			await browser.click("[data-corner-popup] [data-account-me]");
			await at(page, "/me");
			await moved(page, seen, ["pushState"], "the corner's own page");
		});
	});

	it("a sheet's open is a push, its close a traversal, a pick from it a replace, on a phone", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await recordHistory(page);
				await page.open(`/w/${pi}/${A}/${C}?app=p4-test-app.app`);
				await browser.wait(`document.querySelector("[data-place]") !== null`);
				let seen = (await historyMoves(page)).length;
				await browser.click("[data-place]");
				await browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
				seen = await moved(page, seen, ["pushState"], "the places sheet opened");
				await browser.click("[data-sheet-close]");
				await browser.wait(`history.state?.p4sheet === undefined`);
				seen = await moved(page, seen, ["traverseTo"], "the places sheet closed");
				await browser.click("[data-place]");
				await browser.click(`[data-places-sheet] [data-crumb="${A}"]`);
				await at(page, `/w/${pi}/${A}?app=p4-test-app.app`);
				// The crumb keeps the app (at its root): nothing is resolved after the navigation.
				seen = await moved(page, seen, ["pushState", "replaceState"], "a crumb from the places sheet");
				await browser.click("[data-view-button]");
				await browser.click(`[data-view-sheet-workspace] [data-view-choice="view:p4-test-app.wide"]`);
				await at(page, `/w/${pi}/${A}?view=p4-test-app.wide`);
				seen = await moved(page, seen, ["pushState", "replaceState"], "a choice from the View sheet");
				await browser.click("[data-account-menu]");
				await browser.click(ACCOUNT_ME);
				await at(page, "/me");
				seen = await moved(page, seen, ["pushState", "replaceState"], "the account sheet's own page");
				await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
				await browser.wait(`document.querySelector("[data-corner-button]") !== null`);
				seen = (await historyMoves(page)).length;
				await browser.click("[data-corner-button]");
				await browser.click("[data-places-sheet] [data-account-me]");
				await at(page, "/me");
				await moved(page, seen, ["pushState", "replaceState"], "the corner sheet's own page");
			},
			{ viewport: PHONE },
		);
	});
});

/**
 * One flow end to end: from `start` (waiting for `ready`), `open` (a sheet or a menu) and `pick` land on `to` with one
 * entry more than before; Back is `start` with no sheet on it; Back again leaves the page's entries (the entry the
 * test's sign-in left before them).
 */
async function roundTrip(
	page: OpenedPage,
	flow: {
		readonly start: string;
		readonly ready: string;
		readonly open: string;
		readonly pick: string;
		readonly to: string;
	},
): Promise<void> {
	const { browser } = page;
	await page.open(flow.start);
	await browser.wait(`document.querySelector(${JSON.stringify(flow.ready)}) !== null`);
	const before = await browser.history();
	await browser.click(flow.open);
	await browser.click(flow.pick);
	await at(page, flow.to);
	const after = await browser.history();
	assert.deepEqual(
		[after.index, after.urls.length, after.urls.slice(0, before.index + 1)],
		[before.index + 1, before.index + 2, before.urls.slice(0, before.index + 1)],
		`${flow.pick}: one entry more`,
	);
	await browser.back();
	await at(page, flow.start);
	assert.deepEqual(
		[(await browser.history()).index, await browser.evaluate("history.state?.p4sheet ?? null")],
		[before.index, null],
		`${flow.pick}: Back`,
	);
	await browser.back();
	await browser.wait(`location.pathname === "/_p4/signed-in"`);
	assert.equal((await browser.history()).index, before.index - 1, `${flow.pick}: Back again leaves`);
}

// Mario on his phone, ERNDL-1271: Home, the account sheet, Your page, Back, Back showed Home twice.
describe("the chrome's history, end to end", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		const width = viewport.phone ? "a phone" : "a wide viewport";
		it(`Home, the account's own page, Back, Back leaves the page on ${width}`, async () => {
			await chromePage(
				"anna",
				(page) =>
					roundTrip(page, {
						start: "/?app=p4-test-app.global",
						ready: "[data-account-menu]",
						open: "[data-account-menu]",
						pick: ACCOUNT_ME,
						to: "/me",
					}),
				{ viewport },
			);
		});

		it(`Home, an app from the ${viewport.phone ? "places sheet" : "switcher"}, Back, Back leaves the page on ${width}`, async () => {
			await chromePage(
				"anna",
				(page) =>
					roundTrip(page, {
						start: "/?app=p4-test-app.global",
						ready: viewport.phone ? "[data-place]" : "[data-switcher]",
						open: viewport.phone ? "[data-place]" : "[data-switcher]",
						pick: viewport.phone
							? `[data-places-sheet] [data-switcher-app="p4-test-app.app"]`
							: `[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`,
						to: "/?pick=p4-test-app.app",
					}),
				{ viewport },
			);
		});

		it(`a workspace, a choice from the ${viewport.phone ? "View sheet" : "View menu"}, Back, Back leaves the page on ${width}`, async () => {
			await chromePage(
				"anna",
				(page, { pi, A, C }) =>
					roundTrip(page, {
						start: `/w/${pi}/${A}/${C}?app=p4-test-app.app`,
						ready: viewport.phone ? "[data-view-button]" : "[data-view-menu]",
						open: viewport.phone ? "[data-view-button]" : "[data-view-menu]",
						pick: `${viewport.phone ? "[data-view-sheet-workspace]" : "[data-view-popup]"} [data-view-choice="view:p4-test-app.wide"]`,
						to: `/w/${pi}/${A}/${C}?view=p4-test-app.wide`,
					}),
				{ viewport },
			);
		});
	}
});

// Astra, ERNDL-1271 follow-up round 1: a reload at a width that mounts no sheet had no coordinator to repair Forward.
describe("the chrome's history after a reload", { skip: BROWSER_SKIP }, () => {
	it("Forward onto a closed account sheet's entry, after a reload at the desktop's width, goes back to its base", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open("/me");
				await browser.wait(`document.querySelector("[data-account-menu]") !== null`);
				const base = (await browser.history()).index;
				await browser.click("[data-account-menu]");
				await browser.settled("[data-account-sheet]");
				await browser.size(DESKTOP);
				await browser.wait(
					`document.querySelector('[data-top-bar="desktop"]') !== null && !history.state?.p4sheet`,
				);
				assert.equal((await browser.history()).index, base);
				await browser.reload();
				await browser.wait(`document.querySelector("[data-account-menu]") !== null`);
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
		it(`Home${sheet ? " with the account sheet open" : ""}, /me typed, Back, Forward reaches /me`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					await page.open("/?app=p4-test-app.global");
					await browser.wait(`document.querySelector("[data-account-menu]") !== null`);
					const base = await browser.evaluate<string>("navigation.currentEntry.key");
					if (sheet) {
						await browser.click("[data-account-menu]");
						await browser.settled("[data-account-sheet]");
					}
					await browser.open(`${page.origin}/me`);
					await browser.wait(
						`location.pathname === "/me" && document.querySelector("[data-account-menu]") !== null`,
					);
					await browser.back();
					await browser.wait(
						`location.pathname === "/" && document.querySelector("[data-account-menu]") !== null`,
					);
					// A document restored from the back-forward cache still shows its sheet: its close goes back.
					if (await browser.evaluate(`document.querySelector("[data-account-sheet]") !== null`))
						await browser.click("[data-sheet-close]");
					await browser.wait(`navigation.currentEntry.key === ${JSON.stringify(base)}`);
					await browser.forward();
					await browser.wait(`location.pathname === "/me"`);
				},
				{ viewport: PHONE },
			);
		});
});

describe("the chrome's history moves, made when asked", { skip: BROWSER_SKIP }, () => {
	it("a menu's pick navigates in the task of its click, with no frame painted", async () => {
		await chromePage("anna", async (page) => {
			const { browser } = page;
			await page.open("/?app=p4-test-app.global");
			await browser.click("[data-account-menu]");
			await browser.settled("[data-account-popup]");
			await holdFrames(browser);
			assert.equal(
				await browser.evaluate(
					`(() => { document.querySelector("[data-account-me]").click(); return location.pathname; })()`,
				),
				"/me",
			);
		});
	});

	it("a sheet's entry is pushed in the task of its click, its sheet drawn with no frame painted, and a pick from it navigates in its click", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open("/?app=p4-test-app.global");
				await browser.wait(`document.querySelector("[data-account-menu]") !== null`);
				await holdFrames(browser);
				assert.equal(
					await browser.evaluate(
						`(() => { document.querySelector("[data-account-menu]").click(); return history.state?.p4sheet !== undefined; })()`,
					),
					true,
					"the sheet's entry pushed in the click's task",
				);
				// The frames still held: the sheet is drawn with none painted.
				await browser.wait(`document.querySelector("[data-account-sheet]") !== null`);
				assert.equal(
					await browser.evaluate(
						`(() => { document.querySelector("[data-account-sheet] [data-account-me]").click(); return location.pathname; })()`,
					),
					"/me",
				);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 polish round 2: an open menu followed the browser's Back onto another page.
	it("an open menu closes when the person goes Back", async () => {
		await chromePage("anna", async (page) => {
			const { browser } = page;
			await page.open("/?app=p4-test-app.global");
			await browser.click("[data-switcher]");
			await browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`);
			await at(page, "/?pick=p4-test-app.app");
			await browser.click("[data-account-menu]");
			await browser.settled("[data-account-popup]");
			await browser.back();
			await at(page, "/?app=p4-test-app.global");
			await browser.wait(`document.querySelector("[data-account-popup]") === null`);
		});
	});
});
