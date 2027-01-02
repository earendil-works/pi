// The things plugin's new reads in each of page.md's four states (page audit round 2, M2b review, Astra must 5): a read
// that failed or was refused says so in words where its data shows, while it is asked for (a refusal without words as
// the neutral "Not available"), never as empty or as still loading: Share's "Use inherited" on an open party sheet
// (`PartyInherited`), an open link's people (`InviteLink`), a person's roles (`PersonRoles`), the invite sheet's
// agents' machines (`InviteAgents`) and Private's question (`PrivatePreview`). In a page; a sibling
// hold of the same object confirms its state before a case looks at what the component drew.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InviteAgents, type LinkRow, PartyInherited, partyKey } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useInviteLink, useInviteLinks, usePersonRoles } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { homeFolder } from "../../../test/component-world.node.ts";
import { switchOff } from "../../../test/things/config.node.ts";
import { absent, BY, present, worldPage } from "../../../test/world-page.tsx";
import { HoldError } from "../hold-error.tsx";
import { Invite } from "../invite-dialog.tsx";
import { LinkSheet } from "../link-rows.tsx";
import { MoveDialog } from "../move-dialog.tsx";
import { PersonRoles } from "../person-manage.tsx";
import { PrivateSwitch } from "../private-switch.tsx";
import { RecipientPicker, START_RECIPIENT_BROWSE } from "../recipient-picker.tsx";
import { ShareRows } from "../share-rows.tsx";
import { useShareTicks } from "../share-ticks.ts";
import { personParty } from "./share-steps.tsx";

/** The page of an Admin of Team, or its Editor (no Share), where Leo is an Editor by his own row. */
async function open(as: "admin" | "editor" = "admin") {
	const { page, leo } = await worldPage({ as, builtIns: ["things"] }, async ({ someone }) => ({
		leo: await someone("Leo", "editor"),
	}));
	return { page, team: page.team, leo, key: partyKey(personParty(leo)) };
}

/** The text of what `selector` matches, or "" when nothing does. */
const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? "";

describe("the things plugin's reads, refused or failed", () => {
	it("say on an open party sheet that Use inherited's read failed", async () => {
		const { page, team, key } = await open();
		page.calls.refuseHolds(PartyInherited, "Could not read inheritance.");
		function Sibling() {
			const held = useHeld(PartyInherited, { workspace: team, thing: "" as never, party: key }, ["inherited"]);
			return <p data-sibling={held.kind} />;
		}
		page.render(
			<>
				<ShareRows workspace={team} />
				<Sibling />
			</>,
		);
		await present('[data-sibling="failed"]');
		await page.user.click(await present(`[data-things-share-row="${key}"]`));
		await present("[data-things-party-role]");
		await waitFor(() =>
			assert.ok(
				textOf("[data-things-party-sheet]").includes("Could not read inheritance."),
				"the party sheet says Use inherited's read failed",
			),
		);
	});

	it("say on an open link's sheet why its people are not available", async () => {
		const { page, team } = await open();
		await page.things.createInvite({ workspace: team, role: "editor", uses: "unlimited", note: "for Leo", by: BY });
		/** The link's sheet, over its row as the list last gave it: it stays open as the list is no more to be read. */
		function Sheet() {
			const links = useInviteLinks(team);
			const [link, setLink] = useState<LinkRow | undefined>(undefined);
			if (link === undefined && links.kind === "ready" && links.rows[0] !== undefined) setLink(links.rows[0]);
			return link === undefined ? null : <Opened link={link} />;
		}
		function Opened({ link }: { readonly link: LinkRow }) {
			const held = useInviteLink(team, link.invite);
			return (
				<>
					<p data-sibling={held.kind} />
					<LinkSheet gone={false} link={link} onClose={() => {}} share={undefined} workspace={team} />
				</>
			);
		}
		page.render(<Sheet />);
		await present('[data-sibling="ready"]');
		await present("[data-things-link-sheet]");
		assert.equal(textOf("[data-things-link-sheet] [data-error-line]"), "");
		await page.setRole("participant");
		await present('[data-sibling="unavailable"]');
		await waitFor(() =>
			assert.ok(
				!absent("[data-things-link-sheet] [data-error-line]"),
				"the link sheet says its people are not available",
			),
		);
	});

	it("say why a person's roles are not available", async () => {
		const { page, leo } = await open();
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
		// Every person's roles are the owners' to read.
		page.render(<Roles />);
		await present('[data-sibling="unavailable"]');
		await waitFor(() => assert.ok(!absent("[data-error-line]"), "a person's roles refused, in words"));
	});

	it("say on the invite sheet that the agents' read was refused", async () => {
		const { page, team } = await open();
		page.calls.refuseHolds(InviteAgents, "The agents can't be read.");
		page.render(<Invite onClose={() => {}} workspace={team} />);
		await waitFor(() =>
			assert.deepEqual(
				Array.from(
					document.querySelectorAll("[data-things-invite-machines] [data-error-line]"),
					(line) => line.textContent,
				),
				["The agents can't be read."],
				"the agents' read refused, in words",
			),
		);
	});

	// The sheet asks for the agents' machines for a Share holder only, whom the server never refuses them; so what it
	// draws of a refusal (`HoldError`) is drawn over the server's own refusal of a reader without Share.
	it("say the server's own words for the agents' read refused to a reader without Share", async () => {
		const { page, team } = await open("editor");
		function Line() {
			const held = useHeld(InviteAgents, { workspace: team, agentsOn: Machine.name }, ["agents"]);
			return (
				<>
					<p data-sibling={held.kind} />
					<HoldError hold={held} />
				</>
			);
		}
		page.render(<Line />);
		await present('[data-sibling="unavailable"]');
		assert.equal(textOf("[data-error-line]"), "You have no access to this here.");
	});

	// Every refusal of the things layer has words: one without is drawn from the state alone.
	it("say Not available on the invite sheet for the agents' read refused without words", async () => {
		const { page } = await open();
		page.render(<HoldError hold={{ kind: "unavailable", why: undefined }} />);
		await waitFor(() =>
			assert.equal(textOf("[data-error-line]"), "Not available", "the agents' read refused without words, worded"),
		);
	});

	// M2b recheck (Astra must 3): Up reaches a level of a kind no plugin registers now; the move's preview there is
	// refused in words (the server's admission), which the dialog shows under a disabled Move.
	it("say in the move dialog why a destination reached by Up takes nothing", async () => {
		const { page, up, from, moved } = await worldPage(
			{ as: "owner", builtIns: ["things"] },
			async ({ pi, place }) => {
				const up = await place("Uninstalled", pi, Project, { folder: await homeFolder("uninstalled") });
				const from = await place("From", up);
				const moved = await place("S", from);
				await switchOff(ids.plugin("pi.coding"));
				return { up, from, moved };
			},
		);
		page.render(
			<MoveDialog kind={Place.name} moving="workspace" onClose={() => {}} parent={from} workspace={moved} />,
		);
		await page.user.click(await present("[data-things-move-up]"));
		await page.user.click(await present(`[data-things-move-here="${up}"]`));
		await waitFor(() =>
			assert.ok(
				textOf("[data-things-move]").includes("This holds no workspaces."),
				"the move dialog says why Uninstalled takes nothing",
			),
		);
		assert.equal(
			document.querySelector<HTMLButtonElement>("[data-things-move-confirm]")?.disabled,
			true,
			"Move stays disabled",
		);
	});

	// M2b recheck (Astra should 2): a recipient source that cannot be read reports its error in the picker.
	it("shows the agent read error in its tab and keeps People available", async () => {
		const { page, team, key } = await open();
		page.calls.refuseHolds({ name: "pi.things.agents-picker" }, "Could not read agents.");
		function Picker() {
			const [browse, setBrowse] = useState(START_RECIPIENT_BROWSE);
			return (
				<RecipientPicker
					browse={browse}
					onBrowse={setBrowse}
					onInvite={() => {}}
					onMakeGroup={undefined}
					onPick={() => {}}
					workspace={team}
				/>
			);
		}
		page.render(<Picker />);
		await present(`[data-things-pick="${key}"]`);
		await page.user.click(await present('[data-things-recipient-tab="agents"]'));
		// Not People's search, which goes as the tab changes.
		await present('[data-things-recipient-tab="agents"][aria-selected="true"]');
		// A search over every session: the read asked for with the tabs still there.
		await page.user.type(await present("[data-things-picker-query]"), "Deploy");
		await waitFor(() =>
			assert.equal(
				textOf('[data-things-picker="recipients"] [data-error-line]'),
				"Could not read agents.",
				"the agents read failed, in words",
			),
		);
		await page.user.click(await present('[data-things-recipient-tab="people"]'));
		await present(`[data-things-pick="${key}"]`);
	});

	it("say on Private's question that who would stop coming in could not be read", async () => {
		const { page, team } = await open();
		// `PrivatePreview` by its name: no `/v1` export (its hook is the kit's).
		page.calls.refuseHolds({ name: "pi.things.private-preview" }, "Could not ask.");
		function Switch() {
			const share = useShareTicks(team, true);
			return share === undefined ? null : <PrivateSwitch share={share} workspace={team} />;
		}
		page.render(<Switch />);
		await page.user.click(await present("[data-things-private]"));
		await waitFor(() =>
			assert.ok(document.body.textContent?.includes("Could not ask."), "Private's question failed, in words"),
		);
	});
});
