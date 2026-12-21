// The viewport's form (`src/api/v1/web/viewport.ts`, `/v1/web`'s `useNarrowViewport`), in a browser on the base probe
// (`test/plugins/base-probe/`): one media query for the page, made at its first use, read by every render and
// listened on by every subscriber (renders that have nothing to do with the viewport make none); the form exact at
// 48rem both ways; an unmounted reader's listener removed and collected. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/pi-roam/v1/testing";

/**
 * What the page runs before its own scripts: every `matchMedia` of the 48rem query counted, with weak references to
 * its `change` listeners and the counts of adds and removes (`window.viewportQueries`).
 */
const COUNT_QUERIES = `{
	const native = matchMedia.bind(window);
	const counts = (window.viewportQueries = { made: 0, added: 0, removed: 0, listeners: [] });
	window.matchMedia = (text) => {
		const query = native(text);
		if (text !== "(width < 48rem)") return query;
		counts.made++;
		const add = query.addEventListener.bind(query);
		const remove = query.removeEventListener.bind(query);
		query.addEventListener = (type, listener, ...rest) => {
			if (type === "change") {
				counts.added++;
				counts.listeners.push(new WeakRef(listener));
			}
			return add(type, listener, ...rest);
		};
		query.removeEventListener = (type, listener, ...rest) => {
			if (type === "change") counts.removed++;
			return remove(type, listener, ...rest);
		};
		return query;
	};
}`;

/** Its counts now, with how many listeners are still alive. */
const COUNTS = `({ made: viewportQueries.made, added: viewportQueries.added, removed: viewportQueries.removed,
	alive: viewportQueries.listeners.filter((listener) => listener.deref() !== undefined).length })`;

describe("the viewport's form", { skip: BROWSER_SKIP }, () => {
	// Astra and Opus, rw-1311v round 1: a new media query for every render.
	it("one media query for the page, also over renders that change nothing; exact at 48rem; a reader gone is collected", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: { ...DESKTOP, width: 767 },
			},
			context,
		);
		const { browser } = page;
		try {
			await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: COUNT_QUERIES });
			await page.open("/w/pi?probe=viewport");
			await browser.wait(`document.querySelector('[data-viewport="phone"]') !== null`);
			await browser.evaluate(
				`(async () => { for (let i = 0; i < 80; i++) { document.querySelector("[data-viewport]").click(); await Promise.resolve(); } })()`,
			);
			await browser.wait(`document.querySelector('[data-count="80"]') !== null`);
			assert.equal((await browser.evaluate<{ made: number }>(COUNTS)).made, 1, "one query, made once");
			await browser.size({ ...DESKTOP, width: 768 });
			await browser.wait(`document.querySelector('[data-viewport="wide"]') !== null`);
			await browser.size({ ...DESKTOP, width: 767 });
			await browser.wait(`document.querySelector('[data-viewport="phone"]') !== null`);
			await browser.click("[data-viewport-unmount]");
			await browser.wait("viewportQueries.added === viewportQueries.removed");
			await browser.call("HeapProfiler.collectGarbage");
			await browser.call("HeapProfiler.collectGarbage");
			const counts = await browser.evaluate<{ made: number; alive: number }>(COUNTS);
			assert.deepEqual(
				{ made: counts.made, alive: counts.alive },
				{ made: 1, alive: 0 },
				"the reader's listener gone",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
