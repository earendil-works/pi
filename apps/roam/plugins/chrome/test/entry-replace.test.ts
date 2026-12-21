// The main area's position over a replace (`entry-scroll.ts`) in a browser: a replace takes no position (none written),
// so many of them push out no entry's; a replace keeping what draws the main area (a view writing its piece in place)
// hands the restore waiting and the position on to the new entry, also when a step leaves it in the same task, when the
// view writes it as it mounts (before the frame drew the entry), and for an entry drawn already, and at an address
// whose query a link encoded; a replace putting another view or target in place hands nothing on, and after a
// whole-page view the main view put in its place starts at the top. Each restore case acts in the page as the view is
// drawn (`backTo`). The views are `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { chromePlugin } from "../plugin.ts";
import { at, chromePage, pathTo } from "./chrome-page.ts";
import {
	backTo,
	drawn,
	go,
	goTo,
	LISTENING,
	MAIN,
	PLUGINS,
	position,
	redirectTo,
	rowsAtMount,
	scroll,
	settingsOf,
	tall,
} from "./tall-page.ts";

describe("the main area's position over a replace", { skip: BROWSER_SKIP }, () => {
	// Astra, review round 2: a replace keeps the entry's key, so a restore waiting went on for the page put in its place.
	it("restores nothing to a page put in place of another, also while a restore waits", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				// C drawn with 5 rows too, then with 100, while A's restore would still wait.
				const after = await backTo<number>(
					page,
					[pi, A],
					2000,
					5,
					`redirectTo(${JSON.stringify(tall([pi, A, C]))});
					await appeared('[data-tall="${C}"][data-tall-listening]');
					dispatchEvent(new CustomEvent("tall-view.rows", { detail: 100 }));
					await appeared('[data-tall="${C}"] [data-tall-row="99"]');
					await observed(document.querySelector('[data-tall="${C}"]'));
					return main.scrollTop;`,
				);
				assert.equal(after, 0, "a replacement page is not restored");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 11: the many replaces below keep what draws the main area, whose positions move on: a replace
	// putting another view in place pins that a replace takes none.
	it("takes no position for a replace", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(LISTENING);
				const writes = await browser.evaluate<number>(`(async () => {
					let writes = 0;
					const write = Storage.prototype.setItem;
					Storage.prototype.setItem = function (name, value) {
						if (name === ${JSON.stringify(chromePlugin.id("scroll"))}) writes++;
						return write.call(this, name, value);
					};
					const replaced = new Promise((done) => navigation.addEventListener("currententrychange", done, { once: true }));
					${redirectTo(pathTo([pi, A], "?view=roam-test-tall-view.other"))};
					await replaced;
					Storage.prototype.setItem = write;
					return writes;
				})()`);
				assert.equal(writes, 0, "a replace takes no position");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Opus, review round 4: each replace took a position for the entry replaced, and enough of them pushed out the
	// positions of entries Back still reaches.
	it("keeps an entry's position over many replaces of a later entry", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				await page.open(tall([pi, A]));
				await drawn(browser, A);
				await scroll(browser, 850);
				await go(page, tall([pi, A, C]));
				await drawn(browser, C);
				await scroll(browser, 0);
				// Each in a task of its own, the frame's arrival at each drawn in between, as a view's picks come.
				for (let step = 0; step < 101; step++) await browser.evaluate(redirectTo(tall([pi, A, C])));
				await browser.back();
				await at(page, tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 850`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 9: a phone's corner sheet picks the main view in place of the whole-page view (a replace of
	// `?view=`), which kept the offset the main area held under it.
	it("starts at the top after a whole-page view also when a replace puts the main view in its place", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const { browser } = page;
				// The entry below is another page (C's): a replace giving the entry the address of the one below goes back
				// to that entry instead, which puts its own position back (page-history.ts).
				await page.open(tall([pi, A, C]));
				await drawn(browser, C);
				await scroll(browser, 900);
				await go(page, pathTo([pi, A], "?view=roam-test-tall-view.whole"));
				await browser.wait(`document.querySelector('[data-area="page"] [data-tall-row="99"]') !== null`);
				await browser.evaluate(redirectTo(tall([pi, A])));
				await browser.wait(`document.querySelector('[data-area="main"] [data-tall-row="99"]') !== null`);
				assert.equal(await position(browser), 0, "after a whole-page view put out by a replace, the top");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// A view writing its route in place as it mounts is a replace keeping what draws the main area (the address but its
	// piece): Back still puts it where it was left. A replace putting another view or target in place carries nothing
	// (below).
	it("carries a restore waiting over a view writing its piece in place", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				// The same restore goes on (Astra, review round 11: a new one to the position moved over reached it too): the
				// main area's scroll anchoring stays off over the replace.
				const flips = await backTo<boolean[]>(
					page,
					[pi, A],
					2050,
					5,
					`await appeared('[data-tall="${A}"][data-tall-listening]');
					const flips = [];
					const watch = new MutationObserver((records) => {
						for (const record of records)
							if (record.attributeName === "data-restoring") flips.push(main.dataset.restoring !== undefined);
					});
					watch.observe(main, { attributes: true });
					dispatchEvent(new CustomEvent("tall-view.piece", { detail: "x" }));
					await appeared('[data-tall="${A}"][data-tall-piece="x"]');
					watch.disconnect();
					await rows(100);
					return flips;`,
				);
				assert.deepEqual(flips, [], "the restore went on over the replace");
				assert.match(await browser.evaluate<string>("location.pathname"), /\/-\/x$/, "the piece written in place");
				await browser.wait(`${MAIN}.scrollTop === 2050`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 9: a step in the task of the replace left the replacing entry before the frame drew it.
	it("carries the position over a view writing its piece in place, for a later Back, also left in the same task", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await backTo(
					page,
					[pi, A],
					2100,
					5,
					`
					await appeared('[data-tall="${A}"][data-tall-listening]');
					dispatchEvent(new CustomEvent("tall-view.piece", { detail: "x" }));
					goTo(${JSON.stringify(settingsOf([pi, A]))});`,
				);
				await at(page, settingsOf([pi, A]));
				await rowsAtMount(browser, undefined);
				await browser.back();
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 2100`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, adaptation review round 1: a link encoding the view's id (its `.` as `%2E`) has another query than the
	// address the view writes in place, which spells it out.
	it("carries the position over a view writing its piece in place at an address whose query a link encoded", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await page.open(pathTo([pi, A], "?view=roam-test-tall-view%2Etall"));
				await drawn(browser, A);
				await browser.wait(`document.querySelector('[data-tall="${A}"][data-tall-listening]') !== null`);
				await scroll(browser, 2100);
				// Left in the task of the replace, before the frame drew the new entry: only a position handed on is kept.
				await browser.evaluate(
					`void (dispatchEvent(new CustomEvent("tall-view.piece", { detail: "x" })), ${goTo(settingsOf([pi, A]))})`,
				);
				await at(page, settingsOf([pi, A]));
				await browser.back();
				await browser.wait(`location.search === "?view=roam-test-tall-view.tall"`);
				await drawn(browser, A);
				assert.equal(await position(browser), 2100, "the position the encoded address's entry left");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Astra, review round 10: a view writing its piece from a layout effect as it mounts replaced the entry before the
	// frame drew it, which handed nothing on.
	it("carries the position over a view writing its piece in place as it mounts, before the frame drew the entry", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await backTo(
					page,
					[pi, A],
					2230,
					5,
					`await rows(100);`,
					`document.documentElement.dataset.tallPieceAtMount = "x";`,
				);
				assert.match(await browser.evaluate<string>("location.pathname"), /\/-\/x$/, "the piece written in place");
				await browser.wait(`${MAIN}.scrollTop === 2230`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	// Opus, review round 10: an arrival drawn already is handed on too, so the position the page leaves it at is its own.
	it("keeps the position of an entry drawn, then put in place by a view writing its piece, and left in the same task", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				// All rows at once: the restore reaches 2250 at the arrival; the person's position is 2300 when the page leaves.
				await backTo(
					page,
					[pi, A],
					2250,
					100,
					`await appeared('[data-tall="${A}"][data-tall-listening]');
					main.scrollTop = 2300;
					dispatchEvent(new CustomEvent("tall-view.piece", { detail: "x" }));
					goTo(${JSON.stringify(settingsOf([pi, A]))});`,
				);
				await at(page, settingsOf([pi, A]));
				await rowsAtMount(browser, undefined);
				await browser.back();
				await drawn(browser, A);
				assert.match(
					await browser.evaluate<string>("location.pathname"),
					/\/-\/x$/,
					"Back to the entry put in place",
				);
				await browser.wait(`${MAIN}.scrollTop === 2300`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	it("carries nothing over a replace putting another view in place", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const after = await backTo<number>(
					page,
					[pi, A],
					2150,
					5,
					`
					redirectTo(${JSON.stringify(pathTo([pi, A], "?view=roam-test-tall-view.other"))});
					await appeared('[data-tall="${A}"][data-tall-listening]');
					await rows(100);
					return main.scrollTop;`,
				);
				assert.equal(after, 0, "a view put in place is not restored");
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});
});
