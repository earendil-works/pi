// Test support for the web surface in a real browser (slice 11 §6): a kit app with the web surface whose entry imports
// the fixture's web entry and a version (changing it changes the base bundle), its page template, web plugins, the
// browser signed in as the owner through the owner link, and the stylesheet tests' page (requests held through DevTools,
// every frame recorded).

import { writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import type { AppOptions } from "../../../src/node/app/index.ts";
import { pageScripts } from "../../../src/node/surfaces/index.ts";
import { type TestPrincipal, tempDir, testApp } from "../app/support.ts";
import { Browser } from "./browser.ts";

/** The fixture's web entry. */
const MAIN = fileURLToPath(new URL("../fixtures/web/main.ts", import.meta.url));

/** A web plugin contributing the panel `title` and the dark theme `id` (`test` by default) of `accent` colours. */
export function panelPlugin(title: string, accent: string, id = "test"): Record<string, string> {
	const colors = `{ accent: ${JSON.stringify(accent)}, bg: "#000000", fg: "#ffffff", muted: "#888888", error: "#ff0000", warning: "#ffff00", success: "#00ff00" }`;
	return {
		"web.ts": [
			'import { defineFacet, Themes } from "@test/app/v1";',
			'import { Panels } from "@test/app/v1/web";',
			"export default defineFacet((_host, self) => {",
			`\tself.contribute(Panels, ${JSON.stringify(title)});`,
			`\tself.contribute(Themes, { id: ${JSON.stringify(id)}, name: ${JSON.stringify(id)}, mode: "dark", colors: ${colors} });`,
			"});",
		].join("\n"),
	};
}

/** A web entry in a new directory importing the fixture's with `version` (`start(options)`, a literal): its path. */
export async function versionedEntry(version: string, dir?: string, options = ""): Promise<string> {
	const at = dir ?? (await tempDir());
	const text = `import { start } from ${JSON.stringify(MAIN)};\n(globalThis as Record<string, unknown>).version = ${JSON.stringify(version)};\nstart(${options});\n`;
	await writeFile(join(at, "main.ts"), text);
	return join(at, "main.ts");
}

/** The tests' page template. */
export function page(request: { readonly nonce: string }, assets: Parameters<typeof pageScripts>[0]): string {
	return `<!doctype html><html><head><meta charset="utf-8">${pageScripts(assets, request.nonce)}</head><body><div id="root"></div></body></html>`;
}

/** A free port on loopback. */
export async function freePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as { port: number };
	await new Promise((resolve) => server.close(resolve));
	return port;
}

/** A kit app with the web surface at `port` (fixed: a restarted server keeps it) and `plugins`. */
export function webApp(
	entry: string,
	port: number,
	more: {
		readonly dataDir?: string;
		readonly root?: string;
		readonly plugins?: Record<string, Record<string, string>>;
		readonly withWorkers?: boolean;
		readonly telemetry?: AppOptions<TestPrincipal>["telemetry"];
	} = {},
) {
	return testApp({
		kinds: {
			server: { platform: "node" },
			worker: { platform: "node" },
			web: { platform: "browser", packages: { react: {}, "react/jsx-runtime": {} } },
		},
		listen: { host: "127.0.0.1", port },
		web: { entry, page },
		...more,
	});
}

/** Signs `browser` in with `link` (the owner link) and waits for the page's app. */
export async function signIn(browser: Browser, link: string): Promise<void> {
	await browser.open(link);
	await browser.wait('document.getElementById("panels")');
}

/**
 * A web plugin contributing a part `<p id="<id>">` with `text`, of the CSS module's class `css` names first; `throws`
 * makes its script throw unless the page set `globalThis.partReady`.
 */
export function partPlugin(id: string, text: string, css: string, throws = false): Record<string, string> {
	const name = /\.([a-z]+)/.exec(css)![1]!;
	return {
		"web.ts": [
			'import { defineFacet } from "@test/app/v1";',
			'import { Parts } from "@test/app/v1/web";',
			'import { createElement } from "react";',
			'import styles from "./part.module.css";',
			...(throws ? ['if (!(globalThis as Record<string, unknown>).partReady) throw new Error("not ready");'] : []),
			"export default defineFacet((_host, self) =>",
			`\tself.contribute(Parts, () => createElement("p", { id: ${JSON.stringify(id)}, className: styles.${name} }, ${JSON.stringify(text)})),`,
			");",
		].join("\n"),
		"part.module.css": css,
	};
}

/**
 * What the page does with a request for a plugin stylesheet: let it through after `ms`, fail it (a network error), answer
 * an HTTP error `status`, or hold it.
 */
type Holding =
	| { readonly kind: "delay"; readonly ms: number }
	| { readonly kind: "fail" }
	| { readonly kind: "status"; readonly status: number }
	| { readonly kind: "stall" };

/**
 * The page of the stylesheet tests: a browser started before the file's cases and closed after them, the page's
 * requests for plugin stylesheets held back through DevTools (`hold`, `release`), a web app with its plugins shown
 * (`started`), edits applied (`edit`), and a recorder of every frame (`recordFrames`, `framesUntil`).
 */
export function stylesheetPage() {
	let browser: Browser;
	/** The requests held (`stall`), by request id. */
	const stalled: string[] = [];

	beforeAll(async () => {
		browser = await Browser.start();
	});

	afterAll(async () => {
		await browser?.close();
	});

	/** Holds back the page's requests for plugin stylesheets whose URL contains `plugin` as `holding` says. */
	async function hold(plugin: string, holding: Holding): Promise<void> {
		browser.on("Fetch.requestPaused", (params) => {
			// DevTools' `Fetch.requestPaused` params: a request id and the request.
			const { requestId, request } = params as { requestId: string; request: { url: string } };
			const pass = () => browser.call("Fetch.continueRequest", { requestId }).catch(() => {});
			if (!request.url.includes(plugin)) void pass();
			else if (holding.kind === "fail") void browser.call("Fetch.failRequest", { requestId, errorReason: "Failed" });
			else if (holding.kind === "status") {
				const headers = [{ name: "Content-Type", value: "text/css" }];
				void browser.call("Fetch.fulfillRequest", {
					requestId,
					responseCode: holding.status,
					responseHeaders: headers,
					body: "",
				});
			} else if (holding.kind === "delay") setTimeout(() => void pass(), holding.ms);
			else stalled.push(requestId);
		});
		await browser.call("Fetch.enable", { patterns: [{ urlPattern: "*/_chord/web/plugin/*.css" }] });
	}

	/** Lets plugin stylesheets through again, the held ones too. */
	async function release(): Promise<void> {
		for (const requestId of stalled.splice(0))
			await browser.call("Fetch.continueRequest", { requestId }).catch(() => {});
		browser.on("Fetch.requestPaused", undefined);
		await browser.call("Fetch.disable");
	}

	/** A web app with `plugins` at `port`, the browser signed in and its parts shown. */
	async function started(plugins: Record<string, Record<string, string>>, port?: number) {
		const app = await webApp(await versionedEntry("1"), port ?? (await freePort()), { plugins });
		await signIn(browser, app.app.ownerLink());
		await browser.wait(`document.querySelectorAll("#parts > *").length === ${Object.keys(plugins).length}`);
		return app;
	}

	/** Writes `files` into plugin `dir` of `app`'s root and applies the changes once the plugin is dirty. */
	async function edit(app: Awaited<ReturnType<typeof started>>, dir: string, files: Record<string, string>) {
		for (const [name, text] of Object.entries(files)) await writeFile(join(app.root, dir, name), text);
		while (!app.app.plugins.state.value.dirty.includes(`${dir}`))
			await new Promise((resolve) => setTimeout(resolve, 10));
		return app.app.applyChanges(context);
	}

	/** Records in every frame the text and colour of the element with `id` (`none` without one) into `frames`. */
	async function recordFrames(id: string): Promise<void> {
		await browser.evaluate(
			`globalThis.frames = []; globalThis.recording = true; (function frame() { if (!recording) return; const element = document.getElementById(${JSON.stringify(id)}); frames.push(element === null ? "none" : element.textContent + " " + getComputedStyle(element).color); requestAnimationFrame(frame); })()`,
		);
	}

	/** Waits until the recorder sampled `sample`, then stops it: the frames recorded. */
	async function framesUntil(sample: string): Promise<string[]> {
		await browser.wait(`frames.includes(${JSON.stringify(sample)})`);
		await browser.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
		return browser.evaluate<string[]>("(globalThis.recording = false, frames)");
	}

	return {
		get browser() {
			return browser;
		},
		hold,
		release,
		started,
		edit,
		recordFrames,
		framesUntil,
	};
}

/** The computed colour of the element with `id`. */
export const color = (id: string): string => `getComputedStyle(document.getElementById(${JSON.stringify(id)})).color`;

/**
 * The `href`s of the stylesheet links of plugin `dir`, by its path: a bare `dir.` also matched another plugin's
 * hash (`…dbc.css` for `c`), which changes with any change of the page's code.
 */
export const linksOf = (dir: string): string =>
	`Array.from(document.querySelectorAll('link[href*="/plugin/${dir}."]'), (link) => link.getAttribute("href") + (link.media ? " " + link.media : ""))`;
