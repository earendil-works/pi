// What the rules read about one workspace and one person, from the things store's caches (`caches.ts`): a workspace's
// entries (its line, links, members, switches and tick rows: five keyed reads) and a person's (the owner flag and their
// groups). A tick row's tick is read at the kind's current version through Chord's `tickMapping(contract, row.version)`
// (decision 172): a renamed tick under its new name, a split one as each target, a removed one as nothing, a name the
// row's version never had kept and ignored (decisions 82, 91). A row at a version the kind's history lacks (newer than
// the code, or before a new base) fails closed (decision 177): a given one counts for nothing, a withheld one withholds
// every tick of the kind from its party; each such row is reported once.

import { type Context, reportError, tickMapping } from "@earendil-works/p4/v1";
import type { Reads, TickLine } from "./caches.ts";
import { partyKey } from "./contract.ts";
import type { Kinds } from "./lookup.ts";
import { isMakeTick } from "./makes.ts";
import { audienceOf, type PersonEntries, type TickEntry, type WorkspaceEntries } from "./rules.ts";

/** Workspace `id`'s entries from the caches now (`undefined`: it does not exist). */
export function entriesOf(
	c: Reads,
	id: string,
	kinds: Kinds,
	reported: Set<string>,
	context: Context,
): WorkspaceEntries | undefined {
	const line = c.workspaces.get({ workspace: id });
	if (line === undefined) return undefined;
	const links = new Map<string, string>();
	for (const link of c.links.index("here").get(id).values()) links.set(link.thing, link.of);
	const members = new Set<string>();
	for (const member of c.members.index("here").get(id).values()) members.add(member.partyKey);
	const switches = new Map<string, boolean>();
	for (const row of c.switches.index("here").get(id).values()) switches.set(row.itemKey, row.shown);
	const ticks: TickEntry[] = [];
	const ownTicks: TickEntry[] = [];
	for (const row of c.ticks.index("here").get(id).values()) {
		tickEntries(row, kinds, reported, row.thing === id ? ownTicks : ticks, context);
	}
	return {
		id,
		kind: line.kind,
		name: line.name,
		parent: line.parent,
		showsThings: line.showsThings,
		showsPeople: line.showsPeople,
		links,
		members,
		switches,
		ticks,
		ownTicks,
		archived: line.archivedBy === null ? undefined : { at: line.archivedAt, by: line.archivedBy },
	};
}

/**
 * Person `person`'s entries from the caches now: the owner flag, and their groups with whether each is outside and
 * whether it is a workspace's own Guests group.
 */
export function personOf(c: Reads, person: string): PersonEntries {
	const groups = new Map<string, PersonEntries["groups"][number]>();
	for (const { group } of c.groupMembers.index("byPerson").get(person).values()) {
		const row = c.groups.get({ group });
		if (row === undefined) continue;
		const party = partyKey({ kind: "group", group });
		// A workspace's own Guests group: an outside group the workspace manages (target §10).
		const guests = row.outside && row.managedBy.kind === "workspace";
		groups.set(party, { party, outside: row.outside, guests });
	}
	return { owner: c.persons.get({ person })?.owner === 1, groups: [...groups.values()] };
}

/** Tick row `row` as the rules read it (see `tickEntries`): one row's entries, for a keyed read of one link's rows. */
export function entriesOfRow(row: TickLine, kinds: Kinds, reported: Set<string>, context: Context): TickEntry[] {
	const into: TickEntry[] = [];
	tickEntries(row, kinds, reported, into, context);
	return into;
}

/**
 * Tick row `row` as the rules read it, each tick at its kind's current version, pushed into `into`. A row at the kind's
 * version, or of a kind no plugin registers (its ticks counted by the kind's recorded ones, `lookup.ts`), reads as
 * written; an older one through `tickMapping`. One at a version the history lacks fails closed (decision 177), reported
 * once.
 */
function tickEntries(row: TickLine, kinds: Kinds, reported: Set<string>, into: TickEntry[], context: Context): void {
	const info = kinds.info(row.kind);
	// A Make tick is no tick of a contract (`makes.ts`): it reads as written at any version.
	if (info === undefined || row.version === info.contract.version || isMakeTick(row.tick)) {
		into.push(entryOf(row, row.tick));
		return;
	}
	const mapping = tickMapping(info.contract, row.version);
	if (mapping === undefined) {
		unreadable(row, reported, context);
		// A withholding is never lifted by a code downgrade or a new base: it withholds every tick of the kind.
		if (!row.gives) for (const tick of kinds.ticksOf(row.kind)) into.push(entryOf(row, tick));
		return;
	}
	const now = mapping.get(row.tick);
	// A tick the row's version never had is kept on disk and ignored (decisions 82, 91).
	if (now === undefined) return;
	if (now.length === 0) unreadable(row, reported, context);
	for (const tick of now) into.push(entryOf(row, tick));
}

/** Reports `row` once for the life of `reported`: it counts for nothing (or withholds everything) at this version. */
function unreadable(row: TickLine, reported: Set<string>, context: Context): void {
	// The row's identity (a Map key, built once per unreadable row).
	const key = `${row.workspace}\n${row.thing}\n${row.partyKey}\n${row.tick}\n${row.sourceKey}`;
	if (reported.has(key)) return;
	reported.add(key);
	reportError(
		`things: a grant of ${row.tick} on ${row.thing} in ${row.workspace}, written at version ${row.version} of ${row.kind}, counts for nothing here`,
		undefined,
		context,
	);
}

/** `row` read as `tick`. */
function entryOf(row: TickLine, tick: string): TickEntry {
	const who = row.party;
	return {
		thing: row.thing,
		party: row.partyKey,
		who,
		source: row.source,
		audience: audienceOf(who.kind),
		tick,
		gives: row.gives,
	};
}
