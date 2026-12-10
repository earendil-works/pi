// What asks again the World's parts that follow no workspace's access alone (target §8, §14): an asker's paths to
// presence (`presence-paths.ts`: the workspaces on a path from the root to where they are present) and a workspace's
// archive list (`archived-lists.ts`). A paths watch is filed by its asker's party keys (a person's own and their
// groups', an agent's own) and its person: a commit asks it when it changed a role row of one of those parties, the
// person (their groups, their owner mark), or any line's place or what decides presence there (a workspace moved, gone
// or made private: rare, so every paths watch is asked).
//
// What an archive list of workspace W shows is decided by its reader's own role rows on the paths through W's subtree
// (where they stand at a row's parent, where a restore would give them a role), their groups and those paths' lines;
// and by what is archived below W. So it is filed by its reader's party keys and person, and asked for a role row of
// theirs whose place is at, above or below W (one whose place went in the commit: always), for the person, and for a
// line moved, gone (an archive's lines too) or made private at, above or below W; by W, for what the caches can't
// tell: a restore or the removal of an archived workspace asks the archive lists at and above the workspace whose
// archived children it changed after its commit (`archived`); and by what its last read depended on beyond that (the
// workspaces and things where rows naming its rows' agents sit, `archived-lists.ts`): a line or a thing's place there
// made, archived, restored, removed or moved asks it (a rename or facts don't: a restore's decision doesn't read them). An archive list asked by both reads
// once (`World`). Each watch asked once per commit. A commit's lines are matched against the open archive lists by the
// topmost of them only (a line whose parent the commit moved or took too is in that one's subtree, so it reaches no
// list the topmost doesn't): O(topmost changed lines × open lists × depth), and its other changes by key.

import type { PartyKey, PersonId, ThingId, ThingOrWorkspaceId, WorkspaceId } from "@earendil-works/p4/v1";
import type { WorkspaceLine } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import { pathOf } from "./tables.ts";

/**
 * A paths watch's filing: its person (`undefined` for an agent, whose party keys never change), the party keys it is
 * filed by now, how to ask it.
 */
export type PathsWatch = {
	readonly person: PersonId | undefined;
	parties: readonly PartyKey[];
	ask(): void;
};

/**
 * An archive list's filing: its workspace, its reader's person (as a paths watch's) and party keys, what its last read
 * depended on besides (`depends`, filed by `dependsOn`), how to ask it.
 */
export type ArchivedWatch = PathsWatch & {
	readonly workspace: WorkspaceId;
	depends: ReadonlySet<ThingOrWorkspaceId>;
};

/** What one commit changed that these watches read (`World.apply`'s part of it). */
export type WatchedChanges = {
	/** The party keys of the role rows it changed. */
	readonly parties: ReadonlySet<PartyKey>;
	/** Its role rows' parties, each with the workspace the row sits in (`undefined`: gone in the commit). */
	readonly rows: readonly { readonly party: PartyKey; readonly place: WorkspaceId | undefined }[];
	/** The persons whose row or groups it changed. */
	readonly persons: ReadonlySet<PersonId>;
	/** Its changed lines. */
	readonly lines: readonly { readonly before: WorkspaceLine | undefined; readonly after: WorkspaceLine | undefined }[];
	/** The things whose place it changed: made, moved, archived, restored or gone. */
	readonly things: ReadonlySet<ThingId>;
};

/** The filings (see the file's head). */
export class ListWatches {
	readonly #paths = new Set<PathsWatch>();
	readonly #byParty = new Map<PartyKey, Set<PathsWatch>>();
	readonly #byPerson = new Map<PersonId, Set<PathsWatch>>();
	readonly #archived = new Map<WorkspaceId, Set<ArchivedWatch>>();
	readonly #archivedByParty = new Map<PartyKey, Set<ArchivedWatch>>();
	readonly #archivedByPerson = new Map<PersonId, Set<ArchivedWatch>>();
	readonly #archivedByDepend = new Map<ThingOrWorkspaceId, Set<ArchivedWatch>>();

	/** Whether nothing is filed (a commit then reads nothing here). */
	get empty(): boolean {
		return this.#paths.size === 0 && this.#archived.size === 0;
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

	/** Files archive list `watch` under its workspace, person and parties; answers its removal. */
	archivedList(watch: ArchivedWatch): () => void {
		addTo(this.#archived, watch.workspace, watch);
		if (watch.person !== undefined) addTo(this.#archivedByPerson, watch.person, watch);
		for (const party of watch.parties) addTo(this.#archivedByParty, party, watch);
		for (const depend of watch.depends) addTo(this.#archivedByDepend, depend, watch);
		return () => {
			removeFrom(this.#archived, watch.workspace, watch);
			if (watch.person !== undefined) removeFrom(this.#archivedByPerson, watch.person, watch);
			for (const party of watch.parties) removeFrom(this.#archivedByParty, party, watch);
			for (const depend of watch.depends) removeFrom(this.#archivedByDepend, depend, watch);
		};
	}

	/** Files archive list `watch` under `depends`, what its read depended on, instead of what it was filed by. */
	dependsOn(watch: ArchivedWatch, depends: ReadonlySet<ThingOrWorkspaceId>): void {
		for (const depend of watch.depends) removeFrom(this.#archivedByDepend, depend, watch);
		watch.depends = depends;
		for (const depend of watch.depends) addTo(this.#archivedByDepend, depend, watch);
	}

	/**
	 * Asks the archive lists at and above `under`, whose archived workspaces below an archive-family write changed (after
	 * its commit); `above(workspace)` the workspaces at and above one (its path, live).
	 */
	archived(under: ReadonlySet<WorkspaceId>, above: (workspace: WorkspaceId) => Iterable<WorkspaceId>): void {
		const asked = new Set<ArchivedWatch>();
		for (const changed of under)
			for (const workspace of above(changed))
				for (const watch of this.#archived.get(workspace) ?? []) asked.add(watch);
		for (const watch of asked) watch.ask();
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
		const asked = new Set<PathsWatch>();
		for (const person of changes.persons) {
			for (const watch of this.#byPerson.get(person) ?? []) {
				refile(this.#byParty, watch, partiesOf(person));
				asked.add(watch);
			}
			for (const watch of this.#archivedByPerson.get(person) ?? []) {
				refile(this.#archivedByParty, watch, partiesOf(person));
				asked.add(watch);
			}
		}
		for (const party of changes.parties) for (const watch of this.#byParty.get(party) ?? []) asked.add(watch);
		// A line moved, gone or made private: every paths watch (a made one is on nobody's path: its member rows put it
		// there); the archive lists at, above or below the topmost of them, by the paths it had and has.
		const lines = changes.lines.filter(
			({ before, after }) => before !== undefined && (after === undefined || placed(before, after)),
		);
		if (lines.length > 0) for (const watch of this.#paths) asked.add(watch);
		if (this.#archived.size > 0) {
			const changed = new Set(lines.map(({ before }) => before!.workspace));
			this.#askArchived(
				changes,
				lines.filter(({ before }) => !changed.has(before!.parent)),
				above,
				asked,
			);
		}
		for (const watch of asked) watch.ask();
	}

	/**
	 * Adds to `asked` the archive lists a commit's `changes` reach: those at, above or below a line in `lines` (the
	 * topmost moved, gone or made private) by the path it had or has; those of a changed role row's party at, above or
	 * below its place (every one of the party's for a row whose place is gone); and those that depended on a changed
	 * line or thing's place.
	 */
	#askArchived(
		changes: WatchedChanges,
		lines: WatchedChanges["lines"],
		above: (workspace: WorkspaceId) => Iterable<WorkspaceId>,
		asked: Set<PathsWatch>,
	): void {
		// Each list's workspace and those above it, read once for the commit.
		const reaches = new Map<WorkspaceId, ReadonlySet<WorkspaceId>>();
		const reach = (workspace: WorkspaceId) => {
			const found = reaches.get(workspace) ?? new Set(above(workspace));
			reaches.set(workspace, found);
			return found;
		};
		// Whether the workspace at `path` (from the root, itself last) is at, above or below `workspace`.
		const related = (workspace: WorkspaceId, path: readonly WorkspaceId[]) =>
			path.includes(workspace) || reach(workspace).has(path.at(-1)!);
		for (const { before, after } of lines) {
			const was = pathOf(before!.pathText);
			const is = after === undefined ? undefined : pathOf(after.pathText);
			for (const [workspace, watches] of this.#archived) {
				if (related(workspace, was) || (is !== undefined && related(workspace, is)))
					for (const watch of watches) asked.add(watch);
			}
		}
		for (const { party, place } of changes.rows) {
			const filed = this.#archivedByParty.get(party);
			if (filed === undefined) continue;
			const path = place === undefined ? undefined : [...above(place)].reverse();
			for (const watch of filed) if (path === undefined || related(watch.workspace, path)) asked.add(watch);
		}
		if (this.#archivedByDepend.size === 0) return;
		// What a restore's decision reads of a line: that it is live, and where (not its name or facts).
		for (const { before, after } of changes.lines) {
			if (before !== undefined && after !== undefined && !moved(before, after)) continue;
			for (const watch of this.#archivedByDepend.get((after ?? before)!.workspace) ?? []) asked.add(watch);
		}
		for (const thing of changes.things) for (const watch of this.#archivedByDepend.get(thing) ?? []) asked.add(watch);
	}
}

/** Files `watch` under `parties` in `byParty` instead of the party keys it was filed by. */
function refile<W extends PathsWatch>(byParty: Map<PartyKey, Set<W>>, watch: W, parties: readonly PartyKey[]): void {
	for (const party of watch.parties) removeFrom(byParty, party, watch);
	watch.parties = parties;
	for (const party of watch.parties) addTo(byParty, party, watch);
}

/** Whether a line's place or what decides presence there changed (its parent, path, or the people from above). */
function placed(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return moved(before, after) || before.private !== after.private;
}

/** Whether a line moved: its parent or its path changed. */
function moved(before: WorkspaceLine, after: WorkspaceLine): boolean {
	return before.parent !== after.parent || before.pathText !== after.pathText;
}
