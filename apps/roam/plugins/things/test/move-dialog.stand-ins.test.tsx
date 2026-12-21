// `MoveDialog` (`move-dialog.tsx`; target §8 "Moving a workspace") on page stand-ins, on the move probe
// (`test/plugins/move-probe`), the move's report (`MovePreview`) served by the case and its Move answered: the
// destination picked level by level (Up, a workspace holding others gone into, "Move to" the level itself), the moved
// workspace never a destination nor entered; the report names what stops coming; Move calls the parent's
// `moveWorkspace` and the sheet closes; where the workspace is now is never a destination; a leaf is not listed, and
// no hold decides it. In a browser (`move-dialog.test.ts`): the desktop's move, stored (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	MovePreview,
	type MoveReport,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, PHONE, Place } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInPlace,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import moveProbe from "../../../test/plugins/move-probe/web.tsx";
import { PI, PLACE, TEAM } from "./things-stand-ins.tsx";

const a = ids.workspace("a");
const b = ids.workspace("b");
const moved = ids.workspace("w");
const notes = ids.thing("notes-of-a", DocumentKind);

/** Every Workspace tick: the owner's. */
const ALL: StandInPlace["ticks"] = ["move", "rename", "hide", "share"];

/** What a move to anywhere would take: A's document "Notes of A" stops coming. */
const REPORT: MoveReport = {
	things: [{ thing: notes, kind: DocumentKind.name, name: "Notes of A" }],
	unseenThings: 0,
	parties: [],
	unseenParties: 0,
	groupUses: { roles: 0, invites: 0 },
	choices: [],
	archivedLeftOut: false,
};

/** The move's report (`MovePreview`), the same for every destination. */
const PREVIEW: StandIn = {
	serve: (host) => host.serve(MovePreview, () => ({ report: constant(REPORT) }), { admit: () => constant(allow({})) }),
};

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The page's root, as the page draws it: the move probe's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The owner's move probe moving `ws` right below `w` (Team when none), on `tree`. */
async function opened(
	tree: StandInPlace,
	{ w, ws }: { readonly w?: WorkspaceId; readonly ws: WorkspaceId },
	viewport = PHONE,
): Promise<PageStandIns> {
	const query = new URLSearchParams({ probe: "dialog", ws, ...(w === undefined ? {} : { w }) });
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree,
			workspaceKinds: [Place, SessionWorkspace],
			builtIns: ["things", "transcript", "preferences"],
			facets: [{ name: "move-probe", facet: moveProbe }],
			serve: [PREVIEW],
			answers: ({ method }) => (method === "moveWorkspace" ? { roles: 0, invites: 0 } : undefined),
			address: `/w/${w ?? TEAM}?${query}`,
			viewport,
		},
		context,
	);
	page.render(<Root />);
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Pi > Team > A (> W, the one moved, its document in A) and B; Team's places `more` too. */
function team(more: readonly StandInPlace[] = []): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks: ALL,
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				children: [
					{
						workspace: a,
						kind: PLACE,
						name: "A",
						things: [{ thing: notes, kind: DocumentKind.name, name: "Notes of A", ticks: ["read"] }],
						children: [{ workspace: moved, kind: PLACE, name: "W" }],
					},
					{ workspace: b, kind: PLACE, name: "B" },
					...more,
				],
			},
		],
	};
}

describe("MoveDialog on stand-ins", () => {
	it("picks a destination level by level, reads the report, moves (phone)", async () => {
		await opened(team(), { w: a, ws: moved });
		// Its own level first: the moved one listed, never a destination, never entered.
		const own = await present(`[data-things-move-destination="${moved}"]`);
		assert.equal(own.hasAttribute("disabled"), true, "the moved one never a destination");
		assert.ok(document.querySelector(`[data-things-move-into="${moved}"]`) === null, "nor entered");
		await page!.user.click(await present("[data-things-move-up]"));
		// B holds workspaces: gone into, then its "Move to B" chosen.
		await page!.user.click(await present(`[data-things-move-into="${b}"]`));
		await page!.user.click(await present(`[data-things-move-here="${b}"]:not([disabled])`));
		// A's things stop coming: named.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-move-lost]")?.textContent?.includes("Notes of A"), "named"),
		);
		await page!.user.click(await present("[data-things-move-confirm]:not([disabled])"));
		await waitFor(() => assert.equal(document.querySelector("[data-moved]")?.textContent, b, "moved to B"));
		await waitFor(() => assert.equal(document.querySelector("[data-closed]")?.textContent, "closed"));
		assert.deepEqual(
			page!.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[{ method: "moveWorkspace", params: { workspace: a }, args: { workspace: moved, to: b } }],
			"one move, through the parent",
		);
	});

	// Opus, ERNDL-1343 round 1 recheck: the destination rule pinned.
	it("never offers where the workspace is now: its parent's Move here disabled", async () => {
		await opened(team(), { w: a, ws: moved });
		const here = await present(`[data-things-move-here="${a}"]`);
		assert.equal(here.hasAttribute("disabled"), true, "its parent's Move here is disabled");
		await page!.user.click(await present("[data-things-move-up]"));
		// B's Move to B enabled once its Move is read.
		await page!.user.click(await present(`[data-things-move-into="${b}"]`));
		await present(`[data-things-move-here="${b}"]:not([disabled])`);
	});

	// Astra, ERNDL-1343 round 1: one hold per leaf to draw it disabled.
	it("lists no leaf of a level and holds no Workspace for one", async () => {
		const leaves = Array.from({ length: 8 }, (_, at) => ids.workspace(`leaf${at}`));
		const box = ids.workspace("box");
		await opened(
			team([
				{ workspace: box, kind: PLACE, name: "box" },
				...leaves.map((leaf) => ({ workspace: leaf, kind: SessionWorkspace.name, name: leaf })),
			]),
			{ w: TEAM, ws: b },
		);
		// The container a way in (no hold either); no leaf listed: a workspace never goes into one.
		await present(`[data-things-move-into="${box}"]`);
		for (const leaf of leaves)
			assert.ok(document.querySelector(`[data-things-move-destination="${leaf}"]`) === null, "no leaf listed");
		const leafHolds = page!.frames
			.holds()
			.filter(
				({ contract, params }) => contract === "pi.things.workspace" && leaves.some((id) => params.includes(id)),
			);
		assert.equal(leafHolds.length, 0, "no hold for a leaf");
	});
});
