// The reference model (testing.md: the differential test's other side): the rules of the access model, deliberately
// dumb. It reads the store's whole SQLite file for every question, through a connection of its own, and walks from the
// root with arrays and filters: no memory, no sharing, no index, no code of the plugin (it makes its own key texts).
// The differential test compares the things plugin's answers with it. Every kind runs at version 1 there.

import { DatabaseSync } from "node:sqlite";

/** A caller as the tests name them. */
export type Caller =
	| { readonly kind: "person"; readonly person: string }
	| { readonly kind: "agent"; readonly session: string };

/**
 * What a caller gets for one thing: its kind, version, ticks (sorted), depth and name, or nothing; on a workspace's own
 * thing also the workspaces above it the caller is present in, what they may make there, whether it is archived, and
 * the app it inherits.
 */
export type Answer =
	| {
			readonly kind: string;
			readonly version: number;
			readonly ticks: string[];
			readonly depth: number;
			readonly name: string;
			readonly familyMember: string;
			readonly memberVersion: number;
			readonly memberFingerprint: string;
			readonly above?: string[];
			readonly makes?: { kind: string; familyMembers: "all" | string[] }[];
			readonly archived?: "no" | "here" | "above";
			readonly app?: {
				view: string;
				familyMember: string;
				workspace: string;
				highest: string;
				between: string[];
			} | null;
	  }
	| undefined;

/** Who may make things of a kind or family member. */
type Makers = "anyone" | "people" | "plugin";

/**
 * The kinds as `makes` reads them, written out by the test (no code of the plugin): each kind's makers, whether it
 * gives agents a tick, and its installed family members (a `defineThing` kind's one, named as the kind) with their
 * makers and, for workspace members, `madeIn`, `leaf` and `app`.
 */
export type MakeKinds = readonly {
	readonly name: string;
	readonly makers: Makers;
	readonly agents: boolean;
	readonly members: readonly {
		readonly name: string;
		readonly makers: Makers;
		readonly madeIn?: readonly string[];
		readonly leaf?: boolean;
		readonly app?: string;
	}[];
}[];

/** Whom each tick of each kind is for, and how several things of the kind reaching one workspace combine. */
export type KindTicks = ReadonlyMap<
	string,
	{ readonly ticks: ReadonlyMap<string, "agents" | "people" | "all">; readonly stacking: "all" | "nearest" }
>;

/** The reference's data of `kinds` (each kind's ticks with whom they are for, and its stacking). */
export function kindTicksOf(
	kinds: readonly {
		readonly name: string;
		readonly info: {
			readonly for: Readonly<Record<string, "agents" | "people" | "all">>;
			readonly stacking: "all" | "nearest";
		};
	}[],
): KindTicks {
	return new Map(
		kinds.map(({ name, info }) => [name, { ticks: new Map(Object.entries(info.for)), stacking: info.stacking }]),
	);
}

/** Every row of every table the rules read. */
export type Everything = {
	readonly workspaces: { id: string; parent: string; showsThings: boolean; showsPeople: boolean; archived: boolean }[];
	readonly things: {
		thing: string;
		kind: string;
		name: string;
		familyMember: string;
		memberVersion: number;
		memberFingerprint: string;
	}[];
	readonly links: { workspace: string; thing: string; of: string }[];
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
	readonly groups: { id: string; outside: boolean }[];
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

/** Reads every table of the store in `path`. */
export function readEverything(path: string): Everything {
	const db = new DatabaseSync(path, { readOnly: true });
	const all = (table: string) => db.prepare(`SELECT * FROM "things.store:things.${table}"`).all();
	const parsed = (value: unknown) => JSON.parse(String(value)) as Json;
	const everything: Everything = {
		workspaces: all("workspaces").map((r) => ({
			id: String(r.workspace),
			parent: String(r.parent),
			showsThings: r.showsThings === 1,
			showsPeople: r.showsPeople === 1,
			archived: r.archivedAt !== 0,
		})),
		things: all("things").map((r) => ({
			thing: String(r.thing),
			kind: String(r.kind),
			name: String(r.name),
			familyMember: String(r.familyMember),
			memberVersion: Number(r.version),
			memberFingerprint: String(r.fingerprint),
		})),
		links: all("links").map((r) => ({ workspace: String(r.workspace), thing: String(r.thing), of: String(r.of) })),
		members: all("workspace-members").map((r) => ({ workspace: String(r.workspace), party: keyOf(parsed(r.party)) })),
		switches: all("switches").map((r) => {
			const item = parsed(r.item);
			const party = item.party as Json | undefined;
			return {
				workspace: String(r.workspace),
				item: item.kind === "thing" ? `thing/${item.thing}` : keyOf(party!),
				person: party?.kind === "person",
				shown: r.shown === 1,
			};
		}),
		grants: all("ticks").map((r) => {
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
		groups: all("groups").map((r) => ({ id: String(r.group), outside: r.outside === 1 })),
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

/** Thing `thing`'s answered facts: its name, family member and the member's declaration (version, fingerprint). */
function factsOf(
	all: Everything,
	thing: string,
): { name: string; familyMember: string; memberVersion: number; memberFingerprint: string } {
	const found = all.things.find((t) => t.thing === thing);
	return {
		name: found?.name ?? "",
		familyMember: found?.familyMember ?? "",
		memberVersion: found?.memberVersion ?? 0,
		memberFingerprint: found?.memberFingerprint ?? "",
	};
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
 * in (item 96). The owner gets every workspace tick. Also what they may make there, whether it is archived, and the
 * app it inherits (target §8).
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
	const kind = "things.workspace";
	const ticksOf = kinds.get(kind)?.ticks ?? new Map();
	const facts = factsOf(all, workspace);
	const owner = isOwner(all, caller);
	const above: string[] = [];
	const present = new Map<string, boolean>([[workspace, true]]);
	for (const step of way.slice(0, -1).reverse()) {
		const state = walk(all, kinds, step.id, step.id);
		const here = owner || counted(all, caller, state).length > 0;
		present.set(step.id, here);
		if (here) above.push(step.id);
	}
	const extra = {
		archived: archivedFrom(way),
		app: appFrom(all, way, present, makeKinds),
	};
	if (owner) {
		const ticks = [...ticksOf].filter(([, forWhom]) => forWhom !== "agents").map(([tick]) => tick);
		const makes = makesFrom(makeKinds, facts.familyMember, "person", () => true);
		return { kind, version: 1, ticks: ticks.sort(), depth: 0, ...facts, above, makes, ...extra };
	}
	const state = walk(all, kinds, workspace, workspace);
	const parties = counted(all, caller, state);
	if (parties.length === 0) return undefined;
	const named = caller.kind === "person" ? `person/${caller.person}` : `agent/${caller.session}`;
	const grants = all.grants.filter((g) => g.workspace === workspace && g.thing === workspace);
	const forOf = (tick: string) => ticksOf.get(tick);
	const ticks = new Set<string>();
	for (const party of parties) {
		const rows = grants.filter((g) => g.party === party);
		const given = rows
			.filter((g) => g.gives && (forOf(g.tick) === "all" || forOf(g.tick) === (g.agents ? "agents" : "people")))
			.map((g) => g.tick);
		const withheld = rows.filter((g) => !g.gives).map((g) => g.tick);
		for (const tick of given) if (!withheld.includes(tick)) ticks.add(tick);
	}
	for (const g of grants.filter((g) => !g.gives && g.party === named)) ticks.delete(g.tick);
	// A Make tick covers a pair when it names every kind, the pair's kind, or the pair itself.
	const covers = (tick: string, k: string, m: string) =>
		tick === "@make:*" || tick === `@make:${k}` || tick === `@make:${k}/${m}`;
	const takenFromNamed = grants.filter((g) => !g.gives && g.party === named).map((g) => g.tick);
	const makes = makesFrom(makeKinds, facts.familyMember, caller.kind === "agent" ? "agent" : "person", (k, m) => {
		if (takenFromNamed.some((tick) => covers(tick, k, m))) return false;
		return parties.some((party) => {
			const rows = grants.filter((g) => g.party === party);
			const given = rows.some((g) => g.gives && covers(g.tick, k, m));
			return given && !rows.some((g) => !g.gives && covers(g.tick, k, m));
		});
	});
	return { kind, version: 1, ticks: [...ticks].sort(), depth: 0, ...facts, above, makes, ...extra };
}

/**
 * What `maker` may make in a workspace of family member `here`, of what `offered` offers: within the kind's and the
 * member's makers (an agent only kinds that give agents a tick), a workspace member only where `here` holds workspaces
 * and its `madeIn` names `here`; per kind the members, `"all"` when every one is.
 */
function makesFrom(
	makeKinds: MakeKinds,
	here: string,
	maker: "person" | "agent",
	offered: (kind: string, member: string) => boolean,
): { kind: string; familyMembers: "all" | string[] }[] {
	const admits = (makers: Makers) => makers === "anyone" || (makers === "people" && maker === "person");
	const holds =
		makeKinds.find((k) => k.name === "things.workspace")?.members.find((m) => m.name === here)?.leaf === false;
	const makes: { kind: string; familyMembers: "all" | string[] }[] = [];
	for (const kind of [...makeKinds].sort((a, b) => (a.name < b.name ? -1 : 1))) {
		if (!admits(kind.makers) || (maker === "agent" && !kind.agents)) continue;
		if (kind.name === "things.workspace" && !holds) continue;
		const members = [...kind.members]
			.sort((a, b) => (a.name < b.name ? -1 : 1))
			.filter((m) => admits(m.makers) && (m.madeIn === undefined || m.madeIn.includes(here)))
			.filter((m) => offered(kind.name, m.name))
			.map((m) => m.name);
		if (members.length === 0) continue;
		makes.push({ kind: kind.name, familyMembers: members.length === kind.members.length ? "all" : members });
	}
	return makes;
}

/** Whether the last workspace of `way` is archived: by its own mark, below one marked, or not. */
function archivedFrom(way: Everything["workspaces"]): "no" | "here" | "above" {
	if (way[way.length - 1]!.archived) return "here";
	return way.slice(0, -1).some((w) => w.archived) ? "above" : "no";
}

/**
 * The app the last workspace of `way` inherits: the nearest at or above whose family member declares one, the highest
 * from there down where the caller is present (`present`), the family members strictly between.
 */
function appFrom(
	all: Everything,
	way: Everything["workspaces"],
	present: ReadonlyMap<string, boolean>,
	makeKinds: MakeKinds,
): NonNullable<Answer>["app"] {
	const members = makeKinds.find((k) => k.name === "things.workspace")?.members ?? [];
	const memberOf = (id: string) => factsOf(all, id).familyMember;
	const up = [...way].reverse();
	const at = up.findIndex((w) => members.find((m) => m.name === memberOf(w.id))?.app !== undefined);
	if (at < 0) return null;
	const down = up.slice(0, at + 1).reverse();
	return {
		view: members.find((m) => m.name === memberOf(down[0]!.id))!.app!,
		familyMember: memberOf(down[0]!.id),
		workspace: down[0]!.id,
		highest: down.find((w) => present.get(w.id) === true)!.id,
		between: down.slice(1, -1).map((w) => memberOf(w.id)),
	};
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
	const facts = factsOf(all, thing);
	if (isOwner(all, caller)) {
		const forPeople = [...(kinds.get(state.kind)?.ticks ?? [])].filter(([, forWhom]) => forWhom !== "agents");
		// A kind with no people tick gives the owner nothing.
		if (forPeople.length === 0) return undefined;
		return {
			kind: state.kind,
			version: 1,
			ticks: forPeople.map(([tick]) => tick).sort(),
			depth: state.depth,
			...facts,
		};
	}
	// A tick withheld from the caller's person or session agent applies whatever route they count by (item 106).
	const named = caller.kind === "person" ? `person/${caller.person}` : `agent/${caller.session}`;
	const taken = state.taken.get(named) ?? [];
	const ticks = new Set<string>();
	for (const party of counted(all, caller, state)) for (const tick of state.ticks.get(party) ?? []) ticks.add(tick);
	const kept = [...ticks].filter((tick) => !taken.includes(tick)).sort();
	if (kept.length === 0) return undefined;
	return { kind: state.kind, version: 1, ticks: kept, depth: state.depth, ...facts };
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
	present: string[];
	hidden: string[];
};

/** Rules 1 to 3 along the way from the root to `workspace`, for one thing. */
function walk(all: Everything, kinds: KindTicks, workspace: string, thing: string): State {
	const way = wayTo(all, workspace) ?? [];
	const state: State = { kind: undefined, depth: 0, ticks: new Map(), taken: new Map(), present: [], hidden: [] };
	for (const [step, here] of way.entries()) {
		const switchFor = (item: string) => all.switches.find((s) => s.workspace === here.id && s.item === item)?.shown;
		const grantsHere = all.grants.filter((g) => g.workspace === here.id && g.thing === thing);
		const link = all.links.find((l) => l.workspace === here.id && l.thing === thing);
		if (link !== undefined) {
			state.kind = link.of;
			state.depth = way.length - 1 - step;
			state.ticks = new Map();
			state.taken = new Map();
			for (const grant of grantsHere.filter((g) => g.gives)) {
				const forWhom = kinds.get(link.of)?.ticks.get(grant.tick);
				if (forWhom !== "all" && forWhom !== (grant.agents ? "agents" : "people")) continue;
				const had = state.ticks.get(grant.party) ?? [];
				state.ticks.set(grant.party, had.includes(grant.tick) ? had : [...had, grant.tick]);
			}
		} else if (state.kind !== undefined && !(switchFor(`thing/${thing}`) ?? here.showsThings)) {
			state.kind = undefined;
		} else if (
			state.kind !== undefined &&
			kinds.get(state.kind)?.stacking === "nearest" &&
			all.links.some((l) => l.workspace === here.id && l.of === state.kind)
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
	for (const group of all.groups) {
		const key = `group/${group.id}`;
		if (!all.memberships.some((m) => m.group === group.id && m.person === caller.person)) continue;
		if (!state.present.includes(key)) continue;
		parties.push(key);
		if (!group.outside) everyone = true;
	}
	if (everyone) parties.push("everyone");
	return parties;
}
