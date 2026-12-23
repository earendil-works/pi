// `MoveDialog` (`move-dialog.tsx`; target §8 "Moving a workspace") in a page, on the move probe
// (`test/plugins/move-probe`), at a phone's width: the
// destination picked level by level (Up, a workspace holding others gone into, "Move to" the level itself), the moved
// workspace never a destination nor entered; the report names what stops coming; Move calls the parent's
// `moveWorkspace` and the sheet closes; where the workspace is now is never a destination; a leaf is not listed, and
// no hold decides it. The whole app's page (`move-dialog.test.ts`): the desktop's move (ERNDL-1768).
// roam-test: plugins test/plugins/move-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import moveProbe from "../../../test/plugins/move-probe/web.tsx";
import { absent, present, type Tree, worldPage } from "../../../test/world-page.tsx";

/** The page's root, as the page draws it: the move probe's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/**
 * The owner's move probe on Pi > Team > A (> W, and the document "Notes of A") and B: moving W right below A, or B right
 * below Team with what `more` makes there.
 */
async function opened<T extends object>(moving: "W" | "B", more: (at: Tree) => Promise<T>) {
	const made = await worldPage(
		{
			as: "owner",
			builtIns: ["things", "transcript", "preferences"],
			facets: [{ name: "move-probe", facet: moveProbe }],
			viewport: PHONE,
		},
		async (at) => {
			const a = await at.place("A");
			await at.thing(DocumentKind, "Notes of A", a);
			const moved = await at.place("W", a);
			const b = await at.place("B");
			const [ws, w] = moving === "W" ? [moved, a] : [b, at.team];
			const query = new URLSearchParams({ probe: "dialog", ws, w });
			return { ...(await more(at)), address: `/w/${w}?${query}`, a, b, moved };
		},
	);
	made.page.render(<Root />);
	await made.page.loaded();
	return made;
}

const nothing = async () => ({});

describe("MoveDialog", () => {
	it("picks a destination level by level, reads the report, moves (phone)", async () => {
		const { page, a, b, moved } = await opened("W", nothing);
		// Its own level first: the moved one listed, never a destination, never entered.
		const own = await present(`[data-things-move-destination="${moved}"]`);
		assert.equal(own.hasAttribute("disabled"), true, "the moved one never a destination");
		assert.ok(absent(`[data-things-move-into="${moved}"]`), "nor entered");
		await page.user.click(await present("[data-things-move-up]"));
		// B holds workspaces: gone into, then its "Move to B" chosen.
		await page.user.click(await present(`[data-things-move-into="${b}"]`));
		await page.user.click(await present(`[data-things-move-here="${b}"]:not([disabled])`));
		// A's things stop coming: named.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-move-lost]")?.textContent?.includes("Notes of A"), "named"),
		);
		await page.user.click(await present("[data-things-move-confirm]:not([disabled])"));
		await waitFor(() => assert.equal(document.querySelector("[data-moved]")?.textContent, b, "moved to B"));
		await waitFor(() => assert.equal(document.querySelector("[data-closed]")?.textContent, "closed"));
		assert.deepEqual(
			page.calls.log.map(({ method, params, args }) => ({ method, params, args })),
			[{ method: "moveWorkspace", params: { workspace: a }, args: [{ workspace: moved, to: b }] }],
			"one move, through the parent",
		);
		assert.deepEqual(await childrenOf(page, b), [moved], "W is in B");
	});

	// Opus, ERNDL-1343 round 1 recheck: the destination rule pinned.
	it("never offers where the workspace is now: its parent's Move here disabled", async () => {
		const { page, a, b } = await opened("W", nothing);
		const here = await present(`[data-things-move-here="${a}"]`);
		assert.equal(here.hasAttribute("disabled"), true, "its parent's Move here is disabled");
		await page.user.click(await present("[data-things-move-up]"));
		// B's Move to B enabled once its Move is read.
		await page.user.click(await present(`[data-things-move-into="${b}"]`));
		await present(`[data-things-move-here="${b}"]:not([disabled])`);
	});

	// Astra, ERNDL-1343 round 1: one hold per leaf to draw it disabled.
	it("lists no leaf of a level and holds no Workspace for one", async () => {
		const { page, box, leaves } = await opened("B", async ({ team, place }) => {
			const leaves: WorkspaceId[] = [];
			for (let at = 0; at < 8; at++) leaves.push(await place(`leaf${at}`, team, SessionWorkspace));
			return { box: await place("box"), leaves };
		});
		// The container a way in (no hold either); no leaf listed: a workspace never goes into one.
		await present(`[data-things-move-into="${box}"]`);
		for (const leaf of leaves) {
			assert.ok(absent(`[data-things-move-destination="${leaf}"]`), "no leaf listed");
			assert.ok(absent(`[data-things-move-into="${leaf}"]`), "nor a way into one");
		}
		const leafHolds = page.frames
			.holds()
			.filter(
				({ contract, params }) => contract === "pi.things.workspace" && leaves.some((id) => params.includes(id)),
			);
		assert.equal(leafHolds.length, 0, "no hold for a leaf");
	});
});

/** The workspaces right below `parent`. */
const childrenOf = async (page: Awaited<ReturnType<typeof opened>>["page"], parent: WorkspaceId) =>
	(await page.things.children(parent)).map(({ workspace }) => workspace);
