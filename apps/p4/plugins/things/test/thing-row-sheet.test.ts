// A thing row's sheet (its ⋯'s) on a place's Settings face (`thing-row-sheet.tsx`, target §18, §20) for an `override`
// kind's thing from above, in a browser on the real store, at a phone's width (the desktop's on page stand-ins:
// `thing-row-sheet.stand-ins.test.tsx`): its note says in the kind's words what Disable here means (AGENTS.md files:
// none read here and below; things-decisions 235); Disable here moves it to Disabled here (1), its switch stored;
// Enable brings it back; its own Settings face has Override here and the Hide switch. Override here only where `makes`
// offers the kind, at 400 and 1300 px: Global's Session defaults in a session (they shape only sessions made below
// their place) have none, on the row sheet nor on their Settings face, the row sheet's note still the kind's own line;
// in Team, yes. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`; its shots go to `SHOTS`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, pageWorld, SHOTS } from "@earendil-works/p4/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";

// Mario, 2026-12-08 (things-decisions 235): an override kind's thing from above can be hidden; its sheet says what that
// means in the kind's words.
describe("an override thing's row sheet from above", { skip: BROWSER_SKIP }, () => {
	// The desktop's run: `thing-row-sheet.stand-ins.test.tsx`.
	for (const viewport of [{ width: 400, height: 844, phone: true }]) {
		it(`says what hiding it means in its kind's words, hides it, and Show brings it back (${viewport.width} px)`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const files = await w.store(
					async (store, ctx) =>
						(await store.placesIn(w.pi, ctx)).find(({ kind }) => kind === "pi.prompt.agents-files")!.thing,
				);
				await w.probe("settings");
				await w.page.browser.click(`[data-things-row-more="${files}"]`);
				await w.shows(`[data-things-thing-sheet="${files}"] [data-things-row-hide]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-thing-sheet]")?.innerText.includes(${JSON.stringify(
						"If you disable this setting, agents here and below won’t read AGENTS.md files.",
					)})`,
				);
				await w.page.browser.screenshot(join(SHOTS, `override-row-sheet-${viewport.width}.png`));
				await w.page.browser.click("[data-things-row-hide]");
				await w.shows(`[data-things-hidden-here="1"]`);
				await eventually(
					() => w.store(async (store, ctx) => await store.switchesIn(w.team, ctx)),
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

describe("Override here only where the kind can be made", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [
		{ width: 400, height: 844, phone: true },
		{ width: 1300, height: 900, phone: false },
	]) {
		it(`offers none for Global's Session defaults in a session, and offers it in Team (${viewport.width} px)`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const defaults = await w.store(
					async (store, ctx) =>
						(await store.placesIn(w.pi, ctx)).find(({ kind }) => kind === "pi.sessions.defaults")!.thing,
				);
				const session = await w.workspace("S", w.team, SessionWorkspace.name);
				// Team holds workspaces: Override here on its Settings face.
				await w.probe("settings-thing", { t: defaults });
				await w.shows("[data-things-override]");
				// The session: the row sheet has Hide but no Override here; the Settings face its line, no button.
				await w.probe("settings", { w: session });
				await w.page.browser.click(`[data-things-row-more="${defaults}"]`);
				await w.shows(`[data-things-thing-sheet="${defaults}"] [data-things-row-hide]`);
				assert.ok(await w.gone("[data-things-row-override]"), "no Override here on the row sheet");
				// Its note in the kind's words all the same: the note follows the kind, not the offer (Astra's review).
				await w.page.browser.wait(
					`document.querySelector("[data-things-thing-sheet]")?.innerText.includes(${JSON.stringify(
						"Without inherited defaults, new sessions start shared",
					)})`,
				);
				await w.probe("settings-thing", { w: session, t: defaults });
				await w.shows(`[data-things-hide="${defaults}"]`);
				await w.shows("[data-things-thing-settings]:not([data-drawing])");
				assert.ok(await w.gone("[data-things-override]"), "no Override here on its Settings face");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
