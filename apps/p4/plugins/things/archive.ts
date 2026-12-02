// The archive (target §8, "Archived workspaces"): archiving a workspace is one commit that sets one `archivedAt`, a
// value no other archive has (`ArchiveClock`), on every live row of its subtree: the lines, what is linked, put in,
// switched and given there; the rows naming its sessions' agents elsewhere; the things left with no live link; the marks
// on all of these. The store's caches keep only live rows (`caches.ts`), so the commit takes them out of the World:
// the subtree is no workspace of anyone's until it is restored (nothing holds it, nothing lists it but its parent's
// archive, read on disk). A restore is one commit too, through the nearest live workspace above: exactly what that
// archive took (a row archived before by another archive keeps its own value), and each archived workspace between
// with every row at it (its line, links, members, switches, ticks, marks; not its other children), since a live row's
// ancestors are live; the things whose links come back come back whatever took them.
//
// Every read is in the write's own transaction, before its writes: the transaction holds the store's line from its
// start through its commit, so the caches (what an archive takes is live: their rows) and its SQL (what a restore
// brings back is archived: on disk) are as of its turn, and what it finds is what its commit changes. The decision is
// its check's, at the commit step (`tx.check`: Link at the parent, then the structure over the caches through the step
// and what the reads found).

import { and, eq, gt, inArray, invalid, prefix, query, type Tx } from "@earendil-works/p4/v1";
import type { Caches, Reads } from "./caches.ts";
import type { CheckIn, Permission } from "./checks.ts";
import { partyKey } from "./contract.ts";
import { messages } from "./messages.ts";
import { Links, slices, type Tables, Workspaces } from "./tables.ts";

/** What an archive or a restore names: the workspace it acts on, and the live workspace it is asked through. */
export type ArchiveArgs = { readonly parent: string; readonly thing: string };

/** Whether one is archived after the write. */
export type ArchivedAfter = { readonly archived: boolean };

/**
 * What an archive found at its turn: the live subtree it takes; or a workspace archived already (nothing to do), with
 * its parent; or no such workspace.
 */
type Archiving =
	| {
			readonly kind: "archive";
			readonly workspaces: readonly string[];
			readonly things: readonly string[];
			/** Whether a make in the subtree has not run its `made` yet. */
			readonly making: boolean;
	  }
	| { readonly kind: "archived"; readonly parent: string }
	| { readonly kind: "none" };

/**
 * What a restore found at its turn: its target's archive and the archived workspaces between it and the parent, each
 * with its own archive's value; or its target live (nothing to do), or no archived workspace below the parent.
 */
type Restoring =
	| {
			readonly kind: "restore";
			readonly pathText: string;
			readonly value: number;
			readonly between: readonly { readonly workspace: string; readonly value: number }[];
	  }
	| { readonly kind: "live"; readonly path: readonly string[] }
	| { readonly kind: "none" };

/** The archive's writes inside the store's transactions (see the file's head). */
export class ArchiveWrites {
	readonly #t: Tables;
	readonly #c: Caches;
	readonly #making: (workspaces: ReadonlySet<string>, things: ReadonlySet<string>) => boolean;

	/**
	 * Writes in `t`, reading the live rows from `c`; `making` tells whether a committed make whose `made` has not run yet
	 * acts in the workspaces or on the things (an archive waits for it: its hook would write in a workspace nobody
	 * holds).
	 */
	constructor(
		t: Tables,
		c: Caches,
		making: (workspaces: ReadonlySet<string>, things: ReadonlySet<string>) => boolean,
	) {
		this.#t = t;
		this.#c = c;
		this.#making = making;
	}

	/**
	 * Archives workspace `thing`, right below `parent`, with everything live in its subtree, under `permission` (none:
	 * server code): one value for every row it takes. One archived already changes nothing.
	 */
	async archive(
		tx: Tx,
		args: ArchiveArgs,
		permission: Permission | undefined,
		check: CheckIn,
	): Promise<ArchivedAfter> {
		const found = await this.#archiving(tx, args.thing);
		check({ permission, structure: (asks) => archiveRefusal(asks.reads, args, found) });
		if (found.kind !== "archive") return ARCHIVED;
		const value = await this.#nextValue(tx);
		const t = this.#t;
		const set = { archivedAt: value };
		const { workspaces, things } = found;
		this.#move(tx, workspaces, 0, value);
		tx.updateWhere(t.things, (r) => and(inArray(r.thing, things), eq(r.archivedAt, 0)), set);
		const rows = [...workspaces, ...things];
		tx.updateWhere(t.marks, (m) => and(inArray(m.row, rows), eq(m.archivedAt, 0)), set);
		return ARCHIVED;
	}

	/**
	 * Restores workspace `thing`, archived below `parent` (the nearest live workspace above it), under `permission`
	 * (none: server code): what its archive took, and each archived workspace between with every row at it. One live
	 * changes nothing.
	 */
	async restore(
		tx: Tx,
		args: ArchiveArgs,
		permission: Permission | undefined,
		check: CheckIn,
	): Promise<ArchivedAfter> {
		const found = await this.#restoring(tx, args);
		check({ permission, structure: (asks) => restoreRefusal(asks.reads, args, found) });
		if (found.kind !== "restore") return LIVE;
		const t = this.#t;
		// Its subtree as its archive took it (index `archived_under`), then each workspace between with its own value.
		const taken = query(Workspaces)
			.where((w) => and(eq(w.archivedAt, found.value), prefix(w.pathText, found.pathText)))
			.orderBy((w) => w.pathText, "asc");
		const back = [{ workspaces: [] as string[], value: found.value }];
		for await (const line of tx.rows(t.workspaces, taken)) back[0]!.workspaces.push(line.workspace);
		for (const { workspace, value } of found.between) back.push({ workspaces: [workspace], value });
		// The things whose links come back (their workspaces' keys, a slice at a time).
		const things = new Set<string>();
		for (const { workspaces, value } of back) {
			for (const slice of slices(workspaces)) {
				const links = query(Links).where((l) => and(inArray(l.workspace, slice), eq(l.archivedAt, value)));
				for await (const link of tx.rows(t.links, links)) things.add(link.thing);
			}
		}
		const live = { archivedAt: 0 };
		for (const { workspaces, value } of back) this.#move(tx, workspaces, value, 0);
		const thingsBack = [...things];
		tx.updateWhere(t.things, (r) => and(inArray(r.thing, thingsBack), gt(r.archivedAt, 0)), live);
		const rows = [...back.flatMap(({ workspaces }) => workspaces), ...thingsBack];
		tx.updateWhere(t.marks, (m) => and(inArray(m.row, rows), gt(m.archivedAt, 0)), live);
		return LIVE;
	}

	/**
	 * Moves the rows of `workspaces` whose `archivedAt` is `from` to `to`: their lines, what is linked, given, switched
	 * and put in there, and what other workspaces wrote about their sessions' agents (present, given or hidden there).
	 */
	#move(tx: Tx, workspaces: readonly string[], from: number, to: number): void {
		const t = this.#t;
		const set = { archivedAt: to };
		const agents = workspaces.map((session) => partyKey({ kind: "agent", session }));
		tx.updateWhere(t.workspaces, (w) => and(inArray(w.workspace, workspaces), eq(w.archivedAt, from)), set);
		tx.updateWhere(t.links, (l) => and(inArray(l.workspace, workspaces), eq(l.archivedAt, from)), set);
		tx.updateWhere(t.ticks, (g) => and(inArray(g.workspace, workspaces), eq(g.archivedAt, from)), set);
		tx.updateWhere(t.switches, (s) => and(inArray(s.workspace, workspaces), eq(s.archivedAt, from)), set);
		tx.updateWhere(t.workspaceMembers, (m) => and(inArray(m.workspace, workspaces), eq(m.archivedAt, from)), set);
		tx.updateWhere(t.workspaceMembers, (m) => and(inArray(m.partyKey, agents), eq(m.archivedAt, from)), set);
		tx.updateWhere(t.ticks, (g) => and(inArray(g.partyKey, agents), eq(g.archivedAt, from)), set);
		tx.updateWhere(t.switches, (s) => and(inArray(s.itemKey, agents), eq(s.archivedAt, from)), set);
	}

	/**
	 * What archiving `workspace` takes, read at the write's turn: its line on disk (archived already, or none), and from
	 * the caches its live subtree (index `under`), the things linked there that no live link elsewhere keeps (index
	 * `byThing`), whether a make among them is still to run `made`; or none to take.
	 */
	async #archiving(tx: Tx, workspace: string): Promise<Archiving> {
		const line = await tx.get(this.#t.workspaces, { workspace });
		if (line === undefined) return NO_ARCHIVE;
		if (line.archivedAt !== 0) return { kind: "archived", parent: line.parent };
		// What it takes is live: the caches' rows (the body holds the store's line, so they are as of its turn).
		const c = this.#c;
		const workspaces: string[] = [];
		for (const row of c.workspaces.index("under").get(line.pathText).values()) workspaces.push(row.workspace);
		const inside = new Set(workspaces);
		const seen = new Set<string>();
		const things: string[] = [];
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
	 * What restoring `thing` through `parent` brings back, read on disk at the write's turn: its archive's value and the
	 * workspaces between `parent` and it (each with its value); or its line live, or no workspace of it below `parent`.
	 */
	async #restoring(tx: Tx, { parent, thing }: ArchiveArgs): Promise<Restoring> {
		const t = this.#t;
		const line = await tx.get(t.workspaces, { workspace: thing });
		if (line === undefined) return NONE;
		if (line.archivedAt === 0) return { kind: "live", path: line.path };
		const at = line.path.indexOf(parent);
		if (at === -1 || at === line.path.length - 1) return NONE;
		const between: { workspace: string; value: number }[] = [];
		for (const workspace of line.path.slice(at + 1, -1)) {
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
	async #nextValue(tx: Tx): Promise<number> {
		const last = (await tx.get(this.#t.archiveClock, CLOCK))?.last ?? 0;
		const value = Math.max(Date.now(), last + 1);
		tx.put(this.#t.archiveClock, { ...CLOCK, last: value });
		return value;
	}
}

const CLOCK = { clock: "archive" } as const;
const ARCHIVED: ArchivedAfter = { archived: true };
const LIVE: ArchivedAfter = { archived: false };
const NO_ARCHIVE: Archiving = { kind: "none" };
const NONE: Restoring = { kind: "none" };

/**
 * Throws unless the archive may proceed, over the caches through its step (`c`) and what it found: `thing` a live
 * workspace right below `parent` whose makes have run `made`, or one archived already right below it (nothing to do: a
 * repeat).
 */
export function archiveRefusal(c: Reads, { parent, thing }: ArchiveArgs, found: Archiving): void {
	if (found.kind === "archived" && found.parent === parent) return;
	const line = c.workspaces.get({ workspace: thing });
	if (found.kind !== "archive" || line === undefined || line.parent !== parent || parent === "") {
		throw notBelow(thing, parent);
	}
	if (found.making) {
		throw invalid("args", `things: ${thing} is still being made`, { message: messages.message("stillMaking") });
	}
}

/**
 * Throws unless the restore may proceed, over the caches through its step (`c`) and what it found: `parent` live,
 * `thing` archived below it with every workspace between archived (`parent` the nearest live one above it), or
 * `thing` live below it (nothing to do: a repeat).
 */
export function restoreRefusal(c: Reads, { parent, thing }: ArchiveArgs, found: Restoring): void {
	if (found.kind === "live" && found.path.slice(0, -1).includes(parent)) return;
	if (found.kind === "live") throw notBelow(thing, parent);
	if (found.kind === "none" || c.workspaces.get({ workspace: parent }) === undefined) throw notBelow(thing, parent);
	if (found.between.some(({ value }) => value === 0)) {
		throw invalid("args", `things: ${thing} is restored through the nearest live workspace above it`, {
			message: messages.message("restoreFromNearest"),
		});
	}
}

/** Whether `thing` has a live link outside the workspaces `inside` (the links cache's index by thing). */
function linkedOutside(c: Caches, thing: string, inside: ReadonlySet<string>): boolean {
	for (const { workspace } of c.links.index("byThing").get(thing).values()) if (!inside.has(workspace)) return true;
	return false;
}

/** `thing` is no workspace (live to archive, archived to restore) below `parent`. */
function notBelow(thing: string, parent: string) {
	return invalid("args", `things: ${thing} is not a workspace below ${parent}`, {
		message: messages.message("notWorkspaceBelow"),
	});
}
