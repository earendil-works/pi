// The signed-in page framed by the Radius shell's stand-in, for the browser suites (`signed-in.test.ts`,
// `route.test.ts`, `transport.test.ts`, `web.test.ts`, `link-page-framed.test.ts`): a parent of another origin that
// records what its frame posts and answers as a test says, on the Pi of `test-pi.ts`, which lets that origin frame its
// pages.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type Context, checkValue, until } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, within } from "@earendil-works/pi-roam/v1/testing";
import { pluginFile } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { PageMessage, type Values } from "../spec/schemas.ts";
import { CHANNEL } from "../spec/wire.ts";
import { frameWait, inFrame } from "./in-frame.ts";
import type { TestPi } from "./test-pi.ts";

/** Values as the Radius shell gives them: its controls over the page's top bar, which ends at 48 px. */
export const AREAS: Values = {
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
 * envelope, `__hello(linkBase, areas)` the shell's `hello` with its initial layout, the capability `route` and a port of
 * its own; `__next()` takes the next number.
 */
function shell(width: number): string {
	return `<!doctype html><body style="margin:0"><iframe style="border:0;width:${width}px;height:900px"></iframe><script>
const frame = document.querySelector("iframe");
frame.src = new URL(location.href).searchParams.get("src");
const target = new URL(frame.src).origin;
window.__got = [];
window.__ports = [];
window.__autoHello = false;
let sequence = 0;
window.__next = () => ++sequence;
const record = (from, origin, data) => {
	window.__got.push({ from, origin, data });
	if (window.__autoHello && from === "frame" && data?.message?.kind === "hello") __hello();
};
window.__post = (message, origin = target, ports = []) => frame.contentWindow.postMessage({ channel: "pi-host", message }, origin, ports);
window.__hello = (linkBase, areas = ${JSON.stringify(AREAS)}) => {
	const values = { ...areas, ...(linkBase === undefined ? {} : { linkBase }) };
	const message = { kind: "hello", version: 1, sequence: ++sequence, values, capabilities: ["route"] };
	const channel = new MessageChannel();
	channel.port1.onmessage = (event) => {
		window.__ports.push(message.sequence);
		record("port", target, event.data);
	};
	window.__got.push({ from: "shell", origin: location.origin, data: { channel: "pi-host", message } });
	__post(message, target, [channel.port2]);
};
addEventListener("message", (event) => {
	const from = event.source === frame.contentWindow ? "frame" : event.source === null ? "gone" : "other";
	if (from !== "other") record(from, event.origin, event.data);
});
</script></body>`;
}

/** A frame beside the Pi's, on the shell's origin, which posts a `hello` numbered 99 to the Pi's frame. */
const SIBLING = `<script>parent.frames[0].postMessage({ channel: "pi-host", message: { kind: "hello", version: 1, sequence: 99, values: ${JSON.stringify(AREAS)}, capabilities: [] } }, "*");</script>`;

/**
 * Who posted a recorded message: the frame's window, no window, a `hello`'s port, or the stand-in itself (a `hello`).
 */
export type From = "frame" | "gone" | "port" | "shell";

/** The shell's stand-in over the Pi of `pi`, and what the tests read of it. */
export class ShellPage {
	readonly #pi: TestPi;
	readonly #server: Server;
	/** The shell's origin. */
	readonly origin: string;

	private constructor(pi: TestPi, server: Server, origin: string) {
		this.#pi = pi;
		this.#server = server;
		this.origin = origin;
	}

	/**
	 * Serves the shell's stand-in and lets its origin frame the Pi's pages, as the relay's verified framer does in
	 * Radius, and the Pi's own origin too, for a parent of the page's own origin (as an artifact preview would be).
	 */
	static async start(pi: TestPi, context: Context, width = DESKTOP.width): Promise<ShellPage> {
		const page = shell(width);
		const server = createServer((request, response) => {
			response.setHeader("Content-Type", "text/html");
			response.end(request.url?.startsWith("/sibling") === true ? SIBLING : page);
		});
		await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		try {
			const t = pi.server;
			await writeFile(
				await pluginFile(t.userRoot, "framer", "server.ts"),
				`import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((host) => contribute(host, "framer.http", (self) => self.contribute(Http, { framers: ${JSON.stringify([origin, pi.origin])}, csp: { "frame-src": ["'self'"] } })));
`,
			);
			await until(t.plugins, (state) => state.set, within("the framer seen", context));
			await t.apply(context);
		} catch (error) {
			await new Promise((done) => server.close(done));
			throw error;
		}
		return new ShellPage(pi, server, origin);
	}

	/** Stops serving the shell. */
	close(): Promise<void> {
		return new Promise((done) => this.#server.close(() => done()));
	}

	get #browser(): Browser {
		return this.#pi.browser;
	}

	/**
	 * Opens the shell's stand-in framing the Pi's page at `path` (by default `TestPi.page`), and waits for the frame's
	 * first message.
	 */
	readonly openShell = async (path = this.#pi.page): Promise<void> => {
		await this.#browser.size(DESKTOP);
		await this.#browser.open(`${this.origin}/?src=${encodeURIComponent(`${this.#pi.origin}${path}`)}`);
		await this.#browser.wait("window.__got.length > 0");
	};

	/**
	 * What the frame posted so far through `from` (its window by default): each in the envelope, its message checked
	 * against the wire format.
	 */
	readonly got = async (from: From = "frame"): Promise<{ origin: string; message: PageMessage }[]> => {
		const posted =
			await this.#browser.evaluate<
				{ from: From; origin: string; data: { channel: string; message: PageMessage } }[]
			>("window.__got");
		return posted
			.filter((entry) => entry.from === from)
			.map(({ origin: at, data }) => {
				assert.deepEqual(Object.keys(data).sort(), ["channel", "message"]);
				assert.equal(data.channel, CHANNEL);
				assert.equal(checkValue(PageMessage, data.message), undefined, JSON.stringify(data.message));
				return { origin: at, message: data.message };
			});
	};

	/** The kinds of the frame's messages through `from` so far. */
	readonly kinds = async (from: From = "frame") => (await this.got(from)).map(({ message }) => message.kind);

	/** Everything recorded so far, in order, as `<from> <kind>` (`shell hello 2` for the stand-in's `hello`s). */
	readonly order = () =>
		this.#browser.evaluate<string[]>(
			`window.__got.map(({ from, data: { message } }) => [from, message.kind, ...(from === "shell" ? [message.sequence] : [])].join(" "))`,
		);

	/** The numbers of the frame's `ready`s so far. */
	readonly readies = async () =>
		(await this.got()).flatMap(({ message }) => (message.kind === "ready" ? [message.sequence] : []));

	/** Waits until the frame posted a message satisfying `holds` (a page expression over `m`, the message). */
	readonly posted = (holds: string) =>
		this.#browser.wait(
			`window.__got.some(({ from, data }) => { const m = data.message; return from === "frame" && ${holds}; })`,
		);

	/** The value of `expression` in the Pi's frame. */
	readonly inFrame = <T>(expression: string) => inFrame<T>(this.#browser, expression);

	/** Waits until `expression` holds in the Pi's frame. */
	readonly frameWait = (expression: string) => frameWait(this.#browser, expression);

	/** Waits until the page logged a line with `text` since the console's line `from`. */
	readonly reported = (text: string, from: number) =>
		eventually(
			() => this.#browser.console.slice(from),
			(lines) => lines.some((line) => line.includes(text)),
		);

	/** The safe-area property `name` on the frame's root. */
	readonly property = (name: string) =>
		this.inFrame<string>(`document.documentElement.style.getPropertyValue(${JSON.stringify(name)})`);

	/** Runs `fn` with `source` run in every frame's document before its scripts. */
	readonly withFrameScript = async (source: string, fn: () => Promise<void>): Promise<void> => {
		const { identifier } = (await this.#browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (window !== top) { ${source} }`,
		})) as { identifier: string };
		try {
			await fn();
		} finally {
			await this.#browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		}
	};
}
