// A plugin's view in the owner's Plugins app (`plugin-view.tsx`) in a browser, on Pi Roam's real `pi.control.plugins`:
// a plugin of the tested root with a long README, a Changelog and a topic, its view opened at its address. At a phone's
// width and a desktop's the README scrolls in the main area down to the topics, a topic opens its own address and the
// browser's Back returns to the plugin's view. A target the Plugins app's address focuses (⌘K's Go to from it keeps the
// drawing app) goes where its defaults show it, Plugins no longer drawn. What the view draws and reads is pinned on
// stand-ins (`plugins-page.test.tsx`); this is what only a browser has: the layout, the scroller and the real history.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginName } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { pluginsPath } from "../plugins-route.ts";
import { modOf } from "./chrome-page.ts";

/** The plugin's name, as its manifest and maker say. */
const NAME = "test.docs-probe" as PluginName;

/** Its view's address, and its topic's. */
const VIEW = pluginsPath({ kind: "view", id: { kind: "plugin", name: NAME } });
const TOPIC = pluginsPath({ kind: "topic", id: { kind: "plugin", name: NAME }, topic: "getting-started" });

/** A README far longer than a window: its title, then many paragraphs. */
const README = `# Docs probe\n\n${Array.from({ length: 120 }, (_, i) => `Paragraph ${i} of the probe's README.`).join("\n\n")}\n`;

let dir: string;

before(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-plugin-view-"));
	const probe = join(dir, "docs-probe");
	await mkdir(join(probe, "docs"), { recursive: true });
	await writeFile(
		join(probe, "plugin.json"),
		JSON.stringify({
			name: NAME,
			version: "1.0.0",
			title: "Docs probe",
			description: "A plugin with docs.",
			icon: "description",
		}),
	);
	await writeFile(
		join(probe, "plugin.ts"),
		'import { plugin } from "@earendil-works/pi-roam/v1";\n\n/** The maker of the plugin\'s names. */\nexport const docsProbePlugin = plugin("test.docs-probe");\n',
	);
	await writeFile(
		join(probe, "web.ts"),
		'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
	);
	await writeFile(join(probe, "README.md"), README);
	await writeFile(join(probe, "CHANGELOG.md"), "## [1.0.0]\n\n- First\n");
	await writeFile(join(probe, "docs", "getting-started.md"), "# Getting started\n\nThe topic's words.\n");
});

after(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** Whether `selector` matches something drawn and visible. */
const visible = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

describe("a plugin's view", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP])
		it(`scrolls a long README in the main area, opens a topic and comes back with Back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await openPage({ plugins: [join(dir, "docs-probe")], as: owner, viewport }, context);
			try {
				await page.open(VIEW);
				await page.browser.wait(visible('[data-chrome-plugin-text="readme"]'));
				await page.browser.wait(`document.querySelector('[data-chrome-plugin-text="changelog"]') !== null`);
				// The README overflows the window: its scroller is the main area, which takes it to the topics.
				const scrolled = await page.browser.evaluate<boolean>(`(() => {
					const main = document.querySelector("main");
					if (main === null || main.scrollHeight <= main.clientHeight) return false;
					main.scrollTop = main.scrollHeight;
					const topic = document.querySelector('[data-chrome-plugin-topic="getting-started"]');
					const box = topic?.getBoundingClientRect();
					return box !== undefined && box.bottom <= window.innerHeight && box.top >= 0;
				})()`);
				assert.equal(scrolled, true, "the main area scrolls down to the topics");
				await page.browser.click('[data-chrome-plugin-topic="getting-started"]');
				await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(TOPIC)}`);
				await page.browser.wait(visible('[data-chrome-plugin-text="topic"]'));
				await page.browser.back();
				await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(VIEW)}`);
				await page.browser.wait(visible('[data-chrome-plugin-text="readme"]'));
				assert.deepEqual(page.browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

	it("sends a target its address focuses where its defaults show it: Go to a document from Plugins leaves Plugins", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
		try {
			const store = await thingsStore(page.server.host, context);
			const input = { kind: DocumentKind.name, workspace: store.pi, name: "Deploy checklist", input: {}, by: BY };
			const thing = await store.make(input, context);
			await page.open("/?app=pi.chrome.plugins");
			const { browser } = page;
			await browser.wait('document.querySelector("[data-chrome-plugins-list]") !== null');
			const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: await modOf(browser) };
			await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
			await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
			await browser.wait('document.querySelector("[data-command-menu] input") === document.activeElement');
			await browser.type("[data-command-menu] input", "deploy");
			await browser.wait(`document.querySelector('[data-command-row="Deploy checklist"]') !== null`);
			await browser.settled("[data-command-menu]");
			await browser.click('[data-command-row="Deploy checklist"]');
			await browser.wait(
				`location.pathname.endsWith("/t/${thing}") && !location.pathname.includes("/at/") && !location.search.includes("pi.chrome.plugins")`,
			);
			await browser.settled("main");
			assert.equal(await browser.evaluate('document.querySelector("[data-chrome-plugins-list]") === null'), true);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
