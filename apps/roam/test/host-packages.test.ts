// The page's host packages beyond React and Elanor (`KINDS.web` in `src/app.ts`, handed out by `src/web/page.tsx`):
// React DOM (with its client), Marked, Elanor's Markdown and the Base UI parts Elanor is built on. Base UI resolves
// from Pi Roam to Elanor's own copy, so the page hands out one instance, the one Elanor's components hold their React
// contexts in. The packages probe (`test/plugins/packages-probe/`, a web facet with no packages of its own), built as
// Pi Roam builds a web facet, leaves every package it imports to the page. In a browser it loads only while the page
// hands each out: it renders each, its React DOM is `/v1/web`'s, its Base UI collapsible is Elanor's and opens inside
// Elanor's root, its accordion and popover open, and the icons `/v1/web` added for Max roam draw. That case runs once,
// at the desktop's width in light: what it tests is which module instance a facet gets, and it draws nothing of its
// own; it is skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`. The page kit (`/v1/web/kit`) is the page's
// only: a server or a worker facet importing it is refused, as one importing `/v1/web` is.

import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { findPackageJSON } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildFacet, discoverPlugins } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/pi-roam/v1/testing";
import { API, KINDS } from "../src/app.ts";
import { PLUGIN_API } from "../src/install.ts";
import { eventually } from "./until.ts";

/** The `package.json` that `specifier` resolves to from `from` (a file URL), as a real path. */
function packageOf(specifier: string, from: URL): string {
	return realpathSync(findPackageJSON(specifier, from)!);
}

/** What the packages probe imports: each must be left to the page (`require`d by its script), none inlined. */
const IMPORTED = [
	"@base-ui/react/accordion",
	"@base-ui/react/autocomplete",
	"@base-ui/react/button",
	"@base-ui/react/collapsible",
	"@base-ui/react/context-menu",
	"@base-ui/react/popover",
	"@base-ui/react/tooltip",
	"@earendil-works/elanor-markdown/core",
	"@earendil-works/elanor-markdown/react",
	"@earendil-works/elanor-react",
	"@earendil-works/pi-roam/v1",
	"@earendil-works/pi-roam/v1/web",
	"@earendil-works/pi-roam/v1/web/kit",
	"marked",
	"react-dom",
	"react-dom/client",
	"react/jsx-runtime",
];

describe("the page's host packages", () => {
	it("Base UI resolves from Pi Roam to Elanor's own copy: one instance on the page", () => {
		const roamPackage = new URL("../package.json", import.meta.url);
		const elanor = pathToFileURL(packageOf("@earendil-works/elanor-react", roamPackage));
		assert.equal(packageOf("@base-ui/react", roamPackage), packageOf("@base-ui/react", elanor));
	});

	it("a web facet with no packages of its own builds against them, leaving each to the page", async () => {
		const root = fileURLToPath(new URL("plugins", import.meta.url));
		const { plugins } = await discoverPlugins(
			[{ path: root, required: true }],
			{ kinds: Object.keys(KINDS) },
			context,
		);
		const probe = plugins.find((plugin) => plugin.name === "packages-probe")!;
		const built = await buildFacet(
			probe,
			"web",
			{ hostPackages: KINDS.web.hostPackages, platform: "browser", api: API },
			context,
		);
		if (built.kind === "failed") assert.fail(`the probe does not build:\n${built.errors.join("\n")}`);
		const required = [...built.source.matchAll(/require\("([^"]+)"\)/g)].map(([, specifier]) => specifier);
		assert.deepEqual(required.sort(), IMPORTED, "each package the probe imports is left to the page");
	});

	it("the page kit is the page's: a server or worker facet importing it is refused, as `/v1/web` is", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-kit-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "kit-reader"));
		const reads = 'import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";\nexport default PageRoot;\n';
		for (const kind of ["server", "worker"] as const) await writeFile(join(root, "kit-reader", `${kind}.ts`), reads);
		const { plugins } = await discoverPlugins(
			[{ path: root, required: true }],
			{ kinds: Object.keys(KINDS) },
			context,
		);
		const reader = plugins.find((plugin) => plugin.name === "kit-reader")!;
		for (const kind of ["server", "worker"] as const) {
			const built = await buildFacet(
				reader,
				kind,
				{ hostPackages: KINDS[kind].hostPackages, platform: "node", api: PLUGIN_API },
				context,
			);
			assert.equal(built.kind, "failed", kind);
			if (built.kind === "failed")
				assert.match(built.errors.join("\n"), new RegExp(`v1/web/kit": not available to ${kind} facets`), kind);
		}
	});

	it(
		"are handed to a web facet with no packages of its own, each the page's one instance",
		{ skip: BROWSER_SKIP },
		async () => {
			const page = await openPage(
				{
					plugins: ["test/plugins/packages-probe"],
					leaveOut: ["chrome"],
					as: { kind: "person", person: ids.person("anna"), name: "Anna" },
					viewport: DESKTOP,
				},
				context,
			);
			try {
				await page.open("/w/pi");
				const { browser } = page;
				// The probe shows, or its load fails first: the page reports a host package it does not hand out.
				await eventually(
					async () =>
						browser.errors.length > 0 ||
						(await browser.evaluate<boolean>(`document.querySelector("[data-packages-probe]") !== null`)),
					Boolean,
				);
				assert.deepEqual(browser.errors, [], "the probe loads: the page hands out each host package");
				/** The probe's mark `name`: what it found. */
				const mark = (name: string) =>
					browser.evaluate(`document.querySelector("[data-${name}]").getAttribute("data-${name}")`);
				assert.equal(await mark("react-dom"), "true", "React DOM is the one /v1/web re-exports");
				assert.equal(await mark("react-dom-client"), "function", "React DOM's client is the page's");
				assert.equal(await mark("marked"), "heading", "Marked lexes");
				assert.equal(await mark("markdown-core"), "heading", "Elanor's Markdown parses");
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-markdown-react] strong")?.textContent`),
					"bold",
					"Elanor's Markdown renders with the page's Elanor",
				);
				assert.equal(await mark("shared-collapsible"), "true", "Base UI's collapsible is Elanor's");
				// Base UI's trigger and panel inside Elanor's root: they find its context only in one shared copy.
				await browser.click("[data-collapsible-trigger]");
				await browser.wait(`document.querySelector("[data-collapsible-panel]")?.textContent === "inside"`);
				await browser.click("[data-accordion-trigger]");
				await browser.wait(`document.querySelector("[data-accordion-panel]")?.textContent === "first"`);
				await browser.click("[data-popover-trigger]");
				await browser.wait(`document.querySelector("[data-popover-popup]")?.textContent === "popped"`);
				for (const part of ["autocomplete", "button", "tooltip-trigger", "context-menu-trigger"]) {
					assert.equal(await browser.evaluate(`document.querySelector("[data-${part}]") !== null`), true, part);
				}
				assert.equal(
					await browser.evaluate(`document.querySelector("em[data-rendered]")?.title`),
					"merged",
					"Elanor's useRender renders the element given, with the props its mergeProps merged",
				);
				assert.equal(await browser.evaluate(`document.querySelectorAll("[data-icons] svg[data-icon]").length`), 18);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		},
	);
});
