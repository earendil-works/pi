// The page's head scripts (`PageHeadScripts`, `src/server.ts`): in the page's head in plugin order, before the base's
// own stylesheets and scripts, no tag of their sources in the HTML, an `always` one before the head's read of its
// sign-in (it runs signed in or not), the `signedOut` ones after it; in a browser, those run only while the head read
// no sign-in, each verbatim and strict as written, one that throws or removes its own element leaving the
// next; the page's entry follows the head's read (a token turning up after it leaves the page signed out with its
// scripts; a token gone after it loads the page again, signed out with its scripts); while the server starts, a page
// asked for waits for them, and a start that fails after reading them leaves no page. That the next page follows an
// apply is `test/server.test.ts`'s.

import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { contribute, defineFacet, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { Http, WorkerRunnerWraps } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, Browser, person, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { HEAD_SIGNED_OUT } from "../src/app.ts";
import { PLUGINS } from "../src/install.ts";
import { held, manifestOf, pageHtml, scriptPlugin, starting, written } from "./support.ts";

/**
 * A script that removes its own element, marks it ran (`window.__ran`), keeps a text with tags in it, says whether it
 * ran strict, and throws.
 */
const A = `"use strict";
document.currentScript.remove();
window.__ran = [...(window.__ran ?? []), "a"];
window.__text = "</SCRIPT> <!--<script>";
window.__strict = (function () { return this === undefined; })();
throw new Error("a fails, b still runs");`;

/** A script that marks it ran, then keeps the token a test planted (`window.__plant`): another tab signing in. */
const B = `window.__ran = [...(window.__ran ?? []), "b"];
if (window.__plant !== undefined) localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, window.__plant);`;

/** A script run on every page, signed in or not. */
const C = `window.__always = true;`;

/**
 * A test server started with the plugins `a-script` (A) and `b-script` (B), run while signed out, and `c-script` (C),
 * run always, in its user root; closed after `t`.
 */
async function withScripts(t: TestContext): Promise<TestServer> {
	const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-head-scripts-"));
	for (const [name, source, when] of [
		["a-script", A, "signedOut"],
		["b-script", B, "signedOut"],
		["c-script", C, "always"],
	] as const) {
		await written(join(dataDir, "plugins", name, "plugin.json"), manifestOf(name));
		await written(join(dataDir, "plugins", name, "server.ts"), scriptPlugin(name, source, when));
	}
	const running = await testServer({ dataDir }, context);
	t.after(() => running.close(context));
	return running;
}

/** A browser on a page of `running` with the scripts, and a token of Anna's sign-in; closed after `t`. */
async function opened(t: TestContext): Promise<{ running: TestServer; browser: Browser; token: string }> {
	const running = await withScripts(t);
	const browser = await Browser.start();
	t.after(() => browser.close());
	const token = running.token(await person(running, { name: "Anna" }, context));
	return { running, browser, token };
}

const SIGNED_OUT = `document.querySelector(".pi-roam-signed-out") !== null`;

/** Keeps `token` as the page's sign-in in the origin's storage of the browser's page. */
function signIn(browser: Browser, token: string): Promise<unknown> {
	return browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
}

describe("the page's head scripts in the page's HTML", () => {
	it("go into the head in plugin order, before the base's own stylesheets and scripts", async (t) => {
		const page = await pageHtml((await withScripts(t)).port);
		const a = page.indexOf('window.__ran = [...(window.__ran ?? []), \\"a\\"]');
		const b = page.indexOf('window.__ran = [...(window.__ran ?? []), \\"b\\"]');
		assert.ok(a > 0 && b > a, "a's before b's");
		assert.ok(b < page.indexOf("<link"), "before the base's own stylesheets and scripts");
	});

	it("put an always one before the head's read of its sign-in, the signed-out ones after it", async (t) => {
		const page = await pageHtml((await withScripts(t)).port);
		const always = page.indexOf("window.__always = true;");
		const read = page.indexOf(`if (localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) === null) {\n`);
		const a = page.indexOf('window.__ran = [...(window.__ran ?? []), \\"a\\"]');
		assert.ok(always > 0 && read > always && a > read, `always ${always}, the read ${read}, a ${a}`);
	});

	it("carry no tag of their sources into the HTML", async (t) => {
		const page = await pageHtml((await withScripts(t)).port);
		assert.ok(page.includes("a fails, b still runs"), "a's source is in the page");
		assert.ok(!page.includes("</SCRIPT>") && !page.includes("<!--<script>"), "no tag of a source reaches the HTML");
	});
});

describe("the scripts of a page with no sign-in in a browser", { skip: BROWSER_SKIP }, () => {
	it("run only while the page's head read no sign-in", async (t) => {
		const { running, browser, token } = await opened(t);
		await browser.open(`http://127.0.0.1:${running.port}/`);
		await browser.wait(SIGNED_OUT);
		assert.deepEqual(await browser.evaluate("window.__ran"), ["a", "b"], "ran in a page with no sign-in");
		await signIn(browser, token);
		await browser.open(`http://127.0.0.1:${running.port}/`);
		await browser.wait(`document.getElementById("root").firstElementChild !== null`);
		assert.equal(await browser.evaluate("window.__ran === undefined"), true, "none ran with a sign-in");
	});

	it("run each verbatim, strict as written", async (t) => {
		const { running, browser } = await opened(t);
		await browser.open(`http://127.0.0.1:${running.port}/`);
		await browser.wait(SIGNED_OUT);
		assert.equal(await browser.evaluate("window.__text"), "</SCRIPT> <!--<script>", "a ran verbatim");
		assert.equal(await browser.evaluate("window.__strict"), true, "a ran strict, as written");
	});

	// Astra, base review round 3: each script was put after the one before, so one that removed its own element left
	// the next nowhere to go.
	it("leave the next to run whatever one does: it throws, it removes its own element", async (t) => {
		const { running, browser } = await opened(t);
		await browser.open(`http://127.0.0.1:${running.port}/`);
		await browser.wait(SIGNED_OUT);
		assert.deepEqual(await browser.evaluate("window.__ran"), ["a", "b"], "b ran after a removed itself and threw");
	});

	// Astra, base review round 2 (must): the head and the page's entry each read the token, and another tab could sign
	// in or out between the two reads.
	it("keep the page signed out when a token turns up after the head read none: the entry follows the head", async (t) => {
		const { running, browser, token } = await opened(t);
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `window.__plant = ${JSON.stringify(token)}`,
		});
		await browser.open(`http://127.0.0.1:${running.port}/`);
		await browser.wait(`document.getElementById("root").firstElementChild !== null`);
		assert.equal(await browser.evaluate(SIGNED_OUT), true, "signed out, as the head read");
		assert.deepEqual(await browser.evaluate("window.__ran"), ["a", "b"], "its scripts ran");
		assert.equal(await browser.evaluate(`localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`), token);
	});

	it("load the page again when its token goes after the head read it: signed out, its scripts run", async (t) => {
		const { running, browser, token } = await opened(t);
		// Once in the tab: the token goes when the first stylesheet's link is parsed, after the head's read and before
		// the page's entry runs (a module script, run once the document is parsed).
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (sessionStorage.getItem("gone") === null) {
				sessionStorage.setItem("gone", "");
				localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)});
				new MutationObserver((records, observer) => {
					if (document.querySelector("link") === null) return;
					observer.disconnect();
					window.__headRead = document.documentElement.hasAttribute(${JSON.stringify(HEAD_SIGNED_OUT)}) ? "none" : "token";
					localStorage.removeItem(${JSON.stringify(SIGN_IN_STORAGE)});
					sessionStorage.setItem("headRead", window.__headRead);
				}).observe(document, { childList: true, subtree: true });
			}`,
		});
		// Not `open`: it waits for the first document's load, which its reload ends first.
		await browser.call("Page.navigate", { url: `http://127.0.0.1:${running.port}/` });
		await browser.wait(`document.readyState === "complete" && ${SIGNED_OUT}`);
		assert.equal(await browser.evaluate(`sessionStorage.getItem("headRead")`), "token", "the head read the token");
		assert.deepEqual(await browser.evaluate("window.__ran"), ["a", "b"], "loaded again: its scripts ran");
	});
});

describe("the scripts of a page with no sign-in while the server starts", () => {
	// Astra, base review round 1 (must 2): a page asked for while the plugins loaded went out without their scripts.
	it("are in a page asked for while the plugins load: it waits for them", async (t) => {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const arrived = Promise.withResolvers<void>();
		const port = await freePort();
		const facets = [
			{ name: "test.gated", facet: held(entered, gate) },
			{ name: "test.arrival", facet: arrival(arrived) },
		];
		const { started } = await starting(t, facets, A_SCRIPT, PLUGINS, port);
		try {
			await entered.promise;
			await warmed(port);
			const asked = pageHtml(port);
			// At the page's route, its build done: from there to the page's wait is no more than promise steps.
			await arrived.promise;
			await tick();
			gate.resolve();
			await started;
			assert.ok((await asked).includes("window.__a = 1;"), "the page waited for the plugins' scripts");
		} finally {
			gate.resolve();
		}
	});

	// Astra, base review round 2 (should 2): a page asked for while the start went on could go out from a start that
	// then failed.
	it("leave no page to a start that fails after reading them: a page asked for meanwhile gets none", async (t) => {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const arrived = Promise.withResolvers<void>();
		const port = await freePort();
		// A runner wrap that throws: the start fails at its runner, after the plugins loaded and their scripts were read.
		const failing = defineFacet((host) =>
			contribute(host, "test.failing", (self) =>
				self.contribute(WorkerRunnerWraps, () => {
					throw new Error("the start fails");
				}),
			),
		);
		const facets = [
			{ name: "test.gated", facet: held(entered, gate) },
			{ name: "test.arrival", facet: arrival(arrived) },
			{ name: "test.failing", facet: failing },
		];
		const { started } = await starting(t, facets, A_SCRIPT, PLUGINS, port);
		try {
			await entered.promise;
			await warmed(port);
			const asked = fetch(`http://127.0.0.1:${port}/`).then(
				(response) => response.status,
				() => "no answer",
			);
			await arrived.promise;
			await tick();
			gate.resolve();
			await assert.rejects(started, /the start fails/);
			// The handler's wait rejects with the start: Chord answers 500 (a wait left unsettled would end only at the
			// close's drain, a page served from a start that fails later is a 200).
			assert.equal(await asked, 500, "the page ends with the failed start");
		} finally {
			gate.resolve();
		}
	});
});

/** The user's root with the plugin `a-script`, which contributes `window.__a = 1;` for a page with no sign-in. */
const A_SCRIPT = {
	"a-script/plugin.json": manifestOf("a-script"),
	"a-script/server.ts": scriptPlugin("a-script", "window.__a = 1;"),
};

/** A core facet whose HTTP wrap resolves `arrived` once a request for the page (`GET /`) reached the routes. */
function arrival(arrived: PromiseWithResolvers<void>) {
	return defineFacet((host) =>
		contribute(host, "test.arrival", (self) =>
			self.contribute(Http, {
				wraps: [
					{
						name: "test.arrival",
						phase: "observe",
						scope: "all",
						wrap: (request, next) => {
							if (request.method === "GET" && request.path === "/") arrived.resolve();
							return next(request);
						},
					},
				],
			}),
		),
	);
}

/** Waits until the web surface of the server on `port` is built (its base hash answers), while its start may hold. */
async function warmed(port: number): Promise<void> {
	const response = await fetch(`http://127.0.0.1:${port}/_chord/web/base`);
	assert.equal(response.status, 200, "the page's build done");
	await response.body?.cancel();
}

/**
 * A port nothing listens on now: a start's cases ask for the page while the start holds, before it says its port.
 * Another process can take it before the server listens.
 */
async function freePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
	const { port } = probe.address() as AddressInfo;
	await new Promise((resolve) => probe.close(resolve));
	return port;
}
