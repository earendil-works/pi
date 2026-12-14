// `useMoveDrop` (`move-drop.ts`; target §8 "Moving a workspace"), in a browser on the move probe's tree, over the
// real things store: a drop whose report takes nothing and no option on by default moves at once, shows its notice,
// and Undo moves it back; a drop whose move takes something, or an option is on for, opens `MoveDialog` on that
// destination; a refused drop shows the refusal. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, ids, type PageWorld, pageWorld } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";

/** The move probe. */
const PLUGINS = ["test/plugins/move-probe"];

/** `workspace`'s parent as stored. */
function parentOf(w: PageWorld, workspace: WorkspaceId): Promise<string | undefined> {
	return w.store(async (store, ctx) => (await store.workspace(workspace, ctx))?.parent);
}

describe("useMoveDrop", { skip: BROWSER_SKIP }, () => {
	it("moves at once when the move takes nothing, with a notice whose Undo moves it back", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			await w.probe("tree");
			await w.page.browser.click(`[data-drop="A>B"]`);
			await w.shows("[data-things-moved]");
			assert.ok(await w.gone("[data-things-move]"), "no dialog for a move that takes nothing");
			await eventually(
				() => parentOf(w, ids.workspace(a)),
				(parent) => parent === b,
			);
			await w.page.browser.click("[data-things-moved-undo]");
			await eventually(
				() => parentOf(w, ids.workspace(a)),
				(parent) => parent === w.team,
			);
			await w.page.browser.wait(`document.querySelector("[data-things-moved]") === null`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens the dialog on the destination when the move takes something", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			const b = await w.workspace("B", w.team);
			// Plan comes down to A from Team; B hides it, so A would lose it below B.
			const plan = await w.thing("Plan", { kind: NotesKind.name });
			await w.hide({ kind: "thing", thing: plan }, ids.workspace(b));
			await w.probe("tree");
			await w.page.browser.click(`[data-drop="A>B"]`);
			await w.shows("[data-things-move], [data-things-moved]");
			assert.ok(await w.gone("[data-things-moved]"), "a drop that takes something: the dialog, no move at once");
			await w.page.browser.wait(
				`document.querySelector("[data-things-move-lost]")?.textContent.includes("Plan") === true`,
			);
			assert.equal(await parentOf(w, ids.workspace(a)), w.team);
		} finally {
			await w.close();
		}
	});

	it("opens the dialog on the destination when an option is on by default", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			await w.workspace("B", w.team);
			await w.probe("tree", { option: "on" });
			await w.page.browser.click(`[data-drop="A>B"]`);
			await w.shows("[data-things-move], [data-things-moved]");
			assert.ok(await w.gone("[data-things-moved]"), "an option on by default: the dialog, no move at once");
			await w.shows(`[data-things-move-option="probeStep"][data-checked]`);
			assert.equal(await parentOf(w, ids.workspace(a)), w.team);
		} finally {
			await w.close();
		}
	});

	it("shows a refused move's refusal: a Participant (no Move) where it is", async () => {
		const w = await pageWorld({ as: "participant", plugins: PLUGINS });
		try {
			const a = await w.workspace("A", w.team);
			await w.workspace("B", w.team);
			await w.probe("tree");
			await w.page.browser.click(`[data-drop="A>B"]`);
			await w.page.browser.wait(`document.querySelector("[data-move-error]").textContent !== ""`);
			assert.equal(await parentOf(w, ids.workspace(a)), w.team);
		} finally {
			await w.close();
		}
	});
});
