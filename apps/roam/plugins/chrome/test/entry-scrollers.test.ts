// The scrollers inside the main area per history entry (`scrollers.ts`, through `entry-scroll.ts`) in a browser: a
// view's own pane (`test/plugins/tall-view`'s, `data-tall-pane`: an ordinary element with `overflow: auto`, nothing
// asked of the view) scrolled, the page stepping elsewhere (the view unmounts), then Back: the pane, a new element, is
// where it was left from its first frame on, the main area too; a reload keeps it as well. The kept record read back
// from session storage: `scrollers.test.ts`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type Browser } from "@earendil-works/pi-roam/v1/testing";
import { beforeLoad } from "../../../test/transcript-page.ts";
import { at, chromePage } from "./chrome-page.ts";
import { drawn, go, LOOKS, MAIN, PLUGINS, scroll, settingsOf, tall } from "./tall-page.ts";

/** The view's own pane. */
const PANE = `document.querySelector("[data-tall-pane]")`;

/**
 * Starts sampling the pane's position at every frame for a second once the page's current entry changes; each
 * sample its position (null: not drawn) and whether it is the node first drawn. `window.samples` once done.
 */
const SAMPLE_AFTER_STEP = `void (() => {
	window.samples = undefined;
	navigation.addEventListener("currententrychange", () => {
		const samples = [];
		let first;
		const start = performance.now();
		const frame = () => {
			const pane = ${PANE};
			if (pane !== null && first === undefined) first = pane;
			samples.push([pane === null ? null : pane.scrollTop, pane === null || pane === first]);
			if (performance.now() - start < 1000) requestAnimationFrame(frame);
			else window.samples = samples;
		};
		frame();
	}, { once: true });
})()`;

/** Turns the mouse wheel over `selector` by `deltaY` pixels; where its scroller rests then. */
async function wheelOver(browser: Browser, selector: string, deltaY: number): Promise<number> {
	const box = await browser.box(selector);
	await browser.call("Input.dispatchMouseEvent", {
		type: "mouseWheel",
		x: box.x + box.width / 2,
		y: box.y + box.height / 2,
		deltaX: 0,
		deltaY,
	});
	const at = `document.querySelector(${JSON.stringify(selector)}).scrollTop`;
	await browser.wait(`${at} > 0`);
	// At rest: the same over three frames (a wheel turn scrolls smoothly); about 5 s at most.
	const still = `new Promise((done) => { const top = ${at}; requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(${at} === top)))); })`;
	for (let tries = 0; !(await browser.evaluate<boolean>(still)); tries++)
		if (tries === 100) throw new Error(`${selector} never came to rest`);
	return browser.evaluate<number>(at);
}

/** Has the tall views drawn from now on draw their own pane. */
async function withPane(browser: Browser): Promise<void> {
	await browser.evaluate(`void (document.documentElement.dataset.tallWithPane = "")`);
}

describe("the scrollers inside the main area per history entry", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of LOOKS)
		it(`puts a view's own pane back at Back, from its first frame, and at a reload (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					await page.open(tall([pi, A]));
					await drawn(browser, A);
					await withPane(browser);
					// Drawn anew with its pane: the views read the root's mark as they mount.
					await go(page, settingsOf([pi, A]));
					await browser.back();
					await at(page, tall([pi, A]));
					await browser.wait(`${PANE} !== null`);
					// Scrolled as a person does: a wheel turn over it.
					const top = await wheelOver(browser, "[data-tall-pane]", 300);
					assert.ok(top > 0, "the pane scrolled");
					await scroll(browser, 1000);
					await browser.wait(`${MAIN}.scrollTop === 1000`);
					await go(page, settingsOf([pi, A]));
					assert.equal(await browser.evaluate(`${PANE} === null`), true, "the view unmounted");
					await browser.evaluate(SAMPLE_AFTER_STEP);
					await browser.back();
					await browser.wait("window.samples !== undefined");
					const samples = await browser.evaluate<[number | null, boolean][]>("window.samples");
					const shown = samples.filter(([top]) => top !== null);
					assert.ok(shown.length > 0, "the pane drawn after Back");
					assert.deepEqual(
						shown.filter(([at, same]) => at !== top || !same),
						[],
						"where it was left in every frame, one node",
					);
					await browser.wait(`${MAIN}.scrollTop === 1000`);
					// The reloaded document's view draws its pane too: the mark set as its root element comes.
					await beforeLoad(
						browser,
						`new MutationObserver((_, watch) => { if (document.documentElement === null) return; document.documentElement.dataset.tallWithPane = ""; watch.disconnect(); }).observe(document, { childList: true })`,
					);
					await browser.reload();
					await drawn(browser, A);
					// Within a few pixels: the pane, put back as it is drawn, is moved by the browser's scroll anchoring as the
					// reloaded page's lines settle (measured: 2 px).
					await browser.wait(`Math.abs(${PANE}?.scrollTop - ${top}) <= 4 && ${MAIN}.scrollTop === 1000`);
				},
				{ viewport, plugins: PLUGINS },
			);
		});
});
