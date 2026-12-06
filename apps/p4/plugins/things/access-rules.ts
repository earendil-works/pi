// The access rules: the questions the things layer's rules answer about one state of the tables (`rules.ts` over
// `entries.ts`): what a caller gets for a thing in a workspace, whether a thing is available there at all, whom the
// picker offers, where a caller and a party meet, and whether a caller passes a group's manager check. One rule set,
// two readers: the World asks it over the caches as adopted, with its memos (`world.ts`); a write's step check asks it
// over the caches through its step (`tx.check`'s `read`: the group's earlier steps laid over them), with a memo that
// lives for that one check (`stepAccess`), never the World's (they follow adopted commits only). A check computes the
// target's path (each ancestor's links, members, switches and tick rows) and the caller's parties, never what is below.

import type {
	Context,
	GroupId,
	KindName,
	PartyKey,
	ThingId,
	ThingOrWorkspaceId,
	WorkspaceId,
	WorkspacePath,
} from "@earendil-works/p4/v1";
import type { Reads, WorkspaceLine } from "./caches.ts";
import type { Asker } from "./callers.ts";
import { AGENTS, asThing, type Caller, type ManagedBy, partyItemKey, partyKey } from "./contract.ts";
import { entriesOf, entriesOfRow, personOf } from "./entries.ts";
import type { Kinds } from "./lookup.ts";
import { type MakeCatalog, type MakeRows, type Makes, makesOf, NO_GUESTS, ownerMakesOf } from "./makes.ts";
import { thingsPlugin } from "./plugin.ts";
import {
	ABOVE_THE_ROOT,
	type Answer,
	accessHere,
	agentCounts,
	answerOf,
	type Counted,
	countsAt,
	GONE,
	type KindsLookup,
	NO_GUEST_GROUPS,
	NOBODY,
	type OwnHere,
	ownAnswerOf,
	ownerAnswer,
	ownerOwnAnswer,
	ownHere,
	type PersonEntries,
	personCounts,
	seesPeople,
	type ThingHere,
	type TickEntry,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "./rules.ts";
import { NO_PARENT } from "./tables.ts";

/** The telemetry names this module counts under, the things plugin's (target §2, "Names"). */
const WORLD_MAKES = thingsPlugin.id("world-makes");

/** What a caller may do with a group (`AccessRules.groupAccess`): change its members, see them, or nothing. */
export type GroupAccess = "change" | "see" | "none";

/**
 * Where `AccessRules.groupAccess` finds a caller meeting the group: at `meetings` (`Group`'s view, noting in `looked`
 * where its answer can change), or `met` (the caller has found the group present where they see people: `Locate`'s
 * route, its `Here`), with whom the caller counts as at each workspace counted so far in that `Locate` (`counts`, its
 * own workspace's from `Here`).
 */
export type GroupMeeting =
	| { readonly kind: "meetings"; readonly meetings: ReadonlySet<WorkspaceId>; readonly looked: Set<WorkspaceId> }
	| { readonly kind: "met"; readonly counts: Map<WorkspaceId, Counted> };

/**
 * What a check inside a write's commit asks (`tx.check`, through the access rules over the step's reads): the answer
 * a caller gets for a thing now, whether a thing is available in a workspace at all (not hidden on its way there), what
 * the picker offers, the group manager check; and the reads themselves.
 */
export type Asks = {
	readonly reads: Reads;
	/** Who `asker` is for one question (see `Who`). */
	who(asker: Asker): Who;
	/** The answer `asker` (a caller, or the Agents party) gets for `thing` in `workspace` now (`undefined`: nothing). */
	answer(workspace: WorkspaceId, thing: ThingOrWorkspaceId, asker: Asker): Answer | undefined;
	available(workspace: WorkspaceId, thing: ThingOrWorkspaceId): boolean;
	offering(who: Who): Offering;
	offers(offering: Offering, key: PartyKey): boolean;
	meetings(keys: readonly PartyKey[], partyKey: PartyKey): ReadonlySet<WorkspaceId>;
	/**
	 * Whether `caller` passes group `group`'s manager check now (target §10; the group view's `change`, not live): the
	 * server always; Manage people at the managing workspace itself for a workspace-managed group; an owner for one
	 * `people` manage; nobody here for a share's, a provider's or a plugin's. False for a group that doesn't exist.
	 */
	mayChange(group: GroupId, caller: Caller): boolean;
};

/**
 * Where the picker offers a caller parties from (`AccessRules.offering`): who they are, their places where they see
 * people (counts there as more than a guest: `seesPeople`) in path order, and the topmost of those.
 */
export type Offering = {
	readonly who: Who;
	readonly places: readonly WorkspaceLine[];
	readonly roots: readonly WorkspaceLine[];
};

/**
 * Who asks, as the rules read them once per question: the asker, a person's entries (two keyed reads per group, made
 * once per question), whether they get everything (an owner, the server), and a person's party key (whose withheld
 * rows take an owner's route too).
 */
export type Who = {
	readonly asker: Asker;
	readonly entries: PersonEntries | undefined;
	readonly everything: boolean;
	readonly personKey: PartyKey | undefined;
};

/**
 * The keys of the parties `who` counts as where they are put in: a person's own and their groups', an agent's named
 * party; none for the Agents party and the server (no member row names them).
 */
export function partyKeysOf(who: Who): readonly PartyKey[] {
	switch (who.asker.kind) {
		case "person":
			return [who.personKey!, ...who.entries!.groups.map(({ partyKey }) => partyKey)];
		case "agent":
			return [partyKey(who.asker)];
		default:
			return [];
	}
}

/**
 * What an asker's `makes` in a workspace were computed from: its own Make rows, the asker's counted parties there and
 * the catalog. While all three stand (by identity, the parties name by name) the `makes` are reused (a `Gives` view's).
 */
export type MakesBasis = {
	readonly make: MakeRows;
	readonly counted: Counted;
	readonly catalog: MakeCatalog;
	readonly makes: Makes;
};

/** Where a caller's `makes` are kept between questions (a `Gives` view's), or none for a one-shot question. */
export type MakesMemo = { makes: MakesBasis | undefined };

/** What the access rules read: the tables, the kinds and the Make catalog now, and what a workspace ends up with. */
export type AccessRulesSources = {
	readonly reads: Reads;
	readonly kinds: () => Kinds;
	readonly catalog: () => MakeCatalog;
	readonly accessOf: (workspace: WorkspaceId) => WorkspaceAccess;
	/** The grants a kind cannot read, reported once each (`entries.ts`). */
	readonly reported: Set<string>;
	/** What its own work (reports, counters) runs under. */
	readonly context: Context;
};

/** The Agents party as the rules count it everywhere (target §11): itself, no named party, under the Agents veto. */
const THE_AGENTS: Counted = {
	parties: [AGENTS],
	plain: [AGENTS],
	named: undefined,
	guests: NO_GUEST_GROUPS,
	agent: true,
};

/** The access rules over one read of the tables (see the file's head). */
export class AccessRules implements Asks {
	readonly reads: Reads;
	readonly #s: AccessRulesSources;

	constructor(sources: AccessRulesSources) {
		this.reads = sources.reads;
		this.#s = sources;
	}

	/** The Make catalog in use (the registered kinds as the Make rules read them). */
	catalog(): MakeCatalog {
		return this.#s.catalog();
	}

	/** What workspace `workspace` ends up with (rules 1 to 3). */
	accessOf(workspace: WorkspaceId): WorkspaceAccess {
		return this.#s.accessOf(workspace);
	}

	/** The answer `asker` gets for `thing` in `workspace` now (`undefined`: nothing). */
	answer(workspace: WorkspaceId, thing: ThingOrWorkspaceId, asker: Asker): Answer | undefined {
		const access = this.accessOf(workspace);
		const who = this.who(asker);
		const counted = who.everything ? NOBODY : this.counted(access, who);
		if (access.own?.workspace === thing) return this.ownAnswer(workspace, access, who, counted);
		// Not the workspace's own: a thing's id.
		const given = access.things.get(thing as ThingId);
		if (given === undefined) return undefined;
		return this.thingAnswer(thing, given, this.depths(workspace), who, counted, this.#s.kinds());
	}

	/** Whether `thing` is available in `workspace` at all (linked here or coming down, not hidden on its way). */
	available(workspace: WorkspaceId, thing: ThingOrWorkspaceId): boolean {
		// A workspace's own id is no thing available in it.
		return this.accessOf(workspace).things.has(thing as ThingId);
	}

	/**
	 * Whether `who` sees people in `workspace` (`seesPeople` of whom they count as there: more than a guest, through
	 * their person or a group that isn't outside, or as an agent), read by key as `presentAt` is: where the picker
	 * offers what is present.
	 */
	seesPeopleAt(workspace: WorkspaceId, who: Who): boolean {
		const { asker, entries } = who;
		switch (asker.kind) {
			case "person":
				return this.#countsAt(workspace, true, [
					who.personKey!,
					...entries!.groups.filter(({ outside }) => !outside).map(({ partyKey }) => partyKey),
				]);
			case "agent":
				return this.#countsAt(workspace, false, [partyKey(asker)]);
			default:
				return false;
		}
	}

	/**
	 * Whether `who` is present in `workspace` (let in on its own thing: counted there; an owner and the server wherever
	 * it exists), read by key (`#countsAt`). What names a session's agent (the hidden-names rule).
	 */
	presentAt(workspace: WorkspaceId, who: Who): boolean {
		return this.#countsAt(workspace, who.asker.kind === "person", who.everything ? undefined : partyKeysOf(who));
	}

	/**
	 * Whether `who`, whose party `partyKey` has a member row at `workspace` (the caller knows it: it read that row), is
	 * present there: rule 4 (`#countsAt`) over that party alone and, for a person, their own key first. O(1) keyed
	 * reads, never a search of the other parties: what the paths to presence read per member row.
	 */
	presentThroughMember(workspace: WorkspaceId, who: Who, partyKey: PartyKey): boolean {
		if (who.everything) return true;
		const person = who.asker.kind === "person";
		return this.#countsAt(workspace, person, person ? [who.personKey!, partyKey] : [partyKey]);
	}

	/**
	 * Where the picker offers `who` parties from (target §10): their parties' places (member rows) where they see
	 * people, in path order, and the topmost of them. Keyed reads of their member rows and lines.
	 */
	offering(who: Who): Offering {
		const places: WorkspaceLine[] = [];
		const seen = new Set<string>();
		for (const line of this.#linesOf(partyKeysOf(who))) {
			if (seen.has(line.workspace) || !this.seesPeopleAt(line.workspace, who)) continue;
			seen.add(line.workspace);
			places.push(line);
		}
		places.sort((a, b) => (a.pathText < b.pathText ? -1 : a.pathText > b.pathText ? 1 : 0));
		const roots: WorkspaceLine[] = [];
		// In path order a place below another comes right after it: one pass keeps the topmost.
		for (const line of places) {
			const last = roots.at(-1);
			if (last === undefined || !line.pathText.startsWith(last.pathText)) roots.push(line);
		}
		return { who, places, roots };
	}

	/**
	 * Whether the picker offers party `key` from `offering` (target §10): present (not hidden) somewhere the caller sees
	 * people, read by key, never by walking the region: at one of the topmost places (where it comes from above), at a
	 * workspace it is put in where the caller sees people, or at one of the caller's places below such a workspace
	 * (where it comes down to): a party present where the caller sees people is present at one of these.
	 */
	offers({ who, places, roots }: Offering, key: PartyKey): boolean {
		for (const root of roots) if (this.#countsAt(root.workspace, false, [key])) return true;
		for (const line of this.#linesOf([key])) {
			if (this.seesPeopleAt(line.workspace, who)) return true;
			for (let i = firstUnder(places, line.pathText); i < places.length; i++) {
				const place = places[i]!;
				if (!place.pathText.startsWith(line.pathText)) break;
				if (this.#countsAt(place.workspace, false, [key])) return true;
			}
		}
		return false;
	}

	/**
	 * Rule 4 at one workspace, read by key: whether one of `parties` (a person's own first, `person`) counts in
	 * `workspace`, from the parent's result and the workspace's own member and switch rows of those parties, never its
	 * entries (`countsAt`); `undefined`: anyone (an owner, the server) while the workspace exists.
	 */
	#countsAt(workspace: WorkspaceId, person: boolean, parties: readonly PartyKey[] | undefined): boolean {
		const line = this.reads.workspaces.get({ workspace });
		if (line === undefined) return false;
		const above = line.parent === NO_PARENT ? ABOVE_THE_ROOT : this.accessOf(line.parent);
		if (above === GONE) return false;
		if (parties === undefined) return true;
		const { members, switches } = this.reads;
		return countsAt(
			above,
			line.showsPeople,
			parties,
			person,
			(party) => members.get({ workspace, partyKey: party }) !== undefined,
			(party) => switches.get({ workspace, itemKey: partyItemKey(party) })?.shown,
		);
	}

	mayChange(group: GroupId, caller: Caller): boolean {
		if (caller.kind === "server") return true;
		const managedBy = this.reads.groups.get({ group })?.managedBy;
		return managedBy !== undefined && this.manages(managedBy, this.who(caller), new Set());
	}

	/**
	 * Where the party with key `partyKey` can be present for a caller whose parties have keys `keys`: for each workspace a
	 * party of the caller's is put in and each the party is put in, on one line, the deeper of the two. A party is
	 * present below where it is put in only where it is present all the way down, and so is the caller; so if they meet
	 * anywhere below that workspace, they meet there too. Keyed reads of their member rows and lines.
	 */
	meetings(keys: readonly PartyKey[], partyKey: PartyKey): ReadonlySet<WorkspaceId> {
		const roots = [...this.#linesOf(keys)];
		const entries = [...this.#linesOf([partyKey])];
		const meets = new Set<WorkspaceId>();
		for (const root of roots) {
			for (const entry of entries) {
				if (entry.pathText.startsWith(root.pathText)) meets.add(entry.workspace);
				else if (root.pathText.startsWith(entry.pathText)) meets.add(root.workspace);
			}
		}
		return meets;
	}

	/**
	 * The manager check (target §10): for a workspace-managed group, Manage people at the managing workspace itself;
	 * for one `people` manage, an owner; for a share's, a provider's or a plugin's, nobody here. Notes where it looked;
	 * with `counts`, reads whom `who` counts as at a workspace from it, adding what it counts (a caller judging several
	 * groups counts each workspace once).
	 */
	manages(managedBy: ManagedBy, who: Who, looked: Set<WorkspaceId>, counts?: Map<WorkspaceId, Counted>): boolean {
		switch (managedBy.kind) {
			case "workspace": {
				const { workspace } = managedBy;
				looked.add(workspace);
				const access = this.accessOf(workspace);
				if (access.own === undefined) return false;
				const line = this.reads.workspaces.get({ workspace })!;
				const counted = who.everything ? NOBODY : (counts?.get(workspace) ?? this.counted(access, who));
				counts?.set(workspace, counted);
				// The ticks alone, keyed: a check at each workspace of a path stays O(depth) (no walk above it).
				const guests = this.#s.catalog().workspaceKind(line.kind)?.guests ?? NO_GUESTS;
				return this.#ownTicks(access.own, line, who, counted, guests)?.ticks.includes("managePeople") === true;
			}
			case "people":
				return who.entries?.owner === true;
			default:
				return false;
		}
	}

	/**
	 * What `who` may do with group `group` (target §10), the one judgement `Group`'s admission and `Locate`'s route
	 * through a group share, for every principal: the server and its manager `change`; an agent that doesn't manage it
	 * (it has no person's entries) `none`; a person who is an owner, a member, or one it is present for where they meet
	 * and who sees people there `see` (a guest sees no group's members), else `none`. Where they meet is `meeting`'s:
	 * `Group`'s view looks at its meetings (where their lines and the group's meet) and notes in `looked` where its
	 * answer can change (the meeting that gave `see`, else every one); `Locate` has met them already (`met`: the group
	 * present where the caller sees people): a person then sees the members with no scan of their groups, and the
	 * manager check reads the counts `met` carries (each workspace counted once per `Locate`). `none` for a group that
	 * doesn't exist.
	 */
	groupAccess(group: GroupId, who: Who, meeting: GroupMeeting): GroupAccess {
		const managedBy = this.reads.groups.get({ group })?.managedBy;
		if (managedBy === undefined) return "none";
		if (who.asker.kind === "server") return "change";
		// `met` keeps no notes (the manager check's go to a set of its own: a shared one would grow), and counts each
		// workspace once per `Locate` through the counts it carries.
		const [looked, counts] =
			meeting.kind === "met" ? [new Set<WorkspaceId>(), meeting.counts] : [meeting.looked, undefined];
		if (this.manages(managedBy, who, looked, counts)) return "change";
		const entries = who.entries;
		if (entries === undefined) return "none";
		if (meeting.kind === "met") return "see";
		const target = partyKey({ kind: "group", group });
		if (entries.owner || entries.groups.some(({ partyKey }) => partyKey === target)) return "see";
		for (const at of meeting.meetings) {
			const access = this.accessOf(at);
			if (access.present.has(target) && seesPeople(this.counted(access, who))) {
				meeting.looked.add(at);
				return "see";
			}
		}
		for (const at of meeting.meetings) meeting.looked.add(at);
		return "none";
	}

	/** Who `asker` is for one question: a person's entries read once; an owner and the server get everything. */
	who(asker: Asker): Who {
		if (asker.kind !== "person") {
			return { asker, entries: undefined, everything: asker.kind === "server", personKey: undefined };
		}
		const entries = personOf(this.reads, asker.person);
		return { asker, entries, everything: entries.owner, personKey: partyKey(asker) };
	}

	/** Rule 4: whom `who` counts as in a workspace with `access` (the Agents party everywhere: itself). */
	counted(access: WorkspaceAccess, who: Who): Counted {
		const { asker } = who;
		switch (asker.kind) {
			case "person":
				return personCounts(access, who.personKey!, who.entries!);
			case "agent":
				return agentCounts(access, partyKey(asker));
			case "agents":
				return THE_AGENTS;
			case "server":
				return NOBODY;
		}
	}

	/**
	 * The answer for `thing`, available as `given` in a workspace whose ancestors are at `depths`: an owner's (and the
	 * server's) every tick for people, less what is withheld from the owner's person, anyone else's what `counted`
	 * gives; its name from the cache.
	 */
	thingAnswer(
		thing: ThingOrWorkspaceId,
		given: ThingHere,
		depths: ReadonlyMap<WorkspaceId, number>,
		who: Who,
		counted: Counted,
		kinds: KindsLookup,
	): Answer | undefined {
		const depth = depths.get(given.at) ?? 0;
		const row = this.reads.things.get({ thing: asThing(thing) });
		// A link's thing is there in the same commit (the store writes both); a thing gone is answered for by nobody.
		if (row === undefined) return undefined;
		if (!who.everything) {
			return answerOf(given, counted, kinds, depth, row);
		}
		const taken = who.personKey === undefined ? undefined : given.takenFromNamed.get(who.personKey);
		return ownerAnswer(given.kind, kinds, depth, row, taken);
	}

	/** How far above `workspace` each of its ancestors is: itself 0, its parent 1, ... */
	depths(workspace: WorkspaceId): ReadonlyMap<WorkspaceId, number> {
		const depths = new Map<WorkspaceId, number>();
		for (
			let at = workspace, depth = 0;
			at !== NO_PARENT;
			at = this.reads.workspaces.get({ workspace: at })?.parent ?? NO_PARENT, depth++
		) {
			depths.set(at, depth);
		}
		return depths;
	}

	/**
	 * The answer `who` gets on workspace `workspace`'s own thing (its `access`'s), `counted` there: an owner's and the
	 * server's every workspace tick (less the owner's withheld ones but Manage ticks), anyone else's as their parties
	 * give it, present or not let in; with the workspaces above it they are present in (item 96), what they may make
	 * there (reused from `memo` while its basis stands).
	 */
	ownAnswer(
		workspace: WorkspaceId,
		access: WorkspaceAccess,
		who: Who,
		counted: Counted,
		memo?: MakesMemo,
	): Answer | undefined {
		const own = access.own!;
		const line = this.reads.workspaces.get({ workspace })!;
		const catalog = this.#s.catalog();
		const guests = catalog.workspaceKind(line.kind)?.guests ?? NO_GUESTS;
		const answer = this.#ownTicks(own, line, who, counted, guests);
		if (answer === undefined) return undefined;
		const makes = who.everything
			? ownerMakesOf(
					catalog,
					line.kind,
					who.personKey === undefined ? undefined : own.make.withheld.get(who.personKey),
				)
			: this.#makes(own, who, counted, line.kind, catalog, guests, memo);
		const above: WorkspaceId[] = [];
		for (let at = line.parent; at !== NO_PARENT; ) {
			if (who.everything || this.counted(this.accessOf(at), who).parties.length > 0) above.push(at);
			at = this.reads.workspaces.get({ workspace: at })!.parent;
		}
		return { ...answer, above, makes };
	}

	/**
	 * The ticks `who` (counted as `counted`) holds on a workspace's own thing `own` (its line `line`), with nothing
	 * around them (no workspaces above, no makes): an owner's and the server's every workspace tick but
	 * their withheld ones (Manage ticks always), anyone else's as their parties give them (`guests` the workspace
	 * kind's guests defaults), the Agents party's with what they give.
	 */
	#ownTicks(
		own: OwnHere,
		line: WorkspaceLine,
		who: Who,
		counted: Counted,
		guests: readonly string[],
	): Answer | undefined {
		const kinds = this.#s.kinds();
		if (who.everything) {
			const taken = who.personKey === undefined ? undefined : own.takenFromNamed.get(who.personKey);
			return ownerOwnAnswer(own.kind, kinds, line, taken);
		}
		return ownAnswerOf(own, counted, kinds, guests, line);
	}

	/**
	 * What `who`, counted as `counted` in a workspace of workspace kind `here` with own thing `own`, may make there:
	 * `memo`'s while its basis (its own Make rows, those parties, that catalog) stands, else computed and kept there.
	 */
	#makes(
		own: OwnHere,
		who: Who,
		counted: Counted,
		here: KindName,
		catalog: MakeCatalog,
		guests: readonly string[],
		memo: MakesMemo | undefined,
	): Makes {
		const basis = memo?.makes;
		if (
			basis !== undefined &&
			basis.make === own.make &&
			basis.catalog === catalog &&
			sameCounted(basis.counted, counted)
		) {
			return basis.makes;
		}
		const maker = who.asker.kind === "agent" || who.asker.kind === "agents" ? "agent" : "person";
		const makes = makesOf(own.make, counted, maker, here, catalog, guests);
		if (memo !== undefined) memo.makes = { make: own.make, counted, catalog, makes };
		this.#s.context.telemetry.metrics?.counter(WORLD_MAKES).add(1);
		return makes;
	}

	/** The tick rows written in `workspace` on `thing`, each tick read at its kind's current version (`entries.ts`). */
	ticksAt(workspace: WorkspaceId, thing: ThingOrWorkspaceId): TickEntry[] {
		const kinds = this.#s.kinds();
		const entries: TickEntry[] = [];
		for (const row of this.reads.ticks.index("at").get(workspace, thing).values()) {
			entries.push(...entriesOfRow(row, kinds, this.#s.reported, this.#s.context));
		}
		return entries;
	}

	/**
	 * The lines of the workspaces the parties with keys `keys` are put in (gone ones left out), read one at a time: a
	 * caller that stops at the first that decides (`offers`) reads no other (a person put into thousands of sessions).
	 */
	*#linesOf(keys: readonly PartyKey[]): Generator<WorkspaceLine> {
		for (const key of keys) {
			for (const { workspace } of this.reads.members.index("byParty").get(key).values()) {
				const line = this.reads.workspaces.get({ workspace });
				if (line !== undefined) yield line;
			}
		}
	}
}

/**
 * What workspace `id` ends up with, computed from its entries and its parent's result (`accessOf`), its own thing made
 * by `ownOf`; `undefined` when it does not exist. The one computation the World memoizes and a check runs anew.
 */
export function computeAccess(
	reads: Reads,
	id: WorkspaceId,
	kinds: Kinds,
	accessOf: (workspace: WorkspaceId) => WorkspaceAccess,
	ownOf: (entries: WorkspaceEntries) => OwnHere,
	reported: Set<string>,
	context: Context,
): { readonly access: WorkspaceAccess; readonly parent: WorkspaceId } | undefined {
	const entries = entriesOf(reads, id, kinds, reported, context);
	if (entries === undefined) return undefined;
	const above = entries.parent === NO_PARENT ? ABOVE_THE_ROOT : accessOf(entries.parent);
	return { access: accessHere(above, entries, kinds, ownOf(entries)), parent: entries.parent };
}

/**
 * A step check's `accessOf` over `reads`: each workspace on the paths it asks about computed once, kept for that one
 * check (a workspace that does not exist, or whose line above is cut, gives nothing).
 */
export function stepAccess(
	reads: Reads,
	kinds: Kinds,
	reported: Set<string>,
	context: Context,
): (workspace: WorkspaceId) => WorkspaceAccess {
	const known = new Map<WorkspaceId, WorkspaceAccess>();
	const accessOf = (id: WorkspaceId): WorkspaceAccess => {
		const kept = known.get(id);
		if (kept !== undefined) return kept;
		const computed = computeAccess(
			reads,
			id,
			kinds,
			accessOf,
			(entries) => ownHere(entries, kinds),
			reported,
			context,
		);
		const access = computed?.access ?? GONE;
		known.set(id, access);
		return access;
	};
	return accessOf;
}

/**
 * Whether two countings name the same parties (in order: `counted` lists them so) and the same named party. Their
 * `guests` and `agent` follow from the parties and the asker (a group's Guests flag never changes), so they need no
 * comparing.
 */
function sameCounted(a: Counted, b: Counted): boolean {
	return (
		a.named === b.named &&
		a.parties.length === b.parties.length &&
		a.parties.every((party, i) => party === b.parties[i])
	);
}

/** The index of the first of `places` (in path order) at or below the path `pathText`. */
function firstUnder(places: readonly WorkspaceLine[], pathText: WorkspacePath): number {
	let low = 0;
	let high = places.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (places[mid]!.pathText < pathText) low = mid + 1;
		else high = mid;
	}
	return low;
}
