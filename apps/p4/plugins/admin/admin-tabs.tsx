// Super Admin's tabs (target §21, "Super Admin"): one tab per target in the layout plugin's pane grid, keyed by the
// target only, so View | Settings or another view keeps the tab. Each tab's face and the last piece of its view face
// are its state in the stored grid (`useStoredGrid`: per person, device and the path Super Admin is opened on); the
// focused tab's face and piece come from the address (Back and Forward render what the entry names) and its stored
// state follows the address; an unfocused tab renders its stored piece. A click opens the target's tab or focuses it (a
// history step); tabs close only by hand (a replace: no Back step). A tab shows its target's view by the view order
// inside a host (never an app), through `HostedView`, or its Settings face, inside a `ViewHostProvider` whose
// `openTarget` opens or focuses that target's tab; a target this reader may not open shows "Not available", naming
// nothing (its title and close label too, by the tab's own admission). Each tab's face is written once resolved, in
// place: a key without one, an asked view no longer offered, the order's pick (a denied target keeps its address). Each
// tab's header has View | Settings and View ▾ (on a phone the top bar's View sheet, "This tab", only with a choice to
// make).

import { Button, EmptyState, Menu, SegmentedControl, Stack } from "@earendil-works/elanor-react";
import {
	closePanes,
	ExpandMoreIcon,
	HostedView,
	type OnPiece,
	type Pane,
	PaneLayout,
	type PaneNode,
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
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import styles from "./admin.module.css";
import {
	type AdminGrid,
	EMPTY,
	type FocusedTab,
	parseGrid,
	SETTINGS,
	sameFace,
	storedFace,
	type TabState,
	withFace,
	withFocused,
} from "./admin-grid.ts";
import { type AdminPiece, keyText, type TabFace, type TabKey, tabOf } from "./admin-route.ts";
import { messages } from "./messages.ts";
import { NotAvailable } from "./not-available.tsx";
import { PluginsTab } from "./plugins-tab.tsx";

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
	/** Writes the tab `key`'s resolved face and its piece in place: the address's for the focused tab, else its state. */
	resolve(key: string, face: TabFace, piece: readonly string[]): void;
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
	// The grid changes made before the next render compose: each starts from the one before (two tabs' faces resolved
	// in one commit both stay). A render sets it to what the store and the address say then.
	const current = useRef(grid);
	current.current = grid;
	const write = (change: (grid: AdminGrid) => AdminGrid) => {
		const next = change(current.current);
		current.current = next;
		setStored(next);
	};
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
			write(() => ({ tree: closed.tree, tabs }));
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
			else write((now) => withState(now, key, (kept) => ({ ...kept, piece })));
		},
		arrange: (tree) => write((now) => ({ ...now, tree })),
		resolve: (key, face, piece) => {
			const tab = tabOf(key);
			const state = grid.tabs[key];
			if (tab === undefined || state === undefined) return;
			if (focused?.key === key) route.replace({ kind: "tab", tab, face }, piece);
			else write((now) => withState(now, key, (kept) => withFace(kept, face, piece)));
		},
	};
}

/** `grid` with tab `key`'s state changed by `change` (`grid` itself when the tab is gone meanwhile). */
function withState(grid: AdminGrid, key: string, change: (state: TabState) => TabState): AdminGrid {
	const state = grid.tabs[key];
	return state === undefined ? grid : { ...grid, tabs: { ...grid.tabs, [key]: change(state) } };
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
	// Each open tab's title, as its `TabFacts` reports it; a tab's entry goes with the tab.
	const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
	const named = useCallback(
		(key: string, name: string | undefined) =>
			setNames((known) => {
				if (known.get(key) === name) return known;
				const next = new Map(known);
				if (name === undefined) next.delete(key);
				else next.set(key, name);
				return next;
			}),
		[],
	);
	const { grid, focused } = tabs;
	const keys = Object.keys(grid.tabs);
	const shown = keys.flatMap((key) => {
		const tab = tabOf(key);
		return tab === undefined ? [] : [{ key, tab, ...faceOf(key, grid.tabs[key]!, focused) }];
	});
	const panes: Pane[] = shown.map(({ key, tab, face, piece }) => ({
		id: key,
		title: names.get(key) ?? t("loading"),
		closable: true,
		header: narrow ? undefined : <TabHeader tab={tab} face={face} tabs={tabs} slot={false} />,
		render: () => (
			<ViewHostProvider value={host}>
				<TabBody tab={tab} face={face} piece={piece} onPiece={tabs.pieceOf(key)} />
			</ViewHostProvider>
		),
	}));
	return (
		<div className={styles.tabs} data-admin-tabs={focused?.key ?? ""}>
			{shown.map(({ key, tab, face, piece, written }) => (
				<TabFacts
					key={key}
					tabKey={key}
					tab={tab}
					face={face}
					written={written}
					piece={piece}
					tabs={tabs}
					onName={named}
				/>
			))}
			{narrow && focused !== undefined ? (
				<TabHeader
					tab={focused.tab}
					face={faceOf(focused.key, grid.tabs[focused.key]!, focused).face}
					tabs={tabs}
					slot
				/>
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

/**
 * The face a tab shows and its piece: the focused tab's from the address (a key without a face asks for its last view,
 * else the order's pick), an unfocused one's from its stored state.
 */
function faceOf(
	key: string,
	state: TabState,
	focused: FocusedTab | undefined,
): {
	readonly face: TabFace | undefined;
	readonly piece: readonly string[];
	/** The face the address (or the stored state) names: `undefined` until written. */
	readonly written: TabFace | undefined;
} {
	if (focused?.key !== key) {
		const stored = storedFace(state);
		return { ...stored, written: stored.face };
	}
	const written = focused.face;
	if (written !== undefined || state.view === undefined) return { face: written, piece: focused.piece, written };
	const piece = focused.piece.length > 0 ? focused.piece : state.piece;
	return { face: { kind: "view", view: state.view }, piece, written };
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
 * A tab's header: View | Settings (a workspace or a thing) and View ▾ (more than one view); none while denied or with
 * nothing to choose; with `slot`, in the top bar's slot (the phone's View sheet, "This tab").
 */
function TabHeader({
	tab,
	face,
	tabs,
	slot,
}: {
	readonly tab: TabKey;
	readonly face: TabFace | undefined;
	readonly tabs: AdminTabs;
	readonly slot: boolean;
}) {
	if (tab.kind === "plugins") return null;
	return <TargetHeader target={tab} face={face} tabs={tabs} slot={slot} />;
}

/** A target's tab header (see `TabHeader`). */
function TargetHeader({
	target,
	face,
	tabs,
	slot,
}: {
	readonly target: Target;
	readonly face: TabFace | undefined;
	readonly tabs: AdminTabs;
	readonly slot: boolean;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const popup = usePopup();
	const choices = useViewChoices(target, "tab");
	if (choices === undefined) return null;
	const views = choices.flatMap((choice) => (choice.kind === "view" ? [choice] : []));
	const hasSettings = choices.some((choice) => choice.kind === "settings");
	const onSettings = face?.kind === "settings";
	if (!(hasSettings && views.length > 0) && views.length <= 1) return null;
	const header = (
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
	return slot ? <TopBarSlot>{header}</TopBarSlot> : header;
}

/**
 * A tab's facts, for its title and its address: it reports the tab's title (its target's name; "Not available" while
 * the tab's own admission denies it, so a denied tab names nothing; "Plugins" for that tab) and drops it when the tab
 * goes; and it writes the face the tab shows in place once resolved (a key without one, an asked view no longer
 * offered: the order's pick, with its piece only where it is the face's own).
 */
function TabFacts({
	tabKey,
	tab,
	face,
	written,
	piece,
	tabs,
	onName,
}: {
	readonly tabKey: string;
	readonly tab: TabKey;
	/** The face it shows, and the one its address or state names (`undefined`: none yet). */
	readonly face: TabFace | undefined;
	readonly written: TabFace | undefined;
	readonly piece: readonly string[];
	readonly tabs: AdminTabs;
	readonly onName: (key: string, name: string | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const target = tab.kind === "plugins" ? undefined : tab;
	const pick = useViewOrder(target, { where: "tab", asked: face?.kind === "view" ? face.view : undefined });
	const rows = usePathRows(pick.kind === "loading" || pick.kind === "denied" ? undefined : target);
	const name =
		tab.kind === "plugins"
			? t("plugins")
			: pick.kind === "denied"
				? t("notAvailable")
				: rows.kind === "ready"
					? (rows.end ?? rows.rows.at(-1)?.name)
					: undefined;
	useEffect(() => onName(tabKey, name), [tabKey, name, onName]);
	useEffect(() => () => onName(tabKey, undefined), [tabKey, onName]);
	const resolved: TabFace | undefined =
		target === undefined || face?.kind === "settings"
			? face
			: pick.kind === "view"
				? { kind: "view", view: pick.shown.entry.view }
				: pick.kind === "settings"
					? SETTINGS
					: face;
	const changed = resolved !== undefined && !sameFace(resolved, written);
	// The resolved face as text: what the write below depends on (the face objects are new at each render).
	const view = resolved?.kind === "view" ? resolved.view : resolved === undefined ? "" : "~settings";
	// Written once per resolved face (the address or the state names it then, and this settles); the piece stays where
	// the face is the one shown or none was named (a key typed without one keeps what follows it), else the new face
	// starts empty.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `view` is `resolved` as text; the piece is read as it was.
	useEffect(() => {
		if (changed && resolved !== undefined)
			tabs.resolve(tabKey, resolved, face === undefined || sameFace(face, resolved) ? piece : []);
	}, [changed, tabKey, view]);
	return null;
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
