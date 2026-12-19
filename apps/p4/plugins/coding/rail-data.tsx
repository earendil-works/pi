// The rail's data (target §20, "The rail"): the app's frame keeps what outlives the rail's components and makes the
// rail's model of it; the rail's components hold what they draw through the model's level source.
// A level is held only while open and reads only what it draws, so a fold stops it. The rail stays mounted (the phone's
// drawer keeps it while closed), so closing and reopening the drawer sends nothing. Expansion is kept in page slots per
// rail root and level (`rail-folds.ts`): a level on the address's path opens when the path first reaches it, then only
// the person's folds and expansions decide, and those are kept on this device. A row in Pinned needs no level opened.

import {
	type KindName,
	MyMarks,
	type PathRow,
	type SelectionRow,
	type Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	Apps,
	type Held,
	type Hold,
	namedContext,
	type PagedHold,
	type Target,
	useHeld,
	useHost,
	useKindGrouping,
	useKindIcon,
	useLinks,
	useLocate,
	useManagedThings,
	useMessageText,
	useNames,
	usePublicHref,
	useRegistry,
	useSelection as useSelectionList,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { MentionTypes } from "@earendil-works/p4/v1/web/mentions";
import {
	createContext,
	type ReactNode,
	use,
	useCallback,
	useContext,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";
import {
	CodingRailActions,
	type CodingRailRow,
	CodingRailRows,
	type CodingRailSection,
	CodingRailSections,
	type RailRow,
} from "./contract.web.ts";
import { Pinned, PinnedSessions } from "./pins.ts";
import { CodingApp, codingPlugin } from "./plugin.ts";
import { foldLevel, reachLevels, useOpening } from "./rail-folds.ts";
import {
	type HeldLevel,
	isPinned,
	isSelected,
	type LevelAnswer,
	type LevelFacts,
	type LevelMay,
	type LevelSource,
	type PinCall,
	type RailActs,
	type RailModel,
	type RailSelection,
	type RailState,
	railMenusOf,
	railModelOf,
} from "./rail-model.ts";
import { useRailSwitches } from "./rail-switches.ts";

/** The rail's root, where the app's frame draws one. */
const RailRoot = createContext<WorkspaceId | undefined>(undefined);

/** Provides the rail's root to the app's main area (the start composer's Where starts there). */
export const RailRootProvider = RailRoot.Provider;

/** The rail's root where the app's frame draws a rail; `undefined` outside the app (a view drawn alone). */
export function useRailRoot(): WorkspaceId | undefined {
	return useContext(RailRoot);
}

/** Tells the app's frame the place the start composer makes its session at (`undefined`: it closed). */
const StartPlace = createContext<(place: WorkspaceId | undefined) => void>(() => {});

/** Provides the frame's `StartPlace` setter to the app's main area. */
export const StartPlaceProvider = StartPlace.Provider;

/**
 * Selects `place` in the rail while the caller is mounted: the start composer's Where, so the rail shows where the
 * session will be made. Outside the app (a view drawn alone) it does nothing.
 */
export function useStartPlace(place: WorkspaceId): void {
	const show = useContext(StartPlace);
	useEffect(() => {
		show(place);
		return () => show(undefined);
	}, [show, place]);
}

/** Undefined until the section can list pins; an empty set is a ready list with no pins. */
export type ShownPins = ReadonlySet<WorkspaceId> | undefined;

/** What Pinned draws of a Selection row (not the list's sort keys). */
export type PinnedRow = Pick<
	SelectionRow<WorkspaceId>,
	"row" | "kind" | "name" | "parent" | "touchedAt" | "attention" | "summary" | "marks"
>;

/** The built-in sections' own reads on the level source, not part of a plugin's LevelSource. */
export type PinSource = {
	usePinned(root: WorkspaceId): PagedHold<PinnedRow>;
	usePin(row: RailRow | undefined): LevelAnswer<{
		readonly pin: PinCall;
		readonly path: readonly WorkspaceId[];
	}>;
};

// The fixture page provides these to the registered sections in another bundle. Only named contexts cross copies.
const PinData = namedContext<{ source: PinSource; report: (shown: ShownPins) => void } | undefined>(
	codingPlugin.id("rail-pin-data"),
	undefined,
);
const RailPins = namedContext<ShownPins>(codingPlugin.id("rail-pins"), undefined);
const CanPin = namedContext<boolean>(codingPlugin.id("can-pin"), false);

/** Session commands need only readiness, not a new answer when Pinned shows another page. */
export const CanPinProvider = CanPin.Provider;

/** The section reports to the frame; only the rail gets its source, report and shown ids. */
export function RailPinsProvider({
	source = FRAME_LEVELS,
	shown,
	report,
	children,
}: {
	readonly source?: PinSource;
	readonly shown: ShownPins;
	readonly report: (shown: ShownPins) => void;
	readonly children: ReactNode;
}) {
	const data = useMemo(() => ({ source, report }), [source, report]);
	return (
		<PinData value={data}>
			<RailPins value={shown}>
				<CanPinProvider value={shown !== undefined}>{children}</CanPinProvider>
			</RailPins>
		</PinData>
	);
}

/** The frame's level source or the fixture's, for Pinned and the session menu. */
export function usePinSource(): PinSource {
	return useContext(PinData)?.source ?? FRAME_LEVELS;
}

/** Report membership before paint. Neither a row's facts nor a new order changes where any session shows. */
export function useShownPins(rows: readonly PinnedRow[] | undefined): void {
	const report = useContext(PinData)?.report;
	const [kept, setKept] = useState<ShownPins>();
	let set = kept;
	if (rows === undefined) set = undefined;
	else if (kept?.size !== rows.length || !rows.every(({ row }) => kept.has(row))) {
		set = new Set(rows.map(({ row }) => row));
	}
	if (set !== kept) setKept(set);
	useLayoutEffect(() => report?.(set), [report, set]);
	useLayoutEffect(() => () => report?.(undefined), [report]);
}

/** The row and command menus offer Pin only where the Pinned section can list the result. */
export function useCanPin(applies: boolean): boolean {
	return applies && use(CanPin);
}

/** The reader's mark on the session itself, set by either menu through `MyMarks`. */
export function pinChange(session: WorkspaceId, value: boolean) {
	return { workspace: session, row: session, mark: Pinned.name, value };
}

/** The sessions to leave out of the tree: exactly the ones Pinned draws, never the mark alone. */
export function useRailPins(): ShownPins {
	return useContext(RailPins);
}

/**
 * The rail's model for the app rooted at `root` (the address's `path` and `focus`; `start`, the start composer's Where
 * while it shows, selected in place of the focus): one object while what it is made of stays (see the file's head).
 */
export function useRailModel(
	root: WorkspaceId,
	path: readonly PathRow[],
	focus: Target | null,
	start: WorkspaceId | undefined,
	pins: ShownPins,
	pending: WorkspaceId | undefined,
) {
	const [switches, setSwitches] = useRailSwitches();
	const selected = useSelection(start === undefined ? focus : { kind: "workspace", workspace: start });
	const host = useHost();
	// What the main area shows, mirrored from the address for the rows (each reads whether it is the one): made with
	// the address it starts at, so the first frame already shows it.
	// Pinning can briefly put the same session in both sections. Remove only the name each copy supplied.
	const [labels, setLabels] = useState<readonly RowLabel[]>([]);
	const [frame] = useState(
		() =>
			new Selected(selected, pending, (label) => {
				setLabels((rows) => [...rows, label]);
				return () => setLabels((rows) => rows.filter((row) => row !== label));
			}),
	);
	useLayoutEffect(() => frame.select(selected, pending), [frame, selected, pending]);
	// Only arriving at an address may open its levels. Unpinning the shown session is not another arrival.
	const inPinned = useEffectEvent((workspace: WorkspaceId) => pins?.has(workspace));
	useLayoutEffect(() => {
		if (focus?.kind === "workspace" && inPinned(focus.workspace)) return;
		reachLevels(
			root,
			path.map((row) => row.workspace),
			host,
		);
	}, [host, root, path, focus]);
	const toggle = useCallback(
		(workspace: WorkspaceId, open: boolean) => foldLevel(root, workspace, open, host),
		[host, root],
	);
	const state = useMemo(() => stateOf(frame, root), [frame, root]);
	const sections = useRegistry(CodingRailSections) ?? NO_SECTIONS;
	const rows = useRegistry(CodingRailRows) ?? NO_ROWS;
	const actions = useRegistry(CodingRailActions) ?? NO_ACTIONS;
	const apps = useRegistry(Apps);
	const mentionTypes = useRegistry(MentionTypes);
	const iconOf = useKindIcon();
	const names = useNames();
	const appTitle = useMessageText();
	const links = useLinks();
	const publicHref = usePublicHref();
	// A drag carries a link at once: the page's own address until the public origin is known.
	const address = useCallback((href: string) => publicHref?.(href) ?? new URL(href, location.href).href, [publicHref]);
	const act = useMemo<RailActs>(
		() => ({
			setSwitches,
			toggle,
			copyLink: publicHref === undefined ? undefined : (href) => navigator.clipboard.writeText(publicHref(href)),
			leave: (session, next) => {
				if (frame.selected()?.workspace === session) links.replace({ kind: "workspace", workspace: next });
			},
		}),
		[setSwitches, toggle, frame, links, publicHref],
	);
	const rootPath = useSameIds(
		useMemo(() => {
			const at = path.findIndex((row) => row.workspace === root);
			return at === -1 ? [root] : path.slice(0, at + 1).map((row) => row.workspace);
		}, [path, root]),
	);
	const menus = useMemo(
		() => railMenusOf({ root, rows, actions, apps, appTitle, links, source: FRAME_LEVELS, act }),
		[root, rows, actions, apps, appTitle, links, act],
	);
	const model = useMemo<RailModel>(
		() =>
			railModelOf({
				root,
				rootPath,
				sections,
				rows,
				actions,
				iconOf,
				apps,
				mentionTypes,
				thingName: names.thing,
				kindTitle: names.kind,
				appTitle,
				switches,
				state,
				links,
				source: FRAME_LEVELS,
				act,
				address,
				menus,
			}),
		[
			root,
			rootPath,
			sections,
			rows,
			actions,
			iconOf,
			apps,
			mentionTypes,
			names,
			appTitle,
			switches,
			state,
			links,
			act,
			address,
			menus,
		],
	);
	return { model, frame, name: labels.find((row) => row.workspace === pending)?.name };
}

/** What `focus` shows as the rail's rows match it (`RailSelection`): one object while its ids stay. */
function useSelection(focus: Target | null): RailSelection | undefined {
	const kind = focus?.kind;
	const workspace = focus?.workspace;
	const thing = focus?.kind === "thing" ? focus.thing : undefined;
	return useMemo(
		(): RailSelection | undefined =>
			workspace === undefined
				? undefined
				: kind === "workspace"
					? { kind, workspace }
					: thing !== undefined
						? { kind: "thing", workspace, thing }
						: undefined,
		[kind, workspace, thing],
	);
}

/**
 * What the main area shows, for one frame: the address's focus mirrored where each row reads its own answer (a copy of
 * the prop kept on purpose: a click renders only the two rows whose answer changed, never the whole rail).
 */
class Selected {
	#selected: RailSelection | undefined;
	#pending: WorkspaceId | undefined;
	readonly #report: ReportLabel;
	readonly #listeners = new Set<() => void>();

	constructor(selected: RailSelection | undefined, pending: WorkspaceId | undefined, report: ReportLabel) {
		this.#selected = selected;
		this.#pending = pending;
		this.#report = report;
	}

	/** Follows every change until the returned call (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	readonly selected = (): RailSelection | undefined => this.#selected;

	/** Only the pending row has a name to give the frame. */
	pending(row: RailRow): ReportLabel | undefined {
		return row.kind === "workspace" && row.presence.kind === "present" && row.workspace === this.#pending
			? this.#report
			: undefined;
	}

	select(selected: RailSelection | undefined, pending: WorkspaceId | undefined): void {
		if (selected === this.#selected && pending === this.#pending) return;
		this.#selected = selected;
		this.#pending = pending;
		for (const changed of this.#listeners) changed();
	}
}

type RowLabel = { readonly workspace: WorkspaceId; readonly name: string };
type ReportLabel = (label: RowLabel) => () => void;

/** Private to the built-in rail. A replacement can show no matching row: the frame uses a generic label. */
export const PendingRow = createContext<Selected | undefined>(undefined);

const NO_FRAME = () => () => {};

/** Report the mounted row's own name before paint, without holding the workspace or subscribing to the whole route. */
export function usePendingRow(row: RailRow): boolean {
	const frame = use(PendingRow);
	const report = useSyncExternalStore(frame?.subscribe ?? NO_FRAME, () => frame?.pending(row));
	const { workspace, name } = row;
	useLayoutEffect(() => report?.({ workspace, name }), [report, workspace, name]);
	return report !== undefined;
}

/** The frame's state as the rows read it (see `RailState`): each answer one row's. */
function stateOf(frame: Selected, root: WorkspaceId): RailState {
	return {
		useSelected: (row) => useSyncExternalStore(frame.subscribe, () => isSelected(row, frame.selected())),
		useOpening: (workspace) => useOpening(root, workspace),
	};
}

/**
 * `ids`, or the array given before while it holds the same ids in the same order: a navigation's new path rows give
 * the root level the same path, so its rows stay the same objects.
 */
function useSameIds(ids: readonly WorkspaceId[]): readonly WorkspaceId[] {
	const [kept, setKept] = useState(ids);
	const same = kept.length === ids.length && kept.every((id, at) => id === ids[at]);
	if (!same) setKept(ids);
	return same ? kept : ids;
}

const NO_SECTIONS: readonly CodingRailSection[] = [];
const NO_ROWS: ReadonlyMap<KindName, CodingRailRow> = new Map();
const NO_ACTIONS: readonly never[] = [];

/** What an open level no row holds reads: its info (whether the reader is present there) and its children. */
const INFO_CHILDREN = ["info", "children"] as const;

/**
 * What a workspace's facts read (a place row's own, an open menu's levels): its info; its `makes` watched. A place's
 * name reads its info alone.
 */
const INFO = ["info"] as const;

/** Pinned and Archive outlive navigation with the rail: one list each per app, not per entry. */
export const APP_SCREEN = { screen: CodingApp } as const;

/** Only the setter is needed while the menu is open. */
const NO_READ = [] as const;

/** The frame's level source (see the file's head): every rail component holds what it draws through it. */
export const FRAME_LEVELS: LevelSource & PinSource = {
	usePinned: (root) => useSelectionList(PinnedSessions, { workspace: root, ...APP_SCREEN }),
	usePin: (row) => {
		const marks = useHeld(MyMarks, row === undefined ? undefined : {}, NO_READ);
		// Locate only improves focus behind a fold. Unpin never waits for it or fails with it.
		const unpin = row?.kind === "workspace" && isPinned(row);
		const located = useLocate(unpin ? { kind: "workspace", workspace: row.workspace } : undefined);
		const value = useMemo(() => {
			if (!row || marks.kind !== "ready") return undefined;
			const pin: PinCall = async (session, pinned, ctx) => {
				await marks.held.plain.set(pinChange(session, pinned), ctx);
			};
			const path = located.kind === "ready" ? located.path.map((part) => part.workspace) : row.path;
			return { pin, path };
		}, [row, marks, located]);
		return useAnswer(marks, value);
	},
	useLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_CHILDREN);
		const held = hold.kind === "ready" ? hold.held : undefined;
		return useAnswer(hold, useHeldLevel(path, held?.data.info.present, held?.data.children.rows));
	},
	useRowLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// Watched, not read: its row holds the reference for as long as it shows, and a read would follow `children`
		// that long; a watch ends with the fold.
		const children = useWatch(held?.plain.children)?.rows;
		return useAnswer(hold, useHeldLevel(path, held?.data.info.present, children));
	},
	usePathLevel: (workspace, path) => {
		const hold = useWorkspace(workspace, INFO_CHILDREN);
		const held = hold.kind === "ready" ? hold.held : undefined;
		return useAnswer(hold, useHeldLevel(path, held?.data.info.present, held?.data.children.rows));
	},
	useFacts: (workspace) => {
		const hold = useWorkspace(workspace, INFO);
		const held = hold.kind === "ready" ? hold.held : undefined;
		// An inert reader has no `makes` (Present gives it): read only where granted, the hold stays ready without it.
		return useAnswer(hold, useFactsOf(held, useWatch(held?.can.present?.makes)));
	},
	useName: (workspace) => {
		const hold = useWorkspace(workspace, INFO);
		const info = hold.kind === "ready" ? hold.held.data.info : undefined;
		const names = useNames();
		return useAnswer(hold, info === undefined ? undefined : names.place(info.kind, info.name));
	},
	useThings: useManagedThings,
	useGrouping: useKindGrouping,
};

/**
 * `hold`'s answer (see `LevelAnswer`), ready with `value` once it is made (`undefined` meanwhile: loading): one object
 * while the hold's state and `value` stay.
 */
function useAnswer<T>(hold: HoldStates, value: T | undefined): LevelAnswer<T> {
	const notReady = hold.kind === "ready" ? undefined : hold;
	return useMemo((): LevelAnswer<T> => {
		switch (notReady?.kind) {
			case undefined:
				return value === undefined ? LOADING : { kind: "ready", value };
			case "loading":
				return LOADING;
			case "unavailable":
				return { kind: "unavailable", why: notReady.why };
			case "failed":
				return { kind: "failed", error: notReady.error };
		}
	}, [notReady, value]);
}

/** A `Workspace` hold's states, whatever it reads (only its state is looked at). */
type HoldStates = { readonly kind: "ready" } | Exclude<Hold<typeof Workspace>, { readonly kind: "ready" }>;

const LOADING = { kind: "loading" } as const;

/** A held level at `path` (`present` and `children` once read): one object while all three stay. */
function useHeldLevel(
	path: readonly WorkspaceId[],
	present: boolean | undefined,
	children: HeldLevel["children"],
): HeldLevel | undefined {
	return useMemo(() => (present === undefined ? undefined : { path, present, children }), [path, present, children]);
}

/** A held `Workspace` reading its `info` (and maybe more), as the facts use it. */
type InfoHeld = Held<typeof Workspace, readonly ["info"]>;

/**
 * The facts of `held` (none while it isn't ready), with what the reader may make there (`makes`; none where they may
 * make nothing): one object while what the rail reads of them stays, so a change of what it doesn't read (the level's
 * parent, Private, its things from above) changes nothing.
 */
function useFactsOf(held: InfoHeld | undefined, makes: readonly KindName[] | undefined): LevelFacts | undefined {
	const info = held?.data.info;
	const { rename, move, hide, share } = held?.can ?? NO_TICKS;
	const may = useMemo<LevelMay>(
		() => ({ rename, move, hide, share: share !== undefined }),
		[rename, move, hide, share],
	);
	// Only what the rail reads of `info`. The root is named by its word, never its stored name.
	const names = useNames();
	const [kind, opensWith, present] = [info?.kind, info?.opensWith, info?.present === true];
	const name = info === undefined ? undefined : names.place(info.kind, info.name);
	return useMemo(
		() =>
			kind === undefined || name === undefined || opensWith === undefined
				? undefined
				: { kind, name, opensWith, present, makes: makes ?? NO_MAKES, may },
		[kind, name, opensWith, present, makes, may],
	);
}

/** No tick granted: a hold not ready. */
const NO_TICKS: Partial<Held<typeof Workspace>["can"]> = {};

const NO_MAKES: readonly KindName[] = [];
