// The things plugin's new reads in each of page.md's four states (page audit round 2, M2b review, Astra must 5): a read
// that failed or was refused says so in words where its data shows, while it is asked for (a refusal without words as
// the neutral "Not available"), never as empty or as still loading: Share's "Use inherited" on an open party sheet
// (`PartyInherited`), an open link's people (`InviteLink`), a person's roles (`PersonRoles`), the invite sheet's
// preview (`InvitePreview`, `InviteAgents`) and Private's question (`PrivatePreview`). On page stand-ins; a sibling
// hold of the same object confirms its state before a case looks at what the component drew.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	type EpochMs,
	InviteAgents,
	InvitePreview,
	type LinkRow,
	MovePreview,
	PartyInherited,
	partyKey,
	type ShareRow,
	thingsMessages,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ids, Place } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, type PageStandInsOptions, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useHeld } from "@earendil-works/p4/v1/web";
import { useInviteLink, usePersonRoles } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { Invite } from "../invite-dialog.tsx";
import { LinkSheet } from "../link-rows.tsx";
import { MoveDialog } from "../move-dialog.tsx";
import { PersonRoles } from "../person-manage.tsx";
import { PrivateSwitch } from "../private-switch.tsx";
import { RecipientPicker, START_RECIPIENT_BROWSE } from "../recipient-picker.tsx";
import { ShareRows } from "../share-rows.tsx";
import { useShareTicks } from "../share-ticks.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");
const leo = ids.person("leo");
const LEO = { kind: "person", person: leo } as const;

/** Leo, Editor by his own row at Team. */
const ROW: ShareRow = {
	partyKey: partyKey(LEO),
	party: LEO,
	name: "Leo",
	unnamed: false,
	role: "editor",
	extras: [],
	from: null,
	by: { kind: "system", as: "maker" },
	set: "editor",
	rowHere: true,
	opens: true,
	extrasHere: [],
	owner: false,
};

/** An open link of Team's that brought someone in. */
const LINK: LinkRow = {
	invite: "invite-1" as LinkRow["invite"],
	note: "for Leo",
	role: "editor",
	target: null,
	uses: "unlimited",
	used: 1,
	group: null,
	expiresAt: (Date.now() + 100_000) as EpochMs,
	by: { kind: "system", as: "owner" },
};

/** Pi with Team below it, where the reader has Share, Leo's row and the link. */
const TREE: PageStandInsOptions["tree"] = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [{ workspace: team, kind: Place.name, name: "Team", ticks: ["share"], people: [ROW], invites: [LINK] }],
};

/**
 * A stand-in serving `Type` refused, with `words` (a message of the things plugin's: `notGiven` by default) or none.
 */
function refused(
	Type: typeof InviteAgents | typeof InvitePreview | typeof MovePreview,
	words: boolean,
	key: Parameters<typeof thingsMessages.message>[0] = "notGiven",
) {
	const denial = words ? deny("things: not given", thingsMessages.message(key)) : deny("things: not given");
	return {
		serve: (host: Parameters<NonNullable<PageStandInsOptions["serve"]>[number]["serve"]>[0]) =>
			host.serve(
				Type,
				() => {
					throw new Error("never served: refused at admission");
				},
				{ admit: () => constant(denial) },
			),
	};
}

/** The text of what `selector` matches, or "" when nothing does. */
const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? "";

/** Waits until `selector` matches something. */
const drawn = (selector: string) => waitFor(() => assert.ok(document.querySelector(selector), selector));

describe("the things plugin's reads, refused or failed", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	const open = async (more: Partial<PageStandInsOptions> = {}) => {
		page = await pageStandIns({ tree: TREE, builtIns: ["things"], ...more }, context);
		return page;
	};

	it("say on an open party sheet that Use inherited's read failed", async () => {
		const page = await open();
		page.behavior.failHolds(PartyInherited, "Could not read inheritance.");
		function Sibling() {
			const held = useHeld(PartyInherited, { workspace: team, thing: "" as never, party: ROW.partyKey }, [
				"inherited",
			]);
			return <p data-sibling={held.kind} />;
		}
		page.render(
			<>
				<ShareRows workspace={team} />
				<Sibling />
			</>,
		);
		await drawn('[data-sibling="failed"]');
		await drawn("[data-things-share-row]");
		await page.user.click(document.querySelector("[data-things-share-row]")!);
		await drawn("[data-things-party-role]");
		await waitFor(() =>
			assert.ok(
				textOf("[data-things-party-sheet]").includes("Could not read inheritance."),
				"the party sheet says Use inherited's read failed",
			),
		);
	});

	it("say on an open link's sheet why its people are not available", async () => {
		const page = await open();
		function Sheet() {
			const held = useInviteLink(team, LINK.invite);
			return (
				<>
					<p data-sibling={held.kind} />
					<LinkSheet gone={false} link={LINK} onClose={() => {}} share={undefined} workspace={team} />
				</>
			);
		}
		page.render(<Sheet />);
		await drawn('[data-sibling="ready"]');
		await drawn("[data-things-link-sheet]");
		page.behavior.setTicks(team, []);
		await drawn('[data-sibling="unavailable"]');
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-things-link-sheet] [data-error-line]"),
				"the link sheet says its people are not available",
			),
		);
	});

	it("say why a person's roles are not available", async () => {
		const page = await open();
		function Roles() {
			const held = usePersonRoles(leo);
			return (
				<>
					<p data-sibling={held.kind} />
					<PersonRoles
						row={{ person: leo, name: "Leo", owner: false, machineOwner: false, firstRole: null, roleCount: 0 }}
					/>
				</>
			);
		}
		page.render(<Roles />);
		await drawn('[data-sibling="unavailable"]');
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]"), "a person's roles refused, in words"));
	});

	it("say on the invite sheet that the agents' read was refused, beside the preview's failure", async () => {
		const page = await open({ serve: [refused(InviteAgents, true)] });
		page.behavior.failHolds(InvitePreview, "The preview failed.");
		function Sheet() {
			const held = useHeld(InviteAgents, { workspace: team, agentsOn: MachineV1.name }, ["agents"]);
			return (
				<>
					<p data-sibling={held.kind} />
					<Invite onClose={() => {}} workspace={team} />
				</>
			);
		}
		page.render(<Sheet />);
		await drawn('[data-sibling="unavailable"]');
		await waitFor(() =>
			assert.equal(
				document.querySelectorAll("[data-things-invite-preview] [data-error-line]").length,
				2,
				"the invite preview's two reads, each in words",
			),
		);
	});

	it("say Not available for the invite preview refused without words", async () => {
		const page = await open({ serve: [refused(InvitePreview, false)] });
		function Sheet() {
			const held = useHeld(
				InvitePreview,
				{ workspace: team, role: "participant", thing: "" as never, group: "" as never },
				["things"],
			);
			return (
				<>
					<p data-sibling={held.kind} />
					<Invite onClose={() => {}} workspace={team} />
				</>
			);
		}
		page.render(<Sheet />);
		await drawn('[data-sibling="unavailable"]');
		await waitFor(() =>
			assert.ok(
				textOf("[data-things-invite-preview]").includes("Not available"),
				"the invite preview refused, worded",
			),
		);
	});

	// M2b recheck (Astra must 3): Up reaches a level of a kind no plugin registers now; the move's preview there is
	// refused in words (the server's admission), which the dialog shows under a disabled Move.
	it("say in the move dialog why a destination reached by Up takes nothing", async () => {
		const up = ids.workspace("up");
		const moved = ids.workspace("moved");
		const page = await open({
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: up,
						kind: ids.kind("test.gone-kind"),
						name: "Uninstalled",
						ticks: ["move"],
						children: [
							{
								workspace: team,
								kind: Place.name,
								name: "Team",
								ticks: ["move"],
								children: [{ workspace: moved, kind: Place.name, name: "S", ticks: ["move"] }],
							},
						],
					},
				],
			},
			serve: [refused(MovePreview, true, "leafHoldsNoWorkspaces")],
		});
		page.render(
			<MoveDialog kind={Place.name} moving="workspace" onClose={() => {}} parent={team} workspace={moved} />,
		);
		await drawn("[data-things-move-up]");
		await page.user.click(document.querySelector("[data-things-move-up]")!);
		await drawn(`[data-things-move-here="${up}"]`);
		await page.user.click(document.querySelector(`[data-things-move-here="${up}"]`)!);
		await waitFor(() =>
			assert.ok(
				textOf("[data-things-move]").includes("This holds no workspaces."),
				"the move dialog says why Uninstalled takes nothing",
			),
		);
		assert.equal(
			(document.querySelector("[data-things-move-confirm]") as HTMLButtonElement).disabled,
			true,
			"Move stays disabled",
		);
	});

	// M2b recheck (Astra should 2): a recipient source that cannot be read reports its error in the picker.
	it("shows the agent read error in its tab and keeps People available", async () => {
		const page = await open({
			people: [{ person: leo, name: "Leo", owner: false, machineOwner: false, roleCount: 1, firstRole: null }],
		});
		page.behavior.failHolds({ name: "pi.things.agents-picker" }, "Could not read agents.");
		function Picker() {
			const [browse, setBrowse] = useState(START_RECIPIENT_BROWSE);
			return <RecipientPicker browse={browse} onBrowse={setBrowse} onPick={() => {}} workspace={team} />;
		}
		page.render(<Picker />);
		await drawn(`[data-things-pick="${ROW.partyKey}"]`);
		await page.user.click(document.querySelector('[data-things-recipient-tab="agents"]')!);
		await waitFor(() =>
			assert.equal(
				textOf('[data-things-picker="recipients"] [data-error-line]'),
				"Could not read agents.",
				"the agents read failed, in words",
			),
		);
		await page.user.click(document.querySelector('[data-things-recipient-tab="people"]')!);
		await drawn(`[data-things-pick="${ROW.partyKey}"]`);
	});

	it("say on Private's question that who would stop coming in could not be read", async () => {
		const page = await open();
		// `PrivatePreview` by its name: no `/v1` export (its hook is the kit's).
		page.behavior.failHolds({ name: "pi.things.private-preview" }, "Could not ask.");
		function Switch() {
			const share = useShareTicks(team, true);
			return share === undefined ? null : <PrivateSwitch share={share} workspace={team} />;
		}
		page.render(<Switch />);
		await drawn("[data-things-private]");
		await page.user.click(document.querySelector("[data-things-private]")!);
		await waitFor(() =>
			assert.ok(document.body.textContent?.includes("Could not ask."), "Private's question failed, in words"),
		);
	});
});
