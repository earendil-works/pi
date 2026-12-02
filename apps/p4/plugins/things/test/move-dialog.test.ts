// `MoveDialog` (`move-dialog.tsx`; target §8 "Moving a workspace"), in a browser on the move probe, over the real
// things store: the destination picked level by level (Up, Into, a level itself), the moved workspace never a
// destination nor entered; the report read for the destination (nothing lost, a thing that stops coming named);
// the kinds' options as checkboxes on at first as they say, run after the move; Move commits through the parent's
// `Workspace` and the sheet closes; Back closes the sheet first. Desktop and phone. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { type PageWorld, pageWorld } from "./page-world.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** `workspace`'s parent as stored. */
function parentOf(w: PageWorld, workspace: string): Promise<string | undefined> {
	return w.store(async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items[0]?.parent);
}

describe("MoveDialog", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`picks a destination level by level, reads the report, moves (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({
				role: "owner",
				plugins: PLUGINS,
				viewport,
				colorScheme: viewport.phone ? "dark" : "light",
			});
			try {
				const a = await w.workspace("A", w.team);
				const b = await w.workspace("B", w.team);
				const moved = await w.workspace("W", a);
				await w.thing("Notes of A", { workspace: a });
				await w.probe("dialog", { w: a, ws: moved });
				// Its own level first: the moved one listed, never a destination, never entered.
				await w.shows(`[data-things-move-destination="${moved}"]`);
				assert.equal(
					await w.page.browser.evaluate(
						`document.querySelector('[data-things-move-destination="${moved}"]').disabled`,
					),
					true,
				);
				assert.ok(await w.gone(`[data-things-move-into="${moved}"]`));
				await w.page.browser.click("[data-things-move-up]");
				await w.shows(`[data-things-move-destination="${b}"]`);
				await w.page.browser.click(`[data-things-move-destination="${b}"]`);
				// A's things stop coming: named (the owner is let in on them).
				await w.page.browser.wait(
					`document.querySelector("[data-things-move-lost]")?.textContent.includes("Notes of A") === true`,
				);
				await w.page.browser.click("[data-things-move-confirm]");
				await w.page.browser.wait(`document.querySelector("[data-moved]").textContent === ${JSON.stringify(b)}`);
				await w.page.browser.wait(`document.querySelector("[data-closed]").textContent === "closed"`);
				assert.equal(await parentOf(w, moved), b);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("says when nothing is lost, offers the kinds' options on at first, runs them after the move", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", a);
			const moved = await w.workspace("W", a);
			await w.probe("dialog", { w: a, ws: moved, to: b, option: "on" });
			await w.page.browser.wait(
				`document.querySelector("[data-things-move-report]")?.textContent.includes("stay as they are") === true`,
			);
			await w.shows(`[data-things-move-option="followFolder"][data-checked]`);
			await w.page.browser.click("[data-things-move-confirm]");
			await w.page.browser.wait(
				`document.body.dataset.optionRuns === "1" && document.body.dataset.optionTo === ${JSON.stringify(b)}`,
			);
			assert.equal(await parentOf(w, moved), b);
		} finally {
			await w.close();
		}
	});

	it("is closed by Back first, and moves nothing", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const moved = await w.workspace("W", a);
			await w.probe("dialog", { w: a, ws: moved });
			await w.shows("[data-things-move]");
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-closed]").textContent === "closed"`);
			await eventually(
				() => parentOf(w, moved),
				(parent) => parent === a,
			);
		} finally {
			await w.close();
		}
	});
});
