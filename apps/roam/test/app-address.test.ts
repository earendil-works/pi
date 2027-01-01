// The page's addresses without the installed app's prefix (`src/api/v1/shared/app-prefix.ts`, `pageAddress`), and that the
// service worker, which imports nothing, names the same prefix. What the window writes: page-history.test.ts.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { APP_PREFIX, CHROMIUM_ON_ANDROID, pageAddress } from "../src/api/v1/shared/app-prefix.ts";

describe("the installed app's prefix", () => {
	it("is no part of the page's address", () => {
		for (const [written, address] of [
			["/pwa/", "/"],
			["/pwa", "/"],
			["/pwa?app=a.b", "/?app=a.b"],
			["/pwa/-/x?app=a.b", "/-/x?app=a.b"],
			["/pwa/at/w/s1?from=a.b", "/at/w/s1?from=a.b"],
			["/pwa/w/pi/s1/-/~space/x", "/w/pi/s1/-/~space/x"],
			["/pwa/x/acme.polls/next?a=1", "/x/acme.polls/next?a=1"],
		] as const)
			assert.equal(pageAddress(written), address, written);
	});

	it("leaves every other address as it is", () => {
		for (const address of ["/", "/?next=/pwa/", "/w/pwa/x", "/pwax/y", "/w/pi?app=a.b&modal=pi.chrome.me"])
			assert.equal(pageAddress(address), address);
	});

	it("stays on an address the server answers nothing at, which it would without it", () => {
		for (const path of [
			"/_pi-roam/invite/inv.s3cret",
			"/%5Fpi-roam/invite/",
			"/_p4/a",
			"//x",
			"/pwa/x",
			"/%78/a",
			"/wx",
		])
			assert.equal(pageAddress(`/pwa${path}`), `/pwa${path}`);
	});

	it("is Chromium's on Android, told by its name or its platform", () => {
		const linux =
			"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
		for (const [is, browser] of [
			[
				true,
				"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/159.0.0.0 Mobile Safari/537.36 Linux armv81",
			],
			[true, `${linux} Linux armv81`],
			[false, `${linux} Linux x86_64`],
			[false, "Mozilla/5.0 (Android 15; Mobile; rv:147.0) Gecko/147.0 Firefox/147.0 Linux armv81"],
			[
				false,
				"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.2 Safari/605.1.15 MacIntel",
			],
			[
				false,
				"Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1 iPhone",
			],
		] as const)
			assert.equal(CHROMIUM_ON_ANDROID.test(browser), is, browser);
	});

	it("is the one the service worker names", async () => {
		const worker = await readFile(new URL("../src/web/public/sw.js", import.meta.url), "utf8");
		assert.ok(worker.includes(`const APP = "${APP_PREFIX}";`));
	});
});
