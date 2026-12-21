// Rungs and plugin roles (`rungs.ts`, target §11): the rungs in order, a tick's `atLeast` in its normal form (per party
// kind, the lowest rung, Admin's when it names none, and its plugin roles), a make's rung per party kind, an entry that
// is no rung refused, and the plugin role a plugin declares (`plugin().role`, its name `<plugin>.<short>`, kebab
// case).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, editor, participant, plugin, RUNGS, type Rung, reaches, viewer } from "@earendil-works/pi-roam/v1";
import {
	type AtLeast,
	mergedRoles,
	type PartyReach,
	partyRungsOf,
	type Reach,
	reachOf,
	rolesOf,
} from "../../src/things/rungs.ts";

const forums = plugin("acme.forums");
const label = { namespace: "acme.forums", key: "roleModerator", params: [] };
const Moderator = forums.role("moderator", { label });
const Helper = forums.role("helper", { label });

describe("the rungs", () => {
	it("are Viewer < Participant < Editor < Admin, each reaching itself and those below", () => {
		assert.deepEqual(RUNGS, [viewer, participant, editor, admin]);
		const reached = RUNGS.map((rung) => RUNGS.filter((of) => reaches(rung, of)));
		assert.deepEqual(reached, [
			["viewer"],
			["viewer", "participant"],
			["viewer", "participant", "editor"],
			["viewer", "participant", "editor", "admin"],
		]);
	});
});

describe("a tick's reach (`reachOf`)", () => {
	const one = (rung: Rung, roles: readonly string[] = []): PartyReach => ({ rung, roles: [...roles] });
	const both = (reach: PartyReach): Reach => ({ people: reach, agents: reach });
	const CASES: readonly { readonly atLeast: AtLeast | undefined; readonly reach: Reach }[] = [
		{ atLeast: undefined, reach: both(one(admin)) },
		{ atLeast: viewer, reach: both(one(viewer)) },
		{ atLeast: [editor, participant], reach: both(one(participant)) },
		{ atLeast: [admin, Moderator], reach: both(one(admin, ["acme.forums.moderator"])) },
		{ atLeast: [Moderator], reach: both(one(admin, ["acme.forums.moderator"])) },
		{
			atLeast: [participant, Moderator, Helper],
			reach: both(one(participant, ["acme.forums.moderator", "acme.forums.helper"])),
		},
		{ atLeast: [], reach: both(one(admin)) },
		// One each: a tick that changes what agents may do puts them higher.
		{ atLeast: { people: editor, agents: admin }, reach: { people: one(editor), agents: one(admin) } },
		{
			atLeast: { people: [participant, Moderator], agents: viewer },
			reach: { people: one(participant, ["acme.forums.moderator"]), agents: one(viewer) },
		},
	];
	for (const { atLeast, reach } of CASES) {
		it(`${JSON.stringify(atLeast)} is ${reach.people.rung} for people, ${reach.agents.rung} for agents`, () => {
			assert.deepEqual(reachOf(atLeast, "test.kind.ticks.t"), reach);
		});
	}

	it("refuses an entry that is no rung", () => {
		assert.throws(
			() => reachOf("owner" as AtLeast, "test.kind.ticks.t"),
			/test\.kind\.ticks\.t: atLeast names "owner", no rung/,
		);
		assert.throws(() => reachOf([viewer, "none"] as unknown as AtLeast, "w"), /atLeast names "none", no rung/);
		assert.throws(
			() => reachOf({ people: editor, agents: "root" } as unknown as AtLeast, "w"),
			/w\.agents: atLeast names "root", no rung/,
		);
	});
});

describe("a make's rungs (`partyRungsOf`)", () => {
	it("is one rung for both, or one each", () => {
		assert.deepEqual(partyRungsOf(editor, "k.make"), { people: editor, agents: editor });
		assert.deepEqual(partyRungsOf({ people: editor, agents: admin }, "k.make"), { people: editor, agents: admin });
	});

	it("refuses a value that is no rung", () => {
		assert.throws(() => partyRungsOf("none" as Rung, "k.make"), /k\.make: atLeast names "none", no rung/);
		assert.throws(
			() => partyRungsOf({ people: [editor] as unknown as Rung, agents: admin }, "k.make"),
			/k\.make\.people: atLeast names \["editor"\], no rung/,
		);
	});
});

describe("a plugin role", () => {
	it("is named `<plugin>.<short>` with its label", () => {
		assert.deepEqual(Moderator, { kind: "plugin-role", name: "acme.forums.moderator", label });
	});

	it("refuses a short name that isn't kebab case", () => {
		assert.throws(() => forums.role("site_mod", { label }), /"site_mod" is no short name/);
	});
});

// ERNDL-1503 step 3 (Opus S1): plugin roles' labels go with the kind's data (`KindView.roles`), never into a reach.
describe("the plugin roles a kind names (`rolesOf`, `mergedRoles`)", () => {
	it("collects each role its ticks name once, with its label, for people and agents alike", () => {
		const both = rolesOf([[admin, Moderator], { people: viewer, agents: [Helper] }, undefined, [Moderator]]);
		assert.deepEqual(
			both.map(({ name }) => name),
			["acme.forums.moderator", "acme.forums.helper"],
			"each role once",
		);
		assert.deepEqual(both[0]?.label, label);
		assert.deepEqual(
			reachOf([admin, Moderator], "t").people.roles,
			["acme.forums.moderator"],
			"a reach names roles only",
		);
	});

	it("merges a later version's roles over an earlier one's, by name", () => {
		const later = { name: "acme.forums.moderator", label: { namespace: "acme.forums", key: "mod2", params: [] } };
		assert.deepEqual(mergedRoles(rolesOf([[Moderator]]), [later]), [later]);
		const kept = rolesOf([[Moderator]]);
		assert.equal(mergedRoles(kept, []), kept);
	});
});
