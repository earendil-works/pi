// The installable app in a browser (`src/installable.ts`, `src/web/public/sw.js`, the registration in
// `src/web/page.tsx`): Chromium reads the manifest without errors and names no installability error but its test
// context's (off the record), and the icons the manifest names load as images of their sizes; the page registers the worker, which takes the page over and keeps the
// page and the files it names; with the server gone, the page starts from the worker, draws the chrome and says it is
// offline. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type OpenedPage, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "./until.ts";

/**
 * Whether the worker controls the page and keeps the page with the base bundle it names (a promise: polled with
 * `eventually`, since `wait` takes a promise for a truthy value).
 */
const KEPT = `(async () => {
	if (navigator.serviceWorker.controller === null) return false;
	const shell = await caches.match("/", { cacheName: "p4-app-shell" });
	if (shell === undefined) return false;
	const script = /src="(\\/_chord\\/web\\/base\\.[^"]+)"/.exec(await shell.text())?.[1];
	return script !== undefined && (await caches.match(script)) !== undefined;
})()`;

describe("the installable app in a browser", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("is installable: its manifest reads without errors and its icons load at their sizes", async () => {
		page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		await page.open("/me");
		await page.browser.wait("navigator.serviceWorker.controller !== null");
		await eventually(
			() => page!.browser.evaluate<boolean>(KEPT),
			(kept) => kept,
		);
		const manifest = (await page.browser.call("Page.getAppManifest")) as {
			readonly url: string;
			readonly errors: readonly { readonly message: string }[];
			readonly data?: string;
		};
		assert.equal(manifest.url, `${page.origin}/manifest.webmanifest`);
		assert.deepEqual(manifest.errors, []);
		const data = JSON.parse(manifest.data ?? "{}") as { name: string; icons: { src: string; sizes: string }[] };
		assert.equal(data.name, "Pi");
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

	it("starts from the worker with the server gone, draws the chrome and says it is offline", async () => {
		page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		await page.open("/me");
		await page.browser.wait("navigator.serviceWorker.controller !== null");
		await eventually(
			() => page!.browser.evaluate<boolean>(KEPT),
			(kept) => kept,
		);
		await page.server.stop(context);
		await page.open("/me");
		await page.browser.wait(`document.querySelector("[data-connection]")?.dataset.connection !== undefined`);
		const shown = await page.browser.evaluate<{ readonly state: string; readonly visible: boolean }>(`(() => {
			const chip = document.querySelector("[data-connection]");
			return { state: chip.dataset.connection, visible: chip.checkVisibility({ visibilityProperty: true, opacityProperty: true }) };
		})()`);
		assert.notEqual(shown.state, "connected");
		assert.equal(shown.visible, true, "the connection chip shows");
	});
});
