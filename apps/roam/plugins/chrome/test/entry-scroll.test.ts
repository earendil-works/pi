// The main area's scroll position per history entry (`entry-scroll.ts`) in a browser: Back and Forward put the main
// area where each entry was left, as the browser put the document, both ways (a push keeps the position the main area
// has); the position is the one the entry had when the page left it, also when it was scrolled in the same task; a page
// the person leaves before it drew takes no position, and the entry the page goes back to is restored; nor does an
// entry the frame never drew (two steps in one task); after a whole-page view a new entry starts at the top; a reload
// puts its entry back and keeps every other entry's position; the sideways position too; a Back told by `popstate` alone
// (WebKit's cross-origin frame) restores it as well, also between entries of one address (off a sheet's entry, a jump
// back to an earlier one, a redirect onto the entry below), told both ways. Replaces:
// `entry-replace.test.ts`; pages loading: `entry-loading.test.ts`; a restore still waiting: `entry-restore.test.ts`,
// `entry-restore-moves.test.ts`, `entry-restore-yields.test.ts`; the focus: `entry-focus.test.ts`; an apply of the
// chrome: `entry-scroll-apply.test.ts`. The views are `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { WITHHOLD_TRAVERSALS } from "../../../test/held-traversals.ts";
import { gatedFrames, gateFrames, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { frames } from "../../../test/transcript-page.ts";
import { at, chromePage, pathTo } from "./chrome-page.ts";
import {
	drawn,
	go,
	goTo,
	LISTENING,
	LOOKS,
	MAIN,
	PLUGINS,
	position,
	redirectTo,
	SETTINGS_DRAWN,
	scroll,
	settingsOf,
	tall,
} from "./tall-page.ts";

describe("the main area's position per history entry", { skip: BROWSER_SKIP }, () => {
	// Astra, review round 1: Back from a page still loading found the entry it went to taken already.
	it("restores the entry Back goes to from a page that never drew", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await recordFrames(page);
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 1000);
				await browser.wait(LISTENING);
				await gateFrames(page, "pi.things.locate");
				await browser.evaluate(goTo(tall([pi, A, C])));
				await gatedFrames(page);
				await at(page, tall([pi, A, C]));
				// The person scrolls while C loads (the frame keeping A's page drawn): Back has to put A's position back.
				await scroll(browser, 0);
				await browser.back();
				await at(page, tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 1000`);
				await releaseFrames(page);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	for (const [width, viewport] of LOOKS) {
		it(`puts it back on Back and Forward where each entry was left; a push keeps it (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C }) => {
					const { browser } = page;
					await page.open(tall([pi, A]));
					await drawn(browser, A);
					await scroll(browser, 500);
					// A push to the same view at another piece: a new entry, the page drawn as it is. (A push to the address
					// shown makes no entry: page-history.ts.)
					const first = await browser.evaluate<number>("navigation.currentEntry.index");
					await browser.wait(LISTENING);
					await browser.evaluate(goTo(pathTo([pi, A], "/-/x?view=roam-test-tall-view.tall")));
					await browser.wait(`navigation.currentEntry.index === ${first + 1}`);
					assert.equal(await position(browser), 500, "a push keeps the position");
					await scroll(browser, 100);
					await go(page, tall([pi, A, C]));
					await drawn(browser, C);
					await scroll(browser, 300);
					await go(page, settingsOf([pi, A]));
					await browser.back();
					await at(page, tall([pi, A, C]));
					await drawn(browser, C);
					await browser.wait(`${MAIN}.scrollTop === 300`);
					await browser.back();
					await drawn(browser, A);
					await browser.wait(`${MAIN}.scrollTop === 100`);
					await browser.back();
					await browser.wait(`${MAIN}.scrollTop === 500`);
					await browser.forward();
					await browser.wait(`${MAIN}.scrollTop === 100`);
					await browser.forward();
					await at(page, tall([pi, A, C]));
					await drawn(browser, C);
					await browser.wait(`${MAIN}.scrollTop === 300`);
					assert.equal(await browser.evaluate("scrollY"), 0, "the document never scrolls");
				},
				{ viewport, plugins: PLUGINS },
			);
		});
	}

	// Page audit round 2 (host bridge P1): WebKit tells a cross-origin frame's Back by `popstate` alone; the main area's
	// entry is read again as the page draws the address that Back reached (the route follows `popstate`).
	it("puts it back on a Back told by popstate alone", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WITHHOLD_TRAVERSALS });
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 500);
				await browser.wait(LISTENING);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				await scroll(browser, 300);
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 500`);
				assert.equal(await browser.evaluate("document.documentElement.dataset.withheld"), "traverse");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Opus, base59 M1 recheck: Back off a sheet's entry lands at the same address, so the frame draws nothing new; told by
	// `popstate` alone, the main area kept the sheet's entry, and the position scrolled after it was lost.
	it("keeps the position scrolled after a Back off a sheet told by popstate alone", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WITHHOLD_TRAVERSALS });
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 500);
				await browser.wait(LISTENING);
				const base = await browser.evaluate<number>("navigation.currentEntry.index");
				await browser.click("[data-account]");
				await browser.wait(`navigation.currentEntry.index === ${base + 1}`);
				await browser.back();
				await browser.wait(`navigation.currentEntry.index === ${base}`);
				await browser.wait(`document.documentElement.dataset.withheld === "traverse"`);
				await scroll(browser, 900);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 900 || ${MAIN}.scrollTop === 500`);
				assert.equal(await position(browser), 900, "the position scrolled after the sheet's Back");
			},
			{ viewport: PHONE, plugins: PLUGINS },
		);
	});

	// Live on an iPhone: a flick still gliding as the drawer opens. The place was kept as it opened, and the link in it takes
	// the drawer's entry, which keeps nothing.
	it("keeps where the page under a sheet went on to, left by a step that takes the sheet's place", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 500);
				await browser.wait(LISTENING);
				// A sheet's entry and a link that takes its place, as the page writes them (`useSheet`, `navigate`).
				await browser.evaluate(`history.pushState({ ...history.state, roamSheet: {} }, "")`);
				await frames(browser);
				await scroll(browser, 516);
				await browser.evaluate(
					`history.replaceState({ roamEntry: crypto.randomUUID() }, "", ${JSON.stringify(tall([pi, A, C]))})`,
				);
				await drawn(browser, C);
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop >= 500`);
				assert.equal(await position(browser), 516, "where it came to rest");
			},
			{ viewport: PHONE, plugins: PLUGINS },
		);
	});

	// Astra, base59 M1 recheck: a traversal to an earlier entry of the same address (a jump back over another page, a
	// redirect onto the entry below) draws nothing new either; the entry it reaches owns its position.
	for (const told of ["both", "popstate"] as const)
		for (const kind of ["jump", "fold"] as const)
			it(`puts back an earlier entry of the same address (${kind}, told ${told === "both" ? "both ways" : "by popstate alone"})`, async () => {
				await chromePage(
					"anna",
					async (page, { pi, A, C }) => {
						const { browser } = page;
						if (told === "popstate")
							await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WITHHOLD_TRAVERSALS });
						await page.open(tall([pi, A]));
						await drawn(browser, A);
						await browser.wait(LISTENING);
						const first = await browser.evaluate<string>("navigation.currentEntry.id");
						await scroll(browser, 500);
						if (kind === "jump") {
							await go(page, tall([pi, A, C]));
							await drawn(browser, C);
							await go(page, tall([pi, A]));
						} else await go(page, pathTo([pi, A], "/-/x?view=roam-test-tall-view.tall"));
						await drawn(browser, A);
						await scroll(browser, 300);
						const back = kind === "jump" ? "history.go(-2)" : redirectTo(tall([pi, A]));
						await browser.evaluate(
							`window.popped = false; addEventListener("popstate", () => { window.popped = true; }, { once: true }); ${back}`,
						);
						await browser.wait(`window.popped && navigation.currentEntry.id === ${JSON.stringify(first)}`);
						if (told === "popstate")
							assert.equal(await browser.evaluate("document.documentElement.dataset.withheld"), "traverse");
						assert.equal(await position(browser), 500, "the first entry's position");
					},
					{ viewport: DESKTOP, plugins: PLUGINS },
				);
			});

	// Astra, review round 2: positions kept in the frame's memory were gone after a reload of another entry.
	it("keeps every entry's position over a reload of another", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 800);
				await go(page, settingsOf([pi, A]));
				await browser.reload();
				await browser.wait(SETTINGS_DRAWN);
				await browser.back();
				await at(page, tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 800`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	it("puts the main area back after a reload, as the browser put the document", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 600);
				await browser.reload();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 600`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 2: the offset the main area kept under a whole-page view came back on the next view.
	it("starts a new entry at the top after a whole-page view", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 900);
				await go(page, pathTo([pi, A], "?view=roam-test-tall-view.whole"));
				await browser.wait(`document.querySelector('[data-area="page"] [data-tall-row="99"]') !== null`);
				await go(page, tall([pi, A]));
				await browser.wait(`document.querySelector('[data-area="main"] [data-tall-row="99"]') !== null`);
				assert.equal(await position(browser), 0, "after a whole-page view, the top");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Opus, review round 6: a second step in the task of a first leaves an entry the frame never drew; the main area's
	// position then is no entry's.
	it("takes no position for an entry the frame never drew, two steps in one task", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(LISTENING);
				await browser.evaluate(
					`${MAIN}.scrollTop = 750; ${goTo(tall([pi, A, C]))}; ${MAIN}.scrollTop = 300; ${goTo(settingsOf([pi, A]))}`,
				);
				await at(page, settingsOf([pi, A]));
				await browser.back();
				await at(page, tall([pi, A, C]));
				await drawn(browser, C);
				await browser.back();
				await at(page, tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 750`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 1: a scroll's event comes with the next frame, after a push in the same task.
	it("takes the position the entry has when the page leaves it, also scrolled in the same task", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(LISTENING);
				await browser.evaluate(`${MAIN}.scrollTop = 700; ${goTo(settingsOf([pi, A]))}`);
				await at(page, settingsOf([pi, A]));
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 700`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 1: the main area scrolls sideways too, and the browser restored both.
	it("puts the sideways position back too", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(settingsOf([pi, A]));
				await browser.wait(SETTINGS_DRAWN);
				await browser.evaluate(`void (document.documentElement.dataset.tallSideways = "")`);
				await go(page, tall([pi, A]));
				await browser.wait(`document.querySelector("[data-tall-wide]") !== null`);
				await browser.evaluate(`void (${MAIN}.scrollLeft = 420)`);
				await go(page, settingsOf([pi, A]));
				await browser.back();
				await browser.wait(`document.querySelector("[data-tall-wide]") !== null`);
				await browser.wait(`${MAIN}.scrollLeft === 420`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});
});
