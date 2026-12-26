// The archive (target §8, "Archived workspaces"): archiving and restoring a workspace's subtree, each one commit.
// An archive sets one `archivedAt`, a value no other archive has (`ArchiveClock`), on every live row of the subtree;
// the store's caches keep only live rows, so the commit takes them out of the World. A restore, through the nearest
// live workspace above, brings back exactly what that archive took (a row archived before by another archive keeps its
// own value), and each archived workspace between with every row at it, since a live row's ancestors are live.
//
// A row's stamp is the archive that holds it out: the value of a place it names that is archived (a row about a
// session's agent sits at a place too: an archive of either takes it while it is live). A restore is one
// computation over that rule: a row of an archive it involves comes back iff every workspace it names is live after it,
// else it takes the stamp of one it names that stays archived. Elevations (target §11) are held out and brought back as
// role rows are; the store's restore deletes those past their end first (`ElevationWrites.expire`), so none comes back.
// A restore tells the archive lists it changes after its commit (`Changes.archivedUnder`): the caches tell nothing of
// archived rows (an archive's lines leaving them do).
//
// Every read is in the write's own transaction, before its writes: the transaction holds the store's line from its
// start through its commit, so the caches and its SQL are as of its turn, and what it finds is what its commit changes.
// The decision is its check's, at the commit step (`tx.check`).

import {
	and,
	type ColumnRef,
	type Condition,
	type EpochMs,
	epochNow,
	epochPlus,
	eq,
	gt,
	inArray,
	invalid,
	type KindName,
	NO_TIME,
	not,
	type PartyKey,
	prefix,
	query,
	type Role,
	type SessionId,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
	type WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import type { Caches, Reads } from "./caches.ts";
import { type CheckIn, notWorkspaceBelow, type Permission } from "./checks.ts";
import type { ChangedWorkspace } from "./contract.server.ts";
import { AGENT_KEY_PREFIX, asThing, asWorkspace, partyKey, sessionOf } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Changes, Elevations, NOT_ARCHIVED, Places, pathOf, Roles, type Tables, Workspaces } from "./tables.ts";

/** What an archive or a restore names: the workspace it acts on, and the live workspace it is asked through. */
export type ArchiveArgs = { readonly parent: WorkspaceId; readonly workspace: WorkspaceId };

/** Whether one is archived after the write. */
export type ArchivedAfter = { readonly archived: boolean };

/** An archive's answer and the workspace lines it takes (`workspaces`: none when already archived). */
export type Archived = { readonly after: ArchivedAfter; readonly workspaces: readonly WorkspaceId[] };

/** A restore's answer (`after`) and the things it brought back (`things`: none for a workspace already live). */
export type Restored = { readonly after: ArchivedAfter; readonly things: readonly ThingId[] };

/**
 * What an archive found at its turn: the live subtree it takes; or a workspace archived already (nothing to do), with
 * its parent; or no such workspace.
 */
type Archiving =
	| {
			readonly kind: "archive";
			readonly workspaces: readonly WorkspaceId[];
			/** Those hanging from it by standing lines, each with its workspace kind, it first: what the plugins are told. */
			readonly lines: readonly ChangedWorkspace[];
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
	readonly workspace: WorkspaceId;
	readonly pathText: WorkspacePath;
	readonly value: EpochMs;
	readonly between: readonly { readonly workspace: WorkspaceId; readonly kind: KindName; readonly value: EpochMs }[];
};

/**
 * What a restore changes, read whole before it writes (`ArchiveWrites.#restorePlan`): the archives it involves, the
 * workspaces coming back, the things whose places come back, and per table naming parties (the role rows, the
 * elevations) the agents held out that its rows in those workspaces name (of sessions staying archived) and the rows
 * taking another stamp than their workspace's (back elsewhere, or held out), grouped by that stamp.
 */
type RestorePlan = {
	/** Its target's archive value and each workspace between's. */
	readonly values: readonly EpochMs[];
	/** The subtree its target's archive took (index `archived_under`), and the workspaces between. */
	readonly coming: readonly WorkspaceId[];
	/**
	 * Those hanging from the target by standing lines, it first, then the workspaces between, each with its workspace
	 * kind: what the plugins are told.
	 */
	readonly lines: readonly ChangedWorkspace[];
	/** The places whose rows come back: the workspaces coming back and the things living there. */
	readonly places: readonly ThingOrWorkspaceId[];
	readonly things: readonly ThingId[];
	/** The role rows taking another stamp than their workspace's (`RestoreSplit`). */
	readonly roles: RestoreSplit;
	/** The elevations taking another stamp than their workspace's (`RestoreSplit`). */
	readonly elevations: RestoreSplit;
	/**
	 * The sessions a row coming back live gives their agents a role outside of (at another place, or on a thing living
	 * elsewhere): each goes Private in the restore's commit, as a put of that row makes it (target §11).
	 */
	readonly closing: readonly WorkspaceId[];
};

/** Rows taking one stamp: the places they sit at and the party keys they name, as the reads matched them. */
type Group = { readonly places: Set<ThingOrWorkspaceId>; readonly keys: Set<PartyKey> };

/**
 * A table's rows naming parties that a restore leaves out of its move back to live: the agents held out in the
 * workspaces coming back (`held`), and every row taking another stamp, grouped by that stamp (`moves`).
 */
type RestoreSplit = { readonly heldOut: readonly PartyKey[]; readonly moves: ReadonlyMap<EpochMs, Group> };

/** A role row a restore found naming an agent, and the workspace whose stamp it takes (`""`: none, it comes back). */
type Stay = { readonly at: ThingOrWorkspaceId; readonly key: PartyKey; readonly holder: WorkspaceId };

/** The archive's writes inside the store's transactions (see the file's head). */
export class ArchiveWrites {
	readonly #t: Tables;
	readonly #c: Caches;
	readonly #making: (workspaces: ReadonlySet<WorkspaceId>, things: ReadonlySet<ThingId>) => boolean;

	/**
	 * Writes in `t`, reading the live rows from `c`; `making` tells whether a committed make whose `made` has not run
	 * yet acts in the workspaces or on the things (an archive waits for it: its hook would write in a workspace nobody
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
	 * Archives workspace `workspace`, right below `parent`, with everything live in its subtree, under `permission`
	 * (none: server code): one value for every row it takes. One archived already changes nothing. Its lines leave the
	 * caches in its commit, which asks the archive lists at, above and below them (`list-watches.ts`), and tells the
	 * plugins (`changes.workspaceChanges`). `kept` throws, in the check, when its subtree may not be archived (a thing a
	 * locked switch keeps lives there: `store.ts`). Returns the workspace lines that leave, for request cleanup in the
	 * same write.
	 */
	async archive(
		tx: Tx,
		args: ArchiveArgs,
		permission: Permission | undefined,
		check: CheckIn,
		kept: () => void,
		changes: Pick<Changes, "workspaceChanges">,
	): Promise<Archived> {
		const found = await this.#archiving(tx, args.workspace);
		check({
			permission,
			structure: (asks) => {
				archiveRefusal(asks.reads, args, found);
				if (found.kind === "archive") kept();
			},
		});
		if (found.kind !== "archive") return { after: ARCHIVED, workspaces: [] };
		const value = await this.#nextValue(tx);
		const t = this.#t;
		const set = { archivedAt: value };
		const { workspaces, things } = found;
		this.#take(tx, workspaces, things, value);
		changes.workspaceChanges.push({ change: "archived", top: args.workspace, workspaces: found.lines });
		tx.updateWhere(t.things, (r) => and(inArray(r.thing, things), eq(r.archivedAt, NOT_ARCHIVED)), set);
		const rows = [...workspaces, ...things];
		tx.updateWhere(t.marks, (m) => and(inArray(m.row, rows), eq(m.archivedAt, NOT_ARCHIVED)), set);
		return { after: ARCHIVED, workspaces };
	}

	/**
	 * Restores workspace `workspace`, archived below `parent` (the nearest live workspace above it), under `permission`
	 * (none: server code): what its archive took, and each archived workspace between with every row at it. One live
	 * changes nothing. One computation (`#restorePlan`): every read first, then the writes, each naming the rows it
	 * moves by the workspaces and parties the reads matched them by. The workspaces coming back are told to the plugins
	 * (`changes.workspaceChanges`).
	 */
	async restore(
		tx: Tx,
		args: ArchiveArgs,
		permission: Permission | undefined,
		check: CheckIn,
		changes: Pick<Changes, "archivedUnder" | "workspaceChanges">,
		ended: EpochMs,
	): Promise<Restored> {
		const found = await this.#restoring(tx, args);
		check({ permission, structure: (asks) => restoreRefusal(asks.reads, args, found) });
		if (found.kind !== "restore") return NOTHING_RESTORED;
		// The first workspace coming back changes the archive lists at and above the parent; those between were archived,
		// so no list at them is open.
		changes.archivedUnder.add(args.parent);
		const plan = await this.#restorePlan(tx, found, ended);
		this.#writeRestore(tx, plan);
		changes.workspaceChanges.push({ change: "restored", top: args.workspace, workspaces: plan.lines });
		return { after: LIVE, things: plan.things };
	}

	/**
	 * Takes the rows of `workspaces` and of `things` (living there) whose `archivedAt` is 0 into archive `value`: their
	 * lines, the things' places, the role rows and elevations at them and the switches there, and the role rows and
	 * elevations elsewhere naming their sessions' agents. A row an archive took before keeps its stamp: a place it names
	 * is archived with it, and a restore gives it the stamp of one staying archived until every one it names is live.
	 */
	#take(tx: Tx, workspaces: readonly WorkspaceId[], things: readonly ThingId[], value: EpochMs): void {
		const t = this.#t;
		const set = { archivedAt: value };
		const agents = agentKeysOf(workspaces);
		const places: ThingOrWorkspaceId[] = [...workspaces, ...things];
		tx.updateWhere(t.workspaces, (w) => and(inArray(w.workspace, workspaces), eq(w.archivedAt, NOT_ARCHIVED)), {
			...set,
			archived: true,
		});
		tx.updateWhere(t.places, (p) => and(inArray(p.workspace, workspaces), eq(p.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.switches, (s) => and(inArray(s.workspace, workspaces), eq(s.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.roles, (r) => and(inArray(r.at, places), eq(r.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.roles, (r) => and(inArray(r.partyKey, agents), eq(r.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.elevations, (e) => and(inArray(e.at, workspaces), eq(e.archivedAt, NOT_ARCHIVED)), set);
		tx.updateWhere(t.elevations, (e) => and(inArray(e.partyKey, agents), eq(e.archivedAt, NOT_ARCHIVED)), set);
	}

	/**
	 * What restoring `found` changes (`RestorePlan`), every read before any write (a read after a bulk write on its
	 * table is refused). A row of an involved archive comes back iff every workspace it names is live after the restore:
	 * the one it sits in, and for a row naming a session's agent that session. One that stays out takes the stamp of a
	 * workspace it names that stays archived, whose restore brings it back. Each read is one statement naming the
	 * involved archives and the workspaces or agents whole (a row of one archive may sit in a workspace of another: one
	 * an archive below took while it was live), so the values bound grow with the workspaces coming back and the
	 * archives, never their product: the rows in the workspaces coming back that name an agent (index `live`), the rows
	 * elsewhere naming their agents (`archived_party`, `archived_item`), then a line per workspace holding rows out;
	 * O(the rows restored and those they name).
	 */
	async #restorePlan(tx: Tx, found: Restore, ended: EpochMs): Promise<RestorePlan> {
		const t = this.#t;
		const values = [...new Set([found.value, ...found.between.map(({ value }) => value)])];
		const coming: WorkspaceId[] = [];
		const takenLines: SubtreeLine[] = [];
		const taken = query(Workspaces)
			.where((w) => and(eq(w.archivedAt, found.value), prefix(w.pathText, found.pathText)))
			.orderBy((w) => w.pathText, "asc");
		for await (const line of tx.rows(t.workspaces, taken)) {
			coming.push(line.workspace);
			takenLines.push(line);
		}
		for (const { workspace } of found.between) coming.push(workspace);
		const lines = [
			...hangingFrom(found.workspace, takenLines),
			...found.between.map(({ workspace, kind }) => ({ workspace, kind })),
		];
		const back = new Set(coming);
		const liveAfter = (workspace: WorkspaceId) =>
			back.has(workspace) || this.#c.workspaces.get({ workspace }) !== undefined;
		const things = new Set<ThingId>();
		// Index `archived`: the workspaces coming back, each searched for the archives involved.
		const placed = query(Places)
			.where((p) => and(inArray(p.workspace, coming), inArray(p.archivedAt, values)))
			.orderBy((p) => p.workspace, "asc");
		for await (const { thing } of tx.rows(t.places, placed)) things.add(thing);

		// The places whose rows come back: the workspaces and the things living there (a thing's rows sit at it).
		const places: ThingOrWorkspaceId[] = [...coming, ...things];
		for (const thing of things) back.add(thing as string as WorkspaceId);
		// The sessions made Private: an agents' row or elevation coming back live at a place outside its session.
		const closing = new Set<WorkspaceId>();
		const agents = agentKeysOf(coming);
		const roles = await restoreSplit(tx, t, { back, liveAfter, closing }, [
			agentRowsIn(tx, t, values, places),
			rowsNaming(tx, t, values, agents),
		]);
		const elevations = await restoreSplit(tx, t, { back, liveAfter, closing }, [
			agentElevationsIn(tx, t, values, coming, ended),
			elevationsNaming(tx, t, values, agents, ended),
		]);
		return { values, coming, lines, places, things: [...things], roles, elevations, closing: [...closing] };
	}

	/**
	 * Writes a restore's plan: the rows of the involved archives in the workspaces coming back but those naming an agent
	 * held out, back; each group of rows naming parties to its stamp, named by the workspaces and keys its rows were
	 * matched by (any row of an involved archive in one of them naming one of the keys is one of the group's: it is
	 * matched by the same reads and takes the same stamp); the things whose places come back and the marks on all of
	 * these, back. The move back to live runs first, and that order matters in one case: a group may name a workspace
	 * coming back together with a key held out only elsewhere (not in `held`), and a row of that workspace naming that
	 * key belongs back live; the move to live takes it first, so the group's move after it (of the archives' values) no
	 * longer matches it. Run the other way round, the group would stamp it.
	 */
	#writeRestore(tx: Tx, plan: RestorePlan): void {
		const t = this.#t;
		const { values, coming, places, roles, elevations } = plan;
		const live = { archivedAt: NOT_ARCHIVED };
		tx.updateWhere(t.workspaces, (w) => and(inArray(w.workspace, coming), inArray(w.archivedAt, values)), {
			...live,
			archived: false,
		});
		tx.updateWhere(t.places, (p) => and(inArray(p.workspace, coming), inArray(p.archivedAt, values)), live);
		tx.updateWhere(t.switches, (s) => and(inArray(s.workspace, coming), inArray(s.archivedAt, values)), live);
		moveRoles(tx, t, { places, values, without: roles.heldOut }, NOT_ARCHIVED);
		for (const [stamp, group] of roles.moves) {
			moveRoles(tx, t, { places: [...group.places], values, keys: [...group.keys] }, stamp);
		}
		// The elevations move as the role rows do.
		moveElevations(tx, t, { places: coming, values, without: elevations.heldOut }, NOT_ARCHIVED);
		for (const [stamp, group] of elevations.moves) {
			moveElevations(tx, t, { places: [...group.places], values, keys: [...group.keys] }, stamp);
		}
		tx.updateWhere(t.things, (r) => and(inArray(r.thing, plan.things), gt(r.archivedAt, NOT_ARCHIVED)), live);
		const rows = [...coming, ...plan.things];
		tx.updateWhere(t.marks, (m) => and(inArray(m.row, rows), gt(m.archivedAt, NOT_ARCHIVED)), live);
		if (plan.closing.length > 0)
			tx.updateWhere(t.workspaces, (w) => inArray(w.workspace, plan.closing), { private: true });
	}

	/**
	 * What archiving `workspace` takes, read at the write's turn: its line on disk (archived already, or none), and from
	 * the caches its live subtree (index `under`), the things living there (each lives in one place), whether a make
	 * among them is still to run `made`; or none to take.
	 */
	async #archiving(tx: Tx, workspace: WorkspaceId): Promise<Archiving> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		if (line === undefined) return NO_ARCHIVE;
		if (line.archivedAt !== NOT_ARCHIVED) return { kind: "archived", parent: line.parent };
		// What it takes is live: the caches' rows (the body holds the store's line, so they are as of its turn).
		const c = this.#c;
		const under = [...c.workspaces.index("under").get(line.pathText).values()];
		const workspaces = under.map((row) => row.workspace);
		const lines = hangingFrom(workspace, under);
		const inside = new Set(workspaces);
		const things: ThingId[] = [];
		for (const at of workspaces) for (const { thing } of c.places.index("here").get(at).values()) things.push(thing);
		return { kind: "archive", workspaces, lines, things, making: this.#making(inside, new Set(things)) };
	}

	/**
	 * What restoring `workspace` through `parent` brings back, read on disk at the write's turn: its archive's value and
	 * the workspaces between `parent` and it (each with its value); or its line live, or no workspace of it below
	 * `parent`.
	 */
	async #restoring(tx: Tx, { parent, workspace }: ArchiveArgs): Promise<Restoring> {
		const t = this.#t;
		const line = await tx.get(t.workspaces, { workspace });
		if (line === undefined) return NONE;
		const path = pathOf(line.pathText);
		if (line.archivedAt === NOT_ARCHIVED) return { kind: "live", path };
		const at = path.indexOf(parent);
		if (at === -1 || at === path.length - 1) return NONE;
		const between: { workspace: WorkspaceId; kind: KindName; value: EpochMs }[] = [];
		for (const workspace of path.slice(at + 1, -1)) {
			const above = await tx.get(t.workspaces, { workspace });
			if (above === undefined) return NONE;
			between.push({ workspace, kind: above.kind, value: above.archivedAt });
		}
		return { kind: "restore", workspace, pathText: line.pathText, value: line.archivedAt, between };
	}

	/**
	 * The next archive's value: the clock's time, or one past the last value when the clock went back (one row,
	 * `ArchiveClock`), written in the archive's commit.
	 */
	async #nextValue(tx: Tx): Promise<EpochMs> {
		const last = (await tx.get(this.#t.archiveClock, CLOCK))?.archivedAt ?? NOT_ARCHIVED;
		const now = epochNow();
		const value = now > last ? now : epochPlus(last, 1);
		tx.put(this.#t.archiveClock, { ...CLOCK, archivedAt: value });
		return value;
	}
}

/** A workspace line of a subtree as `hangingFrom` reads it. */
type SubtreeLine = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly parent: WorkspaceId;
	readonly pathText: WorkspacePath;
};

/**
 * The lines of `lines`, a subtree of `top` read by path, that hang from `top` by lines still standing, `top` first, each
 * after its parent (path order: a path sorts before those below it): a line below a cut one, waiting for its removal's
 * sweep, is gone already and none of them.
 */
function hangingFrom(top: WorkspaceId, lines: readonly SubtreeLine[]): ChangedWorkspace[] {
	const byPath = [...lines].sort((a, b) => (a.pathText < b.pathText ? -1 : a.pathText > b.pathText ? 1 : 0));
	const hanging = new Set<WorkspaceId>();
	const told: ChangedWorkspace[] = [];
	for (const { workspace, kind, parent } of byPath) {
		if (workspace !== top && !hanging.has(parent)) continue;
		hanging.add(workspace);
		told.push({ workspace, kind });
	}
	return told;
}

const CLOCK = { clock: "archive" } as const;

/** A stay's holder when none holds it: its row comes back with the restore. */
const NO_HOLDER = "" as WorkspaceId;
const ARCHIVED: ArchivedAfter = { archived: true };
const LIVE: ArchivedAfter = { archived: false };

/** A restore of a workspace already live: nothing brought back. */
const NOTHING_RESTORED: Restored = { after: LIVE, things: [] };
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

/**
 * The keys of the agents of sessions `workspaces` (what role rows naming them carry), built once per archive or
 * restore.
 */
export function agentKeysOf(workspaces: readonly WorkspaceId[]): readonly PartyKey[] {
	return workspaces.map((workspace) => partyKey({ kind: "agent", session: sessionOf(workspace) }));
}

/** Where a role row at `at` sits for a restore: the workspace itself, or a thing's place (on disk: archived too). */
export async function placeOf(tx: Tx, t: Tables, at: ThingOrWorkspaceId): Promise<WorkspaceId> {
	return (await tx.get(t.places, { thing: asThing(at) }))?.workspace ?? asWorkspace(at);
}

/**
 * Whether a role row naming session `session`'s agents, coming back live at `place` with `role`, makes the session
 * Private (target §11: a put of an agents' row outside their session closes it): a role other than none, at a place
 * other than the session. The restore's rule, and the archive list's when it judges what a restore would give.
 */
export function closesSession(role: Role, place: WorkspaceId, session: WorkspaceId): boolean {
	return role !== "none" && place !== session;
}

/** A role row or an elevation (as Admin) as a restore reads it: where it sits and its party's key. */
type PlacedRow = { readonly at: ThingOrWorkspaceId; readonly key: PartyKey; readonly role: Role };

/**
 * What a restore's plan reads a table's rows naming parties against: the workspaces and things coming back (`back`),
 * whether a workspace is live after it (`liveAfter`), and the sessions it makes Private (`closing`, filled here).
 */
type HeldScope = {
	readonly back: ReadonlySet<WorkspaceId>;
	readonly liveAfter: (workspace: WorkspaceId) => boolean;
	readonly closing: Set<WorkspaceId>;
};

/**
 * Which of one table's rows naming parties a restore leaves out of its move back to live (`RestoreSplit`), from its
 * rows in the places coming back that name an agent (`inPlaces`) and its rows elsewhere naming those places' agents
 * (`naming`): a row comes back iff every workspace it names is live after the restore, else it takes the stamp of one
 * it names that stays archived. A row coming back live outside its agents' session closes that session
 * (`scope.closing`).
 */
async function restoreSplit(
	tx: Tx,
	t: Tables,
	{ back, liveAfter, closing }: HeldScope,
	[inPlaces, naming]: readonly [AsyncIterable<PlacedRow>, AsyncIterable<PlacedRow>],
): Promise<RestoreSplit> {
	const stays: Stay[] = [];
	const returns = ({ key, role }: PlacedRow, place: WorkspaceId) => {
		const session: WorkspaceId = sessionOfAgent(key);
		if (closesSession(role, place, session)) closing.add(session);
	};
	for await (const row of inPlaces) {
		const session = sessionOfAgent(row.key);
		if (!liveAfter(session)) stays.push({ at: row.at, key: row.key, holder: session });
		else returns(row, await placeOf(tx, t, row.at));
	}
	for await (const row of naming) {
		if (back.has(row.at as WorkspaceId)) continue;
		const holder = await placeOf(tx, t, row.at);
		const live = liveAfter(holder);
		stays.push({ at: row.at, key: row.key, holder: live ? NO_HOLDER : holder });
		if (live) returns(row, holder);
	}
	const stamps = new Map<WorkspaceId, EpochMs | undefined>([[NO_HOLDER, NOT_ARCHIVED]]);
	for (const { holder } of stays) {
		if (!stamps.has(holder)) stamps.set(holder, (await tx.get(t.workspaces, { workspace: holder }))?.archivedAt);
	}
	const kept = new Set<PartyKey>();
	const moves = new Map<EpochMs, Group>();
	for (const { at, key, holder } of stays) {
		const stamp = stamps.get(holder);
		// A holder gone (its rows went with it) moves nothing.
		if (stamp === undefined) continue;
		if (back.has(at as WorkspaceId)) kept.add(key);
		const group = moves.get(stamp) ?? { places: new Set<ThingOrWorkspaceId>(), keys: new Set<PartyKey>() };
		moves.set(stamp, group);
		group.places.add(at);
		group.keys.add(key);
	}
	return { heldOut: [...kept], moves };
}

/**
 * Which role rows a restore's write moves: at `places`, of the involved archives `values`, naming `keys` or none of
 * `without`.
 */
type RoleMove = {
	readonly places: readonly ThingOrWorkspaceId[];
	readonly values: readonly EpochMs[];
	readonly keys?: readonly PartyKey[];
	readonly without?: readonly PartyKey[];
};

/** The role rows at `places` of the archives `values` naming an agent (index `live`). */
async function* agentRowsIn(
	tx: Tx,
	t: Tables,
	values: readonly EpochMs[],
	places: readonly ThingOrWorkspaceId[],
): AsyncGenerator<PlacedRow> {
	const rows = query(Roles).where((r) =>
		and(inArray(r.archivedAt, values), inArray(r.at, places), prefix(r.partyKey, AGENT_KEY_PREFIX)),
	);
	for await (const row of tx.rows(t.roles, rows)) yield { at: row.at, key: row.partyKey, role: row.role };
}

/** The role rows of the archives `values` naming one of `agents` (index `archived_party`). */
async function* rowsNaming(
	tx: Tx,
	t: Tables,
	values: readonly EpochMs[],
	agents: readonly PartyKey[],
): AsyncGenerator<PlacedRow> {
	const rows = query(Roles)
		.where((r) => and(inArray(r.partyKey, agents), inArray(r.archivedAt, values)))
		.orderBy((r) => r.partyKey, "asc")
		.orderBy((r) => r.archivedAt, "asc");
	for await (const row of tx.rows(t.roles, rows)) yield { at: row.at, key: row.partyKey, role: row.role };
}

/**
 * The elevations at `places` (workspaces) of the archives `values` naming an agent (index `live`), as Admin rows; those
 * ended by `ended` left out (the restore's expire deleted them in its transaction, which these reads don't see).
 */
async function* agentElevationsIn(
	tx: Tx,
	t: Tables,
	values: readonly EpochMs[],
	places: readonly WorkspaceId[],
	ended: EpochMs,
): AsyncGenerator<PlacedRow> {
	const rows = query(Elevations).where((e) =>
		and(inArray(e.archivedAt, values), inArray(e.at, places), prefix(e.partyKey, AGENT_KEY_PREFIX)),
	);
	for await (const row of tx.rows(t.elevations, rows))
		if (!endedBy(row.until, ended)) yield { at: row.at, key: row.partyKey, role: "admin" };
}

/** The elevations of the archives `values` naming one of `agents` (index `archived_party`), as `agentElevationsIn`. */
async function* elevationsNaming(
	tx: Tx,
	t: Tables,
	values: readonly EpochMs[],
	agents: readonly PartyKey[],
	ended: EpochMs,
): AsyncGenerator<PlacedRow> {
	const rows = query(Elevations)
		.where((e) => and(inArray(e.partyKey, agents), inArray(e.archivedAt, values)))
		.orderBy((e) => e.partyKey, "asc")
		.orderBy((e) => e.archivedAt, "asc");
	for await (const row of tx.rows(t.elevations, rows))
		if (!endedBy(row.until, ended)) yield { at: row.at, key: row.partyKey, role: "admin" };
}

/** Whether an elevation ending at `until` has ended by `now` (`NO_TIME`: it ends only when taken back). */
export function endedBy(until: EpochMs, now: EpochMs): boolean {
	return until !== NO_TIME && until <= now;
}

/** Moves the role rows `which` picks to stamp `to`. */
function moveRoles(tx: Tx, t: Tables, which: RoleMove, to: EpochMs): void {
	tx.updateWhere(t.roles, (r) => moving(which, r.at, r.archivedAt, r.partyKey), { archivedAt: to });
}

/** Moves the elevations `which` picks to stamp `to`. */
function moveElevations(tx: Tx, t: Tables, which: RoleMove, to: EpochMs): void {
	tx.updateWhere(t.elevations, (e) => moving(which, e.at, e.archivedAt, e.partyKey), { archivedAt: to });
}

/** The session an agent's party key names. */
export function sessionOfAgent(key: PartyKey): SessionId {
	// The id `partyKey` wrote after `agent/`.
	return key.slice(AGENT_KEY_PREFIX.length) as SessionId;
}

/** The condition of a restore's move `which` over the roles table's place, stamp and party key columns. */
function moving(
	which: RoleMove,
	at: ColumnRef<ThingOrWorkspaceId, "str">,
	archivedAt: ColumnRef<EpochMs, "int">,
	key: ColumnRef<PartyKey, "str">,
): Condition {
	const conditions = [inArray(at, which.places), inArray(archivedAt, which.values)];
	if (which.keys !== undefined) conditions.push(inArray(key, which.keys));
	if (which.without !== undefined && which.without.length > 0) conditions.push(not(inArray(key, which.without)));
	return and(...conditions);
}
