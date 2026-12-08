// What the app switcher reaches, merged (`app-reach.tsx` fills it, one per Chord host): each place's reached
// workspaces, in the roots' order, each workspace once, followed with `useSyncExternalStore`. Data only.

import type { KindName, WorkspaceId } from "@earendil-works/p4/v1";

/**
 * A workspace of an anchored app's root kind the reader reaches: its id, workspace kind and name, and where choosing it
 * opens, as workspace ids from Pi down: the root itself where the reader is present in it, else (an inert ancestor of a
 * reader root) that reader root, inside the app: Kim, a guest of one session below Coding, opens her session there.
 */
export type ReachedRoot = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly opens: readonly WorkspaceId[];
};

/**
 * What each place reaches, merged in the places' order, each workspace once; followed with `useSyncExternalStore`.
 * A page of roots arriving at once is merged once: a change only marks the merge stale and tells the listeners once,
 * after the task that made it, and `merged` merges when asked (linear in the rows, not in the roots times the rows).
 */
export class ReachStore {
	readonly #byRoot = new Map<WorkspaceId, readonly ReachedRoot[]>();
	readonly #listeners = new Set<() => void>();
	#merged: readonly ReachedRoot[] = [];
	#stale = false;
	#telling = false;

	/** Sets what `root` reaches now. */
	set(root: WorkspaceId, reached: readonly ReachedRoot[]): void {
		this.#byRoot.set(root, reached);
		this.#changed();
	}

	/** Forgets `root` (its place left the reader's places). */
	delete(root: WorkspaceId): void {
		if (this.#byRoot.delete(root)) this.#changed();
	}

	/** Subscribes `changed` to the merged list's changes. */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	/** The merged list: the same array until it changes. */
	readonly merged = (): readonly ReachedRoot[] => {
		if (this.#stale) this.#merge();
		return this.#merged;
	};

	/** Marks the merge stale and tells the listeners once, after the current task's other changes. */
	#changed(): void {
		this.#stale = true;
		if (this.#telling) return;
		this.#telling = true;
		queueMicrotask(() => {
			this.#telling = false;
			for (const changed of this.#listeners) changed();
		});
	}

	/** Merges every root's list, each workspace once. */
	#merge(): void {
		const byWorkspace = new Map<WorkspaceId, ReachedRoot>();
		for (const reached of this.#byRoot.values())
			for (const row of reached) if (!byWorkspace.has(row.workspace)) byWorkspace.set(row.workspace, row);
		this.#merged = [...byWorkspace.values()];
		this.#stale = false;
	}
}
