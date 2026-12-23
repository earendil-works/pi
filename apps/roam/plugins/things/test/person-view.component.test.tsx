// A person's page (`person-view.tsx`, the view `pi.things.person`) in a page (`things-page.tsx`: the
// things probe's `person`, located by its row in Team's Share): an owner's page opens for a member, marked Owner and
// where the row comes from, without the owner's details; an owner's own page says Owner once, in the header, beside
// their details; a person with a role from above is named from there, with no "no access" mark; and the details'
// `Person` hold names the person's groups, so its first answer carries them and the page sends no follow of its own.
// The whole app's page (`person-view.test.ts`): the page for each page person, Rename and its focus, a rename while the
// hold is on its way, a member through a group and a guest (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { absent, present, thingsPage } from "./things-page.tsx";

/**
 * A person's page seen from Team by Anna, an Admin there and in the group Kids, or by an owner in Kids: the reader's own,
 * that of Leo, an Admin of Pi, or that of Ozzy, an owner.
 */
const opened = (as: "admin" | "owner", whose: "own" | "leo" | "ozzy") =>
	thingsPage({ as }, async ({ pi, person, things, someone, role }) => {
		const leo = await someone("Leo");
		await role(pi, "admin", { person: leo });
		const ozzy = await someone("Ozzy");
		await things.setOwner({ person: ozzy, owner: true });
		const kids = await things.makeGroup({ name: "Kids", managedBy: { kind: "people" } });
		await things.addToGroup({ group: kids, person, source: { kind: "manual" } });
		const p: PersonId = { own: person, leo, ozzy }[whose];
		return { probe: "person", params: { p }, p };
	});

describe("a person's page", () => {
	// ERNDL-1476: the details' hold names the person's groups, so its first answer carries them.
	it("holds Person naming their groups: no follow of its own", async () => {
		const { page, p } = await opened("admin", "own");
		await present(`[data-things-person-details="${p}"] [data-things-person-groups]`);
		const persons = page.frames.holds().filter(({ contract }) => contract === "pi.things.person");
		assert.equal(persons.length, 1, "one hold of the person");
		const follows = page.frames.sent().filter((frame) => frame.kind === "follow" && frame.id === persons[0]!.id);
		assert.deepEqual(follows, [], "no follow of the person's groups after their first answer");
	});

	it("opens an owner's page for a member, marked Owner, without their details", async () => {
		const { p } = await opened("admin", "ozzy");
		await present(`[data-things-person="${p}"] [data-things-person-mark="owner"]`);
		await present(`[data-things-person="${p}"] [data-things-from="above"]`);
		assert.ok(absent("[data-things-person-details]"), "no details");
	});

	it("marks an owner's own page Owner once: in the header, not in their details", async () => {
		const { p } = await opened("owner", "own");
		await present(`[data-things-person="${p}"] [data-things-person-mark="owner"]`);
		await present(`[data-things-person-details="${p}"] [data-things-person-groups]`);
		const owners = [...document.querySelectorAll("[data-things-person] *")].filter(
			(each) => each.children.length === 0 && each.textContent === "Owner",
		);
		assert.equal(owners.length, 1, "Owner once");
	});

	it("names a person with a role from above where it comes from", async () => {
		const { p } = await opened("admin", "leo");
		await present(`[data-things-person="${p}"] [data-things-from="above"]`);
		assert.ok(!/no access|not let in/i.test(document.body.textContent ?? ""), 'no "no access" mark');
	});
});
