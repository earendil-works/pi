// What asks again the World's parts that follow no workspace's access alone (target §8, §14): an asker's paths to
// presence (`presence-paths.ts`: the workspaces on a path from the root to where they are present) and a workspace's
// archived children. A paths watch is filed by its asker's party keys (a person's own and their groups', an agent's
// own) and its person: a commit asks it when it changed a role row of one of those parties, the person
// (their groups, their owner mark), or any line's place or what decides presence there (a workspace moved, gone or made
// private: rare, so every paths watch is asked). An archived children list is filed by its workspace and person: a
// commit asks it only when it changed who is present at or above that workspace (a role row, a line's
// place or its people from above) or the person (their groups). What is archived below a workspace changes only by an
// archive, a restore or the removal of an archived workspace, which the caches can't tell: those writes ask the
// archived children lists of the workspaces they changed after their commit (`archived`); an archived list asked by
// both reads once (`World`). Each watch asked once per commit.

import type { PartyKey, PersonId, WorkspaceId } from "@earendil-works/p4/v1";
import type { WorkspaceLine } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";

/**
 * A paths watch's filing: its person (`undefined` for an agent, whose party keys never change), the party keys it is
 * filed by now, how to ask it.
 */
export type PathsWatch = {
	readonly person: PersonId | undefined;
	parties: readonly PartyKey[];
	ask(): void;
};

/** An archived children list's filing: its workspace, its person and how to ask it. */
export type ChildrenWatch = {
	readonly workspace: WorkspaceId;
	/** Its caller's person (`undefined`: a session's agents, who have no groups). */
	readonly person: PersonId | undefined;
	ask(): void;
};

/** What one commit changed that these watches read (`World.apply`'s part of it). */
export type WatchedChanges = {
	/** The party keys of the role rows it changed. */
	readonly parties: ReadonlySet<PartyKey>;
	/** The persons whose row or groups it changed. */
	readonly persons: ReadonlySet<PersonId>;
	/** Its changed lines. */
	readonly lines: readonly { readonly before: WorkspaceLine | undefined; readonly after: WorkspaceLine | undefined }[];
	/** The workspaces where who is present changed: a role row's place, a line placed otherwise. */
	readonly presence: ReadonlySet<WorkspaceId>;
};

/** The filings (see the file's head). */
export class ListWatches {
	readonly #paths = new Set<PathsWatch>();
	readonly #byParty = new Map<PartyKey, Set<PathsWatch>>();
	readonly #byPerson = new Map<PersonId, Set<PathsWatch>>();
	readonly #children = new Map<WorkspaceId, Set<ChildrenWatch>>();
	readonly #childrenOf = new Map<PersonId, Set<ChildrenWatch>>();

	/** Whether nothing is filed (a commit then reads nothing here). */
	get empty(): boolean {
		return this.#paths.size === 0 && this.#children.size === 0;
	}

	/** Files `watch` under its person and parties; answers its removal. */
	paths(watch: PathsWatch): () => void {
		this.#paths.add(watch);
		if (watch.person !== undefined) addTo(this.#byPerson, watch.person, watch);
		for (const party of watch.parties) addTo(this.#byParty, party, watch);
		return () => {
			this.#paths.delete(watch);
			if (watch.person !== undefined) removeFrom(this.#byPerson, watch.person, watch);
			for (const party of watch.parties) removeFrom(this.#byParty, party, watch);
		};
	}

	/** Files `watch` under its workspace and person; answers its removal. */
	children(watch: ChildrenWatch): () => void {
		const { person } = watch;
		addTo(this.#children, watch.workspace, watch);
		if (person !== undefined) addTo(this.#childrenOf, person, watch);
		return () => {
			removeFrom(this.#children, watch.workspace, watch);
			if (person !== undefined) removeFrom(this.#childrenOf, person, watch);
		};
	}

	/** Asks the archived children lists of `under`, which an archive-family write changed (after its commit). */
	archived(under: ReadonlySet<WorkspaceId>): void {
		for (const workspace of under) for (const watch of this.#children.get(workspace) ?? []) watch.ask();
	}

	/**
	 * Asks the watches `changes` reaches, each once: `partiesOf(person)` the party keys a person's watches are filed by
	 * now (refiled for a person it changed), `above(workspace)` the workspaces at and above one (its path, live).
	 */
	apply(
		changes: WatchedChanges,
		partiesOf: (person: PersonId) => readonly PartyKey[],
		above: (workspace: WorkspaceId) => Iterable<WorkspaceId>,
	): void {
		const asked = new Set<PathsWatch | ChildrenWatch>();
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
		// Every paths watch for a line moved, gone or made private (a made one is on nobody's path: its member rows put
		// it there), once for the commit.
		if (
			changes.lines.some(
				({ before, after }) => before !== undefined && (after === undefined || placed(before, after)),
			)
		)
			for (const watch of this.#paths) asked.add(watch);
		if (changes.presence.size > 0) {
			for (const [workspace, watches] of this.#children) {
				if (reaches(changes.presence, above(workspace))) for (const watch of watches) asked.add(watch);
			}
		}
		for (const watch of asked) watch.ask();
	}
}

/** Whether one of `path`'s workspaces is in `changed`. */
function reaches(changed: ReadonlySet<WorkspaceId>, path: Iterable<WorkspaceId>): boolean {
	for (const workspace of path) if (changed.has(workspace)) return true;
	return false;
}

/** Whether a line's place or what decides presence there changed (its parent, path, or the people from above). */
export function placed(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return before.parent !== after.parent || before.pathText !== after.pathText || before.private !== after.private;
}
