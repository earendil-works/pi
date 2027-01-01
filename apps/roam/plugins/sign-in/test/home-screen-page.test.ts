// Pi on an iPhone's home screen, in a browser that says it is one (`home-screen-page.ts`, the base's
// `home-screen-head.ts`): the whole way over full page loads, which only real pages make. The page with the steps makes
// a start only at a press (its own, or the one on Pi's page), and puts it into a manifest made on the page; the icon's
// address signs it in and opens Pi, its secret out of the address before a plugin's script runs and in no history
// entry; at a later start it just opens Pi; signed out, with its start used, Pi's page says how to get a new one, beside
// what plugins draw there; a start signs in no browser. What an iPhone
// itself does (the icon, its own storage, Safari's sheet) no test can.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, HOME_SCREEN_PATH, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type OpenedPage, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { SignIns } from "../contract.server.ts";

const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1";

/** Before each document's own scripts: the page runs from an icon while the tab's window is named so. */
const ICON = `if (window.name === "icon") {
	Object.defineProperty(Navigator.prototype, "standalone", { value: true });
	const real = matchMedia.bind(window);
	window.matchMedia = (query) => (query === "(display-mode: standalone)" ? { matches: true } : real(query));
}`;

const KEPT = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

/** The one section the page shows. */
const shows = (id: string) =>
	`document.readyState === "complete" && [...document.querySelectorAll("section")].filter((each) => !each.hidden).map((each) => each.id).join() === ${JSON.stringify(id)}`;

describe("Pi on an iPhone's home screen", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	let token: string;

	beforeEach(async () => {
		page = await openPage({ plugins: ["test/plugins/head-probe"], as: owner, viewport: PHONE }, context);
		const { browser } = page;
		await browser.call("Emulation.setUserAgentOverride", { userAgent: IPHONE, acceptLanguage: "en" });
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: ICON });
		const me = await page.server.host.root((ctx) => owner(page.server, ctx), context);
		const signIns = await page.server.host.get(SignIns, {}, context);
		const args = { ...me, provider: "test", subject: me.person, label: "Safari", kind: "browser" } as const;
		({ token } = await signIns.issue(args, context));
		await page.open("/_pi-roam/signed-in");
		await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
	});

	afterEach(() => page.close(context));

	/** The manifest the page with the steps made. */
	const manifest = () =>
		page.browser.evaluate<Record<string, string>>(
			`JSON.parse(decodeURIComponent(document.querySelector("link[rel=manifest]").href.split(",").slice(1).join(",")))`,
		);

	/** The address of a new icon. */
	async function iconAddress(): Promise<string> {
		await page.open(HOME_SCREEN_PATH);
		await page.browser.click("#begin");
		await page.browser.wait(shows("steps"));
		return (await manifest()).start_url!;
	}

	/** From here on the tab is an icon with storage of its own. */
	async function asIcon(): Promise<void> {
		await page.browser.evaluate(`window.name = "icon"; localStorage.clear(); sessionStorage.clear()`);
	}

	/** Goes to an icon's address: its page moves on before it is loaded, so nothing waits for that. */
	const start = (address: string) => page.browser.evaluate(`location.assign(${JSON.stringify(address)})`);

	/** Waits until Pi's page is there, signed in. */
	const inPi = () => page.browser.wait(`location.search === "?app=pi.home.app" && ${KEPT} !== null`);

	it("makes no start before the press, then one in a manifest made on the page", async () => {
		const { browser, server } = page;
		await page.open(HOME_SCREEN_PATH);
		await browser.wait(shows("ask"));
		assert.equal(await browser.evaluate(`document.querySelector("link[rel=manifest]")`), null);
		await browser.click("#begin");
		await browser.wait(shows("steps"));
		const { id, scope, start_url, display, name } = await manifest();
		const origin = `http://127.0.0.1:${server.port}`;
		assert.deepEqual([id, scope, display, name], [`${origin}/`, `${origin}/`, "standalone", "Pi Roam"]);
		assert.match(start_url!, new RegExp(`^${origin}/#home-screen=[\\w-]{43}$`));
		const secret = start_url!.split("=")[1];
		assert.equal(await browser.evaluate(`(location.href + document.body.innerHTML).includes("${secret}")`), false);
		assert.deepEqual(browser.errors, []);
	});

	it("shows the steps at once after the press on Pi's own page, and not after that", async () => {
		const { browser } = page;
		// Not over Home: a new Pi's opens a sheet of its own over the settings a moment later.
		await page.open("/?app=pi.chrome.plugins&modal=pi.chrome.me/pi-this-device");
		await browser.wait(`document.querySelector("[data-home-screen-show]") !== null`);
		await browser.settled("[data-me]");
		await browser.click("[data-home-screen-show]");
		await browser.wait(`location.pathname === ${JSON.stringify(HOME_SCREEN_PATH)} && ${shows("steps")}`);
		await browser.reload();
		await browser.wait(shows("ask"));
	});

	it("keeps the steps readable above Safari's Share sheet on the smallest iPhone, in every language", async () => {
		const { browser } = page;
		// An iPhone SE in Safari, whose page starts 20 px down and whose sheet opens 285 px down (seen on iOS 26.5).
		await browser.size({ width: 375, height: 553, phone: true });
		for (const language of ["en", "de", "es", "fr", "ja", "ko", "zh-Hans", "zh-Hant"]) {
			await page.open(`${HOME_SCREEN_PATH}?language=${language}`);
			await browser.click("#begin");
			await browser.wait(shows("steps"));
			const bottoms = await browser.evaluate<number[]>(
				`document.fonts.ready.then(() => [...document.querySelectorAll("#steps li")].map((step) => step.getBoundingClientRect().bottom))`,
			);
			assert.ok(bottoms[1]! < 285 - 20, `${language}: ${bottoms.join()}`);
		}
	});

	it("keeps the steps beside Safari's Share sheet on the smallest iPad", async () => {
		const { browser } = page;
		// An iPad mini, whose sheet hangs from the top right, 350 px from the left (seen on iOS 26.5).
		await browser.size({ width: 744, height: 1024, phone: true });
		await page.open(HOME_SCREEN_PATH);
		await browser.click("#begin");
		await browser.wait(shows("steps"));
		const right = await browser.evaluate<number>(`document.querySelector("#steps ol").getBoundingClientRect().right`);
		assert.ok(right < 350, String(right));
	});

	it("asks to sign in first where nobody is, and is for an iPhone or iPad alone", async () => {
		const { browser } = page;
		await browser.evaluate("localStorage.clear()");
		await page.open(HOME_SCREEN_PATH);
		await browser.wait(shows("signed-out"));
		await browser.call("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/149" });
		await browser.reload();
		await browser.wait(shows("elsewhere"));
	});

	it("signs the icon in at its first start and just opens Pi at the next, its secret kept nowhere", async () => {
		const { browser, server } = page;
		const address = await iconAddress();
		const secret = address.split("=")[1]!;
		await asIcon();
		await start(address);
		await inPi();
		const own = await browser.evaluate<string>(KEPT);
		assert.notEqual(own, token, "a sign-in of its own");
		assert.equal(await browser.evaluate("location.pathname"), "/");
		// Again, as an iPhone opens it each time: no request for a sign-in, the same one kept.
		await page.open("/_pi-roam/signed-in");
		await start(address);
		await inPi();
		assert.equal(await browser.evaluate(KEPT), own);
		for (const where of [
			"location.href",
			"JSON.stringify(navigation.entries().map(({ url }) => url))",
			"window.seenByPlugin",
		]) {
			const text = await browser.evaluate<string>(where);
			assert.ok(text.includes("127.0.0.1") && !text.includes(secret), `${where}: ${text}`);
		}
		assert.equal(
			await browser.evaluate(
				`JSON.stringify({ ...localStorage, ...sessionStorage }).includes(${JSON.stringify(secret)})`,
			),
			false,
		);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	});

	it("takes the secret out of the address in a browser too, and signs nobody in there", async () => {
		const { browser } = page;
		const address = await iconAddress();
		await browser.evaluate("localStorage.clear()");
		await start(address);
		await browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
		assert.equal(await browser.evaluate(`location.hash + String(${KEPT})`), "null");
		await asIcon();
		await page.open("/_pi-roam/signed-in");
		await start(address);
		await inPi();
	});

	/** Pi's page signed out as an icon shows it: our way into Safari, and a plugin's own way to sign in. */
	const signedOutIcon = () =>
		page.browser.wait(
			`location.pathname + location.hash === "/" && document.querySelector("[data-home-screen-safari]")?.getAttribute("href") === ` +
				`${JSON.stringify(`x-safari-http://127.0.0.1:${page.server.port}${HOME_SCREEN_PATH}`)} && ` +
				`document.getElementById("passkey")?.checkVisibility() === true`,
		);

	it("says how to get a new icon once it is signed out, beside what plugins draw on that page", async () => {
		const { browser } = page;
		const address = await iconAddress();
		await asIcon();
		await start(address);
		await inPi();
		await browser.evaluate("localStorage.clear()");
		await page.open("/_pi-roam/signed-in");
		await start(address);
		await signedOutIcon();
		assert.equal(await browser.evaluate(`document.body.innerText.includes("Open a sign-in link")`), false);
	});

	it("says so too where it has no start, and when it is signed out while it is open", async () => {
		const { browser } = page;
		await asIcon();
		await start("/");
		await signedOutIcon();
		await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
		await page.open("/_pi-roam/signed-in");
		await start("/");
		await inPi();
		await browser.evaluate("localStorage.clear(); location.reload()");
		await browser.wait(`document.querySelector("[data-home-screen-safari]") !== null`);
	});

	it("signs in no browser that somebody's start was opened in, and leaves it good", async () => {
		const { browser } = page;
		const address = await iconAddress();
		await browser.evaluate("localStorage.clear()");
		await start(`${HOME_SCREEN_PATH}open${address.slice(address.indexOf("#")).replace("home-screen=", "")}`);
		await browser.wait(`location.pathname === "/" && document.getElementById("root")?.firstElementChild != null`);
		assert.equal(await browser.evaluate(KEPT), null, "nobody signed in");
		await asIcon();
		await page.open("/_pi-roam/signed-in");
		await start(address);
		await inPi();
	});

	it("leaves a plugin's own app alone: signed out, Pi's page there says it as before", async () => {
		await asIcon();
		for (const address of ["/-/?app=x.own", "/?app=x.own", "/#x.own"]) {
			await page.open("/_pi-roam/signed-in");
			await page.open(address);
			await page.browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
			assert.equal(
				await page.browser.evaluate(
					`String(document.documentElement.hidden || document.querySelector("[data-home-screen-safari]") !== null)`,
				),
				"false",
				address,
			);
		}
	});

	it("keeps the start while Pi doesn't answer, and signs in at Try again", async () => {
		const { browser } = page;
		const address = await iconAddress();
		await asIcon();
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `const real = fetch; let isFirst = true;
window.fetch = (...args) => (isFirst && String(args[0]).endsWith("/open") ? ((isFirst = false), Promise.reject(new TypeError())) : real(...args));`,
		});
		await start(address);
		await browser.wait(shows("failed"));
		await browser.click("#retry");
		await inPi();
	});
});
