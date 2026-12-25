// The reference model (the differential test's other side): the rules of the roles model (target §8, §11), deliberately
// dumb. It reads the store's whole SQLite file for every question, through a connection of its own, and walks from the
// asked place up to Pi with arrays and filters: no memory, no sharing, no index, no code of the plugin (it makes its own
// key texts and its own rung tables from the kinds' declared reach). The differential test compares the things
// plugin's answers with it. Every kind runs at version 1 there. An archived row (`archivedAt` not 0) is no row of the
// model's: an archived workspace is no workspace until restored (target §8). A kind's lock (target §8 "Locked kinds"),
// as the test reads it off the installed policy and hands it with the kinds (`lockedKinds`): its seeded thing comes down
// everywhere, through every hide and quiet place, and hidden it quiets nothing; while the lock is being applied or held
// closed the seed gives nobody an answer, in force its withheld ticks are given to nobody; every other thing of the kind
// gives nobody an answer, and nobody may make one.

import { DatabaseSync } from "node:sqlite";
import { type Contract, type PersonId, type SessionId, ticksOf } from "@earendil-works/pi-roam/v1";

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
 * agents a tick, whether it overrides (one per place), and a workspace kind's `leaf`.
 */
export type MakeKinds = readonly {
	readonly name: string;
	readonly make?: { readonly people: string; readonly agents: string; readonly for: For };
	readonly agents: boolean;
	readonly override?: boolean;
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
		/** Its lock, when one is requested (`lockedKinds`). */
		readonly lock?: KindLock;
	}
>;

/**
 * A kind's lock as the reference takes it: the seeded thing it binds (`""`: none yet), whether it is gated (being
 * applied or held closed) or in force, and the ticks it withholds in force.
 */
export type KindLock = {
	readonly seed: string;
	readonly state: "gated" | "inForce";
	readonly withholds: readonly string[];
};

/** `kinds` with the locks `locks` (by kind). */
export function lockedKinds(kinds: KindTicks, locks: ReadonlyMap<string, KindLock>): KindTicks {
	if (locks.size === 0) return kinds;
	return new Map([...kinds].map(([name, of]) => [name, locks.has(name) ? { ...of, lock: locks.get(name)! } : of]));
}

/** Whether `thing` of kind `kind` is the seed a lock on its kind binds (it comes down everywhere). */
function lockedSeed(kinds: KindTicks, kind: string, thing: string): boolean {
	const lock = kinds.get(kind)?.lock;
	return lock !== undefined && lock.seed === thing;
}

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
	// In force, a lock's withheld ticks are given to nobody (the registration keeps every other tick from giving them).
	const withheld = of.lock?.state === "inForce" ? of.lock.withholds : [];
	const has = new Set<string>();
	for (const [tick, forWhom] of of.ticks) {
		if (forWhom !== "all" && forWhom !== audience) continue;
		if (withheld.includes(tick)) continue;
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
	readonly things: { thing: string; kind: string; name: string; fixed: boolean }[];
	readonly places: { workspace: string; thing: string; kind: string }[];
	readonly roles: { at: string; party: string; role: string; extras: string[] }[];
	/** The live elevations: each an Admin row at its place beside the party's role row there. */
	readonly elevations: { at: string; party: string }[];
	readonly switches: { workspace: string; thing: string; shown: boolean }[];
	readonly memberships: { group: string; person: string }[];
	readonly persons: { id: string; owner: boolean; name: string }[];
	readonly groups: { id: string; name: string }[];
	readonly invites: {
		invite: string;
		workspace: string;
		target: string;
		expiresAt: number;
		uses: number | "unlimited";
		used: number;
		/** Whether anyone it brought is still here: a role row, a membership or a person says it came from the link. */
		brought: boolean;
	}[];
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
export function readEverything(path: string, owner = "pi.things.store"): Everything {
	const db = new DatabaseSync(path, { readOnly: true });
	const all = (table: string) => db.prepare(`SELECT * FROM "${owner}:pi.things.${table}"`).all();
	const live = (table: string) =>
		db.prepare(`SELECT * FROM "${owner}:pi.things.${table}" WHERE "archivedAt" = 0`).all();
	const parsed = (value: unknown) => JSON.parse(String(value)) as Json;
	const sources = [
		...live("roles").map((r) => r.source),
		...all("group-members").map((r) => r.source),
		...all("persons").map((r) => r.madeBy),
	].map(parsed);
	const everything: Everything = {
		workspaces: live("workspaces").map((r) => ({
			id: String(r.workspace),
			kind: String(r.kind),
			name: String(r.name),
			parent: String(r.parent),
			showsThings: r.showsThings === 1,
			private: r.private === 1,
		})),
		things: live("things").map((r) => ({
			thing: String(r.thing),
			kind: String(r.kind),
			name: String(r.name),
			fixed: r.fixed === 1,
		})),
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
		elevations: live("elevations").map((r) => ({ at: String(r.at), party: keyOf(parsed(r.party)) })),
		switches: live("switches").map((r) => {
			const item = parsed(r.item);
			return { workspace: String(r.workspace), thing: String(item.thing), shown: r.shown === 1 };
		}),
		memberships: all("group-members").map((r) => ({ group: String(r.group), person: String(r.person) })),
		persons: all("persons").map((r) => ({ id: String(r.person), owner: r.owner === 1, name: String(r.name) })),
		groups: all("groups").map((r) => ({ id: String(r.group), name: String(r.name) })),
		invites: all("invites").map((r) => ({
			invite: String(r.invite),
			workspace: String(r.workspace),
			target: String(r.target),
			expiresAt: Number(r.expiresAt),
			uses: JSON.parse(String(r.uses)) as number | "unlimited",
			used: Number(r.used),
			brought: sources.some((source) => source.kind === "invite" && source.invite === r.invite),
		})),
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
	// All things in this question are asked on the same path for the same parties. Filter the rows once,
	// walking the file's arrays from scratch again for the next question.
	const way = wayUp(all, workspace);
	if (way === undefined) return answers;
	const parties = partiesOf(all, caller);
	const onPath = (row: { workspace: string }) => way.some((w) => w.id === row.workspace);
	const forCaller = {
		...all,
		workspaces: way,
		places: all.places.filter(onPath),
		switches: all.switches.filter(onPath),
		roles: all.roles.filter((row) => row.party === parties.own || parties.groups.includes(row.party)),
		elevations: all.elevations.filter((row) => row.party === parties.own || parties.groups.includes(row.party)),
	};
	for (const { thing } of all.things) {
		const answer = answerFrom(forCaller, kinds, workspace, thing, caller);
		if (answer !== undefined) answers[thing] = answer;
	}
	const own = ownFrom(forCaller, kinds, makeKinds, workspace, caller);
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
 * Who wins (target §11), read literally: an Admin row or an elevation of the caller's anywhere on the walk; else, up to the first
 * Private place, their own nearest row (None: none) unless a group's nearest row strictly nearer and higher raises it
 * (each group's nearest row; a group's None ends that group); the plugin roles of the deciding rows add up.
 */
function roleOn(all: Everything, caller: Caller, walk: readonly Step[]): Held {
	return roleOfParties(all, partiesOf(all, caller), walk);
}

/** `roleOn` for parties `own` and `groups` (a party alone: no groups). */
function roleOfParties(
	all: Everything,
	{ own, groups }: { own: string; groups: string[] },
	walk: readonly Step[],
): Held {
	const row = (at: string, party: string) => all.roles.find((r) => r.at === at && r.party === party);
	const elevated = (at: string, party: string) => all.elevations.some((e) => e.at === at && e.party === party);
	for (const step of walk)
		if ([own, ...groups].some((party) => row(step.at, party)?.role === "admin" || elevated(step.at, party)))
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
 * place below it on the way (a switch there, else that place's `showsThings`, and for an `override` kind not quiet
 * there: no switch there hiding one of its kind that comes down to that place's parent).
 */
function placeOf(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	thing: string,
): { at: string; kind: string } | undefined {
	const way = wayUp(all, workspace);
	const link = all.places.find((l) => l.thing === thing);
	if (way === undefined || link === undefined) return undefined;
	const index = way.findIndex((w) => w.id === link.workspace);
	if (index === -1) return undefined;
	// A locked kind's seed comes down through every hide and quiet place.
	if (lockedSeed(kinds, link.kind, thing)) return { at: link.workspace, kind: link.kind };
	const override = kinds.get(link.kind)?.override === true;
	for (const [i, below] of way.slice(0, index).entries()) {
		const shown = all.switches.find((s) => s.workspace === below.id && s.thing === thing)?.shown;
		const quiet =
			override &&
			all.switches.some(
				(s) =>
					s.workspace === below.id &&
					!s.shown &&
					all.places.find((l) => l.thing === s.thing)?.kind === link.kind &&
					!lockedSeed(kinds, link.kind, s.thing) &&
					placeOf(all, kinds, way[i + 1]!.id, s.thing) !== undefined,
			);
		if (!(shown ?? (below.showsThings && !quiet))) return undefined;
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
	const place = placeOf(all, kinds, workspace, thing);
	if (place === undefined) return undefined;
	// A locked kind: only its seed answers, and only once the lock is in force.
	const lock = kinds.get(place.kind)?.lock;
	if (lock !== undefined && (lock.seed !== thing || lock.state === "gated")) return undefined;
	const held = thingHeld(all, partiesOf(all, caller), workspace, thing, place.at);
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

/**
 * What `parties` hold on `thing` living at `at`, opened at `workspace` (at or below it): at its place, their role with
 * the thing's own rows as the first step; through a place below, None where the thing's own rows hold a None of theirs
 * and nothing passes it on its place's side, or where they have no role there, else the higher of the role there
 * capped at Participant and the place's side (plugin roles from the place's side only).
 */
function thingHeld(
	all: Everything,
	parties: { own: string; groups: string[] },
	workspace: string,
	thing: string,
	at: string,
): Held {
	const home = roleOfParties(all, parties, [{ at: thing, private: false }, ...walkOf(all, at)!]);
	if (at === workspace) return home;
	const there = roleOfParties(all, parties, walkOf(all, workspace)!);
	const noneOnThing = all.roles.some(
		(r) => r.at === thing && r.role === "none" && [parties.own, ...parties.groups].includes(r.party),
	);
	if ((noneOnThing && home.role === "none") || there.role === "none") return NONE;
	const capped = rank(there.role) > rank("participant") ? "participant" : there.role;
	return { role: rank(home.role) > rank(capped) ? home.role : capped, extras: home.extras };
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
	const kind = "pi.things.workspace";
	const here = way[0]!.kind;
	const makes = makesFrom(all, kinds, makeKinds, workspace, here, held.role, audience);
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
 * workspaces, an `override` kind only where none of it lives, never a locked kind; the kinds' names, sorted.
 */
function makesFrom(
	all: Everything,
	kinds: KindTicks,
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
		.filter((kind) => kinds.get(kind.name)?.lock === undefined)
		.filter(
			(kind) =>
				!(kind.override === true && all.places.some((l) => l.workspace === workspace && l.kind === kind.name)),
		)
		.map((kind) => kind.name);
}

// The lists, read as the target says (target §8, §10, §11, §14), as dumb as the rest: every question walks the rows.

/** A caller's audience. */
function audienceOf(caller: Caller): "people" | "agents" {
	return caller.kind === "person" ? "people" : "agents";
}

/** The caller's role at `workspace` (`none` where it doesn't exist): who wins. */
export function roleAtFrom(all: Everything, caller: Caller, workspace: string): string {
	return roleAtPlace(all, caller, workspace).role;
}

/** The workspace ticks the caller holds at `workspace` by their rung there. */
function workspaceTicks(all: Everything, kinds: KindTicks, caller: Caller, workspace: string): string[] {
	const held = roleAtPlace(all, caller, workspace);
	return ticksFor(kinds, "pi.things.workspace", held.role, audienceOf(caller), held.extras);
}

/** What `caller` would get on `thing` living at `at` opened at `workspace`, shown there (hidden or not). */
function ticksOn(
	all: Everything,
	kinds: KindTicks,
	caller: Caller,
	workspace: string,
	thing: string,
	at: string,
): string[] {
	const kind = all.places.find((p) => p.thing === thing)!.kind;
	const held = thingHeld(all, partiesOf(all, caller), workspace, thing, at);
	return ticksFor(kinds, kind, held.role, audienceOf(caller), held.extras);
}

/** Where `thing` comes down to the workspace above `workspace` from (its place), when it does; none at the root. */
function fromAbove(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	thing: string,
): { at: string; kind: string } | undefined {
	const parent = all.workspaces.find((w) => w.id === workspace)?.parent;
	return parent === undefined || parent === "" ? undefined : placeOf(all, kinds, parent, thing);
}

/**
 * A list row as compared: a thing, where it comes from (`null`: here), whether hidden there, whether let in, and the
 * caller's ticks on it seen from there (sorted; a hidden row's as if shown; none on a bare row).
 */
export type ListRow = {
	readonly thing: string;
	readonly from: string | null;
	readonly hidden: boolean;
	readonly letIn: boolean;
	readonly ticks: readonly string[];
};

/**
 * `ThingsList` (target §14): for a caller present at `workspace`, every thing available there they are let in on, and,
 * for a Hide holder there, every thing hidden there (from above, not available here) they would be let in on shown.
 * `managed`: also a bare row of each thing (available, or hidden for a Hide holder) of a kind with a tick at all they
 * have an action on there: Move (it lives here, not fixed), Hide (from above, hiding a shown one or showing a hidden one),
 * Share (Share there, Admin on it seen from there, not hidden).
 */
export function thingsListFrom(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	caller: Caller,
	managed: boolean,
): ListRow[] {
	if (roleAtFrom(all, caller, workspace) === "none") return [];
	const own = workspaceTicks(all, kinds, caller, workspace);
	const rows: ListRow[] = [];
	for (const { thing, kind } of all.places) {
		const available = placeOf(all, kinds, workspace, thing);
		const given = available ?? (own.includes("hide") ? fromAbove(all, kinds, workspace, thing) : undefined);
		if (given === undefined) continue;
		const hidden = available === undefined;
		const from = given.at === workspace ? null : given.at;
		const ticks = ticksOn(all, kinds, caller, workspace, thing, given.at);
		if (ticks.length > 0) {
			rows.push({ thing, from, hidden, letIn: true, ticks: ticks.sort() });
			continue;
		}
		if (!managed || (kinds.get(kind)?.ticks.size ?? 0) === 0) continue;
		const fixed = all.things.find((t) => t.thing === thing)?.fixed === true;
		const move = given.at === workspace && !fixed && own.includes("move");
		const hide = given.at !== workspace && own.includes("hide");
		const held = thingHeld(all, partiesOf(all, caller), workspace, thing, given.at);
		const share = !move && !hide && !hidden && own.includes("share") && held.role === "admin";
		if (move || hide || share) rows.push({ thing, from, hidden, letIn: false, ticks: [] });
	}
	return rows.sort((a, b) => (a.thing < b.thing ? -1 : 1));
}

/**
 * `ThingPlace` (target §14): where `thing` lives, for a caller its answer there gives a tick on it (their rung at the
 * place, or a row on the thing); else `denied`.
 */
export function placedFrom(
	all: Everything,
	kinds: KindTicks,
	thing: string,
	caller: Caller,
): { readonly kind: "ready"; readonly workspace: string } | { readonly kind: "denied" } {
	const place = all.places.find((p) => p.thing === thing);
	if (place === undefined || answerFrom(all, kinds, place.workspace, thing, caller) === undefined)
		return { kind: "denied" };
	return { kind: "ready", workspace: place.workspace };
}

/** The parties a party key counts as: a person with their groups; a group or a session's agents alone. */
function partiesOfKey(all: Everything, key: string): { own: string; groups: string[] } {
	if (!key.startsWith("person/")) return { own: key, groups: [] };
	const person = key.slice("person/".length);
	return { own: key, groups: all.memberships.filter((m) => m.person === person).map((m) => `group/${m.group}`) };
}

/** A share row as compared: the party, its rung there, its name (an agent's `""` unnamed). */
export type ShareRowSeen = { readonly party: string; readonly role: string; readonly name: string };

/**
 * `ShareList` (target §11, §14): for a caller present at `workspace` (on `thing`, `""` none: one available there they
 * are let in on or may share), each party with a row on the path from Pi to `workspace` (or on the thing) that has a
 * rung there (rule (c) on the thing), named: a person or a group that exists, a session's agents of a live session,
 * named only for a caller present in that session.
 */
export function shareListFrom(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	caller: Caller,
	thing: string,
): ShareRowSeen[] {
	if (roleAtFrom(all, caller, workspace) === "none") return [];
	const way = wayUp(all, workspace)!;
	const place = thing === "" ? undefined : placeOf(all, kinds, workspace, thing);
	if (thing !== "") {
		if (place === undefined) return [];
		const letIn = ticksOn(all, kinds, caller, workspace, thing, place.at).length > 0;
		const shares =
			workspaceTicks(all, kinds, caller, workspace).includes("share") &&
			thingHeld(all, partiesOf(all, caller), workspace, thing, place.at).role === "admin";
		if (!letIn && !shares) return [];
	}
	const ats = new Set([...way.map((w) => w.id), ...(thing === "" ? [] : [thing])]);
	const keys = new Set([...all.roles, ...all.elevations].filter((r) => ats.has(r.at)).map((r) => r.party));
	const rows: ShareRowSeen[] = [];
	for (const key of keys) {
		const parties = partiesOfKey(all, key);
		const role =
			place === undefined
				? roleOfParties(all, parties, walkOf(all, workspace)!).role
				: thingHeld(all, parties, workspace, thing, place.at).role;
		if (role === "none") continue;
		const name = nameOf(all, key, caller);
		if (name === undefined) continue;
		rows.push({ party: key, role, name });
	}
	return rows.sort((a, b) => (a.party < b.party ? -1 : 1));
}

/** Party `key`'s name for `caller` (`undefined`: gone): a session's agents named only for one present there. */
function nameOf(all: Everything, key: string, caller: Caller): string | undefined {
	const [kind, id] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)];
	if (kind === "person") return all.persons.find((p) => p.id === id)?.name;
	if (kind === "group") return all.groups.find((g) => g.id === id)?.name;
	const session = all.workspaces.find((w) => w.id === id);
	if (session === undefined) return undefined;
	return roleAtFrom(all, caller, id) === "none" ? "" : session.name;
}

/**
 * Where `thing` sits for `caller` seen from `workspace` (`Locate`): present there, its management row's placement
 * (`hidden`, `here`, `above`; with whether they are let in); not present, `here` only at its home for one let in on it
 * by its rows (rule (c)); else `denied`.
 */
export function locateFrom(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	caller: Caller,
	thing: string,
): string {
	if (roleAtFrom(all, caller, workspace) === "none") {
		const place = placeOf(all, kinds, workspace, thing);
		if (place === undefined || place.at !== workspace) return "denied";
		return ticksOn(all, kinds, caller, workspace, thing, place.at).length > 0 ? "here let in" : "denied";
	}
	const row = thingsListFrom(all, kinds, workspace, caller, true).find((r) => r.thing === thing);
	if (row === undefined) return "denied";
	return `${row.hidden ? "hidden" : row.from === null ? "here" : "above"}${row.letIn ? " let in" : ""}`;
}

/**
 * The workspaces on `caller`'s paths to presence (target §8): every workspace at or above one where a row of their
 * parties (not a None) makes them present (a row at a workspace they are present at; a row on a thing they hold a role on at its
 * place, which the thing's place starts).
 */
export function pathsFrom(all: Everything, caller: Caller): Set<string> {
	const parties = partiesOf(all, caller);
	const mine = new Set([parties.own, ...parties.groups]);
	const on = new Set<string>();
	const elevations = all.elevations.map((elevation) => ({ ...elevation, role: "admin" }));
	for (const row of [...all.roles, ...elevations]) {
		// A None row gives no role: presence there comes down from a row above, whose path starts there.
		if (!mine.has(row.party) || row.role === "none") continue;
		let start: string | undefined;
		if (all.workspaces.some((w) => w.id === row.at)) {
			if (roleAtFrom(all, caller, row.at) !== "none") start = row.at;
		} else {
			// A thing in a workspace that is gone (below a removed one, its rows cleared later) is in no place.
			const place = all.places.find((p) => p.thing === row.at);
			const live = place !== undefined && wayUp(all, place.workspace) !== undefined;
			if (live && thingHeld(all, parties, place.workspace, row.at, place.workspace).role !== "none")
				start = place.workspace;
		}
		for (const w of start === undefined ? [] : (wayUp(all, start) ?? [])) on.add(w.id);
	}
	return on;
}

/**
 * `InviteLinks` (target §10): for a Share holder at `workspace`, its links that are open (not expired by `now`, not used
 * up) or whose people are still here, a link to a thing only while that thing is available there; their ids, sorted.
 */
export function linksFrom(all: Everything, kinds: KindTicks, workspace: string, caller: Caller, now: number): string[] {
	if (!workspaceTicks(all, kinds, caller, workspace).includes("share")) return [];
	return all.invites
		.filter((i) => i.workspace === workspace)
		.filter((i) => i.brought || (i.expiresAt > now && (i.uses === "unlimited" || i.used < i.uses)))
		.filter((i) => i.target === "" || placeOf(all, kinds, workspace, i.target) !== undefined)
		.map((i) => i.invite)
		.sort();
}

/**
 * `RolePlaces` (target §14): every live workspace at or below `under` where the caller has a rung, each as
 * `<id>:<rung> <path>` (the path from Pi down to it, each workspace as `<id>=<name>`, joined by `/`), sorted.
 */
export function rolePlacesFrom(all: Everything, under: string, caller: Caller): string[] {
	const rows: string[] = [];
	for (const w of all.workspaces) {
		const way = wayUp(all, w.id);
		if (way === undefined || !way.some((up) => up.id === under)) continue;
		const role = roleAtFrom(all, caller, w.id);
		if (role === "none") continue;
		const path = way.toReversed().map((up) => `${up.id}=${up.name}`);
		rows.push(`${w.id}:${role} ${path.join("/")}`);
	}
	return rows.sort();
}

/**
 * What a Selection selects, as the reference reads it: the kinds (thing kinds and workspace kinds) by name, under which
 * workspace, how deep (`here`: right in it; `below`: anywhere under it but inside a leaf; `everything`), and which
 * workspace kinds are leaves.
 */
export type Selected = {
	readonly kinds: readonly string[];
	readonly under: string;
	readonly depth: "here" | "below" | "everything";
	readonly leaves: readonly string[];
};

/**
 * A Selection's row as compared: its id and name, the workspace it is in, where that is in the viewer's order (`where`),
 * and where the row itself is (`order`: a workspace as a place, a thing by its name in its place).
 */
export type SelectedRow = {
	readonly row: string;
	readonly name: string;
	readonly parent: string;
	readonly where: string;
	readonly order: string;
};

/**
 * A Selection's rows for `viewer` (target §14, "Selections"), by id: each live workspace in its scope they have a role
 * at, and each thing living in a workspace of its scope that gives them a tick opened there (`answerFrom` at its own
 * place: their role there, the thing's own rows first); the server every one.
 */
export function selectionFrom(
	all: Everything,
	kinds: KindTicks,
	{ kinds: selected, under, depth, leaves }: Selected,
	viewer: Caller | "server",
): SelectedRow[] {
	/** Whether what is right in `workspace` is in scope. */
	const holds = (workspace: string) => {
		const way = wayUp(all, workspace);
		if (way === undefined) return false;
		if (depth === "here") return workspace === under;
		return way.some((w) => w.id === under);
	};
	const rows: SelectedRow[] = [];
	for (const { id, kind, name, parent } of all.workspaces) {
		if (!selected.includes(kind) || !holds(parent)) continue;
		if (viewer !== "server" && roleAtFrom(all, viewer, id) === "none") continue;
		const [where, order] = [parent, id].map((at) => placeKeyFrom(all, viewer, at)) as [string, string];
		rows.push({ row: id, name, parent, where, order });
	}
	for (const { thing, kind, workspace } of all.places) {
		if (!selected.includes(kind) || !holds(workspace)) continue;
		if (depth === "below" && leaves.includes(all.workspaces.find((w) => w.id === workspace)!.kind)) continue;
		if (viewer !== "server" && answerFrom(all, kinds, workspace, thing, viewer) === undefined) continue;
		const { name } = all.things.find((t) => t.thing === thing)!;
		const where = placeKeyFrom(all, viewer, workspace);
		const order = [where, foldedOf(name)].filter((part) => part !== "").join("\u0001");
		rows.push({ row: thing, name, parent: workspace, where, order });
	}
	return rows.sort((a, b) => (a.row < b.row ? -1 : 1));
}

/**
 * How a Selection orders `workspace` for `viewer`: from below Pi down to it, the workspaces they have a role at, each by
 * its folded name (none left: left out), and by its id after it where they have no role at the one right above it (Pi
 * aside). One they have no role at is in no order: what is in it stands in the nearest above they have one at.
 */
export function placeKeyFrom(all: Everything, viewer: Caller | "server", workspace: string): string {
	const way = (wayUp(all, workspace) ?? []).slice(0, -1).reverse();
	const seen = way.map((w) => viewer === "server" || roleAtFrom(all, viewer, w.id) !== "none");
	return way
		.flatMap((w, i) => (seen[i] ? [foldedOf(w.name), i > 0 && !seen[i - 1] ? w.id : ""] : []))
		.filter((part) => part !== "")
		.join("\u0001");
}

/** `name` as names are ordered: decomposed, without its marks, in lower case. */
export function foldedOf(name: string): string {
	return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** A person only the reference knows of, in one group alone: what a group viewer sees as. */
export const ALONE: Caller = { kind: "person", person: "~alone" as PersonId };

/** `all` with `ALONE` a person in group `group` alone. */
export function aloneIn(all: Everything, group: string): Everything {
	return {
		...all,
		persons: [...all.persons, { id: "~alone", owner: false, name: "" }],
		memberships: [...all.memberships, { group, person: "~alone" }],
	};
}
