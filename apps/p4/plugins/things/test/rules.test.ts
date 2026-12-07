// The pure rules of what a workspace has and what a role gives (`rules.ts`; target §8, §11): `accessHere` (from above
// what is shown here, by its switch else the place's default, `showsThings`; then the things living here; a gone place
// has nothing), and `ticksOfRole` (a role's ticks from a kind's rung table per audience, plugin roles adding theirs;
// none for `none`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { itemKey } from "../contract.ts";
import { NO_ROLE, type RoleAnswer } from "../role-at.ts";
import {
	accessHere,
	GONE,
	type ThingHere,
	ticksOfRole,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "../rules.ts";
import { rungTableOf } from "../rung-table.ts";
import type { Reach } from "../rungs.ts";

/** A plugin role as a reach names it. */
const MOD = { name: "acme.mod", label: { namespace: "acme", key: "roleMod", params: [] } };

const P = ids.workspace("p");
const S = ids.workspace("s");
const NOTE = ids.kind("test.note");
const DEFAULTS = ids.kind("test.defaults");

/** What P has: a note and Defaults living there. */
const ABOVE: WorkspaceAccess = {
	things: new Map<ReturnType<typeof ids.thing>, ThingHere>([
		[ids.thing("n"), { kind: NOTE, at: P }],
		[ids.thing("d"), { kind: DEFAULTS, at: P }],
	]),
	own: P,
};

/** S's entries: its default, its switches (shown or not, by thing), the things living there. */
function entries(
	showsThings: boolean,
	switches: Readonly<Record<string, boolean>> = {},
	living: Readonly<Record<string, ReturnType<typeof ids.kind>>> = {},
): WorkspaceEntries {
	return {
		workspace: S,
		kind: ids.kind("test.session"),
		parent: P,
		showsThings,
		things: new Map(Object.entries(living).map(([thing, kind]) => [ids.thing(thing), kind])),
		switches: new Map(
			Object.entries(switches).map(([thing, shown]) => [itemKey({ kind: "thing", thing: ids.thing(thing) }), shown]),
		),
	};
}

/** The things `access` has, each `thing@place`, sorted. */
const listed = (access: WorkspaceAccess) => [...access.things].map(([thing, { at }]) => `${thing}@${at}`).sort();

describe("accessHere", () => {
	it("shares what comes down when nothing here changes it (no copy)", () => {
		const here = accessHere(ABOVE, entries(true));
		assert.equal(here.things, ABOVE.things);
		assert.equal(here.own, S);
	});

	it("shows from above by the switch, else the default: a quiet place has nothing from above, override kinds' too", () => {
		assert.deepEqual(listed(accessHere(ABOVE, entries(false))), []);
		assert.deepEqual(listed(accessHere(ABOVE, entries(false, { d: true }))), ["d@p"], "shown again by its switch");
		assert.deepEqual(listed(accessHere(ABOVE, entries(true, { n: false }))), ["d@p"], "hidden by its switch");
	});

	it("adds what lives here, at its place here", () => {
		assert.deepEqual(listed(accessHere(ABOVE, entries(false, {}, { own: DEFAULTS }))), ["own@s"]);
		assert.deepEqual(listed(accessHere(ABOVE, entries(true, {}, { own: NOTE }))), ["d@p", "n@p", "own@s"]);
	});

	it("gives a place below a gone one nothing", () => {
		assert.equal(accessHere(GONE, entries(true, {}, { own: NOTE })), GONE);
	});
});

describe("ticksOfRole", () => {
	const reach = (people: "viewer" | "participant" | "editor" | "admin", agents = people): Reach => ({
		people: { rung: people, roles: [] },
		agents: { rung: agents, roles: [] },
	});
	const table = rungTableOf(
		[
			{ name: "read", for: "all", atLeast: reach("viewer"), gives: [] },
			{ name: "write", for: "all", atLeast: reach("participant"), gives: ["read"] },
			{ name: "configure", for: "all", atLeast: reach("editor", "admin"), gives: ["read"] },
			{
				name: "moderate",
				for: "people",
				atLeast: { people: { rung: "admin", roles: [MOD] }, agents: { rung: "admin", roles: [MOD] } },
				gives: [],
			},
		],
		"test.kind",
	);
	const role = (rung: RoleAnswer["role"], extras: readonly string[] = []): RoleAnswer => ({
		role: rung,
		extras,
		decided: null,
	});

	it("gives each rung its ticks per audience, sorted; none nothing", () => {
		assert.deepEqual(ticksOfRole(table, role("viewer"), "people"), ["read"]);
		assert.deepEqual(ticksOfRole(table, role("participant"), "agents"), ["read", "write"]);
		assert.deepEqual(ticksOfRole(table, role("editor"), "people"), ["configure", "read", "write"]);
		assert.deepEqual(ticksOfRole(table, role("editor"), "agents"), ["read", "write"], "agents configure at Admin");
		assert.deepEqual(ticksOfRole(table, NO_ROLE, "people"), []);
	});

	it("adds a plugin role's ticks to the rung's", () => {
		assert.deepEqual(ticksOfRole(table, role("participant", ["acme.mod"]), "people"), ["moderate", "read", "write"]);
		assert.deepEqual(ticksOfRole(table, role("participant", ["acme.mod"]), "agents"), ["read", "write"]);
	});
});
