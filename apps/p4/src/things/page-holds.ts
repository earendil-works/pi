// The page's holds (`pageHold`, `/v1/web`): components a plugin contributes to hold objects for the page's life, so
// screens and pickers open without a fetch (the person's roots for the switcher, `Me`, the model providers' lists).
// Each holds through `useHeld` and renders nothing; the chrome's frame renders every one, outside every view. Its hooks
// are tracked by no read tracker (`read-tracker.ts`): it reads what later readers need, never what it renders. Tokens
// and data, in the base's page code (`/v1/web`).

import type { FacetHost, FacetSelf, P4Principal, PluginPath } from "@earendil-works/p4/v1";
import type { ComponentType } from "react";
import { untracked } from "../api/v1/web/read-tracker.ts";
import { collect } from "./collect.ts";
import { pluginPathOf } from "./contract.ts";
import { thingsPlugin } from "./plugin.ts";

/** One page hold: its key (its plugin and its place among that plugin's), its plugin and its component. */
export type PageHoldEntry = { readonly key: string; readonly plugin: PluginPath; readonly component: ComponentType };

/** Every plugin's page holds, in plugin order, each setup's in the order it registered them. */
export const PageHolds = thingsPlugin.registry<readonly ComponentType[], readonly PageHoldEntry[]>("page-holds", {
	version: 1,
});

/**
 * Registers `Hold`, a component that holds through `useHeld` and renders nothing, for the page's life; what it reads
 * and never uses is no warning.
 */
export function pageHold(self: FacetSelf, Hold: ComponentType): void {
	collect(self, PageHolds, [untracked(Hold)]);
}

/** Serves `PageHolds` on `host`: every contribution's components, flattened in Chord's table order. */
export function servePageHolds(host: FacetHost<P4Principal>): void {
	host.serve(PageHolds, {
		compose: (table) =>
			table.flatMap((item) =>
				item.value.map((component, place) => ({
					key: `${item.plugin}:${place}`,
					plugin: pluginPathOf(item),
					component,
				})),
			),
	});
}
