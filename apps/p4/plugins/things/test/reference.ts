// The reference model (the differential test's other side): the rules of the roles model (target §8, §11), deliberately
// dumb. It reads the store's whole SQLite file for every question, through a connection of its own, and walks from the
// asked place up to Pi with arrays and filters: no memory, no sharing, no index, no code of the plugin (it makes its own
// key texts and its own rung tables from the kinds' declared reach). The differential test compares the things
// plugin's answers with it. Every kind runs at version 1 there. An archived row (`archivedAt` not 0) is no row of the
// model's: an archived workspace is no workspace until restored (target §8).

import { DatabaseSync } from "node:sqlite";
import { type Contract, type PersonId, type SessionId, ticksOf } from "@earendil-works/p4/v1";

/** A caller as the tests name them. */
export type Caller =
	| { readonly kind: "person"; readonly person: PersonId }
	| { readonly kind: "agent"; readonly session: SessionId };

/**
 * What a caller gets for one thing: its kind, version, ticks (sorted), depth and name, or nothing; on a workspace's own
 * thing also the workspaces above it the caller is present in, and what they may make there.
 */
export type Answer =
	| {
			readonly kind: string;
			readonly version: number;
			readonly ticks: string[];
			readonly depth: number;
			readonly name: string;
			readonly implements: string;
			readonly above?: string[];
			readonly makes?: string[];
	  }
	| undefined;

/** The rungs, lowest first. */
const RUNGS = ["viewer", "participant", "editor", "admin"] as const;

/** A rung's rank (`none` below every rung). */
function rank(role: string): number {
	return RUNGS.indexOf(role as (typeof RUNGS)[number]);
}

/** Whom a tick is for. */
type For = "people" | "agents" | "all";

/** A party kind's reach of a tick: the lowest rung that has it, and the plugin roles that add it. */
type PartyReach = { readonly rung: string; readonly roles: readonly string[] };

/**
 * The kinds as `makes` reads them, written out by the test (no code of the plugin): each kind's (thing kind's or
 * workspace kind's) make (the rung per party kind and whom it is for; none: only its plugin makes one), whether it gives
 * agents a tick, whether it overrides or is one per place, and a workspace kind's `leaf`.
 */
export type MakeKinds = readonly {
	readonly name: string;
	readonly make?: { readonly people: string; readonly agents: string; readonly for: For };
	readonly agents: boolean;
	readonly override?: boolean;
	readonly onePerPlace?: boolean;
	readonly workspace?: { readonly leaf: boolean };
}[];

/**
 * Each kind's ticks as the reference reads them: whom each is for and its reach per party kind, what each gives, how
 * things of the kind reaching one place combine, the interface it implements, and its version.
 */
export type KindTicks = ReadonlyMap<
	string,
	{
		readonly ticks: ReadonlyMap<string, For>;
		readonly reach: ReadonlyMap<string, { readonly people: PartyReach; readonly agents: PartyReach }>;
		readonly override: boolean;
		readonly implements?: string;
		/** The ticks each tick gives directly (Chord's ticks giving ticks). */
		readonly gives: ReadonlyMap<string, readonly string[]>;
		/** Its contract's version: what an answer is read at. */
		readonly version: number;
	}
>;

/** The reference's data of `kinds` (each kind's ticks with whom they are for and their reach, and whether it overrides). */
export function kindTicksOf(
	kinds: readonly {
		readonly name: string;
		readonly info: {
			readonly for: Readonly<Record<string, For>>;
			readonly atLeast: Readonly<Record<string, { readonly people: PartyReach; readonly agents: PartyReach }>>;
			readonly override: boolean;
			readonly contract: Contract;
		};
	}[],
): KindTicks {
	return new Map(
		kinds.map(({ name, info }) => {
			const ticks = new Map(Object.entries(info.for));
			const gives = new Map(
				ticksOf(info.contract).map((tick) => [tick.name, tick.gives.filter((given) => ticks.has(given))] as const),
			);
			const reach = new Map(Object.entries(info.atLeast));
			return [name, { ticks, reach, override: info.override, gives, version: info.contract.version }];
		}),
	);
}

/** The ticks of a kind's thing `role` gives a party of `audience` (`extras` its plugin roles), with what they give. */
export function ticksFor(
	kinds: KindTicks,
	kind: string,
	role: string,
	audience: "people" | "agents",
	extras: readonly string[],
): string[] {
	const of = kinds.get(kind);
	if (of === undefined || role === "none") return [];
	const has = new Set<string>();
	for (const [tick, forWhom] of of.ticks) {
		if (forWhom !== "all" && forWhom !== audience) continue;
		const reach = of.reach.get(tick)![audience];
		if (rank(role) >= rank(reach.rung) || reach.roles.some((name) => extras.includes(name))) has.add(tick);
	}
	// Chord's closure: a tick given brings every tick it gives, directly or through another.
	let grown = true;
	while (grown) {
		grown = false;
		for (const tick of [...has]) {
			for (const given of of.gives.get(tick) ?? []) {
				if (!has.has(given)) {
					has.add(given);
					grown = true;
				}
			}
		}
	}
	return [...has].sort();
}

/** Every row of every table the rules read. */
export type Everything = {
	readonly workspaces: {
		id: string;
		kind: string;
		name: string;
		parent: string;
		showsThings: boolean;
		private: boolean;
	}[];
	readonly things: { thing: string; kind: string; name: string }[];
	readonly places: { workspace: string; thing: string; kind: string }[];
	readonly roles: { at: string; party: string; role: string; extras: string[] }[];
	readonly switches: { workspace: string; thing: string; shown: boolean }[];
	readonly memberships: { group: string; person: string }[];
	readonly persons: { id: string; owner: boolean }[];
};

type Json = Record<string, unknown>;

/** A party's text, as the tests compare them. */
function keyOf(party: Json): string {
	switch (party.kind) {
		case "person":
			return `person/${party.person}`;
		case "group":
			return `group/${party.group}`;
		default:
			return `agent/${party.session}`;
	}
}

/** Reads every live row of every table of the store in `path` (its tables' owner object `owner`). */
export function readEverything(path: string, owner = "p4.things.store"): Everything {
	const db = new DatabaseSync(path, { readOnly: true });
	const all = (table: string) => db.prepare(`SELECT * FROM "${owner}:p4.things.${table}"`).all();
	const live = (table: string) =>
		db.prepare(`SELECT * FROM "${owner}:p4.things.${table}" WHERE "archivedAt" = 0`).all();
	const parsed = (value: unknown) => JSON.parse(String(value)) as Json;
	const everything: Everything = {
		workspaces: live("workspaces").map((r) => ({
			id: String(r.workspace),
			kind: String(r.kind),
			name: String(r.name),
			parent: String(r.parent),
			showsThings: r.showsThings === 1,
			private: r.private === 1,
		})),
		things: live("things").map((r) => ({ thing: String(r.thing), kind: String(r.kind), name: String(r.name) })),
		places: live("places").map((r) => ({
			workspace: String(r.workspace),
			thing: String(r.thing),
			kind: String(r.kind),
		})),
		roles: live("roles").map((r) => ({
			at: String(r.at),
			party: keyOf(parsed(r.party)),
			role: String(r.role),
			extras: JSON.parse(String(r.extras)) as string[],
		})),
		switches: live("switches").map((r) => {
			const item = parsed(r.item);
			return { workspace: String(r.workspace), thing: String(item.thing), shown: r.shown === 1 };
		}),
		memberships: all("group-members").map((r) => ({ group: String(r.group), person: String(r.person) })),
		persons: all("persons").map((r) => ({ id: String(r.person), owner: r.owner === 1 })),
	};
	db.close();
	return everything;
}

/** What `caller` gets for every thing in `workspace` (nothing omitted), by thing. */
export function answersFrom(
	all: Everything,
	kinds: KindTicks,
	makeKinds: MakeKinds,
	workspace: string,
	caller: Caller,
): Record<string, NonNullable<Answer>> {
	const answers: Record<string, NonNullable<Answer>> = {};
	for (const { thing } of all.things) {
		const answer = answerFrom(all, kinds, workspace, thing, caller);
		if (answer !== undefined) answers[thing] = answer;
	}
	const own = ownFrom(all, kinds, makeKinds, workspace, caller);
	if (own !== undefined) answers[workspace] = own;
	return answers;
}

/** The way from `workspace` up to the root, `workspace` first; none when a workspace on it does not exist. */
function wayUp(all: Everything, workspace: string): Everything["workspaces"] | undefined {
	const way: Everything["workspaces"] = [];
	for (let at: string = workspace; at !== ""; ) {
		const here = all.workspaces.find((w) => w.id === at);
		if (here === undefined) return undefined;
		way.push(here);
		at = here.parent;
	}
	return way;
}

/** One step of a walk: a place or a thing, and whether rows from above stop there. */
type Step = { readonly at: string; readonly private: boolean };

/** A role and its plugin roles. */
type Held = { readonly role: string; readonly extras: readonly string[] };

const NONE: Held = { role: "none", extras: [] };

/** The caller's own party and their groups' (every group they are in). */
function partiesOf(all: Everything, caller: Caller): { own: string; groups: string[] } {
	if (caller.kind === "agent") return { own: `agent/${caller.session}`, groups: [] };
	return {
		own: `person/${caller.person}`,
		groups: all.memberships.filter((m) => m.person === caller.person).map((m) => `group/${m.group}`),
	};
}

/**
 * Who wins (target §11), read literally: an Admin row of the caller's anywhere on the walk; else, up to the first
 * Private place, their own nearest row (None: none) unless a group's nearest row strictly nearer and higher raises it
 * (each group's nearest row; a group's None ends that group); the plugin roles of the deciding rows add up.
 */
function roleOn(all: Everything, caller: Caller, walk: readonly Step[]): Held {
	const { own, groups } = partiesOf(all, caller);
	const row = (at: string, party: string) => all.roles.find((r) => r.at === at && r.party === party);
	for (const step of walk)
		if ([own, ...groups].some((party) => row(step.at, party)?.role === "admin"))
			return {
				role: "admin",
				extras: [],
			};
	const stop = walk.findIndex((step) => step.private);
	const counted = stop === -1 ? walk : walk.slice(0, stop + 1);
	const ownAt = counted.findIndex((step) => row(step.at, own) !== undefined);
	const ownRow = ownAt === -1 ? undefined : row(counted[ownAt]!.at, own)!;
	if (ownRow?.role === "none") return NONE;
	const nearer = ownAt === -1 ? counted : counted.slice(0, ownAt);
	const found = groups.flatMap((group) => {
		const at = nearer.findIndex((step) => row(step.at, group) !== undefined);
		if (at === -1) return [];
		const r = row(nearer[at]!.at, group)!;
		return r.role === "none" ? [] : [{ at, role: r.role, extras: r.extras }];
	});
	const nearest = Math.min(...found.map((f) => f.at));
	const there = found.filter((f) => f.at === nearest);
	const group =
		there.length === 0
			? undefined
			: {
					role: there.reduce((best, f) => (rank(f.role) > rank(best) ? f.role : best), "none"),
					extras: [...new Set(there.flatMap((f) => f.extras))],
				};
	if (group === undefined) return ownRow === undefined ? NONE : { role: ownRow.role, extras: ownRow.extras };
	if (ownRow === undefined) return group;
	const extras = [...new Set([...ownRow.extras, ...group.extras])];
	return { role: rank(group.role) > rank(ownRow.role) ? group.role : ownRow.role, extras };
}

/** The walk from `workspace` up to Pi; none for a workspace that doesn't exist. */
function walkOf(all: Everything, workspace: string): Step[] | undefined {
	return wayUp(all, workspace)?.map((w) => ({ at: w.id, private: w.private }));
}

/** The caller's role at `workspace` (none where it doesn't exist). */
function roleAtPlace(all: Everything, caller: Caller, workspace: string): Held {
	const walk = walkOf(all, workspace);
	return walk === undefined ? NONE : roleOn(all, caller, walk);
}

/**
 * Where `thing` lives and whether it comes down to `workspace`: its place on `workspace`'s way, and not hidden at a
 * place below it on the way (a switch there, else that place's `showsThings`).
 */
function placeOf(all: Everything, workspace: string, thing: string): { at: string; kind: string } | undefined {
	const way = wayUp(all, workspace);
	const link = all.places.find((l) => l.thing === thing);
	if (way === undefined || link === undefined) return undefined;
	const index = way.findIndex((w) => w.id === link.workspace);
	if (index === -1) return undefined;
	for (const below of way.slice(0, index)) {
		const shown = all.switches.find((s) => s.workspace === below.id && s.thing === thing)?.shown;
		if (!(shown ?? below.showsThings)) return undefined;
	}
	return { at: link.workspace, kind: link.kind };
}

/**
 * The rules for one thing (target §11, "A thing from above"): opened at its place L, the caller's role there with the
 * thing's own rows as the first step; opened through X below L, None where the thing's own rows hold a None of the
 * caller's parties and nothing passes it on L's side, or where the caller has no role at X, else the higher of
 * Participant capped role at X and the role on L's side (plugin roles from the thing's side only). An answer only
 * with at least one tick (decision 146).
 */
export function answerFrom(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	thing: string,
	caller: Caller,
): Answer {
	const place = placeOf(all, workspace, thing);
	if (place === undefined) return undefined;
	const home = roleOn(all, caller, [{ at: thing, private: false }, ...walkOf(all, place.at)!]);
	let held = home;
	if (place.at !== workspace) {
		const there = roleAtPlace(all, caller, workspace);
		const { own, groups } = partiesOf(all, caller);
		const noneOnThing = all.roles.some(
			(r) => r.at === thing && r.role === "none" && [own, ...groups].includes(r.party),
		);
		if ((noneOnThing && home.role === "none") || there.role === "none") held = NONE;
		else {
			const capped = rank(there.role) > rank("participant") ? "participant" : there.role;
			held = { role: rank(home.role) > rank(capped) ? home.role : capped, extras: home.extras };
		}
	}
	const ticks = ticksFor(kinds, place.kind, held.role, caller.kind === "person" ? "people" : "agents", held.extras);
	if (ticks.length === 0) return undefined;
	const way = wayUp(all, workspace)!;
	return {
		kind: place.kind,
		version: kinds.get(place.kind)?.version ?? 1,
		ticks,
		depth: way.findIndex((w) => w.id === place.at),
		name: all.things.find((t) => t.thing === thing)?.name ?? "",
		implements: kinds.get(place.kind)?.implements ?? "",
	};
}

/** The workspace contract's internal ticks: granted by the admission, never by rung. */
const INTERNAL = ["present", "make"];

/**
 * The rules on workspace `workspace`'s own thing: anyone with a role there is present (`present`), with the workspace
 * ticks their rung gives, `make` while they may make something; the workspaces above it they are present in; what they
 * may make there.
 */
export function ownFrom(
	all: Everything,
	kinds: KindTicks,
	makeKinds: MakeKinds,
	workspace: string,
	caller: Caller,
): Answer {
	const way = wayUp(all, workspace);
	if (way === undefined) return undefined;
	const held = roleAtPlace(all, caller, workspace);
	if (held.role === "none") return undefined;
	const audience = caller.kind === "person" ? "people" : "agents";
	const kind = "p4.things.workspace";
	const here = way[0]!.kind;
	const makes = makesFrom(all, makeKinds, workspace, here, held.role, audience);
	const ticks = ticksFor(kinds, kind, held.role, audience, held.extras).filter((tick) => !INTERNAL.includes(tick));
	ticks.push("present");
	if (makes.length > 0) ticks.push("make");
	ticks.sort();
	const above = way
		.slice(1)
		.filter((w) => roleAtPlace(all, caller, w.id).role !== "none")
		.map((w) => w.id);
	return {
		kind,
		version: kinds.get(kind)?.version ?? 1,
		ticks,
		depth: 0,
		name: way[0]!.name,
		implements: "",
		above,
		makes,
	};
}

/**
 * What a caller of `audience` with `role` may make in `workspace` of workspace kind `here`: each kind whose make their
 * rung reaches and covers them (an agent only kinds that give agents a tick), a workspace kind only where `here` holds
 * workspaces, an `override` kind only where none of it lives; the kinds' names, sorted.
 */
function makesFrom(
	all: Everything,
	makeKinds: MakeKinds,
	workspace: string,
	here: string,
	role: string,
	audience: "people" | "agents",
): string[] {
	const holds = makeKinds.find((k) => k.name === here)?.workspace?.leaf === false;
	return [...makeKinds]
		.sort((a, b) => (a.name < b.name ? -1 : 1))
		.filter(({ make }) => make !== undefined && (make.for === "all" || make.for === audience))
		.filter(({ make }) => rank(role) >= rank(make![audience]))
		.filter((kind) => audience === "people" || kind.agents)
		.filter((kind) => kind.workspace === undefined || holds)
		.filter(
			(kind) =>
				!(
					(kind.override === true || kind.onePerPlace === true) &&
					all.places.some((l) => l.workspace === workspace && l.kind === kind.name)
				),
		)
		.map((kind) => kind.name);
}
