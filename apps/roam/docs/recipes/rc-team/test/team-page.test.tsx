// The team plugin's page parts in a page of a real browser on a real Pi: New document's sheet starts fresh at each opening
// and a make that answers after its sheet closed acts on no later opening; Invite makes one link per press and says why one
// was refused; a team row's line holds nothing; the "may write" switch is changeable only where its own row gives Write; the
// message of the day writes a text typed back to it while the write before is out.
// Run with `node --conditions=source --import @earendil-works/pi-roam/v1/testing/register --test ./test/team-page.test.tsx`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ShareRow, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { TEAM_ROWS } from "../coding.tsx";
import { type MotdId, MotdKind, Team } from "../contract.ts";
import { InviteButton } from "../invite-button.tsx";
import { MOTD_READ, MotdSettings } from "../motd-settings.tsx";
import { NewDocument } from "../new-document.tsx";
import { switchOf } from "../write-switches.tsx";

/** The New document sheet's name field, `null` while the sheet is closed. */
const nameField = () => document.querySelector<HTMLInputElement>('input[aria-label="Name"]');

describe("New document", () => {
	// Round 1 page audit (recipes): Make, Back, open again: the first make's late answer navigated and closed the new
	// sheet; a refusal also stayed on the next opening.
	it("acts on a make's late answer only while its own sheet is open", async () => {
		const page = await componentPage();
		page.render(<NewDocument workspace={page.team} />);
		await page.user.click(await page.screen.findByRole("button", { name: "New document" }));
		await waitFor(() => assert.ok(nameField() !== null, "open"));
		await page.user.type(nameField()!, "Late");
		const first = page.calls.holdAnswer(Workspace, "makeThing");
		await page.user.click(page.screen.getByRole("button", { name: "Make" }));
		const { thing: late } = (await first.answered) as { readonly thing: string };
		history.back(); // the sheet closes while the make is out
		await waitFor(() => assert.ok(nameField() === null, "closed"));
		await page.user.click(page.screen.getByRole("button", { name: "New document" }));
		await waitFor(() => assert.equal(nameField()?.value, "", "a fresh opening: no name"));
		await page.user.type(nameField()!, "Next");
		first.release();
		await page.loaded();
		assert.equal(nameField()?.value, "Next", "the first's answer leaves the sheet open now as it is");
		await page.user.click(page.screen.getByRole("button", { name: "Make" }));
		await waitFor(() => assert.ok(page.moves.at(-1)?.to.includes("/t/"), "the open sheet's make opens"));
		assert.ok(!page.moves.some((move) => move.to.includes(late)), "the closed sheet's make opened nothing");
	});
});

describe("Invite", () => {
	// Round 1 page audit (recipes): a refused invite showed nothing, and a second press made a second link.
	it("makes one link per press, and says why one was refused", async () => {
		const page = await componentPage({ as: "admin" });
		page.render(<InviteButton workspace={page.team} />);
		const button = await page.screen.findByRole("button", { name: "Invite" });
		const invite = page.calls.hold(Workspace, "invite");
		await page.user.click(button);
		await invite.made;
		await page.user.click(button);
		invite.refuse(new Error("No invites today."));
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-error-line]")?.textContent ?? "",
				/No invites today\./,
				"its words",
			),
		);
		const invites = page.calls.log.filter(({ method }) => method === "invite");
		assert.equal(invites.length, 1, "one link asked for, however many presses while it was made");
	});
});

describe("a team row's line", () => {
	// Page audit round 2 (recipes P6): each team row held its team's whole children list to count it.
	it("holds nothing of its team", async () => {
		const page = await componentPage();
		const { pi, team } = page;
		const Line = TEAM_ROWS.line!;
		const row = {
			kind: "workspace",
			workspace: team,
			workspaceKind: Team.name,
			name: "Crew",
			path: [pi, team],
			presence: { kind: "inert" },
			access: undefined,
		} as const;
		page.render(<Line row={row} />);
		await page.screen.findByText("On the way");
		await page.loaded();
		assert.deepEqual(
			page.frames.holds().filter((hold) => hold.contract === Workspace.name && hold.params.includes(team)),
			[],
			"no hold of the team for its line",
		);
	});
});

describe("the may write switch", () => {
	const row = (fields: Partial<ShareRow>): ShareRow => ({
		partyKey: "person:bob" as ShareRow["partyKey"],
		party: { kind: "person", person: ids.person("bob") },
		name: "Bob",
		unnamed: false,
		role: "viewer",
		extras: [],
		from: null,
		by: { kind: "removed" },
		set: "viewer",
		rowHere: false,
		opens: true,
		extrasHere: [],
		owner: false,
		elevation: null,
		...fields,
	});

	// Page audit round 2 (recipes B3): off on an inherited role changed nothing, and off on an own Editor row took Edit.
	it("is on and fixed where Write comes from elsewhere; changeable where its own row gives it, or none does", () => {
		const inherited = row({ role: "editor", set: "editor" });
		assert.deepEqual(switchOf(inherited), { on: true, fixed: true }, "an Editor from above");
		const ownEditor = row({ role: "editor", set: "editor", rowHere: true });
		assert.deepEqual(switchOf(ownEditor), { on: true, fixed: true }, "their own Editor row: off would take Edit");
		const ownParticipant = row({ role: "participant", set: "participant", rowHere: true });
		assert.deepEqual(switchOf(ownParticipant), { on: true, fixed: false }, "the row this switch writes");
		assert.deepEqual(switchOf(row({})), { on: false, fixed: false }, "a Viewer: on gives Participant here");
	});
});

/** The message of the day's Settings part, held as its host holds it. */
function Motd({ workspace, motd }: { readonly workspace: WorkspaceId; readonly motd: MotdId }) {
	const hold = useThing(MotdKind, workspace, motd, MOTD_READ);
	return hold.kind === "ready" ? (
		<MotdSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={{ value: undefined, inner: [], go: () => {}, replace: () => {} }}
			thing={motd}
			workspace={workspace}
		/>
	) : null;
}

describe("the message of the day", () => {
	// Astra, ERNDL-1793 round 2: typed back to the text while the write before was out, the revert sent nothing.
	it("writes a text typed back to the message while the write before is out (a revert)", async () => {
		// The message is the Pi's one, seeded there: its owner may edit it.
		const page = await componentPage({ as: "owner" });
		const { pi, things } = page;
		const seeded = (await things.placesIn(pi)).find(({ kind }) => kind === MotdKind.name)!.thing as MotdId;
		page.render(<Motd motd={seeded} workspace={pi} />);
		const field = () => document.querySelector<HTMLInputElement>("[data-team-motd]");
		const sent = () =>
			page.calls.log
				.filter(({ method }) => method === "setText")
				.map(({ args }) => (args[0] as { readonly text: string }).text);
		await waitFor(() => assert.equal(field()?.value, ""));
		await page.user.type(field()!, "1");
		await page.user.tab();
		await waitFor(() => assert.deepEqual(sent(), ["1"]));
		await page.loaded();
		const first = page.calls.hold(MotdKind, "setText");
		await page.user.click(field()!);
		await page.user.keyboard("{End}2");
		await page.user.tab();
		await first.made;
		await page.user.click(field()!);
		await page.user.keyboard("{End}{Backspace}");
		await page.user.tab();
		await waitFor(() => assert.deepEqual(sent(), ["1", "12", "1"], "the revert went, after the first"));
		first.release();
		await page.loaded();
	});
});
