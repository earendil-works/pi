// The signed-out page's bridge (`signed-out.ts`). In Node on a fake page (`fake-page.ts`) with an app's channel: its
// reader and its `signedOut`. In Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), as the shared
// signed-out stand-in runs it, from the page's head, framed by a parent of another origin (in an app: `frames.test.ts`
// and `server.test.ts`).

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP, Browser } from "@earendil-works/pi-roam/v1/testing";
import { signedOutBridge } from "../signed-out.ts";
import { FakePage } from "./fake-page.ts";
import { type Served, serveFixture, servePage } from "./fixture-pages.ts";
import { COUNT_RECEIVED, frameWait, inFrame } from "./in-frame.ts";
import { HELLO, hostHello as hello, ready, signedOut, VALUES } from "./page-messages.ts";

describe("the signed-out page's bridge", () => {
	let page: FakePage;
	let sent: object[];

	beforeEach(async () => {
		page = new FakePage();
		sent = [];
		Object.assign(globalThis, {
			webkit: { messageHandlers: { piHost: { postMessage: (message: object) => void sent.push(message) } } },
		});
		signedOutBridge();
		page.paint();
		await page.frames(1);
	});

	afterEach(() => {
		page.dispatch("pagehide");
		Reflect.deleteProperty(globalThis, "webkit");
		page.uninstall();
	});

	/** The host sends `message`, then two frames run. */
	const host = async (message: object) => {
		page.dispatch("pi-host", { detail: message });
		await page.frames(2);
	};

	it("says signedOut to a host naming signIn, numbered as its hello, before its ready; to another only ready", async () => {
		await host(hello(1, ["pointer", "signIn"]));
		await host(hello(2, ["pointer"]));
		assert.deepEqual(sent, [HELLO, signedOut(1), ready(1), ready(2)]);
	});

	it("numbers its signedOut as the hello it answers, though newer values number its ready", async () => {
		await host(hello(1, ["signIn"]));
		await host({ kind: "values", version: 1, sequence: 5, values: VALUES });
		await host(hello(2, ["signIn"]));
		assert.deepEqual(sent, [HELLO, signedOut(1), ready(1), signedOut(2), ready(5)]);
	});

	it("ignores a malformed hello quietly: a name empty or too long, a sparse list, too many names, another version, numbered 0 or below", async () => {
		const sparse = ["signIn"];
		sparse.length = 3;
		for (const malformed of [
			hello(1, ["signIn", ""]),
			hello(1, ["signIn", "x".repeat(65)]),
			hello(1, sparse),
			hello(
				1,
				Array.from({ length: 17 }, (_, index) => `c${index}`),
			),
			hello(1, "signIn"),
			{ ...hello(1, ["signIn"]), version: 2 },
			hello(0, ["signIn"]),
			{ ...hello(1, ["signIn"]), sequence: -1 },
		])
			await host(malformed);
		assert.deepEqual(sent, [HELLO], "no malformed hello answered");
		// The longest name a capability has: 64 code points, a supplementary character one.
		await host(hello(2, ["signIn", "\u{1f642}".repeat(64)]));
		assert.deepEqual(sent, [HELLO, signedOut(2), ready(2)]);
	});
});

describe("the signed-out page framed by a parent of another origin", { skip: BROWSER_SKIP }, () => {
	let fixture: Served;
	let parent: Served;
	let browser: Browser;

	before(async () => {
		fixture = await serveFixture();
		parent = await servePage(SHELL(fixture.origin));
		browser = await Browser.start();
	});

	after(async () => {
		await browser?.close();
		await parent?.close();
		await fixture?.close();
	});

	it("says hello for any origin, then signedOut and ready to the shell once it answered, and bye on its port", async () => {
		await browser.open(parent.origin);
		await browser.wait(`window.__got.some(({ message }) => message.kind === "ready")`);
		const got = await browser.evaluate<{ readonly port: boolean; readonly message: object }[]>("window.__got");
		assert.deepEqual(got, [
			{ port: false, message: HELLO },
			{ port: false, message: signedOut(1) },
			{ port: false, message: ready(1) },
		]);
		// The frame goes away: its bye comes on the port the shell's hello gave.
		await browser.evaluate(`document.querySelector("iframe").src = "about:blank"`);
		await browser.wait(`window.__got.some(({ message }) => message.kind === "bye")`);
		assert.deepEqual((await browser.evaluate<object[]>("window.__got")).at(-1), {
			port: true,
			hello: 1,
			message: { kind: "bye", version: 1 },
		});
	});

	it("takes no hello while hidden: a late one pins nothing and gives no port; restored, the next is answered", async () => {
		await browser.open(`${parent.origin}/?manual`);
		await browser.wait(`window.__got.length === 1`);
		await inFrame(browser, COUNT_RECEIVED);
		await inFrame(browser, `dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
		await browser.evaluate("__hello()");
		await frameWait(browser, `document.documentElement.dataset.received === "1"`);
		await inFrame(browser, `dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`);
		await browser.wait(`window.__got.length === 2`);
		await browser.evaluate("__hello()");
		await browser.wait(`window.__got.some(({ message }) => message.kind === "ready")`);
		// Hidden again: its bye goes on the port of the hello taken, never the late one's.
		await inFrame(browser, `dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
		await browser.wait(`window.__got.some(({ message }) => message.kind === "bye")`);
		assert.deepEqual(await browser.evaluate("window.__got"), [
			{ port: false, message: HELLO },
			{ port: false, message: HELLO },
			{ port: false, message: signedOut(2) },
			{ port: false, message: ready(2) },
			{ port: true, hello: 2, message: { kind: "bye", version: 1 } },
		]);
	});
});

/**
 * A parent of another origin standing in for the Radius shell: it frames the signed-out stand-in at `origin`, records
 * what the frame posts (through the window, or on the port of the `hello` numbered `hello`), and answers each `hello`
 * with its own, naming `signIn`, with a port for the frame's `bye`; with `?manual` it answers only at `__hello()`.
 */
const SHELL = (origin: string) => `<!doctype html>
<html><body>
<iframe src="${origin}/stand-in-signed-out.html"></iframe>
<script>
	window.__got = [];
	const frame = document.querySelector("iframe");
	let sequence = 0;
	window.__hello = () => {
		const channel = new MessageChannel();
		const message = { kind: "hello", version: 1, sequence: ++sequence, values: ${JSON.stringify(VALUES)}, capabilities: ["signIn"] };
		channel.port1.onmessage = (got) => window.__got.push({ port: true, hello: message.sequence, message: got.data.message });
		frame.contentWindow.postMessage({ channel: "pi-host", message }, ${JSON.stringify(origin)}, [channel.port2]);
	};
	addEventListener("message", (event) => {
		if (event.data?.channel !== "pi-host") return;
		window.__got.push({ port: false, message: event.data.message });
		if (event.data.message.kind === "hello" && !location.search.includes("manual")) __hello();
	});
</script>
</body></html>`;
