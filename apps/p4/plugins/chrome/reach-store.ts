// What the app switcher reaches, merged (`app-reach.tsx` fills it, one per Chord host): each place's reached
// workspaces, in the roots' order, each workspace once, followed with `useSyncExternalStore`. Data only.

/**
 * A workspace of an anchored app's root kind the reader reaches: its id, workspace kind and name, and where choosing it
 * opens, as workspace ids from Pi down: the root itself where the reader is present in it, else (an inert ancestor of a
 * reader root) that reader root, inside the app: Kim, a guest of one session below Coding, opens her session there.
 */
export type ReachedRoot = {
	readonly id: string;
	readonly kind: string;
	readonly name: string;
	readonly opens: readonly string[];
};

/**
 * What each place reaches, merged in the places' order, each workspace once; followed with `useSyncExternalStore`.
 * A page of roots arriving at once is merged once: a change only marks the merge stale and tells the listeners once,
 * after the task that made it, and `merged` merges when asked (linear in the rows, not in the roots times the rows).
 */
export class ReachStore {
	readonly #byRoot = new Map<string, readonly ReachedRoot[]>();
	readonly #listeners = new Set<() => void>();
	#merged: readonly ReachedRoot[] = [];
	#stale = false;
	#telling = false;

	/** Sets what `root` reaches now. */
	set(root: string, reached: readonly ReachedRoot[]): void {
		this.#byRoot.set(root, reached);
		this.#changed();
	}

	/** Forgets `root` (its place left the reader's places). */
	delete(root: string): void {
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
		const byId = new Map<string, ReachedRoot>();
		for (const reached of this.#byRoot.values())
			for (const row of reached) if (!byId.has(row.id)) byId.set(row.id, row);
		this.#merged = [...byId.values()];
		this.#stale = false;
	}
}
