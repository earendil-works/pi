// A group page's Invite link (`group-view.tsx`'s `GroupInvites`) on page stand-ins (`things-stand-ins.tsx`: the
// things probe's `group`), the reader an owner with Share: Invite link waits, disabled, for the group's role at the
// managing place (seen from a place below, its `Locate` there held back), so a link never starts from a role the group
// doesn't have, then opens the invite sheet with that role and the group, the link asked for with both; an open invite
// sheet names its group as it is renamed. In a browser (`group-manage.test.ts`): the manager's acts on the real store,
// one run each (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInGroup, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const below = ids.workspace("downstairs");
const kids = ids.group("kids");

/** Kids, managed at Team, with no one in it yet. */
const KIDS: StandInGroup = {
	info: { group: kids, name: "Kids", managedBy: { kind: "workspace", workspace: TEAM } },
	members: [],
	ticks: ["change"],
};

/** Kids' row: an Editor at Team, seen from `from` (`null`: Team itself). */
const kidsRow = (from: typeof TEAM | null) => shareRow({ kind: "group", group: kids }, "Kids", "editor", from);

/** Pi > Team (Kids an Editor there) > Downstairs, where Kids comes from Team; the owner Anna with Share at both. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{
			workspace: TEAM,
			kind: PLACE,
			name: "Team",
			ticks: ["move", "rename", "hide", "share"],
			people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null), kidsRow(null)],
			children: [{ workspace: below, kind: PLACE, name: "Downstairs", people: [kidsRow(TEAM)] }],
		},
	],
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

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Kids' page seen from `w`, as the owner Anna; the frames from the first naming `gate` on held back. */
function opened(w: typeof TEAM, gate?: string): Promise<PageStandIns> {
	return thingsProbe(
		"group",
		{ g: kids },
		{
			w,
			as: { person: ANNA, name: "Anna", owner: true },
			tree: TREE,
			groups: [KIDS],
			...(gate === undefined ? {} : { gate }),
		},
	);
}

describe("a group's Invite link on stand-ins", () => {
	it("waits for the group's role at the managing place: a link never starts from a role it doesn't have (Astra)", async () => {
		// The managing place's Locate of the group held back (Downstairs' own answers at once).
		page = await opened(below, `"group":"${kids}","under":"","workspace":"${TEAM}"`);
		const invite = `[data-things-group-invite="${TEAM}"]`;
		await present(`${invite}[disabled]`);
		await waitFor(() => assert.ok(page!.frames.held().length > 0, "Team's Locate held back"));
		assert.ok(document.querySelector(`${invite}[disabled]`) !== null, "Invite link waits while Team's answer is out");
		page.frames.release();
		await page.user.click(await present(`${invite}:not([disabled])`));
		await present(`[data-things-invite="${TEAM}"] [data-things-invite-role="editor"]`);
		await present(`[data-things-invite-group="${kids}"]`);
		await page.user.click(await present("[data-things-invite-go]"));
		await waitFor(() =>
			assert.ok(
				page!.log.calls.some(({ method }) => method === "invite"),
				"the link asked for",
			),
		);
		const asked = page.log.calls.find(({ method }) => method === "invite")!;
		assert.deepEqual(
			[
				asked.params,
				(asked.args as { readonly role: string; readonly group: string }).role,
				(asked.args as { readonly group: string }).group,
			],
			[{ workspace: TEAM }, "editor", kids],
			"the link from the group's role at the managing place, into the group",
		);
	});

	it("names its group in the open sheet as it is renamed, keeping the pick (Astra)", async () => {
		page = await opened(TEAM);
		await page.user.click(await present(`[data-things-group-invite="${TEAM}"]:not([disabled])`));
		await present(`[data-things-invite-group="${kids}"]`);
		page.behavior.setGroups([{ ...KIDS, info: { ...KIDS.info, name: "Children" } }]);
		await waitFor(() =>
			assert.ok(document.querySelector(`[data-things-invite-group="${kids}"]`)?.textContent?.includes("Children")),
		);
		// Folded, Options' line names it as the open row did.
		await page.user.click(await present('[data-things-invite-options="open"]'));
		assert.match(
			(await present('[data-things-invite-options="folded"]')).textContent ?? "",
			/into Children/,
			"the folded line's group, renamed",
		);
	});
});
