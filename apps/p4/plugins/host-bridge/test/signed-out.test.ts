// The host bridge on a page with no sign-in (`signed-out.ts`, ERNDL-1474 section 6), in Chromium (only when asked:
// `P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`), as the shared signed-out stand-in runs it: from the page's head, before
// the root is parsed, as p4's base puts it. In an app: it says `hello` at once; to a host naming `signIn` it says
// `signedOut`, numbered as the host's `hello`, after that `hello` and before its `ready`, to a host that does not only
// `ready`; where the browser reports no paints, `ready` still comes once the page rendered; a malformed `hello` (a
// capability's name empty or too long, a sparse list) gets nothing, and a list whose methods were replaced is read
// without throwing; a `values` before the host's `hello` counts for nothing, one after it numbers the next `ready` (a
// `signedOut` keeps the `hello`'s number); hidden, it says `bye` and takes nothing until restored; restored, it says
// `hello` and answers once a frame of the restored visit is on screen, its first content when it had never rendered; on
// its first visit `ready` waits for its content though the host answered first. Framed by a parent of another origin
// (Radius): `hello` first, then `signedOut` and `ready` once the parent answered, the `bye` on the answer's port.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP, Browser } from "@earendil-works/p4/v1/testing";
import { appBrowser, hostSays, type Served, serveFixture, servePage } from "./fixture-pages.ts";

/** A host's values, as the app's script has them. */
const VALUES = {
	insets: { top: 52, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 80, y: 0, width: 920, height: 52 },
	regions: [],
};

/** A host `hello` numbered `sequence` naming `capabilities`. */
function hello(sequence: number, capabilities: unknown): object {
	return { kind: "hello", version: 1, sequence, values: VALUES, capabilities };
}

const HELLO = { kind: "hello", version: 1, appearance: "system" };
const signedOut = (sequence: number) => ({ kind: "signedOut", version: 1, sequence });
const ready = (sequence: number) => ({ kind: "ready", version: 1, sequence });

describe("the signed-out page in an app", { skip: BROWSER_SKIP }, () => {
	let fixture: Served;
	let browser: Browser;

	before(async () => {
		fixture = await serveFixture();
		browser = await appBrowser();
	});

	after(async () => {
		await browser?.close();
		await fixture?.close();
	});

	/** Opens the signed-out stand-in with the app's `query`. */
	const open = (query: string) => browser.open(`${fixture.origin}/stand-in-signed-out.html?${query}`);
	const sent = () => browser.evaluate<object[]>("window.__sent");
	/** Three frames painted and a task after them: what an answer waiting for a frame would have had (events, no time). */
	const frames = () =>
		browser.evaluate(
			"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 0)))))",
		);

	it("says signedOut to a host naming signIn, after the host's hello and before its ready", async () => {
		await open("capabilities=pointer,signIn");
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1)]);
	});

	it("says only ready to a host that does not name signIn", async () => {
		await open("capabilities=pointer");
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(await sent(), [HELLO, ready(1)]);
	});

	it("answers ready where the browser reports no paints, started in the head before the root is parsed", async () => {
		// Opus and Astra, review of the signed-out page's script: in the head the root is not parsed yet, and the
		// fallback without paint timing (WebKit as Playwright ships it) read it at once. Chromium hides paint timing here
		// as that WebKit does: not among the supported types, and observing it reports nothing.
		const { identifier } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: NO_PAINTS })) as {
			identifier: string;
		};
		try {
			await open("capabilities=signIn");
			await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
			assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1)]);
			assert.equal(await browser.evaluate(`document.getElementById("root").firstElementChild !== null`), true);
		} finally {
			await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		}
	});

	it("ignores a malformed hello quietly, and answers a valid one whose list's methods were replaced without throwing", async () => {
		// Astra, review of the signed-out page's script: a name out of bounds or a sparse list passed, and a list whose
		// methods were replaced made it throw. A hello in another version is ignored quietly too.
		await open("host=manual");
		await browser.wait(`window.__sent.length === 1 && document.getElementById("root").firstElementChild !== null`);
		await browser.evaluate(`(() => {
			window.__errors = [];
			addEventListener("error", (event) => window.__errors.push(String(event.message)));
			${hostSays(hello(1, ["signIn", ""]))};
			${hostSays(hello(2, ["signIn", "x".repeat(65)]))};
			${hostSays({ ...hello(2, ["signIn"]), version: 2 })};
			const sparse = ["signIn"];
			sparse.length = 3;
			dispatchEvent(new CustomEvent("pi-host", { detail: { ...${JSON.stringify(hello(3, []))}, capabilities: sparse } }));
		})()`);
		assert.deepEqual(await sent(), [HELLO], "no malformed hello answered");
		await browser.evaluate(`(() => {
			const replaced = ["signIn"];
			replaced.includes = 1;
			replaced.every = 1;
			dispatchEvent(new CustomEvent("pi-host", { detail: { ...${JSON.stringify(hello(4, []))}, capabilities: replaced } }));
		})()`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(await sent(), [HELLO, signedOut(4), ready(4)]);
		assert.deepEqual(await browser.evaluate("window.__errors"), []);
	});

	it("on its first visit answers ready only once its content is on screen, though the host answered first", async () => {
		// Opus, recheck of the signed-out page's script: only a restored visit's timing was pinned.
		await open("capabilities=signIn&render=held");
		await browser.wait(`window.__sent.some((m) => m.kind === "signedOut")`);
		await frames();
		assert.deepEqual(await sent(), [HELLO, signedOut(1)], "no ready over an empty page");
		await browser.evaluate("window.__render()");
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1)]);
	});

	it("restored before it ever rendered, answers ready only once its content is on screen", async () => {
		// Astra, recheck of the signed-out page's script: a restore waited two frames only, and answered over an empty
		// root.
		await open("host=manual&render=held");
		await browser.wait(`window.__sent.length === 1`);
		await browser.evaluate(`(() => {
			dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
			dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			${hostSays(hello(1, ["signIn"]))};
		})()`);
		await frames();
		assert.deepEqual(
			await sent(),
			[HELLO, { kind: "bye", version: 1 }, HELLO, signedOut(1)],
			"no ready over an empty page",
		);
		await browser.evaluate("window.__render()");
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		assert.deepEqual((await sent()).at(-1), ready(1));
	});

	it("takes no values before the host's hello; one after it numbers the next ready", async () => {
		await open("host=manual");
		await browser.wait(`window.__sent.length === 1 && document.getElementById("root").firstElementChild !== null`);
		await browser.evaluate(hostSays({ kind: "values", version: 1, sequence: 9, values: VALUES }));
		await browser.evaluate(hostSays(hello(1, [])));
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		await browser.evaluate(hostSays({ kind: "values", version: 1, sequence: 5, values: VALUES }));
		await browser.evaluate(hostSays(hello(2, [])));
		await browser.wait(`window.__sent.filter((m) => m.kind === "ready").length === 2`);
		assert.deepEqual(await sent(), [HELLO, ready(1), ready(5)]);
	});

	it("numbers its signedOut as the hello it answers, though newer values number its ready", async () => {
		await open("host=manual");
		await browser.wait(`window.__sent.length === 1 && document.getElementById("root").firstElementChild !== null`);
		await browser.evaluate(hostSays(hello(1, ["signIn"])));
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		await browser.evaluate(hostSays({ kind: "values", version: 1, sequence: 5, values: VALUES }));
		await browser.evaluate(hostSays(hello(2, ["signIn"])));
		await browser.wait(`window.__sent.filter((m) => m.kind === "ready").length === 2`);
		assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1), signedOut(2), ready(5)]);
	});

	it("says bye when hidden and takes nothing until restored; restored, says hello and answers once its frame is on screen", async () => {
		// Astra, review of the signed-out page's script: a host hello after the bye was answered, and a restored
		// visit answered before a frame of it was on screen.
		await open("host=manual");
		await browser.wait(`window.__sent.length === 1 && document.getElementById("root").firstElementChild !== null`);
		await browser.evaluate(hostSays(hello(1, ["signIn"])));
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		await browser.evaluate(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
		await browser.evaluate(hostSays(hello(2, ["signIn"])));
		assert.deepEqual(await sent(), [HELLO, signedOut(1), ready(1), { kind: "bye", version: 1 }]);
		const restoredAt = await browser.evaluate<number>(`(() => {
			dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			${hostSays(hello(3, ["signIn"]))};
			return window.__sent.length;
		})()`);
		assert.deepEqual(
			(await sent()).slice(4, restoredAt),
			[HELLO, signedOut(3)],
			"no ready before a frame of the visit",
		);
		await browser.wait(`window.__sent.filter((m) => m.kind === "ready").length === 2`);
		assert.deepEqual((await sent()).slice(4), [HELLO, signedOut(3), ready(3)]);
	});
});

/** Paint timing hidden, as WebKit as Playwright ships it has none: not among the supported types, nothing observed. */
const NO_PAINTS = `(() => {
	const types = PerformanceObserver.supportedEntryTypes.filter((type) => type !== "paint");
	Object.defineProperty(PerformanceObserver, "supportedEntryTypes", { get: () => types, configurable: true });
	const observe = PerformanceObserver.prototype.observe;
	PerformanceObserver.prototype.observe = function (options) {
		if (options?.type !== "paint" && !(options?.entryTypes ?? []).includes("paint")) observe.call(this, options);
	};
})()`;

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
			message: { kind: "bye", version: 1 },
		});
	});
});

/**
 * A parent of another origin standing in for the Radius shell: it frames the signed-out stand-in at `origin`, records
 * what the frame posts (through the window or on the port it gave), and answers each `hello` with its own, naming
 * `signIn`, to the frame's origin, with a port for the frame's `bye`.
 */
const SHELL = (origin: string) => `<!doctype html>
<html><body>
<iframe src="${origin}/stand-in-signed-out.html"></iframe>
<script>
	window.__got = [];
	let sequence = 0;
	addEventListener("message", (event) => {
		if (event.data?.channel !== "pi-host") return;
		window.__got.push({ port: false, message: event.data.message });
		if (event.data.message.kind !== "hello") return;
		const channel = new MessageChannel();
		channel.port1.onmessage = (got) => window.__got.push({ port: true, message: got.data.message });
		const message = { kind: "hello", version: 1, sequence: ++sequence, values: ${JSON.stringify(VALUES)}, capabilities: ["signIn"] };
		event.source.postMessage({ channel: "pi-host", message }, event.origin, [channel.port2]);
	});
</script>
</body></html>`;
