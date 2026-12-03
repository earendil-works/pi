// Super Admin's tabs (target §21, "Super Admin"): one tab per target in the layout plugin's pane grid, keyed by the
// target only, so View | Settings or another view keeps the tab. Each tab's face and the last piece of its view face
// are its state in the stored grid (`useStoredGrid`: per person, device and the path Super Admin is opened on); the
// focused tab's face and piece come from the address (Back and Forward render what the entry names) and its stored state
// follows the address; an unfocused tab renders its stored piece. A click opens the target's tab or focuses it (a
// history step); tabs close only by hand (a replace: no Back step). A tab shows its target's view by the view order
// inside a host (never an app), through `HostedView`, or its Settings face, inside a `ViewHostProvider` whose
// `openTarget` opens or focuses that target's tab; a target this reader may not open shows "Not available", naming
// nothing (its title too). Each tab's header has View | Settings and View ▾ (on a phone the top bar's View sheet,
// "This tab").

import { Button, EmptyState, Menu, SegmentedControl, Stack } from "@earendil-works/elanor-react";
import {
	activatePane,
	closePanes,
	ExpandMoreIcon,
	groupOf,
	HostedView,
	keepPanes,
	LockIcon,
	type OnPiece,
	openPane,
	type Pane,
	PaneLayout,
	type PaneNode,
	panesOf,
	paneTree,
	parsePaneTree,
	Settings,
	type Target,
	TopBarSlot,
	useMessages,
	useMessageText,
	usePathRows,
	usePopup,
	useStoredGrid,
	useViewChoices,
	useViewOrder,
	type ViewHost,
	ViewHostProvider,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import styles from "./admin.module.css";
import { type AdminPiece, keyText, type TabFace, type TabKey, tabOf } from "./admin-route.ts";
import { messages } from "./messages.ts";
import { PluginsTab } from "./plugins-tab.tsx";

/**
 * A tab's stored state: whether it shows its Settings face, and its last view face (the view's id, `undefined` until
 * one was resolved, and that view's piece), so a switch back to View restores it.
 */
export type TabState = {
	readonly settings: boolean;
	readonly view: string | undefined;
	readonly piece: readonly string[];
};

/** Super Admin's stored grid: the pane tree, and each tab's state by its key's text. */
export type AdminGrid = { readonly tree: PaneNode; readonly tabs: Readonly<Record<string, TabState>> };

/** The focused tab as the address names it: its key, its face (`undefined` until resolved) and its view's piece. */
export type FocusedTab = {
	readonly key: string;
	readonly tab: TabKey;
	readonly face: TabFace | undefined;
	readonly piece: readonly string[];
};

/** Super Admin's tabs over its stored grid and its route (see `useAdminTabs`). */
export type AdminTabs = {
	/** The grid as shown: the stored one with the focused tab in it. */
	readonly grid: AdminGrid;
	readonly focused: FocusedTab | undefined;
	/** Opens `tab` or focuses it, keeping its face and piece unless `face` asks for the other face. */
	open(tab: TabKey, face?: "view" | "settings"): void;
	/** Focuses `tab` on `face` (View | Settings, a View ▾ choice), restoring that view's piece when it was its last. */
	show(tab: TabKey, face: TabFace): void;
	/** Focuses the tab `key` with its stored face and piece. */
	focus(key: string): void;
	/** Closes the tabs `keys`; when the focus moves, the address is replaced (no Back step). */
	close(keys: readonly string[]): void;
	/** Where the tab `key`'s hosted view sends its piece's changes. */
	pieceOf(key: string): OnPiece;
	/** The tree's change (a drag, a split, a resize): the arrangement only, never the focus. */
	arrange(tree: PaneNode): void;
	/** Writes the focused tab's resolved face (and its piece) into the address in place. */
	resolve(tab: TabKey, face: TabFace, piece: readonly string[]): void;
};

/** Super Admin's tabs: the grid stored under `gridKey`, the focused tab from `route` (see the file's head). */
export function useAdminTabs(gridKey: string, route: ViewRoute<AdminPiece>): AdminTabs {
	const [stored, setStored] = useStoredGrid(gridKey, { parse: parseGrid, initial: EMPTY });
	const value = route.value;
	const focused: FocusedTab | undefined =
		value?.kind === "tab"
			? { key: keyText(value.tab), tab: value.tab, face: value.face, piece: route.inner }
			: undefined;
	const grid = focused === undefined ? stored : withFocused(stored, focused);
	// The focused tab's stored state follows the address: written once it differs (a write per change, not per render).
	useEffect(() => {
		if (grid !== stored) setStored(grid);
	}, [grid, stored, setStored]);
	const go = (tab: TabKey, face: TabFace | undefined, piece: readonly string[]) =>
		route.go({ kind: "tab", tab, face }, piece);
	return {
		grid,
		focused,
		open: (tab, face) => {
			const key = keyText(tab);
			const state = grid.tabs[key];
			const next =
				state === undefined
					? { face: face === "settings" ? SETTINGS : undefined, piece: [] }
					: face === undefined || (face === "settings") === state.settings
						? storedFace(state)
						: face === "settings"
							? { face: SETTINGS, piece: [] }
							: storedFace({ ...state, settings: false });
			// The tab shown already on that face: nothing to do (no history step that changes nothing).
			if (focused?.key === key && sameFace(focused.face, next.face)) return;
			go(tab, next.face, next.piece);
		},
		show: (tab, face) => {
			const state = grid.tabs[keyText(tab)];
			go(tab, face, face.kind === "view" && state?.view === face.view ? state.piece : []);
		},
		focus: (key) => {
			const tab = tabOf(key);
			const state = grid.tabs[key];
			if (tab === undefined || state === undefined) return;
			const next = storedFace(state);
			go(tab, next.face, next.piece);
		},
		close: (keys) => {
			const closed = closePanes(grid.tree, keys, focused?.key);
			const gone = new Set(keys);
			const tabs = Object.fromEntries(Object.entries(grid.tabs).filter(([key]) => !gone.has(key)));
			setStored({ tree: closed.tree, tabs });
			if (closed.focus === focused?.key) return;
			const next = closed.focus === undefined ? undefined : tabOf(closed.focus);
			const state = closed.focus === undefined ? undefined : tabs[closed.focus];
			if (next === undefined || state === undefined) route.replace(undefined);
			else {
				const shown = storedFace(state);
				route.replace({ kind: "tab", tab: next, face: shown.face }, shown.piece);
			}
		},
		pieceOf: (key) => (piece, how) => {
			const tab = tabOf(key);
			const state = grid.tabs[key];
			if (tab === undefined || state === undefined) return;
			if (focused?.key === key) {
				if (how === "push") route.go({ kind: "tab", tab, face: focused.face }, piece);
				else route.replace({ kind: "tab", tab, face: focused.face }, piece);
			} else if (how === "push") go(tab, storedFace(state).face, piece);
			else setStored({ ...grid, tabs: { ...grid.tabs, [key]: { ...state, piece } } });
		},
		arrange: (tree) => setStored({ ...grid, tree }),
		resolve: (tab, face, piece) => route.replace({ kind: "tab", tab, face }, piece),
	};
}

/**
 * The tabs in the pane grid, each hosting its target's view or Settings face for the person, inside `host`; on a phone
 * the focused tab's View | Settings and View ▾ go into the top bar's View sheet.
 */
export function TabsArea({
	tabs,
	host,
	narrow,
}: {
	readonly tabs: AdminTabs;
	readonly host: ViewHost;
	readonly narrow: boolean;
}) {
	const { t } = useMessages(messages);
	const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
	const named = useCallback(
		(key: string, name: string) =>
			setNames((known) => (known.get(key) === name ? known : new Map(known).set(key, name))),
		[],
	);
	const { grid, focused } = tabs;
	const keys = Object.keys(grid.tabs);
	const panes: Pane[] = keys.flatMap((key) => {
		const tab = tabOf(key);
		const state = grid.tabs[key]!;
		if (tab === undefined) return [];
		const here = key === focused?.key;
		const face = here ? focused.face : storedFace(state).face;
		const piece = here ? focused.piece : storedFace(state).piece;
		return [
			{
				id: key,
				title: names.get(key) ?? t("loading"),
				closable: true,
				header: narrow ? undefined : <TabHeader tab={tab} face={face} tabs={tabs} />,
				render: () => (
					<ViewHostProvider value={host}>
						<TabBody tab={tab} face={face} piece={piece} onPiece={tabs.pieceOf(key)} />
					</ViewHostProvider>
				),
			},
		];
	});
	return (
		<div className={styles.tabs} data-admin-tabs={focused?.key ?? ""}>
			{keys.map((key) => (
				<TabName key={key} tabKey={key} onName={named} />
			))}
			{focused !== undefined && focused.face === undefined && focused.tab.kind !== "plugins" ? (
				<ResolveFace focused={focused} tabs={tabs} />
			) : null}
			{narrow && focused !== undefined ? (
				<TopBarSlot>
					<TabHeader tab={focused.tab} face={focused.face} tabs={tabs} />
				</TopBarSlot>
			) : null}
			{panes.length === 0 ? (
				<Empty text={t("nothingOpen")} />
			) : (
				<PaneLayout
					panes={panes}
					tree={grid.tree}
					onChange={tabs.arrange}
					focused={focused?.key}
					onFocus={tabs.focus}
					onClose={tabs.close}
				/>
			)}
		</div>
	);
}

/** What a tab shows: the Plugins tab, its target's Settings face, or its view (`face`'s, else the order's pick). */
function TabBody({
	tab,
	face,
	piece,
	onPiece,
}: {
	readonly tab: TabKey;
	readonly face: TabFace | undefined;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	if (tab.kind === "plugins") return <PluginsTab />;
	return <TargetBody target={tab} face={face} piece={piece} onPiece={onPiece} />;
}

/** A target's tab body (see `TabBody`): "Not available" for a target this reader may not open, naming nothing. */
function TargetBody({
	target,
	face,
	piece,
	onPiece,
}: {
	readonly target: Target;
	readonly face: TabFace | undefined;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const { t } = useMessages(messages);
	const pick = useViewOrder(target, { where: "tab", asked: face?.kind === "view" ? face.view : undefined });
	if (pick.kind === "loading") return null;
	if (pick.kind === "denied") return <NotAvailable />;
	if (face?.kind === "settings" || pick.kind === "settings") return <SettingsFace target={target} />;
	if (pick.kind === "none") return <Empty text={t("noView")} />;
	return (
		<div data-admin-tab-view={pick.shown.entry.view}>
			<HostedView target={target} view={pick.shown.entry.view} piece={piece} onPiece={onPiece} />
		</div>
	);
}

/** A target's Settings face: the generic Settings view (a person or a group has none: their view shows instead). */
function SettingsFace({ target }: { readonly target: Target }) {
	if (target.kind === "workspace")
		return (
			<div data-admin-tab-settings="">
				<Settings target={{ kind: "workspace", workspace: target.workspace }} />
			</div>
		);
	if (target.kind === "thing")
		return (
			<div data-admin-tab-settings="">
				<Settings target={{ kind: "thing", workspace: target.workspace, thing: target.thing }} />
			</div>
		);
	return null;
}

/**
 * Writes the focused tab's face into the address in place once it is resolved: its stored face where the grid has
 * one, else the view order's pick inside a host (a denied target keeps none).
 */
function ResolveFace({ focused, tabs }: { readonly focused: FocusedTab; readonly tabs: AdminTabs }) {
	const stored = tabs.grid.tabs[focused.key];
	const target = focused.tab.kind === "plugins" ? undefined : focused.tab;
	const pick = useViewOrder(target, { where: "tab" });
	const face: TabFace | undefined = stored?.settings
		? SETTINGS
		: stored?.view !== undefined
			? { kind: "view", view: stored.view }
			: pick.kind === "view"
				? { kind: "view", view: pick.shown.entry.view }
				: pick.kind === "settings"
					? SETTINGS
					: undefined;
	const restore = stored !== undefined && !stored.settings && stored.view !== undefined;
	const piece = focused.piece.length > 0 || !restore ? focused.piece : stored.piece;
	useEffect(() => {
		if (face !== undefined) tabs.resolve(focused.tab, face, piece);
	});
	return null;
}

/** A tab's header: View | Settings (a workspace or a thing) and View ▾ (more than one view); none while denied. */
function TabHeader({
	tab,
	face,
	tabs,
}: {
	readonly tab: TabKey;
	readonly face: TabFace | undefined;
	readonly tabs: AdminTabs;
}) {
	if (tab.kind === "plugins") return null;
	return <TargetHeader target={tab} face={face} tabs={tabs} />;
}

/** A target's tab header (see `TabHeader`). */
function TargetHeader({
	target,
	face,
	tabs,
}: {
	readonly target: Target;
	readonly face: TabFace | undefined;
	readonly tabs: AdminTabs;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const popup = usePopup();
	const choices = useViewChoices(target, "tab");
	if (choices === undefined) return null;
	const views = choices.flatMap((choice) => (choice.kind === "view" ? [choice] : []));
	const hasSettings = choices.some((choice) => choice.kind === "settings");
	const onSettings = face?.kind === "settings";
	return (
		<Stack align="center" direction="row" gap="small" data-admin-tab-header={keyText(target)}>
			{hasSettings && views.length > 0 ? (
				<SegmentedControl.Root
					density="compact"
					value={[onSettings ? "settings" : "view"]}
					onValueChange={(value) =>
						value[0] === "settings" ? tabs.open(target, "settings") : tabs.open(target, "view")
					}
				>
					<SegmentedControl.Item data-admin-face="view" value="view">
						{t("view")}
					</SegmentedControl.Item>
					<SegmentedControl.Item data-admin-face="settings" value="settings">
						{t("settings")}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
			) : null}
			{views.length > 1 ? (
				<Menu.Root {...popup}>
					<Menu.Trigger
						render={
							<Button
								data-admin-views=""
								density="compact"
								hierarchy="tertiary"
								iconEnd={<ExpandMoreIcon aria-hidden />}
							/>
						}
					>
						{t("views")}
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="start" sideOffset={4}>
							<Menu.Popup>
								{views.map((choice) => (
									<Menu.Item
										data-admin-view-choice={choice.view}
										key={choice.view}
										onClick={() => tabs.show(target, { kind: "view", view: choice.view })}
									>
										{text(choice.title)}
									</Menu.Item>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			) : null}
		</Stack>
	);
}

/** Reports the tab `tabKey`'s title: its target's name, "Not available" while denied, "Plugins" for that tab. */
function TabName({
	tabKey,
	onName,
}: {
	readonly tabKey: string;
	readonly onName: (key: string, name: string) => void;
}) {
	const { t } = useMessages(messages);
	const tab = tabOf(tabKey);
	const target = tab === undefined || tab.kind === "plugins" ? undefined : tab;
	const rows = usePathRows(target);
	const name =
		tab?.kind === "plugins"
			? t("plugins")
			: rows.kind === "denied"
				? t("notAvailable")
				: rows.kind === "ready"
					? (rows.end ?? rows.rows.at(-1)?.name)
					: undefined;
	useEffect(() => {
		if (name !== undefined) onName(tabKey, name);
	}, [tabKey, name, onName]);
	return null;
}

/** "Not available": a lock and one neutral line, naming nothing of the target. */
function NotAvailable() {
	const { t } = useMessages(messages);
	return (
		<EmptyState.Root data-admin-not-available="">
			<EmptyState.Illustration>
				<LockIcon aria-hidden />
			</EmptyState.Illustration>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{t("notAvailable")}</EmptyState.Title>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** An empty state with one line of text. */
function Empty({ text }: { readonly text: ReactNode }) {
	return (
		<EmptyState.Root>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Description>{text}</EmptyState.Description>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}

/** The Settings face. */
const SETTINGS: TabFace = { kind: "settings" };

/** An empty grid: one group with no tabs. */
const EMPTY: AdminGrid = { tree: paneTree([]), tabs: {} };

/** A stored tab's face and piece: Settings, its last view with that view's piece, or unresolved. */
function storedFace(state: TabState): { readonly face: TabFace | undefined; readonly piece: readonly string[] } {
	if (state.settings) return { face: SETTINGS, piece: [] };
	return state.view === undefined
		? { face: undefined, piece: [] }
		: { face: { kind: "view", view: state.view }, piece: state.piece };
}

/** Whether two faces are the same, field by field. */
function sameFace(a: TabFace | undefined, b: TabFace | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.kind === "settings" ? b.kind === "settings" : b.kind === "view" && a.view === b.view;
}

/** Whether two piece lists are the same, segment by segment. */
function samePiece(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((segment, at) => segment === b[at]);
}

/**
 * `grid` with the focused tab in it, active in its group, its state the address's (an unresolved face keeps what was
 * stored); `grid` itself when nothing changes, so the stored grid is written only on a change.
 */
function withFocused(grid: AdminGrid, focused: FocusedTab): AdminGrid {
	const old = grid.tabs[focused.key];
	const state: TabState =
		focused.face === undefined
			? (old ?? { settings: false, view: undefined, piece: [] })
			: focused.face.kind === "settings"
				? { settings: true, view: old?.view, piece: old?.piece ?? [] }
				: { settings: false, view: focused.face.view, piece: focused.piece };
	const group = groupOf(grid.tree, focused.key);
	// A new tab goes into the first group (the layout's `openPane` with no anchor).
	const tree =
		group === undefined
			? openPane(grid.tree, focused.key, "")
			: group.active === focused.key
				? grid.tree
				: activatePane(grid.tree, focused.key);
	const same =
		old !== undefined &&
		old.settings === state.settings &&
		old.view === state.view &&
		samePiece(old.piece, state.piece);
	if (tree === grid.tree && same) return grid;
	return { tree, tabs: { ...grid.tabs, [focused.key]: state } };
}

/**
 * A stored grid read back (a trust boundary: storage holds whatever any version wrote): its tree, and each tab whose
 * key is a tab's with a state of the right shape; only tabs both name are kept.
 */
export function parseGrid(value: unknown): AdminGrid | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { tree, tabs } = value as Record<string, unknown>;
	const parsed = parsePaneTree(tree);
	if (parsed === undefined || typeof tabs !== "object" || tabs === null) return undefined;
	const states: Record<string, TabState> = {};
	for (const [key, state] of Object.entries(tabs)) {
		const read = stateOf(state);
		if (tabOf(key) !== undefined && read !== undefined) states[key] = read;
	}
	const kept = keepPanes(parsed, (key) => Object.hasOwn(states, key)) ?? paneTree([]);
	const panes = new Set(panesOf(kept));
	return { tree: kept, tabs: Object.fromEntries(Object.entries(states).filter(([key]) => panes.has(key))) };
}

/** A stored tab state, or `undefined` when it isn't one. */
function stateOf(value: unknown): TabState | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { settings, view, piece } = value as Record<string, unknown>;
	if (typeof settings !== "boolean" || !(view === undefined || typeof view === "string")) return undefined;
	if (!Array.isArray(piece) || !piece.every((segment) => typeof segment === "string")) return undefined;
	return { settings, view, piece };
}
