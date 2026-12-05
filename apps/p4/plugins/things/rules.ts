// The rules of access, without any state (target §8, §11; ERNDL-1142): what a workspace ends up with, from what the
// workspace above ends up with and its own entries (rules 1 to 3), whom a caller counts as there (rule 4), and their
// answer for one thing (rule 5), over tick rows of one tick each (item 112). Ticks add up over every party a caller
// counts as (item 106: no precedence); at least one tick lets a party in (decision 146: no `@open`). Two rules keep one
// caller from something, each one function: a tick withheld from a person or one session's agent is withheld from them
// by every route (`takenFromNamed`), and a people switch naming a person hides them by every route (`hiddenHere`). The
// World (`world.ts`) computes with these and nothing else. Three more keep or give (ERNDL-1247's, target §10, §11): a
// tick withheld on the Agents row here or above vetoes it for every agent route (`vetoed`: a named agent's row and an
// agent maker's count for nothing under it); the owner's route can be withheld like anyone's (`takenFromNamed` of
// their person), but never their Manage ticks on a workspace; and a person in a workspace's own Guests group counts
// there as that group only, never Everyone, its route the kind's `guests` defaults with the group's own rows (given
// ones added, withheld ones taken away, a default included), each tick only as far as Everyone has it in effect there.
// A workspace's own Make ticks are kept apart for `makes` (`makes.ts`).

import type {
	ItemKey,
	KindName,
	PartyKey,
	Static,
	ThingId,
	ThingOrWorkspaceId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Answer as AnswerSchema } from "./contract.server.ts";
import type { TickFor } from "./contract.ts";
import {
	AGENTS,
	EVERYONE,
	itemPartyKey,
	type Party,
	partyItemKey,
	type Source,
	thingItemKey,
	WORKSPACE_KIND,
} from "./contract.ts";
import type { Stacking } from "./kind.ts";
import { isMakeTick, type MakeRows, sameMakes } from "./makes.ts";

/** Whether party key `key` names a person, a group or one session's agent (everyone here and the agents are lines). */
export function isNamedParty(key: PartyKey): boolean {
	return key.startsWith("person/") || key.startsWith("group/") || key.startsWith("agent/");
}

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
export type TickEntry<T extends ThingOrWorkspaceId = ThingOrWorkspaceId> = {
	readonly thing: T;
	readonly partyKey: PartyKey;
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
	/** The workspace: also the id of its own thing, whose grants are written here (item 88). */
	readonly workspace: WorkspaceId;
	/** Its workspace kind (its line's). */
	readonly kind: KindName;
	/** Its name (its line's). */
	readonly name: string;
	/** The workspace above (`""`: none, the root). */
	readonly parent: WorkspaceId;
	readonly showsThings: boolean;
	readonly showsPeople: boolean;
	/** The things linked here, each with its kind (their names are the things' rows, read when an answer names one). */
	readonly links: ReadonlyMap<ThingId, KindName>;
	/** The parties put in here. */
	readonly members: ReadonlySet<PartyKey>;
	/** By item key: whether that thing or party from above is shown here. */
	readonly switches: ReadonlyMap<ItemKey, boolean>;
	/** The tick rows written here on other things. */
	readonly ticks: readonly TickEntry<ThingId>[];
	/** The tick rows written here on the workspace's own thing (item 88), Make ticks among them. */
	readonly ownTicks: readonly TickEntry<WorkspaceId>[];
};

/**
 * What one thing available in a workspace gives: its kind, the parties let in with their ticks, and what is withheld
 * from persons and named agents.
 */
export type ThingHere = {
	readonly kind: KindName;
	/** The workspace it is linked in, whose grants apply (the nearest link at or above). */
	readonly at: WorkspaceId;
	readonly ticks: ReadonlyMap<PartyKey, ReadonlySet<string>>;
	/** The ticks rows at or below the link withhold from a person or a named agent by every route (item 106). */
	readonly takenFromNamed: ReadonlyMap<PartyKey, ReadonlySet<string>>;
	/**
	 * The ticks rows at or below the link withhold on a group's row: what a Guests group's route loses of its kind's
	 * guest defaults, which are no rows (a given row's tick leaves `ticks` itself).
	 */
	readonly groupsWithheld: ReadonlyMap<PartyKey, ReadonlySet<string>>;
	/** The ticks withheld on the Agents row at or below the link: no agent route gives them (ERNDL-1247). */
	readonly vetoed: ReadonlySet<string>;
};

/**
 * What the workspace's own thing gives here (item 88: its own grants, written at itself, count here only and never come
 * down): as a thing linked here, and its Make ticks given and withheld per party (`makes.ts`).
 */
export type OwnHere = ThingHere & { readonly workspace: WorkspaceId; readonly make: MakeRows };

/**
 * What a workspace ends up with: the things available, the parties present, the persons hidden by every route, and its
 * own thing (none above the root and for a workspace that is gone).
 */
export type WorkspaceAccess = {
	readonly things: ReadonlyMap<ThingId, ThingHere>;
	readonly present: ReadonlySet<PartyKey>;
	readonly hidden: ReadonlySet<PartyKey>;
	readonly own: OwnHere | undefined;
};

/**
 * What the rules need of the kinds, as their plugins registered them: whom a kind's tick is for (`undefined`: no such
 * tick), all its ticks, its contract's version (0 for a kind no plugin registers), and how several combine.
 */
export type KindsLookup = {
	tickFor(kind: KindName, tick: string): TickFor | undefined;
	ticksOf(kind: KindName): readonly string[];
	/** Its ticks for people (`people` or `all`), sorted: what an owner gets. */
	peopleTicksOf(kind: KindName): readonly string[];
	/** The ticks of the kind that `tick` gives, directly or through another (Chord's ticks giving ticks). */
	givenBy(kind: KindName, tick: string): ReadonlySet<string>;
	versionOf(kind: KindName): number;
	/** The ticks a workspace's Guests group starts with on a thing of the kind (its guests defaults). */
	guestsOf(kind: KindName): readonly string[];
	/** How several things of the kind reaching one workspace combine (`all` for a kind no plugin registers). */
	stackingOf(kind: KindName): Stacking;
	/** The interface it implements as registered now (`""`: none, or a kind no plugin registers; target §7). */
	interfaceOf(kind: KindName): KindName;
};

/**
 * A person's entries: the owner flag, and their groups (party key, outside, and whether it is a workspace's own Guests
 * group: an outside group a workspace manages).
 */
export type PersonEntries = {
	readonly owner: boolean;
	readonly groups: readonly { readonly partyKey: PartyKey; readonly outside: boolean; readonly guests: boolean }[];
};

/**
 * Whom a caller counts as in a workspace: their counted parties, split once into the Guests groups among them (each
 * one's route is capped by Everyone's: `guestRoute`) and the rest (`plain`, whose rows count as they are), their own
 * named party, a person's person or an agent's session agent (the ticks withheld from it apply whatever route they are
 * counted by), and whether they are an agent (the Agents row's veto applies).
 */
export type Counted = {
	readonly parties: readonly PartyKey[];
	readonly plain: readonly PartyKey[];
	readonly named: PartyKey | undefined;
	readonly guests: readonly PartyKey[];
	readonly agent: boolean;
};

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
};

/** No Guests groups: whom anyone but a guest counts through. */
export const NO_GUEST_GROUPS: readonly PartyKey[] = [];

/** Counts as nothing. */
export const NOBODY: Counted = { parties: [], plain: [], named: undefined, guests: NO_GUEST_GROUPS, agent: false };

const NO_TICKS: ReadonlyMap<PartyKey, ReadonlySet<string>> = new Map();
const NO_NAMES_SET: ReadonlySet<string> = new Set();

/**
 * What a workspace ends up with (rules 1 to 3): shares with `above` whatever its own entries leave as it is; its own
 * thing `ownThing` (what `ownHere` makes of `own`, which the index keeps while `own` stands).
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
	const here = new Map<ThingId, ThingHere>();
	for (const [thing, given] of above) {
		if (own.switches.get(thingItemKey(thing)) ?? own.showsThings) here.set(thing, given);
	}
	const giving = new Map<ThingId, TickEntry<ThingId>[]>();
	for (const grant of own.ticks) {
		if (!grant.gives) continue;
		const thing = grant.thing;
		if (!own.links.has(thing)) continue;
		const list = giving.get(thing);
		if (list === undefined) giving.set(thing, [grant]);
		else list.push(grant);
	}
	for (const [thing, kind] of own.links)
		here.set(thing, linkedHere(kind, own.workspace, giving.get(thing) ?? [], kinds));
	dropFarther(here, own, kinds);
	// The withheld rows of each thing applied at once: one copy per thing, however many rows (a wide workspace).
	const withholding = new Map<ThingId, TickEntry<ThingId>[]>();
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
function dropFarther(here: Map<ThingId, ThingHere>, own: WorkspaceEntries, kinds: KindsLookup): void {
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
	return ownHereOf(own.workspace, own.ownTicks, kinds, make);
}

/** The own thing of workspace `workspace`, from its own tick rows `ownTicks` (see `ownHere`). */
export function ownHereOf(
	workspace: WorkspaceId,
	ownTicks: readonly TickEntry[],
	kinds: KindsLookup,
	make: MakeRows = makeRowsOf(ownTicks),
): OwnHere {
	const rows = ownTicks.filter((row) => !isMakeTick(row.tick));
	const given = linkedHere(
		WORKSPACE_KIND,
		workspace,
		rows.filter((row) => row.gives),
		kinds,
	);
	const withholding = rows.filter((row) => !row.gives);
	const thing = withholding.length === 0 ? given : withheld(given, withholding);
	return { ...thing, workspace, make };
}

/**
 * What one thing of `kind` gives in workspace `at` from the tick rows written there on it, `rows`: linked there, its
 * giving rows (`above` undefined); else what comes down from above (`above`), its giving rows counting for nothing;
 * either way less what its withholding rows withhold (rules 1 and 2 for one thing: a Who may cell's routes, the cell's
 * own row left out).
 */
export function thingHereOf(
	above: ThingHere | undefined,
	kind: KindName,
	at: WorkspaceId,
	rows: readonly TickEntry[],
	kinds: KindsLookup,
): ThingHere {
	const base =
		above ??
		linkedHere(
			kind,
			at,
			rows.filter((row) => row.gives),
			kinds,
		);
	const withholding = rows.filter((row) => !row.gives);
	return withholding.length === 0 ? base : withheld(base, withholding);
}

/** The Make ticks among `rows` (a workspace's own), given and withheld per party. */
export function makeRowsOf(rows: readonly TickEntry[]): MakeRows {
	const given = new Map<PartyKey, Set<string>>();
	const withheld = new Map<PartyKey, Set<string>>();
	for (const { partyKey, tick, gives } of rows) {
		if (!isMakeTick(tick)) continue;
		const into = gives ? given : withheld;
		into.set(partyKey, (into.get(partyKey) ?? new Set<string>()).add(tick));
	}
	return { given, withheld };
}

/**
 * A thing linked here: the parties its giving rows written here (`ticks`) let in, each with its ticks (nothing below
 * a link adds). A row counts when its tick is one of the kind's, for its party's audience.
 */
function linkedHere(kind: KindName, at: WorkspaceId, grants: readonly TickEntry[], kinds: KindsLookup): ThingHere {
	const ticks = new Map<PartyKey, Set<string>>();
	for (const grant of grants) {
		if (!isFor(kinds.tickFor(kind, grant.tick), grant.audience)) continue;
		const own = ticks.get(grant.partyKey) ?? new Set<string>();
		ticks.set(grant.partyKey, own.add(grant.tick));
	}
	return {
		kind,
		at,
		ticks: ticks.size === 0 ? NO_TICKS : ticks,
		takenFromNamed: NO_TICKS,
		groupsWithheld: NO_TICKS,
		vetoed: NO_NAMES_SET,
	};
}

/** Whether a tick for `forWhom` counts for a party of `audience` (an unknown tick counts for nobody). */
export function isFor(forWhom: TickFor | undefined, audience: Audience): boolean {
	return forWhom === "all" || forWhom === audience;
}

/**
 * `given` with the withheld ticks of `rows` applied: each row's party loses its tick, a person's or a named agent's
 * also by every route (`withheldFromNamed`), a group's kept for its Guests route (`groupsWithheld`), and the Agents
 * row's from every agent route (`vetoed`); a new value whenever anything changes. The maps and sets of `given` may be
 * shared with the workspace above, so they are copied once, never changed.
 */
function withheld(given: ThingHere, rows: readonly TickEntry[]): ThingHere {
	let ticks: Map<PartyKey, ReadonlySet<string>> | undefined;
	let named: Map<PartyKey, ReadonlySet<string>> | undefined;
	let groups: Map<PartyKey, ReadonlySet<string>> | undefined;
	let vetoed: Set<string> | undefined;
	for (const { partyKey, tick } of rows) {
		if (partyKey.startsWith("group/")) {
			const taken = (groups ?? given.groupsWithheld).get(partyKey);
			if (taken?.has(tick) !== true) {
				groups ??= new Map(given.groupsWithheld);
				groups.set(partyKey, new Set([...(taken ?? []), tick]));
			}
		}
		if (partyKey === AGENTS && !(vetoed ?? given.vetoed).has(tick)) {
			vetoed ??= new Set(given.vetoed);
			vetoed.add(tick);
		}
		const before = (ticks ?? given.ticks).get(partyKey);
		if (before?.has(tick) === true) {
			ticks ??= new Map(given.ticks);
			const left = new Set([...before].filter((each) => each !== tick));
			if (left.size === 0) ticks.delete(partyKey);
			else ticks.set(partyKey, left);
		}
		if (withheldFromNamed(partyKey)) {
			const taken = (named ?? given.takenFromNamed).get(partyKey);
			if (taken?.has(tick) === true) continue;
			named ??= new Map(given.takenFromNamed);
			named.set(partyKey, new Set([...(taken ?? []), tick]));
		}
	}
	if (ticks === undefined && named === undefined && groups === undefined && vetoed === undefined) return given;
	return {
		...given,
		ticks: ticks ?? given.ticks,
		takenFromNamed: named ?? given.takenFromNamed,
		groupsWithheld: groups ?? given.groupsWithheld,
		vetoed: vetoed ?? given.vetoed,
	};
}

/**
 * Item 106: whether a tick withheld from `partyKey` is withheld from it by every route: a person (their own entry, their
 * groups', everyone's), whether or not they are put in by name, and one session's agent (its own entry, the agents').
 * Answering false would withhold it from their own entry only.
 */
function withheldFromNamed(partyKey: PartyKey): boolean {
	return partyKey.startsWith("person/") || partyKey.startsWith("agent/");
}

/**
 * Rule 3: the parties present here: its members, and those present above that are shown here (the switch naming them,
 * else the workspace's people default).
 */
function partiesHere(above: ReadonlySet<PartyKey>, own: WorkspaceEntries): ReadonlySet<PartyKey> {
	if (own.showsPeople && own.members.size === 0 && own.switches.size === 0) return above;
	const here = new Set(own.members);
	for (const partyKey of above) if (own.switches.get(partyItemKey(partyKey)) ?? own.showsPeople) here.add(partyKey);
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
		.filter(([item, shown]) => !shown && item.startsWith("person/"))
		.map(([item]) => itemPartyKey(item))
		.filter((person) => !own.members.has(person) && !above.has(person));
	if (put.length === 0 && hides.length === 0) return above;
	const hidden = new Set(above);
	for (const person of put) hidden.delete(person);
	for (const person of hides) hidden.add(person);
	return hidden;
}

/**
 * Rule 4 for a person: themself if their person is present (or through a Guests group: a row naming them counts as
 * anyone's), each of their groups present, and everyone if present as themself or through a group that is not outside
 * (a Guests group is outside: its members never count as everyone). A person hidden here counts as nothing.
 */
export function personCounts(access: WorkspaceAccess, person: PartyKey, entries: PersonEntries): Counted {
	if (access.hidden.has(person)) return NOBODY;
	const self = access.present.has(person);
	const parties: PartyKey[] = self ? [person] : [];
	// Split as they are found: every answer read for this counting walks the plain parties and the Guests groups apart.
	const plain: PartyKey[] = self ? [person] : [];
	let partOfEveryone = self;
	let guests: PartyKey[] | undefined;
	for (const group of entries.groups) {
		if (!access.present.has(group.partyKey)) continue;
		parties.push(group.partyKey);
		if (!group.outside) partOfEveryone = true;
		if (!group.guests) {
			plain.push(group.partyKey);
			continue;
		}
		guests ??= [];
		guests.push(group.partyKey);
	}
	// A guest's own rows count on their own (a Draw given by name), as anyone's do; only Everyone's never reach them.
	if (guests !== undefined && !self) {
		parties.push(person);
		plain.push(person);
	}
	if (partOfEveryone) {
		parties.push(EVERYONE);
		plain.push(EVERYONE);
	}
	if (parties.length === 0) return NOBODY;
	return { parties, plain, named: person, guests: guests ?? NO_GUEST_GROUPS, agent: false };
}

/**
 * Rules 3 and 4 at one workspace for one viewer, read by key (a list's admission of a workspace's line, which builds no
 * entries): whether one of `parties` (a person's own first, when `person`) is present there, from `above` (what the
 * workspace above ends up with) and the workspace's own rows asked one party at a time (`member`: put in here; `shown`:
 * its switch here, `undefined` for none) with its people default `showsPeople`; a person hidden here (item 106: from
 * above unless put in here, or by a switch here) counts as nothing. The same as `partiesHere` and `hiddenHere` followed
 * by `personCounts` (the view oracle checks it against the reference model's answers).
 */
export function countsAt(
	above: WorkspaceAccess,
	showsPeople: boolean,
	parties: readonly PartyKey[],
	person: boolean,
	member: (partyKey: PartyKey) => boolean,
	shown: (partyKey: PartyKey) => boolean | undefined,
): boolean {
	if (above === GONE) return false;
	if (person) {
		const self = parties[0]!;
		if (!member(self) && (above.hidden.has(self) || shown(self) === false)) return false;
	}
	return parties.some(
		(partyKey) => member(partyKey) || (above.present.has(partyKey) && (shown(partyKey) ?? showsPeople)),
	);
}

/**
 * What people see of people (ERNDL-1247 §5, target §10): a person counting somewhere only through a Guests group (no
 * route makes them part of everyone there) sees no other members there and no group's members; an agent's view of
 * parties is its session's. Every people list filters by it before it reads a label.
 */
export function seesPeople(counted: Counted): boolean {
	return counted.agent || counted.parties.includes(EVERYONE);
}

/**
 * The management listing's rule (target §14): a Hide, Link or Manage ticks holder in a workspace (`ticks`, their own
 * answer there) gets a bare row for everything linked or coming down there.
 */
export function getsListing(ticks: readonly string[]): boolean {
	return ticks.includes("hide") || ticks.includes("link") || ticks.includes("manageTicks");
}

/** Rule 4 for an agent: its named party and the agents, if its named party is present. */
export function agentCounts(access: WorkspaceAccess, agent: PartyKey): Counted {
	if (!access.present.has(agent)) return NOBODY;
	const parties = [agent, AGENTS];
	return { parties, plain: parties, named: agent, guests: NO_GUEST_GROUPS, agent: true };
}

/**
 * Rule 5 (not for an owner): the union of the ticks of every counted party here (a Guests group's capped by Everyone's:
 * `guestRoute`), less what is withheld from the caller's named party and, for an agent, what the Agents row vetoes;
 * `undefined` when that leaves no tick (decision 146: at least one tick lets a party in).
 */
export function answerOf(
	given: ThingHere,
	counted: Counted,
	kinds: KindsLookup,
	depth: number,
	facts: Answered,
): Answer | undefined {
	const union = tickUnion(given, counted, kinds.guestsOf(given.kind), kinds);
	if (union.size === 0) return undefined;
	return answer(given.kind, kinds, union, depth, facts);
}

/**
 * The ticks `counted` gets of `given` (a thing, or a workspace's own thing): every counted party's, each Guests group's
 * capped by Everyone's (`guestRoute`, starting from `guests`, the kind's guests defaults), less the named party's
 * withheld ticks and, for an agent, the vetoed ones.
 */
function tickUnion(given: ThingHere, counted: Counted, guests: readonly string[], kinds: KindsLookup): Set<string> {
	const taken = counted.named === undefined ? undefined : given.takenFromNamed.get(counted.named);
	const union = new Set<string>();
	const add = (tick: string) => {
		if (taken?.has(tick) !== true && !(counted.agent && given.vetoed.has(tick))) union.add(tick);
	};
	const guestGroups = counted.guests;
	for (const party of counted.plain) for (const tick of given.ticks.get(party) ?? []) add(tick);
	if (guestGroups.length === 0) return union;
	// Everyone's route, read once for every Guests group: the cap.
	const everyone = everyoneHas(given, kinds);
	for (const group of guestGroups) for (const tick of guestRoute(given, group, guests, everyone)) add(tick);
	return union;
}

/** What Everyone here has in effect of `given`: its route's ticks with every tick they give (a guest's cap). */
export function everyoneHas(given: ThingHere, kinds: KindsLookup): ReadonlySet<string> {
	return effectiveTicks(given.kind, given.ticks.get(EVERYONE) ?? NO_NAMES_SET, kinds);
}

/**
 * What Guests group `group` gets of `given` (its rows capped by Everyone here, target §11): its given rows' ticks and
 * the kind's guest defaults `guests` less what its rows withhold, each kept only where `everyone` (`everyoneHas`) has
 * it: with Write given to Everyone, a ✕ on Everyone's Read leaves the guests Read.
 */
export function guestRoute(
	given: ThingHere,
	group: PartyKey,
	guests: readonly string[],
	everyone: ReadonlySet<string>,
): ReadonlySet<string> {
	const own = given.ticks.get(group) ?? NO_NAMES_SET;
	const withheld = given.groupsWithheld.get(group) ?? NO_NAMES_SET;
	const route = new Set<string>();
	for (const tick of own) if (everyone.has(tick)) route.add(tick);
	for (const tick of guests) if (!withheld.has(tick) && everyone.has(tick)) route.add(tick);
	return route;
}

/** What an answer says of a thing beyond its ticks and its kind's data: its name (every reference's). */
export type Answered = { readonly name: string };

/**
 * The answer of `ticks` on a thing of `kind`, `depth` above, with `facts`' answered fields (its facts carry more) and
 * its kind's interface as registered now (target §7). Its ticks are `ticks` with every tick each gives (the kind's tick
 * graph, `givenBy`): an answer read as data is complete, as a reference's `granted` is.
 */
function answer(kind: KindName, kinds: KindsLookup, ticks: Iterable<string>, depth: number, facts: Answered): Answer {
	const closed = [...effectiveTicks(kind, ticks, kinds)].sort();
	return {
		kind,
		version: kinds.versionOf(kind),
		ticks: closed,
		depth,
		name: facts.name,
		implements: kinds.interfaceOf(kind),
	};
}

/**
 * Rule 5 on a workspace's own thing (item 88): a counted caller is let in with zero ticks (target §1: a workspace lets
 * in everyone present), with the workspace ticks of their counted parties (a Guests group's capped by Everyone's,
 * `guests` the workspace kind's guests defaults) less what is withheld from their named party and, for an agent, what
 * the Agents row vetoes; `undefined` when they are not counted here.
 */
export function ownAnswerOf(
	own: OwnHere,
	counted: Counted,
	kinds: KindsLookup,
	guests: readonly string[],
	facts: Answered,
): Answer | undefined {
	if (counted.parties.length === 0) return undefined;
	return answer(own.kind, kinds, tickUnion(own, counted, guests, kinds), 0, facts);
}

/**
 * Rule 5 for an owner (items 78, 99): every tick of the kind meant for people (`people` or `all`), none for agents
 * only, less what is withheld from the owner's person here (`taken`, the owner route withheld like anyone's);
 * `undefined` for a kind with no people tick (target §3: nobody is let in on it as a person, the owner included) and
 * when every one is withheld.
 */
export function ownerAnswer(
	kind: KindName,
	kinds: KindsLookup,
	depth: number,
	facts: Answered,
	taken: ReadonlySet<string> | undefined,
): Answer | undefined {
	const ticks = taken === undefined ? ownerTicks(kind, kinds) : ownerTicks(kind, kinds).filter((t) => !taken.has(t));
	return ticks.length === 0 ? undefined : answer(kind, kinds, ticks, depth, facts);
}

/**
 * Rule 5 for an owner on a workspace's own thing: every workspace tick (they are for all), present or not, less what is
 * withheld from the owner's person here (`taken`) but Manage ticks: an owner can always clear any ✕, their own too.
 */
export function ownerOwnAnswer(
	kind: KindName,
	kinds: KindsLookup,
	facts: Answered,
	taken: ReadonlySet<string> | undefined,
): Answer {
	const all = ownerTicks(kind, kinds);
	const ticks = taken === undefined ? all : all.filter((tick) => tick === MANAGE_TICKS || !taken.has(tick));
	return answer(kind, kinds, ticks, 0, facts);
}

/** The workspace tick that sets ticks: an owner's is never withheld. */
const MANAGE_TICKS = "manageTicks";

/** The ticks of `kind` for people, sorted (the kinds' list, read only: `answer` closes and copies it). */
function ownerTicks(kind: KindName, kinds: KindsLookup): string[] {
	// Never changed, as every value handed to Chord; the schema's static type is mutable only because its builders
	// write it.
	return kinds.peopleTicksOf(kind) as string[];
}

/**
 * The ticks `ticks` of a thing of `kind` come to with every tick each gives, directly or through another (Chord's
 * ticks giving ticks): what a party holding them may do (Who may's `effective`).
 */
export function effectiveTicks(kind: KindName, ticks: Iterable<string>, kinds: KindsLookup): ReadonlySet<string> {
	const effective = new Set(ticks);
	for (const tick of [...effective]) for (const given of kinds.givenBy(kind, tick)) effective.add(given);
	return effective;
}

/** Whether two answers say the same: field by field. */
export function sameAnswer(a: Answer | undefined, b: Answer | undefined): boolean {
	if (a === b) return true;
	if (a === undefined || b === undefined || a.kind !== b.kind || a.version !== b.version) return false;
	if (a.depth !== b.depth || a.name !== b.name) return false;
	if (a.implements !== b.implements) return false;
	if (a.makes !== b.makes && (a.makes === undefined || b.makes === undefined || !sameMakes(a.makes, b.makes))) {
		return false;
	}
	return sameNames(a.ticks, b.ticks) && sameNames(a.above ?? NO_NAMES, b.above ?? NO_NAMES);
}

const NO_NAMES: readonly string[] = [];

/** Whether two sorted lists of names are the same, name by name. */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, i) => name === b[i]);
}
