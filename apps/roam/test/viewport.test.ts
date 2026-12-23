// The page's form (`src/api/v1/web/viewport.ts`, `/v1/web`'s `useNarrowViewport` and the root's `data-phone`), in a
// browser on the base probe (`test/plugins/base-probe/`): one media query for the page, made at its first use, read by
// every render and listened on by every subscriber (renders that have nothing to do with the viewport make none); the
// form exact at 48rem both ways, a phone's however it is held and whatever its keyboard takes, a tablet's and a
// desktop's by their width alone; an unmounted reader's listener removed and collected. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`. And in every stylesheet: none asks for the form by itself.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/pi-roam/v1/testing";

/**
 * What the page runs before its own scripts: every `matchMedia` of the form's query counted, with weak references to
 * its `change` listeners and the counts of adds and removes (`window.viewportQueries`).
 */
const COUNT_QUERIES = `{
	const native = matchMedia.bind(window);
	const counts = (window.viewportQueries = { made: 0, added: 0, removed: 0, listeners: [] });
	window.matchMedia = (text) => {
		const query = native(text);
		if (!text.startsWith("(width < 48rem)")) return query;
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

describe("the page's form", { skip: BROWSER_SKIP }, () => {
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
			// The root's mark listens for the page's life.
			await browser.wait("viewportQueries.added === viewportQueries.removed + 1");
			await browser.call("HeapProfiler.collectGarbage");
			await browser.call("HeapProfiler.collectGarbage");
			const counts = await browser.evaluate<{ made: number; alive: number }>(COUNTS);
			assert.deepEqual(
				{ made: counts.made, alive: counts.alive },
				{ made: 1, alive: 1 },
				"the reader's listener gone",
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("a phone keeps its form turned and over its keyboard; a tablet's and a desktop's follow the width", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		const { browser } = page;
		try {
			await page.open("/w/pi?probe=viewport");
			/** Shows the page `width` by `height` on a `screen` ("touch": worked by a finger), and waits for its form. */
			const shows = async (what: string, view: Size, screen: Size, touch: boolean, form: "phone" | "wide") => {
				await browser.call("Emulation.setTouchEmulationEnabled", { enabled: touch });
				// Both sizes in one: Chromium tells no list of a change of the screen alone, which no phone's turn is.
				await browser.call("Emulation.setDeviceMetricsOverride", {
					...view,
					screenWidth: screen.width,
					screenHeight: screen.height,
					deviceScaleFactor: 1,
					mobile: touch,
				});
				await browser.wait(`innerWidth === ${view.width} && innerHeight === ${view.height}`);
				// The change is told in the frame that lays the new size out, and drawn by the next.
				await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
				assert.deepEqual(
					await browser.evaluate(
						`({ components: document.querySelector("[data-viewport]").dataset.viewport, styles: document.documentElement.hasAttribute("data-phone") ? "phone" : "wide" })`,
					),
					{ components: form, styles: form },
					what,
				);
			};
			const upright = { width: 402, height: 874 };
			const turned = { width: 874, height: 402 };
			await shows("a desktop", DESKTOP, { width: 1920, height: 1080 }, false, "wide");
			await shows("a low desktop window", { width: 900, height: 400 }, { width: 1920, height: 1080 }, false, "wide");
			await shows(
				"a narrow desktop window",
				{ width: 500, height: 900 },
				{ width: 1920, height: 1080 },
				false,
				"phone",
			);
			await shows(
				"a desktop's zoomed screen",
				{ width: 853, height: 480 },
				{ width: 853, height: 480 },
				false,
				"wide",
			);
			await shows("a phone", upright, upright, true, "phone");
			// iOS gives the screen as held upright always, Android as it is held (both measured).
			await shows("a phone held sideways, iOS", turned, upright, true, "phone");
			await shows("a phone held sideways over its keyboard", { width: 874, height: 122 }, upright, true, "phone");
			await shows(
				"a phone held sideways, Android",
				{ width: 915, height: 360 },
				{ width: 915, height: 412 },
				true,
				"phone",
			);
			// An iPad mini, the smallest: its sizes as its web view gave them.
			const tablet = { width: 756, height: 1158 };
			await shows("a tablet sideways", { width: 1158, height: 756 }, tablet, true, "wide");
			await shows("a tablet sideways over its keyboard", { width: 1158, height: 272 }, tablet, true, "wide");
			await shows("a tablet's low window", { width: 800, height: 486 }, tablet, true, "wide");
			await shows("a tablet's narrow window", { width: 663, height: 486 }, tablet, true, "phone");
			await shows("a tablet upright, narrower than 48rem", tablet, tablet, true, "phone");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

/** A size in CSS pixels. */
type Size = { readonly width: number; readonly height: number };

describe("the stylesheets", () => {
	// The rule written out in a stylesheet would drift from the components' (a turned phone's rows would be the desktop's).
	it("ask for the page's form by the root's mark, never by the width", () => {
		const root = join(import.meta.dirname, "..");
		const found = globSync("{plugins,src,docs/recipes}/**/*.css", { cwd: root }).flatMap((file) =>
			[...readFileSync(join(root, file), "utf8").matchAll(/@media[^{]*\b(?:48rem|47\.\d+rem|768px|767\S*px)[^{]*/g)]
				// Any phone is worked by touch, so beside a coarse pointer the width alone says the same.
				.filter(([query]) => !/, \(pointer: coarse\)\s*$/.test(query))
				.map(([query]) => `${file}: ${query.trim()}`),
		);
		assert.deepEqual(found, []);
	});
});
