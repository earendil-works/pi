// A person's page (`person-view.tsx`, the view `pi.things.person`) on page stand-ins (`things-stand-ins.tsx`: the
// things probe's `person`, located by its row in Team's Share): an owner's page opens for a member, marked Owner and
// where the row comes from, without the owner's details; an owner's own page says Owner once, in the header, beside
// their details; a person with a role from above is named from there, with no "no access" mark; and the details'
// `Person` hold names the person's groups, so its first answer carries them and the page sends no follow of its own.
// In a browser (`person-view.test.ts`): the page for each page person, Rename and its focus, a rename while the hold
// is on its way, and what the World's rules decide (a member through a group, a guest) (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiPersonRow,
	partyKey,
	type ShareRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInGroup, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { ANNA, PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const ozzy = ids.person("ozzy");
const leo = ids.person("leo");
const kids = ids.group("kids");

/** A person of the Pi as All people lists them. */
function piPerson(person: PersonId, name: string, owner = false): PiPersonRow {
	return { person, name, owner, machineOwner: false, firstRole: null, roleCount: 0 };
}

/** Person `person`'s row in Team's Share: Admin, set at `from` (`null`: in Team), an owner's when `owner`. */
function shared(person: PersonId, name: string, from: WorkspaceId | null, owner = false): ShareRow {
	return {
		partyKey: partyKey({ kind: "person", person }),
		party: { kind: "person", person },
		name,
		unnamed: false,
		role: "admin",
		extras: [],
		from,
		by: { kind: "system", as: owner ? "owner" : "maker" },
		set: "admin",
		rowHere: from === null,
		opens: true,
		extrasHere: [],
		owner,
		elevation: null,
	};
}

/** Kids, managed by the owners, with Anna in it. */
const KIDS: StandInGroup = {
	info: { group: kids, name: "Kids", managedBy: { kind: "people" } },
	members: [{ person: ANNA, name: "Anna", source: { kind: "manual" }, removable: true }],
};

/** Pi > Team, its Share: Anna (an owner's row from Pi when `owner`), Leo from Pi, Ozzy the owner from Pi. */
function tree(owner: boolean): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		children: [
			{
				workspace: TEAM,
				kind: PLACE,
				name: "Team",
				people: [
					owner ? shared(ANNA, "Anna", PI, true) : shared(ANNA, "Anna", null),
					shared(leo, "Leo", PI),
					shared(ozzy, "Ozzy", PI, true),
				],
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

/** Person `p`'s page for Anna, an owner when `owner`. */
function opened(p: PersonId, owner = false): Promise<PageStandIns> {
	return thingsProbe(
		"person",
		{ p },
		{
			as: { person: ANNA, name: "Anna", owner },
			tree: tree(owner),
			people: [piPerson(ANNA, "Anna", owner), piPerson(leo, "Leo"), piPerson(ozzy, "Ozzy", true)],
			groups: [KIDS],
		},
	);
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("a person's page on stand-ins", () => {
	// ERNDL-1476: the details' hold names the person's groups, so its first answer carries them.
	it("holds Person naming their groups: no follow of its own", async () => {
		page = await opened(ANNA);
		await present(`[data-things-person-details="${ANNA}"] [data-things-person-groups]`);
		const persons = page.frames.holds().filter(({ contract }) => contract === "pi.things.person");
		assert.equal(persons.length, 1, "one hold of the person");
		const follows = page.frames.sent().filter((frame) => frame.kind === "follow" && frame.id === persons[0]!.id);
		assert.deepEqual(follows, [], "no follow of the person's groups after their first answer");
	});

	it("opens an owner's page for a member, marked Owner, without their details", async () => {
		page = await opened(ozzy);
		await present(`[data-things-person="${ozzy}"] [data-things-person-mark="owner"]`);
		await present(`[data-things-person="${ozzy}"] [data-things-from="above"]`);
		assert.ok(document.querySelector("[data-things-person-details]") === null, "no details");
	});

	it("marks an owner's own page Owner once: in the header, not in their details", async () => {
		page = await opened(ANNA, true);
		await present(`[data-things-person="${ANNA}"] [data-things-person-mark="owner"]`);
		await present(`[data-things-person-details="${ANNA}"] [data-things-person-groups]`);
		const owners = [...document.querySelectorAll("[data-things-person] *")].filter(
			(each) => each.children.length === 0 && each.textContent === "Owner",
		);
		assert.equal(owners.length, 1, "Owner once");
	});

	it("names a person with a role from above where it comes from", async () => {
		page = await opened(leo);
		await present(`[data-things-person="${leo}"] [data-things-from="above"]`);
		assert.ok(!/no access|not let in/i.test(document.body.textContent ?? ""), 'no "no access" mark');
	});
});
