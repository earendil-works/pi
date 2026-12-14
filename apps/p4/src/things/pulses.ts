// The World's pulses (`pulse-reads.ts`): what tells a value read from the store when to read again, because the World
// can't keep it itself. Each pulse is a count, raised and told at each commit that can change what its value reads; the
// reader drops a read a pulse overtook. Two kinds, few held at once:
// - a move's (`MovePreview`, `move-preview.ts`): its report reads presence and names (any change of them), what comes
//   down at the workspace moved and at the destination (a workspace at or above either whose access changed), the
//   things and workspaces below the workspace moved (a place row at or below it, before or after), the group uses below
//   it (an invite at or below it), whether archived places lie below it and their uses (an archived line removed there,
//   or archived lines a removal's sweep cleared, at its end: no cache tells either), and the kinds (any change of them);
// - a workspace kind's (`HasWorkspaceOfKind`, `things-object.ts`): whether a workspace of the kind stands changes with a
//   line of the kind made, archived or restored (made in or gone from the line cache), with any line gone (a removal's
//   cut: the lines below it count as removed whatever their kind), and with an archived line removed.

import {
	type CachedChange,
	type Context,
	type FollowAttachment,
	type FollowObserver,
	type KindName,
	reportError,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { PlaceLine, WorkspaceLine } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";

/** Which move's pulse: the workspace moved and where it would go. */
export type MovePulseSource = { readonly workspace: WorkspaceId; readonly to: WorkspaceId };

/** What a commit changed that the pulses read (the World's `apply`). */
export type PulseChanges = {
	readonly lines: readonly CachedChange<WorkspaceLine>[];
	readonly places: readonly CachedChange<PlaceLine>[];
	/** Whether presence (a line, a role row, a group, a member) or a name changed anywhere. */
	readonly anywhere: boolean;
	/** The workspaces whose access changed (what is available or comes down there). */
	readonly workspaces: ReadonlySet<WorkspaceId>;
	/** The workspaces whose invite links changed. */
	readonly invites: ReadonlySet<WorkspaceId>;
};

/** A held pulse: its observer and how often it was raised. */
type Pulse = { readonly observer: FollowObserver<unknown>; asks: number };

/** The pulses held (see the file's head). */
export class Pulses {
	readonly #moves = new Map<Pulse, MovePulseSource>();
	readonly #kinds = new Map<KindName, Set<Pulse>>();
	/** The workspaces at and above one (its live path, the World's). */
	readonly #pathOf: (workspace: WorkspaceId) => Iterable<WorkspaceId>;
	readonly #context: Context;

	constructor(pathOf: (workspace: WorkspaceId) => Iterable<WorkspaceId>, context: Context) {
		this.#pathOf = pathOf;
		this.#context = context;
	}

	/** Whether no pulse is held. */
	get empty(): boolean {
		return this.#moves.size === 0 && this.#kinds.size === 0;
	}

	/** Attaches `observer` to move `source`'s pulse. */
	attachMove(source: MovePulseSource, observer: FollowObserver<unknown>): FollowAttachment<number> {
		const pulse: Pulse = { observer, asks: 0 };
		this.#moves.set(pulse, source);
		return { value: 0, detach: () => this.#moves.delete(pulse) };
	}

	/** Attaches `observer` to workspace kind `kind`'s pulse. */
	attachKind(kind: KindName, observer: FollowObserver<unknown>): FollowAttachment<number> {
		const pulse: Pulse = { observer, asks: 0 };
		addTo(this.#kinds, kind, pulse);
		return { value: 0, detach: () => removeFrom(this.#kinds, kind, pulse) };
	}

	/** Tells each pulse a commit's `changes` reach, once (see the file's head). */
	apply(changes: PulseChanges): void {
		for (const [pulse, { workspace, to }] of this.#moves) {
			if (
				changes.anywhere ||
				this.#onPath(workspace, changes.workspaces) ||
				this.#onPath(to, changes.workspaces) ||
				this.#anyUnder(changes.invites, workspace) ||
				this.#placedUnder(changes.places, workspace)
			)
				this.#tell(pulse);
		}
		if (this.#kinds.size === 0) return;
		const kinds = new Set<KindName>();
		let gone = false;
		for (const { before, after } of changes.lines) {
			if (before !== undefined && after !== undefined) continue;
			kinds.add((after ?? before)!.kind);
			if (after === undefined) gone = true;
		}
		for (const [kind, pulses] of this.#kinds)
			if (gone || kinds.has(kind)) for (const pulse of pulses) this.#tell(pulse);
	}

	/**
	 * Archived lines right below `under` were removed (the store's write, after its commit): no cache tells it. Tells the
	 * moves' pulses at or above them and every kind's (the kind of a line removed is not known here).
	 */
	archivedRemoved(under: ReadonlySet<WorkspaceId>): void {
		for (const [pulse, { workspace }] of this.#moves) if (this.#anyUnder(under, workspace)) this.#tell(pulse);
		for (const pulses of this.#kinds.values()) for (const pulse of pulses) this.#tell(pulse);
	}

	/**
	 * A removal's sweep cleared archived workspaces below the workspace it removed (at its end, once): every move's
	 * pulse is told, as where the removed workspace was is gone with it (a move's report counts the uses and archived
	 * places below the workspace moved, which the cut left on disk until this sweep). A whole-subtree removal is rare.
	 */
	archivedSwept(): void {
		for (const pulse of this.#moves.keys()) this.#tell(pulse);
	}

	/** The kinds changed (what a thing's kind overrides, its agents' ticks): every move's report may differ. */
	kindsChanged(): void {
		for (const pulse of this.#moves.keys()) this.#tell(pulse);
	}

	/** The World closed: every pulse ends `failed` with `error`. */
	close(error: unknown): void {
		const pulses = [...this.#moves.keys(), ...[...this.#kinds.values()].flatMap((set) => [...set])];
		this.#moves.clear();
		this.#kinds.clear();
		for (const { observer } of pulses) observer.end({ kind: "failed", error });
	}

	/** Raises `pulse`'s count and tells it. */
	#tell(pulse: Pulse): void {
		pulse.asks += 1;
		try {
			pulse.observer.advance(
				{ kind: "value", value: pulse.asks, ops: [["r", pulse.asks]], retired: false },
				this.#context,
			);
		} catch (error) {
			reportError("things: a pulse failed", error, this.#context);
		}
	}

	/** Whether workspace `workspace` or one above it is in `workspaces`. */
	#onPath(workspace: WorkspaceId, workspaces: ReadonlySet<WorkspaceId>): boolean {
		if (workspaces.size === 0) return false;
		for (const at of this.#pathOf(workspace)) if (workspaces.has(at)) return true;
		return false;
	}

	/** Whether one of `workspaces` is workspace `above` or below it. */
	#anyUnder(workspaces: Iterable<WorkspaceId>, above: WorkspaceId): boolean {
		for (const workspace of workspaces) if (this.#isUnder(workspace, above)) return true;
		return false;
	}

	/** Whether a place row in `places` was or is at workspace `above` or below it. */
	#placedUnder(places: readonly CachedChange<PlaceLine>[], above: WorkspaceId): boolean {
		for (const { before, after } of places) {
			if (before !== undefined && this.#isUnder(before.workspace, above)) return true;
			if (after !== undefined && this.#isUnder(after.workspace, above)) return true;
		}
		return false;
	}

	/** Whether workspace `workspace` is `above` or below it. */
	#isUnder(workspace: WorkspaceId, above: WorkspaceId): boolean {
		for (const at of this.#pathOf(workspace)) if (at === above) return true;
		return false;
	}
}
