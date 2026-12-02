// What asks the lists that follow no workspace's access alone again (target §14): a person's roots, live or archived,
// and a workspace's archived children. A roots list is filed by its person's party keys (the person's own and their
// groups'): a commit asks it when it changed a member or switch row of one of those parties, the person (their groups,
// their owner mark), a line it shows (a rename), or any line's place or what decides presence there (a workspace moved,
// gone or made private: rare, so every roots list is asked). An archived children list is filed by its workspace and
// person: a commit asks it only when it changed who is present at or above that workspace (a member or switch row, a
// line's place or its people from above) or the person (their groups). What is archived below a workspace changes
// only by an archive, a restore or the removal of an archived workspace, which the caches can't tell: those writes ask
// the archived children lists of the workspaces they changed, and every archived roots list, after their commit
// (`archived`), naming the write's turn, so a list whose read started after that write (a commit's ask of it already
// read it again) is not read twice for it. Each list asked once per commit.

import type { WorkspaceLine } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";

/** A roots list's filing: its person, the party keys it is filed by now, the workspaces it shows, how to ask it. */
export type RootsWatch = {
	readonly person: string;
	/** Whether it lists archived roots (an archive-family write asks it). */
	readonly archived: boolean;
	parties: readonly string[];
	/** The workspaces its rows show now (a live list's: a rename re-rows them), or none (an archived one's). */
	shows(workspace: string): boolean;
	/** Asks it again; `since`: only if it hasn't read since that turn (an archive-family write's, `World.turn`). */
	ask(since?: number): void;
};

/** An archived children list's filing: its workspace, its person and how to ask it. */
export type ChildrenWatch = { readonly workspace: string; readonly person: string; ask(since?: number): void };

/** What one commit changed that these lists read (`World.apply`'s part of it). */
export type WatchedChanges = {
	/** The party keys of the member and switch rows it changed. */
	readonly parties: ReadonlySet<string>;
	/** The persons whose row or groups it changed. */
	readonly persons: ReadonlySet<string>;
	/** Its changed lines. */
	readonly lines: readonly { readonly before: WorkspaceLine | undefined; readonly after: WorkspaceLine | undefined }[];
	/** The workspaces where who is present changed: a member or switch row's, a line placed otherwise. */
	readonly presence: ReadonlySet<string>;
};

/** The filings (see the file's head). */
export class ListWatches {
	readonly #roots = new Set<RootsWatch>();
	readonly #byParty = new Map<string, Set<RootsWatch>>();
	readonly #byPerson = new Map<string, Set<RootsWatch>>();
	readonly #children = new Map<string, Set<ChildrenWatch>>();
	readonly #childrenOf = new Map<string, Set<ChildrenWatch>>();

	/** Whether nothing is filed (a commit then reads nothing here). */
	get empty(): boolean {
		return this.#roots.size === 0 && this.#children.size === 0;
	}

	/** Files `watch` under its person and parties; answers its removal. */
	roots(watch: RootsWatch): () => void {
		this.#roots.add(watch);
		addTo(this.#byPerson, watch.person, watch);
		for (const party of watch.parties) addTo(this.#byParty, party, watch);
		return () => {
			this.#roots.delete(watch);
			removeFrom(this.#byPerson, watch.person, watch);
			for (const party of watch.parties) removeFrom(this.#byParty, party, watch);
		};
	}

	/** Files `watch` under its workspace and person; answers its removal. */
	children(watch: ChildrenWatch): () => void {
		addTo(this.#children, watch.workspace, watch);
		addTo(this.#childrenOf, watch.person, watch);
		return () => {
			removeFrom(this.#children, watch.workspace, watch);
			removeFrom(this.#childrenOf, watch.person, watch);
		};
	}

	/**
	 * Asks the archived lists an archive-family write of turn `turn` changed (after its commit): the archived children
	 * lists of `under`, and every archived roots list (such writes are rare acts).
	 */
	archived(under: ReadonlySet<string>, turn: number): void {
		const asked = new Set<RootsWatch | ChildrenWatch>();
		for (const workspace of under) for (const watch of this.#children.get(workspace) ?? []) asked.add(watch);
		for (const watch of this.#roots) if (watch.archived) asked.add(watch);
		for (const watch of asked) watch.ask(turn);
	}

	/**
	 * Asks the lists `changes` reaches, each once: `partiesOf(person)` the party keys a person's lists are filed by now
	 * (refiled for a person it changed), `above(workspace)` the workspaces at and above one (its path, live).
	 */
	apply(
		changes: WatchedChanges,
		partiesOf: (person: string) => readonly string[],
		above: (workspace: string) => Iterable<string>,
	): void {
		const asked = new Set<RootsWatch | ChildrenWatch>();
		for (const person of changes.persons) {
			for (const watch of this.#byPerson.get(person) ?? []) {
				for (const party of watch.parties) removeFrom(this.#byParty, party, watch);
				watch.parties = partiesOf(person);
				for (const party of watch.parties) addTo(this.#byParty, party, watch);
				asked.add(watch);
			}
			for (const watch of this.#childrenOf.get(person) ?? []) asked.add(watch);
		}
		for (const party of changes.parties) for (const watch of this.#byParty.get(party) ?? []) asked.add(watch);
		let everyRoot = false;
		for (const { before, after } of changes.lines) {
			if (before === undefined || after === undefined || placed(before, after)) {
				// Every roots list for a line moved, gone or made private (a made one decides nobody's roots: its member
				// rows do), once for the commit.
				if (before !== undefined) everyRoot = true;
			} else if (!everyRoot && (before.name !== after.name || before.sort !== after.sort)) {
				for (const watch of this.#roots) if (watch.shows(after.workspace)) asked.add(watch);
			}
		}
		if (everyRoot) for (const watch of this.#roots) asked.add(watch);
		if (changes.presence.size > 0) {
			for (const [workspace, watches] of this.#children) {
				if (reaches(changes.presence, above(workspace))) for (const watch of watches) asked.add(watch);
			}
		}
		for (const watch of asked) watch.ask();
	}
}

/** Whether one of `path`'s workspaces is in `changed`. */
function reaches(changed: ReadonlySet<string>, path: Iterable<string>): boolean {
	for (const workspace of path) if (changed.has(workspace)) return true;
	return false;
}

/** Whether a line's place or what decides presence there changed (its parent, path, or the people from above). */
export function placed(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.parent !== after.parent || before.pathText !== after.pathText || before.showsPeople !== after.showsPeople
	);
}
