// The rules of access, without any state (target §8, §11; ERNDL-1142): what a workspace ends up with, from what the
// workspace above ends up with and its own entries (rules 1 to 3), whom a caller counts as there (rule 4), and their
// answer for one thing (rule 5), over tick rows of one tick each (item 112). Ticks add up over every party a caller
// counts as (item 106: no precedence); at least one tick lets a party in (decision 146: no `@open`). Two rules keep one
// caller from something, each one function: a tick withheld from a person or one session's agent is withheld from them
// by every route (`takenFromNamed`), and a people switch naming a person hides them by every route (`hiddenHere`). The
// index (`access.ts`) computes with these and nothing else. The rules decided since main (✕ on Agents vetoes every
// agent route, the owner's Manage ticks locked, management ticks to named parties, workspace-managed groups in their
// subtree) are ERNDL-1247's. A workspace's own Make ticks are kept apart for `makes` (`makes.ts`); archived comes down.

import type { Static } from "@earendil-works/p4/v1";
import type { Answer as AnswerSchema, Archived } from "./contract.server.ts";
import type { TickFor } from "./contract.ts";
import { type Party, type Source, WORKSPACE_KIND } from "./contract.ts";
import type { Stacking } from "./kind.ts";
import { isMakeTick, type MakeRows, sameMakes } from "./makes.ts";
import type { AppInfo } from "./workspace.ts";

/** A party's key (`partyKey`), as the maps in memory are keyed. */
export type PartyKey = string;

/** Whom a grant's ticks are for, by its party: `agents` for the agents and one session's agent, else `people`. */
export type Audience = "agents" | "people";

/** The audience of a party of `kind`. */
export function audienceOf(kind: Party["kind"]): Audience {
	return kind === "agents" || kind === "agent" ? "agents" : "people";
}

/**
 * One tick row as the rules read it (item 112): one tick of the thing's kind (at its contract's current version, read
 * through `tickMapping`) given to a party or withheld from it, as one source wrote it. Several sources' rows of one
 * party add up.
 */
export type TickEntry = {
	readonly thing: string;
	readonly party: PartyKey;
	/** Its party and source as written (what the Who may table shows of a row). */
	readonly who: Party;
	readonly source: Source;
	readonly audience: Audience;
	readonly tick: string;
	/** Given (counts where the thing is linked), or withheld (there and below). */
	readonly gives: boolean;
};

/** What is written about one workspace (read from disk when first needed). */
export type WorkspaceEntries = {
	/** Its id: the id of its own thing, whose grants are written here (item 88). */
	readonly id: string;
	/**
	 * Its own thing's family member (of `things.workspace`), and that member's declaration its thing was written under.
	 */
	readonly familyMember: string;
	readonly memberVersion: number;
	readonly memberFingerprint: string;
	/** Its own thing's name. */
	readonly name: string;
	/** The workspace above (`""`: none, the root). */
	readonly parent: string;
	readonly showsThings: boolean;
	readonly showsPeople: boolean;
	/** The things linked here, each with its kind (their names and counts are the index's facts map's). */
	readonly links: ReadonlyMap<string, string>;
	/** The parties put in here. */
	readonly members: ReadonlySet<PartyKey>;
	/** By item key: whether that thing or party from above is shown here. */
	readonly switches: ReadonlyMap<string, boolean>;
	/** The tick rows written here on other things. */
	readonly ticks: readonly TickEntry[];
	/** The tick rows written here on the workspace's own thing (item 88), Make ticks among them. */
	readonly ownTicks: readonly TickEntry[];
	/** Its own archived mark (target §8, "Archived workspaces"): when and by whom; `undefined`: not archived here. */
	readonly archived: { readonly at: number; readonly by: Source } | undefined;
};

/**
 * What one thing available in a workspace gives: its kind, the parties let in with their ticks, and what is withheld
 * from persons and named agents.
 */
export type ThingHere = {
	readonly kind: string;
	/** The workspace it is linked in, whose grants apply (the nearest link at or above). */
	readonly at: string;
	readonly ticks: ReadonlyMap<PartyKey, ReadonlySet<string>>;
	/** The ticks rows at or below the link withhold from a person or a named agent by every route (item 106). */
	readonly takenFromNamed: ReadonlyMap<PartyKey, ReadonlySet<string>>;
};

/**
 * What the workspace's own thing gives here (item 88: its own grants, written at itself, count here only and never come
 * down): as a thing linked here, and its Make ticks given and withheld per party (`makes.ts`).
 */
export type OwnHere = ThingHere & { readonly id: string; readonly make: MakeRows };

/**
 * What a workspace ends up with: the things available, the parties present, the persons hidden by every route, and its
 * own thing (none above the root and for a workspace that is gone).
 */
export type WorkspaceAccess = {
	readonly things: ReadonlyMap<string, ThingHere>;
	readonly present: ReadonlySet<PartyKey>;
	readonly hidden: ReadonlySet<PartyKey>;
	readonly own: OwnHere | undefined;
	readonly archived: Archived;
};

/**
 * What the rules need of the kinds, as their plugins registered them: whom a kind's tick is for (`undefined`: no such
 * tick), all its ticks, its contract's version (0 for a kind no plugin registers), and how several combine.
 */
export type KindsLookup = {
	tickFor(kind: string, tick: string): TickFor | undefined;
	ticksOf(kind: string): readonly string[];
	/** Its ticks for people (`people` or `all`), sorted: what an owner gets. */
	peopleTicksOf(kind: string): readonly string[];
	versionOf(kind: string): number;
	/** How several things of the kind reaching one workspace combine (`all` for a kind no plugin registers). */
	stackingOf(kind: string): Stacking;
};

/** A person's entries: the owner flag, and their groups (party key, outside). */
export type PersonEntries = {
	readonly owner: boolean;
	readonly groups: readonly { readonly party: PartyKey; readonly outside: boolean }[];
};

/**
 * Whom a caller counts as in a workspace: their counted parties, and their own named party, a person's person or an
 * agent's session agent (the ticks withheld from it apply whatever route they are counted by).
 */
export type Counted = { readonly parties: readonly PartyKey[]; readonly named: PartyKey | undefined };

/**
 * What a caller gets for one thing they are let in on (`Answer` of `contract.server.ts`, its schema): its ticks, sorted
 * (at least one, but on a workspace's own thing: presence lets in there), the thing's kind and the version of its
 * contract they were read at (what an admission checks before it reads them), how far above it is linked (0: here; its
 * nearest link, what a kind that stacks `all` orders its things by), its name, and only on a workspace's own thing
 * the workspaces above it the caller is present in, nearest first (item 96). Never a reserved tick in `ticks`.
 */
export type Answer = Static<typeof AnswerSchema>;

/** What the workspace above the root ends up with. */
export const ABOVE_THE_ROOT: WorkspaceAccess = {
	things: new Map(),
	present: new Set(),
	hidden: new Set(),
	own: undefined,
	archived: "no",
};

/**
 * What a workspace that does not exist, or one below a workspace that is gone (a removal under way), ends up with:
 * nothing (its own entries count for nothing once its line above is cut).
 */
export const GONE: WorkspaceAccess = {
	things: new Map(),
	present: new Set(),
	hidden: new Set(),
	own: undefined,
	archived: "no",
};

/** Counts as nothing. */
export const NOBODY: Counted = { parties: [], named: undefined };

const EVERYONE = "everyone";
const AGENTS = "agents";
const NO_TICKS: ReadonlyMap<PartyKey, ReadonlySet<string>> = new Map();

/**
 * What a workspace ends up with (rules 1 to 3): shares with `above` whatever its own entries leave as it is; its own
 * thing `ownThing` (what `ownHere` makes of `own`, which the index keeps while `own` stands); archived by its own mark,
 * or from above.
 */
export function accessHere(
	above: WorkspaceAccess,
	own: WorkspaceEntries,
	kinds: KindsLookup,
	ownThing: OwnHere,
): WorkspaceAccess {
	if (above === GONE) return GONE;
	return {
		things: thingsHere(above.things, own, kinds),
		present: partiesHere(above.present, own),
		hidden: hiddenHere(above.hidden, own),
		own: ownThing,
		archived: own.archived !== undefined ? "here" : above.archived === "no" ? "no" : "above",
	};
}

/**
 * Rules 1 and 2: the things available here and what each party gets. From above: what is shown here (the switch for
 * it, else the default). Linked here: the giving rows written here, replacing what came from above; sources add up; a
 * tick the kind lacks, or one for the other audience, counts for nothing. Withheld here: removed from that party; from
 * a person also by every route. A map from above is shared, so it is copied, never changed.
 */
function thingsHere(
	above: WorkspaceAccess["things"],
	own: WorkspaceEntries,
	kinds: KindsLookup,
): WorkspaceAccess["things"] {
	if (own.showsThings && own.links.size === 0 && own.ticks.length === 0 && own.switches.size === 0) return above;
	const here = new Map<string, ThingHere>();
	for (const [thing, given] of above) {
		if (own.switches.get(`thing/${thing}`) ?? own.showsThings) here.set(thing, given);
	}
	const giving = new Map<string, TickEntry[]>();
	for (const grant of own.ticks) {
		if (!grant.gives) continue;
		const thing = grant.thing;
		if (!own.links.has(thing)) continue;
		const list = giving.get(thing);
		if (list === undefined) giving.set(thing, [grant]);
		else list.push(grant);
	}
	for (const [thing, kind] of own.links) here.set(thing, linkedHere(kind, own.id, giving.get(thing) ?? [], kinds));
	dropFarther(here, own, kinds);
	// The withheld rows of each thing applied at once: one copy per thing, however many rows (a wide workspace).
	const withholding = new Map<string, TickEntry[]>();
	for (const grant of own.ticks) {
		if (grant.gives || !here.has(grant.thing)) continue;
		const list = withholding.get(grant.thing);
		if (list === undefined) withholding.set(grant.thing, [grant]);
		else list.push(grant);
	}
	for (const [thing, rows] of withholding) here.set(thing, withheld(here.get(thing)!, rows));
	return here;
}

/**
 * Decision 75: a kind that stacks `nearest` and has a thing linked here applies only with the things linked here, here
 * and below; its things from above stop being available (the same goes for a thing of it linked nearer still).
 */
function dropFarther(here: Map<string, ThingHere>, own: WorkspaceEntries, kinds: KindsLookup): void {
	const nearest = new Set([...own.links.values()].filter((kind) => kinds.stackingOf(kind) === "nearest"));
	if (nearest.size === 0) return;
	for (const [thing, given] of here) if (nearest.has(given.kind) && !own.links.has(thing)) here.delete(thing);
}

/**
 * The workspace's own thing (item 88): what its own grants (thing: itself), written here, give, with what is withheld
 * here; its kind's ticks (the workspace ticks) count as for any thing, its Make ticks apart (`makes.ts`): `make`, which
 * the index passes when it keeps earlier rows equal to these (what a view's `makes` are reused by).
 */
export function ownHere(own: WorkspaceEntries, kinds: KindsLookup, make: MakeRows = makeRowsOf(own.ownTicks)): OwnHere {
	const rows = own.ownTicks.filter((row) => !isMakeTick(row.tick));
	const given = linkedHere(
		WORKSPACE_KIND,
		own.id,
		rows.filter((row) => row.gives),
		kinds,
	);
	const withholding = rows.filter((row) => !row.gives);
	const thing = withholding.length === 0 ? given : withheld(given, withholding);
	return { ...thing, id: own.id, make };
}

/** The Make ticks among `rows` (a workspace's own), given and withheld per party. */
export function makeRowsOf(rows: readonly TickEntry[]): MakeRows {
	const given = new Map<PartyKey, Set<string>>();
	const withheld = new Map<PartyKey, Set<string>>();
	for (const { party, tick, gives } of rows) {
		if (!isMakeTick(tick)) continue;
		const into = gives ? given : withheld;
		into.set(party, (into.get(party) ?? new Set<string>()).add(tick));
	}
	return { given, withheld };
}

/**
 * A thing linked here: the parties its giving rows written here (`ticks`) let in, each with its ticks (nothing below
 * a link adds). A row counts when its tick is one of the kind's, for its party's audience.
 */
function linkedHere(kind: string, at: string, grants: readonly TickEntry[], kinds: KindsLookup): ThingHere {
	const ticks = new Map<PartyKey, Set<string>>();
	for (const grant of grants) {
		if (!isFor(kinds.tickFor(kind, grant.tick), grant.audience)) continue;
		const own = ticks.get(grant.party) ?? new Set<string>();
		ticks.set(grant.party, own.add(grant.tick));
	}
	return { kind, at, ticks: ticks.size === 0 ? NO_TICKS : ticks, takenFromNamed: NO_TICKS };
}

/** Whether a tick for `forWhom` counts for a party of `audience` (an unknown tick counts for nobody). */
export function isFor(forWhom: TickFor | undefined, audience: Audience): boolean {
	return forWhom === "all" || forWhom === audience;
}

/**
 * `given` with the withheld ticks of `rows` applied: each row's party loses its tick, and a person's or a named agent's
 * also by every route (`withheldFromNamed`); a new value whenever anything changes. The maps of `given` may be shared
 * with the workspace above, so they are copied once, never changed.
 */
function withheld(given: ThingHere, rows: readonly TickEntry[]): ThingHere {
	let ticks: Map<PartyKey, ReadonlySet<string>> | undefined;
	let named: Map<PartyKey, ReadonlySet<string>> | undefined;
	for (const { party, tick } of rows) {
		const before = (ticks ?? given.ticks).get(party);
		if (before?.has(tick) === true) {
			ticks ??= new Map(given.ticks);
			const left = new Set([...before].filter((each) => each !== tick));
			if (left.size === 0) ticks.delete(party);
			else ticks.set(party, left);
		}
		if (withheldFromNamed(party)) {
			const taken = (named ?? given.takenFromNamed).get(party);
			if (taken?.has(tick) === true) continue;
			named ??= new Map(given.takenFromNamed);
			named.set(party, new Set([...(taken ?? []), tick]));
		}
	}
	if (ticks === undefined && named === undefined) return given;
	return { ...given, ticks: ticks ?? given.ticks, takenFromNamed: named ?? given.takenFromNamed };
}

/**
 * Item 106: whether a tick withheld from `party` is withheld from it by every route: a person (their own entry, their
 * groups', everyone's), whether or not they are put in by name, and one session's agent (its own entry, the agents').
 * Answering false would withhold it from their own entry only.
 */
function withheldFromNamed(party: PartyKey): boolean {
	return party.startsWith("person/") || party.startsWith("agent/");
}

/**
 * Rule 3: the parties present here: its members, and those present above that are shown here (the switch naming them,
 * else the workspace's people default).
 */
function partiesHere(above: ReadonlySet<PartyKey>, own: WorkspaceEntries): ReadonlySet<PartyKey> {
	if (own.showsPeople && own.members.size === 0 && own.switches.size === 0) return above;
	const here = new Set(own.members);
	for (const party of above) if (own.switches.get(party) ?? own.showsPeople) here.add(party);
	return here;
}

/**
 * Item 106: a people switch naming a person hides them here and below by every route (their own entry, their groups,
 * everyone), until a workspace below puts them in again. Returning `above` as it is would make the switch hide only
 * their own party (rule 3).
 */
function hiddenHere(above: ReadonlySet<PartyKey>, own: WorkspaceEntries): ReadonlySet<PartyKey> {
	const put = [...above].filter((person) => own.members.has(person));
	const hides = [...own.switches]
		.filter(([item, shown]) => !shown && item.startsWith("person/") && !own.members.has(item) && !above.has(item))
		.map(([person]) => person);
	if (put.length === 0 && hides.length === 0) return above;
	const hidden = new Set(above);
	for (const person of put) hidden.delete(person);
	for (const person of hides) hidden.add(person);
	return hidden;
}

/**
 * Rule 4 for a person: themself if their person is present, each of their groups present, and everyone if present as
 * themself or through a group that is not outside. A person hidden here counts as nothing.
 */
export function personCounts(access: WorkspaceAccess, person: PartyKey, entries: PersonEntries): Counted {
	if (access.hidden.has(person)) return NOBODY;
	const self = access.present.has(person);
	const parties: PartyKey[] = self ? [person] : [];
	let partOfEveryone = self;
	for (const group of entries.groups) {
		if (!access.present.has(group.party)) continue;
		parties.push(group.party);
		if (!group.outside) partOfEveryone = true;
	}
	if (partOfEveryone) parties.push(EVERYONE);
	return parties.length === 0 ? NOBODY : { parties, named: person };
}

/** Rule 4 for an agent: its named party and the agents, if its named party is present. */
export function agentCounts(access: WorkspaceAccess, agent: PartyKey): Counted {
	return access.present.has(agent) ? { parties: [agent, AGENTS], named: agent } : NOBODY;
}

/**
 * Rule 5 (not for an owner): the union of the ticks of every counted party here, less what is withheld from the
 * caller's named party; `undefined` when that leaves no tick (decision 146: at least one tick lets a party in).
 */
export function answerOf(
	given: ThingHere,
	counted: Counted,
	kinds: KindsLookup,
	depth: number,
	facts: Answered,
): Answer | undefined {
	const taken = counted.named === undefined ? undefined : given.takenFromNamed.get(counted.named);
	const union = new Set<string>();
	for (const party of counted.parties) {
		for (const tick of given.ticks.get(party) ?? []) if (taken?.has(tick) !== true) union.add(tick);
	}
	if (union.size === 0) return undefined;
	return answer(given.kind, kinds, [...union].sort(), depth, facts);
}

/**
 * What an answer says of a thing beyond its ticks: its name (every reference's), its family member and the member's
 * declaration its config was written under (version and fingerprint: a family's admission reads them, target §7).
 */
export type Answered = {
	readonly name: string;
	readonly familyMember: string;
	readonly memberVersion: number;
	readonly memberFingerprint: string;
};

/** The answer of `ticks` on a thing of `kind`, `depth` above, with `facts`' answered fields (its facts carry more). */
function answer(kind: string, kinds: KindsLookup, ticks: string[], depth: number, facts: Answered): Answer {
	const { name, familyMember, memberVersion, memberFingerprint } = facts;
	return { kind, version: kinds.versionOf(kind), ticks, depth, name, familyMember, memberVersion, memberFingerprint };
}

/**
 * Rule 5 on a workspace's own thing (item 88): a counted caller is let in with zero ticks (target §1: a workspace lets
 * in everyone present), with the workspace ticks of their counted parties less what is withheld from their named party;
 * `undefined` when they are not counted here.
 */
export function ownAnswerOf(own: OwnHere, counted: Counted, kinds: KindsLookup, facts: Answered): Answer | undefined {
	if (counted.parties.length === 0) return undefined;
	const taken = counted.named === undefined ? undefined : own.takenFromNamed.get(counted.named);
	const ticks = new Set<string>();
	for (const party of counted.parties) {
		for (const tick of own.ticks.get(party) ?? []) if (taken?.has(tick) !== true) ticks.add(tick);
	}
	return answer(own.kind, kinds, [...ticks].sort(), 0, facts);
}

/**
 * Rule 5 for an owner (items 78, 99): every tick of the kind meant for people (`people` or `all`), none for agents
 * only; `undefined` for a kind with no people tick (target §3: nobody is let in on it as a person, the owner included).
 */
export function ownerAnswer(kind: string, kinds: KindsLookup, depth: number, facts: Answered): Answer | undefined {
	const ticks = ownerTicks(kind, kinds);
	return ticks.length === 0 ? undefined : answer(kind, kinds, ticks, depth, facts);
}

/** Rule 5 for an owner on a workspace's own thing: every workspace tick (they are for all), present or not. */
export function ownerOwnAnswer(kind: string, kinds: KindsLookup, facts: Answered): Answer {
	return answer(kind, kinds, ownerTicks(kind, kinds), 0, facts);
}

/** The ticks of `kind` for people, sorted: the one list per kinds generation, handed on. */
function ownerTicks(kind: string, kinds: KindsLookup): string[] {
	// Never changed, as every value handed to Chord; the schema's static type is mutable only because its builders
	// write it.
	return kinds.peopleTicksOf(kind) as string[];
}

/** Whether two answers say the same: field by field. */
export function sameAnswer(a: Answer | undefined, b: Answer | undefined): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined || a.kind !== b.kind || a.version !== b.version) return false;
	if (a.depth !== b.depth || a.name !== b.name) return false;
	if (a.familyMember !== b.familyMember || a.memberVersion !== b.memberVersion) return false;
	if (a.memberFingerprint !== b.memberFingerprint) return false;
	if (a.archived !== b.archived || !sameApp(a.app, b.app)) return false;
	if (a.makes !== b.makes && (a.makes === undefined || b.makes === undefined || !sameMakes(a.makes, b.makes))) {
		return false;
	}
	return sameNames(a.ticks, b.ticks) && sameNames(a.above ?? NO_NAMES, b.above ?? NO_NAMES);
}

/** Whether two answers' inherited apps say the same: field by field. */
function sameApp(a: AppInfo | null | undefined, b: AppInfo | null | undefined): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined || a === null || b === null) return false;
	if (a.view !== b.view || a.familyMember !== b.familyMember || a.workspace !== b.workspace) return false;
	return a.highest === b.highest && sameNames(a.between, b.between);
}

const NO_NAMES: readonly string[] = [];

/** Whether two sorted lists of names are the same, name by name. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
}
