// The Plugins page's plugin sources in a browser (`add-plugin.tsx`, `source-section.tsx`, `plugins-page.tsx`), on
// Pi Roam's real `pi.control.plugins` and plugin sources: the owner adds a folder source from the page (Add plugin,
// its path, Look up, the preview, Install) and its plugin shows as a row; its view's Source section says it is added
// here and offers Remove, which asks first, takes the plugin away and goes back to the list; Back closes Add plugin's
// sheet.
// Phone (400 px) and desktop (1300 px), with screenshots of the preview. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, type Viewport } from "@earendil-works/pi-roam/v1/testing";

/** The Plugins app. */
const PLUGINS_PAGE = "/?app=pi.chrome.plugins";

/** A phone's viewport. */
const PHONE: Viewport = { width: 400, height: 844, phone: true };

/** Where the shots go: `PI_ROAM_SHOTS`, else `/tmp/pi-roam-shots/`. */
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots";

/** A server facet that builds. */
const SERVER_OK = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** Whether `selector` matches something on the page. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/** Whether `selector` matches nothing on the page. */
const absent = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** Whether a plugin row says `title`. */
const rowSays = (title: string) =>
	`[...document.querySelectorAll("[data-chrome-plugin]")].some((row) => row.closest("li").textContent.includes(${JSON.stringify(title)}))`;

describe("the Plugins page's plugin sources", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`adds a folder source from the page, shows its plugin, removes it after asking (${width})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			try {
				// A plugin repository beside the Pi's data, in no plugin root.
				const folder = join(page.server.dataDir, "..", `polls-${width}`);
				await mkdir(folder, { recursive: true });
				await writeFile(
					join(folder, "plugin.json"),
					JSON.stringify({
						name: "ana.polls",
						version: "1.0.0",
						title: "Polls",
						description: "Polls everywhere.",
					}),
				);
				await writeFile(join(folder, "server.ts"), SERVER_OK);
				await page.open(PLUGINS_PAGE);
				await page.browser.wait(present("[data-chrome-add-plugin]"));
				// Back closes Add plugin's sheet.
				await page.browser.click("[data-chrome-add-plugin]");
				await page.browser.wait(present("[data-chrome-add-plugin-sheet]"));
				await page.browser.back();
				await page.browser.wait(absent("[data-chrome-add-plugin-sheet]"));
				await page.browser.click("[data-chrome-add-plugin]");
				await page.browser.wait(present("[data-chrome-add-plugin-source]"));
				await page.browser.type("[data-chrome-add-plugin-source]", folder);
				await page.browser.click("[data-chrome-add-plugin-look]");
				await page.browser.wait(present("[data-chrome-add-plugin-install]"));
				assert.ok((await page.browser.text("[data-chrome-add-plugin-preview]")).includes("Polls everywhere."));
				await page.browser.settled("[data-chrome-add-plugin-sheet]");
				await page.browser.screenshot(join(SHOTS, `plugins-add-preview-${width}.png`));
				await page.browser.click("[data-chrome-add-plugin-install]");
				await page.browser.wait(absent("[data-chrome-add-plugin-sheet]"));
				await page.browser.wait(rowSays("Polls"));
				// Its row by its Chord name: the source's link, `dir-<the folder's name>-<hash>`.
				// The row's press turns its switch: its view opens from its ⋯.
				await page.browser.click(`li:has([data-chrome-plugin^="dir-polls-${width}-"]) > a`);
				await page.browser.wait(present("[data-chrome-source]"));
				assert.ok((await page.browser.text("[data-chrome-source]")).includes("Added here"));
				await page.browser.click('[data-chrome-source-act="remove"]');
				await page.browser.wait(present("[data-things-confirm-go]"));
				await page.browser.click("[data-things-confirm-go]");
				await page.browser.wait(`!(${rowSays("Polls")})`);
				assert.deepEqual(page.browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
