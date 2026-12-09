// A thing row's sheet on a place's Settings face (`thing-row-sheet.tsx`, target §18, §20) for an `override` kind's
// thing from above, in a browser on the real store, at 400 and 1300 px: its note says in the kind's words what Disable
// here means (AGENTS.md files: none read here and below; things-decisions 235); Disable here moves it to Disabled here (1),
// its switch stored; Enable brings it back; its own Settings face has Override here and the Hide switch. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`; its shots go to `SHOTS`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { pageWorld } from "./page-world.ts";

// Mario, 2026-12-08 (things-decisions 235): an override kind's thing from above can be hidden; its sheet says what that
// means in the kind's words.
describe("an override thing's row sheet from above", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [
		{ width: 400, height: 844, phone: true },
		{ width: 1300, height: 900, phone: false },
	]) {
		it(`says what hiding it means in its kind's words, hides it, and Show brings it back (${viewport.width} px)`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const files = await w.store(
					async (store, ctx) =>
						(await store.places.here.page({ workspace: w.pi }, 50, ctx)).items.find(
							({ kind }) => kind === "pi.prompt.agents-files",
						)!.thing,
				);
				await w.probe("settings");
				await w.page.browser.click(`[data-things-row="${files}"]`);
				await w.shows(`[data-things-thing-sheet="${files}"] [data-things-row-hide]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-thing-sheet]")?.innerText.includes(${JSON.stringify(
						"Disabled here: no AGENTS.md files are read here and below.",
					)})`,
				);
				await w.page.browser.screenshot(join(SHOTS, `override-row-sheet-${viewport.width}.png`));
				await w.page.browser.click("[data-things-row-hide]");
				await w.shows(`[data-things-hidden-here="1"]`);
				await eventually(
					() =>
						w.store(async (store, ctx) => (await store.switches.here.page({ workspace: w.team }, 10, ctx)).items),
					(rows) => rows.some((row) => row.shown === false),
				);
				await w.page.browser.click("[data-things-hidden-open]");
				await w.page.browser.click(`[data-things-show="${files}"]`);
				await w.page.browser.wait(`document.querySelector("[data-things-hidden-here]") === null`);
				await w.shows(`[data-things-row="${files}"]`);
				// Its own Settings face from here: Override here, and the Hide switch too.
				await w.probe("settings-thing", { t: files });
				await w.shows(`[data-things-override]`);
				await w.shows(`[data-things-hide="${files}"]`);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
