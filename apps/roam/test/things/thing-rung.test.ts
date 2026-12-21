// A thing from above (`thing-rung.ts`, target §11, rule (c)): thing N living at P (Pi › P › S), opened through P or
// through S, for Kim (a member of group G), each case `{ rows, private?, through, expected }`: rows below a thing's
// place give at most Participant on it, nothing comes through a place without presence there, a row on the thing
// counts on the side of its place, and a None the thing's own rows decide takes the party out from every side (an
// Admin row from above still passes it).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, editor, participant, type Role, viewer } from "@earendil-works/pi-roam/v1";
import {
	type CallerParties,
	type RoleRowView,
	roleAt,
	type WalkRows,
	type WalkStep,
} from "../../src/things/role-at.ts";
import { homeWalkOf, thingRole, thingSideOf } from "../../src/things/thing-rung.ts";

/** A row of a case: place or thing, party, role, plugin roles. */
type Row = readonly [at: string, party: string, role: Role, extras?: readonly string[]];

/** One case: the rows, the Private places, where N is opened through, the expected role. */
type Case = {
	readonly name: string;
	readonly rows: readonly Row[];
	readonly private?: readonly string[];
	readonly through: "P" | "S";
	readonly expected: Role;
};

const KIM: CallerParties = { own: "Kim", groups: ["G"] };

const CASES: readonly Case[] = [
	{ name: "opened at its place: roleAt(P)", rows: [["P", "Kim", editor]], through: "P", expected: editor },
	{
		name: "opened at its place, a row only below: none",
		rows: [["S", "Kim", editor]],
		through: "P",
		expected: "none",
	},
	{ name: "S-only Editor: Participant", rows: [["S", "Kim", editor]], through: "S", expected: participant },
	{ name: "S-only Admin: Participant", rows: [["S", "Kim", admin]], through: "S", expected: participant },
	{ name: "S-only Participant: Participant", rows: [["S", "Kim", participant]], through: "S", expected: participant },
	{ name: "S-only Viewer: Viewer", rows: [["S", "Kim", viewer]], through: "S", expected: viewer },
	{ name: "P Editor: Editor through S", rows: [["P", "Kim", editor]], through: "S", expected: editor },
	{ name: "a group's Editor at P: Editor through S", rows: [["P", "G", editor]], through: "S", expected: editor },
	{
		name: "P Viewer, S Editor: Participant",
		rows: [
			["P", "Kim", viewer],
			["S", "Kim", editor],
		],
		through: "S",
		expected: participant,
	},
	{
		name: "P Editor, S lowered to Viewer: Editor (P's side)",
		rows: [
			["P", "Kim", editor],
			["S", "Kim", viewer],
		],
		through: "S",
		expected: editor,
	},
	{ name: "S Private, P Editor: none", rows: [["P", "Kim", editor]], private: ["S"], through: "S", expected: "none" },
	{
		name: "a None at S, P Editor: none",
		rows: [
			["P", "Kim", editor],
			["S", "Kim", "none"],
		],
		through: "S",
		expected: "none",
	},
	{
		name: "Admin from above passes Private: Admin",
		rows: [["Pi", "Kim", admin]],
		private: ["S"],
		through: "S",
		expected: admin,
	},
	{
		name: "a row on the thing: its rung through S",
		rows: [
			["N", "Kim", editor],
			["S", "Kim", viewer],
		],
		through: "S",
		expected: editor,
	},
	{
		name: "a row on the thing lowers at its place",
		rows: [
			["P", "Kim", editor],
			["N", "Kim", viewer],
		],
		through: "P",
		expected: viewer,
	},
	{ name: "a row on the thing only, at its place", rows: [["N", "Kim", viewer]], through: "P", expected: viewer },
	{
		name: "a row on the thing only, through S without presence: none",
		rows: [["N", "Kim", editor]],
		through: "S",
		expected: "none",
	},
	{
		name: "a None on the thing: none at its place",
		rows: [
			["P", "Kim", editor],
			["N", "Kim", "none"],
		],
		through: "P",
		expected: "none",
	},
	{
		name: "Kim's None on the thing, S Editor: none through S too",
		rows: [
			["N", "Kim", "none"],
			["S", "Kim", editor],
		],
		through: "S",
		expected: "none",
	},
	{
		name: "Kim's None on the thing, P Editor: none through S too",
		rows: [
			["P", "Kim", editor],
			["N", "Kim", "none"],
		],
		through: "S",
		expected: "none",
	},
	{
		name: "a group's None on the thing, Kim present below by it: none at its place and through S",
		rows: [
			["P", "G", editor],
			["N", "G", "none"],
		],
		through: "S",
		expected: "none",
	},
	{
		name: "a group's None on the thing, Kim's own row at P: her own row decides (Editor)",
		rows: [
			["P", "Kim", editor],
			["N", "G", "none"],
		],
		through: "S",
		expected: editor,
	},
	{
		name: "Kim's None on the thing, an Admin row from above: Admin",
		rows: [
			["Pi", "Kim", admin],
			["N", "Kim", "none"],
		],
		through: "S",
		expected: admin,
	},
];

/** Each place's parent: Pi › P › S. */
const PARENT: Readonly<Record<string, string | null>> = { Pi: null, P: "Pi", S: "P" };

/** The walk from `at` up to Pi with `privates` marked. */
function walkOf(at: string, privates: readonly string[] = []): WalkStep[] {
	const walk: WalkStep[] = [];
	for (let place: string | null = at; place !== null; place = PARENT[place]!) {
		walk.push({ at: place, private: privates.includes(place) });
	}
	return walk;
}

/** A row reader over `rows`. */
function readerOf(rows: readonly Row[]): WalkRows {
	const byKey = new Map<string, RoleRowView>(
		rows.map(([at, party, role, extras = []]) => [`${at}/${party}`, { role, extras }]),
	);
	return { row: (at, partyKey) => byKey.get(`${at}/${partyKey}`), elevated: () => false };
}

/** Kim's role on N, opened through `through`. */
function roleOnN(rows: readonly Row[], through: "P" | "S", privates?: readonly string[]) {
	const read = readerOf(rows);
	const home = roleAt(KIM, homeWalkOf("N", walkOf("P", privates)), read);
	const side = thingSideOf(
		home,
		[KIM.own, ...KIM.groups].flatMap((party) => read.row("N", party) ?? []),
	);
	if (through === "P") return thingRole(side, { kind: "home" });
	return thingRole(side, { kind: "below", through: roleAt(KIM, walkOf("S", privates), read) });
}

describe("a thing from above (rule (c))", () => {
	for (const { name, rows, private: privates, through, expected } of CASES) {
		it(`${name}`, () => {
			assert.equal(roleOnN(rows, through, privates).role, expected);
		});
	}
});

describe("plugin roles through a place below", () => {
	it("come from the thing's side only", () => {
		const rows: Row[] = [
			["P", "Kim", viewer, ["acme.forums.helper"]],
			["S", "Kim", editor, ["acme.forums.moderator"]],
		];
		const answer = roleOnN(rows, "S");
		assert.equal(answer.role, participant);
		assert.deepEqual(answer.extras, ["acme.forums.helper"]);
	});
});
