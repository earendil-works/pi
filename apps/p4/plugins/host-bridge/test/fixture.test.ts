// The shared fixture every host's tests use (`fixture/`, ERNDL-1474 section 8): the committed `stand-in.js` and
// `conformance.json` are what a fresh build makes; the page's and a host's readers take each message of the
// conformance cases as the cases say; the route keys are the page's own as they say; the reference host follows every
// trace; the stand-in checks messages with the page's own `checkValue`, its validator compiled once per schema. In
// Chromium (only when asked: `P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`): the stand-in in an app paints p4's
// canvas, says `hello`, applies the host's `hello`, shows its values and says `ready` with their number, and a host's
// change is applied.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { num, checkValue as pageCheck } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, Browser } from "@earendil-works/p4/v1/testing";
import { isRouteKey, readHostMessage, readPageMessage } from "../bridge.ts";
import { fixtureFiles } from "./fixture/build.ts";
import { HOST_MESSAGES, PAGE_MESSAGES, ROUTE_KEYS, TRACES, WINDOW_TRACES } from "./fixture/conformance.ts";
import { ReferenceHost } from "./fixture/reference-host.ts";
import { ReferenceWindow } from "./fixture/reference-window.ts";
import { checkValue as standInCheck } from "./fixture/shim-v1.ts";

/** The fixture's folder. */
const FIXTURE = fileURLToPath(new URL("./fixture/", import.meta.url));

describe("the shared fixture", () => {
	it("is committed as a fresh build makes it", async () => {
		for (const [name, text] of Object.entries(await fixtureFiles())) {
			assert.equal(await readFile(`${FIXTURE}${name}`, "utf8"), text, `${name} is stale: run fixture/build.ts`);
		}
	});

	it("holds the conformance cases as they are written, character for character", async () => {
		// ERNDL-1199's report: DEL reached the file as U+FFFD through the formatter, and the fresh build did too.
		const committed: unknown = JSON.parse(await readFile(`${FIXTURE}conformance.json`, "utf8"));
		assert.deepEqual(committed, {
			spec: "ERNDL-1474",
			version: 1,
			hostMessages: HOST_MESSAGES,
			pageMessages: PAGE_MESSAGES,
			routeKeys: ROUTE_KEYS,
			traces: TRACES,
			windowTraces: WINDOW_TRACES,
		});
	});
});

describe("the stand-in's checks", () => {
	// Astra, round 1 of the port: the stand-in compiled the schema at every message (each pointer move), the page once.
	it("compile a schema once, as the page's do: the second message reads nothing of it", () => {
		const readsOnSecond = (check: typeof pageCheck) => {
			let reads = 0;
			const schema = new Proxy(num({ min: 0, max: 100_000 }), {
				get(target, key, receiver) {
					if (key === "type") reads++;
					return Reflect.get(target, key, receiver);
				},
			});
			assert.equal(check(schema, 52), undefined);
			reads = 0;
			assert.equal(check(schema, 53), undefined);
			return reads;
		};
		assert.equal(readsOnSecond(pageCheck), 0);
		assert.equal(readsOnSecond(standInCheck), 0);
	});
});

describe("the conformance cases", () => {
	it("are how the page takes each host message", () => {
		for (const { name, message, expect } of HOST_MESSAGES) assert.equal(readHostMessage(message).kind, expect, name);
	});

	it("are how a host takes each page message", () => {
		for (const { name, message, expect } of PAGE_MESSAGES) assert.equal(readPageMessage(message).kind, expect, name);
	});

	it("name the page's own route keys", () => {
		for (const { key, own } of ROUTE_KEYS) assert.equal(isRouteKey(key), own, key);
	});

	it("are traces the reference host follows, step by step", () => {
		for (const trace of TRACES) {
			const host = new ReferenceHost();
			trace.steps.forEach((step, index) => {
				const at = `${trace.name}, step ${index + 1}`;
				assert.deepEqual(host.take(step.event), step.sends, at);
				assert.equal(host.covered, step.covered, at);
			});
		}
	});

	it("are window traces the reference window follows, step by step", () => {
		for (const trace of WINDOW_TRACES) {
			const window = new ReferenceWindow(trace.route);
			trace.steps.forEach((step, index) => {
				const at = `${trace.name}, step ${index + 1}`;
				assert.deepEqual(window.take(step.event), step.effects, at);
				assert.deepEqual(window.view(), step.view, at);
			});
		}
	});
});

describe("the stand-in in an app", { skip: BROWSER_SKIP }, () => {
	let server: Server;
	let origin: string;
	let browser: Browser;

	before(async () => {
		server = createServer(async (request, response) => {
			const name = new URL(request.url ?? "/", "http://x").pathname.slice(1) || "stand-in.html";
			try {
				const body = await readFile(`${FIXTURE}${name}`);
				response.writeHead(200, { "content-type": TYPES[extname(name)] ?? "application/octet-stream" });
				response.end(body);
			} catch {
				response.writeHead(404).end();
			}
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		browser = await Browser.start();
		// An app as the spec has it: WebKit's handler records the page's messages and answers its `hello` with the
		// host's, numbered, with the pointer capability.
		await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: APP });
	});

	after(async () => {
		await browser?.close();
		await new Promise((resolve) => server?.close(resolve));
	});

	it("says hello, applies the host's hello, shows its values and says ready with their number; a change is applied", async () => {
		await browser.open(`${origin}/stand-in.html`);
		await browser.wait(`window.__sent.some((m) => m.kind === "ready")`);
		const sent = await browser.evaluate<{ kind: string }[]>("window.__sent");
		assert.deepEqual(sent, [
			{ kind: "hello", version: 1, appearance: "system" },
			{ kind: "ready", version: 1, sequence: 1 },
		]);
		// p4's canvas, as the apps' covers paint it (the Windows app's review, round 1).
		assert.equal(
			await browser.evaluate("getComputedStyle(document.documentElement).backgroundColor"),
			"rgb(248, 248, 248)",
		);
		const shown = () => browser.evaluate<string>(`document.querySelector("[data-stand-in-values]").textContent`);
		assert.equal(JSON.parse(await shown()).titlebarX, "80px");
		await browser.evaluate(
			`dispatchEvent(new CustomEvent("pi-host", { detail: { kind: "values", version: 1, sequence: 2, values: { ...window.__values, titlebarArea: { x: 90, y: 0, width: 900, height: 52 } } } }))`,
		);
		await browser.wait(
			`JSON.parse(document.querySelector("[data-stand-in-values]").textContent).titlebarX === "90px"`,
		);
		assert.equal((await browser.evaluate<unknown[]>("window.__sent")).length, 2, "a change is not answered");
	});
});

/** Content types of the fixture's files. */
const TYPES: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json",
};

/** The app's stand-in, run before the page's scripts (see the test's `before`). */
const APP = `(() => {
	window.__sent = [];
	window.__values = {
		insets: { top: 52, right: 0, bottom: 0, left: 0 },
		titlebarArea: { x: 80, y: 0, width: 920, height: 52 },
		regions: [{ id: "window-controls", x: 19, y: 19, width: 52, height: 14 }],
	};
	let sequence = 0;
	window.webkit = { messageHandlers: { piHost: { postMessage: (message) => {
		window.__sent.push(JSON.parse(JSON.stringify(message)));
		if (message.kind !== "hello") return;
		const detail = { kind: "hello", version: 1, sequence: ++sequence, values: window.__values, capabilities: ["pointer"] };
		setTimeout(() => dispatchEvent(new CustomEvent("pi-host", { detail })), 0);
	} } } };
})()`;
