// The layout plugin's contract for web facets (`@earendil-works/p4/v1/web/layout`, target §18, §21, "The pane grid"):
// the pane layout every view places (`PaneLayout`: its panes, and a tree of splits and tab groups the host keeps as
// JSON), the edits the layout hands its host (`PaneEdit`: what the person changed, by ids, which the host applies to
// its whole tree with `applyPaneEdit`), what a host does with that tree itself (plain data and pure functions: make
// one, open, activate, split or close panes, put one pane in another's place, open a pane as a group's pending tab and
// keep it, keep only known ones, read one back from storage), how a component outside a layout starts a drag a layout
// may accept (`startPaneDrag`), and what a host shows at a group's band's end (`groupEnd`: a "+" adding a view there).
// A host keeps its tree where it wants it to last (a stored page slot of its own, read back with `parsePaneTree`).
// Dragging and resizing are the component's; which panes close, and what the history does then, is the host's
// (`onClose`).

import type { ComponentType, ReactNode } from "react";
import type { PaneDrop } from "./pane-drag.ts";
import { layoutPlugin } from "./plugin.ts";
import type { PaneEdge, PaneEdit, PaneGroupId, PaneId, PaneNode } from "./tree.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
export { type PaneDrop, startPaneDrag } from "./pane-drag.ts";
export {
	activatePane,
	applyPaneEdit,
	closePanes,
	groupOf,
	groupsOf,
	keepPane,
	keepPanes,
	markPending,
	neighbourOf,
	openPane,
	openPending,
	type PaneDirection,
	type PaneEdge,
	type PaneEdit,
	type PaneGroup,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	type PaneSplit,
	panesOf,
	paneTree,
	parsePaneTree,
	replacePane,
	splitPane,
	zoomedGroup,
	zoomPane,
} from "./tree.ts";

/**
 * A pane: its id (as the tree names it), its tab's title and icon (`icon`, before the title on its tab and on the
 * drag's ghost; none: the title alone), whether the person may close it, a header row of its own under its tab (a
 * view's controls; on a phone, under the chips), whether it is new to the person (`unseen`: a dot on its tab or chip
 * and "New" in its name for those who listen, until the host clears it), its content (drawn while its group shows it),
 * and whether that content stays mounted, hidden, while another pane shows (`keepMounted`). Whether it is pending is
 * the tree's (`PaneGroup.pending`, `openPending`): its tab's title in italics until the person keeps it with a
 * double-click on it (on a phone a double tap on its chip), which the layout hands the host as an edit (`onChange`,
 * `keep`).
 */
export type Pane = {
	readonly pane: PaneId;
	readonly title: string;
	readonly icon?: ComponentType;
	readonly closable: boolean;
	readonly unseen?: boolean;
	readonly header?: ReactNode;
	readonly content: ReactNode;
	/**
	 * `true`: its content is mounted, hidden, while another pane of its group (on a phone, another pane) shows, for as
	 * long as it is open, so state that lives only in the page survives (an HTML page's frame keeps its document); it
	 * costs what the content costs while hidden. Its header still mounts only while it shows. Left out, a pane not shown
	 * is not mounted.
	 */
	readonly keepMounted?: boolean;
};

/**
 * How the person chose another pane, which says what the host's history does (target §21, "The pane grid"): `tab`, by
 * its tab, a pick from the band's "+n", or on a phone its chip or a swipe to it, a history step (the host pushes its
 * address); `press`, by a press of the primary button inside it (its header or body, a layout nested in it included;
 * a middle or right press moves no focus) while another pane had the focus, the focus moved in place (the host
 * replaces its address). A press on a control (a link, a button, an element with a control's role, a file tree's row
 * among them) calls nothing: it is that control's act alone, so an open's step is the only one and Back returns to
 * what was shown. A press in the focused pane calls nothing. A press in a layout nested in a pane calls the inner host
 * first, then the outer one, so the outer host replaces once, with what the inner pane's host made of its piece; a
 * nested layout's tabs and dividers are its own (its tab's step focuses the outer pane through its host). The focused
 * pane is the one the host's `focused` names now: a press on it is ignored also while the host's move to another pane
 * waits behind a fold's traversal still in flight.
 */
export type PaneFocus = { readonly by: "tab" | "press" };

/** Where on a group something from outside the layout is dropped: the group's body at an edge, or its middle. */
export type PaneDropAt = { readonly paneGroup: PaneGroupId; readonly edge: PaneEdge | "center" };

/**
 * What a pane layout takes: the host's panes (a pane the tree names without one here is not shown: a group or split
 * left with none takes no room, and nothing of it is changed), the host's whole tree, which the host keeps (`onChange`
 * gets each tab shown, move, split and resize as an edit by ids, which the host applies to its tree as it is then,
 * `applyPaneEdit`: a drag changes the arrangement only, never the focus, so never the history; a drag ends when the
 * layout unmounts, editing nothing), the focused pane (the one the host's route names) and its change (`onFocus`: the
 * person chose another pane, by its tab or by a press in it, `PaneFocus`), the panes the person closes (`onClose`: by
 * ×, middle click or the close menu; the host closes them with `closePanes` and replaces its address when the focus
 * moved), where the host accepts them, drops from outside the layout (`onExternalDrop`, a payload
 * `startPaneDrag` began), what the host shows at a group's end (`groupEnd`), and whether it draws in the window's top
 * row (`titleRow`).
 */
export type PaneLayoutProps = {
	readonly panes: readonly Pane[];
	readonly tree: PaneNode;
	readonly onChange: (edit: PaneEdit) => void;
	readonly focused: PaneId | undefined;
	readonly onFocus: (pane: PaneId, how: PaneFocus) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onExternalDrop?: (at: PaneDropAt, drop: PaneDrop) => void;
	/**
	 * What the host shows after group `paneGroup`'s tabs, before the band's "+n" and ⋯ (a "+" adding a view to that
	 * group); on a phone the shown pane's group's, after the chips. Left out, or `null` for a group: nothing.
	 */
	readonly groupEnd?: (paneGroup: PaneGroupId) => ReactNode;
	/**
	 * It draws in the window's top row: only the page's top view's layout, at the main area's top, in an app with
	 * `chrome: "shared"` (`appView`), where the chrome gives the row (`useTitleRow`, `/v1/web/chrome`). Its composition
	 * lies below the row, which drags the window, and its tabs go up into the row or stay down, all at once: up, the
	 * band of each top group (along the composition's top edge: the first shown child of every stacked split on its way
	 * from the root, every child of one side by side, or the zoomed group) fills the row above its group, its tabs of
	 * their own height standing on the row's bottom edge, kept in the row's free span over it however narrow (its tabs scroll, its controls give way), where the row's free space over the whole composition is at least
	 * 200 px; else every band stays in its group. Only the composition's and the row's geometry decide, never the tabs.
	 * From 48rem only: the chips ignore it.
	 */
	readonly titleRow?: true;
};

/**
 * The pane layout (target §21): from 48rem of the viewport splits the person resizes and tab groups whose tabs
 * they reorder, move and split by dragging; on a phone, one pane at a time under a row of chips, a swipe to the
 * neighbour. Both show the same tree. Layouts nest: each takes drops only on its own groups, and a swipe acts on the
 * innermost.
 */
export const PaneLayout = layoutPlugin.component<PaneLayoutProps>("panes");
