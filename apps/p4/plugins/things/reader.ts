// How the access index reads the things store: one workspace's entries (5 reads: its line, links, members, switches
// and grants; its links joined with their things' facts, which the index keeps in its facts map, decision 176) and one
// person's (2: the owner flag, their groups), through the store's named queries, each set read whole, page after page
// (a set that decides access is never cut). A tick row's tick is read at the kind's current version through Chord's
// `tickMapping(contract, row.version)` (decision 172): a renamed tick under its new name, a split one as each target,
// a removed one as nothing, a name the row's version never had kept and ignored (decisions 82, 91). A row at a version
// the kind's history lacks (newer than the code, or before a new base) fails closed (decision 177): a given one counts
// for nothing, a withheld one withholds every tick of the kind from its party; each such row is reported once. So is a
// thing whose config was written at a newer version of its family member than the installed code (target §7: its
// admission fails closed, as not installed).

import {
	type Context,
	type NamedQuery,
	type Reference,
	reportError,
	type TableItem,
	tickMapping,
	ticksOf,
} from "@earendil-works/p4/v1";
import type { ThingsStore } from "./contract.server.ts";
import { itemKey, type ManagedBy, partyKey, sourceKey } from "./contract.ts";
import type { ThingFacts } from "./facts.ts";
import { type KindInfo, tickFor } from "./kind.ts";
import { audienceOf, type KindsLookup, type PersonEntries, type TickEntry, type WorkspaceEntries } from "./rules.ts";

/** The kinds as the store reads them: the rules' lookup, and each kind's data. */
export type Kinds = KindsLookup & { info(kind: string): KindInfo | undefined };

/** One kind's ticks as the rules read them: all, and those for people (sorted: an owner's answer). */
type KindTicks = { readonly all: readonly string[]; readonly people: readonly string[] };

const NO_TICKS: KindTicks = { all: [], people: [] };

/**
 * The kinds of `table` (the `ThingKinds` registry's value, one generation) as `Kinds`: each kind's ticks listed once,
 * whom each is for a keyed read of its data (`tickFor`), never a scan per question.
 */
export function lookupOf(table: ReadonlyMap<string, TableItem<KindInfo>>): Kinds {
	const ticks = new Map(
		[...table].map(([kind, { value }]): [string, KindTicks] => {
			const all = ticksOf(value.contract).map(({ name }) => name);
			const people = all.filter((tick) => tickFor(value, tick) !== "agents").sort();
			return [kind, { all, people }];
		}),
	);
	return {
		tickFor: (kind, tick) => {
			const info = table.get(kind)?.value;
			return info === undefined ? undefined : tickFor(info, tick);
		},
		ticksOf: (kind) => (ticks.get(kind) ?? NO_TICKS).all,
		peopleTicksOf: (kind) => (ticks.get(kind) ?? NO_TICKS).people,
		versionOf: (kind) => table.get(kind)?.value.contract.version ?? 0,
		stackingOf: (kind) => table.get(kind)?.value.stacking ?? "all",
		info: (kind) => table.get(kind)?.value,
	};
}

/** A workspace as read: its entries (`undefined`: it does not exist), and the facts of the things linked there. */
export type ReadWorkspace = {
	readonly entries: WorkspaceEntries | undefined;
	readonly facts: ReadonlyMap<string, ThingFacts>;
};

/** How the index reads what is on disk: one workspace's entries with its links' facts, one person's, one thing's facts. */
export type Reader = {
	workspace(id: string, context: Context): Promise<ReadWorkspace>;
	person(id: string, context: Context): Promise<PersonEntries>;
	/** One thing's facts (`undefined`: it is gone): the patch rule's keyed read (decision 176). */
	facts(thing: string, context: Context): Promise<ThingFacts | undefined>;
	/**
	 * Where the party with key `party` can be present for a caller whose parties have keys `keys` (`meetings`): keyed
	 * reads of their lines only.
	 */
	meetings(keys: readonly string[], party: string, context: Context): Promise<ReadonlySet<string>>;
	/** Who manages group `group` (`undefined`: no such group): one keyed read. */
	group(group: string, context: Context): Promise<ManagedBy | undefined>;
};

/** The named queries the index reads through: the store's own. */
export type Read = Pick<
	Reference<typeof ThingsStore>,
	| "things"
	| "workspaces"
	| "links"
	| "workspaceMembers"
	| "switches"
	| "ticks"
	| "persons"
	| "personNames"
	| "groups"
	| "groupMembers"
>;

/**
 * How the index reads through `q`, the kinds now from `kinds`, the installed family members' versions from
 * `memberVersion` (`undefined`: not installed). Rows of a grant its kind cannot read, and things whose config is newer
 * than their member's code, are reported once each for the life of `reported` (the store object's).
 */
export function readerOf(
	q: Read,
	kinds: () => Kinds,
	memberVersion: (kind: string, familyMember: string) => number | undefined,
	reported: Set<string>,
): Reader {
	return {
		workspace: async (id, ctx) => {
			const [row] = await readAll(q.workspaces.one, { workspace: id }, ctx);
			if (row === undefined) return { entries: undefined, facts: NO_FACTS };
			const links = await readAll(q.links.here, { workspace: id }, ctx);
			const members = await readAll(q.workspaceMembers.here, { workspace: id }, ctx);
			const switches = await readAll(q.switches.here, { workspace: id }, ctx);
			const ticks = tickEntries(await readAll(q.ticks.here, { workspace: id }, ctx), kinds(), reported, ctx);
			const entries: WorkspaceEntries = {
				id,
				familyMember: row.familyMember,
				memberVersion: row.memberVersion,
				name: row.name,
				parent: row.parent,
				showsThings: row.showsThings,
				showsPeople: row.showsPeople,
				links: new Map(links.map(({ thing, kind }) => [thing, kind])),
				members: new Set(members.map(({ party }) => partyKey(party))),
				switches: new Map(switches.map(({ item, shown }) => [itemKey(item), shown])),
				ticks: ticks.filter((row) => row.thing !== id),
				ownTicks: ticks.filter((row) => row.thing === id),
			};
			const facts = new Map<string, ThingFacts>();
			for (const link of links) {
				const { thing, kind, familyMember, memberVersion: written, name, linkCount } = link;
				if (written > (memberVersion(kind, familyMember) ?? written)) newerConfig(link, reported, ctx);
				facts.set(thing, { name, familyMember, memberVersion: written, linkCount });
			}
			return { entries, facts };
		},
		person: async (id, ctx) => {
			const [row] = await readAll(q.persons.one, { person: id }, ctx);
			const members = await readAll(q.groupMembers.ofPerson, { person: id }, ctx);
			const groups = new Map(members.map(({ group, outside }) => [partyKey({ kind: "group", group }), outside]));
			return {
				owner: row?.owner === true,
				groups: [...groups].map(([party, outside]) => ({ party, outside })),
			};
		},
		meetings: (keys, party, ctx) => meetings(q, keys, party, ctx),
		group: async (group, ctx) => (await readAll(q.groups.one, { group }, ctx))[0]?.managedBy,
		facts: async (thing, ctx) => {
			const [row] = await readAll(q.things.one, { thing }, ctx);
			return row === undefined
				? undefined
				: { name: row.name, familyMember: row.familyMember, memberVersion: row.version, linkCount: row.linkCount };
		},
	};
}

const NO_FACTS: ReadonlyMap<string, ThingFacts> = new Map();

/**
 * The workspaces a caller whose parties have keys `keys` may be present in (the picker's list): where one of them is
 * put in, and every workspace below; a line cut by a removal gives none.
 */
export async function whereFrom(
	q: Pick<Read, "workspaceMembers" | "workspaces">,
	keys: readonly string[],
	context: Context,
): Promise<ReadonlySet<string>> {
	const candidates = new Set<string>();
	for (const key of keys) {
		for (const { workspace } of await readAll(q.workspaceMembers.where, { partyKey: key }, context)) {
			if (candidates.has(workspace)) continue;
			for (const below of await subtreeOf(q, workspace, context)) candidates.add(below);
		}
	}
	return candidates;
}

/** Workspace `workspace` and every one below it, read by its line's path (none once it is gone). */
async function subtreeOf(
	q: Pick<Read, "workspaces">,
	workspace: string,
	context: Context,
): Promise<ReadonlySet<string>> {
	const [line] = await readAll(q.workspaces.one, { workspace }, context);
	if (line === undefined) return NO_WORKSPACES;
	return new Set(
		(await readAll(q.workspaces.under, { pathPrefix: line.pathText }, context)).map((below) => below.workspace),
	);
}

const NO_WORKSPACES: ReadonlySet<string> = new Set();

/**
 * Where the party with key `party` can be present for a caller whose parties have keys `keys` (the index's group views
 * and the picker's check): for each workspace a party of the caller's is put in and each the party is put in, on one
 * line, the deeper of the two. A party is present below where it is put in only where it is present all the way down,
 * and so is the caller; so if they meet anywhere below that workspace, they meet there too.
 */
export async function meetings(
	q: Pick<Read, "workspaceMembers" | "workspaces">,
	keys: readonly string[],
	party: string,
	context: Context,
): Promise<ReadonlySet<string>> {
	const roots = await linesOf(q, keys, context);
	const entries = await linesOf(q, [party], context);
	const meets = new Set<string>();
	for (const root of roots) {
		for (const entry of entries) {
			if (entry.pathText.startsWith(root.pathText)) meets.add(entry.workspace);
			else if (root.pathText.startsWith(entry.pathText)) meets.add(root.workspace);
		}
	}
	return meets;
}

/** The workspaces the parties with keys `keys` are put in, with their path texts (gone ones left out). */
async function linesOf(
	q: Pick<Read, "workspaceMembers" | "workspaces">,
	keys: readonly string[],
	context: Context,
): Promise<{ readonly workspace: string; readonly pathText: string }[]> {
	const lines = [];
	for (const key of keys) {
		for (const { workspace } of await readAll(q.workspaceMembers.where, { partyKey: key }, context)) {
			const [row] = await readAll(q.workspaces.one, { workspace }, context);
			if (row !== undefined) lines.push({ workspace, pathText: row.pathText });
		}
	}
	return lines;
}

/** How many rows one read of an access set takes; a set is read whole, page after page. */
const PAGE = 1000;

/**
 * Every item of `named` for `args`, page after page (a set that decides access is read whole), each page counted
 * (`things.access.reads`) and its rows (`things.access.rows`).
 */
export async function readAll<T, A>(named: NamedQuery<T, A>, args: A, context: Context): Promise<T[]> {
	const items: T[] = [];
	let after: string | undefined;
	do {
		const page = await named.page(args, PAGE, context, after === undefined ? {} : { after });
		context.telemetry.metrics?.counter("things.access.reads").add(1);
		context.telemetry.metrics?.counter("things.access.rows").add(page.items.length);
		items.push(...page.items);
		after = page.next;
	} while (after !== undefined);
	return items;
}

/** A tick row as a read item. */
type TickItem = Awaited<ReturnType<Read["ticks"]["here"]["page"]>>["items"][number];

/**
 * The tick rows `grants` as the rules read them, each tick at its kind's current version. A row at the kind's version,
 * or of a kind no plugin registers (its ticks count for nothing), reads as written; an older one through
 * `tickMapping`. One at a version the history lacks fails closed (decision 177), reported once.
 */
function tickEntries(grants: readonly TickItem[], kinds: Kinds, reported: Set<string>, context: Context): TickEntry[] {
	const entries: TickEntry[] = [];
	for (const grant of grants) {
		const info = kinds.info(grant.kind);
		if (info === undefined || grant.version === info.contract.version) {
			entries.push(entryOf(grant, grant.tick));
			continue;
		}
		const mapping = tickMapping(info.contract, grant.version);
		if (mapping === undefined) {
			unreadable(grant, reported, context);
			// A withholding is never lifted by a code downgrade or a new base: it withholds every tick of the kind.
			if (!grant.gives) for (const tick of kinds.ticksOf(grant.kind)) entries.push(entryOf(grant, tick));
			continue;
		}
		const now = mapping.get(grant.tick);
		// A tick the row's version never had is kept on disk and ignored (decisions 82, 91).
		if (now === undefined) continue;
		if (now.length === 0) unreadable(grant, reported, context);
		for (const tick of now) entries.push(entryOf(grant, tick));
	}
	return entries;
}

/** Reports `grant` once for the life of `reported`: it counts for nothing (or withholds everything) at this version. */
function unreadable(grant: TickItem, reported: Set<string>, context: Context): void {
	// The row's identity (a Map key, built once per unreadable row).
	const key = `${grant.workspace}\n${grant.thing}\n${partyKey(grant.party)}\n${grant.tick}\n${sourceKey(grant.source)}`;
	if (reported.has(key)) return;
	reported.add(key);
	reportError(
		`things: a grant of ${grant.tick} on ${grant.thing} in ${grant.workspace}, written at version ${grant.version} of ${grant.kind}, counts for nothing here`,
		undefined,
		context,
	);
}

/** Reports `link`'s thing once for the life of `reported`: its config is newer than its member's code. */
function newerConfig(
	{ thing, familyMember, memberVersion }: { thing: string; familyMember: string; memberVersion: number },
	reported: Set<string>,
	context: Context,
): void {
	// The thing's config version (a Map key, built once per such thing read).
	const key = `config\n${thing}\n${memberVersion}`;
	if (reported.has(key)) return;
	reported.add(key);
	reportError(
		`things: ${thing}'s config was written at version ${memberVersion} of ${familyMember}, newer than its code: it counts as not installed`,
		undefined,
		context,
	);
}

/** `grant`'s row read as `tick`. */
function entryOf({ thing, party, source, gives }: TickItem, tick: string): TickEntry {
	return { thing, party: partyKey(party), who: party, source, audience: audienceOf(party.kind), tick, gives };
}
