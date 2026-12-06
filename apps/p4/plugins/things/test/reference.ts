// The reference model (the differential test's other side): the rules of the access model, deliberately
// dumb. It reads the store's whole SQLite file for every question, through a connection of its own, and walks from the
// root with arrays and filters: no memory, no sharing, no index, no code of the plugin (it makes its own key texts).
// The differential test compares the things plugin's answers with it. Every kind runs at version 1 there. An archived
// row (`archivedAt` not 0) is no row of the model's: an archived workspace is no workspace until restored (target §8).

import { DatabaseSync } from "node:sqlite";
import { type Contract, type PersonId, type SessionId, ticksOf } from "@earendil-works/p4/v1";

/** A caller as the tests name them. */
export type Caller =
	| { readonly kind: "person"; readonly person: PersonId }
	| { readonly kind: "agent"; readonly session: SessionId }
	| { readonly kind: "agents" };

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

/** Who may make things of a kind. */
type Makers = "anyone" | "people" | "plugin";

/**
 * The kinds as `makes` reads them, written out by the test (no code of the plugin): each kind's (thing kind's or
 * workspace kind's) makers, whether it gives agents a tick, the interface it implements, and a workspace kind's `leaf`
 * and `madeIn`.
 */
export type MakeKinds = readonly {
	readonly name: string;
	readonly makers: Makers;
	readonly agents: boolean;
	readonly implements?: string;
	readonly workspace?: {
		readonly leaf: boolean;
		readonly madeIn?: readonly string[];
		/** Its guests defaults: the workspace ticks and Make ticks a Guests group gets where Everyone has them. */
		readonly guests?: readonly string[];
	};
}[];

/**
 * Whom each tick of each kind is for, how several things of the kind reaching one workspace combine, and the interface
 * it implements (none: `""`).
 */
export type KindTicks = ReadonlyMap<
	string,
	{
		readonly ticks: ReadonlyMap<string, "agents" | "people" | "all">;
		readonly stacking: "all" | "nearest";
		readonly implements?: string;
		/** The ticks a Guests group gets where the Everyone row gives them (the kind's `guests` defaults). */
		readonly guests: readonly string[];
		/** The ticks each tick gives directly (Chord's ticks giving ticks). */
		readonly gives: ReadonlyMap<string, readonly string[]>;
		/** Its contract's version: what a workspace's own answer was read at. */
		readonly version: number;
	}
>;

/** The reference's data of `kinds` (each kind's ticks with whom they are for, and its stacking). */
export function kindTicksOf(
	kinds: readonly {
		readonly name: string;
		readonly info: {
			readonly for: Readonly<Record<string, "agents" | "people" | "all">>;
			readonly stacking: "all" | "nearest";
			readonly defaultTicks: { readonly guests?: readonly string[] };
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
			const version = info.contract.version;
			return [name, { ticks, stacking: info.stacking, guests: info.defaultTicks.guests ?? [], gives, version }];
		}),
	);
}

/**
 * `ticks` of a thing of `kind` with every tick they give, directly or through another, by walking until none is new.
 */
function closed(kinds: KindTicks, kind: string, ticks: Iterable<string>): string[] {
	const all = new Set(ticks);
	let grown = true;
	while (grown) {
		grown = false;
		for (const tick of [...all]) {
			for (const given of kinds.get(kind)?.gives.get(tick) ?? []) {
				if (!all.has(given)) {
					all.add(given);
					grown = true;
				}
			}
		}
	}
	return [...all].sort();
}

/** Every row of every table the rules read. */
export type Everything = {
	readonly workspaces: {
		id: string;
		kind: string;
		name: string;
		parent: string;
		showsThings: boolean;
		showsPeople: boolean;
	}[];
	readonly things: { thing: string; kind: string; name: string }[];
	readonly links: { workspace: string; thing: string; kind: string }[];
	readonly members: { workspace: string; party: string }[];
	readonly switches: { workspace: string; item: string; person: boolean; shown: boolean }[];
	readonly grants: {
		workspace: string;
		thing: string;
		party: string;
		agents: boolean;
		tick: string;
		gives: boolean;
	}[];
	/** `guests`: a workspace's own Guests group (outside, managed by a workspace). */
	readonly groups: { id: string; outside: boolean; guests: boolean }[];
	readonly memberships: { group: string; person: string }[];
	readonly persons: { id: string; owner: boolean }[];
};

type Json = Record<string, unknown>;

/** A party's text, as the tests compare them. */
function keyOf(party: Json): string {
	switch (party.kind) {
		case "everyone":
		case "agents":
			return String(party.kind);
		case "person":
			return `person/${party.person}`;
		case "group":
			return `group/${party.group}`;
		default:
			return `agent/${party.session}`;
	}
}

/** Reads every live row of every table of the store in `path` (its tables' owner object `owner`). */
export function readEverything(path: string, owner = "@earendil-works/p4-things.store"): Everything {
	const db = new DatabaseSync(path, { readOnly: true });
	const all = (table: string) => db.prepare(`SELECT * FROM "${owner}:@earendil-works/p4-things.${table}"`).all();
	const live = (table: string) =>
		db.prepare(`SELECT * FROM "${owner}:@earendil-works/p4-things.${table}" WHERE "archivedAt" = 0`).all();
	const parsed = (value: unknown) => JSON.parse(String(value)) as Json;
	const everything: Everything = {
		workspaces: live("workspaces").map((r) => ({
			id: String(r.workspace),
			kind: String(r.kind),
			name: String(r.name),
			parent: String(r.parent),
			showsThings: r.showsThings === 1,
			showsPeople: r.showsPeople === 1,
		})),
		things: live("things").map((r) => ({
			thing: String(r.thing),
			kind: String(r.kind),
			name: String(r.name),
		})),
		links: live("links").map((r) => ({
			workspace: String(r.workspace),
			thing: String(r.thing),
			kind: String(r.kind),
		})),
		members: live("workspace-members").map((r) => ({
			workspace: String(r.workspace),
			party: keyOf(parsed(r.party)),
		})),
		switches: live("switches").map((r) => {
			const item = parsed(r.item);
			const party = item.party as Json | undefined;
			return {
				workspace: String(r.workspace),
				item: item.kind === "thing" ? `thing/${item.thing}` : keyOf(party!),
				person: party?.kind === "person",
				shown: r.shown === 1,
			};
		}),
		grants: live("ticks").map((r) => {
			const party = parsed(r.party);
			return {
				workspace: String(r.workspace),
				thing: String(r.thing),
				party: keyOf(party),
				agents: party.kind === "agents" || party.kind === "agent",
				tick: String(r.tick),
				gives: r.gives === 1,
			};
		}),
		groups: all("groups").map((r) => ({
			id: String(r.group),
			outside: r.outside === 1,
			guests: r.outside === 1 && parsed(r.managedBy).kind === "workspace",
		})),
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
		if (thing === workspace) continue;
		const answer = answerFrom(all, kinds, workspace, thing, caller);
		if (answer !== undefined) answers[thing] = answer;
	}
	const own = ownFrom(all, kinds, makeKinds, workspace, caller);
	if (own !== undefined) answers[workspace] = own;
	return answers;
}

/** Whether `caller` is the owner. */
function isOwner(all: Everything, caller: Caller): boolean {
	return caller.kind === "person" && all.persons.some((p) => p.id === caller.person && p.owner);
}

/** Thing `thing`'s answered facts: its name, and its kind's interface (as `kinds` has it). */
function factsOf(all: Everything, kinds: KindTicks, thing: string, kind: string): { name: string; implements: string } {
	const found = all.things.find((t) => t.thing === thing);
	return { name: found?.name ?? "", implements: kinds.get(kind)?.implements ?? "" };
}

/** Workspace `workspace`'s kind (its line's). */
function workspaceKindOf(all: Everything, workspace: string): string {
	return all.workspaces.find((w) => w.id === workspace)?.kind ?? "";
}

/** The way from the root to `workspace`, root first; none when a workspace on it does not exist. */
function wayTo(all: Everything, workspace: string): Everything["workspaces"] | undefined {
	const way: Everything["workspaces"] = [];
	for (let at: string = workspace; at !== ""; ) {
		const here = all.workspaces.find((w) => w.id === at);
		if (here === undefined) return undefined;
		way.unshift(here);
		at = here.parent;
	}
	return way;
}

/**
 * The rules on workspace `workspace`'s own thing (item 88): its grants written at itself; anyone counted there is let
 * in, with zero ticks too (decision 146: presence lets into a workspace); the workspaces above the caller is present
 * in (item 96). The owner gets every workspace tick. Also what they may make there (target §8).
 */
export function ownFrom(
	all: Everything,
	kinds: KindTicks,
	makeKinds: MakeKinds,
	workspace: string,
	caller: Caller,
): Answer {
	const way = wayTo(all, workspace);
	if (way === undefined) return undefined;
	const kind = "@earendil-works/p4-things.workspace";
	const ticksOf = kinds.get(kind)?.ticks ?? new Map();
	const ownVersion = kinds.get(kind)?.version ?? 1;
	// A workspace's own answer: its line's name, and no interface.
	const facts = { name: way[way.length - 1]!.name, implements: "" };
	const here = workspaceKindOf(all, workspace);
	const owner = isOwner(all, caller);
	const above: string[] = [];
	for (const step of way.slice(0, -1).reverse()) {
		const state = walk(all, kinds, step.id, step.id);
		if (owner || counted(all, caller, state).length > 0) above.push(step.id);
	}
	const named = namedOf(caller);
	const grants = all.grants.filter((g) => g.workspace === workspace && g.thing === workspace);
	// A Make tick covers a kind when it names every kind, the kind, or its interface.
	const covers = (tick: string, k: MakeKinds[number]) =>
		tick === "@make:*" ||
		tick === `@make:${k.name}` ||
		(k.implements !== undefined && tick === `@make:${k.implements}`);
	const takenFromNamed = grants.filter((g) => !g.gives && g.party === named).map((g) => g.tick);
	if (owner) {
		// The owner's route withheld as anyone's, but their Manage ticks.
		const ticks = [...ticksOf]
			.filter(
				([tick, forWhom]) => forWhom !== "agents" && (tick === "manageTicks" || !takenFromNamed.includes(tick)),
			)
			.map(([tick]) => tick);
		const makes = makesFrom(makeKinds, here, "person", (k) => !takenFromNamed.some((tick) => covers(tick, k)));
		return { kind, version: ownVersion, ticks: closed(kinds, kind, ticks), depth: 0, ...facts, above, makes };
	}
	const state = walk(all, kinds, workspace, workspace);
	const parties = counted(all, caller, state);
	if (parties.length === 0) return undefined;
	const agent = caller.kind !== "person";
	const vetoed = grants.filter((g) => !g.gives && g.party === "agents").map((g) => g.tick);
	const guestKeys = guestGroupsOf(all, caller, state);
	const guestDefaults = makeKinds.find((k) => k.name === here)?.workspace?.guests ?? [];
	const everyoneRows = grants.filter((g) => g.party === "everyone");
	// What Everyone has in effect here: its given rows not withheld, with every tick they give.
	const everyoneGiven = everyoneRows
		.filter((g) => g.gives && !everyoneRows.some((w) => !w.gives && w.tick === g.tick))
		.map((g) => g.tick);
	const everyoneHas = new Set(closed(kinds, kind, everyoneGiven));
	// Each Guests group's route: its given rows and the defaults, less what its rows withhold; capped by Everyone's.
	const forPeople = (tick: string) => ticksOf.get(tick) === "all" || ticksOf.get(tick) === "people";
	const guestTicks = guestKeys.flatMap((key) => {
		const rows = grants.filter((g) => g.party === key);
		const withheld = rows.filter((g) => !g.gives).map((g) => g.tick);
		const route = [...rows.filter((g) => g.gives && forPeople(g.tick)).map((g) => g.tick), ...guestDefaults];
		return route.filter((tick) => !withheld.includes(tick) && everyoneHas.has(tick));
	});
	// A guest makes a kind its Guests group's route covers when Everyone may make it here.
	const everyoneMakes = (k: MakeKinds[number]) =>
		everyoneRows.some((g) => g.gives && covers(g.tick, k)) &&
		!everyoneRows.some((g) => !g.gives && covers(g.tick, k));
	const guestsMake = (k: MakeKinds[number]) =>
		everyoneMakes(k) &&
		guestKeys.some((key) => {
			const rows = grants.filter((g) => g.party === key);
			if (rows.some((g) => !g.gives && covers(g.tick, k))) return false;
			return guestDefaults.some((tick) => covers(tick, k)) || rows.some((g) => g.gives && covers(g.tick, k));
		});
	const forOf = (tick: string) => ticksOf.get(tick);
	const ticks = new Set<string>();
	for (const party of parties) {
		if (guestKeys.includes(party)) continue;
		const rows = grants.filter((g) => g.party === party);
		const given = rows
			.filter((g) => g.gives && (forOf(g.tick) === "all" || forOf(g.tick) === (g.agents ? "agents" : "people")))
			.map((g) => g.tick);
		const withheld = rows.filter((g) => !g.gives).map((g) => g.tick);
		for (const tick of given) if (!withheld.includes(tick)) ticks.add(tick);
	}
	for (const tick of guestTicks) if (forOf(tick) !== undefined) ticks.add(tick);
	for (const g of grants.filter((g) => !g.gives && g.party === named)) ticks.delete(g.tick);
	if (agent) for (const tick of vetoed) ticks.delete(tick);
	const makes = makesFrom(makeKinds, here, agent ? "agent" : "person", (k) => {
		if (takenFromNamed.some((tick) => covers(tick, k))) return false;
		if (agent && vetoed.some((tick) => covers(tick, k))) return false;
		if (guestsMake(k)) return true;
		return parties.some((party) => {
			if (guestKeys.includes(party)) return false;
			const rows = grants.filter((g) => g.party === party);
			const given = rows.some((g) => g.gives && covers(g.tick, k));
			return given && !rows.some((g) => !g.gives && covers(g.tick, k));
		});
	});
	return { kind, version: ownVersion, ticks: closed(kinds, kind, ticks), depth: 0, ...facts, above, makes };
}

/**
 * What `maker` may make in a workspace of workspace kind `here`, of what `offered` offers: within each kind's makers
 * (an agent only kinds that give agents a tick), a workspace kind only where `here` holds workspaces and its `madeIn`
 * names `here`; the kinds' names, sorted.
 */
function makesFrom(
	makeKinds: MakeKinds,
	here: string,
	maker: "person" | "agent",
	offered: (kind: MakeKinds[number]) => boolean,
): string[] {
	const admits = (makers: Makers) => makers === "anyone" || (makers === "people" && maker === "person");
	const holds = makeKinds.find((k) => k.name === here)?.workspace?.leaf === false;
	return [...makeKinds]
		.sort((a, b) => (a.name < b.name ? -1 : 1))
		.filter((kind) => admits(kind.makers) && (maker === "person" || kind.agents))
		.filter((kind) => kind.workspace === undefined || (holds && (kind.workspace.madeIn ?? [here]).includes(here)))
		.filter((kind) => offered(kind))
		.map((kind) => kind.name);
}

/** The rules for one thing: an answer only with at least one tick (decision 146). */
export function answerFrom(
	all: Everything,
	kinds: KindTicks,
	workspace: string,
	thing: string,
	caller: Caller,
): Answer {
	if (wayTo(all, workspace) === undefined) return undefined;
	const state = walk(all, kinds, workspace, thing);
	if (state.kind === undefined) return undefined;
	const facts = factsOf(all, kinds, thing, state.kind);
	// A tick withheld from the caller's person or session agent applies whatever route they count by (item 106), the
	// owner's too.
	const named = namedOf(caller);
	const taken = named === undefined ? [] : (state.taken.get(named) ?? []);
	if (isOwner(all, caller)) {
		const forPeople = [...(kinds.get(state.kind)?.ticks ?? [])]
			.filter(([tick, forWhom]) => forWhom !== "agents" && !taken.includes(tick))
			.map(([tick]) => tick);
		// A kind with no people tick (or every one withheld from the owner) gives the owner nothing.
		if (forPeople.length === 0) return undefined;
		return {
			kind: state.kind,
			version: 1,
			ticks: closed(kinds, state.kind, forPeople),
			depth: state.depth,
			...facts,
		};
	}
	const ticks = new Set<string>();
	const guestKeys = guestGroupsOf(all, caller, state);
	for (const party of counted(all, caller, state)) {
		if (guestKeys.includes(party)) continue;
		for (const tick of state.ticks.get(party) ?? []) ticks.add(tick);
	}
	// Each Guests group's route: its given rows and the kind's guests defaults less what its rows withhold, where the
	// Everyone row has them in effect here.
	const everyone = closed(kinds, state.kind, state.ticks.get("everyone") ?? []);
	for (const key of guestKeys) {
		const withheld = state.groupsTaken.get(key) ?? [];
		const defaults = (kinds.get(state.kind)?.guests ?? []).filter((tick) => !withheld.includes(tick));
		for (const tick of [...(state.ticks.get(key) ?? []), ...defaults]) if (everyone.includes(tick)) ticks.add(tick);
	}
	// The Agents row's ✕ at or below the link vetoes every agent route.
	const vetoed = caller.kind !== "person" ? state.vetoed : [];
	const kept = [...ticks].filter((tick) => !taken.includes(tick) && !vetoed.includes(tick));
	if (kept.length === 0) return undefined;
	return { kind: state.kind, version: 1, ticks: closed(kinds, state.kind, kept), depth: state.depth, ...facts };
}

/**
 * What one thing is at `workspace`: its kind if available, the parties let in with their ticks, what is withheld from
 * persons and named agents; who is present and hidden.
 */
type State = {
	kind: string | undefined;
	/** How many steps above the asked workspace its nearest link is. */
	depth: number;
	ticks: Map<string, string[]>;
	taken: Map<string, string[]>;
	/** Withheld on a group's row at or below the link (a Guests group's defaults lose them). */
	groupsTaken: Map<string, string[]>;
	/** Withheld on the Agents row at or below the link. */
	vetoed: string[];
	present: string[];
	hidden: string[];
};

/** Rules 1 to 3 along the way from the root to `workspace`, for one thing. */
function walk(all: Everything, kinds: KindTicks, workspace: string, thing: string): State {
	const way = wayTo(all, workspace) ?? [];
	const state: State = {
		kind: undefined,
		depth: 0,
		ticks: new Map(),
		taken: new Map(),
		groupsTaken: new Map(),
		vetoed: [],
		present: [],
		hidden: [],
	};
	for (const [step, here] of way.entries()) {
		const switchFor = (item: string) => all.switches.find((s) => s.workspace === here.id && s.item === item)?.shown;
		const grantsHere = all.grants.filter((g) => g.workspace === here.id && g.thing === thing);
		const link = all.links.find((l) => l.workspace === here.id && l.thing === thing);
		if (link !== undefined) {
			state.kind = link.kind;
			state.depth = way.length - 1 - step;
			state.ticks = new Map();
			state.taken = new Map();
			state.groupsTaken = new Map();
			state.vetoed = [];
			for (const grant of grantsHere.filter((g) => g.gives)) {
				const forWhom = kinds.get(link.kind)?.ticks.get(grant.tick);
				if (forWhom !== "all" && forWhom !== (grant.agents ? "agents" : "people")) continue;
				const had = state.ticks.get(grant.party) ?? [];
				state.ticks.set(grant.party, had.includes(grant.tick) ? had : [...had, grant.tick]);
			}
		} else if (state.kind !== undefined && !(switchFor(`thing/${thing}`) ?? here.showsThings)) {
			state.kind = undefined;
		} else if (
			state.kind !== undefined &&
			kinds.get(state.kind)?.stacking === "nearest" &&
			all.links.some((l) => l.workspace === here.id && l.kind === state.kind)
		) {
			// Decision 75: another thing of a `nearest` kind linked here replaces this one here and below.
			state.kind = undefined;
		}
		if (state.kind !== undefined) {
			for (const grant of grantsHere.filter((g) => !g.gives)) {
				const has = state.ticks.get(grant.party);
				if (has !== undefined)
					state.ticks.set(
						grant.party,
						has.filter((tick) => tick !== grant.tick),
					);
				if (grant.party.startsWith("person/") || grant.party.startsWith("agent/")) {
					state.taken.set(grant.party, [...(state.taken.get(grant.party) ?? []), grant.tick]);
				}
				if (grant.party === "agents") state.vetoed.push(grant.tick);
				if (grant.party.startsWith("group/")) {
					state.groupsTaken.set(grant.party, [...(state.groupsTaken.get(grant.party) ?? []), grant.tick]);
				}
			}
		}
		const members = all.members.filter((m) => m.workspace === here.id).map((m) => m.party);
		const hides = all.switches.filter((s) => s.workspace === here.id && s.person && !s.shown).map((s) => s.item);
		state.hidden = [...state.hidden, ...hides].filter((person) => !members.includes(person));
		state.present = [...state.present.filter((party) => switchFor(party) ?? here.showsPeople), ...members];
	}
	return state;
}

/** Rule 4: whom the caller counts as. */
function counted(all: Everything, caller: Caller, state: State): string[] {
	// The Agents party counts as itself everywhere: what every session's agents get before their own rows.
	if (caller.kind === "agents") return ["agents"];
	if (caller.kind === "agent") {
		const self = `agent/${caller.session}`;
		return state.present.includes(self) ? [self, "agents"] : [];
	}
	const self = `person/${caller.person}`;
	if (state.hidden.includes(self)) return [];
	const parties: string[] = [];
	let everyone = false;
	if (state.present.includes(self)) {
		parties.push(self);
		everyone = true;
	}
	let guest = false;
	for (const group of all.groups) {
		const key = `group/${group.id}`;
		if (!all.memberships.some((m) => m.group === group.id && m.person === caller.person)) continue;
		if (!state.present.includes(key)) continue;
		parties.push(key);
		if (!group.outside) everyone = true;
		if (group.guests) guest = true;
	}
	// A guest's own rows count, as anyone's (never Everyone's).
	if (guest && !parties.includes(self)) parties.push(self);
	if (everyone) parties.push("everyone");
	return parties;
}

/** The Guests groups a person caller counts through here (present here, and they are in it). */
function guestGroupsOf(all: Everything, caller: Caller, state: State): string[] {
	if (caller.kind !== "person" || state.hidden.includes(`person/${caller.person}`)) return [];
	return all.groups
		.filter(
			(group) =>
				group.guests &&
				state.present.includes(`group/${group.id}`) &&
				all.memberships.some((m) => m.group === group.id && m.person === caller.person),
		)
		.map((group) => `group/${group.id}`);
}

/** The caller's named party (whose withheld ticks hold by every route): a person's, an agent's; none for the Agents. */
function namedOf(caller: Caller): string | undefined {
	switch (caller.kind) {
		case "person":
			return `person/${caller.person}`;
		case "agent":
			return `agent/${caller.session}`;
		case "agents":
			return undefined;
	}
}
