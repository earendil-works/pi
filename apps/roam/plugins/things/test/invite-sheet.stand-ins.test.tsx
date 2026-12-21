// The invite sheet (`invite-dialog.tsx`, target §10, §18) and Share's open links (`link-rows.tsx`) on page stand-ins
// (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`): the sheet opening at Participant, unlimited
// uses and a day, its Options folded; a thing's link naming the thing; the link asked for as chosen (name, Admin, three
// uses, an hour, a group), Make waiting for a number, the warning of an Admin link of more than one use, the link shown
// (an absolute one as the server made it, a relative one completed with the page's origin, which is no loopback address
// here: no note that it works only on this device, nor a plugin's part at `invite` (`PublicAddressParts`),
// which the browser test shows on loopback); Share by link there with no links; the open links' rows and sheets with
// their facts and people, Show link answering the link again (or why not), Revoke asked to remove them too or to leave
// them. At the desktop's width. In a browser (`invite-sheet.test.ts`): the phone's runs on the real store, the link
// redeemed and revoked as stored, and a name typed at once as the sheet opens (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type LinkRow } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import type {
	PageStandIns,
	StandInGroup,
	StandInLink,
	StandInPlace,
	StandInThing,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PublicAddressParts } from "@earendil-works/pi-roam/v1/web/things";
import { waitFor } from "@testing-library/dom";
import { inviteAgents, shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const crew = ids.group("crew");
const ben = ids.person("ben");
const leo = ids.person("leo");

/** The documents plugin's page facet (a document's ticks' words), and the registries it and they contribute to. */
const DOCUMENTS = ["markdown-documents", "mentions", "transcript", "preferences"];

/** Crew, managed at Team. */
const CREW: StandInGroup = {
	info: { group: crew, name: "Crew", managedBy: { kind: "workspace", workspace: TEAM } },
	members: [],
	ticks: ["change"],
};

/** Pi (holding `inPi`) > Team, where Anna is an Admin with Share, holding `things`, its people `people` beside her. */
function tree(
	things: readonly StandInThing[],
	options: {
		readonly inPi?: readonly StandInThing[];
		readonly people?: StandInPlace["people"];
		readonly invites?: readonly StandInLink[];
		readonly children?: readonly StandInPlace[];
	} = {},
): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		things: options.inPi ?? [],
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				ticks: ["move", "rename", "hide", "share"],
				people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null), ...(options.people ?? [])],
				invites: options.invites ?? [],
				things,
				children: options.children ?? [],
			},
		],
	};
}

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

/** Waits until nothing matches `selector`. */
function absent(selector: string): Promise<void> {
	return waitFor(() => assert.ok(document.querySelector(selector) === null, `${selector} gone`));
}

/** Picks `option` from the `PickRow` `row` and waits until its choices are gone. */
async function pick(row: string, option: string): Promise<void> {
	await page!.user.click(await present(`${row} [role="combobox"]`));
	await page!.user.click(await present(`[data-open] [data-pick-option="${option}"]`));
	await absent('[role="combobox"][aria-expanded="true"]');
}

/** Chooses group `choice` (`""`: none) in the invite sheet's group sheet. */
async function choose(choice: string): Promise<void> {
	await page!.user.click(await present("[data-things-invite-group]"));
	await page!.user.click(await present(`[data-things-pick-sheet="group"] [data-things-pick="${choice}"]`));
	await absent(`[data-things-pick-sheet="group"]`);
}

/** Share of Team on `tree` at the desktop's width, the invite sheet opened from Share by link's Create link. */
async function inviteSheet(
	seed: StandInPlace,
	options: {
		readonly groups?: readonly StandInGroup[];
		readonly answers?: Parameters<typeof thingsProbe>[2]["answers"];
		readonly facets?: Parameters<typeof thingsProbe>[2]["facets"];
	} = {},
): Promise<PageStandIns> {
	page = await thingsProbe(
		"share",
		{},
		{
			tree: seed,
			kinds: [DocumentKind],
			builtIns: DOCUMENTS,
			serve: [inviteAgents([])],
			facets: options.facets ?? [],
			groups: options.groups ?? [],
			...(options.answers === undefined ? {} : { answers: options.answers }),
			viewport: DESKTOP,
		},
	);
	await page.user.click(await present("[data-things-share-links] [data-things-invite-open]"));
	await present("[data-things-invite]");
	return page;
}

/** An open link of Team giving Viewer, unlimited, made by Anna, that brought `people`. */
const link = (invite: string, text: string, people: StandInLink["people"]): StandInLink => ({
	invite: invite as LinkRow["invite"],
	note: text,
	role: "viewer",
	target: null,
	uses: "unlimited",
	used: people?.length ?? 0,
	group: null,
	expiresAt: (Date.now() + 7 * 24 * 60 * 60 * 1000) as LinkRow["expiresAt"],
	by: { kind: "person", person: ANNA, name: "Anna" },
	people,
});

/** Open link `invite`'s sheet, opened from its row; its words. */
async function linkSheet(invite: string): Promise<string> {
	await page!.user.click(await present(`[data-things-link="${invite}"]`));
	return (await present(`[data-things-link-sheet="${invite}"]`)).textContent ?? "";
}

/** A plugin's part at `invite` (`PublicAddressParts`), as the Radius plugin contributes one. */
const offer = defineFacet((_host, self) => {
	self.contribute(PublicAddressParts, [
		{ slot: "invite", part: "test-offer.offer", order: 10, component: () => <p data-test-offer="">Offer</p> },
	]);
});

describe("the invite sheet on stand-ins (desktop)", () => {
	it("draws Share by link with Create link while there is no link yet", async () => {
		page = await thingsProbe("share", {}, { tree: tree([]), viewport: DESKTOP });
		await present("[data-things-share-links] [data-things-invite-open]");
		assert.ok(document.querySelector("[data-things-links]") === null, "no links listed");
	});

	it("shows a link the server made absolute as it is, with no note", async () => {
		const made = "https://relay.test/j/abc/i1.secret";
		await inviteSheet(tree([]), {
			facets: [{ name: "test-offer", facet: offer }],
			answers: ({ method }) => (method === "invite" ? { url: made, invite: "i1" } : undefined),
		});
		await page!.user.click(await present("[data-things-invite-go]:not([disabled])"));
		assert.equal(((await present("[data-things-invite-url]")) as HTMLInputElement).value, made);
		assert.ok(document.querySelector("[data-things-invite-local]") === null, "no note");
		assert.ok(document.querySelector("[data-test-offer]") === null, "no offer");
	});

	it("completes a relative link with the page's origin, with no note on a page that is no loopback address", async () => {
		await inviteSheet(tree([]), {
			facets: [{ name: "test-offer", facet: offer }],
			answers: ({ method }) =>
				method === "invite" ? { url: "/_pi-roam/invite/#i1.secret", invite: "i1" } : undefined,
		});
		await page!.user.click(await present("[data-things-invite-go]:not([disabled])"));
		const url = ((await present("[data-things-invite-url]")) as HTMLInputElement).value;
		assert.equal(url, new URL("/_pi-roam/invite/#i1.secret", location.origin).href);
		assert.ok(document.querySelector("[data-things-invite-local]") === null, "no note");
		assert.ok(document.querySelector("[data-test-offer]") === null, "no offer");
	});

	it("opens at Participant, unlimited uses and a day, its Options folded, and makes that link as it stands", async () => {
		await inviteSheet(tree([]), {
			answers: ({ method }) =>
				method === "invite" ? { url: "/_pi-roam/invite/#i1.secret", invite: "i1" } : undefined,
		});
		await present('[data-things-invite-role="participant"]');
		const options = await present('[data-things-invite-options="folded"]');
		assert.match(options.textContent ?? "", /Unlimited uses · valid for 1 day/);
		assert.ok(document.querySelector("[data-things-invite-uses]") === null, "Uses folded away");
		await page!.user.click(await present("[data-things-invite-go]:not([disabled])"));
		await present("[data-things-invite-url]");
		assert.deepEqual(
			page!.log.calls.map(({ method, args }) => ({ method, args })),
			[{ method: "invite", args: { role: "participant", uses: "unlimited", expires: 24 * 60 * 60 * 1000 } }],
			"the link asked for with the sheet's defaults",
		);
	});

	it("names the thing a thing's Share invites to, and an Admin link of it as its Admins'", async () => {
		const plan = ids.thing("plan", DocumentKind);
		page = await thingsProbe(
			"share-thing",
			{ t: plan },
			{
				tree: tree([{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: ["read"], shares: true }]),
				kinds: [DocumentKind],
				builtIns: DOCUMENTS,
				serve: [inviteAgents([])],
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-share-links] [data-things-invite-open]"));
		await waitFor(async () => assert.equal((await present("[data-things-invite-to]")).textContent, "Plan"));
		await pick("[data-things-invite-role]", "admin");
		assert.equal(
			(await present("[data-things-invite-admin-many]")).textContent,
			"Everyone who opens this link becomes an Admin of this thing.",
		);
	});

	it("makes the link as chosen: Admin for three uses, valid an hour, into a group", async () => {
		await inviteSheet(tree([]), {
			groups: [CREW],
			answers: ({ method }) =>
				method === "invite" ? { url: "/_pi-roam/invite/#i1.secret", invite: "i1" } : undefined,
		});
		await page!.user.type(await present("[data-things-invite-note]"), "for Kim");
		await pick("[data-things-invite-role]", "admin");
		// Unlimited to begin with: an Admin link of more than one use says what it hands out.
		await present("[data-things-invite-admin-many]");
		await page!.user.click(await present('[data-things-invite-options="folded"]'));
		await pick("[data-things-invite-uses]", "one");
		await absent("[data-things-invite-admin-many]");
		await pick("[data-things-invite-uses]", "count");
		await present("[data-things-invite-admin-many]");
		// Make waits for a number typed.
		await present("[data-things-invite-go][disabled]");
		await page!.user.type(await present("[data-things-invite-count]"), "3");
		await pick("[data-things-invite-valid]", "hour");
		await choose(crew);
		await present(`[data-things-invite-group="${crew}"]`);
		await page!.user.click(await present("[data-things-invite-go]:not([disabled])"));
		const url = await present("[data-things-invite-url]");
		assert.equal(document.querySelector("[data-things-invite-for]")?.textContent, "The invite link (for Kim)");
		assert.equal((url as HTMLInputElement).value, new URL("/_pi-roam/invite/#i1.secret", location.origin).href);
		assert.deepEqual(
			page!.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{
					method: "invite",
					params: { workspace: TEAM },
					args: {
						note: "for Kim",
						role: "admin",
						uses: 3,
						expires: 60 * 60 * 1000,
						group: crew,
					},
				},
			],
			"the link asked for once, as chosen",
		);
	});

	it("lists the open links with the people who came through each; Revoke asked to remove them too, then to leave them", async () => {
		const first = link("i1", "for the crew", [{ person: ben, name: "Ben", opens: true, goes: true }]);
		const second = link("i2", "for Leo", [{ person: leo, name: "Leo", opens: true, goes: false }]);
		const benRow = shareRow({ kind: "person", person: ben }, "Ben", "viewer", null);
		const leoRow = shareRow({ kind: "person", person: leo }, "Leo", "viewer", null);
		page = await thingsProbe(
			"share",
			{},
			{
				tree: tree([], { people: [benRow, leoRow], invites: [first, second] }),
				answers: ({ method, args }) =>
					method === "revokeInvite"
						? null
						: method === "inviteLink"
							? (args as { invite: string }).invite === "i1"
								? { url: "/_pi-roam/invite/#i1.secret" }
								: null
							: undefined,
				viewport: DESKTOP,
			},
		);
		assert.match((await present(`[data-things-link="${first.invite}"]`)).textContent ?? "", /^for the crew/);
		const facts = await linkSheet(first.invite);
		assert.match(facts, /Points to\s*this place/);
		assert.match(facts, /Their role\s*Viewer/);
		assert.match(facts, /Uses\s*1 of unlimited/);
		assert.match(facts, /Made by\s*Anna/);
		await present(`[data-things-link-sheet="${first.invite}"] [data-things-link-person="${ben}"]`);
		// Show link: the link again, completed with the page's origin.
		await page.user.click(await present(`[data-things-link-show="${first.invite}"]`));
		assert.equal(
			((await present(`[data-things-link-url="${first.invite}"] [data-things-invite-url]`)) as HTMLInputElement)
				.value,
			new URL("/_pi-roam/invite/#i1.secret", location.origin).href,
		);
		// Revoke removing its people (ticked to begin with): Ben, whom nothing else names, leaves the Pi too.
		await page.user.click(await present(`[data-things-link-revoke="${first.invite}"]`));
		await present(`[data-things-revoke="${first.invite}"] [data-things-revoke-people="1"][data-checked]`);
		await present(`[data-things-revoke="${first.invite}"] [data-things-revoke-goes="1"]`);
		await page.user.click(await present(`[data-things-revoke="${first.invite}"] [data-things-confirm-go]`));
		await waitFor(() => assert.equal(page!.log.calls.length, 2, "Revoke asked"));
		// The link and Ben gone as the server would write it: its row, his and the link's sheet go.
		page.behavior.setInvites(TEAM, [second]);
		page.behavior.setPeople(TEAM, [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null), leoRow]);
		await absent(`[data-things-link="${first.invite}"]`);
		await absent(`[data-things-share-row="${benRow.partyKey}"]`);
		await absent("[data-things-link-sheet]");
		// Revoke leaving its people; its link made before links were kept: Show link says why there is none.
		await linkSheet(second.invite);
		await page.user.click(await present(`[data-things-link-show="${second.invite}"]`));
		await present(`[data-things-link-not-kept="${second.invite}"]`);
		await page.user.click(await present(`[data-things-link-revoke="${second.invite}"]`));
		await page.user.click(await present(`[data-things-revoke="${second.invite}"] [data-things-revoke-people="1"]`));
		await present(`[data-things-revoke-people="1"]:not([data-checked])`);
		await page.user.click(await present(`[data-things-revoke="${second.invite}"] [data-things-confirm-go]`));
		await waitFor(() => assert.equal(page!.log.calls.length, 4, "Revoke asked again"));
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{ method: "inviteLink", params: { workspace: TEAM }, args: { invite: first.invite } },
				{ method: "revokeInvite", params: { workspace: TEAM }, args: { invite: first.invite, removePeople: true } },
				{ method: "inviteLink", params: { workspace: TEAM }, args: { invite: second.invite } },
				{
					method: "revokeInvite",
					params: { workspace: TEAM },
					args: { invite: second.invite, removePeople: false },
				},
			],
			"each link shown again when asked; the first revoked with its people, the second without",
		);
		page.behavior.setInvites(TEAM, []);
		await absent("[data-things-links]");
		await absent("[data-things-link-sheet]");
		await present(`[data-things-share-row="${leoRow.partyKey}"]`);
	});
});
