// The team plugin's page parts on page stand-ins: New document's sheet starts fresh at each opening and a make that
// answers after its sheet closed acts on no later opening; Invite makes one link per press and says why one was
// refused; a team row's line holds nothing; the "may write" switch is changeable only where its own row gives Write; the
// message of the day writes a text typed back to it while the write before is out.
// Run with `node --conditions=source --import @earendil-works/pi-roam/v1/testing/page --test ./test/team-page.test.tsx`.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid, type ShareRow, Workspace } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInAnswers,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { TEAM_ROWS } from "../coding.tsx";
import { MotdKind, Team } from "../contract.ts";
import { InviteButton } from "../invite-button.tsx";
import { MOTD_READ, MotdSettings } from "../motd-settings.tsx";
import { NewDocument } from "../new-document.tsx";
import { switchOf } from "../write-switches.tsx";

const pi = ids.workspace("pi");
const team = ids.workspace("team");

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The page at Pi > Team, where the reader holds Share and may make documents, its calls answered by `answers`. */
async function opened(node: ReactNode, answers: StandInAnswers): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				children: [
					{ workspace: team, kind: Team.name, name: "Crew", ticks: ["share"], makes: [DocumentKind.name] },
				],
			},
			answers,
		},
		context,
	);
	page.render(node);
	return page;
}

/** The New document sheet's name field, `null` while the sheet is closed. */
const nameField = () => document.querySelector<HTMLInputElement>('input[aria-label="Name"]');

describe("New document", () => {
	// Round 1 page audit (recipes): Make, Back, open again: the first make's late answer navigated and closed the new
	// sheet; a refusal also stayed on the next opening.
	it("acts on a make's late answer only while its own sheet is open", async () => {
		const first = Promise.withResolvers<{ thing: string }>();
		const late = ids.thing("late", DocumentKind);
		const next = ids.thing("next", DocumentKind);
		let makes = 0;
		const on = await opened(<NewDocument workspace={team} />, (call) => {
			if (call.method !== "makeThing") return undefined;
			makes++;
			return makes === 1 ? first.promise : { thing: next };
		});
		await on.user.click(await on.screen.findByRole("button", { name: "New document" }));
		await on.user.type(nameField()!, "Late");
		await on.user.click(on.screen.getByRole("button", { name: "Make" }));
		await waitFor(() => assert.equal(makes, 1));
		on.back(); // the sheet closes while the make is out
		await waitFor(() => assert.ok(nameField() === null, "closed"));
		await on.user.click(on.screen.getByRole("button", { name: "New document" }));
		await waitFor(() => assert.equal(nameField()?.value, "", "a fresh opening: no name"));
		first.resolve({ thing: late });
		// The second make's answer comes after the first's on the one link: once it navigated, the first answered too.
		await on.user.type(nameField()!, "Next");
		await on.user.click(on.screen.getByRole("button", { name: "Make" }));
		await waitFor(() =>
			assert.ok(
				on.log.moves.some((move) => move.to.includes(next)),
				"the open sheet's make opens",
			),
		);
		assert.ok(!on.log.moves.some((move) => move.to.includes(late)), "the closed sheet's make opened nothing");
	});
});

describe("Invite", () => {
	// Round 1 page audit (recipes): a refused invite showed nothing, and a second press made a second link.
	it("makes one link per press, and says why one was refused", async () => {
		const answered = Promise.withResolvers<never>();
		let invites = 0;
		const on = await opened(<InviteButton workspace={team} />, (call) => {
			if (call.method !== "invite") return undefined;
			invites++;
			return answered.promise;
		});
		const button = await on.screen.findByRole("button", { name: "Invite" });
		await on.user.click(button);
		await waitFor(() => assert.equal(invites, 1));
		await on.user.click(button);
		answered.reject(invalid("args", "team: no invites today", { message: NO_INVITES }));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null, "the refusal's line"));
		assert.equal(invites, 1, "one link asked for, however many presses while it was made");
	});
});

/** A refusal's words, as the server sends them. */
const NO_INVITES = { namespace: "acme.team", key: "noInvites", params: [] };

describe("a team row's line", () => {
	// Page audit round 2 (recipes P6): each team row held its team's whole children list to count it.
	it("holds nothing of its team", async () => {
		const Line = TEAM_ROWS.line!;
		const row = {
			kind: "workspace",
			workspace: team,
			workspaceKind: Team.name,
			name: "Crew",
			path: [pi, team],
			presence: { kind: "inert" },
			access: undefined,
			kinds: undefined,
		} as const;
		const on = await opened(<Line row={row} />, () => undefined);
		await on.screen.findByText("On the way");
		assert.deepEqual(
			on.frames.holds().filter((hold) => hold.contract === Workspace.name && hold.params.includes(team)),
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
function Motd() {
	const hold = useThing(MotdKind, team, motd, MOTD_READ);
	return hold.kind === "ready" ? (
		<MotdSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={{ value: undefined, inner: [], go: () => {}, replace: () => {} }}
			thing={motd}
			workspace={team}
		/>
	) : null;
}

const motd = ids.thing("motd", MotdKind);

describe("the message of the day", () => {
	// Astra, ERNDL-1793 round 2: typed back to the text while the write before was out, the revert sent nothing.
	it("writes a text typed back to the message while the write before is out (a revert)", async () => {
		const first = Promise.withResolvers<void>();
		const text = standInValue<string>("1");
		const sent: string[] = [];
		page = await pageStandIns(
			{
				builtIns: ["things", "transcript", "mentions", "preferences"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					children: [
						{
							workspace: team,
							kind: Team.name,
							name: "Crew",
							things: [{ thing: motd, kind: MotdKind.name, name: "Message", ticks: ["read", "edit"] }],
						},
					],
				},
				serve: [
					standIn(MotdKind, ({ self }) => ({
						text: () => text.watch(self),
						setText: async ({ text: next }) => {
							sent.push(next);
							if (sent.length === 1) await first.promise;
							text.set(next);
							return null;
						},
					})),
				],
			},
			context,
		);
		page.render(<Motd />);
		const field = () => document.querySelector<HTMLInputElement>("[data-team-motd]");
		try {
			await waitFor(() => assert.equal(field()?.value, "1"));
			await page.user.type(field()!, "2");
			await page.user.tab();
			await waitFor(() => assert.deepEqual(sent, ["12"]));
			await page.user.click(field()!);
			await page.user.keyboard("{End}{Backspace}");
			await page.user.tab();
			await waitFor(() => assert.deepEqual(sent, ["12", "1"], "the revert went, after the first"));
		} finally {
			first.resolve();
		}
		assert.deepEqual(page.errors, []);
	});
});
