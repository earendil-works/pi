// The pane layout's commands (target §21, "Commands and keys", "The pane grid"). Every `PaneLayout` on a desktop
// handles the pane commands (`usePaneCommands`) in the command scope around it, so of nested layouts the innermost
// around the focus acts (a layout nested in a pane registers in that pane's scope, nearer to a focus inside it); on a
// phone one pane shows at a time and none is handled. Each acts on the pane the host focuses (`focused`) through the
// layout's props, so the history and the storage stay the host's, and each is handled only where it applies: a move of
// the focus to the neighbouring group in a direction (`neighbourOf`, over the groups the layout draws) as a press in it
// does (`onFocus` with `by: "press"`, moved in place), only where there is one; a tab of the pane's group shown as its
// tab does (`activate`, then `onFocus` with `by: "tab"`, a step): the previous, the next (round), the nth (Go to tab…,
// its number a key's args; from the menu, a page of the tabs), only in a group of two tabs or more; the pane split off
// to the right or down (`split`), only while it shares its group (alone, nothing would be left there); moved to the
// neighbouring group (`move`); closed (`onClose`), only where it may close; its group zoomed or not (`zoom`). The DOM's
// focus follows to the pane's body, so the next key and the scrolling keys act there. Their keys are two steps behind
// `mod+;` (arrows, `\` and `-`, `w`, `z`, `[` and `]`, `1` to `9`, shift+arrows): Ctrl+; types no control character,
// so off a Mac it reaches them from a terminal too, and does nothing in a shell. Select all: each pane (`SelectAllCommand`, in its scope) takes `mod+a`
// for its selectable region (`data-selectable`) while it holds one, followed as its content changes; a pane without one
// handles nothing, and the browser selects as it does. With the focus in a text field no pane handles it (the focus
// followed, `useFocusInTextField`): `mod+a` selects the field's text.

import { type FacetSelf, int, opt, type Schema } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	CheckIcon,
	CloseIcon,
	type Command,
	type CommandResult,
	command,
	DockToRightIcon,
	type KeyBinding,
	useCommand,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { isTextField } from "@earendil-works/pi-roam/v1/web/kit";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Pane, PaneLayoutProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { layoutPlugin } from "./plugin.ts";
import {
	groupOf,
	keepPanes,
	neighbourOf,
	type PaneDirection,
	type PaneEdge,
	type PaneGroup,
	type PaneId,
	type PaneNode,
	zoomedGroup,
} from "./tree.ts";

/** A two-step key behind `mod+;` (see the file's head). */
function behindPrefix(second: string, args?: number): KeyBinding {
	return args === undefined ? `mod+; ${second}` : { key: `mod+; ${second}`, args };
}

/** Focus the pane in a direction, by direction. */
export const FocusPane: Readonly<Record<PaneDirection, Command>> = {
	left: { id: layoutPlugin.id("focus-left"), title: messages.message("focusLeft"), keys: [behindPrefix("left")] },
	right: { id: layoutPlugin.id("focus-right"), title: messages.message("focusRight"), keys: [behindPrefix("right")] },
	up: { id: layoutPlugin.id("focus-up"), title: messages.message("focusUp"), keys: [behindPrefix("up")] },
	down: { id: layoutPlugin.id("focus-down"), title: messages.message("focusDown"), keys: [behindPrefix("down")] },
};

/** Move the pane to the group in a direction, by direction. */
export const MovePane: Readonly<Record<PaneDirection, Command>> = {
	left: { id: layoutPlugin.id("move-left"), title: messages.message("moveLeft"), keys: [behindPrefix("shift+left")] },
	right: {
		id: layoutPlugin.id("move-right"),
		title: messages.message("moveRight"),
		keys: [behindPrefix("shift+right")],
	},
	up: { id: layoutPlugin.id("move-up"), title: messages.message("moveUp"), keys: [behindPrefix("shift+up")] },
	down: { id: layoutPlugin.id("move-down"), title: messages.message("moveDown"), keys: [behindPrefix("shift+down")] },
};

/** Split the pane to the right. */
export const SplitRight: Command = {
	id: layoutPlugin.id("split-right"),
	title: messages.message("splitRight"),
	icon: DockToRightIcon,
	keys: [behindPrefix("\\")],
};

/** Split the pane down. */
export const SplitDown: Command = {
	id: layoutPlugin.id("split-down"),
	title: messages.message("splitDown"),
	keys: [behindPrefix("-")],
};

/** Close the pane. */
export const ClosePane: Command = {
	id: layoutPlugin.id("close"),
	title: messages.message("closePane"),
	icon: CloseIcon,
	keys: [behindPrefix("w")],
};

/** Zoom the pane's group, or end its zoom. */
export const ZoomPane: Command = {
	id: layoutPlugin.id("zoom"),
	title: messages.message("zoomPane"),
	keys: [behindPrefix("z")],
};

/** The previous tab of the pane's group. */
export const PreviousTab: Command = {
	id: layoutPlugin.id("previous-tab"),
	title: messages.message("previousTab"),
	keys: [behindPrefix("[")],
};

/** The next tab of the pane's group. */
export const NextTab: Command = {
	id: layoutPlugin.id("next-tab"),
	title: messages.message("nextTab"),
	keys: [behindPrefix("]")],
};

/** Go to tab…: the nth tab of the pane's group (a key's args, 1 to 9); from the menu, a page of the tabs. */
export const GoToTab: Command<number | undefined> = {
	id: layoutPlugin.id("tab"),
	title: messages.message("goToTab"),
	// Args that may be left out (the menu gives none): an `opt` schema takes `undefined`, which its type doesn't say.
	args: opt(int({ min: 1, max: 9 })) as unknown as Schema<number | undefined>,
	keys: Array.from({ length: 9 }, (_, at) => behindPrefix(String(at + 1), at + 1)),
};

/** Select all: the focused pane's selectable region. */
export const SelectAll: Command = {
	id: layoutPlugin.id("select-all"),
	title: messages.message("selectAll"),
	keys: ["mod+a"],
};

/** Declares the pane commands and Select all from the layout plugin's web facet. */
export function paneCommands(self: FacetSelf): void {
	for (const each of [
		...Object.values(FocusPane),
		...Object.values(MovePane),
		SplitRight,
		SplitDown,
		ClosePane,
		ZoomPane,
		PreviousTab,
		NextTab,
	])
		command(self, each);
	command(self, GoToTab);
	command(self, SelectAll);
}

/** A selectable region's marker. */
const REGION = "[data-selectable]";

/**
 * Select all for one pane, whose own element is `pane`: handled in the pane's scope while the pane holds a selectable
 * region, followed as its content changes; a pick selects the region around the focus, else the pane's first.
 */
export function SelectAllCommand({ pane }: { readonly pane: HTMLElement }) {
	const [selectable, setSelectable] = useState(false);
	const inField = useFocusInTextField();
	useEffect(() => {
		const check = () => setSelectable(pane.querySelector(REGION) !== null);
		check();
		const observer = new MutationObserver(check);
		observer.observe(pane, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["data-selectable"],
		});
		return () => observer.disconnect();
	}, [pane]);
	useCommand(
		SelectAll,
		selectable && !inField
			? () => {
					const region = document.activeElement?.closest(REGION) ?? pane.querySelector(REGION);
					if (region !== null && region !== undefined) getSelection()?.selectAllChildren(region);
				}
			: undefined,
	);
	return null;
}

/**
 * Whether the page's focus is in a text field, followed as it moves: a text field's `mod+a` selects its own text, so
 * Select all mounts no handler meanwhile and the key goes on to the field.
 */
function useFocusInTextField(): boolean {
	const [inField, setInField] = useState(() => isTextField(document.activeElement));
	useEffect(() => {
		const moved = () => setInField(isTextField(document.activeElement));
		document.addEventListener("focusin", moved);
		document.addEventListener("focusout", moved);
		// Read again now that the listeners are there: the pane's content mounts first, and a field it focused in its own
		// effect (the composer) did so after the first read and before these listeners.
		moved();
		return () => {
			document.removeEventListener("focusin", moved);
			document.removeEventListener("focusout", moved);
		};
	}, []);
	return inField;
}

/** The body of `pane` in the layout at `root` (not a nested layout's), if drawn. */
export function bodyOf(root: HTMLDivElement, pane: PaneId): HTMLElement | undefined {
	for (const body of root.querySelectorAll<HTMLElement>("[data-pane-body][data-pane]"))
		if (body.dataset.pane === pane && body.closest("[data-pane-layout]") === root) return body;
	return undefined;
}

/** What a command acts on: the layout's focused pane and the groups it draws; none while it focuses none of them. */
type Focused = {
	readonly pane: PaneId;
	readonly drawn: PaneNode;
	readonly group: PaneGroup;
	readonly panes: ReadonlyMap<PaneId, Pane>;
};

/** The focused pane of a layout with `props`, among the groups it draws. */
function focusedOf(props: PaneLayoutProps): Focused | undefined {
	const { focused } = props;
	if (focused === undefined) return undefined;
	const panes = new Map(props.panes.map((pane) => [pane.pane, pane]));
	const drawn = keepPanes(props.tree, (pane) => panes.has(pane));
	const group = drawn === null ? undefined : groupOf(drawn, focused);
	return drawn === null || group === undefined ? undefined : { pane: focused, drawn, group, panes };
}

/** The pane a group shows: its active one where drawn, else its first tab. */
function shownOf(group: PaneGroup): PaneId | undefined {
	return group.active ?? group.tabs[0];
}

/** A pane whose body is to take the focus once the host's change drew it: one, the host's focused one, or none. */
type Pending = PaneId | "focused" | undefined;

/**
 * Handles the pane commands for a layout whose root is `root` and whose props are `props` (see the file's head):
 * mounted by `PaneLayout` itself, whose root's ref is set before its own effects run.
 */
export function usePaneCommands(root: RefObject<HTMLDivElement | null>, props: PaneLayoutProps): void {
	const narrow = useNarrowViewport();
	// The pane whose body takes the DOM's focus once the host's change drew it and shows it: a body out of sight (the
	// group a zoom keeps out of sight, until the zoom's end the focus change asks for is drawn) takes no focus, so the
	// focus stays pending until it took, or the host focused another pane meanwhile.
	const pending = useRef<Pending>(undefined);
	useLayoutEffect(() => {
		const pane = pending.current === "focused" ? props.focused : pending.current;
		if (pane === undefined || root.current === null) return;
		if (pane !== props.focused) {
			pending.current = undefined;
			return;
		}
		const body = bodyOf(root.current, pane);
		if (body === undefined) return;
		body.focus({ preventScroll: true });
		if (document.activeElement === body) pending.current = undefined;
	});
	const at = narrow ? undefined : focusedOf(props);
	// Each direction's neighbouring group, read once per render (a layout renders on its host's changes only).
	const neighbours = {
		left: at && neighbourOf(at.drawn, at.pane, "left"),
		right: at && neighbourOf(at.drawn, at.pane, "right"),
		up: at && neighbourOf(at.drawn, at.pane, "up"),
		down: at && neighbourOf(at.drawn, at.pane, "down"),
	};
	const show = (pane: PaneId) => {
		props.onChange({ kind: "activate", pane });
		props.onFocus(pane, { by: "tab" });
		pending.current = pane;
	};
	// The handlers by direction: one hook each, in a fixed order.
	const focusTo = (direction: PaneDirection) => {
		const group = neighbours[direction];
		const shown = group === undefined ? undefined : shownOf(group);
		return shown === undefined
			? undefined
			: () => {
					props.onFocus(shown, { by: "press" });
					pending.current = shown;
				};
	};
	const moveTo = (direction: PaneDirection) => {
		const group = neighbours[direction];
		return at === undefined || group === undefined
			? undefined
			: () => {
					props.onChange({ kind: "move", pane: at.pane, paneGroup: group.paneGroup, before: null });
					pending.current = at.pane;
				};
	};
	useCommand(FocusPane.left, focusTo("left"));
	useCommand(FocusPane.right, focusTo("right"));
	useCommand(FocusPane.up, focusTo("up"));
	useCommand(FocusPane.down, focusTo("down"));
	useCommand(MovePane.left, moveTo("left"));
	useCommand(MovePane.right, moveTo("right"));
	useCommand(MovePane.up, moveTo("up"));
	useCommand(MovePane.down, moveTo("down"));
	const shared = at !== undefined && at.group.tabs.length > 1 ? at : undefined;
	const split = (edge: PaneEdge) =>
		shared === undefined
			? undefined
			: () => {
					props.onChange({ kind: "split", pane: shared.pane, paneGroup: shared.group.paneGroup, edge });
					pending.current = shared.pane;
				};
	useCommand(SplitRight, split("right"));
	useCommand(SplitDown, split("bottom"));
	useCommand(
		ClosePane,
		at === undefined || at.panes.get(at.pane)?.closable !== true
			? undefined
			: () => {
					props.onClose([at.pane]);
					pending.current = "focused";
				},
	);
	useCommand(
		ZoomPane,
		at === undefined
			? undefined
			: () => {
					const zoomed = zoomedGroup(props.tree)?.tabs.includes(at.pane) === true;
					props.onChange({ kind: "zoom", pane: zoomed ? null : at.pane });
				},
	);
	const step = (by: -1 | 1) =>
		shared === undefined
			? undefined
			: () => {
					const tabs = shared.group.tabs;
					const next = tabs[(tabs.indexOf(shared.pane) + by + tabs.length) % tabs.length];
					if (next !== undefined) show(next);
				};
	useCommand(PreviousTab, step(-1));
	useCommand(NextTab, step(1));
	useCommand(
		GoToTab,
		shared === undefined
			? undefined
			: (args): CommandResult => {
					if (args === undefined) return { page: <TabsPage at={shared} show={show} /> };
					const pane = shared.group.tabs[args - 1];
					if (pane !== undefined && pane !== shared.pane) show(pane);
				},
	);
}

/** Go to tab…'s page: the focused group's tabs matching the query, the focused one checked; a pick shows one. */
function TabsPage({ at, show }: { readonly at: Focused; readonly show: (pane: PaneId) => void }) {
	const query = useCommandMenuQuery();
	return (
		<CommandGroup title={messages.message("tabs")}>
			{at.group.tabs
				.map((pane) => ({ pane, title: at.panes.get(pane)?.title ?? pane }))
				.filter(({ title }) => rankLabel(query, title) > 0)
				.map(({ pane, title }) => (
					<CommandItem
						icon={pane === at.pane ? CheckIcon : undefined}
						key={pane}
						onPick={() => {
							if (pane !== at.pane) show(pane);
						}}
						title={title}
					/>
				))}
		</CommandGroup>
	);
}
