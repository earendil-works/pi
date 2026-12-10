// The layout plugin's contract for web facets (target §18, §21, "The pane grid"): the pane layout every view places
// (`PaneLayout`: its panes, and a tree of splits and tab groups the host keeps as JSON), what a host does with that
// tree itself (plain data and pure functions: make one, open, activate, move, split or close panes, keep only known
// ones, read one back from storage), how a component outside a layout starts a drag a layout may accept (`startPaneDrag`), and each
// grid's storage, per person, device and host (`useStoredGrid`). Dragging and resizing are the component's; which panes
// close, and what the history does then, is the host's (`onClose`). `/v1/web` re-exports this file.

import { plugin } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import type { PaneDrop } from "./pane-drag.ts";
import type { PaneEdge, PaneGroupId, PaneId, PaneNode } from "./tree.ts";

/** The plugin's names on the page: its component tokens. */
const layoutWeb = plugin("pi.layout");

export { type StoredGrid, useStoredGrid } from "./grid-store.ts";
// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
export { type PaneDrop, startPaneDrag } from "./pane-drag.ts";
export {
	activatePane,
	closePanes,
	groupOf,
	groupsOf,
	keepPanes,
	movePane,
	openPane,
	type PaneEdge,
	type PaneGroup,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	type PaneSplit,
	panesOf,
	paneTree,
	parsePaneTree,
	sameTree,
	splitPane,
} from "./tree.ts";

/**
 * A pane: its id (as the tree names it), its tab's title and icon (`Icon`, before the title on its tab and on the
 * drag's ghost; none: the title alone), whether the person may close it, a header row of its own under its tab (a
 * view's controls; on a phone, under the chips), whether it is new to the person (`unseen`: a dot on its tab or chip
 * until the host clears it), and its content.
 */
export type Pane = {
	readonly pane: PaneId;
	readonly title: string;
	readonly Icon?: ComponentType;
	readonly closable: boolean;
	readonly unseen?: boolean;
	readonly header?: ReactNode;
	readonly render: () => ReactNode;
};

/** Where on a group something from outside the layout is dropped: the group's body at an edge, or its middle. */
export type PaneDropAt = { readonly paneGroup: PaneGroupId; readonly edge: PaneEdge | "center" };

/**
 * What a pane layout takes: the host's panes (a pane the tree names without one here is not shown), the tree, which the
 * host keeps (`onChange` gets every move, split and resize: a drag changes the arrangement only, never the focus, so
 * never the history), the focused pane (the one the host's route names) and its change (`onFocus`: the person chose
 * another pane, by its tab or by a click in it), the panes the person closes (`onClose`: by ×, middle click or the
 * close menu; the host closes them with `closePanes` and replaces its address when the focus moved), and, where the
 * host accepts them, drops from outside the layout (`onExternalDrop`, a payload `startPaneDrag` began).
 */
export type PaneLayoutProps = {
	readonly panes: readonly Pane[];
	readonly tree: PaneNode;
	readonly onChange: (tree: PaneNode) => void;
	readonly focused: PaneId | undefined;
	readonly onFocus: (pane: PaneId) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onExternalDrop?: (at: PaneDropAt, drop: PaneDrop) => void;
};

/**
 * The pane layout (target §21): from 48rem of the viewport splits the person resizes and tab groups whose tabs
 * they reorder, move and split by dragging; on a phone, one pane at a time under a row of chips, a swipe to the
 * neighbour. Both show the same tree. Layouts nest: each takes drops only on its own groups, and a swipe acts on the
 * innermost.
 */
export const PaneLayout = layoutWeb.component<PaneLayoutProps>("panes");
