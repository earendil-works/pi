// `useWorkspaceDrag` (`move-drag.ts`; target §8 "Moving a workspace", §21), in a browser on the move probe's tree:
// a row dragged with the mouse onto another drops there (`useMoveDrop`'s rule: a move that takes nothing moves at
// once); while dragging the target under the pointer is marked allowed and over, where the row is now refused (a
// release there drops nothing); a release decides where it drops; Escape before the release cancels and moves
// nothing; a short press is a click, no drag. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { type PageWorld, pageWorld } from "./page-world.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** `workspace`'s parent as stored. */
function parentOf(w: PageWorld, workspace: WorkspaceId): Promise<string | undefined> {
	return w.store(async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items[0]?.parent);
}

/** The centre of the first element `selector` matches. */
async function centre(w: PageWorld, selector: string): Promise<{ x: number; y: number }> {
	const box = await w.page.browser.box(selector);
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

describe("useWorkspaceDrag", { skip: BROWSER_SKIP }, () => {
	it("drags a row onto another, marking the target, and drops there", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			await w.probe("tree");
			await w.shows(`[data-row="B"]`);
			const to = await centre(w, `[data-row="B"]`);
			await w.page.browser.drag(`[data-row="A"]`, to.x, to.y, async () => {
				await w.shows(`[data-row="B"][data-things-drop="allowed"][data-things-drop-over]`);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-move-probe]").dataset.dragging`),
					a,
				);
			});
			await eventually(
				() => parentOf(w, ids.workspace(a)),
				(parent) => parent === b,
			);
			await w.shows("[data-things-moved]");
		} finally {
			await w.close();
		}
	});

	it("cancels with Escape before the release: nothing moves", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			await w.workspace("B", w.team);
			await w.probe("tree");
			await w.shows(`[data-row="B"]`);
			const to = await centre(w, `[data-row="B"]`);
			await w.page.browser.drag(`[data-row="A"]`, to.x, to.y, () => w.page.browser.escape());
			await w.page.browser.wait(`document.querySelector("[data-move-probe]").dataset.dragging === ""`);
			assert.ok(await w.gone("[data-things-moved]"));
			assert.equal(await parentOf(w, ids.workspace(a)), w.team);
		} finally {
			await w.close();
		}
	});

	// Opus, ERNDL-1343 round 1 recheck: the drag shares the dialog's destination rule.
	it("marks where the workspace is now refused, and a release there moves nothing", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			await w.workspace("B", w.team);
			await w.probe("tree");
			await w.shows(`[data-row="B"]`);
			const to = await centre(w, "[data-level]");
			await w.page.browser.drag(`[data-row="A"]`, to.x, to.y, async () => {
				await w.shows(`[data-row="B"][data-things-drop="allowed"]`);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-level]").dataset.thingsDrop`),
					"refused",
					"where it is now is marked refused",
				);
			});
			await w.page.browser.wait(`document.querySelector("[data-move-probe]").dataset.dragging === ""`);
			assert.equal(await w.page.browser.evaluate("document.body.dataset.dropped ?? null"), null);
			assert.equal(await parentOf(w, ids.workspace(a)), w.team);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1343 round 1: where the release lands decides, not where the last move was.
	it("drops where it is released, though the last move was elsewhere", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			await w.probe("tree");
			await w.shows(`[data-row="B"]`);
			const start = await centre(w, `[data-row="A"]`);
			const end = await centre(w, `[data-row="B"]`);
			const mouse = (type: string, p: { x: number; y: number }, button: string, buttons: number) =>
				w.page.browser.call("Input.dispatchMouseEvent", { type, ...p, button, buttons, clickCount: 1 });
			await mouse("mousePressed", start, "left", 1);
			// A drag begun over no target (well past the rows), then released over B with no move there first.
			await mouse("mouseMoved", { x: start.x, y: start.y + 400 }, "none", 1);
			await w.page.browser.wait(
				`document.querySelector("[data-move-probe]").dataset.dragging === ${JSON.stringify(a)}`,
			);
			await mouse("mouseReleased", end, "left", 0);
			await w.page.browser.wait(`document.querySelector("[data-move-probe]").dataset.dragging === ""`);
			assert.equal(
				await w.page.browser.evaluate("document.body.dataset.dropped ?? null"),
				b,
				"released over B: dropped there",
			);
			await eventually(
				() => parentOf(w, ids.workspace(a)),
				(parent) => parent === b,
			);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1343 round 1: one coalesced pointer move, then the release.
	it("drops where it is released after one large pointer move", async () => {
		const w = await pageWorld({ role: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team),
				b = await w.workspace("B", w.team);
			await w.probe("tree");
			await w.shows(`[data-row="B"]`);
			const start = await centre(w, `[data-row="A"]`),
				end = await centre(w, `[data-row="B"]`);
			const mouse = (type: string, p: { x: number; y: number }, button: string, buttons: number) =>
				w.page.browser.call("Input.dispatchMouseEvent", { type, ...p, button, buttons, clickCount: 1 });
			await mouse("mousePressed", start, "left", 1);
			await mouse("mouseMoved", end, "none", 1);
			await w.shows(`[data-row="B"][data-things-drop="allowed"]`);
			await mouse("mouseReleased", end, "left", 0);
			await w.page.browser.wait(`document.querySelector("[data-move-probe]").dataset.dragging === ""`);
			assert.equal(
				await w.page.browser.evaluate("document.body.dataset.dropped ?? null"),
				b,
				"released over B after one move",
			);
			await eventually(
				() => parentOf(w, ids.workspace(a)),
				(parent) => parent === b,
			);
		} finally {
			await w.close();
		}
	});
});
