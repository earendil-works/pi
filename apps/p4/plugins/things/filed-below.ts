// Workspace ids filed under each of their ancestors, from their lines' path texts (the World's watched workspaces):
// what a change at a workspace reaches below it, by key, with no walk of the tree. One whose line is made, moved or
// gone is filed again (one without a line under none).

import type { Caches } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";

const NO_STRINGS: ReadonlySet<string> = new Set();

/** Workspace ids filed under their ancestors (see the file's head). */
export class FiledBelow {
	readonly #below = new Map<string, Set<string>>();
	readonly #ancestors = new Map<string, readonly string[]>();

	/** How many are filed. */
	get size(): number {
		return this.#ancestors.size;
	}

	/** Whether `id` is filed. */
	has(id: string): boolean {
		return this.#ancestors.has(id);
	}

	/** The ids filed below `workspace`. */
	under(workspace: string): ReadonlySet<string> {
		return this.#below.get(workspace) ?? NO_STRINGS;
	}

	/** Files `id` under its line's ancestors in `c` (again, if filed before). */
	file(id: string, c: Caches): void {
		this.unfile(id);
		const line = c.workspaces.get({ workspace: id });
		// A path text is the ids from the root down, each with a `/`: itself last, its last part empty.
		const ancestors = line === undefined ? [] : line.pathText.split("/").slice(0, -2);
		for (const at of ancestors) addTo(this.#below, at, id);
		this.#ancestors.set(id, ancestors);
	}

	/** Takes `id` out of its ancestors' files. */
	unfile(id: string): void {
		for (const at of this.#ancestors.get(id) ?? []) removeFrom(this.#below, at, id);
		this.#ancestors.delete(id);
	}

	/** Files nothing. */
	clear(): void {
		this.#below.clear();
		this.#ancestors.clear();
	}
}
