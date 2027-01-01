// Whether the pane a view is drawn in shows now (`usePaneShown`): a view a pane grid keeps mounted while hidden
// (`Pane.keepMounted`) stops what only a shown view should do (count itself seen, act on an answer that came in, hold a
// run shown) until it shows again. Every grid that keeps panes mounted provides it around each pane's content. A named
// context: the views reading it are other plugins', each with its own copy of this contract.

import { namedContext } from "@earendil-works/pi-roam/v1/web";
import { useContext } from "react";
import { layoutPlugin } from "./plugin.ts";

/** Whether the pane drawn inside shows (`true` outside a pane grid: a view on a page of its own shows). Frozen: plugins built with the contract read it by this name. */
const PaneShownContext = namedContext<boolean>(layoutPlugin.id("pane-shown"), true);

/** Provides whether the pane whose content it wraps shows: a pane grid's, around each pane it keeps mounted. */
export const PaneShown = PaneShownContext.Provider;

/** Whether the pane this component is drawn in shows now; `true` outside a pane grid. */
export function usePaneShown(): boolean {
	return useContext(PaneShownContext);
}
