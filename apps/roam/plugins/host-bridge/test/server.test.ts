// The host bridge's server facet (`server.ts`): the signed-out page's script in every page's HTML, ahead of the page's
// own; in Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), in an app naming `signIn`, it speaks
// for a page with no sign-in, also one whose sign-in is revoked while shown, and never for a page holding one.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	type Browser,
	ids,
	person,
	type TestServer,
	testPlugin,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { SIGNED_OUT_SCRIPT } from "../signed-out.generated.ts";
import { appBrowser } from "./fixture-pages.ts";

/** The plugin's folder. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The longest stretch of the script that any encoding keeps as it is (no `<`, quote, backslash or line break). */
const FRAGMENT = SIGNED_OUT_SCRIPT.split(/[<"'\\\n]/).reduce(
	(longest, part) => (part.length > longest.length ? part : longest),
	"",
);

describe("the server facet", () => {
	it("contributes the signed-out page's script", async () => {
		const t = await testPlugin(ROOT, { kind: "server" }, context);
		try {
			assert.ok(FRAGMENT.length > 40, "a fragment telling the script apart");
			assert.ok((await t.host.registry(PageHeadScripts, context)).value.includes(FRAGMENT), "the script");
		} finally {
			await t.close(context);
		}
	});
});

describe("the signed-out page's script on Pi Roam's server", () => {
	let t: TestServer;

	beforeEach(async () => {
		t = await testServer({}, context);
	});

	afterEach(() => t.close(context));

	it("is in the page's head, before the page's own stylesheets and scripts", async () => {
		const html = await (await fetch(`http://127.0.0.1:${t.port}/`)).text();
		const script = html.indexOf(FRAGMENT);
		assert.ok(script > 0, "the script");
		assert.ok(script < html.indexOf("<link"), "before the page's own stylesheets and scripts");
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
		await browser.wait(`document.querySelector(".pi-roam-signed-out") !== null`);
	});

	it("speaks for a page whose sign-in is revoked while it is shown: it loads again, says signedOut, then ready", async () => {
		// A sign-in of the server's own (a test server's token is no row of `SignIns`, which a revoke ends).
		const anna = ids.person("anna");
		const { token } = await t.host.root(
			async (ctx) =>
				(await ctx.get(SignIns, {})).issue(
					{ person: anna, name: "Anna", provider: "test", subject: "anna", label: "app", kind: "browser" },
					ctx,
				),
			context,
		);
		// The page's token set once, and the app's record of what the page sent kept across the page's loads.
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `(() => {
				if (sessionStorage.getItem("seeded") === null) {
					sessionStorage.setItem("seeded", "1");
					localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)});
				}
				const handler = window.webkit.messageHandlers.piHost;
				const post = handler.postMessage;
				handler.postMessage = (message) => {
					const kept = JSON.parse(sessionStorage.getItem("sent") ?? "[]");
					sessionStorage.setItem("sent", JSON.stringify([...kept, message.kind]));
					post(message);
				};
			})()`,
		});
		await browser.open(`http://127.0.0.1:${t.port}/?capabilities=signIn`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		await browser.evaluate("window.beforeReload = true");
		await t.host.root(async (ctx) => {
			const signIns = await ctx.get(SignIns, {});
			const { items } = await signIns.rows.ofPersonByLastUse.page({ person: anna }, 10, ctx);
			for (const { signIn } of items) await signIns.revoke({ person: anna, signIn }, ctx);
		}, context);
		await browser.wait(`window.beforeReload === undefined && window.__sent.some((m) => m.kind === "ready")`);
		const sent = await browser.evaluate<string[]>(`JSON.parse(sessionStorage.getItem("sent"))`);
		// The signed-in page's handshake, its bye, then the signed-out page's.
		assert.deepEqual(sent.slice(sent.lastIndexOf("bye") + 1), ["hello", "signedOut", "ready"]);
	});

	it("does not run in a page holding a sign-in: the plugin's bridge speaks, and says no signedOut", async () => {
		// A sign-in of the sign-in plugin's, as a page signs in (a test server's own token is none the page accepts).
		const anna = await person(t, { name: "Anna" }, context);
		const { token } = await t.host.root(
			async (ctx) =>
				(await ctx.get(SignIns, {})).issue(
					{ person: anna.person, name: "Anna", provider: "test", subject: "anna", label: "app", kind: "browser" },
					ctx,
				),
			context,
		);
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`,
		});
		await browser.open(`http://127.0.0.1:${t.port}/?capabilities=signIn`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(
			(await sent()).map((message) => message.kind).filter((kind) => kind !== "route"),
			["hello", "ready"],
		);
	});
});
