// The pure rules of what a workspace has and what a role gives (`rules.ts`; target §8, §11): `accessHere` (from above
// what is shown here, by its switch else the place's default, `showsThings`; one of an override kind hidden makes the
// place quiet for its kind, but one shown by its own switch; a locked kind's seed coming down through every hide and
// quiet place; then the things living here; a gone place has nothing), `ticksOfRole` (a role's ticks from a kind's
// rung table per audience, plugin roles adding theirs; none for `none`) and `ticksThrough` (through a place below the
// thing's own: the capped role's ticks and the here ticks of the role at that place; nothing for a party taken out).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { itemKey } from "../../src/things/contract.ts";
import { NO_ROLE, type RoleAnswer } from "../../src/things/role-at.ts";
import {
	accessHere,
	GONE,
	type ThingHere,
	ticksOfRole,
	ticksThrough,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "../../src/things/rules.ts";
import { rungTableOf } from "../../src/things/rung-table.ts";
import type { Reach } from "../../src/things/rungs.ts";

const P = ids.workspace("p");
const S = ids.workspace("s");
const NOTE = ids.kind("test.note");
const DEFAULTS = ids.kind("test.defaults");
const TOOLS = ids.kind("test.tools");

/** Which kinds override: Defaults and tools (a nearer one replaces those above), the note adds up. */
const KINDS = {
	overrides: (kind: ReturnType<typeof ids.kind>) => kind === DEFAULTS || kind === TOOLS,
	lockedSeed: () => undefined,
	placeAtLeast: () => undefined,
};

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
		const here = accessHere(ABOVE, entries(true), KINDS);
		assert.equal(here.things, ABOVE.things);
		assert.equal(here.own, S);
	});

	it("shows from above by the switch, else the default: a quiet place has nothing from above, override kinds' too", () => {
		assert.deepEqual(listed(accessHere(ABOVE, entries(false), KINDS)), []);
		assert.deepEqual(
			listed(accessHere(ABOVE, entries(false, { d: true }), KINDS)),
			["d@p"],
			"shown again by its switch",
		);
		assert.deepEqual(listed(accessHere(ABOVE, entries(true, { n: false }), KINDS)), ["d@p"], "hidden by its switch");
	});

	// Mario, 2026-12-08: an override kind's one from above hidden here means none of the kind applies here, no fallback.
	it("hides every one of an override kind from above where one of it is hidden, but one shown by its own switch", () => {
		const above: WorkspaceAccess = {
			things: new Map<ReturnType<typeof ids.thing>, ThingHere>([
				...ABOVE.things,
				[ids.thing("pd"), { kind: DEFAULTS, at: ids.workspace("pi") }],
				[ids.thing("n2"), { kind: NOTE, at: ids.workspace("pi") }],
				[ids.thing("t"), { kind: TOOLS, at: P }],
			]),
			own: P,
		};
		assert.deepEqual(
			listed(accessHere(above, entries(true, { d: false }), KINDS)),
			["n2@pi", "n@p", "t@p"],
			"no fallback",
		);
		assert.deepEqual(
			listed(accessHere(above, entries(true, { pd: false }), KINDS)),
			["n2@pi", "n@p", "t@p"],
			"nor nearer",
		);
		assert.deepEqual(
			listed(accessHere(above, entries(true, { d: false, pd: true }), KINDS)),
			["n2@pi", "n@p", "pd@pi", "t@p"],
			"one shown by its own switch applies",
		);
		assert.deepEqual(
			listed(accessHere(above, entries(true, { n: false, pd: true }), KINDS)),
			["d@p", "n2@pi", "pd@pi", "t@p"],
			"a shown one quiets nothing",
		);
		assert.deepEqual(
			listed(accessHere(above, entries(true, { n: false }), KINDS)),
			["d@p", "n2@pi", "pd@pi", "t@p"],
			"an additive kind: only the one hidden",
		);
		assert.deepEqual(
			listed(accessHere(above, entries(true, { d: false }, { own: DEFAULTS }), KINDS)),
			["n2@pi", "n@p", "own@s", "t@p"],
			"the one here still applies",
		);
		assert.deepEqual(
			listed(accessHere(above, entries(true, { gone: false }), KINDS)),
			["d@p", "n2@pi", "n@p", "pd@pi", "t@p"],
			"a switch naming nothing from above quiets nothing",
		);
	});

	it("adds what lives here, at its place here", () => {
		assert.deepEqual(listed(accessHere(ABOVE, entries(false, {}, { own: DEFAULTS }), KINDS)), ["own@s"]);
		assert.deepEqual(listed(accessHere(ABOVE, entries(true, {}, { own: NOTE }), KINDS)), ["d@p", "n@p", "own@s"]);
	});

	it("lets a locked kind's seeded thing down through a quiet place and its own hide, its hide quieting nothing", () => {
		// Defaults locked: Pi's (`d`) is its seed.
		const locked = {
			...KINDS,
			lockedSeed: (kind: ReturnType<typeof ids.kind>) => (kind === DEFAULTS ? ids.thing("d") : undefined),
		};
		assert.deepEqual(
			listed(accessHere(ABOVE, entries(false), locked)),
			["d@p"],
			"the locked seed comes down where the place is quiet",
		);
		const guarded = {
			...KINDS,
			placeAtLeast: (kind: ReturnType<typeof ids.kind>) =>
				kind === DEFAULTS ? ({ people: "admin", agents: "admin" } as const) : undefined,
		};
		assert.deepEqual(
			listed(accessHere(ABOVE, entries(false), guarded)),
			[],
			"a quiet place hides a placeAtLeast kind as any",
		);
		assert.deepEqual(
			listed(accessHere(ABOVE, entries(false, { d: true }), guarded)),
			["d@p"],
			"its own switch shows it",
		);
		const above: WorkspaceAccess = {
			things: new Map<ReturnType<typeof ids.thing>, ThingHere>([
				...ABOVE.things,
				[ids.thing("t"), { kind: TOOLS, at: P }],
			]),
			own: P,
		};
		assert.deepEqual(
			listed(accessHere(above, entries(true, { d: false }), locked)),
			["d@p", "n@p", "t@p"],
			"its hide ignored",
		);
		assert.deepEqual(
			listed(accessHere(ABOVE, entries(true, { d: false }), KINDS)),
			["n@p"],
			"unlocked: hidden again",
		);
	});

	it("gives a place below a gone one nothing", () => {
		assert.equal(accessHere(GONE, entries(true, {}, { own: NOTE }), KINDS), GONE);
	});
});

describe("ticksOfRole", () => {
	const reach = (people: "viewer" | "participant" | "editor" | "admin", agents = people): Reach => ({
		people: { rung: people, roles: [] },
		agents: { rung: agents, roles: [] },
	});
	const table = rungTableOf(
		[
			{ name: "read", for: "all", atLeast: reach("viewer"), here: false, gives: [] },
			{ name: "write", for: "all", atLeast: reach("participant"), here: false, gives: ["read"] },
			{ name: "configure", for: "all", atLeast: reach("editor", "admin"), here: false, gives: ["read"] },
			{
				name: "moderate",
				for: "people",
				atLeast: { people: { rung: "admin", roles: ["acme.mod"] }, agents: { rung: "admin", roles: ["acme.mod"] } },
				here: false,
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

describe("ticksThrough", () => {
	const reach = (rung: "viewer" | "participant" | "editor" | "admin"): Reach => ({
		people: { rung, roles: [] },
		agents: { rung, roles: [] },
	});
	// A machine's shape: Read at Viewer, Use (Editor, read at the place opened through) giving Read, Work for agents.
	const table = rungTableOf(
		[
			{ name: "read", for: "people", atLeast: reach("viewer"), here: false, gives: [] },
			{ name: "use", for: "people", atLeast: reach("editor"), here: true, gives: ["read"] },
			{ name: "work", for: "agents", atLeast: reach("viewer"), here: false, gives: [] },
		],
		"test.machine",
	);
	const role = (rung: RoleAnswer["role"]): RoleAnswer => ({ role: rung, extras: [], decided: null });

	it("adds the here ticks of the role at the place to the capped role's ticks", () => {
		// A project's Editor: Participant on the thing from above (capped), Editor at the project: Use there.
		assert.deepEqual(ticksThrough(table, role("participant"), role("editor"), "people"), ["read", "use"]);
		// Admin at Pi: Admin on the thing, whatever the place.
		assert.deepEqual(ticksThrough(table, role("admin"), role("admin"), "people"), ["read", "use"]);
	});

	it("gives a place's Participant or Viewer only the capped role's ticks", () => {
		assert.deepEqual(ticksThrough(table, role("participant"), role("participant"), "people"), ["read"]);
		assert.deepEqual(ticksThrough(table, role("viewer"), role("viewer"), "people"), ["read"]);
	});

	it("gives a here tick only to the audience it is for", () => {
		assert.deepEqual(ticksThrough(table, role("participant"), role("editor"), "agents"), ["work"]);
	});

	it("gives nothing to a party taken out of the thing, whatever its role at the place", () => {
		assert.deepEqual(ticksThrough(table, NO_ROLE, role("editor"), "people"), []);
	});

	it("answers the capped role's own list when the here ticks add nothing", () => {
		const capped = ticksOfRole(table, role("admin"), "people");
		assert.deepEqual(ticksThrough(table, role("admin"), role("editor"), "people"), capped);
	});
});
