// The host bridge plugin's server facet (`server.ts`): it contributes the signed-out page's script (`signed-out.ts`,
// built into `signed-out-script.ts`) to the base's `SignedOutPageScripts`. On p4's server: the page's HTML carries it, run
// only while the page holds no sign-in. In Chromium (only when asked: `P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`), in an
// app naming `signIn`: a page opened with no sign-in says `hello`, `signedOut` and `ready` through that script; a page
// holding a sign-in runs no signed-out script, and its bridge, the plugin's, says no `signedOut`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { SignedOutPageScripts } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	type Browser,
	person,
	type TestServer,
	testPlugin,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { SIGNED_OUT_SCRIPT } from "../signed-out-script.ts";
import { appBrowser } from "./fixture-pages.ts";

/** The plugin's folder. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

describe("the server facet", () => {
	it("contributes the signed-out page's script", async () => {
		const t = await testPlugin(ROOT, { kind: "server" }, context);
		try {
			assert.deepEqual((await t.host.registry(SignedOutPageScripts, context)).value, [
				{ source: SIGNED_OUT_SCRIPT },
			]);
		} finally {
			await t.close(context);
		}
	});
});

describe("the signed-out page's script on p4's server", () => {
	let t: TestServer;

	beforeEach(async () => {
		t = await testServer({}, context);
	});

	afterEach(() => t.close(context));

	it("is in the page's HTML, run only while the page holds no sign-in", async () => {
		const html = await (await fetch(`http://127.0.0.1:${t.port}/`)).text();
		const gate = `if (localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) === null) {`;
		assert.ok(html.includes(`${gate}\n${SIGNED_OUT_SCRIPT}\n}</script>`), "the script, behind the base's gate");
		assert.ok(html.indexOf(gate) < html.indexOf("<link"), "before the page's own stylesheets and scripts");
	});
});

describe("the signed-out page's script in an app", { skip: BROWSER_SKIP }, () => {
	let t: TestServer;
	let browser: Browser;

	beforeEach(async () => {
		t = await testServer({}, context);
		browser = await appBrowser();
	});

	afterEach(async () => {
		await browser?.close();
		await t.close(context);
	});

	const sent = () => browser.evaluate<{ readonly kind: string }[]>("window.__sent");

	it("speaks for a page opened with no sign-in: hello, signedOut, ready", async () => {
		await browser.open(`http://127.0.0.1:${t.port}/?capabilities=signIn`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(
			(await sent()).map((message) => message.kind),
			["hello", "signedOut", "ready"],
		);
		await browser.wait(`document.querySelector(".p4-signed-out") !== null`);
	});

	it("runs not in a page holding a sign-in: the plugin's bridge speaks, and says no signedOut", async () => {
		const anna = await person(t, { name: "Anna" }, context);
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(t.token(anna))})`,
		});
		await browser.open(`http://127.0.0.1:${t.port}/?capabilities=signIn`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(
			(await sent()).map((message) => message.kind).filter((kind) => kind !== "route"),
			["hello", "ready"],
		);
	});
});
