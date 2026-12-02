// What asks the lists that follow no workspace's access alone again (target §14): a person's roots, live or archived,
// and a workspace's archived children. A roots list is filed by its person's party keys (the person's own and their
// groups'): a commit asks it when it changed a member or switch row of one of those parties, the person (their groups,
// their owner mark), a line it shows (a rename), or any line's place or what decides presence there (a workspace moved,
// gone or made private: rare, so every roots list is asked). An archived children list is filed by its workspace and
// person: a commit asks it when it changed what decides access at or above that workspace, the person (their groups),
// or a line right below it (one archived takes it out of the World, one restored brings it back). Each list asked
// once per commit.

import type { WorkspaceLine } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";

/** A roots list's filing: its person, the party keys it is filed by now, the workspaces it shows, how to ask it. */
export type RootsWatch = {
	readonly person: string;
	parties: readonly string[];
	/** The workspaces its rows show now (a live list's: a rename re-rows them), or none (an archived one's). */
	shows(workspace: string): boolean;
	ask(): void;
};

/** An archived children list's filing: its workspace, its person and how to ask it. */
export type ChildrenWatch = { readonly workspace: string; readonly person: string; ask(): void };

/** What one commit changed that these lists read (`World.apply`'s part of it). */
export type WatchedChanges = {
	/** The party keys of the member and switch rows it changed. */
	readonly parties: ReadonlySet<string>;
	/** The persons whose row or groups it changed. */
	readonly persons: ReadonlySet<string>;
	/** Its changed lines. */
	readonly lines: readonly { readonly before: WorkspaceLine | undefined; readonly after: WorkspaceLine | undefined }[];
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
	 * Asks the lists `changes` reaches, each once: `partiesOf(person)` the party keys a person's lists are filed by now
	 * (refiled for a person it changed), `reached(workspace)` whether the commit changed what decides access at or
	 * above a workspace.
	 */
	apply(
		changes: WatchedChanges,
		partiesOf: (person: string) => readonly string[],
		reached: (workspace: string) => boolean,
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
		for (const { before, after } of changes.lines) {
			if (before === undefined || after === undefined || placed(before, after)) {
				// Every roots list for a line moved, gone or made private (a made one decides nobody's roots: its member
				// rows do).
				if (before !== undefined) for (const watch of this.#roots) asked.add(watch);
			} else if (before.name !== after.name || before.sort !== after.sort) {
				for (const watch of this.#roots) if (watch.shows(after.workspace)) asked.add(watch);
			}
			for (const parent of new Set([before?.parent, after?.parent])) {
				if (parent !== undefined) for (const watch of this.#children.get(parent) ?? []) asked.add(watch);
			}
		}
		for (const [workspace, watches] of this.#children) {
			if (reached(workspace)) for (const watch of watches) asked.add(watch);
		}
		for (const watch of asked) watch.ask();
	}
}

/** Whether a line's place or what decides presence there changed (its parent, path, or the people from above). */
function placed(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return (
		before.parent !== after.parent || before.pathText !== after.pathText || before.showsPeople !== after.showsPeople
	);
}
