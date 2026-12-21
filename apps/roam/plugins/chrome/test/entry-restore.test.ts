// A restore of the main area's position still waiting (`entry-scroll.ts`, `restore.ts`) in a browser: Back to an entry
// whose content comes after the page drew it waits for that content, also for an element placed further, a text grown
// in one, or an image loaded in one (each reached as its change is delivered); an entry left while its restore waits
// keeps the position waited for. Each case acts in the page as the view is drawn (`backTo`): the restore waits only its
// quiet time (its own cases: `restore.test.ts`); content moving under it: `entry-restore-moves.test.ts`; giving way:
// `entry-restore-yields.test.ts`. The views are `test/plugins/tall-view`'s (`tall-page.ts`). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { at, chromePage } from "./chrome-page.ts";
import { backTo, drawn, LOOKS, MAIN, PLUGINS, rowsAtMount, settingsOf, tall } from "./tall-page.ts";

describe("a restore of the main area's position waiting for the page's content", { skip: BROWSER_SKIP }, () => {
	it("keeps the position a restore waited for when the page leaves the entry first", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }) => {
				const { browser } = page;
				await backTo(page, [pi, A], 2000, 5, `goTo(${JSON.stringify(settingsOf([pi, A]))});`);
				await at(page, settingsOf([pi, A]));
				await rowsAtMount(browser, undefined);
				await browser.back();
				await at(page, tall([pi, A]));
				await drawn(browser, A);
				await browser.wait(`${MAIN}.scrollTop === 2000`);
			},
			{ viewport: DESKTOP, plugins: PLUGINS },
		);
	});

	for (const [width, viewport] of LOOKS) {
		it(`waits for content that comes after the page drew the entry (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					// The view drawn again with 5 rows: the main area can't reach the position yet.
					const drawnAt = await backTo<number>(
						page,
						[pi, A],
						2000,
						5,
						`const at = main.scrollTop; await rows(100); return at;`,
					);
					assert.equal(drawnAt, 0, "short content: nothing to scroll");
					await page.browser.wait(`${MAIN}.scrollTop === 2000`);
				},
				{ viewport, plugins: PLUGINS },
			);
		});
	}

	// Astra, review rounds 2 and 3: an element placed further, a text grown in one, or an image loaded in one extends the
	// main area with no size the restore watched changing.
	// The position read as the change is delivered, after the restore's own listener (Astra, review round 11: the
	// retry at the quiet time's end reached it too, half a second later): a size observer of the test's own, or the
	// image's load heard after the restore's.
	const delivered = `new Promise((done) => {
		const watch = new MutationObserver(() => {
			watch.disconnect();
			done(main.scrollTop);
		});
		watch.observe(mark, { attributes: true, characterData: true, subtree: true });
	})`;
	const loaded = `new Promise((done) => main.addEventListener("load", () => done(main.scrollTop), { capture: true, once: true }))`;
	for (const [change, top, script, at] of [
		["an element placed further", 1500, `mark.style.top = "4000px"`, delivered],
		["a text grown in an element placed absolutely", 1700, `mark.firstChild.data = "x\\n".repeat(200)`, delivered],
		[
			"an image loaded in an element placed absolutely",
			1900,
			// Loaded lazily: after the element came, as an image fetched from afar does.
			`mark.append(Object.assign(new Image(), {
				style: "display: block",
				loading: "lazy",
				src: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="4000"/>'),
			}))`,
			loaded,
		],
	] as const) {
		it(`waits for ${change}`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					// Rows enough to scroll some way: the main area's scrollbar is there already, so a size of the main area
					// that changes as it comes (classic scrollbars) tells the restore nothing; and the restore's own first
					// sizes taken (`observed`), none of them coming after the change.
					const reached = await backTo<number>(
						page,
						[pi, A],
						top,
						30,
						`await observed();
						const mark = document.querySelector("[data-tall-mark]");
						const at = ${at};
						${script};
						return await at;`,
					);
					assert.equal(reached, top, `the restore moved at the change: ${change}`);
				},
				{ viewport: DESKTOP, plugins: PLUGINS },
			);
		});
	}
});
