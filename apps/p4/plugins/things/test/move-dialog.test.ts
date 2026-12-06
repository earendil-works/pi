// `MoveDialog` (`move-dialog.tsx`; target §8 "Moving a workspace"), in a browser on the move probe, over the real
// things store: the destination picked level by level (Up, Into, a level itself), the moved workspace never a
// destination nor entered; opened on the destination given, at its level; where it is now, a leaf and a kind its
// `madeIn` doesn't name never a destination (a leaf held for nothing); the report read for the destination (nothing
// lost, a thing that stops coming named); the kinds' options as checkboxes on at first as they say, run after the
// move; Move commits through the parent's `Workspace` and the sheet closes; Back closes the sheet first. Desktop and
// phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { type PageWorld, pageWorld } from "./page-world.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** `workspace`'s parent as stored. */
function parentOf(w: PageWorld, workspace: WorkspaceId): Promise<string | undefined> {
	return w.store(async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items[0]?.parent);
}

/** Whether the first element `selector` matches is disabled. */
function disabled(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).disabled`);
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
				const moved = await w.workspace("W", ids.workspace(a));
				await w.thing("Notes of A", { workspace: ids.workspace(a) });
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
				assert.equal(await parentOf(w, ids.workspace(moved)), b);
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
			const b = await w.workspace("B", ids.workspace(a));
			const moved = await w.workspace("W", ids.workspace(a));
			await w.probe("dialog", { w: a, ws: moved, to: b, option: "on" });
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
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const moved = await w.workspace("W", ids.workspace(a));
			const archived = await w.workspace("Old", ids.workspace(moved));
			await w.thing("Notes of A", { workspace: ids.workspace(a) });
			await w.person("Bob", ids.workspace(a));
			await w.store((store, ctx) =>
				store.setArchived(
					{ parent: ids.workspace(moved), workspace: ids.workspace(archived), archived: true },
					ctx,
				),
			);
			await w.probe("dialog", { w: a, ws: moved, to: b });
			await w.shows("[data-things-move-report]");
			const text = await w.page.browser.text("[data-things-move-report]");
			for (const line of [
				"Stops coming here: Notes of A",
				"No longer here: Bob",
				"Probe choice: 2 here use Notes of A",
				"Archived sessions below aren't counted.",
			]) {
				assert.ok(text.includes(line), `the report draws "${line}": ${text}`);
			}
		} finally {
			await w.close();
		}
	});

	// Opus, ERNDL-1343 round 1 recheck: the destination given and the destination rule, each pinned.
	it("opens on the destination given, two levels away: its level drawn, its Move here chosen", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const c = await w.workspace("C", ids.workspace(b));
			const moved = await w.workspace("W", ids.workspace(a));
			await w.probe("dialog", { w: a, ws: moved, to: c });
			await w.shows("[data-things-move-here]");
			const here = await w.page.browser.evaluate<{ level: string; hierarchy: string }>(
				`(({ dataset }) => ({ level: dataset.thingsMoveHere, hierarchy: dataset.hierarchy }))(document.querySelector("[data-things-move-here]"))`,
			);
			assert.deepEqual(here, { level: c, hierarchy: "primary" }, "opened on the destination's level, chosen");
		} finally {
			await w.close();
		}
	});

	it("never offers where the workspace is now: its parent's Move here and row disabled", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const moved = await w.workspace("W", ids.workspace(a));
			await w.probe("dialog", { w: a, ws: moved });
			await w.shows(`[data-things-move-here="${a}"]`);
			assert.equal(await disabled(w, `[data-things-move-here="${a}"]`), true, "its parent's Move here is disabled");
			await w.page.browser.click("[data-things-move-up]");
			// B enabled once its Link is read; A, drawn in the same pass, is decided without a hold.
			await w.page.browser.wait(
				`document.querySelector('[data-things-move-destination="${b}"]')?.disabled === false`,
			);
			assert.equal(await disabled(w, `[data-things-move-destination="${a}"]`), true, "its parent's row is disabled");
		} finally {
			await w.close();
		}
	});

	it("offers only the kinds the moved kind's madeIn names", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			const room = await w.workspace("Room", w.team, ids.kind("p4-test-move-probe.room"));
			const desk = await w.workspace("Desk", ids.workspace(a), ids.kind("p4-test-move-probe.desk"));
			await w.probe("dialog", { w: a, ws: desk, kind: ids.kind("p4-test-move-probe.desk") });
			await w.shows("[data-things-move-up]");
			await w.page.browser.click("[data-things-move-up]");
			await w.page.browser.wait(
				`document.querySelector('[data-things-move-destination="${b}"]')?.disabled === false`,
			);
			assert.equal(
				await disabled(w, `[data-things-move-destination="${room}"]`),
				true,
				"a kind the desk's madeIn doesn't name is disabled",
			);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1343 round 1: one hold per leaf to draw it disabled.
	it("holds no Workspace for a leaf of a level: a leaf is disabled whatever its Link", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const moved = await w.workspace("move", w.team),
				box = await w.workspace("box", w.team),
				leaves: string[] = [];
			for (let i = 0; i < 8; i++)
				leaves.push(await w.workspace(`leaf${i}`, w.team, ids.kind("@earendil-works/p4-sessions.session")));
			await w.recordFrames();
			await w.probe("dialog", { ws: moved });
			// The container's hold, sent in the same pass as any leaf's would be: then the leaves have none.
			const holds = await eventually(
				() => w.holds(),
				(sent) =>
					sent.some(
						({ contract, params }) => contract === "@earendil-works/p4-things.workspace" && params.includes(box),
					),
			);
			const leafHolds = holds.filter(
				({ contract, params }) =>
					contract === "@earendil-works/p4-things.workspace" && leaves.some((id) => params.includes(id)),
			);
			assert.equal(leafHolds.length, 0, "a leaf is disabled whatever its Link: no hold to decide");
		} finally {
			await w.close();
		}
	});

	it("is closed by Back first, and moves nothing", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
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
