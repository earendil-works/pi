// Make group (`make-group.tsx`) in a page (page audit, things.md React 3 and Chord "errors swallowed"): Make
// makes the group, gives it its role here, then opens its page while the sheet is open (taking its entry); Back while the role
// is out closes the sheet and opens nothing, the role still given; a refused role leaves the group made, the sheet
// saying why and linking to the group's page instead of Make, so it is never made twice.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type GroupId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useAction, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { present } from "../../../test/world-page.tsx";
import { MakeGroup } from "../make-group.tsx";

const NO_READ = [] as const;

/**
 * Make group's sheet in `workspace`, until it closes; Ping makes a call of its own and says when its answer is in: an
 * answer the server sent before has reached the page by then.
 */
function Opened({ workspace }: { readonly workspace: WorkspaceId }) {
	const [open, setOpen] = useState(true);
	const [pinged, setPinged] = useState(false);
	const held = useWorkspace(workspace, NO_READ);
	const share = held.kind === "ready" ? held.held.can.share : undefined;
	const action = useAction();
	const ping = async () => {
		if (share === undefined) return;
		await action.run((ctx) => share.setPrivate({ private: false }, ctx));
		setPinged(true);
	};
	return (
		<>
			<button onClick={ping} type="button">
				Ping
			</button>
			{pinged ? <p>pinged</p> : null}
			{open ? <MakeGroup onClose={() => setOpen(false)} workspace={workspace} /> : <p>closed</p>}
		</>
	);
}

/** Team's Admin's page with the sheet drawn, Make offered; how to press it. */
async function opened(): Promise<{ readonly page: ComponentPage; make(): Promise<void> }> {
	const page = await componentPage({ as: "admin", builtIns: ["things"] });
	page.render(<Opened workspace={page.team} />);
	const go = await page.screen.findByRole("button", { name: "Make" });
	await waitFor(() => assert.equal(go.hasAttribute("disabled"), false));
	await page.loaded();
	return { page, make: () => page.user.click(go) };
}

/** The one group with a role in Team, and its role there. */
async function groupIn(page: ComponentPage): Promise<{ readonly group: GroupId; readonly role: string } | undefined> {
	const rows = (await page.things.rolesAt(page.team)).flatMap(({ party, role }) =>
		party.kind === "group" ? [{ group: party.group, role }] : [],
	);
	assert.ok(rows.length <= 1, "one group");
	return rows[0];
}

/** The calls `page` made that write a group or its role. */
const written = (page: ComponentPage) =>
	page.calls.log.map(({ method }) => method).filter((method) => method === "makeGroup" || method === "setRole");

describe("Make group", () => {
	it("makes the group, gives it its role here and opens its page", async () => {
		const { page, make } = await opened();
		const before = page.moves.length;
		await make();
		await waitFor(() => assert.equal(page.moves.length, before + 1));
		const made = await groupIn(page);
		assert.equal(made?.role, "participant", "its role here");
		// The sheet's entry taken: Back lands where the person was.
		assert.deepEqual(page.moves.slice(before), [{ kind: "replace", to: `/at/w/${page.team}/g/${made.group}` }]);
	});

	it("after Back while the role is out, opens nothing; the role is still given", async () => {
		const { page, make } = await opened();
		const role = page.calls.hold(Workspace, "setRole");
		await make();
		await role.made;
		const before = page.moves.length;
		history.back();
		await page.screen.findByText("closed");
		role.release();
		await waitFor(async () => assert.equal((await groupIn(page))?.role, "participant", "the role given"));
		// A call made after the role's answer was sent: its answer reaches the page after it.
		await page.user.click(page.screen.getByRole("button", { name: "Ping" }));
		await page.screen.findByText("pinged");
		assert.deepEqual(page.moves.slice(before), [], "nothing opened after Back");
	});

	it("a refused role leaves the group made: the sheet says why and links to it, no second Make", async () => {
		const { page, make } = await opened();
		page.calls.refuse(Workspace, "setRole", new Error("not that role"));
		await make();
		assert.match((await present("[data-error-line]")).textContent ?? "", /not that role/);
		assert.ok(page.screen.queryByRole("button", { name: "Make" }) === null, "no second Make");
		const link = await present("[data-things-make-group-made]");
		const group = link.dataset.thingsMakeGroupMade as GroupId;
		assert.ok(link.getAttribute("href")?.includes(`/g/${group}`), "a link to the group's page");
		assert.ok((await page.things.group(group)) !== undefined, "the group is made");
		assert.equal(await groupIn(page), undefined, "with no role");
		assert.deepEqual(written(page), ["makeGroup", "setRole"]);
	});
});
