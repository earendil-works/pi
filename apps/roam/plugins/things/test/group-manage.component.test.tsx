// A group page's Invite link (`group-view.tsx`'s `GroupInvites`) in a page (`things-page.tsx`: the
// things probe's `group`), the reader an owner with Share: Invite link waits, disabled, for the group's role at the
// managing place (seen from a place below, its `Locate` there held back), so a link never starts from a role the group
// doesn't have, then opens the invite sheet with that role and the group, the link asked for with both; an open invite
// sheet names its group as it is renamed. The whole app's page (`group-manage.test.ts`): the manager's acts,
// one run each (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { absent, BY, present, thingsPage } from "./things-page.tsx";

/**
 * Kids' page for an owner, a group Team manages and an Editor there: seen from Team, or from Downstairs below it with
 * Team's own `Locate` of the group held back.
 */
const opened = (from: "team" | "below") =>
	thingsPage({ as: "owner" }, async ({ team, things, place }) => {
		const kids = await things.makeWorkspaceGroup({ workspace: team, name: "Kids" });
		const party = { kind: "group", group: kids } as const;
		await things.setRole({ workspace: team, party, role: "editor", source: BY, by: BY });
		const shown = { probe: "group", params: { g: kids }, kids };
		if (from === "team") return shown;
		return {
			...shown,
			w: await place("Downstairs"),
			gate: `"group":"${kids}","under":"","workspace":"${team}"`,
		};
	});

describe("a group's Invite link", () => {
	it("waits for the group's role at the managing place: a link never starts from a role it doesn't have (Astra)", async () => {
		// Downstairs' own Locate answers at once.
		const { page, kids } = await opened("below");
		const invite = `[data-things-group-invite="${page.team}"]`;
		await present(`${invite}[disabled]`);
		await waitFor(() => assert.ok(page.frames.held().length > 0, "Team's Locate held back"));
		assert.ok(!absent(`${invite}[disabled]`), "Invite link waits while Team's answer is out");
		page.frames.release();
		await page.user.click(await present(`${invite}:not([disabled])`));
		await present(`[data-things-invite="${page.team}"] [data-things-invite-role="editor"]`);
		await present(`[data-things-invite-group="${kids}"]`);
		await page.loaded();
		await page.user.click(await present("[data-things-invite-go]"));
		await present("[data-things-invite-url]");
		const asked = page.calls.log.filter(({ method }) => method === "invite");
		assert.deepEqual(
			asked.map(({ params, args }) => {
				const { role, group } = args[0] as { readonly role: string; readonly group: string };
				return { params, role, group };
			}),
			[{ params: { workspace: page.team }, role: "editor", group: kids }],
			"the link from the group's role at the managing place, into the group",
		);
	});

	it("names its group in the open sheet as it is renamed, keeping the pick (Astra)", async () => {
		const { page, kids } = await opened("team");
		await page.user.click(await present(`[data-things-group-invite="${page.team}"]:not([disabled])`));
		await present(`[data-things-invite-group="${kids}"]`);
		await page.things.renameGroup({ group: kids, name: "Children" });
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
