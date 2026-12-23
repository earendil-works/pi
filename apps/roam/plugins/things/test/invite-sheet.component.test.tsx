// The invite sheet (`invite-dialog.tsx`, target §10, §18) and Share's open links (`link-rows.tsx`) in a page
// (`things-page.tsx`: the things probe's `share` and `share-thing`): the sheet opening at Participant, unlimited
// uses and a day, its Options folded; a thing's link naming the thing; the link asked for as chosen (name, Admin, three
// uses, an hour, a group), Make waiting for a number, the warning of an Admin link of more than one use, the link shown
// (an absolute one as the server made it: no note that it works only on this device, nor a plugin's part at `invite`
// (`PublicAddressParts`)); Share by link there with no links; the open links' rows and sheets with
// their facts and people, Show link answering the link again (or why not), Revoke asked to remove them too or to leave
// them. At the desktop's width. The whole app's page (`invite-sheet.test.ts`): the phone's runs, a link's note on a
// loopback address, and a name typed at once as the sheet opens (ERNDL-1768). On page stand-ins still
// (`invite-sheet.stand-ins.test.tsx`): the link of a page on no loopback address.
// roam-test: plugins test/plugins/relay-address

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type InviteId,
	partyKey,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { waitFor } from "@testing-library/dom";
import { RELAY_BASE, RelayAddress } from "../../../test/plugins/relay-address/contract.ts";
import { forgetSecret } from "../../../test/things/people.node.ts";
import { personParty, pick, press, writes } from "./share-steps.tsx";
import { absent, gone, present, thingsPage } from "./things-page.tsx";

/** The documents plugin's page facet (a document's ticks' words), and the registries it and they contribute to. */
const DOCUMENTS = ["markdown-documents", "mentions", "transcript", "preferences"];

/** The calls about links `page` made. */
const asked = (page: ComponentPage) => writes(page, "invite", "inviteLink", "revokeInvite");

/** The invite sheet over Team's Share, opened from Share by link's Create link. */
async function openSheet(page: ComponentPage): Promise<void> {
	await press(page, "[data-things-share-links] [data-things-invite-open]");
	await present("[data-things-invite]");
}

/** The address of the one link listed in Share, as the server answers it to a Share holder, whole. */
async function onlyLink(page: ComponentPage): Promise<string> {
	await page.loaded();
	const [invite, ...more] = Array.from(
		document.querySelectorAll<HTMLElement>("[data-things-links] [data-things-link]"),
		(row) => row.dataset.thingsLink as InviteId,
	);
	assert.ok(invite !== undefined && more.length === 0, "one link listed");
	const share = withTicks(await page.host.get(Workspace, { workspace: page.team }, context), "share");
	const answer = await share!.inviteLink({ invite }, context);
	assert.ok(answer !== null, "the server has it");
	return new URL(answer.url, location.origin).href;
}

/** The link shown to copy. */
const shownLink = async () => ((await present("[data-things-invite-url]")) as HTMLInputElement).value;

/** A plugin's part at `invite` (`PublicAddressParts`), as the Radius plugin contributes one. */
const offer = defineFacet((_host, self) => {
	self.contribute(PublicAddressParts, [
		{ slot: "invite", part: "test-offer.offer", order: 10, component: () => <p data-test-offer="">Offer</p> },
	]);
});

describe("the invite sheet (desktop)", () => {
	it("draws Share by link with Create link while there is no link yet", async () => {
		await thingsPage({ as: "admin" }, async () => ({ probe: "share" }));
		await present("[data-things-share-links] [data-things-invite-open]");
		assert.ok(absent("[data-things-links]"), "no links listed");
	});

	it("shows a link the server made absolute as it is, with no note", async () => {
		const { page } = await thingsPage(
			{ as: "admin", builtIns: DOCUMENTS, facets: [{ name: "test-offer", facet: offer }] },
			async () => ({ probe: "share" }),
		);
		await (await page.host.get(RelayAddress, {}, context)).turn({ on: true }, context);
		await openSheet(page);
		await press(page, "[data-things-invite-go]:not([disabled])");
		const link = await onlyLink(page);
		assert.ok(link.startsWith(`${RELAY_BASE}/join`), `at the relay: ${link}`);
		assert.equal(await shownLink(), link);
		assert.ok(absent("[data-things-invite-local]"), "no note");
		assert.ok(absent("[data-test-offer]"), "no offer");
	});

	it("opens at Participant, unlimited uses and a day, its Options folded, and makes that link as it stands", async () => {
		const { page } = await thingsPage({ as: "admin", builtIns: DOCUMENTS }, async () => ({ probe: "share" }));
		await openSheet(page);
		await present('[data-things-invite-role="participant"]');
		const options = await present('[data-things-invite-options="folded"]');
		assert.match(options.textContent ?? "", /Unlimited uses · valid for 1 day/);
		assert.ok(absent("[data-things-invite-uses]"), "Uses folded away");
		await press(page, "[data-things-invite-go]:not([disabled])");
		await present("[data-things-invite-url]");
		assert.deepEqual(
			asked(page),
			[
				{
					method: "invite",
					params: { workspace: page.team },
					args: [{ role: "participant", uses: "unlimited", expires: 24 * 60 * 60 * 1000 }],
				},
			],
			"the link asked for with the sheet's defaults",
		);
	});

	it("names the thing a thing's Share invites to, and an Admin link of it as its Admins'", async () => {
		const { page } = await thingsPage({ as: "admin", builtIns: DOCUMENTS }, async ({ thing }) => ({
			probe: "share-thing",
			params: { t: await thing(DocumentKind, "Plan") },
		}));
		await openSheet(page);
		await waitFor(() => assert.equal(document.querySelector("[data-things-invite-to]")?.textContent, "Plan"));
		await pick(page, "[data-things-invite-role]", "admin");
		assert.equal(
			(await present("[data-things-invite-admin-many]")).textContent,
			"Everyone who opens this link becomes an Admin of this thing.",
		);
	});

	it("makes the link as chosen: Admin for three uses, valid an hour, into a group", async () => {
		const { page, crew } = await thingsPage({ as: "admin", builtIns: DOCUMENTS }, async ({ team, things }) => ({
			probe: "share",
			crew: await things.makeWorkspaceGroup({ workspace: team, name: "Crew" }),
		}));
		await openSheet(page);
		await page.user.type(await present("[data-things-invite-note]"), "for Kim");
		await pick(page, "[data-things-invite-role]", "admin");
		// Unlimited to begin with: an Admin link of more than one use says what it hands out.
		await present("[data-things-invite-admin-many]");
		await press(page, '[data-things-invite-options="folded"]');
		await pick(page, "[data-things-invite-uses]", "one");
		await gone("[data-things-invite-admin-many]");
		await pick(page, "[data-things-invite-uses]", "count");
		await present("[data-things-invite-admin-many]");
		// Make waits for a number typed.
		await present("[data-things-invite-go][disabled]");
		await page.user.type(await present("[data-things-invite-count]"), "3");
		await pick(page, "[data-things-invite-valid]", "hour");
		await press(page, "[data-things-invite-group]");
		await press(page, `[data-things-pick-sheet="group"] [data-things-pick="${crew}"]`);
		await gone(`[data-things-pick-sheet="group"]`);
		await present(`[data-things-invite-group="${crew}"]`);
		await press(page, "[data-things-invite-go]:not([disabled])");
		const shown = await shownLink();
		assert.equal(document.querySelector("[data-things-invite-for]")?.textContent, "The invite link (for Kim)");
		assert.deepEqual(
			asked(page),
			[
				{
					method: "invite",
					params: { workspace: page.team },
					args: [{ note: "for Kim", role: "admin", uses: 3, expires: 60 * 60 * 1000, group: crew }],
				},
			],
			"the link asked for once, as chosen",
		);
		assert.equal(shown, await onlyLink(page), "the server's link, completed with the page's origin");
		assert.ok(shown.startsWith(new URL("/_pi-roam/invite/#", location.origin).href), shown);
	});

	it("lists the open links with the people who came through each; Revoke asked to remove them too, then to leave them", async () => {
		const { page, first, second, ben, leo } = await thingsPage(
			{ as: "admin" },
			async ({ pi, team, person, things, someone, role }) => {
				const link = async (note: string) =>
					things.createInvite({
						workspace: team,
						role: "viewer",
						uses: "unlimited",
						expires: 7 * 24 * 60 * 60 * 1000,
						note,
						by: personParty(person),
					});
				// Ben came with the first link alone; Leo is in Pi too.
				const first = await link("for the crew");
				const redeemed = await things.redeemInvite({ link: first.link, name: "Ben" });
				assert.ok(redeemed.kind === "made");
				const second = await link("for Leo");
				const leo = await someone("Leo");
				await role(pi, "viewer", { person: leo });
				await things.redeemInvite({ link: second.link, person: leo });
				await forgetSecret(second.invite);
				return { probe: "share", first, second: second.invite, ben: redeemed.person, leo };
			},
		);
		/** Open link `invite`'s sheet, opened from its row; its words. */
		const linkSheet = async (invite: string) => {
			await press(page, `[data-things-link="${invite}"]`);
			const sheet = await present(`[data-things-link-sheet="${invite}"]`);
			// The people it brought come after its rows, which they move.
			await page.loaded();
			return sheet.textContent ?? "";
		};
		const [benRow, leoRow] = [ben, leo].map(
			(person) => `[data-things-share-row="${partyKey(personParty(person))}"]`,
		) as [string, string];
		const invite = first.invite;
		assert.match((await present(`[data-things-link="${invite}"]`)).textContent ?? "", /^for the crew/);
		await present(benRow);
		const facts = await linkSheet(invite);
		assert.match(facts, /Points to\s*this place/);
		assert.match(facts, /Their role\s*Viewer/);
		assert.match(facts, /Uses\s*1 of unlimited/);
		assert.match(facts, /Made by\s*Anna/);
		await present(`[data-things-link-sheet="${invite}"] [data-things-link-person="${ben}"]`);
		// Show link: the link again, completed with the page's origin.
		await press(page, `[data-things-link-show="${invite}"]`);
		await present(`[data-things-link-url="${invite}"] [data-things-invite-url]`);
		assert.equal(await shownLink(), new URL(`/_pi-roam/invite/#${first.link}`, location.origin).href);
		// Revoke removing its people (ticked to begin with): Ben, whom nothing else names, leaves the Pi too.
		await press(page, `[data-things-link-revoke="${invite}"]`);
		await present(`[data-things-revoke="${invite}"] [data-things-revoke-people="1"][data-checked]`);
		await present(`[data-things-revoke="${invite}"] [data-things-revoke-goes="1"]`);
		await press(page, `[data-things-revoke="${invite}"] [data-things-confirm-go]`);
		// The link and Ben gone: its row, his and the link's sheet go.
		await gone(`[data-things-link="${invite}"]`);
		await gone(benRow);
		await gone("[data-things-link-sheet]");
		assert.equal(await page.things.person(ben), undefined, "Ben left the Pi");
		// Revoke leaving its people; its link made before links were kept: Show link says why there is none.
		await linkSheet(second);
		await press(page, `[data-things-link-show="${second}"]`);
		await present(`[data-things-link-not-kept="${second}"]`);
		await press(page, `[data-things-link-revoke="${second}"]`);
		await press(page, `[data-things-revoke="${second}"] [data-things-revoke-people="1"]`);
		await present(`[data-things-revoke-people="1"]:not([data-checked])`);
		await press(page, `[data-things-revoke="${second}"] [data-things-confirm-go]`);
		await gone("[data-things-links]");
		await gone("[data-things-link-sheet]");
		await present(leoRow);
		const params = { workspace: page.team };
		assert.deepEqual(
			asked(page),
			[
				{ method: "inviteLink", params, args: [{ invite }] },
				{ method: "revokeInvite", params, args: [{ invite, removePeople: true }] },
				{ method: "inviteLink", params, args: [{ invite: second }] },
				{ method: "revokeInvite", params, args: [{ invite: second, removePeople: false }] },
			],
			"each link shown again when asked; the first revoked with its people, the second without",
		);
	});
});
