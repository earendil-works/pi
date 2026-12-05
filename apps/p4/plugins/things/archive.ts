// The archive (target §8, "Archived workspaces"): archiving a workspace is one commit that sets one `archivedAt`, a
// value no other archive has (`ArchiveClock`), on every live row of its subtree: the lines, what is linked, put in,
// switched and given there; the rows naming its sessions' agents elsewhere; the things left with no live link; the marks
// on all of these. The store's caches keep only live rows (`caches.ts`), so the commit takes them out of the World:
// the subtree is no workspace of anyone's until it is restored (nothing holds it, nothing lists it but its parent's
// archive, read on disk). A restore is one commit too, through the nearest live workspace above: exactly what that
// archive took (a row archived before by another archive keeps its own value), and each archived workspace between
// with every row at it (its line, links, members, switches, ticks, marks; not its other children), since a live row's
// ancestors are live; the things whose links come back come back whatever took them. A row's stamp is the archive that
// holds it out, the value of a workspace it names that is archived (a row about a session's agent sits in a workspace
// too: an archive of either takes it while it is live, and an archived one keeps the stamp it has), and a restore is one
// computation over that rule: a row of an archive it involves comes back iff every workspace it names is live after it,
// else it takes the stamp of one it names that stays archived. Each tells the archived folds it changes after its commit
// (`Changes.archivedUnder`): the caches tell nothing of archived rows.
//
// Every read is in the write's own transaction, before its writes: the transaction holds the store's line from its
// start through its commit, so the caches (what an archive takes is live: their rows) and its SQL (what a restore
// brings back is archived: on disk) are as of its turn, and what it finds is what its commit changes. The decision is
// its check's, at the commit step (`tx.check`: Link at the parent, then the structure over the caches through the step
// and what the reads found).

import {
	and,
	type ColumnRef,
	type Condition,
	type EpochMs,
	epochNow,
	eq,
	gt,
	type ItemKey,
	inArray,
	invalid,
	not,
	type PartyKey,
	prefix,
	query,
	type SessionId,
	type ThingId,
	type Tx,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/p4/v1";
import type { Caches, Reads } from "./caches.ts";
import { type CheckIn, notWorkspaceBelow, type Permission } from "./checks.ts";
import { itemKey, type Party, partyKey } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	type Changes,
	Links,
	NOT_ARCHIVED,
	pathOf,
	Switches,
	type Tables,
	TickRows,
	WorkspaceMembers,
	Workspaces,
} from "./tables.ts";

/** What an archive or a restore names: the workspace it acts on, and the live workspace it is asked through. */
export type ArchiveArgs = { readonly parent: WorkspaceId; readonly workspace: WorkspaceId };

/** Whether one is archived after the write. */
export type ArchivedAfter = { readonly archived: boolean };

/**
 * What an archive found at its turn: the live subtree it takes; or a workspace archived already (nothing to do), with
 * its parent; or no such workspace.
 */
type Archiving =
	| {
			readonly kind: "archive";
			readonly workspaces: readonly WorkspaceId[];
			readonly things: readonly ThingId[];
			/** Whether a make in the subtree has not run its `made` yet. */
			readonly making: boolean;
	  }
	| { readonly kind: "archived"; readonly parent: WorkspaceId }
	| { readonly kind: "none" };

/**
 * What a restore found at its turn: its target's archive and the archived workspaces between it and the parent, each
 * with its own archive's value; or its target live (nothing to do), or no archived workspace below the parent.
 */
type Restoring = Restore | { readonly kind: "live"; readonly path: readonly WorkspaceId[] } | { readonly kind: "none" };

/** A restore to make: its target's path and archive, and the archived workspaces between with their archives. */
type Restore = {
	readonly kind: "restore";
	readonly pathText: WorkspacePath;
	readonly value: EpochMs;
	readonly between: readonly { readonly workspace: WorkspaceId; readonly value: EpochMs }[];
};

/**
 * What a restore changes, read whole before it writes (`ArchiveWrites.#restorePlan`): the archives it involves, the
 * workspaces coming back, the things whose links come back, the agents held out that rows in those workspaces name (of
 * sessions staying archived), and per table naming parties the rows taking another stamp than their workspace's
 * (back elsewhere, or held out), grouped by that stamp.
 */
type RestorePlan = {
	readonly values: readonly EpochMs[];
	readonly coming: readonly WorkspaceId[];
	readonly things: readonly ThingId[];
	readonly held: readonly (PartyKey | ItemKey)[];
	readonly moves: ReadonlyMap<PartyRowsName, ReadonlyMap<EpochMs, Group>>;
};

/** Rows taking one stamp: the workspaces they sit in and the party keys they name, as the reads matched them. */
type Group = { readonly workspaces: Set<WorkspaceId>; readonly keys: Set<PartyKey | ItemKey> };

/** A row a restore found naming a party, and the workspace whose stamp it takes (`""`: none, it comes back). */
type Stay = {
	readonly rows: PartyRowsName;
	readonly workspace: WorkspaceId;
	readonly key: PartyKey | ItemKey;
	readonly holder: WorkspaceId;
};

/** The archive's writes inside the store's transactions (see the file's head). */
export class ArchiveWrites {
	readonly #t: Tables;
	readonly #c: Caches;
	readonly #making: (workspaces: ReadonlySet<WorkspaceId>, things: ReadonlySet<ThingId>) => boolean;

	/**
	 * Writes in `t`, reading the live rows from `c`; `making` tells whether a committed make whose `made` has not run yet
	 * acts in the workspaces or on the things (an archive waits for it: its hook would write in a workspace nobody
	 * holds).
	 */
	constructor(
		t: Tables,
		c: Caches,
		making: (workspaces: ReadonlySet<WorkspaceId>, things: ReadonlySet<ThingId>) => boolean,
	) {
		this.#t = t;
		this.#c = c;
		this.#making = making;
	}

	/**
	 * Archives workspace `workspace`, right below `parent`, with everything live in its subtree, under `permission` (none:
	 * server code): one value for every row it takes. One archived already changes nothing.
	 */
	async archive(
		tx: Tx,
		args: ArchiveArgs,
		permission: Permission | undefined,
		check: CheckIn,
		changes: Pick<Changes, "archivedUnder">,
	): Promise<ArchivedAfter> {
		const found = await this.#archiving(tx, args.workspace);
		check({ permission, structure: (asks) => archiveRefusal(asks.reads, args, found) });
		if (found.kind !== "archive") return ARCHIVED;
		changes.archivedUnder.add(args.parent);
		const value = await this.#nextValue(tx);
		const t = this.#t;
		const set = { archivedAt: value };
		const { workspaces, things } = found;
		this.#take(tx, workspaces, value);
		tx.updateWhere(t.things, (r) => and(inArray(r.thing, things), eq(r.archivedAt, NOT_ARCHIVED)), set);
		const rows = [...workspaces, ...things];
		tx.updateWhere(t.marks, (m) => and(inArray(m.row, rows), eq(m.archivedAt, NOT_ARCHIVED)), set);
		return ARCHIVED;
	}

	/**
	 * Restores workspace `workspace`, archived below `parent` (the nearest live workspace above it), under `permission`
	 * (none: server code): what its archive took, and each archived workspace between with every row at it. One live
	 * changes nothing. One computation (`#restorePlan`): every read first, then the writes, each naming the rows it
	 * moves by the workspaces and parties the reads matched them by.
	 */
	async restore(
		tx: Tx,
		args: ArchiveArgs,
		permission: Permission | undefined,
		check: CheckIn,
		changes: Pick<Changes, "archivedUnder">,
	): Promise<ArchivedAfter> {
		const found = await this.#restoring(tx, args);
		check({ permission, structure: (asks) => restoreRefusal(asks.reads, args, found) });
		if (found.kind !== "restore") return LIVE;
		// The first workspace coming back leaves the parent's archived children; those between were archived, so no fold
		// below them is open.
		changes.archivedUnder.add(args.parent);
		this.#writeRestore(tx, await this.#restorePlan(tx, found));
		return LIVE;
	}

	/**
	 * Takes the rows of `workspaces` whose `archivedAt` is 0 into archive `value`: their lines, what is linked, given,
	 * switched and put in there, and what other workspaces wrote about their sessions' agents (present, given or hidden
	 * there). A row an archive took before keeps its stamp: a workspace it names is archived with it, and a restore gives
	 * it the stamp of one staying archived until every one it names is live.
	 */
	#take(tx: Tx, workspaces: readonly WorkspaceId[], value: EpochMs): void {
		const t = this.#t;
		const set = { archivedAt: value };
		const agents = agentsOf(workspaces);
		tx.updateWhere(t.workspaces, (w) => and(inArray(w.workspace, workspaces), eq(w.archivedAt, NOT_ARCHIVED)), {
			...set,
			archived: true,
		});
		tx.updateWhere(t.links, (l) => and(inArray(l.workspace, workspaces), eq(l.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.ticks, (g) => and(inArray(g.workspace, workspaces), eq(g.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.switches, (s) => and(inArray(s.workspace, workspaces), eq(s.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(
			t.workspaceMembers,
			(m) => and(inArray(m.workspace, workspaces), eq(m.archivedAt, NOT_ARCHIVED)),
			set,
		);
		tx.updateWhere(t.workspaceMembers, (m) => and(inArray(m.partyKey, agents), eq(m.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.ticks, (g) => and(inArray(g.partyKey, agents), eq(g.archivedAt, NOT_ARCHIVED)), set);
		const items = agentItemsOf(workspaces);
		tx.updateWhere(t.switches, (s) => and(inArray(s.itemKey, items), eq(s.archivedAt, NOT_ARCHIVED)), set);
	}

	/**
	 * What restoring `found` changes, every read before any write (a read after a bulk write on its table is refused):
	 * the archives it involves (its target's and each workspace between's values), the workspaces coming back (the
	 * subtree its target's archive took, index `archived_under`, and those between), the things whose links come back;
	 * and the rows naming parties that do not simply come back with their workspace, each with the workspace whose stamp
	 * it takes (none: back). A row of an involved archive comes back iff every workspace it names is live after the
	 * restore: the one it sits in, and for a row naming a session's agent that session. One that stays out takes the
	 * stamp of a workspace it names that stays archived, whose restore brings it back. Reads, each one statement naming
	 * the involved archives and the workspaces or agents whole (a row of one archive may sit in a workspace of another:
	 * one an archive below took while it was live), so the values bound grow with the workspaces coming back and the
	 * archives, never their product: the rows in the workspaces coming back that name an agent (index `live`), the rows
	 * elsewhere naming their agents (`archived_party`, `archived_item`), then a line per workspace holding rows out;
	 * O(the rows restored and those they name).
	 */
	async #restorePlan(tx: Tx, found: Restore): Promise<RestorePlan> {
		const t = this.#t;
		const values = [...new Set([found.value, ...found.between.map(({ value }) => value)])];
		const coming: WorkspaceId[] = [];
		const taken = query(Workspaces)
			.where((w) => and(eq(w.archivedAt, found.value), prefix(w.pathText, found.pathText)))
			.orderBy((w) => w.pathText, "asc");
		for await (const line of tx.rows(t.workspaces, taken)) coming.push(line.workspace);
		for (const { workspace } of found.between) coming.push(workspace);
		const back = new Set(coming);
		const liveAfter = (workspace: WorkspaceId) =>
			back.has(workspace) || this.#c.workspaces.get({ workspace }) !== undefined;
		const things = new Set<ThingId>();
		const links = query(Links)
			.where((l) => and(inArray(l.archivedAt, values), inArray(l.workspace, coming)))
			.orderBy((l) => l.archivedAt, "asc");
		for await (const link of tx.rows(t.links, links)) things.add(link.thing);

		const stays: Stay[] = [];
		for (const rows of partyRows(t)) {
			for await (const { workspace, key } of rows.agentsIn(tx, values, coming)) {
				const session = sessionOf(key);
				if (!liveAfter(session)) stays.push({ rows: rows.name, workspace, key, holder: session });
			}
			for await (const { workspace, key } of rows.naming(tx, values, coming)) {
				if (back.has(workspace)) continue;
				stays.push({ rows: rows.name, workspace, key, holder: liveAfter(workspace) ? NO_HOLDER : workspace });
			}
		}
		const stamps = new Map<WorkspaceId, EpochMs | undefined>([[NO_HOLDER, NOT_ARCHIVED]]);
		for (const { holder } of stays) {
			if (!stamps.has(holder)) stamps.set(holder, (await tx.get(t.workspaces, { workspace: holder }))?.archivedAt);
		}
		const held = new Set<PartyKey | ItemKey>();
		const moves = new Map<PartyRowsName, Map<EpochMs, Group>>();
		for (const { rows, workspace, key, holder } of stays) {
			const stamp = stamps.get(holder);
			// A holder gone (its rows went with it) moves nothing.
			if (stamp === undefined) continue;
			if (back.has(workspace)) held.add(key);
			const groups = moves.get(rows) ?? new Map<EpochMs, Group>();
			moves.set(rows, groups);
			const group = groups.get(stamp) ?? { workspaces: new Set<WorkspaceId>(), keys: new Set<PartyKey | ItemKey>() };
			groups.set(stamp, group);
			group.workspaces.add(workspace);
			group.keys.add(key);
		}
		return { values, coming, things: [...things], held: [...held], moves };
	}

	/**
	 * Writes a restore's plan: the rows of the involved archives in the workspaces coming back but those naming an agent
	 * held out, back; each group of rows naming parties to its stamp, named by the workspaces and keys its rows were
	 * matched by (any row of an involved archive in one of them naming one of the keys is one of the group's: it is
	 * matched by the same reads and takes the same stamp); the things whose links come back and the marks on all of
	 * these, back. The move back to live runs first, and that order matters in one case: a group may name a workspace
	 * coming back together with a key held out only elsewhere (not in `held`), and a row of that workspace naming that
	 * key belongs back live; the move to live takes it first, so the group's move after it (of the archives' values) no
	 * longer matches it. Run the other way round, the group would stamp it.
	 */
	#writeRestore(tx: Tx, plan: RestorePlan): void {
		const t = this.#t;
		const { values, coming, held } = plan;
		const live = { archivedAt: NOT_ARCHIVED };
		tx.updateWhere(t.workspaces, (w) => and(inArray(w.workspace, coming), inArray(w.archivedAt, values)), {
			...live,
			archived: false,
		});
		tx.updateWhere(t.links, (l) => and(inArray(l.workspace, coming), inArray(l.archivedAt, values)), live);
		for (const rows of partyRows(t)) {
			rows.move(tx, { workspaces: coming, values, without: held }, NOT_ARCHIVED);
			for (const [stamp, group] of plan.moves.get(rows.name) ?? []) {
				rows.move(tx, { workspaces: [...group.workspaces], values, keys: [...group.keys] }, stamp);
			}
		}
		tx.updateWhere(t.things, (r) => and(inArray(r.thing, plan.things), gt(r.archivedAt, NOT_ARCHIVED)), live);
		const rows = [...coming, ...plan.things];
		tx.updateWhere(t.marks, (m) => and(inArray(m.row, rows), gt(m.archivedAt, NOT_ARCHIVED)), live);
	}

	/**
	 * What archiving `workspace` takes, read at the write's turn: its line on disk (archived already, or none), and from
	 * the caches its live subtree (index `under`), the things linked there that no live link elsewhere keeps (index
	 * `byThing`), whether a make among them is still to run `made`; or none to take.
	 */
	async #archiving(tx: Tx, workspace: WorkspaceId): Promise<Archiving> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		if (line === undefined) return NO_ARCHIVE;
		if (line.archivedAt !== NOT_ARCHIVED) return { kind: "archived", parent: line.parent };
		// What it takes is live: the caches' rows (the body holds the store's line, so they are as of its turn).
		const c = this.#c;
		const workspaces: WorkspaceId[] = [];
		for (const row of c.workspaces.index("under").get(line.pathText).values()) workspaces.push(row.workspace);
		const inside = new Set(workspaces);
		const seen = new Set<string>();
		const things: ThingId[] = [];
		for (const at of workspaces) {
			for (const { thing } of c.links.index("here").get(at).values()) {
				if (seen.has(thing)) continue;
				seen.add(thing);
				// A thing goes with its last live link: one linked live outside the subtree stays.
				if (!linkedOutside(c, thing, inside)) things.push(thing);
			}
		}
		return { kind: "archive", workspaces, things, making: this.#making(inside, new Set(things)) };
	}

	/**
	 * What restoring `workspace` through `parent` brings back, read on disk at the write's turn: its archive's value and the
	 * workspaces between `parent` and it (each with its value); or its line live, or no workspace of it below `parent`.
	 */
	async #restoring(tx: Tx, { parent, workspace }: ArchiveArgs): Promise<Restoring> {
		const t = this.#t;
		const line = await tx.get(t.workspaces, { workspace });
		if (line === undefined) return NONE;
		const path = pathOf(line.pathText);
		if (line.archivedAt === NOT_ARCHIVED) return { kind: "live", path };
		const at = path.indexOf(parent);
		if (at === -1 || at === path.length - 1) return NONE;
		const between: { workspace: WorkspaceId; value: EpochMs }[] = [];
		for (const workspace of path.slice(at + 1, -1)) {
			const above = await tx.get(t.workspaces, { workspace });
			if (above === undefined) return NONE;
			between.push({ workspace, value: above.archivedAt });
		}
		return { kind: "restore", pathText: line.pathText, value: line.archivedAt, between };
	}

	/**
	 * The next archive's value: the clock's time, or one past the last value when the clock went back (one row,
	 * `ArchiveClock`), written in the archive's commit.
	 */
	async #nextValue(tx: Tx): Promise<EpochMs> {
		const last = (await tx.get(this.#t.archiveClock, CLOCK))?.archivedAt ?? NOT_ARCHIVED;
		// The clock's time, or one past the last value: still a time, the one an archive takes.
		const value = Math.max(epochNow(), last + 1) as EpochMs;
		tx.put(this.#t.archiveClock, { ...CLOCK, archivedAt: value });
		return value;
	}
}

const CLOCK = { clock: "archive" } as const;

/** A stay's holder when none holds it: its row comes back with the restore. */
const NO_HOLDER = "" as WorkspaceId;
const ARCHIVED: ArchivedAfter = { archived: true };
const LIVE: ArchivedAfter = { archived: false };
const NO_ARCHIVE: Archiving = { kind: "none" };
const NONE: Restoring = { kind: "none" };

/**
 * Throws unless the archive may proceed, over the caches through its step (`c`) and what it found: `workspace` a live
 * workspace right below `parent` whose makes have run `made`, or one archived already right below it (nothing to do: a
 * repeat).
 */
export function archiveRefusal(c: Reads, { parent, workspace }: ArchiveArgs, found: Archiving): void {
	if (found.kind === "archived" && found.parent === parent) return;
	const line = c.workspaces.get({ workspace });
	if (found.kind !== "archive" || line === undefined || line.parent !== parent || parent === "") {
		throw notWorkspaceBelow(workspace, parent);
	}
	if (found.making) {
		throw invalid("args", `things: ${workspace} is still being made`, { message: messages.message("stillMaking") });
	}
}

/**
 * Throws unless the restore may proceed, over the caches through its step (`c`) and what it found: `parent` live,
 * `workspace` archived below it with every workspace between archived (`parent` the nearest live one above it), or
 * `workspace` live below it (nothing to do: a repeat).
 */
export function restoreRefusal(c: Reads, { parent, workspace }: ArchiveArgs, found: Restoring): void {
	if (found.kind === "live" && found.path.slice(0, -1).includes(parent)) return;
	if (found.kind === "live") throw notWorkspaceBelow(workspace, parent);
	if (found.kind === "none" || c.workspaces.get({ workspace: parent }) === undefined)
		throw notWorkspaceBelow(workspace, parent);
	if (found.between.some(({ value }) => value === 0)) {
		throw invalid("args", `things: ${workspace} is restored through the nearest live workspace above it`, {
			message: messages.message("restoreFromNearest"),
		});
	}
}

/** The party keys of the agents of sessions `workspaces` (what rows naming them carry). */
function agentsOf(workspaces: readonly WorkspaceId[]): PartyKey[] {
	return workspaces.map((workspace) => partyKey(agentOf(workspace)));
}

/** The item keys of the agents of sessions `workspaces` (what switches about them carry). */
function agentItemsOf(workspaces: readonly WorkspaceId[]): ItemKey[] {
	return workspaces.map((workspace) => itemKey({ kind: "party", party: agentOf(workspace) }));
}

/** The agent party workspace `workspace` has if it is a session (a session's id is its workspace's). */
function agentOf(workspace: WorkspaceId): Party {
	return { kind: "agent", session: workspace as SessionId };
}

/** Whether `thing` has a live link outside the workspaces `inside` (the links cache's index by thing). */
function linkedOutside(c: Caches, thing: ThingId, inside: ReadonlySet<WorkspaceId>): boolean {
	for (const { workspace } of c.links.index("byThing").get(thing).values()) if (!inside.has(workspace)) return true;
	return false;
}

/** The tables whose rows name a party: who is put in, tick rows, switches. */
type PartyRowsName = "members" | "ticks" | "switches";

/**
 * A row naming a party, as a restore reads it: where it sits and the party's key (a switch's item key, the same text):
 * a text, as it is compared across the three tables.
 */
type PartyRow = { readonly workspace: WorkspaceId; readonly key: PartyKey | ItemKey };

/** Which rows a restore's write moves: in `workspaces`, of the involved archives `values`, naming `keys` or none of `without`. */
type PartyMove = {
	readonly workspaces: readonly WorkspaceId[];
	readonly values: readonly EpochMs[];
	readonly keys?: readonly (PartyKey | ItemKey)[];
	readonly without?: readonly (PartyKey | ItemKey)[];
};

/** A table naming parties, read and written by a restore. */
type PartyRows = {
	readonly name: PartyRowsName;
	/** Its rows in `workspaces` of the archives `values` naming an agent (index `live`). */
	agentsIn(tx: Tx, values: readonly EpochMs[], workspaces: readonly WorkspaceId[]): AsyncIterable<PartyRow>;
	/** Its rows of the archives `values` naming one of `agents` (index `archived_party`, a switch's `archived_item`). */
	naming(tx: Tx, values: readonly EpochMs[], workspaces: readonly WorkspaceId[]): AsyncIterable<PartyRow>;
	/** Moves the rows `which` picks to stamp `to`. */
	move(tx: Tx, which: PartyMove, to: EpochMs): void;
};

/** The three tables naming parties, over the store's tables `t`. */
function partyRows(t: Tables): readonly PartyRows[] {
	return [
		{
			name: "members",
			agentsIn: (tx, values, workspaces) =>
				keyed(
					tx.rows(
						t.workspaceMembers,
						query(WorkspaceMembers).where((m) =>
							and(inArray(m.archivedAt, values), inArray(m.workspace, workspaces), prefix(m.partyKey, AGENT)),
						),
					),
					(row) => row.partyKey,
				),
			naming: (tx, values, workspaces) =>
				keyed(
					tx.rows(
						t.workspaceMembers,
						query(WorkspaceMembers)
							.where((m) => and(inArray(m.partyKey, agentsOf(workspaces)), inArray(m.archivedAt, values)))
							.orderBy((m) => m.partyKey, "asc")
							.orderBy((m) => m.archivedAt, "asc"),
					),
					(row) => row.partyKey,
				),
			move: (tx, which, to) =>
				tx.updateWhere(t.workspaceMembers, (m) => moving(which, m.workspace, m.archivedAt, m.partyKey), {
					archivedAt: to,
				}),
		},
		{
			name: "ticks",
			agentsIn: (tx, values, workspaces) =>
				keyed(
					tx.rows(
						t.ticks,
						query(TickRows).where((g) =>
							and(inArray(g.archivedAt, values), inArray(g.workspace, workspaces), prefix(g.partyKey, AGENT)),
						),
					),
					(row) => row.partyKey,
				),
			naming: (tx, values, workspaces) =>
				keyed(
					tx.rows(
						t.ticks,
						query(TickRows)
							.where((g) => and(inArray(g.partyKey, agentsOf(workspaces)), inArray(g.archivedAt, values)))
							.orderBy((g) => g.partyKey, "asc")
							.orderBy((g) => g.archivedAt, "asc"),
					),
					(row) => row.partyKey,
				),
			move: (tx, which, to) =>
				tx.updateWhere(t.ticks, (g) => moving(which, g.workspace, g.archivedAt, g.partyKey), { archivedAt: to }),
		},
		{
			name: "switches",
			agentsIn: (tx, values, workspaces) =>
				keyed(
					tx.rows(
						t.switches,
						query(Switches).where((s) =>
							and(inArray(s.archivedAt, values), inArray(s.workspace, workspaces), prefix(s.itemKey, AGENT)),
						),
					),
					(row) => row.itemKey,
				),
			naming: (tx, values, workspaces) =>
				keyed(
					tx.rows(
						t.switches,
						query(Switches)
							.where((s) => and(inArray(s.itemKey, agentItemsOf(workspaces)), inArray(s.archivedAt, values)))
							.orderBy((s) => s.itemKey, "asc")
							.orderBy((s) => s.archivedAt, "asc"),
					),
					(row) => row.itemKey,
				),
			move: (tx, which, to) =>
				tx.updateWhere(t.switches, (s) => moving(which, s.workspace, s.archivedAt, s.itemKey), { archivedAt: to }),
		},
	];
}

/** The beginning of an agent's party key (`partyKey`: `agent/<session>`), an item's too. */
const AGENT = "agent/";

/** The session an agent's party key names. */
function sessionOf(key: PartyKey | ItemKey): SessionId {
	// The id `partyKey` wrote after `agent/`.
	return key.slice(AGENT.length) as SessionId;
}

/** Each of `rows` as where it sits and the key `keyOf` reads. */
async function* keyed<R extends { readonly workspace: WorkspaceId }>(
	rows: AsyncIterable<R>,
	keyOf: (row: R) => PartyKey | ItemKey,
): AsyncGenerator<PartyRow> {
	for await (const row of rows) yield { workspace: row.workspace, key: keyOf(row) };
}

/** The condition of a restore's move `which` over a table's workspace, stamp and party key columns. */
function moving(
	which: PartyMove,
	workspace: ColumnRef<WorkspaceId, "str">,
	archivedAt: ColumnRef<EpochMs, "int">,
	key: ColumnRef<PartyKey | ItemKey, "str">,
): Condition {
	const conditions = [inArray(workspace, which.workspaces), inArray(archivedAt, which.values)];
	if (which.keys !== undefined) conditions.push(inArray(key, which.keys));
	if (which.without !== undefined && which.without.length > 0) conditions.push(not(inArray(key, which.without)));
	return and(...conditions);
}
