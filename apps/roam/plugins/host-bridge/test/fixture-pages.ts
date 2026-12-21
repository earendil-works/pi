// The shared fixture's pages in Chromium (`spec/fixture/`): a server of its files on an origin of their own, as hosts
// serve them, and a browser whose pages have an app as the spec has it (WebKit's handler, `APP`).

import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { Browser } from "@earendil-works/pi-roam/v1/testing";

/** The fixture's folder. */
export const FIXTURE = fileURLToPath(new URL("../spec/fixture/", import.meta.url));

/** A server on an origin of its own, and how to close it. */
export type Served = { readonly origin: string; close(): Promise<void> };

/** Serves the fixture's files on an origin of their own (`stand-in.html` at the root). */
export function serveFixture(): Promise<Served> {
	return serve(
		createServer(async (request, response) => {
			const name = new URL(request.url ?? "/", "http://x").pathname.slice(1) || "stand-in.html";
			try {
				const body = await readFile(`${FIXTURE}${name}`);
				response.writeHead(200, { "content-type": TYPES[extname(name)] ?? "application/octet-stream" });
				response.end(body);
			} catch {
				response.writeHead(404).end();
			}
		}),
	);
}

/** Serves one page, `html`, at the root of an origin of its own. */
export function servePage(html: string): Promise<Served> {
	return serve(
		createServer((_request, response) => {
			response.writeHead(200, { "content-type": TYPES[".html"] });
			response.end(html);
		}),
	);
}

/** `server` listening on the loopback, with its origin. */
async function serve(server: Server): Promise<Served> {
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return {
		origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}

/** Content types of the fixture's files. */
const TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json",
};

/** A browser whose every page has the app (`APP`) before its scripts run. */
export async function appBrowser(): Promise<Browser> {
	const browser = await Browser.start();
	try {
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: APP });
	} catch (error) {
		await browser.close();
		throw error;
	}
	return browser;
}

/**
 * The app as the spec has it, run before the page's scripts: WebKit's handler records the page's messages in
 * `window.__sent` and answers each page `hello` with the host's, numbered, with the capabilities the page's address
 * names (`?capabilities=pointer,signIn`, kept for the tab's later loads; the pointer's by default). With
 * `?host=manual` it answers nothing: the test dispatches the host's messages itself (`hostSays`).
 */
const APP = `(() => {
	window.__sent = [];
	window.__values = {
		insets: { top: 52, right: 0, bottom: 0, left: 0 },
		titlebarArea: { x: 80, y: 0, width: 920, height: 52 },
		regions: [{ id: "window-controls", x: 19, y: 19, width: 52, height: 14 }],
	};
	const query = new URLSearchParams(location.search);
	// The app's, not the page's: kept for the tab, as a page's router rewrites its address before it loads again.
	const named = query.get("capabilities") ?? sessionStorage.getItem("__capabilities");
	if (named !== null) sessionStorage.setItem("__capabilities", named);
	const capabilities = named === null ? ["pointer"] : named.split(",");
	let sequence = 0;
	window.webkit = { messageHandlers: { piHost: { postMessage: (message) => {
		window.__sent.push(JSON.parse(JSON.stringify(message)));
		if (message.kind !== "hello" || query.get("host") === "manual") return;
		const detail = { kind: "hello", version: 1, sequence: ++sequence, values: window.__values, capabilities };
		setTimeout(() => dispatchEvent(new CustomEvent("pi-host", { detail })), 0);
	} } } };
})()`;

/** The expression that dispatches `message` from the app, as the app's script does. */
export function hostSays(message: object): string {
	return `dispatchEvent(new CustomEvent("pi-host", { detail: ${JSON.stringify(message)} }))`;
}

/** Paint timing hidden, as WebKit as Playwright ships it has none: not among the supported types, nothing observed. */
export const NO_PAINTS = `(() => {
	const types = PerformanceObserver.supportedEntryTypes.filter((type) => type !== "paint");
	Object.defineProperty(PerformanceObserver, "supportedEntryTypes", { get: () => types, configurable: true });
	const observe = PerformanceObserver.prototype.observe;
	PerformanceObserver.prototype.observe = function (options) {
		if (options?.type !== "paint" && !(options?.entryTypes ?? []).includes("paint")) observe.call(this, options);
	};
})()`;
