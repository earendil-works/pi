// The invite sheet (`invite-dialog.tsx`, target §10, §18) and Share's open links (`link-rows.tsx`) on page stand-ins
// (`things-stand-ins.tsx`: the things probe's `share`), each link's preview (`InvitePreview`) the case's, by the link as
// it stands: the preview held again for each rung and group chosen, drawn per thing the reader's list shows (one from
// above too), its ticks lowest rung first; the link asked for as chosen (note, Admin of one thing, three uses, an hour,
// a group), Make waiting for a number, the warning of an Admin link of more than one use, the link shown once; the open
// links' rows and sheets with their facts and people, Revoke asked to remove them too or to leave them; To offering a
// thing from above, never one whose kind's face shows no Share. At the desktop's width (no Share face: both). In a
// browser (`invite-sheet.test.ts`): the phone's runs on the real store, the World's previews, the link redeemed and
// revoked as stored, and a note typed at once as the sheet opens (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	AgentsThing,
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	InviteAgents,
	InvitePreview,
	type LinkRow,
	ordered,
	PreviewedThing,
	type ThingId,
	Translations,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	type StandIn,
	type StandInGroup,
	type StandInLink,
	type StandInPlace,
	type StandInThing,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import { BellKind, messages as bellMessages } from "../../../test/plugins/hooks-probe/contract.ts";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const plan = ids.thing("plan", NotesKind);
const other = ids.thing("other", NotesKind);
const defaults = ids.thing("defaults", NotesKind);
const unlisted = ids.thing("unlisted", NotesKind);
const tag = ids.thing("tag", TagKind);
const bell = ids.thing("bell", BellKind);
const crew = ids.group("crew");
const lab = ids.workspace("lab");
const ben = ids.person("ben");
const leo = ids.person("leo");

/** The hooks probe's words alone (its bell's ticks), without its page. */
const bellWords = defineFacet((_host, self) => {
	self.contribute(Translations, bellMessages.translations);
});

/** An invite's preview's things in its order: by thing. */
const PreviewedThingOrder = ordered(PreviewedThing, { key: ["thing"] });

/** The notes plugin's page facet (a note's ticks' words), and the registries it and they contribute to. */
const NOTES = ["notes", "mentions", "transcript", "preferences"];

/** A note in Team the reader may read and share. */
const note = (thing: ThingId, name: string): StandInThing => ({
	thing,
	kind: NotesKind.name,
	name,
	ticks: ["read"],
	shares: true,
});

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

/** A preview's key: the link's rung, its thing (`""`: this place) and its group (`""`: none). */
const key = (role: string, thing = "", group = "") => `${role} ${thing} ${group}`;

/**
 * Each link's preview by `table`, per `key` (a link it doesn't name previews nothing); the place's own agents working on
 * nothing (no session).
 */
function previews(table: Readonly<Record<string, readonly PreviewedThing[]>>): StandIn {
	const lists = new Map(
		Object.entries(table).map(([name, rows], at) => [name, standInRows(`preview-${at}`, PreviewedThingOrder, rows)]),
	);
	const none = standInRows("preview-none", PreviewedThingOrder, []);
	const working = standInRows("invite-agents", ordered(AgentsThing, { key: ["thing"] }), []);
	return {
		serve: (host) => {
			for (const list of lists.values()) list.serve(host);
			none.serve(host);
			working.serve(host);
			host.serve(
				InviteAgents,
				(_params, _principal, _admitted, self) => ({ agents: working.list(self, "agents").value }),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				InvitePreview,
				({ thing, role, group }, _principal, _admitted, self) => ({
					things: (lists.get(key(role, thing, group)) ?? none).list(self, "things").value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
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

/** The preview's lines, each its words, in their order. */
const lines = () =>
	[...document.querySelectorAll("[data-things-invite-preview-line]")].map((line) => line.textContent ?? "");

/** Waits until the preview's lines are `expected`, in order. */
function previewed(expected: readonly string[]): Promise<void> {
	return waitFor(() => assert.deepEqual(lines(), expected));
}

/** The previews the page held so far, each its rung, thing and group as `key` names them. */
const asked = () =>
	page!.frames
		.holds()
		.filter(({ contract }) => contract === "pi.things.invite-preview")
		.map(({ params }) => {
			const { thing, role, group } = JSON.parse(params) as { thing: string; role: string; group: string };
			return key(role, thing, group);
		});

/** Picks `option` from the `PickRow` `row` and waits until its choices are gone. */
async function pick(row: string, option: string): Promise<void> {
	await page!.user.click(await present(row));
	await page!.user.click(await present(`[data-pick-option="${option}"]`));
	await absent("[data-pick-option]");
}

/** Chooses `choice` (a thing or a group; `""`: this place or none) in the invite sheet's To or group sheet. */
async function choose(sheet: "target" | "group", choice: string): Promise<void> {
	await page!.user.click(await present(`[data-things-invite-${sheet}]`));
	await page!.user.click(await present(`[data-things-pick-sheet="${sheet}"] [data-things-pick="${choice}"]`));
	await absent(`[data-things-pick-sheet="${sheet}"]`);
}

/** Share of Team (or of `w`) on `tree`, at `viewport` (the desktop's by default), the invite sheet opened. */
async function inviteSheet(
	seed: StandInPlace,
	options: {
		readonly w?: typeof TEAM;
		readonly table?: Readonly<Record<string, readonly PreviewedThing[]>>;
		readonly groups?: readonly StandInGroup[];
		readonly answers?: Parameters<typeof thingsProbe>[2]["answers"];
		readonly kinds?: Parameters<typeof thingsProbe>[2]["kinds"];
		readonly facets?: Parameters<typeof thingsProbe>[2]["facets"];
		readonly viewport?: typeof DESKTOP;
	} = {},
): Promise<PageStandIns> {
	page = await thingsProbe(
		"share",
		{},
		{
			tree: seed,
			...(options.w === undefined ? {} : { w: options.w }),
			kinds: [NotesKind, ...(options.kinds ?? [])],
			builtIns: NOTES,
			facets: options.facets ?? [],
			groups: options.groups ?? [],
			serve: [previews(options.table ?? {})],
			...(options.answers === undefined ? {} : { answers: options.answers }),
			viewport: options.viewport ?? DESKTOP,
		},
	);
	await page.user.click(await present("[data-things-share-actions] [data-things-invite-open]"));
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

describe("the invite sheet on stand-ins (desktop)", () => {
	it("previews per thing what the rung gives, held again for each rung", async () => {
		await inviteSheet(
			tree([note(plan, "Plan"), { thing: bell, kind: BellKind.name, name: "Bell", ticks: ["pull"], shares: true }], {
				inPi: [note(defaults, "Defaults")],
			}),
			{
				kinds: [BellKind],
				facets: [{ name: "hooks-probe", facet: bellWords }],
				table: {
					// The World's ticks in no order of rungs; Unlisted, a thing the reader's list doesn't show.
					[key("participant")]: [
						{ thing: plan, ticks: ["write", "read"] },
						{ thing: defaults, ticks: ["read"] },
						{ thing: bell, ticks: ["pull"] },
						{ thing: unlisted, ticks: ["read"] },
					],
					// The bell declares Hear (Editor) before Pull (Participant).
					[key("editor")]: [
						{ thing: plan, ticks: ["read", "write"] },
						{ thing: defaults, ticks: ["read"] },
						{ thing: bell, ticks: ["hear", "pull"] },
					],
					[key("viewer")]: [
						{ thing: plan, ticks: ["read"] },
						{ thing: defaults, ticks: ["read"] },
					],
				},
			},
		);
		// Participant (the sheet's first rung): Defaults from above too, by name; Unlisted left out.
		await previewed(["Bell: Pull", "Defaults: Read", "Plan: Read, Write"]);
		// Each thing's ticks lowest rung first, whatever order its kind declares them in.
		await pick("[data-things-invite-role]", "editor");
		await previewed(["Bell: Pull, Hear", "Defaults: Read", "Plan: Read, Write"]);
		await pick("[data-things-invite-role]", "viewer");
		await previewed(["Defaults: Read", "Plan: Read"]);
		assert.deepEqual(asked(), [key("participant"), key("editor"), key("viewer")], "a preview held for each rung");
	});

	it("previews what the group the link joins gives too", async () => {
		await inviteSheet(tree([note(plan, "Plan")]), {
			groups: [CREW],
			table: {
				[key("viewer")]: [{ thing: plan, ticks: ["read"] }],
				// Crew's Admin row here comes with the link: Write too.
				[key("viewer", "", crew)]: [{ thing: plan, ticks: ["read", "write"] }],
			},
		});
		await pick("[data-things-invite-role]", "viewer");
		await previewed(["Plan: Read"]);
		await choose("group", crew);
		await previewed(["Plan: Read, Write"]);
		assert.deepEqual(asked().at(-1), key("viewer", "", crew), "the preview of the link into Crew");
	});

	it("makes the link as chosen: Admin of one thing for three uses, valid an hour, into a group", async () => {
		await inviteSheet(tree([note(plan, "Plan"), note(other, "Other")]), {
			groups: [CREW],
			table: {
				[key("admin", plan)]: [{ thing: plan, ticks: ["read", "write"] }],
			},
			answers: ({ method }) => (method === "invite" ? { url: "/_p4/invite/#i1.secret", invite: "i1" } : undefined),
		});
		await page!.user.type(await present("[data-things-invite-note]"), "for Kim");
		await pick("[data-things-invite-role]", "admin");
		await choose("target", plan);
		await previewed(["Plan: Read, Write"]);
		assert.ok(document.querySelector("[data-things-invite-admin-many]") === null, "one use: no warning");
		await pick("[data-things-invite-uses]", "count");
		await present("[data-things-invite-admin-many]");
		// Make waits for a number typed.
		await present("[data-things-invite-go][disabled]");
		await page!.user.type(await present("[data-things-invite-count]"), "3");
		await pick("[data-things-invite-valid]", "hour");
		await choose("group", crew);
		await present(`[data-things-invite-group="${crew}"]`);
		await page!.user.click(await present("[data-things-invite-go]:not([disabled])"));
		const url = await present("[data-things-invite-url]");
		assert.equal(document.querySelector("[data-things-invite-for]")?.textContent, "The invite link (for Kim)");
		assert.equal((url as HTMLInputElement).value, new URL("/_p4/invite/#i1.secret", location.origin).href);
		assert.deepEqual(
			page!.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{
					method: "invite",
					params: { workspace: TEAM },
					args: {
						note: "for Kim",
						target: { thing: plan },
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
				answers: ({ method }) => (method === "revokeInvite" ? null : undefined),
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
		// Revoke removing its people (ticked to begin with): Ben, whom nothing else names, leaves the Pi too.
		await page.user.click(await present(`[data-things-link-revoke="${first.invite}"]`));
		await present(`[data-things-revoke="${first.invite}"] [data-things-revoke-people="1"][data-checked]`);
		await present(`[data-things-revoke="${first.invite}"] [data-things-revoke-goes="1"]`);
		await page.user.click(await present(`[data-things-revoke="${first.invite}"] [data-things-confirm-go]`));
		await waitFor(() => assert.equal(page!.log.calls.length, 1, "Revoke asked"));
		// The link and Ben gone as the server would write it: its row, his and the link's sheet go.
		page.behavior.setInvites(TEAM, [second]);
		page.behavior.setPeople(TEAM, [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", null), leoRow]);
		await absent(`[data-things-link="${first.invite}"]`);
		await absent(`[data-things-share-row="${benRow.partyKey}"]`);
		await absent("[data-things-link-sheet]");
		// Revoke leaving its people.
		await linkSheet(second.invite);
		await page.user.click(await present(`[data-things-link-revoke="${second.invite}"]`));
		await page.user.click(await present(`[data-things-revoke="${second.invite}"] [data-things-revoke-people="1"]`));
		await present(`[data-things-revoke-people="1"]:not([data-checked])`);
		await page.user.click(await present(`[data-things-revoke="${second.invite}"] [data-things-confirm-go]`));
		await waitFor(() => assert.equal(page!.log.calls.length, 2, "Revoke asked again"));
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{ method: "revokeInvite", params: { workspace: TEAM }, args: { invite: first.invite, removePeople: true } },
				{
					method: "revokeInvite",
					params: { workspace: TEAM },
					args: { invite: second.invite, removePeople: false },
				},
			],
			"the first revoked with its people, the second without",
		);
		page.behavior.setInvites(TEAM, []);
		await absent("[data-things-links]");
		await absent("[data-things-link-sheet]");
		await present(`[data-things-share-row="${leoRow.partyKey}"]`);
	});

	it("offers a thing from above as a target", async () => {
		await inviteSheet(
			tree([note(plan, "Above")], {
				children: [
					{
						workspace: lab,
						kind: PLACE,
						name: "Lab",
						ticks: ["share"],
						people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", TEAM)],
					},
				],
			}),
			{ w: lab },
		);
		await page!.user.click(await present("[data-things-invite-target]"));
		await present(`[data-things-pick-sheet="target"] [data-things-pick="${plan}"]`);
	});
});

for (const viewport of [DESKTOP, PHONE])
	describe(`the invite sheet's To on stand-ins (${viewport.phone ? "phone" : "desktop"})`, () => {
		// ERNDL-1699: a configuration thing is shared through its place, never invited to.
		it("offers no thing whose kind's face shows no Share", async () => {
			page = await thingsProbe(
				"share",
				{},
				{
					tree: tree([
						note(plan, "Plan"),
						{ thing: tag, kind: TagKind.name, name: "Tag", ticks: ["use"], shares: true },
					]),
					kinds: [NotesKind, TagKind],
					builtIns: NOTES,
					facets: [{ name: "chrome-kinds", facet: chromeKinds }],
					serve: [previews({})],
					viewport,
				},
			);
			await page.user.click(await present("[data-things-share-actions] [data-things-invite-open]"));
			await page.user.click(await present("[data-things-invite-target]"));
			await present(`[data-things-pick-sheet="target"] [data-things-pick="${plan}"]`);
			assert.ok(
				document.querySelector(`[data-things-pick-sheet="target"] [data-things-pick="${tag}"]`) === null,
				"no invite to a configuration thing",
			);
		});
	});
