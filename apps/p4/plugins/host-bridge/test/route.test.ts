// The page's route as the host sees it (`route.ts`, capability `route`) in Chromium (only when asked:
// `P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`): told only to a host naming it, in an app (`app-page.ts`); framed by the
// shell's stand-in (`shell-page.ts`), its reports, the shell's `navigate` (taken as the address spells it) and the
// history entries they make, Back off an entry at the same address among them.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { checkValue, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type Browser, DESKTOP } from "@earendil-works/p4/v1/testing";
import { PageMessage } from "../spec/schemas.ts";
import { VERSION } from "../spec/wire.ts";
import { AppPage, areas } from "./app-page.ts";
import { ShellPage } from "./shell-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

/**
 * A frame script making Chromium's listeners of `currententrychange` hear no traversal, as WebKit 26.5 tells a
 * cross-origin frame's Back by `popstate` alone; a traversal withheld marks the document.
 */
const WITHHOLD_TRAVERSALS = `const add = Navigation.prototype.addEventListener;
Navigation.prototype.addEventListener = function (type, listener, options) {
	if (type !== "currententrychange") return add.call(this, type, listener, options);
	const heard = (event) => {
		if (event.navigationType !== "traverse") return listener.call(this, event);
		document.documentElement.dataset.withheld = "traverse";
	};
	return add.call(this, type, heard, options);
};`;

describe("the page's route", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let browser: Browser;
	let app: AppPage;
	let shell: ShellPage;

	before(async () => {
		pi = await testPi(context);
		browser = pi.browser;
		app = new AppPage(pi);
		shell = await ShellPage.start(pi, context);
	}, BUILDS);

	after(async () => {
		await shell?.close();
		await pi?.close(context);
	});

	describe("in an app", () => {
		it("the app's values bring the page's route only to an app that speaks route", async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			assert.deepEqual(await browser.evaluate("window.__told"), []);
			await app.open(areas(DESKTOP.width), DESKTOP, { capabilities: ["pointer", "route"] });
			await app.ready();
			const told = await browser.evaluate<PageMessage[]>("window.__told");
			for (const message of told) assert.equal(checkValue(PageMessage, message), undefined, JSON.stringify(message));
			// The page's address, reported first: home as opened, or as the page named its screen already (`?app=`, a
			// replace in place that can land before the bridge's first report).
			const first = told[0];
			assert.ok(first?.kind === "route" && ["/", "/?app=pi.home.app"].includes(first.key), JSON.stringify(first));
			assert.deepEqual(first, { kind: "route", version: VERSION, key: first.key, title: "Pi", entry: "replace" });
		});
	});

	describe("framed", () => {
		beforeEach(() => shell.openShell());

		it("goes to the route the shell names in one new history entry, without a reload, and reports it; Back too; refuses a key of no route", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			await shell.inFrame(`document.documentElement.dataset.marker = "kept"`);
			const length = await shell.inFrame<number>("history.length");
			const consoleBefore = browser.console.length;
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "//evil.example/me", entry: "push" })`);
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" })`);
			await shell.posted(`m.kind === "route" && m.key === "/me?tab=1"`);
			assert.equal(await shell.inFrame("location.pathname + location.search"), "/me?tab=1");
			assert.equal(await shell.inFrame("document.documentElement.dataset.marker"), "kept", "no reload");
			// The page alone writes the joint history; the shell pushes nothing for a move in its Pi.
			assert.equal(await shell.inFrame("history.length"), length + 1, "one entry, the page's");
			await shell.reported("named no route of the page's", consoleBefore);
			await shell.inFrame("history.back()");
			await shell.posted(
				`m.kind === "route" && m.key === "/me" && window.__got.filter(({ data }) => data.message.kind === "route").length === 3`,
			);
			assert.equal(await shell.inFrame("location.pathname + location.search"), "/me");
			assert.equal(await shell.inFrame("document.documentElement.dataset.marker"), "kept", "no reload");
			const routes = (await shell.got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, ["/me replace", "/me?tab=1 push", "/me replace"]);
		});

		it("reports a route change in the page, a link and Back, once each", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" })`);
			await shell.posted(`m.kind === "route" && m.key === "/me?tab=1"`);
			// The switcher's π, Home, a link the page follows itself (the base's listener).
			await shell.frameWait(`document.querySelector("[data-switcher-pi]") !== null`);
			await shell.inFrame(`document.querySelector("[data-switcher-pi]").click()`);
			// Home names its app in place (the home app, a fresh Pi's default): a replace before Back.
			await shell.frameWait(`location.pathname + location.search === "/?app=pi.home.app"`);
			await shell.inFrame("history.back()");
			await shell.frameWait(`location.search === "?tab=1"`);
			// A later move's report comes after any second report of these.
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=2", entry: "push" })`);
			await shell.posted(`m.kind === "route" && m.key === "/me?tab=2"`);
			const routes = (await shell.got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, [
				"/me replace",
				"/me?tab=1 push",
				"/ push",
				"/?app=pi.home.app replace",
				"/me?tab=1 replace",
				"/me?tab=2 push",
			]);
		});

		it("reports a title of 256 code points whole, its last a surrogate pair", async () => {
			const title = `${"x".repeat(255)}\u{1f642}`;
			await shell.frameWait(`document.getElementById("root")?.firstElementChild != null`);
			await shell.inFrame(`document.title = ${JSON.stringify(title)}`);
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			const route = (await shell.got()).find(({ message }) => message.kind === "route")?.message;
			assert.equal(route?.kind === "route" ? route.title : undefined, title);
		});

		it("reports its route again for a navigate to where it already is", async () => {
			// The shell waits for a route to settle the move it asked for; nothing moves here.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			const length = await shell.inFrame<number>("history.length");
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me", entry: "push" })`);
			await browser.wait(`window.__got.filter(({ data }) => data.message.kind === "route").length === 2`);
			const routes = (await shell.got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, ["/me replace", "/me replace"]);
			assert.equal(await shell.inFrame("history.length"), length, "no new entry");
		});

		it("takes the shell's key as its address spells it: `/me?` at `/me` reports again, a key longer once encoded is refused", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			const length = await shell.inFrame<number>("history.length");
			const consoleBefore = browser.console.length;
			// 347 code points as sent, 2,052 characters as the address spells it (each `é` is `%C3%A9`).
			const long = `/me?q=${"é".repeat(341)}`;
			await browser.evaluate(
				`__post({ kind: "navigate", version: 1, key: ${JSON.stringify(long)}, entry: "push" })`,
			);
			await shell.reported("named no route of the page's", consoleBefore);
			assert.equal(await shell.inFrame("location.pathname + location.search"), "/me", "not moved");
			// An empty query is no query: the page is there already, so it reports its route again.
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?", entry: "push" })`);
			await browser.wait(`window.__got.filter(({ data }) => data.message.kind === "route").length === 2`);
			const routes = (await shell.got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, ["/me replace", "/me replace"]);
			assert.equal(await shell.inFrame("history.length"), length, "no new entry");
		});

		it("acknowledges the shell's way back to the route told last after the page stood at an address too long to report", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			// The page's own move, in place, to an address no key may be: not reported.
			await shell.inFrame(`history.replaceState(history.state, "", "/me?q=" + "a".repeat(2100))`);
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?", entry: "replace" })`);
			await shell.frameWait(`location.search === ""`);
			// A later move's report comes after the one owed for the way back.
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=next", entry: "push" })`);
			await shell.posted(`m.kind === "route" && m.key === "/me?tab=next"`);
			const routes = (await shell.got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, ["/me replace", "/me replace", "/me?tab=next push"]);
		});

		it("reports Back off an entry at the same address (a sheet's), and no state written in place", async () => {
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			await sameAddressBack();
		});

		it("takes the shell's route in place of its history entry when the shell says replace", async () => {
			// The shell names the entry; a replace adds none.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			const length = await shell.inFrame<number>("history.length");
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=3", entry: "replace" })`);
			await shell.posted(`m.kind === "route" && m.key === "/me?tab=3" && m.entry === "replace"`);
			assert.equal(await shell.inFrame("location.pathname + location.search"), "/me?tab=3");
			assert.equal(await shell.inFrame("history.length"), length, "no new entry");
		});

		it("reports a Back the browser tells by popstate alone", async () => {
			// WebKit 26.5 fires no currententrychange when a cross-origin frame goes Back. Here
			// Chromium's listeners of it hear no traversal, as there.
			await shell.withFrameScript(WITHHOLD_TRAVERSALS, async () => {
				await shell.openShell();
				await browser.evaluate("__hello()");
				await shell.posted(`m.kind === "ready"`);
				await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" })`);
				await shell.posted(`m.kind === "route" && m.key === "/me?tab=1"`);
				await shell.inFrame("history.back()");
				await shell.posted(
					`m.kind === "route" && m.key === "/me" && window.__got.filter(({ data }) => data.message.kind === "route").length === 3`,
				);
				assert.equal(await shell.inFrame("document.documentElement.dataset.withheld"), "traverse");
				// Back off an entry at the same address, told by popstate alone too.
				await sameAddressBack(["/me replace", "/me?tab=1 push", "/me replace"]);
			});
		});

		// Page audit round 2 (host bridge P1): the bridge heard such a Back, but the page drew the page it left, its
		// route and sheets listening to the entry change alone.
		it("draws the page a Back told by popstate alone goes to", async () => {
			await shell.withFrameScript(WITHHOLD_TRAVERSALS, async () => {
				await shell.openShell();
				await browser.evaluate("__hello()");
				await shell.posted(`m.kind === "ready"`);
				await shell.frameWait(`document.querySelector("[data-me]") !== null`);
				await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/", entry: "push" })`);
				await shell.frameWait(`document.querySelector("[data-home-app]") !== null`);
				await shell.inFrame("history.back()");
				await shell.frameWait(
					`document.querySelector("[data-me]") !== null && document.querySelector("[data-home-app]") === null`,
				);
				assert.equal(await shell.inFrame("document.documentElement.dataset.withheld"), "traverse");
			});
		});

		/**
		 * At `/me`, after the routes `before` (the first report alone by default): an entry pushed at the same address (as
		 * a sheet's is), a state written in place of it, then Back: the push and the Back each reported, the write not.
		 */
		async function sameAddressBack(before: readonly string[] = ["/me replace"]): Promise<void> {
			const routes = async () =>
				(await shell.got()).flatMap(({ message }) =>
					message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
				);
			await shell.inFrame(`history.pushState({ p4entry: crypto.randomUUID() }, "", "/me")`);
			await browser.wait(
				`window.__got.filter(({ data }) => data.message.kind === "route").length === ${before.length + 1}`,
			);
			await shell.inFrame(`history.replaceState(history.state, "", "/me")`);
			await shell.inFrame("history.back()");
			await browser.wait(
				`window.__got.filter(({ data }) => data.message.kind === "route").length === ${before.length + 2}`,
			);
			assert.deepEqual(await routes(), [...before, "/me push", "/me replace"]);
		}
	});
});
