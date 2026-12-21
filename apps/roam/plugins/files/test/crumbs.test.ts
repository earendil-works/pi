// The Files pane's path on a desktop and a phone: one row, room for controls, and a way up even where the parent
// shortcut no longer fits. Skipped without PI_ROAM_BROWSER_TESTS and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { address, settledArea } from "../../../test/coding-area.ts";
import { filesWorld, lists, noErrors, piece, showing } from "./files-world.ts";

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	it(
		`keeps a deep path on one line and opens a parent from the folder menu (${form})`,
		{ skip: BROWSER_SKIP },
		async () => {
			const w = await filesWorld(viewport);
			try {
				const { page, dir } = w;
				const { browser } = page;
				const parent = join(dir, "src", "components");
				const current = "navigation  folders with a long name that needs more than one line";
				const folder = join(parent, current);
				await mkdir(folder, { recursive: true });
				await writeFile(join(folder, "index.ts"), "export {};\n");
				await page.open(address(w.path, piece(w, folder)));
				await lists(w, "index.ts");
				await settledArea(page);
				const here = '[data-files-crumbs] [aria-current="location"]';
				const trigger = "[data-files-parents]";
				const shortcut = "[data-files-crumb]";
				const more = viewport.phone
					? "[data-files-listing-menu]"
					: `[data-files-folder-menu=${JSON.stringify(folder)}]`;
				await browser.settled(trigger);
				assert.equal(await browser.text(shortcut), "components");
				assert.equal(await browser.text(here), current);
				assert.equal((await browser.box("[data-files-crumbs]")).height, viewport.phone ? 48 : 32, "one row");
				const label = await browser.box(here);
				const menu = await browser.box(trigger);
				const up = await browser.box(shortcut);
				const end = await browser.box(more);
				assert.ok(
					menu.x + menu.width <= up.x && up.x + up.width <= label.x && label.x + label.width <= end.x,
					"no overlaps",
				);
				for (const target of [menu, up, end]) {
					assert.ok(
						Math.abs(target.y + target.height / 2 - (label.y + label.height / 2)) < 1,
						"centered in one row",
					);
					assert.equal(target.height, viewport.phone ? 48 : 32, "matching button heights");
					if (viewport.phone) assert.ok(target.width >= 48, "a finger target");
				}
				await browser.screenshot(join(SHOTS, `files-header-${form}.png`));
				if (viewport.phone) {
					// The room the pane had at 320 px while the session's area inset its views (16 px a side, and 6 px): the
					// pane fills the area's width on a phone now.
					await browser.size({ ...PHONE, width: 276 });
					await browser.wait('!document.querySelector("[data-files-crumb]").checkVisibility()');
					await browser.settled(here);
					await browser.screenshot(join(SHOTS, "files-header-narrow.png"));
				} else {
					await browser.evaluate('document.querySelector("[data-files-parents]").focus()');
					await browser.enter();
					await browser.wait('document.activeElement?.hasAttribute("data-files-ancestor")');
					await browser.escape();
					await browser.wait('document.activeElement?.hasAttribute("data-files-parents")');
				}
				await browser.click(trigger);
				await browser.settled('[role="menu"]');
				assert.equal(await browser.text("[data-files-ancestor]"), "components", "nearest first");
				const menuText = await browser.evaluate<string>(`document.querySelector('[role="menu"]').innerText`);
				assert.ok(menuText.includes(folder), "shows the full path, including consecutive spaces");
				await browser.screenshot(join(SHOTS, `files-parents-${form}.png`));
				await browser.click(`[data-files-ancestor=${JSON.stringify(join(dir, "src"))}]`);
				await showing(w, join(dir, "src"));
				await lists(w, "app.ts");
				noErrors(w);
			} finally {
				await w.close();
			}
		},
	);
}
