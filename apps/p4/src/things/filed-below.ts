// Workspace ids filed under each of their ancestors, from their lines' path texts (the World's watched workspaces):
// what a change at a workspace reaches below it, by key, with no walk of the tree. One whose line is made, moved or
// gone is filed again (one without a line under none).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { Caches } from "./caches.ts";
import { addTo, removeFrom } from "./keyed-sets.ts";
import { pathOf } from "./tables.ts";

const NO_WORKSPACES: ReadonlySet<WorkspaceId> = new Set();

/** Workspace ids filed under their ancestors (see the file's head). */
export class FiledBelow {
	readonly #below = new Map<WorkspaceId, Set<WorkspaceId>>();
	readonly #ancestors = new Map<WorkspaceId, readonly WorkspaceId[]>();

	/** How many are filed. */
	get size(): number {
		return this.#ancestors.size;
	}

	/** Whether `id` is filed. */
	has(id: WorkspaceId): boolean {
		return this.#ancestors.has(id);
	}

	/** The ids filed below `workspace`. */
	under(workspace: WorkspaceId): ReadonlySet<WorkspaceId> {
		return this.#below.get(workspace) ?? NO_WORKSPACES;
	}

	/** Whether `id`, filed, is `workspace` or filed below it (one without a line is below nothing). */
	within(id: WorkspaceId, workspace: WorkspaceId): boolean {
		const ancestors = this.#ancestors.get(id);
		return ancestors !== undefined && (id === workspace || ancestors.includes(workspace));
	}

	/** Files `id` under its line's ancestors in `c` (again, if filed before). */
	file(id: WorkspaceId, c: Caches): void {
		this.unfile(id);
		const line = c.workspaces.get({ workspace: id });
		// A path text is the ids from the root down, each with a `/`: itself last, its last part empty.
		const ancestors = line === undefined ? [] : pathOf(line.pathText).slice(0, -1);
		for (const at of ancestors) addTo(this.#below, at, id);
		this.#ancestors.set(id, ancestors);
	}

	/** Takes `id` out of its ancestors' files. */
	unfile(id: WorkspaceId): void {
		for (const at of this.#ancestors.get(id) ?? []) removeFrom(this.#below, at, id);
		this.#ancestors.delete(id);
	}

	/** Files nothing. */
	clear(): void {
		this.#below.clear();
		this.#ancestors.clear();
	}
}
