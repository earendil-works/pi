// The installed app's window on Android (an app's display mode and Chrome's name for Android, both faked: no test can
// install an app), over whole loads, which only a full page makes: Pi's page and a plugin's own pages
// (`test/plugins/own-pages`), however one leads to the next, stay under the app's prefix, also after a reload; a download
// and a frame come as they do without it; the end of a sign-in, whose pages have no address there, leads back under it.
// In a tab every address is the page's own, also one under the prefix; one the server answers nothing at stays as it is.
// The manifest the page names: Android's in Chromium there, everybody else's in every other browser.
// roam-test: service worker (it keeps a load under the app's prefix)

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	type Browser,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
} from "@earendil-works/pi-roam/v1/testing";
import { pageSession } from "../src/api/v1/testing/browser.ts";
import { ANDROID } from "./worker-scope.ts";

/** Run before each document's own scripts: the window is an app's. */
const STANDALONE = `const real = matchMedia.bind(window);
window.matchMedia = (query) =>
	/display-mode/.test(query) ? { matches: query === "(display-mode: standalone)" } : real(query);`;

const PAGES = "/x/roam-test-own-pages";

/** What is pressed on the plugin's page, and where it leads. */
const STEPS = [
	["relative", `${PAGES}/next?by=relative`],
	["absolute", `${PAGES}/next?by=absolute`],
	["assign", `${PAGES}/next?by=assign`],
	["post", `${PAGES}/done?by=post&a=1`],
	["redirect", `${PAGES}/done?by=redirect`],
	["home", "/?app=pi.home.app"],
] as const;

/** Makes the service worker of `browser`'s page, already at work, run as Chrome's on Android. */
async function workerOnAndroid(browser: Browser): Promise<void> {
	const worker = (await browser.callBrowser("Target.getTargets")) as {
		readonly targetInfos: readonly {
			readonly targetId: string;
			readonly type: string;
			readonly browserContextId: string;
		}[];
	};
	const { targetId } = worker.targetInfos.find(
		(one) => one.type === "service_worker" && one.browserContextId === browser.context,
	)!;
	const { sessionId } = (await browser.callBrowser("Target.attachToTarget", { targetId })) as {
		readonly sessionId: string;
	};
	// Its answer goes nowhere, so it says itself that it ran: a cache the page sees too.
	const expression = `Object.defineProperty(self.navigator, "userAgent", { value: ${JSON.stringify(ANDROID)} });
caches.open("test-android");`;
	const message = JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression } });
	await browser.callBrowser("Target.sendMessageToTarget", { sessionId, message });
	await browser.evaluate(`(async () => { while (!(await caches.has("test-android"))); })()`);
}

describe("the installed app's window on Android", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** Home in the app's window on Android (or, `prefix` empty, in a tab there), its worker at work. */
	async function opened(prefix: string): Promise<OpenedPage> {
		page = await openPage({ plugins: ["test/plugins/own-pages"], as: owner, viewport: PHONE }, context);
		await page.browser.call("Emulation.setUserAgentOverride", { userAgent: ANDROID });
		if (prefix !== "") await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: STANDALONE });
		await page.open(`${prefix}/`);
		await at(page, `${prefix}/?app=pi.home.app`);
		await page.browser.wait("navigator.serviceWorker.controller !== null");
		await workerOnAndroid(page.browser);
		return page;
	}

	/** Waits until `page` loaded at `address`. */
	const at = ({ browser }: OpenedPage, address: string) =>
		browser.wait(
			`document.readyState === "complete" && location.pathname + location.search === ${JSON.stringify(address)}`,
		);

	for (const [where, prefix] of [
		["the app", "/pwa"],
		["a tab", ""],
	] as const) {
		it(`every way from page to page stays ${prefix === "" ? "outside the prefix" : "under it"} in ${where}`, async () => {
			const page = await opened(prefix);
			for (const [id, address] of STEPS) {
				await page.open(`${prefix}${PAGES}/`);
				await page.browser.evaluate(`document.getElementById("${id}").click()`);
				await at(page, prefix + address);
				await page.browser.reload();
				await at(page, prefix + address);
			}
			// The page's own addresses, loaded under the prefix in both.
			for (const address of ["/at/w/nobody", "/-/?app=pi.chrome.plugins"]) {
				await page.open(`/pwa${address}`);
				await at(page, prefix + address);
			}
			// Shown as an address of nothing, never as the one that would redeem the invite, also by a reload.
			for (let load = 0; load < 2; load++) {
				await page.open("/pwa/_pi-roam/invite/inv.s3cret");
				await page.browser.wait(`document.body.innerText.includes("There is nothing at this address.")`);
				assert.equal(await page.browser.evaluate("location.pathname"), "/pwa/_pi-roam/invite/inv.s3cret");
			}
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		});
	}

	it("a page that moved its address out of the prefix comes back under it with a reload", async () => {
		const page = await opened("/pwa");
		await page.open(`/pwa${PAGES}/`);
		await page.browser.evaluate(`document.getElementById("push").click()`);
		await at(page, `${PAGES}/next?by=push`);
		await page.browser.reload();
		await at(page, `/pwa${PAGES}/next?by=push`);
	});

	it("a plugin's page keeps its frame and its download", async () => {
		const page = await opened("/pwa");
		const { browser } = page;
		await page.open(`/pwa${PAGES}/`);
		await browser.wait(`document.querySelector("iframe").contentDocument?.title === "framed"`);
		const devtools = await pageSession(browser);
		const download = Promise.withResolvers<string>();
		devtools.onEvent(({ method, params }) => {
			if (method !== "Page.downloadWillBegin") return;
			const { url, suggestedFilename } = params as { readonly url: string; readonly suggestedFilename: string };
			download.resolve(`${new URL(url).pathname} ${suggestedFilename}`);
		});
		await devtools.call("Page.enable", {});
		await browser.evaluate(`document.getElementById("download").click()`);
		assert.equal(await download.promise, `/pwa${PAGES}/file own-pages.txt`);
		devtools.close();
		await at(page, `/pwa${PAGES}/`);
	});

	it("a sign-in link followed there signs it in and leads back under the prefix", async () => {
		const page = await opened("/pwa");
		const { browser, server } = page;
		await browser.evaluate(`localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)})`);
		await page.open("/pwa/");
		await browser.wait(`document.body.innerText.includes("Signed out")`);
		await at(page, "/pwa/");
		const commands = (await server.host.registry(ServerCommands, context)).value;
		const link = new URL((await commands.get("owner-link")!.run(context)) as string);
		await browser.evaluate(`location.assign(${JSON.stringify(link.pathname + link.hash)})`);
		await at(page, "/pwa/?app=pi.home.app");
		assert.notEqual(await browser.evaluate(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`), null);
	});
});

describe("the manifest the page names", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	const LINUX =
		"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
	const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.2 Safari/605.1.15";
	const FIREFOX = "Mozilla/5.0 (Android 15; Mobile; rv:147.0) Gecko/147.0 Firefox/147.0";

	it("is Android's in Chromium there, also in its desktop mode, everybody else's in every other browser", async () => {
		page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		const { browser } = page;
		const named = async (userAgent: string, platform: string, path: string) => {
			await browser.call("Emulation.setUserAgentOverride", { userAgent, platform });
			await page!.open(path);
			const { url } = (await browser.call("Page.getAppManifest")) as { readonly url: string };
			return new URL(url).pathname;
		};
		assert.equal(await named(ANDROID, "Linux armv81", "/"), "/manifest-android.webmanifest");
		assert.equal(await named(LINUX, "Linux armv81", "/"), "/manifest-android.webmanifest", "its desktop mode");
		assert.equal(await named(LINUX, "Linux x86_64", "/"), "/manifest.webmanifest", "a desktop");
		assert.equal(
			await named(MAC, "MacIntel", "/"),
			"/manifest.webmanifest",
			"a Mac, or an iPad, which says it is one",
		);
		assert.equal(await named(FIREFOX, "Linux armv81", "/"), "/manifest.webmanifest", "Firefox on Android");
		assert.equal(await named(LINUX, "Linux x86_64", "/pwa/"), "/manifest.webmanifest", "a tab under the prefix");
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: STANDALONE });
		assert.equal(await named(LINUX, "Linux x86_64", "/"), "/manifest.webmanifest", "an app outside the prefix");
		assert.equal(
			await named(LINUX, "Linux x86_64", "/pwa/"),
			"/manifest.webmanifest",
			"nor does a link move one there",
		);
		assert.equal(await browser.evaluate("location.pathname"), "/", "it takes the prefix off");
		assert.equal(
			await named(ANDROID, "Linux armv81", "/pwa/"),
			"/manifest-android.webmanifest",
			"the app on Android",
		);
	});
});
