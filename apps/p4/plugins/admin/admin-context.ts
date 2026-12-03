// What Super Admin's parts share (target §21, "Super Admin"): opening a target's tab, which tab is focused, which tree
// nodes the address opens (the path's and the focused tab's), a just-made node to select once its row shows, and the
// line at the top of the tree where an action's answer or refusal shows. The
// app provides it (`admin-app.tsx`); the tree, the action menus and the tabs read it.

import { createContext, useContext } from "react";
import type { TabKey } from "./admin-route.ts";

/** A node made from the tree: the workspace it was made in and its id, until its row shows there and its tab opens. */
export type Revealed = { readonly workspace: string; readonly id: string };

/** What Super Admin's parts share (see the file's head). */
export type AdminHost = {
	/** Opens `tab`'s tab or focuses it (a history step), on its view (by the order, or the one it shows) or Settings. */
	open(tab: TabKey, face?: "view" | "settings"): void;
	/** The focused tab's key text (`keyText`), if a tab is focused. */
	readonly focused: string | undefined;
	/** The workspaces the address opens in the tree: the path's and the focused tab's path. */
	readonly opened: ReadonlySet<string>;
	/** The node just made, until its row shows. */
	readonly revealed: Revealed | undefined;
	/** Selects `revealed` once its row shows (`undefined`: done). */
	reveal(revealed: Revealed | undefined): void;
	/** The line at the top of the tree: an action's answer or refusal, as the server words it. */
	readonly notice: string | undefined;
	/** Shows `notice` at the top of the tree (`undefined`: clears it). */
	notify(notice: string | undefined): void;
	/** Whether the page is signed in as an owner (the Plugins node and tab are theirs only). */
	readonly owner: boolean;
	/** Whether the page shows its phone form (below 48rem of the viewport). */
	readonly narrow: boolean;
};

const AdminContext = createContext<AdminHost | undefined>(undefined);

/** Provides Super Admin's shared state to its parts. */
export const AdminProvider = AdminContext.Provider;

/** Super Admin's shared state (inside the app only). */
export function useAdmin(): AdminHost {
	const admin = useContext(AdminContext);
	// Every part of Super Admin renders inside its app's provider.
	return admin!;
}
