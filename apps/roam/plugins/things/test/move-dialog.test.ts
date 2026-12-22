// `MoveDialog` (`move-dialog.tsx`; target §8 "Moving a workspace"), in a browser on the move probe, over the real
// things store, on rows: the destination picked level by level and the move stored (the desktop's run; the phone's, the
// destination rule and a leaf not listed: `move-dialog.stand-ins.test.tsx`); the report read for the
// destination (nothing lost, a thing that stops coming named); the kinds' options as checkboxes on at first as they
// say, run after the move; Back closes the sheet first; another level entered drops the destination chosen. Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, ids, type PageWorld, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { pickDestination } from "../../../test/things/move-pick.ts";
import { eventually } from "../../../test/until.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** `workspace`'s parent as stored. */
function parentOf(w: PageWorld, workspace: WorkspaceId): Promise<string | undefined> {
	return w.store(async (store, ctx) => (await store.workspace(workspace, ctx))?.parent);
}

/** Whether the first element `selector` matches is disabled. */
function disabled(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).disabled`);
}

describe("MoveDialog", { skip: BROWSER_SKIP }, () => {
	// The phone's run: `move-dialog.stand-ins.test.tsx`.
	it("picks a destination level by level, reads the report, moves (desktop)", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const moved = await w.workspace("W", ids.workspace(a));
			await w.thing("Notes of A", { kind: DocumentKind.name, workspace: ids.workspace(a) });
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
			// B holds workspaces: gone into, then its "Move to B" chosen.
			await w.page.browser.click(`[data-things-move-into="${b}"]`);
			await w.page.browser.wait(`document.querySelector('[data-things-move-here="${b}"]')?.disabled === false`);
			await w.page.browser.click(`[data-things-move-here="${b}"]`);
			// A's things stop coming: named (the owner is let in on them).
			await w.page.browser.wait(
				`document.querySelector("[data-things-move-lost]")?.textContent.includes("Notes of A") === true`,
			);
			await w.page.browser.click("[data-things-move-confirm]");
			await w.page.browser.wait(`document.querySelector("[data-moved]").textContent === ${JSON.stringify(b)}`);
			await w.page.browser.wait(`document.querySelector("[data-closed]").textContent === "closed"`);
			assert.equal(await parentOf(w, ids.workspace(moved)), b);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	// Page audit round 2 (things-a P2): a destination chosen, then another level entered: no row showed it, Move still
	// went there.
	it("drops the destination chosen when another level is entered: Move waits for a choice the rows show", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const moved = await w.workspace("W", ids.workspace(a));
			await w.probe("dialog", { w: a, ws: moved });
			await w.page.browser.click("[data-things-move-up]");
			await w.page.browser.click(`[data-things-move-here="${w.team}"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-move-confirm]")?.disabled === false`);
			await w.page.browser.click(`[data-things-move-into="${b}"]`);
			await w.shows(`[data-things-move-here="${b}"]`);
			assert.equal(await disabled(w, "[data-things-move-confirm]"), true, "no destination shown, no Move");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("says when nothing is lost, offers the kinds' options on at first, runs them after the move", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", ids.workspace(a));
			const moved = await w.workspace("W", ids.workspace(a));
			await w.probe("dialog", { w: a, ws: moved, option: "on" });
			await pickDestination(w, 0, [b]);
			await w.page.browser.wait(
				`document.querySelector("[data-things-move-report]")?.textContent.includes("stay as they are") === true`,
			);
			await w.shows(`[data-things-move-option="probeStep"][data-checked]`);
			await w.page.browser.click("[data-things-move-confirm]");
			await w.page.browser.wait(
				`document.body.dataset.optionRuns === "1" && document.body.dataset.optionTo === ${JSON.stringify(b)}`,
			);
			assert.equal(await parentOf(w, ids.workspace(moved)), b);
		} finally {
			await w.close();
		}
	});

	// Opus, ERNDL-1343 round 1: the report's lines as the dialog draws them (plan test 10).
	it("draws the report: what stops coming, who loses it, the stored choices in the reader's language, archived left out", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const moved = await w.workspace("W", ids.workspace(a));
			const archived = await w.workspace("Old", ids.workspace(moved));
			await w.thing("Notes of A", { kind: DocumentKind.name, workspace: ids.workspace(a) });
			await w.person("Bob", ids.workspace(a));
			await w.store((store, ctx) =>
				store.setArchived(
					{ parent: ids.workspace(moved), workspace: ids.workspace(archived), archived: true },
					ctx,
				),
			);
			await w.probe("dialog", { w: a, ws: moved });
			await pickDestination(w, 1, [b]);
			await w.shows("[data-things-move-report]");
			const text = await w.page.browser.text("[data-things-move-report]");
			for (const line of [
				"No longer inherited: Notes of A",
				"No longer here: Bob",
				"Probe choice: 2 here use Notes of A",
				"Archived places below aren't counted.",
			]) {
				assert.ok(text.includes(line), `the report draws "${line}": ${text}`);
			}
		} finally {
			await w.close();
		}
	});

	it("is closed by Back first, and moves nothing", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const moved = await w.workspace("W", ids.workspace(a));
			await w.probe("dialog", { w: a, ws: moved });
			await w.shows("[data-things-move]");
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-closed]").textContent === "closed"`);
			await eventually(
				() => parentOf(w, ids.workspace(moved)),
				(parent) => parent === a,
			);
		} finally {
			await w.close();
		}
	});
});
