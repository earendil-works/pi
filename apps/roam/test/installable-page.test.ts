// The installable app in a browser (`src/installable.ts`, `src/web/public/sw.js`, the registration in
// `src/web/page.tsx`): Chromium reads the manifest without errors and names no installability error but its test
// context's (off the record), and the icons the manifest names load as images of their sizes; the page registers the
// worker, which takes the page over and keeps the page, the files it names and its stylesheets; after one visit, with
// the server gone and the browser's HTTP cache emptied, the page starts from the worker at the address it was at (home
// with a trailing slash, its app named), with its colours, and says it is offline; a full storage never takes a
// stylesheet's online answer away.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (the install, offline start and stylesheet cache)

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type OpenedPage, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { piSettings } from "./page-tools.ts";

/**
 * What the worker kept: "kept" once it holds the page, the base bundle the page names and the tokens, else what is
 * missing. Read once the worker controls the page: its install (all of it in `waitUntil`) ended before it activated
 * and claimed the page, so nothing is still on its way.
 */
const KEPT = `(async () => {
	const shell = await caches.match("/", { cacheName: "pi-roam-app-shell" });
	if (shell === undefined) return "no page";
	const script = /src="(\\/_chord\\/web\\/base\\.[^"]+)"/.exec(await shell.text())?.[1];
	if (script === undefined || (await caches.match(script)) === undefined) return "no base bundle";
	if ((await caches.match("/tokens.css", { cacheName: "pi-roam-app-shell", ignoreSearch: true })) === undefined) return "no tokens";
	return "kept";
})()`;

describe("the installable app in a browser", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("is installable: its manifest reads without errors and its icons load at their sizes", async () => {
		page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		await page.open(await piSettings(page));
		await page.browser.wait("navigator.serviceWorker.controller !== null");
		assert.equal(
			await page.browser.evaluate<string>(KEPT),
			"kept",
			"the page, its base bundle and its tokens kept by the install",
		);
		const manifest = (await page.browser.call("Page.getAppManifest")) as {
			readonly url: string;
			readonly errors: readonly { readonly message: string }[];
			readonly data?: string;
		};
		// The head test pins the cache version. Chromium must load the full URL the page links, query included.
		assert.equal(new URL(manifest.url).pathname, "/manifest.webmanifest");
		assert.equal(manifest.url, await page.browser.evaluate(`document.querySelector('link[rel="manifest"]').href`));
		assert.deepEqual(manifest.errors, []);
		const data = JSON.parse(manifest.data ?? "{}") as { name: string; icons: { src: string; sizes: string }[] };
		assert.equal(data.name, "Pi Roam");
		const { installabilityErrors } = (await page.browser.call("Page.getInstallabilityErrors")) as {
			readonly installabilityErrors: readonly { readonly errorId: string }[];
		};
		// Each test page's browser context is off the record, which Chromium's check names first and stops at; what it
		// would check next (the manifest's fields, an icon of 192 and of 512 that loads, a worker controlling the page)
		// is asserted here and in the next case.
		assert.deepEqual(
			installabilityErrors.map((error) => error.errorId),
			["in-incognito"],
			"Chromium names no installability error but the test's own context",
		);
		const sizes = await page.browser.evaluate<
			string[]
		>(`Promise.all(${JSON.stringify(data.icons.map((icon) => icon.src))}.map(async (src) => {
			const bitmap = await createImageBitmap(await (await fetch(src)).blob());
			return bitmap.width + "x" + bitmap.height;
		}))`);
		assert.deepEqual(
			sizes,
			data.icons.map((icon) => icon.sizes),
		);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	});

	it("after one visit starts from the worker offline, with its colours, and says it is offline", async () => {
		page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		// One visit, at home's address with a trailing slash route.ts reads as home's (no piece), its app named: drawn
		// offline at once, with no answer of the server's.
		const home = "/-/?app=pi.home.app";
		await page.open(home);
		await page.browser.wait("navigator.serviceWorker.controller !== null");
		assert.equal(
			await page.browser.evaluate<string>(KEPT),
			"kept",
			"the page, its base bundle and its tokens kept by the install",
		);
		await page.server.stop(context);
		// The day the browser keeps the stable files has passed.
		await page.browser.call("Network.enable");
		await page.browser.call("Network.clearBrowserCache");
		await page.open(home);
		await page.browser.wait(`document.querySelector("[data-connection]")?.dataset.connection === "waiting"`);
		assert.equal(
			await page.browser.evaluate(
				`document.querySelector("[data-connection] svg").checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
			),
			true,
			"the offline icon is visible",
		);
		assert.notEqual(
			await page.browser.evaluate<string>(
				`getComputedStyle(document.documentElement).getPropertyValue("--semantic-color-background-canvas").trim()`,
			),
			"",
			"the tokens apply offline after one visit",
		);
	});

	it("keeps a stylesheet's online answer when storage is full", async () => {
		page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		await page.open(await piSettings(page));
		await page.browser.wait("navigator.serviceWorker.controller !== null");
		await page.browser.evaluate(
			`(async () => (await caches.open("pi-roam-app-shell")).delete("/tokens.css", { ignoreSearch: true }))()`,
		);
		await page.browser.call("Storage.overrideQuotaForOrigin", { origin: page.origin, quotaSize: 1 });
		assert.equal(
			await page.browser.evaluate<string>(
				`fetch("/tokens.css", { cache: "no-store" }).then((r) => r.status + " " + r.headers.get("content-type"), (e) => e.name)`,
			),
			"200 text/css; charset=utf-8",
			"the network's stylesheet despite a full storage",
		);
	});
});
