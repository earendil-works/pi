// What Super Admin's parts share (target §21, "Super Admin"): opening a target's tab, running a tree action whose
// answer or refusal shows at the top of the tree, whether the reader is an owner and whether the page shows its phone
// form; one value for the app's life (its functions stable), so a tab focus re-renders no tree node. What changes with
// the address (the focused tab, the nodes the address opens) and the notice live in `AdminMarks`, which a node reads
// through `useAdminMark`: only the nodes whose answer changed render again. The desktop tree's drags (`AdminDrag`)
// have their own context: they change while a workspace is dragged, and only then do the nodes render again.

import type { Context, WorkspaceId } from "@earendil-works/p4/v1";
import type { MoveDialogProps, PaneId, WorkspaceDrag } from "@earendil-works/p4/v1/web";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { TabKey } from "./admin-route.ts";

/** What Super Admin's parts share (see the file's head). */
export type AdminHost = {
	/** Opens `tab`'s tab or focuses it (a history step), on its view (by the order, or the one it shows) or Settings. */
	open(tab: TabKey, face?: "view" | "settings"): void;
	/** Runs a tree action's call: its refusal, as the server words it, or `done` shows at the top of the tree. */
	run(call: (context: Context) => Promise<unknown>, done?: string): void;
	/**
	 * Opens `MoveDialog` for a workspace right below `parent` (Move to): the app draws it, so it outlives the node,
	 * which leaves its level when the move commits (a step after it that fails still shows its refusal).
	 */
	move(target: Pick<MoveDialogProps, "parent" | "workspace" | "kind">): void;
	/** The marks that follow the address and the last action (see `AdminMarks`). */
	readonly marks: AdminMarks;
	/**
	 * Whether the page is signed in as an owner (the Plugins node and tab are theirs only); `undefined` while the person
	 * loads.
	 */
	readonly owner: boolean | undefined;
	/** Whether the page shows its phone form (below 48rem of the viewport). */
	readonly narrow: boolean;
};

/**
 * What the tree marks from the address and the last action: the focused tab's key text (`paneOf`), the workspaces
 * the address opens (the path's and the focused tab's path), and the line at the top of the tree. Set by the app after
 * each render that changes them; each reader follows only its own answer.
 */
export class AdminMarks {
	#focused: PaneId | undefined = undefined;
	#opened: ReadonlySet<WorkspaceId> = new Set();
	#notice: string | undefined = undefined;
	readonly #listeners = new Set<() => void>();

	/** The focused tab's key text, if a tab is focused. */
	get focused(): PaneId | undefined {
		return this.#focused;
	}

	/** The workspaces the address opens in the tree. */
	get opened(): ReadonlySet<WorkspaceId> {
		return this.#opened;
	}

	/** The line at the top of the tree, if any. */
	get notice(): string | undefined {
		return this.#notice;
	}

	/** Follows every change. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** The focused tab and the opened workspaces, as the address names them now. */
	follow(focused: PaneId | undefined, opened: ReadonlySet<WorkspaceId>): void {
		if (focused === this.#focused && opened === this.#opened) return;
		this.#focused = focused;
		this.#opened = opened;
		this.#told();
	}

	/** The line at the top of the tree (`undefined`: none). */
	say(notice: string | undefined): void {
		if (notice === this.#notice) return;
		this.#notice = notice;
		this.#told();
	}

	#told(): void {
		for (const listener of this.#listeners) listener();
	}
}

/** `select` of Super Admin's marks, followed: the component renders again only when its answer changes. */
export function useAdminMark<T>(select: (marks: AdminMarks) => T): T {
	const { marks } = useAdmin();
	const read = () => select(marks);
	return useSyncExternalStore(marks.subscribe, read, read);
}

const AdminContext = createContext<AdminHost | undefined>(undefined);

/** Provides Super Admin's shared state to its parts. */
export const AdminProvider = AdminContext.Provider;

/** Super Admin's shared state (inside the app only). */
export function useAdmin(): AdminHost {
	const admin = useContext(AdminContext);
	// Every part of Super Admin renders inside its app's provider.
	return admin!;
}

const DragContext = createContext<WorkspaceDrag | undefined>(undefined);

/** Provides the desktop tree's drags (`useWorkspaceDrag` at its root) to its nodes. */
export const AdminDrag = DragContext.Provider;

/** The desktop tree's drags; `undefined` on a phone's level, which drags nothing (Move to is in the sheet). */
export function useAdminDrag(): WorkspaceDrag | undefined {
	return useContext(DragContext);
}
