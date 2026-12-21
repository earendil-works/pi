// Who wins (`role-at.ts`, target §11): the ten rows of target §11's table, ERNDL-1503's extra rows and an elevation's
// (ERNDL-1551: Admin at its place and below, through None and Private, on top of the role row, a group's for its
// members), each `{ rows, elevations?, private?, who, at, expected }` over the tree Pi › P › S1 (Kim a member of groups
// G and H), through the pure rule and through the World (the same table: role rows, elevations, Private flags and
// memberships written to a store, the World's `AccessRules.roleAt` asked); then which row decided and the plugin roles
// that add (none through an elevation).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, type Caller, editor, type Party, participant, type Role, viewer } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { managedByKey, sourceKey } from "../../src/things/contract.ts";
import {
	type CallerParties,
	type RoleRowView,
	roleAt,
	type WalkRows,
	type WalkStep,
} from "../../src/things/role-at.ts";
import { probe } from "./world-probe.ts";

/** A row of a case: place, party, role, plugin roles. */
type Row = readonly [at: string, party: string, role: Role, extras?: readonly string[]];

/** One case of the table. */
type Case = {
	readonly name: string;
	readonly rows: readonly Row[];
	/** Elevations: place and party. */
	readonly elevations?: readonly (readonly [at: string, party: string])[];
	readonly private?: readonly string[];
	readonly who: "Kim" | "agent:S1";
	readonly at: string;
	readonly expected: Role;
};

/** Each place's parent: Pi › P › S1, and Q beside P. */
const PARENT: Readonly<Record<string, string | null>> = { Pi: null, P: "Pi", Q: "Pi", S1: "P" };

/** Kim counts as herself and her groups G and H; S1's agents as themselves. */
const PARTIES: Readonly<Record<Case["who"], CallerParties>> = {
	Kim: { own: "Kim", groups: ["G", "H"] },
	"agent:S1": { own: "agent:S1", groups: [] },
};

const ROLE_AT_CASES: readonly Case[] = [
	// Target §11's table.
	{
		name: "lower one person",
		rows: [
			["P", "G", editor],
			["S1", "Kim", viewer],
		],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{
		name: "remove a group",
		rows: [
			["P", "Kim", editor],
			["S1", "G", "none"],
		],
		who: "Kim",
		at: "S1",
		expected: editor,
	},
	{
		name: "invited, then given a group",
		rows: [
			["Pi", "Kim", viewer],
			["P", "G", admin],
		],
		who: "Kim",
		at: "S1",
		expected: admin,
	},
	{
		name: "a nearer, lower group row",
		rows: [
			["P", "Kim", editor],
			["S1", "G", viewer],
		],
		who: "Kim",
		at: "S1",
		expected: editor,
	},
	{
		name: "two groups, one place",
		rows: [
			["P", "G", editor],
			["P", "H", viewer],
		],
		who: "Kim",
		at: "S1",
		expected: editor,
	},
	{
		name: "a group's None, another group above",
		rows: [
			["P", "G", editor],
			["P", "H", viewer],
			["S1", "G", "none"],
		],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{
		name: "a nearer group below a farther one, no own row",
		rows: [
			["P", "H", editor],
			["S1", "G", viewer],
		],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{
		name: "a person removed, a group below",
		rows: [
			["P", "Kim", "none"],
			["S1", "G", editor],
		],
		who: "Kim",
		at: "S1",
		expected: "none",
	},
	{
		name: "Admin from above passes None and Private",
		rows: [
			["Pi", "Kim", admin],
			["S1", "Kim", "none"],
		],
		private: ["S1"],
		who: "Kim",
		at: "S1",
		expected: admin,
	},
	{
		name: "Private stops rows from above",
		rows: [["P", "Kim", editor]],
		private: ["S1"],
		who: "Kim",
		at: "S1",
		expected: "none",
	},
	// ERNDL-1503's extra rows.
	{ name: "no row: not present", rows: [], who: "Kim", at: "S1", expected: "none" },
	{ name: "a row elsewhere: not present", rows: [["Q", "Kim", editor]], who: "Kim", at: "S1", expected: "none" },
	{ name: "a row holds below", rows: [["Pi", "Kim", participant]], who: "Kim", at: "S1", expected: participant },
	{ name: "a row below doesn't hold above", rows: [["S1", "Kim", editor]], who: "Kim", at: "P", expected: "none" },
	{
		name: "own and a group at one place: own decides",
		rows: [
			["P", "Kim", viewer],
			["P", "G", editor],
		],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{
		name: "a nearer group raises own",
		rows: [
			["P", "Kim", viewer],
			["S1", "G", editor],
		],
		who: "Kim",
		at: "S1",
		expected: editor,
	},
	{
		name: "a group's Admin passes a person's None",
		rows: [
			["P", "G", admin],
			["S1", "Kim", "none"],
		],
		who: "Kim",
		at: "S1",
		expected: admin,
	},
	{
		name: "a person's None, then their own row below",
		rows: [
			["P", "Kim", "none"],
			["S1", "Kim", viewer],
		],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{
		name: "a person's None, a group farther up",
		rows: [
			["Pi", "G", editor],
			["P", "Kim", "none"],
		],
		who: "Kim",
		at: "S1",
		expected: "none",
	},
	{
		name: "a group's None, then its row below",
		rows: [
			["P", "G", "none"],
			["S1", "G", participant],
		],
		who: "Kim",
		at: "S1",
		expected: participant,
	},
	{
		name: "a group's None ends it above too",
		rows: [
			["Pi", "G", editor],
			["S1", "G", "none"],
		],
		who: "Kim",
		at: "S1",
		expected: "none",
	},
	{
		name: "a row at the Private place counts",
		rows: [["S1", "Kim", viewer]],
		private: ["S1"],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{
		name: "Private above: rows below it count",
		rows: [["P", "Kim", editor]],
		private: ["P"],
		who: "Kim",
		at: "S1",
		expected: editor,
	},
	{
		name: "Private above: rows above it stop",
		rows: [["Pi", "G", editor]],
		private: ["P"],
		who: "Kim",
		at: "S1",
		expected: "none",
	},
	{
		name: "a group's Admin passes Private",
		rows: [["Pi", "G", admin]],
		private: ["S1"],
		who: "Kim",
		at: "S1",
		expected: admin,
	},
	{
		name: "own row above Private, a group below it",
		rows: [
			["Pi", "Kim", editor],
			["S1", "G", viewer],
		],
		private: ["S1"],
		who: "Kim",
		at: "S1",
		expected: viewer,
	},
	{ name: "a session's own agents", rows: [["S1", "agent:S1", editor]], who: "agent:S1", at: "S1", expected: editor },
	{ name: "an agent's role elsewhere", rows: [["P", "agent:S1", admin]], who: "agent:S1", at: "S1", expected: admin },
	{
		name: "a group's row doesn't reach an agent",
		rows: [["P", "G", editor]],
		who: "agent:S1",
		at: "S1",
		expected: "none",
	},
	// An elevation (ERNDL-1551).
	{
		name: "an elevation: Admin there",
		rows: [],
		elevations: [["S1", "agent:S1"]],
		who: "agent:S1",
		at: "S1",
		expected: admin,
	},
	{
		name: "an elevation: Admin below",
		rows: [],
		elevations: [["P", "agent:S1"]],
		who: "agent:S1",
		at: "S1",
		expected: admin,
	},
	{
		name: "an elevation elsewhere",
		rows: [],
		elevations: [["Q", "agent:S1"]],
		who: "agent:S1",
		at: "S1",
		expected: "none",
	},
	{
		name: "an elevation passes Private",
		rows: [["S1", "agent:S1", editor]],
		elevations: [["P", "agent:S1"]],
		private: ["S1"],
		who: "agent:S1",
		at: "S1",
		expected: admin,
	},
	{
		name: "an elevation passes None",
		rows: [["S1", "agent:S1", "none"]],
		elevations: [["P", "agent:S1"]],
		who: "agent:S1",
		at: "S1",
		expected: admin,
	},
	{
		name: "an elevation on top of an Editor row",
		rows: [["P", "agent:S1", editor]],
		elevations: [["P", "agent:S1"]],
		who: "agent:S1",
		at: "S1",
		expected: admin,
	},
	{
		name: "an elevation taken back: the Editor row underneath",
		rows: [["P", "agent:S1", editor]],
		who: "agent:S1",
		at: "S1",
		expected: editor,
	},
	{
		name: "a group's elevation",
		rows: [["P", "Kim", viewer]],
		elevations: [["P", "G"]],
		who: "Kim",
		at: "S1",
		expected: admin,
	},
];

/** The walk from `at` up to Pi with `privates` marked. */
function walkOf(at: string, privates: readonly string[] = []): WalkStep[] {
	const walk: WalkStep[] = [];
	for (let place: string | null = at; place !== null; place = PARENT[place]!) {
		walk.push({ at: place, private: privates.includes(place) });
	}
	return walk;
}

/** A step reader over `rows` and `elevations`. */
function readerOf(rows: readonly Row[], elevations: Case["elevations"] = []): WalkRows {
	const byKey = new Map<string, RoleRowView>(
		rows.map(([at, party, role, extras = []]) => [`${at}/${party}`, { role, extras }]),
	);
	const elevated = new Set(elevations.map(([at, party]) => `${at}/${party}`));
	return {
		row: (at, partyKey) => byKey.get(`${at}/${partyKey}`),
		elevated: (at, partyKey) => elevated.has(`${at}/${partyKey}`),
	};
}

describe("who wins, through the pure rule", () => {
	for (const { name, rows, elevations, private: privates, who, at, expected } of ROLE_AT_CASES) {
		it(`${name}: ${expected}`, () => {
			assert.equal(
				roleAt(PARTIES[who], walkOf(at, privates), readerOf(rows, elevations)).role,
				expected,
				`the role for "${name}"`,
			);
		});
	}
});

describe("who wins, through the World", () => {
	/** A case's party, as the store keeps it. */
	const partyOf = (name: string): Party =>
		name === "G" || name === "H"
			? { kind: "group", group: ids.group(name.toLowerCase()) }
			: name === "agent:S1"
				? { kind: "agent", session: ids.session("s1") }
				: { kind: "person", person: ids.person(name.toLowerCase()) };
	const CALLERS: Readonly<Record<Case["who"], Caller>> = {
		Kim: { kind: "person", person: ids.person("kim") },
		"agent:S1": { kind: "agent", session: ids.session("s1") },
	};
	const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
	for (const { name, rows, elevations = [], private: privates = [], who, at, expected } of ROLE_AT_CASES) {
		it(`${name}: ${expected}`, async (t) => {
			const { world, write, put, tables } = await probe(t);
			const place = (id: string) => ids.workspace(id.toLowerCase());
			await write((tx) => {
				for (const [id, parent] of Object.entries(PARENT)) {
					put.line(tx, place(id), parent === null ? undefined : place(parent), { private: privates.includes(id) });
				}
				for (const group of ["g", "h"]) {
					tx.put(tables.groups, {
						group: ids.group(group),
						name: group,
						managedBy: { kind: "people" },
						managedByKey: managedByKey({ kind: "people" }),
					});
					tx.put(tables.groupMembers, {
						group: ids.group(group),
						person: ids.person("kim"),
						source: by,
						sourceKey: sourceKey(by),
						byKey: sourceKey(by),
					});
				}
				for (const [rowAt, party, role, extras = []] of rows)
					put.role(tx, place(rowAt), partyOf(party), role, extras);
				for (const [elevationAt, party] of elevations) put.elevation(tx, place(elevationAt), partyOf(party));
			});
			assert.equal(
				world.rules.roleAt(world.rules.who(CALLERS[who]), place(at)).role,
				expected,
				`the role for "${name}"`,
			);
		});
	}
});

describe("the deciding row and plugin roles", () => {
	it("names the row that decided", () => {
		const rows: Row[] = [
			["P", "G", editor],
			["S1", "Kim", viewer],
		];
		assert.deepEqual(roleAt(PARTIES.Kim, walkOf("S1"), readerOf(rows)).decided, { at: "S1", partyKey: "Kim" });
		const raised: Row[] = [
			["P", "Kim", viewer],
			["S1", "G", editor],
		];
		assert.deepEqual(roleAt(PARTIES.Kim, walkOf("S1"), readerOf(raised)).decided, { at: "S1", partyKey: "G" });
		assert.equal(roleAt(PARTIES.Kim, walkOf("S1"), readerOf([])).decided, null);
	});

	it("gives the deciding row's plugin roles; a nearer group's add to own", () => {
		const own: Row[] = [["P", "Kim", participant, ["acme.forums.moderator"]]];
		assert.deepEqual(roleAt(PARTIES.Kim, walkOf("S1"), readerOf(own)).extras, ["acme.forums.moderator"]);
		const both: Row[] = [
			["P", "Kim", participant, ["acme.forums.moderator"]],
			["S1", "G", viewer, ["acme.forums.helper"]],
		];
		const answer = roleAt(PARTIES.Kim, walkOf("S1"), readerOf(both));
		assert.equal(answer.role, participant);
		assert.deepEqual([...answer.extras].sort(), ["acme.forums.helper", "acme.forums.moderator"]);
	});

	it("names an elevation as the deciding row, with no plugin role of the row beside it", () => {
		const rows: Row[] = [["P", "Kim", participant, ["acme.forums.moderator"]]];
		const answer = roleAt(PARTIES.Kim, walkOf("S1"), readerOf(rows, [["P", "Kim"]]));
		assert.deepEqual([answer.role, answer.extras, answer.decided], [admin, [], { at: "P", partyKey: "Kim" }]);
	});

	it("keeps no plugin role on Admin: Admin has every tick", () => {
		const rows: Row[] = [["P", "Kim", admin, ["acme.forums.moderator"]]];
		assert.deepEqual(roleAt(PARTIES.Kim, walkOf("S1"), readerOf(rows)).extras, []);
	});
});
