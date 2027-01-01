// The items plugins add to a tab's own menu (`TabMenuActions`, `/v1/web/layout`): what a tab shows as its layout's host
// says it (`TabShows`, `Pane.shows`), an item (`TabMenuAction`), the registry and how it composes, and which items a tab
// has. The layout draws them (`tab-menu-items.tsx`) and never looks into what a tab shows: the host alone knows that, so
// every host of a layout has the items by saying it, and a tab it says nothing of has none.

import {
	type ComposeContext,
	type Context,
	collectedByKey,
	type KindName,
	type MessageData,
	type RegistryTable,
	reportError,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Links, Target } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { layoutPlugin } from "./plugin.ts";

/**
 * Whose layout a tab is in: a session's area, or another host's at a workspace. More kinds may come: give a default
 * where you switch on it.
 */
export type TabHost =
	| { readonly kind: "session"; readonly session: SessionId }
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId };

/**
 * What a tab shows, and whose layout it is in (`host`): a thing as seen from a workspace (`target`) with its kind, a
 * workspace with its kind (a session's Chat: the session), or a plugin's side entry by its name (`part`: the Files pane,
 * Terminals) and its piece of the address (`piece`: which file, which terminal), which has no target. More kinds may
 * come: test for the ones you take, and give a default where you switch on it.
 */
export type TabShows = { readonly host: TabHost } & (
	| {
			readonly kind: "thing";
			readonly target: Extract<Target, { readonly kind: "thing" }>;
			readonly thingKind: KindName;
	  }
	| {
			readonly kind: "workspace";
			readonly target: Extract<Target, { readonly kind: "workspace" }>;
			readonly workspaceKind: KindName;
	  }
	| { readonly kind: "part"; readonly target: undefined; readonly part: string; readonly piece: readonly string[] }
);

/**
 * An item of a tab's own menu: on every tab whose host says what it shows, or where `appliesTo` holds; above the close
 * actions, apart from them, by `order`.
 */
export type TabMenuAction = {
	/** Its name: `<plugin>.<name>` (`acme.install.install`). */
	readonly id: string;
	readonly title: MessageData;
	/** Among the plugins' items; ties in plugin order. */
	readonly order: number;
	/** Its icon in the menu; left out: none. */
	readonly icon?: ComponentType;
	/**
	 * Left out: every tab. Called while the page draws: it answers from `tab` alone, at once. One that throws is reported
	 * once and its item isn't offered.
	 */
	readonly appliesTo?: (tab: TabShows) => boolean;
	/**
	 * Runs the item for `tab`, the tab whose menu it is in, never the one in use: a call (a refusal it throws shows above
	 * the menu's items; done, the menu closes), or a move through `links`.
	 */
	readonly run: (tab: TabShows, ctx: Context, links: Pick<Links, "open">) => Promise<void>;
};

/** Every plugin's items, by `order`, ties in plugin order; an id contributed twice is reported, the first kept. */
export const TabMenuActions = layoutPlugin.registry<readonly TabMenuAction[], readonly TabMenuAction[]>(
	"tab-menu-actions",
	{ version: 1 },
);

/** Composes `TabMenuActions` (see the registry). */
export function composeTabMenuActions(
	table: RegistryTable<readonly TabMenuAction[]>,
	{ report }: ComposeContext,
): readonly TabMenuAction[] {
	// A stable sort keeps plugin order among ties.
	return Array.from(collectedByKey(table, (action) => action.id, report).values(), ({ value }) => guarded(value)).sort(
		(a, b) => a.order - b.order,
	);
}

/** `action`, its `appliesTo` never throwing into the page that draws its tabs: a throw is reported once, and a no. */
function guarded(action: TabMenuAction): TabMenuAction {
	const { appliesTo } = action;
	if (appliesTo === undefined) return action;
	let reported = false;
	return {
		...action,
		appliesTo: (tab) => {
			try {
				return appliesTo(tab);
			} catch (error) {
				if (!reported) reportError(`layout: appliesTo of the tab menu's "${action.id}"`, error);
				reported = true;
				return false;
			}
		},
	};
}

/** Of `actions` (the registry's value, `undefined` while it isn't served), those a tab showing `shows` has. */
export function actionsOf(
	actions: readonly TabMenuAction[] | undefined,
	shows: TabShows | undefined,
): readonly TabMenuAction[] {
	if (actions === undefined || shows === undefined) return NONE;
	return actions.filter((action) => action.appliesTo === undefined || action.appliesTo(shows));
}

const NONE: readonly TabMenuAction[] = [];
