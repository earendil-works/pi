// This Pi's All people, All groups and All invite links (`pi-overviews.tsx`, `person-manage.tsx`, target §10, §20 "This Pi") on
// page stand-ins (`things-stand-ins.tsx`: the things probe's `settings` at Pi and `person`) at the desktop's width, for
// an owner: everyone with their roles and sign-ins; a person's sheet ending their sign-ins and removing them from the
// Pi, each through its question and its call, Back closing the stack of sheets; another owner's sheet without either, their
// roles words that remove nothing; a link's Revoke naming who leaves the Pi with it; a person's page with an owner's
// acts. Every person's sign-ins (`PeopleSignIns`) are the case's. In a browser (`pi-overviews.test.ts`): the phone's
// runs of these on the real store and the sign-in plugin (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type LinkRow,
	ordered,
	type PersonId,
	type PersonRoleRow,
} from "@earendil-works/pi-roam/v1";
import { PeopleSignIns, PersonSignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type StandIn,
	type StandInLink,
	type StandInPiPerson,
	type StandInPlace,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { shareRow } from "./share-stand-ins.ts";
import { ANNA, PI, PLACE, thingsProbe } from "./things-stand-ins.tsx";

const family = ids.workspace("family");
const kim = ids.person("kim");
const leo = ids.person("leo");
const ozzy = ids.person("ozzy");
const mia = ids.person("mia");
const ann = ids.person("ann");

/** Every person's sign-ins in their order: by person. */
const SignInsOrder = ordered(PersonSignIns, { key: ["person"] });

/** A Viewer row at Family. */
const atFamily = (): PersonRoleRow => ({
	at: family,
	workspace: family,
	place: "Family",
	thing: null,
	role: "viewer",
	extras: [],
});

/** A person of the Pi as All people lists them, with their role rows (`roles`), an owner's at Pi. */
function piPerson(person: PersonId, name: string, roles: readonly PersonRoleRow[], owner = false): StandInPiPerson {
	return {
		person,
		name,
		owner,
		machineOwner: false,
		firstRole: roles[0] ?? null,
		roleCount: roles.length,
		roles,
	};
}

/** Anna, an owner, Admin at Pi. */
const ANNA_ROW = piPerson(
	ANNA,
	"Anna",
	[{ at: PI, workspace: PI, place: "Root", thing: null, role: "admin", extras: [] }],
	true,
);

/** Pi > Family (the reader Anna with Share at both), Family's people `people` and its open links `invites`. */
function tree(people: StandInPlace["people"] = [], invites: StandInPlace["invites"] = []): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [
			{
				workspace: family,
				kind: PLACE,
				name: "Family",
				ticks: ["share"],
				people: [shareRow({ kind: "person", person: ANNA }, "Anna", "admin", PI), ...people],
				invites,
			},
		],
	};
}

/**
 * Every person's sign-ins (`PeopleSignIns`) as `rows` (set live through `signIns`), its `endSignIns` recorded and
 * answered.
 */
function signInsOf(rows: readonly PersonSignIns[]) {
	const signIns = standInRows("sign-ins", SignInsOrder, rows);
	const standIn: StandIn = {
		serve: (host, calls) => {
			signIns.serve(host);
			host.serve(
				PeopleSignIns,
				(_params, _principal, _admitted, self) => ({
					people: signIns.list(self, "people").value,
					endSignIns: async (args) => {
						calls.record({ contract: PeopleSignIns.name, params: {}, method: "endSignIns", args });
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
	return { signIns, standIn };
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

/** The calls the page made so far, each its method and arguments. */
const called = () => page!.log.calls.map(({ method, args }) => ({ method, args }));

describe("This Pi's people, groups and links on stand-ins (desktop)", () => {
	it("shows each group's manager and member count and links to its home", async () => {
		const kids = ids.group("kids");
		const crew = ids.group("crew");
		page = await thingsProbe(
			"settings",
			{},
			{
				w: PI,
				as: { person: ANNA, name: "Anna", owner: true },
				tree: tree(),
				groups: [
					{
						info: { group: kids, name: "Kids", managedBy: { kind: "workspace", workspace: family } },
						members: [{ person: kim, name: "Kim", source: { kind: "manual" }, removable: true }],
					},
					{ info: { group: crew, name: "Crew", managedBy: { kind: "people" } }, members: [] },
				],
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-all-groups-open]"));
		const local = await present(`[data-things-all-group="${kids}"]`);
		assert.match(local.textContent ?? "", /Managed by Family.*1 member/);
		assert.ok(local.getAttribute("href")?.includes(`/w/${family}/g/${kids}`));
		const global = await present(`[data-things-all-group="${crew}"]`);
		assert.match(global.textContent ?? "", /Managed by the owners.*0 members/);
		assert.ok(global.getAttribute("href")?.includes(`/w/${PI}/g/${crew}`));
		page.behavior.setGroups([]);
		await absent("[data-things-all-group]");
		assert.match(document.body.textContent ?? "", /No groups yet\. Create a group in Share\./);
		page.back();
		await absent("[data-things-all-groups]");
	});

	it("lists everyone; a person's sheet ends their sign-ins and removes them from the Pi", async () => {
		const { signIns, standIn } = signInsOf([{ person: kim, count: 2, lastUsedAt: Date.now() as EpochMs }]);
		const people = [
			ANNA_ROW,
			piPerson(kim, "Kim", [atFamily()]),
			piPerson(leo, "Leo", [atFamily()]),
			piPerson(ozzy, "Ozzy", [atFamily()], true),
		];
		page = await thingsProbe(
			"settings",
			{},
			{
				w: PI,
				as: { person: ANNA, name: "Anna", owner: true },
				tree: tree(),
				people,
				serve: [standIn],
				answers: ({ method }) => (method === "removePerson" ? null : undefined),
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-all-people-open]"));
		await waitFor(() =>
			assert.match(
				document.querySelector(`[data-things-all-person="${kim}"]`)?.textContent ?? "",
				/2 sign-ins/,
				"Kim's sign-ins counted",
			),
		);
		await page.user.click(await present(`[data-things-all-person="${kim}"]`));
		const activity = await present('[data-things-person-sign-ins="2"]');
		assert.match(activity.textContent ?? "", /Last used/);
		assert.equal(document.body.textContent?.match(/Last used/g)?.length, 1, "activity appears once");
		const end = await present(`[data-things-person-sheet="${kim}"] [data-things-person-end="${kim}"]`);
		assert.equal(end.dataset.tone, "danger");
		await page.user.click(end);
		await page.user.click(await present(`[data-things-end-sign-ins="${kim}"] [data-things-confirm-go]`));
		await absent("[data-things-end-sign-ins]");
		assert.deepEqual(called(), [{ method: "endSignIns", args: { person: kim } }], "Kim's sign-ins ended");
		signIns.set([]);
		await present('[data-things-person-sign-ins="0"]');
		// Back closes the stack of sheets (one history entry): All people opens again.
		page.back();
		await absent("[data-things-person-sheet]");
		await page.user.click(await present("[data-things-all-people-open]"));
		await page.user.click(await present(`[data-things-all-person="${leo}"]`));
		await page.user.click(await present(`[data-things-person-sheet="${leo}"] [data-things-person-remove="${leo}"]`));
		await page.user.click(await present(`[data-things-remove-person="${leo}"] [data-things-confirm-go]`));
		await absent("[data-things-remove-person]");
		assert.deepEqual(called().at(-1), { method: "removePerson", args: { person: leo } }, "Leo removed from the Pi");
		page.behavior.setPiPeople(people.filter(({ person }) => person !== leo));
		await absent(`[data-things-all-person="${leo}"]`);
		await absent("[data-things-person-sheet]");
		// Another owner: no removal from the Pi (Remove as owner first), nor of any role of theirs: their rows are words,
		// holding no place's Share.
		await page.user.click(await present(`[data-things-all-person="${ozzy}"]`));
		const ownerRole = await present(`[data-things-person-sheet="${ozzy}"] [data-things-person-role="${family}/"]`);
		await present(`[data-things-person-sheet="${ozzy}"] [data-things-person-owner="remove"]`);
		assert.ok(document.querySelector("[data-things-person-remove]") === null, "an owner is not removed");
		assert.equal(ownerRole.tagName, "DIV", "an owner's roles remove nothing");
	});

	it("puts Global first, then each place's links in expiry order, and keeps the empty state live", async () => {
		const invite = (note: string, expiresAt: EpochMs): StandInLink => ({
			// The stand-in accepts literal invite ids, distinct from their display names.
			invite: `id-${note}` as LinkRow["invite"],
			note,
			role: "participant",
			target: null,
			uses: "unlimited",
			used: 0,
			group: null,
			expiresAt,
			by: { kind: "person", person: ANNA, name: "Anna" },
			people: [],
		});
		const soon = ids.epochMs(Date.now() + 86_400_000);
		const later = ids.epochMs(soon + 86_400_000);
		page = await thingsProbe(
			"settings",
			{},
			{
				w: PI,
				as: { person: ANNA, name: "Anna", owner: true },
				tree: { ...tree([], [invite("A", later), invite("B", soon)]), invites: [invite("C", later)] },
				people: [ANNA_ROW],
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-all-links-open]"));
		await present(`[data-things-all-links-place="${PI}"]`);
		assert.deepEqual(
			Array.from(
				document.querySelectorAll("[data-things-all-links-place] [data-things-link-note]"),
				(row) => row.textContent,
			),
			["C", "B", "A"],
		);
		page.behavior.setInvites(PI, []);
		page.behavior.setInvites(family, []);
		await absent("[data-things-all-links-place]");
		assert.match(document.body.textContent ?? "", /No open invite links\. Create one in Share\./);
	});

	it("Revoke names who leaves the Pi with the link", async () => {
		const link: StandInLink = {
			invite: "i1" as LinkRow["invite"],
			note: "for the cousins",
			role: "participant",
			target: null,
			uses: "unlimited",
			used: 2,
			group: null,
			expiresAt: (Date.now() + 7 * 24 * 60 * 60 * 1000) as LinkRow["expiresAt"],
			by: { kind: "person", person: ANNA, name: "Anna" },
			people: [
				{ person: mia, name: "Mia", opens: true, goes: true },
				{ person: ann, name: "Ann", opens: true, goes: false },
			],
		};
		page = await thingsProbe(
			"settings",
			{},
			{
				w: PI,
				as: { person: ANNA, name: "Anna", owner: true },
				tree: tree([], [link]),
				people: [ANNA_ROW],
				viewport: DESKTOP,
			},
		);
		await page.user.click(await present("[data-things-all-links-open]"));
		await page.user.click(await present(`[data-things-all-links-place="${family}"] [data-things-link="i1"]`));
		await page.user.click(await present('[data-things-link-revoke="i1"]'));
		const goes = await present("[data-things-revoke-goes]");
		assert.equal(goes.dataset.thingsRevokeGoes, "1", "Mia alone leaves the Pi");
		assert.match(goes.textContent ?? "", /Mia/);
	});

	it("shows an owner the person's roles and acts on their page", async () => {
		page = await thingsProbe(
			"person",
			{ p: kim },
			{
				w: family,
				as: { person: ANNA, name: "Anna", owner: true },
				tree: tree([shareRow({ kind: "person", person: kim }, "Kim", "viewer", null)]),
				people: [ANNA_ROW, piPerson(kim, "Kim", [atFamily()])],
				serve: [signInsOf([]).standIn],
				viewport: DESKTOP,
			},
		);
		await present(`[data-things-person-acts="${kim}"] [data-things-person-remove]`);
		await present(`[data-things-person-role="${family}/"]`);
	});
});
