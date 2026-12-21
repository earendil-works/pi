// The transports (`transport.ts`): their own rules in Node on a fake page (`fake-page.ts`), framed (a parent of another
// origin standing in for the shell's window) and an app's channel; and in Chromium (only when asked:
// `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on Pi Roam's real server, who is a host, what a framed page takes,
// and its `bye`.

import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import type { HostMessage, PageMessage, Values } from "../spec/schemas.ts";
import { CHANNEL, VERSION } from "../spec/wire.ts";
import { hostTransport, type Transport } from "../transport.ts";
import { AppPage, areas, READY } from "./app-page.ts";
import { FakePage } from "./fake-page.ts";
import { COUNT_RECEIVED } from "./in-frame.ts";
import { AREAS, ShellPage } from "./shell-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

/** The shell's origin. */
const SHELL = "https://shell.test";

/** The shell's values under its bar. */
const VALUES: Values = {
	insets: { top: 0, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 0, y: 0, width: 800, height: 0 },
	regions: [],
};

/** The shell's `hello` as it sends it. */
const HELLO: HostMessage = { kind: "hello", version: VERSION, sequence: 1, values: VALUES, capabilities: ["route"] };

/** The shell's change of the values. */
const CHANGE: HostMessage = { kind: "values", version: VERSION, sequence: 2, values: VALUES };

/** A port standing in for a transferred `MessagePort`: what was posted on it, and whether it was closed. */
class Port {
	readonly posted: unknown[] = [];
	closed = false;

	postMessage(message: unknown): void {
		this.posted.push(message);
	}

	close(): void {
		this.closed = true;
	}
}

/** The page's message of `kind`. */
function message(kind: "hello" | "bye" | "route" | "ready"): PageMessage {
	switch (kind) {
		case "route":
			return { kind, version: VERSION, key: "/w/pi/settings", title: "Pi Roam", entry: "replace" };
		case "hello":
			return { kind, version: VERSION, appearance: "system" };
		case "ready":
			return { kind, version: VERSION, sequence: 1 };
		case "bye":
			return { kind, version: VERSION };
	}
}

/** How many times the transports called the bridge's reader. */
let reads = 0;

/** Every message the shell sends here is taken but those marked refused: the bridge's reader is not tested here. */
const read = (value: unknown) => {
	reads++;
	const host = value as HostMessage & { refused?: true };
	return host?.refused === true ? undefined : host;
};

/** What the transport handed the bridge, as `<kind> <number>`. */
function takenOf(host: HostMessage): string {
	switch (host.kind) {
		case "hello":
		case "values":
			return `${host.kind} ${host.sequence}`;
		default:
			return host.kind;
	}
}

describe("the framed transport", () => {
	let page: FakePage;
	/** What the page posted to its parent: each message's kind and the origin it was posted for. */
	let sent: { kind: PageMessage["kind"]; to: string }[];
	/** What the transport handed the bridge: each message's kind and number. */
	let taken: string[];
	let parent: object;
	let transport: Transport;
	let stop: () => void;

	beforeEach(() => {
		page = new FakePage();
		sent = [];
		taken = [];
		parent = {
			get location(): never {
				throw new Error("another origin");
			},
			postMessage: (framed: { message: PageMessage }, to: string) =>
				void sent.push({ kind: framed.message.kind, to }),
		};
		Object.assign(globalThis, { window: { parent } });
		const made = hostTransport();
		assert.notEqual(made, undefined);
		transport = made!;
		reads = 0;
		stop = transport.listen(read, (host) => void taken.push(takenOf(host)));
	});

	afterEach(() => {
		stop();
		Reflect.deleteProperty(globalThis, "window");
		page.uninstall();
	});

	/** The shell posts `host` with `ports`, in the envelope, from `origin`. */
	const receive = (host: object, ports: Port[] = [], origin = SHELL) =>
		page.dispatch("message", { source: parent, origin, data: { channel: CHANNEL, message: host }, ports });

	it("sends only hello, to any origin, before a host hello pinned the shell's", () => {
		for (const kind of ["hello", "route", "ready", "bye"] as const) transport.send(message(kind));
		assert.deepEqual(sent, [{ kind: "hello", to: "*" }], "only hello before the origin is pinned");
	});

	it("pins the shell's origin at the first host hello taken: then sends there only, and takes only its messages", () => {
		receive(CHANGE);
		receive({ ...HELLO, refused: true });
		transport.send(message("route"));
		assert.deepEqual(sent, [], "neither a change nor a hello the reader refused pins it");
		receive(HELLO);
		for (const kind of ["hello", "route", "bye"] as const) transport.send(message(kind));
		assert.deepEqual(sent, [
			{ kind: "hello", to: SHELL },
			{ kind: "route", to: SHELL },
			{ kind: "bye", to: SHELL },
		]);
		receive({ ...CHANGE, sequence: 3 }, [], "https://other.test");
		receive({ ...CHANGE, sequence: 4 });
		assert.deepEqual(taken, ["values 2", "hello 1", "values 4"]);
	});

	it("takes nothing from another window or outside the envelope", () => {
		page.dispatch("message", { source: {}, origin: SHELL, data: { channel: CHANNEL, message: HELLO }, ports: [] });
		page.dispatch("message", { source: parent, origin: SHELL, data: HELLO, ports: [] });
		page.dispatch("message", {
			source: parent,
			origin: SHELL,
			data: { channel: CHANNEL, message: HELLO, more: 1 },
			ports: [],
		});
		assert.deepEqual(taken, []);
		assert.equal(reads, 0, "the reader never runs for them");
	});

	it("keeps the latest taken hello's port as the departure port, says bye there only, and closes it at the stop", () => {
		transport.depart();
		transport.arrive();
		const first = new Port();
		const second = new Port();
		receive(HELLO, [first]);
		receive(CHANGE, [new Port()]);
		receive({ ...HELLO, sequence: 3, refused: true }, [new Port()]);
		transport.depart();
		transport.arrive();
		assert.deepEqual(first.posted, [{ channel: CHANNEL, message: { kind: "bye", version: VERSION } }]);
		receive({ ...HELLO, sequence: 4 }, [second]);
		assert.equal(first.closed, true);
		transport.depart();
		assert.equal(first.posted.length, 1);
		assert.equal(second.posted.length, 1);
		assert.deepEqual(sent, [], "never through the window");
		stop();
		assert.equal(second.closed, true);
	});

	it("takes nothing while the document is hidden, pinning no origin and taking no port, until a restore", () => {
		const port = new Port();
		transport.depart();
		receive(HELLO, [port]);
		transport.send(message("route"));
		transport.depart();
		assert.deepEqual(taken, [], "nothing taken while hidden");
		assert.deepEqual(sent, [], "no origin pinned");
		assert.deepEqual(port.posted, [], "no port taken");
		transport.arrive();
		receive(HELLO, [port]);
		assert.deepEqual(taken, ["hello 1"]);
	});

	it("keeps the pinned origin across the back-forward cache", () => {
		receive(HELLO);
		transport.depart();
		transport.arrive();
		transport.send(message("hello"));
		assert.deepEqual(sent, [{ kind: "hello", to: SHELL }]);
	});
});

describe("an app's transport", () => {
	let page: FakePage;
	let sent: PageMessage[];
	let taken: string[];
	let transport: Transport;
	let stop: () => void;

	beforeEach(() => {
		page = new FakePage();
		sent = [];
		taken = [];
		Object.assign(globalThis, {
			webkit: { messageHandlers: { piHost: { postMessage: (message: PageMessage) => void sent.push(message) } } },
		});
		transport = hostTransport()!;
		stop = transport.listen(read, (host, origin) => void taken.push(`${host.kind} ${origin}`));
	});

	afterEach(() => {
		stop();
		Reflect.deleteProperty(globalThis, "webkit");
		page.uninstall();
	});

	it("sends through the app's channel, bye on departure too, and takes the app's events, from no origin", () => {
		page.dispatch("pi-host", { detail: HELLO });
		transport.send(message("hello"));
		transport.depart();
		assert.deepEqual(
			sent.map((m) => m.kind),
			["hello", "bye"],
		);
		assert.deepEqual(taken, ["hello undefined"]);
	});

	it("takes nothing while the document is hidden, until a restore", () => {
		transport.depart();
		page.dispatch("pi-host", { detail: HELLO });
		transport.arrive();
		page.dispatch("pi-host", { detail: CHANGE });
		assert.deepEqual(taken, ["values undefined"]);
	});
});

describe("the transports in a browser", { skip: BROWSER_SKIP }, () => {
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

	describe("an app's channel", () => {
		it("sends hello and ready through chrome.webview", async () => {
			await app.open(areas(DESKTOP.width), DESKTOP, { webview2: true });
			await app.ready();
			assert.deepEqual(
				(await app.sent()).map((m) => m.kind),
				["hello", "ready"],
			);
			assert.deepEqual(await app.shapes(), [READY]);
		});
	});

	describe("framed", () => {
		beforeEach(() => shell.openShell());

		it("renders at once and says hello first, for any origin, and nothing else until the shell answered", async () => {
			await shell.frameWait(`performance.getEntriesByName("first-contentful-paint").length > 0`);
			await shell.frameWait(`document.getElementById("root")?.firstElementChild != null`);
			assert.deepEqual(await shell.got(), [
				{ origin: pi.origin, message: { kind: "hello", version: VERSION, appearance: "system" } },
			]);
			assert.equal(await shell.property("--titlebar-area-x"), "", "no values before the shell's hello");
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
			await shell.reported("a malformed message from the host", consoleBefore);
			// The shell's hello, sent after them all: had any of them been taken, the page would hold its number (5, 6,
			// 7 or 99, all newer) and answer this hello with it; it answers with this one's, and nothing came before.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			assert.deepEqual(await shell.kinds(), ["hello", "route", "ready"]);
			assert.deepEqual(await shell.readies(), [1]);
			const reports = browser.console.slice(consoleBefore).filter((line) => line.includes("host-bridge: "));
			assert.equal(reports.length, 1, reports.join("\n"));
			assert.ok(reports[0]?.includes("a malformed message from the host"));
		});

		it("takes an app's transport, never the framed one, when an app's handler is there", async () => {
			// An app's page inside a frame of another origin stays the app's. The app answers the
			// page's hello with its own.
			await shell.withFrameScript(
				`const record = (message) => {
					document.documentElement.dataset.sent = (document.documentElement.dataset.sent ?? "") + message.kind + " ";
					if (message.kind !== "hello") return;
					const detail = { kind: "hello", version: 1, sequence: 1, values: ${JSON.stringify(AREAS)}, capabilities: [] };
					setTimeout(() => dispatchEvent(new CustomEvent("pi-host", { detail })), 0);
				};
				window.webkit = { messageHandlers: { piHost: { postMessage: record } } };`,
				async () => {
					await browser.open(`${shell.origin}/?src=${encodeURIComponent(`${pi.origin}${pi.page}`)}`);
					await shell.frameWait(`document.documentElement.dataset.sent?.includes("ready")`);
					assert.deepEqual(await shell.got(), []);
					assert.equal(await shell.property("--titlebar-area-x"), "180px");
				},
			);
		});

		it("takes the framed one when only an element is named webkit", async () => {
			// The window's named properties find an element by its id.
			await shell.withFrameScript(
				`new MutationObserver((_, observer) => {
					if (document.documentElement === null) return;
					document.documentElement.append(Object.assign(document.createElement("div"), { id: "webkit" }));
					observer.disconnect();
				}).observe(document, { childList: true, subtree: true });`,
				async () => {
					await shell.openShell();
					await browser.evaluate("__hello()");
					await shell.posted(`m.kind === "ready"`);
					assert.equal(await shell.inFrame(`window.webkit instanceof HTMLDivElement`), true);
					assert.deepEqual(await shell.kinds(), ["hello", "route", "ready"]);
				},
			);
		});

		it("gives a parent of the page's own origin nothing", async () => {
			// Pi Roam's page framing Pi Roam's page: the parent records what its frame posts.
			await browser.open(`${pi.origin}${pi.page}`);
			await browser.evaluate(`(() => {
				window.__fromFrame = [];
				const frame = document.createElement("iframe");
				addEventListener("message", (event) => { if (event.source === frame.contentWindow) window.__fromFrame.push(event.data); });
				frame.src = "${pi.page}";
				document.body.append(frame);
			})()`);
			await browser.wait(
				`document.querySelector("iframe").contentDocument?.getElementById("root")?.firstElementChild != null`,
			);
			// A message the frame posts now comes after any its bridge posted at its start, which came before its
			// render.
			await shell.inFrame(`parent.postMessage("marker", "*")`);
			await browser.wait(`window.__fromFrame.includes("marker")`);
			assert.deepEqual(await browser.evaluate("window.__fromFrame"), ["marker"]);
		});
	});

	describe("departure", () => {
		beforeEach(() => shell.openShell());

		it("says bye on its hello's port when the document is hidden for a reload, never through the window, and the next document hello", async () => {
			// A bye through the window arrives without it, so the shell could not tell whose.
			await browser.evaluate("window.__autoHello = true; __hello()");
			await shell.posted(`m.kind === "ready"`);
			await shell.inFrame("location.reload()");
			// The port and the window are separate queues: each effect is waited for, in no order.
			await browser.wait("window.__ports.length === 1");
			await shell.posted(`m.kind === "ready" && m.sequence === 2`);
			assert.deepEqual(await browser.evaluate("window.__ports"), [1], "the bye on the first hello's port");
			assert.deepEqual(await shell.kinds("port"), ["bye"]);
			assert.deepEqual(await shell.kinds("gone"), []);
			assert.equal((await shell.kinds()).includes("bye"), false);
		});

		it("says nothing when hidden before the shell's hello, and after a restore from the back-forward cache only hello", async () => {
			// Before the shell's hello there is no origin and no port: the hidden document's bye goes nowhere.
			await shell.inFrame(`(() => {
				dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
				dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
			})()`);
			await browser.wait(
				`window.__got.filter(({ from, data }) => from === "frame" && data.message.kind === "hello").length === 2`,
			);
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			// A later hello's answer comes after anything the first hello let go.
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready" && m.sequence === 2`);
			assert.deepEqual(await shell.kinds(), ["hello", "hello", "route", "ready", "route", "ready"]);
			assert.deepEqual(await shell.kinds("port"), []);
			assert.deepEqual(await shell.kinds("gone"), []);
		});

		it("takes no hello while hidden: a late one pins nothing and gives no port; restored, the next is answered", async () => {
			await shell.inFrame(COUNT_RECEIVED);
			await shell.inFrame(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
			await browser.evaluate("__hello()");
			await shell.frameWait(`document.documentElement.dataset.received === "1"`);
			await shell.inFrame(`dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))`);
			await browser.evaluate("__hello()");
			await shell.posted(`m.kind === "ready"`);
			assert.deepEqual(await shell.readies(), [2], "the late hello owes no ready");
			assert.deepEqual(await shell.kinds(), ["hello", "hello", "route", "ready"]);
			// Hidden again: its bye goes on the port of the hello taken, never the late one's.
			await shell.inFrame(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
			await browser.wait("window.__ports.length === 1");
			assert.deepEqual(await browser.evaluate("window.__ports"), [2]);
		});
	});
});
