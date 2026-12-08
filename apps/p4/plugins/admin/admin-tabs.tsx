// Super Admin's tabs (target §21, "Super Admin"): one tab per target in the layout plugin's pane grid, keyed by the
// target only, so View | Settings or another view keeps the tab; a thing seen from another workspace than its open
// tab's is that tab (a click focuses it, or retargets it where the reader may no longer open it; an address takes it
// over). Each tab's face and the last piece of its view face
// are its state in the stored grid (`useStoredGrid`: per person, device and the path Super Admin is opened on); the
// focused tab's face and piece come from the address (Back and Forward render what the entry names) and its stored
// state follows the address; an unfocused tab renders its stored piece. A click opens the target's tab or focuses it (a
// history step); tabs close only by hand (a replace: no Back step). A tab shows its target's view by the view order
// inside a host (never an app), through `HostedView`, or its Settings face, inside a `ViewHostProvider` whose
// `openTarget` opens or focuses that target's tab; a target this reader may not open shows "Not available", naming
// nothing (its title and close label too, by the tab's own admission). Each tab's face is written once resolved, in
// place: a key without one, an asked view no longer offered, the order's pick (a denied target keeps its address). Each
// tab's header has View | Settings and View ▾, and Open in {app} where an app draws the target (on a phone the top bar's
// View sheet, "This tab", only with something to offer). Opening, focusing or closing one tab renders that tab and the
// bar only: each tab's content is memoized over its key, face and piece, and the actions and view host are stable.

import { Button, EmptyState, Menu, SegmentedControl, Stack } from "@earendil-works/elanor-react";
import {
	Apps,
	closePanes,
	ExpandMoreIcon,
	HostedView,
	navigate,
	type OnPiece,
	type Pane,
	type PaneId,
	PaneLayout,
	type PaneNode,
	pickApp,
	type RegisteredApp,
	Settings,
	type Target,
	TopBarSlot,
	targetPath,
	useLocate,
	useMessages,
	useMessageText,
	usePathRows,
	usePopup,
	useRegistry,
	useStoredGrid,
	useViewChoices,
	useViewOrder,
	type ViewHost,
	ViewHostProvider,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./admin.module.css";
import {
	type AdminGrid,
	EMPTY,
	type FocusedTab,
	parseGrid,
	SETTINGS,
	sameFace,
	samePiece,
	storedFace,
	type TabState,
	tabEntries,
	thingTab,
	withFace,
	withFocused,
} from "./admin-grid.ts";
import { type AdminPiece, paneOf, type TabFace, type TabKey, tabOf } from "./admin-route.ts";
import { messages } from "./messages.ts";
import { NotAvailable } from "./not-available.tsx";
import { PluginsTab } from "./plugins-tab.tsx";

/** Super Admin's tabs over its stored grid and its route (see `useAdminTabs`). */
export type AdminTabs = {
	/** The grid as shown: the stored one with the focused tab in it. */
	readonly grid: AdminGrid;
	readonly focused: FocusedTab | undefined;
	/** What changes the tabs: one object for the hook's life, so a tab's parts keep their props across renders. */
	readonly act: TabActions;
};

/** What changes Super Admin's tabs, each acting on the grid, the focus and the route as they are at the call. */
export type TabActions = {
	/** Opens `tab` or focuses it, keeping its face and piece unless `face` asks for the other face. */
	open(tab: TabKey, face?: "view" | "settings"): void;
	/** Focuses `tab` on `face` (View | Settings, a View ▾ choice), restoring that view's piece when it was its last. */
	show(tab: TabKey, face: TabFace): void;
	/** Focuses the tab `pane` with its stored face and piece. */
	focus(pane: PaneId): void;
	/** Closes the tabs `panes`; when the focus moves, the address is replaced (no Back step). */
	close(panes: readonly PaneId[]): void;
	/** The tab `pane`'s hosted view changed its piece (`how`: a push or a replace). */
	piece(pane: PaneId, piece: readonly string[], how: "push" | "replace"): void;
	/** The tree's change (a drag, a split, a resize): the arrangement only, never the focus. */
	arrange(tree: PaneNode): void;
	/** Writes the tab `pane`'s resolved face and its piece in place: the address's for the focused tab, else its state. */
	resolve(pane: PaneId, face: TabFace, piece: readonly string[]): void;
	/** Says whether the reader may open the tab `pane`'s target (its own admission; a tab gone counts as admitted). */
	admitted(pane: PaneId, admitted: boolean): void;
};

/** Super Admin's tabs: the grid stored under `gridKey`, the focused tab from `route` (see the file's head). */
export function useAdminTabs(gridKey: string, route: ViewRoute<AdminPiece>): AdminTabs {
	const [stored, setStored] = useStoredGrid(gridKey, { parse: parseGrid, initial: EMPTY });
	const value = route.value;
	const focused: FocusedTab | undefined =
		value?.kind === "tab"
			? { pane: paneOf(value.tab), tab: value.tab, face: value.face, piece: route.inner }
			: undefined;
	const grid = focused === undefined ? stored : withFocused(stored, focused);
	// The focused tab's stored state follows the address: written once it differs (a write per change, not per render).
	useEffect(() => {
		if (grid !== stored) setStored(grid);
	}, [grid, stored, setStored]);
	// What the actions read: the latest focus, route and store, set by each render. The grid changes made before the
	// next render compose: each starts from the one before (two tabs' faces resolved in one commit both stay).
	const latest = useRef({ grid, focused, route, setStored });
	latest.current = { grid, focused, route, setStored };
	const [act] = useState(() => tabActions(latest));
	return { grid, focused, act };
}

/** What the actions of `useAdminTabs` read, set by its every render (`grid` also by each write). */
type Latest = {
	current: {
		grid: AdminGrid;
		readonly focused: FocusedTab | undefined;
		readonly route: ViewRoute<AdminPiece>;
		readonly setStored: (grid: AdminGrid) => void;
	};
};

/** The tabs' actions over what `latest` holds at each call (see `TabActions`). */
function tabActions(latest: Latest): TabActions {
	// The tabs whose target the reader may not open now, as their facts tell: a click elsewhere on the same thing
	// retargets such a tab instead of focusing it.
	const denied = new Set<PaneId>();
	const write = (change: (grid: AdminGrid) => AdminGrid) => {
		const next = change(latest.current.grid);
		latest.current.grid = next;
		latest.current.setStored(next);
	};
	const go = (tab: TabKey, face: TabFace | undefined, piece: readonly string[]) =>
		latest.current.route.go({ kind: "tab", tab, face }, piece);
	return {
		open: (asked, face) => {
			const { grid, focused } = latest.current;
			const tab = openTab(grid, asked, denied);
			const pane = paneOf(tab);
			const state = grid.tabs[pane];
			const next =
				state === undefined
					? { face: face === "settings" ? SETTINGS : undefined, piece: [] }
					: face === undefined || (face === "settings") === state.settings
						? storedFace(state)
						: face === "settings"
							? { face: SETTINGS, piece: [] }
							: storedFace({ ...state, settings: false });
			// The tab shown already on that face: nothing to do (no history step that changes nothing).
			if (focused?.pane === pane && sameFace(focused.face, next.face)) return;
			go(tab, next.face, next.piece);
		},
		show: (asked, face) => {
			const tab = openTab(latest.current.grid, asked, denied);
			const state = latest.current.grid.tabs[paneOf(tab)];
			go(tab, face, face.kind === "view" && state?.view === face.view ? state.piece : []);
		},
		focus: (pane) => {
			const tab = tabOf(pane);
			const state = latest.current.grid.tabs[pane];
			if (tab === undefined || state === undefined) return;
			const next = storedFace(state);
			go(tab, next.face, next.piece);
		},
		close: (panes) => {
			const { grid, focused, route } = latest.current;
			const closed = closePanes(grid.tree, panes, focused?.pane);
			const gone = new Set(panes);
			const tabs = Object.fromEntries(tabEntries(grid).filter(([pane]) => !gone.has(pane)));
			write(() => ({ tree: closed.tree, tabs }));
			if (closed.focus === focused?.pane) return;
			const next = closed.focus === undefined ? undefined : tabOf(closed.focus);
			const state = closed.focus === undefined ? undefined : tabs[closed.focus];
			if (next === undefined || state === undefined) route.replace(undefined);
			else {
				const shown = storedFace(state);
				route.replace({ kind: "tab", tab: next, face: shown.face }, shown.piece);
			}
		},
		piece: (pane, piece, how) => {
			const { grid, focused, route } = latest.current;
			const tab = tabOf(pane);
			const state = grid.tabs[pane];
			if (tab === undefined || state === undefined) return;
			if (focused?.pane === pane) {
				if (how === "push") route.go({ kind: "tab", tab, face: focused.face }, piece);
				else route.replace({ kind: "tab", tab, face: focused.face }, piece);
			} else if (how === "push") go(tab, storedFace(state).face, piece);
			else write((now) => withState(now, pane, (kept) => ({ ...kept, piece })));
		},
		arrange: (tree) => write((now) => ({ ...now, tree })),
		resolve: (pane, face, piece) => {
			const { grid, focused, route } = latest.current;
			const tab = tabOf(pane);
			const state = grid.tabs[pane];
			if (tab === undefined || state === undefined) return;
			if (focused?.pane === pane) route.replace({ kind: "tab", tab, face }, piece);
			else write((now) => withState(now, pane, (kept) => withFace(kept, face, piece)));
		},
		admitted: (pane, admitted) => {
			if (admitted) denied.delete(pane);
			else denied.add(pane);
		},
	};
}

/**
 * The tab `asked` opens in `grid`: a thing already open from another workspace (seen from where it is linked, or from
 * a workspace below it) is that tab, so one thing never has two tabs; but a tab of it this reader may no longer open
 * (`denied`) gives way to `asked`, which takes its pane (`withFocused`). Anything else is `asked` itself.
 */
function openTab(grid: AdminGrid, asked: TabKey, denied: ReadonlySet<PaneId>): TabKey {
	if (grid.tabs[paneOf(asked)] !== undefined) return asked;
	const other = thingTab(grid, paneOf(asked));
	return other === undefined || denied.has(other) ? asked : tabOf(other)!;
}

/** `grid` with tab `pane`'s state changed by `change` (`grid` itself when the tab is gone meanwhile). */
function withState(grid: AdminGrid, pane: PaneId, change: (state: TabState) => TabState): AdminGrid {
	const state = grid.tabs[pane];
	return state === undefined ? grid : { ...grid, tabs: { ...grid.tabs, [pane]: change(state) } };
}

/**
 * The tabs in the pane grid, each hosting its target's view or Settings face for the person, inside `host`; on a phone
 * the focused tab's View | Settings and View ▾ go into the top bar's View sheet. A tab's content (`TabContent`) renders
 * again only when its own key, face or piece changes: opening, focusing or closing another tab renders the bar and that
 * tab, never the other tabs' contents (`host` and `tabs.act` are stable). Its header and facts render with the bar.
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
	const [names, setNames] = useState<ReadonlyMap<PaneId, string>>(new Map());
	const named = useCallback(
		(pane: PaneId, name: string | undefined) =>
			setNames((known) => {
				if (known.get(pane) === name) return known;
				const next = new Map(known);
				if (name === undefined) next.delete(pane);
				else next.set(pane, name);
				return next;
			}),
		[],
	);
	const { grid, focused, act } = tabs;
	const shown = tabEntries(grid).map(([pane, state]) => ({ pane, ...faceOf(pane, state, focused) }));
	const panes: Pane[] = shown.map(({ pane, face, piece }) => ({
		pane,
		title: names.get(pane) ?? t("loading"),
		closable: true,
		header: narrow ? undefined : <TabHeader pane={pane} face={face} act={act} slot={false} />,
		render: () => <TabContent pane={pane} face={face} piece={piece} act={act} host={host} />,
	}));
	return (
		<div className={styles.tabs} data-admin-tabs={focused?.pane ?? ""}>
			{shown.map(({ pane, face, piece, written }) => (
				<TabFacts key={pane} pane={pane} face={face} written={written} piece={piece} act={act} onName={named} />
			))}
			{narrow && focused !== undefined ? (
				// The grid holds the focused tab (`withFocused`).
				<TabHeader
					pane={focused.pane}
					face={shown.find(({ pane }) => pane === focused.pane)!.face}
					act={act}
					slot
				/>
			) : null}
			{panes.length === 0 ? (
				<Empty text={t("nothingOpen")} />
			) : (
				<PaneLayout
					panes={panes}
					tree={grid.tree}
					onChange={act.arrange}
					focused={focused?.pane}
					onFocus={act.focus}
					onClose={act.close}
				/>
			)}
		</div>
	);
}

/** What every part of a tab takes: its pane, the face it shows, and the tabs' actions. */
type TabPart = { readonly pane: PaneId; readonly face: TabFace | undefined; readonly act: TabActions };

/** The tab `pane`'s target, read once per pane. */
function useTabOf(pane: PaneId): TabKey {
	// The grid keeps only keys that read back as a tab (`parseGrid`).
	return useMemo(() => tabOf(pane)!, [pane]);
}

/**
 * Each thing tab's admission, followed live whether or not the tabs are drawn (a phone's tree level shows none): a click
 * on a thing reads it to retarget a tab of it the reader may no longer open (`openTab`). Mounted for the app's life.
 */
export function TabAdmissions({ tabs }: { readonly tabs: AdminTabs }) {
	const { grid, act } = tabs;
	return tabEntries(grid).map(([pane]) =>
		tabOf(pane)?.kind === "thing" ? <TabAdmission key={pane} pane={pane} act={act} /> : null,
	);
}

/** One thing tab's admission, told to `act` as it changes; its tab gone, nothing of it is kept. */
function TabAdmission({ pane, act }: { readonly pane: PaneId; readonly act: TabActions }) {
	const tab = useTabOf(pane);
	const pick = useViewOrder(tab.kind === "plugins" ? undefined : tab, { where: "tab" });
	const denied = pick.kind === "denied";
	useEffect(() => {
		act.admitted(pane, !denied);
		return () => act.admitted(pane, true);
	}, [act, pane, denied]);
	return null;
}

/** A tab's content inside `host`, its piece's changes to `act` (see `TabsArea`). */
const TabContent = memo(
	function TabContent({
		pane,
		face,
		piece,
		act,
		host,
	}: TabPart & { readonly piece: readonly string[]; readonly host: ViewHost }) {
		const tab = useTabOf(pane);
		const onPiece = useCallback<OnPiece>((next, how) => act.piece(pane, next, how), [act, pane]);
		return (
			<ViewHostProvider value={host}>
				<TabBody tab={tab} face={face} piece={piece} onPiece={onPiece} />
			</ViewHostProvider>
		);
	},
	// The same pane, actions and host, the face and piece by value (each render makes new ones).
	(a, b) =>
		a.pane === b.pane &&
		a.act === b.act &&
		a.host === b.host &&
		sameFace(a.face, b.face) &&
		samePiece(a.piece, b.piece),
);

/**
 * The face a tab shows and its piece: the focused tab's from the address (a key without a face asks for its last view,
 * else the order's pick), an unfocused one's from its stored state.
 */
function faceOf(
	pane: PaneId,
	state: TabState,
	focused: FocusedTab | undefined,
): {
	readonly face: TabFace | undefined;
	readonly piece: readonly string[];
	/** The face the address (or the stored state) names: `undefined` until written. */
	readonly written: TabFace | undefined;
} {
	if (focused?.pane !== pane) {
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
		<div className={styles.view} data-admin-tab-view={pick.shown.entry.view}>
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
 * A tab's header: View | Settings (a workspace or a thing), View ▾ (more than one view), and Open in {app} where an app
 * draws the target (its full page in that app, a push: Back returns here); none while denied or with nothing to offer;
 * with `slot`, in the top bar's slot (the phone's View sheet, "This tab").
 */
function TabHeader({ pane, face, act, slot }: TabPart & { readonly slot: boolean }) {
	const tab = useTabOf(pane);
	if (tab.kind === "plugins") return null;
	return <TargetHeader target={tab} face={face} act={act} slot={slot} />;
}

/** A target's tab header (see `TabHeader`). */
function TargetHeader({
	target,
	face,
	act,
	slot,
}: {
	readonly target: Target;
	readonly face: TabFace | undefined;
	readonly act: TabActions;
	readonly slot: boolean;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const popup = usePopup();
	const choices = useViewChoices(target, "tab");
	const app = useAppOf(target);
	if (choices === undefined) return null;
	const views = choices.flatMap((choice) => (choice.kind === "view" ? [choice] : []));
	const hasSettings = choices.some((choice) => choice.kind === "settings");
	const onSettings = face?.kind === "settings";
	if (!(hasSettings && views.length > 0) && views.length <= 1 && app === undefined) return null;
	const header = (
		<Stack align="center" direction="row" gap="small" data-admin-tab-header={paneOf(target)}>
			{hasSettings && views.length > 0 ? (
				<SegmentedControl.Root
					density="compact"
					value={[onSettings ? "settings" : "view"]}
					onValueChange={(value) =>
						value[0] === "settings" ? act.open(target, "settings") : act.open(target, "view")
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
										onClick={() => act.show(target, { kind: "view", view: choice.view })}
									>
										{text(choice.title)}
									</Menu.Item>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			) : null}
			{app === undefined ? null : (
				<Button
					className={slot ? styles.touch : undefined}
					data-admin-open-app={app.app.app}
					density={slot ? undefined : "compact"}
					hierarchy="tertiary"
					onClick={() => navigate(app.path)}
				>
					{t("openIn", text(app.app.title))}
				</Button>
			)}
		</Stack>
	);
	return slot ? <TopBarSlot>{header}</TopBarSlot> : header;
}

/** No face named: what the page host picks an app for. */
const NO_FACE = { kind: "none" } as const;

/**
 * The app that draws `target`, the page host's own pick with no face named (the nearest app anchored on its path; a
 * thing's path ends where it is linked, not where it is seen from; never a global app), with this tab's own address
 * naming it (the occurrence the reader is admitted to); `undefined` while loading or where no app draws it.
 */
function useAppOf(target: Target): { readonly app: RegisteredApp; readonly path: string } | undefined {
	const apps = useRegistry(Apps);
	const held = usePathRows(target);
	const rows = held.kind === "ready" ? held.rows : undefined;
	// A thing belongs where it is linked: one seen from below (from above there) is picked for by its link's path.
	const located = useLocate(
		target.kind === "thing" ? { workspace: target.workspace, thing: target.thing } : undefined,
	);
	const from =
		located.kind === "ready" && located.placement !== "people" && located.placement !== "workspace"
			? located.row.from
			: null;
	return useMemo(() => {
		if (rows === undefined) return undefined;
		const linked = from === null ? rows : rows.slice(0, rows.findIndex(({ workspace }) => workspace === from) + 1);
		const pick = pickApp(NO_FACE, linked, apps);
		if (pick.kind !== "app") return undefined;
		// The page opened is this occurrence, the one the reader is admitted to, with the app named: it draws at the
		// root on the linked path (an ancestor of where the thing is seen from).
		const path = targetPath(
			rows.map(({ workspace }) => workspace),
			target,
			{ kind: "app", app: pick.app.app },
		);
		return { app: pick.app, path };
	}, [apps, rows, from, target]);
}

/**
 * A tab's facts, for its title and its address: it reports the tab's title (its target's name; "Not available" while
 * the tab's own admission denies it, so a denied tab names nothing; "Plugins" for that tab) and drops it when the tab
 * goes; and it writes the face the tab shows in place once resolved (a key without one, an asked view no longer
 * offered: the order's pick, with its piece only where it is the face's own).
 */
function TabFacts({
	pane,
	face,
	written,
	piece,
	act,
	onName,
}: TabPart & {
	/** The face its address or state names (`undefined`: none yet); `face` is the one it shows. */
	readonly written: TabFace | undefined;
	readonly piece: readonly string[];
	readonly onName: (pane: PaneId, name: string | undefined) => void;
}) {
	const tab = useTabOf(pane);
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
	useEffect(() => onName(pane, name), [pane, name, onName]);
	useEffect(() => () => onName(pane, undefined), [pane, onName]);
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
			act.resolve(pane, resolved, face === undefined || sameFace(face, resolved) ? piece : []);
	}, [changed, pane, view]);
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
