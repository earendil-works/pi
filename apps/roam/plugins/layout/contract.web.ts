// The layout plugin's contract for web facets (`@earendil-works/pi-roam/v1/web/layout`, target §18, §21, "The pane grid"):
// the pane layout every view places (`PaneLayout`: its panes, and a tree of splits and tab groups the host keeps as
// JSON), the edits the layout hands its host (`PaneEdit`: what the person changed, by ids, which the host applies to
// its whole tree with `applyPaneEdit`), what a host does with that tree itself (plain data and pure functions: make
// one, open, activate, split or close panes, put one pane in another's place, open a pane as a group's pending tab and
// keep it, keep only known ones, read one back from storage), how a component outside a layout starts a drag a layout
// may accept (`startPaneDrag`), and what a host shows at a group's band's end (`groupEnd`: a "+" adding a view there).
// A host keeps its tree where it wants it to last (a stored page slot of its own, read back with `parsePaneTree`).
// Dragging and resizing are the component's; which panes close, and what the history does then, is the host's
// (`onClose`). A group's band of tabs and each tab in it are tokens of their own (`PaneTabBar`, `PaneTab`), drawn over a
// model the layout gives (`PaneTabBarProps`), so a plugin redraws the tabs of every pane layout and keeps its drags,
// drops and title-row placement. What a tab shows is its host's to say (`Pane.shows`): by it plugins' items join the
// tab's own menu (`TabMenuActions`, `tab-menu-actions.ts`).

import type { ComponentType, ReactNode, PointerEvent as ReactPointerEvent, RefCallback } from "react";
import type { PaneDrop } from "./pane-drag.ts";
import { layoutPlugin } from "./plugin.ts";
import type { TabShows } from "./tab-menu-actions.ts";
import type { PaneEdge, PaneEdit, PaneGroupId, PaneId, PaneNode } from "./tree.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";
export { type PaneDrop, startPaneDrag } from "./pane-drag.ts";
export { PaneShown, usePaneShown } from "./pane-shown.ts";
export { type TabHost, type TabMenuAction, TabMenuActions, type TabShows } from "./tab-menu-actions.ts";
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
	/**
	 * What it shows, for the items plugins add to its tab's menu (`TabMenuActions`). Left out (also while the host doesn't
	 * know it yet, or may not say it): none shows there.
	 */
	readonly shows?: TabShows | undefined;
};

/**
 * How the person chose another pane, which says what the host's history does (target §21, "The pane grid"): `tab`, by
 * its tab, a pick from the tab menu, or on a phone its chip or a swipe to it, a history step (the host pushes its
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
 * row (`extendIntoTitleBar`).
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
	 * What the host shows after group `paneGroup`'s tabs, before the band's ⋯ (a "+" adding a view to that
	 * group); on a phone the shown pane's group's, after the chips. Left out, or `null` for a group: nothing.
	 */
	readonly groupEnd?: (paneGroup: PaneGroupId) => ReactNode;
	/**
	 * Ask to draw the top tab bands in the window's title bar. Only the page's top layout sets this, and only
	 * when its app requests `extendIntoTitleBar: true` in `appView`. Without a shared row (`useTitleRow`,
	 * `/v1/web/chrome`) the layout stays below the bar. From 48rem only: the chips ignore it.
	 *
	 * The bands rise together only if the row fits the tab height and each top group has one free span at least
	 * five large controls wide (never less than 200 CSS px). Otherwise all stay below the row. Only geometry
	 * decides, never the tabs. Top groups are the first shown child of each stacked split, every child of a
	 * side-by-side split along the top edge, or the zoomed group. Raised tabs stand at the row's bottom edge
	 * and scroll in the widest free span over their group. Empty space drags the window.
	 */
	readonly extendIntoTitleBar?: true;
};

/**
 * The pane layout (target §21): from 48rem of the viewport splits the person resizes and tab groups whose tabs
 * they reorder, move and split by dragging; on a phone, one pane at a time under a row of chips, a swipe to the
 * neighbour. Both show the same tree. Layouts nest: each takes drops only on its own groups, and a swipe acts on the
 * innermost.
 */
export const PaneLayout = layoutPlugin.component<PaneLayoutProps>("panes");

/**
 * One tab of a group's band as the layout gives it: its pane (`pane`, `title`, `icon`, `unseen`, `closable` as the
 * host's `Pane` says), whether it is its group's pending tab (`pending`: its title in italics until kept) and the tab in
 * use (`active`: the one its group shows), `mark`, spread on the tab's root element: a tab dragged over the band
 * finds its place among the tabs by it, and what it shows (`shows`, the host's `Pane.shows`), for its menu's items.
 */
export type PaneTabModel = {
	readonly pane: PaneId;
	readonly title: string;
	readonly icon: ComponentType | undefined;
	readonly unseen: boolean;
	readonly closable: boolean;
	readonly pending: boolean;
	readonly active: boolean;
	readonly mark: { readonly "data-pane-tab": PaneId };
	readonly shows?: TabShows | undefined;
};

/**
 * What a band's tabs do, each by pane: `show` (its pane shown and focused: a press on a tab, also the tab in use),
 * `close` (asks the host to close the panes: only closable ones), `keep` (the group's pending tab kept: a double-click),
 * `drag` (a tab's press of the primary button that may begin its drag: on its `onPointerDown`; a drag that moved
 * swallows the click its release makes).
 */
export type PaneTabActions = {
	readonly show: (pane: PaneId) => void;
	readonly close: (panes: readonly PaneId[]) => void;
	readonly keep: (pane: PaneId) => void;
	readonly drag: (pane: PaneId, event: ReactPointerEvent) => void;
};

/**
 * What a group's band of tabs gets from its layout: `band`, spread on the band's root element, the group's direct child
 * (the layout finds the band by it: a press there focuses no pane, a tab dropped there joins the group, and a top band
 * of a layout drawing in the window's top row is placed there by its ref, `data-top-band` set); the group's tabs with
 * panes, in order; whether the layout's focused pane is in this group (`focused`); where a tab dragged over the band
 * would drop (`insertBefore`: before that tab, `null` after the last, `undefined` no drag over it); what the host shows
 * after the tabs (`end`: `PaneLayoutProps.groupEnd`'s); and the tabs' `actions`.
 */
export type PaneTabBarProps = {
	readonly band: {
		readonly "data-pane-tabs": "";
		readonly "data-top-band": "" | undefined;
		readonly ref: RefCallback<HTMLElement> | undefined;
	};
	readonly tabs: readonly PaneTabModel[];
	readonly focused: boolean;
	readonly insertBefore: PaneId | null | undefined;
	readonly end: ReactNode;
	readonly actions: PaneTabActions;
};

/** What one tab gets: its model, its place among the band's tabs (`index` in `tabs`, for a close menu) and the actions. */
export type PaneTabProps = {
	readonly tab: PaneTabModel;
	readonly index: number;
	readonly tabs: readonly PaneTabModel[];
	readonly actions: PaneTabActions;
};

/**
 * A group's band of tabs in every pane layout from 48rem (on a phone the layout draws chips): the built-in one draws
 * Elanor's tabs as a code editor's view tabs, each through `PaneTab`, with the host's end and `PaneTabMenu`.
 * A replacement spreads `band` on its root and each tab's `mark` on the tab's.
 */
export const PaneTabBar = layoutPlugin.component<PaneTabBarProps>("tab-bar");

/**
 * One tab of the built-in band: its icon, title, unseen dot, × and context menu (the plugins' items for it,
 * `TabMenuActions`, above the close items); the built-in one is an Elanor `Tabs.Tab`, so a band drawing it holds it in
 * Elanor's `Tabs.Root` and `Tabs.List`. A replacement draws its own menu or none, the plugins' items in it too.
 */
export const PaneTab = layoutPlugin.component<PaneTabProps>("tab");

/** The tabs in strip order, the one shown, and the same actions as a press on a tab or its close button. */
export type PaneTabMenuProps = {
	readonly tabs: readonly (Pick<Pane, "pane" | "title" | "closable" | "unseen" | "shows"> & {
		readonly icon?: ComponentType | undefined;
	})[];
	readonly shown: PaneId;
	readonly onShow: (pane: PaneId) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
};

/**
 * The ⋯ for a group's tabs or a phone's whole strip. Lists the open tabs and offers the shown tab's actions: the items of
 * plugins for it (`TabMenuActions`, by its `shows`; on a desktop, under its name) and its close actions. On a phone each
 * tab with such items has a ⋯ of its own on its row, turning the sheet to its page: those items, then Close. Nothing is
 * drawn for a lone tab that can't close and has no item.
 */
export const PaneTabMenu = layoutPlugin.component<PaneTabMenuProps>("tab-menu");
