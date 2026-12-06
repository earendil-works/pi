// The host bridge's framed transport in Chromium (only when asked: `P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on p4's
// real server with a copy of the built-in plugins the test edits (`edited-pi.ts`), its page framed by a parent of
// another origin that stands in for the Radius shell (a page of a server of the test's own; a plugin in the Pi's user
// root lets that origin frame p4's pages, as the relay's verified framer does in Radius, and p4's own origin too, for
// the same-origin case).
// The stand-in records what the frame posts, through the window and on each `hello`'s port, and answers as the test
// says. The frame's state is read in an isolated world of its own (DevTools), since the parent cannot read a frame of
// another origin.
//
// The handshake: framed, the page renders without waiting for the shell and says `hello` first, with its appearance,
// for any origin, and nothing else until the shell answered; then its route (the shell speaks `route`), to the shell's
// origin only. It applies the shell's `hello` and answers `ready` with its number; a change is applied and not
// answered. Messages from another
// window (a frame beside it), outside the envelope, in another version or malformed are ignored, a malformed one in its
// version reported; the first valid answer fixes the shell's origin. Where the browser reports no paints (WebKit as
// Playwright ships it), `ready` still comes once the page rendered.
//
// Who is a host: an app's handler in a framed page keeps it on the app's transport; an element with the id `webkit` is
// no app's channel; a parent of the page's own origin gets nothing.
//
// Routes: `navigate` moves the page to a route of its own without a reload, in exactly one new entry of the frame's
// history (the shell pushes none for a move within its Pi), and the page reports the route; Back moves the page back,
// reported too, each report saying whether the move added an entry (`push`) or not (`replace`: Back, a replace, the
// route told again); the shell's `replace` takes the current entry instead; one to where the page is already moves
// nothing and reports the route again; a key that is no route of the page's own is refused and reported. A route
// change in the page (a link, the switcher's Home, and Back) is reported once, also a Back the browser tells by
// `popstate` alone (WebKit 26.5). A key is p4's address as text (path and query).
//
// Links: a link opened in a new tab (a Ctrl click, a plain click on one with `target="_blank"`) goes under the shell's
// link base, never under one of another origin; the chrome's links (the switcher's) carry their `href` under it, so
// what a person copies is what a Ctrl click opens, while a plain pick still moves the page in place. A route's title
// reaches the shell whole up to 256 code points.
//
// Departure: a document hidden for a reload says `bye` on the port of the shell's `hello` it got, never through the
// window, and the next document says `hello`; one hidden before the shell's `hello` and restored from the back-forward
// cache says only `hello` again, and no `bye` after it; one hidden after the handshake and restored says only `hello`
// until the shell answers (no route of the visit it ended), then its route and `ready`; a change before that answer
// is not applied. An apply of the plugin says `bye` through the window, then
// `hello`; the next bridge learns the shell's origin again and answers `ready` with the next number.

import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { checkValue, BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type Browser, DESKTOP, type TestServer } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { PageMessage, type Values } from "../bridge.ts";
import { CHANNEL, VERSION } from "../wire.ts";
import { type EditedPi, editedPi } from "./edited-pi.ts";

/** Values as the Radius shell gives them: its controls over the page's top bar, which ends at 48 px. */
const AREAS: Values = {
	insets: { top: 48, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 180, y: 0, width: 1000, height: 48 },
	regions: [
		{ id: "pi-switcher", x: 8, y: 8, width: 164, height: 32 },
		{ id: "radius-menu", x: 1188, y: 8, width: 84, height: 32 },
	],
};

/**
 * The shell's stand-in: frames `?src=` and records in `__got` each message its frame posts (`from`: `frame` through
 * the frame's window, `gone` through no window, `port` on a `hello`'s port) and each `hello` it sends (`from`:
 * `shell`); answers the page's `hello` with its own while `__autoHello` is set. `__post(message, origin)` posts in the
 * envelope, `__hello(linkBase)` the shell's `hello` with the next number's values, the capability `route` and a port of
 * its own; `__next()` takes the next number.
 */
const SHELL = `<!doctype html><body style="margin:0"><iframe style="border:0;width:1280px;height:900px"></iframe><script>
const frame = document.querySelector("iframe");
frame.src = new URL(location.href).searchParams.get("src");
const target = new URL(frame.src).origin;
window.__got = [];
window.__autoHello = false;
let sequence = 0;
window.__next = () => ++sequence;
const record = (from, origin, data) => {
	window.__got.push({ from, origin, data });
	if (window.__autoHello && from === "frame" && data?.message?.kind === "hello") __hello();
};
window.__post = (message, origin = target, ports = []) => frame.contentWindow.postMessage({ channel: "pi-host", message }, origin, ports);
window.__hello = (linkBase) => {
	const values = { ...${JSON.stringify(AREAS)}, ...(linkBase === undefined ? {} : { linkBase }) };
	const message = { kind: "hello", version: 1, sequence: ++sequence, values, capabilities: ["route"] };
	const channel = new MessageChannel();
	channel.port1.onmessage = (event) => record("port", target, event.data);
	window.__got.push({ from: "shell", origin: location.origin, data: { channel: "pi-host", message } });
	__post(message, target, [channel.port2]);
};
addEventListener("message", (event) => {
	const from = event.source === frame.contentWindow ? "frame" : event.source === null ? "gone" : "other";
	if (from !== "other") record(from, event.origin, event.data);
});
</script></body>`;

/** A frame beside the Pi's, on the shell's origin, which posts a `hello` numbered 99 to the Pi's frame. */
const SIBLING = `<script>parent.frames[0].postMessage({ channel: "pi-host", message: { kind: "hello", version: 1, sequence: 99, values: ${JSON.stringify(AREAS)}, capabilities: [] } }, "*");</script>`;

/**
 * Who posted a recorded message: the frame's window, no window, a `hello`'s port, or the stand-in itself (a `hello`).
 */
type From = "frame" | "gone" | "port" | "shell";

describe("the host bridge's framed transport", { skip: BROWSER_SKIP }, () => {
	let pi: EditedPi;
	let t: TestServer;
	let builtIn: string;
	let shell: Server;
	let shellOrigin: string;
	let origin: string;
	let browser: Browser;

	before(async () => {
		shell = createServer((request, response) => {
			response.setHeader("Content-Type", "text/html");
			response.end(request.url?.startsWith("/sibling") === true ? SIBLING : SHELL);
		});
		await new Promise<void>((done) => shell.listen(0, "127.0.0.1", done));
		shellOrigin = `http://127.0.0.1:${(shell.address() as AddressInfo).port}`;
		pi = await editedPi(context);
		({ server: t, builtIn, browser, origin } = pi);
		// As the relay's verified framer in Radius (ERNDL-721): only the shell's origin may frame the Pi's pages, and
		// here the Pi's own, known once the server listens, for a parent of the page's own origin (whose page may frame
		// its own pages then, as an artifact preview would).
		await writeFile(
			join(t.userRoot, "framer.server.ts"),
			`import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Http } from "@earendil-works/p4/v1/server";
export default defineFacet((host) => contribute(host, "framer.http", (self) => self.contribute(Http, { framers: ${JSON.stringify([shellOrigin, origin])}, csp: { "frame-src": ["'self'"] } })));
`,
		);
		await until(t.plugins, (state) => state.set, within("the framer seen", context));
		await t.apply(context);
		await browser.size(DESKTOP);
		// The page's `window.open` in a frame, recorded on its document for the isolated world to read.
		await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (window !== top) window.open = (url) => { document.documentElement.dataset.opened = url; return null; };`,
		});
	});

	after(async () => {
		await pi?.close(context);
		await new Promise((done) => shell?.close(done));
	});

	/** Opens the shell's stand-in framing the Pi's `/me`, and waits for the frame's first message. */
	async function openShell(): Promise<void> {
		await browser.open(`${shellOrigin}/?src=${encodeURIComponent(`${origin}/me`)}`);
		await browser.wait("window.__got.length > 0");
	}

	beforeEach(openShell);

	/**
	 * What the frame posted so far through `from` (its window by default): each in the envelope, its message checked
	 * against the wire format.
	 */
	async function got(from: From = "frame"): Promise<{ origin: string; message: PageMessage }[]> {
		const posted =
			await browser.evaluate<{ from: From; origin: string; data: { channel: string; message: PageMessage } }[]>(
				"window.__got",
			);
		return posted
			.filter((entry) => entry.from === from)
			.map(({ origin: at, data }) => {
				assert.deepEqual(Object.keys(data).sort(), ["channel", "message"]);
				assert.equal(data.channel, CHANNEL);
				assert.equal(checkValue(PageMessage, data.message), undefined, JSON.stringify(data.message));
				return { origin: at, message: data.message };
			});
	}

	/** The kinds of the frame's messages through `from` so far. */
	const kinds = async (from: From = "frame") => (await got(from)).map(({ message }) => message.kind);

	/** Everything recorded so far, in order, as `<from> <kind>` (`shell hello 2` for the stand-in's `hello`s). */
	const order = () =>
		browser.evaluate<string[]>(
			`window.__got.map(({ from, data: { message } }) => [from, message.kind, ...(from === "shell" ? [message.sequence] : [])].join(" "))`,
		);

	/** The numbers of the frame's `ready`s so far. */
	const readies = async () =>
		(await got()).flatMap(({ message }) => (message.kind === "ready" ? [message.sequence] : []));

	/** Waits until the frame posted a message satisfying `holds` (a page expression over `m`, the message). */
	const posted = (holds: string) =>
		browser.wait(
			`window.__got.some(({ from, data }) => { const m = data.message; return from === "frame" && ${holds}; })`,
		);

	/**
	 * The value of `expression` in the Pi's frame (an isolated world: its DOM and location, not its scripts' globals).
	 */
	async function inFrame<T>(expression: string): Promise<T> {
		const { frameTree } = (await browser.call("Page.getFrameTree")) as {
			readonly frameTree: { readonly childFrames?: readonly { readonly frame: { readonly id: string } }[] };
		};
		const frameId = frameTree.childFrames?.[0]?.frame.id;
		assert.ok(frameId !== undefined, "the Pi's frame");
		const { executionContextId } = (await browser.call("Page.createIsolatedWorld", {
			frameId,
			worldName: "test",
		})) as {
			readonly executionContextId: number;
		};
		const answer = (await browser.call("Runtime.evaluate", {
			expression,
			contextId: executionContextId,
			returnByValue: true,
			awaitPromise: true,
		})) as { readonly result: { readonly value: T } };
		return answer.result.value;
	}

	/** Waits until `expression` holds in the Pi's frame. */
	const frameWait = (expression: string) => eventually(() => inFrame<boolean>(`Boolean(${expression})`), Boolean);

	/** Waits until the page logged a line with `text` since the console's line `from`. */
	const reported = (text: string, from: number) =>
		eventually(
			() => browser.console.slice(from),
			(lines) => lines.some((line) => line.includes(text)),
		);

	/** The safe-area property `name` on the frame's root. */
	const property = (name: string) =>
		inFrame<string>(`document.documentElement.style.getPropertyValue(${JSON.stringify(name)})`);

	/** Runs `fn` with `source` run in every frame's document before its scripts. */
	async function withFrameScript(source: string, fn: () => Promise<void>): Promise<void> {
		const { identifier } = (await browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (window !== top) { ${source} }`,
		})) as { identifier: string };
		try {
			await fn();
		} finally {
			await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		}
	}

	describe("the handshake", () => {
		it("renders at once and says hello first, for any origin, and nothing else until the shell answered", async () => {
			await frameWait(`performance.getEntriesByName("first-contentful-paint").length > 0`);
			await frameWait(`document.getElementById("root")?.firstElementChild != null`);
			assert.deepEqual(await got(), [
				{ origin, message: { kind: "hello", version: VERSION, appearance: "system" } },
			]);
			assert.equal(await property("--titlebar-area-x"), "", "no values before the shell's hello");
		});

		it("applies the shell's hello and answers ready with its number, after its route; a change is not answered", async () => {
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			assert.deepEqual(await got(), [
				{ origin, message: { kind: "hello", version: VERSION, appearance: "system" } },
				{
					origin,
					message: {
						kind: "route",
						version: VERSION,
						key: await inFrame("location.pathname + location.search"),
						title: await inFrame("document.title"),
						entry: "replace",
					},
				},
				{ origin, message: { kind: "ready", version: VERSION, sequence: 1 } },
			]);
			assert.equal(await property("--titlebar-area-x"), "180px");
			assert.equal(await property("--titlebar-area-height"), "48px");
			await browser.evaluate(
				`__post({ kind: "values", version: 1, sequence: __next(), values: { ...${JSON.stringify(AREAS)}, titlebarArea: { x: 200, y: 0, width: 900, height: 48 } } })`,
			);
			await frameWait(`document.documentElement.style.getPropertyValue("--titlebar-area-x") === "200px"`);
			// A later hello's answer comes after any the change could have had: only the hello's is there.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready" && m.sequence === 3`);
			assert.deepEqual(await readies(), [1, 3]);
		});

		it("ignores another window, messages outside the envelope or in another version, and reports a malformed one", async () => {
			const consoleBefore = browser.console.length;
			await browser.evaluate(`(() => {
				const sibling = document.createElement("iframe");
				sibling.src = "/sibling";
				document.body.append(sibling);
				const hello = { kind: "hello", version: 1, values: ${JSON.stringify(AREAS)}, capabilities: [] };
				frames[0].postMessage({ ...hello, sequence: 5 }, "*");
				frames[0].postMessage({ channel: "pi-host", message: { ...hello, sequence: 6 }, extra: 1 }, "*");
				__post({ ...hello, version: 2, sequence: 7 });
				__post({ ...hello, sequence: -1 });
			})()`);
			await browser.wait(`document.querySelectorAll("iframe")[1]?.contentDocument?.readyState === "complete"`);
			await reported("a malformed message from the host", consoleBefore);
			// The shell's hello, sent after them all: had any of them been taken, the page would hold its number (5, 6,
			// 7 or 99, all newer) and answer this hello with it; it answers with this one's, and nothing came before.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			assert.deepEqual(await kinds(), ["hello", "route", "ready"]);
			assert.deepEqual(await readies(), [1]);
			const reports = browser.console.slice(consoleBefore).filter((line) => line.includes("host-bridge: "));
			assert.equal(reports.length, 1, reports.join("\n"));
			assert.ok(reports[0]?.includes("a malformed message from the host"));
		});

		it("answers ready where the browser reports no paints, once the page rendered", async () => {
			// Astra, review round 1: WebKit as Playwright ships it has no paint timing, and the page never said ready.
			// Here Chromium hides it as that WebKit does: not among the supported types, and observing it reports
			// nothing.
			await withFrameScript(
				`const types = PerformanceObserver.supportedEntryTypes.filter((type) => type !== "paint");
				Object.defineProperty(PerformanceObserver, "supportedEntryTypes", { get: () => types, configurable: true });
				const observe = PerformanceObserver.prototype.observe;
				PerformanceObserver.prototype.observe = function (options) {
					if (options?.type !== "paint" && !(options?.entryTypes ?? []).includes("paint")) observe.call(this, options);
				};`,
				async () => {
					await openShell();
					await browser.evaluate("__hello()");
					await posted(`m.kind === "ready"`);
					assert.deepEqual(await readies(), [1]);
					assert.equal(await inFrame(`document.getElementById("root").firstElementChild !== null`), true);
				},
			);
		});
	});

	describe("who is a host", () => {
		it("takes an app's transport, never the framed one, when an app's handler is there", async () => {
			// ERNDL-1084's rule: an app's page inside a frame of another origin stays the app's. The app answers the
			// page's hello with its own.
			await withFrameScript(
				`const record = (message) => {
					document.documentElement.dataset.sent = (document.documentElement.dataset.sent ?? "") + message.kind + " ";
					if (message.kind !== "hello") return;
					const detail = { kind: "hello", version: 1, sequence: 1, values: ${JSON.stringify(AREAS)}, capabilities: [] };
					setTimeout(() => dispatchEvent(new CustomEvent("pi-host", { detail })), 0);
				};
				window.webkit = { messageHandlers: { piHost: { postMessage: record } } };`,
				async () => {
					await browser.open(`${shellOrigin}/?src=${encodeURIComponent(`${origin}/me`)}`);
					await frameWait(`document.documentElement.dataset.sent?.includes("ready")`);
					assert.deepEqual(await got(), []);
					assert.equal(await property("--titlebar-area-x"), "180px");
				},
			);
		});

		it("takes the framed one when only an element is named webkit", async () => {
			// Opus, review round 1: the window's named properties find an element by its id.
			await withFrameScript(
				`new MutationObserver((_, observer) => {
					if (document.documentElement === null) return;
					document.documentElement.append(Object.assign(document.createElement("div"), { id: "webkit" }));
					observer.disconnect();
				}).observe(document, { childList: true, subtree: true });`,
				async () => {
					await openShell();
					await browser.evaluate("__hello()");
					await posted(`m.kind === "ready"`);
					assert.equal(await inFrame(`window.webkit instanceof HTMLDivElement`), true);
					assert.deepEqual(await kinds(), ["hello", "route", "ready"]);
				},
			);
		});

		it("gives a parent of the page's own origin nothing", async () => {
			// Opus, review round 1. p4's page framing p4's page: the parent records what its frame posts.
			await browser.open(`${origin}/me`);
			await browser.evaluate(`(() => {
				window.__fromFrame = [];
				const frame = document.createElement("iframe");
				addEventListener("message", (event) => { if (event.source === frame.contentWindow) window.__fromFrame.push(event.data); });
				frame.src = "/me";
				document.body.append(frame);
			})()`);
			await browser.wait(
				`document.querySelector("iframe").contentDocument?.getElementById("root")?.firstElementChild != null`,
			);
			// A message the frame posts now comes after any its bridge posted at its start, which came before its
			// render.
			await inFrame(`parent.postMessage("marker", "*")`);
			await browser.wait(`window.__fromFrame.includes("marker")`);
			assert.deepEqual(await browser.evaluate("window.__fromFrame"), ["marker"]);
		});
	});

	describe("routes", () => {
		it("goes to the route the shell names in one new history entry, without a reload, and reports it; Back too; refuses a key of no route", async () => {
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			await inFrame(`document.documentElement.dataset.marker = "kept"`);
			const length = await inFrame<number>("history.length");
			const consoleBefore = browser.console.length;
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "//evil.example/me", entry: "push" })`);
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" })`);
			await posted(`m.kind === "route" && m.key === "/me?tab=1"`);
			assert.equal(await inFrame("location.pathname + location.search"), "/me?tab=1");
			assert.equal(await inFrame("document.documentElement.dataset.marker"), "kept", "no reload");
			// Review round 3: the page alone writes the joint history; the shell pushes nothing for a move in its Pi.
			assert.equal(await inFrame("history.length"), length + 1, "one entry, the page's");
			await reported("named no route of the page's", consoleBefore);
			await inFrame("history.back()");
			await posted(
				`m.kind === "route" && m.key === "/me" && window.__got.filter(({ data }) => data.message.kind === "route").length === 3`,
			);
			assert.equal(await inFrame("location.pathname + location.search"), "/me");
			assert.equal(await inFrame("document.documentElement.dataset.marker"), "kept", "no reload");
			const routes = (await got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, ["/me replace", "/me?tab=1 push", "/me replace"]);
		});

		it("reports a route change in the page, a link and Back, once each", async () => {
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" })`);
			await posted(`m.kind === "route" && m.key === "/me?tab=1"`);
			// The switcher's Home, a link the page follows itself (`followLink`).
			await frameWait(`document.querySelector("[data-switcher]") !== null`);
			await inFrame(`document.querySelector("[data-switcher]").click()`);
			await frameWait(`document.querySelector("[data-switcher-home]") !== null`);
			await inFrame(`document.querySelector("[data-switcher-home]").click()`);
			// Home names its app in place (the home app, a fresh Pi's default): a replace before Back.
			await frameWait(`location.pathname + location.search === "/?app=@earendil-works/p4-home.app"`);
			await inFrame("history.back()");
			await frameWait(`location.search === "?tab=1"`);
			// A later move's report comes after any second report of these.
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=2", entry: "push" })`);
			await posted(`m.kind === "route" && m.key === "/me?tab=2"`);
			const routes = (await got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, [
				"/me replace",
				"/me?tab=1 push",
				"/ push",
				"/?app=@earendil-works/p4-home.app replace",
				"/me?tab=1 replace",
				"/me?tab=2 push",
			]);
		});
		it("reports a title of 256 code points whole, its last a surrogate pair", async () => {
			// Astra, round 1 of the port: a 256-code-point title ending in an emoji reached the shell ending in a lone
			// half.
			const title = `${"x".repeat(255)}\u{1f642}`;
			await frameWait(`document.getElementById("root")?.firstElementChild != null`);
			await inFrame(`document.title = ${JSON.stringify(title)}`);
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			const route = (await got()).find(({ message }) => message.kind === "route")?.message;
			assert.equal(route?.kind === "route" ? route.title : undefined, title);
		});

		it("reports its route again for a navigate to where it already is", async () => {
			// Review round 6: the shell waits for a route to settle the move it asked for; nothing moves here.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			const length = await inFrame<number>("history.length");
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me", entry: "push" })`);
			await browser.wait(`window.__got.filter(({ data }) => data.message.kind === "route").length === 2`);
			const routes = (await got()).flatMap(({ message }) =>
				message.kind === "route" ? [`${message.key} ${message.entry}`] : [],
			);
			assert.deepEqual(routes, ["/me replace", "/me replace"]);
			assert.equal(await inFrame("history.length"), length, "no new entry");
		});

		it("takes the shell's route in place of its history entry when the shell says replace", async () => {
			// Review round 4: the shell names the entry; a replace adds none.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			const length = await inFrame<number>("history.length");
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=3", entry: "replace" })`);
			await posted(`m.kind === "route" && m.key === "/me?tab=3" && m.entry === "replace"`);
			assert.equal(await inFrame("location.pathname + location.search"), "/me?tab=3");
			assert.equal(await inFrame("history.length"), length, "no new entry");
		});

		it("reports a Back the browser tells by popstate alone", async () => {
			// Astra, review round 4: WebKit 26.5 fires no currententrychange when a cross-origin frame goes Back. Here
			// Chromium's listeners of it hear no traversal, as there.
			await withFrameScript(
				`const add = Navigation.prototype.addEventListener;
				Navigation.prototype.addEventListener = function (type, listener, options) {
					if (type !== "currententrychange") return add.call(this, type, listener, options);
					const heard = (event) => {
						if (event.navigationType !== "traverse") return listener.call(this, event);
						document.documentElement.dataset.withheld = "traverse";
					};
					return add.call(this, type, heard, options);
				};`,
				async () => {
					await openShell();
					await browser.evaluate("__hello()");
					await posted(`m.kind === "ready"`);
					await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me?tab=1", entry: "push" })`);
					await posted(`m.kind === "route" && m.key === "/me?tab=1"`);
					await inFrame("history.back()");
					await posted(
						`m.kind === "route" && m.key === "/me" && window.__got.filter(({ data }) => data.message.kind === "route").length === 3`,
					);
					assert.equal(await inFrame("document.documentElement.dataset.withheld"), "traverse");
				},
			);
		});
	});

	describe("links", () => {
		it("opens a link in a new tab under the shell's link base, never under one of another origin", async () => {
			const base = `${shellOrigin}/pi/acme/11111111-0000-4000-8000-000000000000`;
			await browser.evaluate(`__hello(${JSON.stringify(base)})`);
			await posted(`m.kind === "ready"`);
			assert.equal(await opened(LINK, { ctrlKey: true }), `${base}/me`);
			// Astra, review round 1: a plain click on a link with target="_blank" opens a new tab too.
			const blank = `Object.assign(document.body.appendChild(document.createElement("a")), { href: "/me?tab=2", target: "_blank", textContent: "x" })`;
			assert.equal(await opened(blank, {}), `${base}/me?tab=2`);
			// A hello with a link base of another origin: its ready says it was taken.
			await browser.evaluate(`__hello("https://evil.example/pi")`);
			await posted(`m.kind === "ready" && m.sequence === 2`);
			assert.equal(await opened(LINK, { ctrlKey: true }), "");
		});

		it("gives the switcher's links their href under the link base: Copy Link copies what Ctrl opens", async () => {
			// Astra, round 1 of the port (decided in the item): the switcher's Home copied the bare frame URL while a Ctrl
			// click opened the shell's page.
			const base = `${shellOrigin}/pi/acme/p1`;
			await browser.evaluate(`__hello(${JSON.stringify(base)})`);
			await posted(`m.kind === "ready"`);
			await frameWait(`document.querySelector("[data-switcher]") !== null`);
			await inFrame(`document.querySelector("[data-switcher]").click()`);
			await frameWait(`document.querySelector("[data-switcher-home]") !== null`);
			const ctrl = await inFrame<{ href: string; prevented: boolean; opened: string }>(`(() => {
				delete document.documentElement.dataset.opened;
				const a = document.querySelector("[data-switcher-home]");
				// Last on the way up, after the page's handlers (React's root, the bridge's): whether they left the click
				// to the browser; then the test keeps the browser from opening the tab.
				let prevented = true;
				const last = (event) => { prevented = event.defaultPrevented; event.preventDefault(); };
				addEventListener("click", last, { once: true });
				a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ctrlKey: true }));
				return { href: a.href, prevented, opened: document.documentElement.dataset.opened ?? "" };
			})()`);
			// The href is the shell's page of home; the page neither prevents the Ctrl click nor opens a second tab.
			assert.deepEqual(ctrl, { href: base, prevented: false, opened: "" });
			// A plain pick moves the page in place, to its own route (the frame's origin); the Ctrl click closed the menu.
			await browser.evaluate(`__post({ kind: "navigate", version: 1, key: "/me", entry: "push" })`);
			await posted(`m.kind === "route" && m.key === "/me"`);
			await frameWait(`document.querySelector("[data-switcher-home]") === null`);
			await inFrame(`document.querySelector("[data-switcher]").click()`);
			await frameWait(`document.querySelector("[data-switcher-home]") !== null`);
			await inFrame(`document.querySelector("[data-switcher-home]").click()`);
			await frameWait(`location.pathname === "/" && location.origin === ${JSON.stringify(origin)}`);
			// Without a link base the href is the route itself.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready" && m.sequence === 2`);
			await frameWait(`document.querySelector("[data-switcher-home]") === null`);
			await inFrame(`document.querySelector("[data-switcher]").click()`);
			await frameWait(`document.querySelector("[data-switcher-home]")?.getAttribute("href") === "/"`);
		});

		/** A link to `/me` in the page (a frame expression), made once. */
		const LINK = `(document.querySelector("[data-test-link]") ?? (() => {
			const a = Object.assign(document.createElement("a"), { href: "/me", textContent: "me" });
			a.setAttribute("data-test-link", "");
			return document.body.appendChild(a);
		})())`;

		/** Clicks the link `link` (a frame expression) with `modifiers`; what the page opened (`""`: nothing). */
		async function opened(link: string, modifiers: { readonly ctrlKey?: true }): Promise<string> {
			await frameWait(`document.getElementById("root")?.firstElementChild != null`);
			// `window.open` is the page's own world's: the stand-in in that world records it on the document.
			return inFrame<string>(`(() => {
				delete document.documentElement.dataset.opened;
				const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...${JSON.stringify(modifiers)} });
				(${link}).dispatchEvent(click);
				return document.documentElement.dataset.opened ?? "";
			})()`);
		}
	});

	describe("departure", () => {
		it("says bye on its hello's port when the document is hidden for a reload, never through the window, and the next document hello", async () => {
			// Astra, review round 1: a bye through the window arrives without it, so the shell could not tell whose.
			await browser.evaluate("window.__autoHello = true; __hello()");
			await posted(`m.kind === "ready"`);
			await inFrame("location.reload()");
			await posted(`m.kind === "ready" && m.sequence === 2`);
			const recorded = await order();
			assert.deepEqual(recorded.slice(recorded.indexOf("frame ready") + 1, recorded.indexOf("frame ready") + 3), [
				"port bye",
				"frame hello",
			]);
			assert.deepEqual(await kinds("port"), ["bye"]);
			assert.deepEqual(await kinds("gone"), []);
			assert.equal((await kinds()).includes("bye"), false);
		});

		it("says nothing when hidden before the shell's hello, and after a restore from the back-forward cache only hello", async () => {
			// Opus and Astra, review round 1: a bye that waited for the shell's origin went after the restored
			// document's hello, and the shell stayed covered.
			await inFrame(`(() => {
				dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
				dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			})()`);
			await browser.wait(
				`window.__got.filter(({ from, data }) => from === "frame" && data.message.kind === "hello").length === 2`,
			);
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			// A later hello's answer comes after anything the first hello let go.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready" && m.sequence === 2`);
			assert.deepEqual(await kinds(), ["hello", "hello", "route", "ready", "route", "ready"]);
			assert.deepEqual(await kinds("port"), []);
			assert.deepEqual(await kinds("gone"), []);
		});

		it("says only hello when restored after the handshake, its route and ready once the shell answers", async () => {
			// Astra, round 1 of the port: the visit the hidden document ended still reported its route between the
			// restored document's hello and the shell's answer (ERNDL-1474 §4: only hello until answered).
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			await inFrame(`(() => {
				dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
				dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
				history.pushState(null, "", "/me?restore=1");
				parent.postMessage({ channel: "pi-host", message: { kind: "marker" } }, "*");
			})()`);
			await browser.wait(`__got.some(({ data }) => data.message.kind === "marker")`);
			// A change before the shell's answer is not this visit's.
			await browser.evaluate(
				`__post({ kind: "values", version: 1, sequence: __next(), values: {
					...${JSON.stringify(AREAS)},
					titlebarArea: { x: 300, y: 0, width: 800, height: 48 },
				} })`,
			);
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready" && m.sequence === 3`);
			const framed = await browser.evaluate<string[]>(
				`__got.filter(({ from }) => from === "frame")
					.map(({ data: { message } }) => message.kind === "route" ? "route " + message.key : message.kind)`,
			);
			assert.deepEqual(framed, ["hello", "route /me", "ready", "hello", "marker", "route /me?restore=1", "ready"]);
			assert.equal(await property("--titlebar-area-x"), "180px");
			assert.deepEqual(await kinds("port"), ["bye"]);
		});

		it("an apply of the plugin says bye through the window, then hello; the next bridge learns the origin again", async () => {
			// Opus, review round 1.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready"`);
			const file = join(builtIn, "host-bridge", "web.tsx");
			await writeFile(
				file,
				`${await readFile(file, "utf8")}\n(globalThis as { __applied?: boolean }).__applied = true;\n`,
			);
			await until(t.plugins, (state) => state.dirty.length > 0, within("the edit seen", context));
			await t.apply(context);
			await browser.wait(
				`window.__got.filter(({ from, data }) => from === "frame" && data.message.kind === "hello").length === 2`,
			);
			// The shell answers the new bridge's hello only now: what the bridge sends meanwhile waits for its origin.
			await browser.evaluate("__hello()");
			await posted(`m.kind === "ready" && m.sequence === 2`);
			const recorded = await order();
			assert.deepEqual(recorded.slice(recorded.indexOf("frame ready")), [
				"frame ready",
				"frame bye",
				"frame hello",
				"shell hello 2",
				"frame route",
				"frame ready",
			]);
			assert.ok((await got()).every((entry) => entry.origin === origin));
			assert.deepEqual(await kinds("port"), []);
			assert.deepEqual(t.errors, []);
		});
	});
});
