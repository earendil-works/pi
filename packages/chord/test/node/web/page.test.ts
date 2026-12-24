// Tests of a page (slice 11 §2, §4b) in a real browser (Chromium; skipped without one): `startPage` loads the plugins
// of the combined file, keeps its link, applies a plugin edit in place keeping a component's state, writes the active
// theme as CSS variables following the colour scheme (none with `themes: false`), the user's theme pick made before the
// page starts at once, reloads when the server's base bundle changed, and loads a lazy chunk of its base once, at its
// first call, sharing the page's React.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderTrace } from "@earendil-works/pi-telemetry/render";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { ThemeChoice } from "../../../src/index.ts";
import { openNodeSqliteDatabase } from "../../../src/sqlite/node.ts";
import { createSqliteTelemetry } from "../../../src/telemetry-sqlite/index.ts";
import { tempDir } from "../test-app.ts";
import { Browser, CHROMIUM, poll } from "./browser.ts";
import { freePort, panelPlugin, signIn, versionedEntry, webApp } from "./support.ts";

/** A plugin whose object on a project's worker writes its note through a local object there. */
const NOTES_PLUGIN = {
	"worker.ts": [
		'import { defineFacet, hostKind, local, method, remote, str } from "@test/app/v1";',
		'const Project = hostKind("project", { id: str() });',
		'const Notes = remote("test.notes", { version: 1, params: { id: str() }, hostAddress: ({ id }) => Project({ id }), methods: { write: method(str()) } });',
		'const Store = local("test.store", { version: 1, params: {}, members: { write: method(str()) } });',
		"export default defineFacet((host) => {",
		"	host.serve(Store, () => ({ write: async () => null }));",
		"	host.serve(Notes, (_params, _principal, self) => {",
		"		const store = self.get(Store, {});",
		"		return { write: (text, ctx) => store.write(text, ctx) };",
		"	});",
		"});",
	].join("\n"),
};

describe.skipIf(CHROMIUM === undefined)("a page", () => {
	let browser: Browser;

	beforeAll(async () => {
		browser = await Browser.start();
	});

	afterAll(async () => {
		await browser?.close();
	});

	it("loads the plugins, applies an edit in place keeping the page's state, and follows the theme", async () => {
		const { app, root } = await webApp(await versionedEntry("1"), await freePort(), {
			plugins: { notes: panelPlugin("Notes", "#123456") },
		});
		try {
			await browser.call("Emulation.setEmulatedMedia", {
				features: [{ name: "prefers-color-scheme", value: "dark" }],
			});
			await signIn(browser, app.ownerLink());
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes"');
			await browser.wait('globalThis.connection === "connected"');
			await browser.wait(
				'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#123456"',
			);
			// Component state, then a plugin edit rolled out: the page applies it in place.
			await browser.evaluate('document.getElementById("draft").focus()');
			await browser.type("half-typed");
			await writeFile(join(root, "notes", "web.ts"), panelPlugin("Notes v2", "#654321")["web.ts"]!);
			while (!app.plugins.state.value.dirty.includes("notes"))
				await new Promise((resolve) => setTimeout(resolve, 10));
			const result = await app.applyChanges(context);
			expect(result.steps.map(({ name }) => name)).toEqual(["server", "web"]);
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes v2"');
			await browser.wait(
				'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#654321"',
			);
			expect(await browser.evaluate<string>('document.getElementById("draft").value')).toBe("half-typed");
			expect(await browser.evaluate<number>("globalThis.loads")).toBe(1);
			// The colour scheme changes: the light theme (here the fallback), without a reload.
			await browser.call("Emulation.setEmulatedMedia", {
				features: [{ name: "prefers-color-scheme", value: "light" }],
			});
			await browser.wait(
				'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#0b62d6"',
			);
			expect(await browser.evaluate<string>("getComputedStyle(document.documentElement).colorScheme")).toBe("light");
		} finally {
			await app.close(context);
		}
	});

	it("applies the user's theme pick made before the page starts at once", async () => {
		// Plugins compose by name: without a pick, the first dark theme is a-notes' `test`.
		const { app } = await webApp(await versionedEntry("1"), await freePort(), {
			plugins: { "a-notes": panelPlugin("Notes", "#123456"), "b-dusk": panelPlugin("Dusk", "#abcdef", "dusk") },
		});
		try {
			await app.host.root(
				async (ctx) => (await ctx.get(ThemeChoice, {})).choose({ dark: "dusk", light: null }, ctx),
				context,
				{ principal: { kind: "owner" } },
			);
			await browser.call("Emulation.setEmulatedMedia", {
				features: [{ name: "prefers-color-scheme", value: "dark" }],
			});
			await signIn(browser, app.ownerLink());
			// No later change of the pick: the current one is the page's theme once it is followed.
			await browser.wait(
				'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() === "#abcdef"',
			);
		} finally {
			await app.close(context);
		}
	});

	it("writes no theme on :root with themes: false, so the app's own variables stand", async () => {
		const { app } = await webApp(await versionedEntry("1", undefined, "{ themes: false }"), await freePort(), {
			plugins: { notes: panelPlugin("Notes", "#123456") },
		});
		try {
			await signIn(browser, app.ownerLink());
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes"');
			expect(await browser.evaluate<string>("document.documentElement.style.cssText")).toBe("");
			expect(
				await browser.evaluate<string>('getComputedStyle(document.documentElement).getPropertyValue("--accent")'),
			).toBe("");
		} finally {
			await app.close(context);
		}
	});

	it("reloads when the server comes back with another base bundle", async () => {
		const port = await freePort();
		const entry = await versionedEntry("1");
		const first = await webApp(entry, port, { plugins: { notes: panelPlugin("Notes", "#123456") } });
		await signIn(browser, first.app.ownerLink());
		await browser.wait('globalThis.version === "1" && globalThis.connection === "connected"');
		await first.app.close(context);
		await browser.wait('globalThis.connection === "waiting" || globalThis.connection === "connecting"');
		await versionedEntry("2", join(entry, ".."));
		const second = await webApp(entry, port, { dataDir: first.dataDir, root: first.root });
		try {
			expect(second.app.web!.base).not.toBe(first.app.web!.base);
			await browser.wait('globalThis.version === "2" && globalThis.connection === "connected"');
			// The panel follows the connection by a frame or two (Opus L6).
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes"');
		} finally {
			await second.app.close(context);
		}
	});

	it("loads a lazy chunk once at its first call, sharing the page's React, under the page's CSP", async () => {
		const entry = fileURLToPath(new URL("../fixtures/web/lazy-page.ts", import.meta.url));
		const { app } = await webApp(entry, await freePort(), { plugins: { notes: panelPlugin("Notes", "#123456") } });
		try {
			await signIn(browser, app.ownerLink());
			await browser.wait('document.querySelector(".panel")?.textContent === "Notes"');
			// Nothing of the chunk before its first call; its shared chunk (React) came with the page, preloaded.
			const fetched = (name: string) =>
				`performance.getEntriesByType("resource").filter((entry) => entry.name.includes("/_chord/web/lazy/${name}.")).length`;
			expect(await browser.evaluate<number>(fetched("lazy"))).toBe(0);
			expect(await browser.evaluate<number>('document.querySelectorAll("link[rel=modulepreload]").length')).toBe(1);
			// One module instance for both calls, and one React: a namespace import of a CommonJS package is a wrapper of
			// its own in each importer, so its functions are compared.
			const same = await browser.evaluate<boolean>(
				"Promise.all([loadLazy(), loadLazy()]).then(([a, b]) => a === b && a.react.useState === pageReact.useState)",
			);
			expect(same).toBe(true);
			expect(await browser.evaluate<number>(fetched("lazy"))).toBe(1);
			await browser.evaluate('loadLazy().then(({ draw }) => draw("drawn lazily"))');
			await browser.wait('document.querySelector("#lazy p")?.textContent === "drawn lazily"');
			expect(await browser.evaluate<number>(fetched("lazy"))).toBe(1);
			// The page ran under the CSP allowing scripts from the surface's files only, which hold the chunks.
			const response = await fetch(`${new URL(app.ownerLink()).origin}/_chord/web/base`);
			expect(response.headers.get("content-security-policy")).toMatch(/script-src http:\/\/[^ ]+\/_chord\/web\/ /);
			expect(browser.console.filter((line) => line.includes("Content Security Policy"))).toEqual([]);
		} finally {
			await app.close(context);
		}
	});

	it("records a click as the root of one trace through the server into the worker, stored by the server", async () => {
		const telemetry = await createSqliteTelemetry(await openNodeSqliteDatabase(join(await tempDir(), "t.sqlite")));
		const entry = fileURLToPath(new URL("../fixtures/web/telemetry.ts", import.meta.url));
		const { app } = await webApp(entry, await freePort(), {
			plugins: { notes: NOTES_PLUGIN },
			withWorkers: true,
			telemetry,
		});
		try {
			await signIn(browser, app.ownerLink());
			await browser.evaluate("document.getElementById('write').click()");
			await browser.wait("globalThis.written === 1");
			// The page sends every few seconds, the worker every second, the server writes every second.
			let spans: Awaited<ReturnType<typeof telemetry.findTraces>>["traces"][number]["spans"] = [];
			await poll(async () => {
				await telemetry.flush();
				spans = (await telemetry.findTraces({ name: "page.write" })).traces[0]?.spans ?? [];
				return spans.some(({ attributes }) => attributes.type === "test.store");
			}, "the click's trace");
			const tree = renderTrace(
				spans.map((span) => ({ ...span, attributes: { host: span.attributes["chord.host"] ?? "?" } })),
			).replaceAll(/ \(\+?[\d.]+ms\)/g, "");
			expect(tree.split("\n").filter((line) => !line.includes("·"))).toEqual([
				'page.write host="browser"',
				'  chord.call host="browser"',
				'    chord.relay host="server"',
				'      chord.method host="project|p1"',
				'        chord.method host="project|p1"',
			]);
			const [click] = spans;
			expect(click!.id).toMatch(/^browser:[0-9a-f-]{36}:\d+$/);
			expect(click!.attributes["chord.principal"]).toBe('{"kind":"owner"}');
			expect(new Set(spans.map(({ traceId }) => traceId))).toEqual(new Set([click!.id]));
		} finally {
			await app.close(context);
			await telemetry.close();
		}
	});
});
