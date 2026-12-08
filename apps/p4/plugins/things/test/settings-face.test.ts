// A thing's Settings face for a reader who manages it but isn't let in on it (`settings-view.tsx`, target §18, §21;
// things-decisions 228: every row a reader sees opens), and Move for one they are let in on (`MoveDialog` moving a
// thing), in a browser on the real store, at both widths: its name, where it lives, and exactly the reader's actions
// there: Delete for a Move holder of a thing living here, the Hide switch for a Hide holder of one from above, no Share
// without Share, never a kind's part or Rename; Share alone for a thing from above that can be neither hidden nor
// deleted here (an agents-only override kind: Opus S2); never Move (a thing its reader isn't let in on is deleted,
// hidden or shared, never moved); no page says "no access" or "Not let in". Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { pageWorld } from "./page-world.ts";
import { marksNoAccess, press } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a managed thing's Settings face (${form})`, { skip: BROWSER_SKIP }, () => {
		it("offers a Move holder exactly Delete on a thing living here", async () => {
			// An Editor of Team (Move, Hide, no Share) with her own None row on Plan: a bare row of hers.
			const w = await pageWorld({ viewport });
			try {
				const plan = await w.thing("Plan");
				await w.role(w.party, "none", { thing: plan });
				await w.probe("settings-thing", { t: plan });
				await w.shows("[data-things-delete]");
				const text = await w.page.browser.evaluate<string>("document.body.innerText");
				assert.match(text, /Plan/);
				assert.match(text, /Lives here/);
				for (const absent of [
					"[data-things-hide]",
					"[data-things-move-open]",
					"[data-things-rename]",
					"[data-things-opens-with]",
					`[data-things-section="share"]`,
				])
					assert.ok(await w.gone(absent), absent);
				assert.equal(await marksNoAccess(w), false);
				// Delete works: its confirm, then the thing is gone.
				await press(w, "[data-things-delete]");
				await press(w, "[data-things-confirm-yes]");
				await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				const left = await w.store(
					async (store, ctx) => (await store.places.one.page({ thing: plan }, 1, ctx)).items.length,
				);
				assert.equal(left, 0, "deleted");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers a Share holder of an agents-only kit from above exactly its Share", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				const kit = await w.thing("Kit", { workspace: w.pi, kind: ids.kind("p4-test-agent-kit.kit") });
				await w.probe("settings-thing", { t: kit });
				// A phone opens General only: its Share section opened by hand.
				if (viewport.phone) await press(w, `[data-things-section-toggle="share"]`);
				await w.shows(`[data-things-section="share"] [data-things-share-ready] [data-things-add-people]`);
				for (const absent of ["[data-things-delete]", "[data-things-hide]", "[data-things-move-open]"])
					assert.ok(await w.gone(absent), absent);
				assert.equal(await marksNoAccess(w), false);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers a Hide holder exactly the Hide switch on a thing from above", async () => {
			const w = await pageWorld({ viewport });
			try {
				const notes = await w.thing("Pi notes", { workspace: w.pi });
				await w.role(w.party, "none", { thing: notes });
				await w.probe("settings-thing", { t: notes });
				await w.shows(`[data-things-hide="${notes}"]`);
				await w.shows("[data-things-from='above']");
				for (const absent of ["[data-things-delete]", "[data-things-move-open]", `[data-things-section="share"]`])
					assert.ok(await w.gone(absent), absent);
				// The switch works: hidden here, and shown again.
				await w.page.browser.click(`[data-things-hide="${notes}"]`);
				await w.page.browser.wait(
					`document.querySelector(${JSON.stringify(`[data-things-hide="${notes}"]`)})?.getAttribute("aria-checked") === "false"`,
				);
				assert.equal(await marksNoAccess(w), false);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});

	describe(`moving a thing from its Settings (${form})`, { skip: BROWSER_SKIP }, () => {
		it("moves a thing living here to a workspace below", async () => {
			const w = await pageWorld({ viewport });
			try {
				const plan = await w.thing("Plan");
				const lab = await w.workspace("Lab", w.team);
				await w.probe("settings-thing", { t: plan });
				await w.page.browser.click("[data-things-move-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				// Where it lives now is no destination; Lab below is.
				await w.shows(`[data-things-move-here="${w.team}"][disabled]`);
				await w.page.browser.click(`[data-things-move-destination="${lab}"]`);
				await w.page.browser.click("[data-things-move-confirm]");
				await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				const place = await w.store(async (store, ctx) => {
					const [line] = (await store.places.one.page({ thing: plan }, 1, ctx)).items;
					return line?.workspace;
				});
				assert.equal(place, lab, "it lives in Lab");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
