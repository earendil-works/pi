// A session's area (target §20, "The session frame"): under the session's header, the transcript and every view opened
// in it (a side entry of `SessionParts`, a thing by its id), from the area's moves (`area-moves.ts`). On a desktop it
// is the layout plugin's pane grid (`PaneLayout`): the transcript alone at first, never closable; views as tabs and
// panes the person drags, splits and resizes, each group's tabs ending in a "+" for side entries, the session's
// things and New… (`add-view.tsx`: the add sheet making a thing in the session, where the reader may; what is made
// opens in that group). In the coding app's own session screen the grid can use the title row when the chrome shares
// it. On a phone one view shows at a time under the session's strip (`session-strip.tsx`), with the same choices. The
// area's tabs as a model (`session-tabs.ts`) reach everything it draws (`useSessionTabs`: the strip, the transcript's
// dock). A side entry renders over its piece; a thing is shown where it lives where the reader is let in there, else
// seen from the session (`thing-place.ts`), by the view order, as a tab resolves it (its kind's view, else its Settings
// face), "Not available" (naming nothing) while the reader may not see it. A view's title is its entry's name for it
// from what the page holds (its `tabName`: a subagent's name) once reported, else its entry's own for its piece (an
// open file's name), else its entry's, or the thing's name (its path rows' last); its tab's icon an entry's own, none
// for the transcript or a thing (a pending tab, the tree's, the layout draws in italics and keeps by itself); a view
// shown to the person counts as seen. Each tab says what it shows for the items plugins add to its menu
// (`TabMenuActions`): the transcript the session, a side entry its part, a thing where it is seen from, with its kind,
// once found there; in the coding app's own session screen, with Share…, where the reader may share it, and Settings
// (`tab-items.ts`): Share's sheet opens here, over the session, Settings in the session's Settings tab. A side entry declaring `keepMounted` (Changes, Files, Steps, Terminals), and a
// thing whose view keeps mounted (its kind's view declares `keepMounted`), is kept mounted, hidden, while another view
// shows (`Pane.keepMounted`); a thing's from its first drawing on: its view tells the area once the order picked it.

import { Skeleton } from "@earendil-works/elanor-react";
import type { SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddThing,
	ErrorLine,
	HostedView,
	locatedThing,
	ManageDialog,
	NotAvailable,
	type OnPiece,
	Settings,
	type Target,
	useLocate,
	useMessages,
	useMessageText,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useThingFaces, useViewOrder } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type Pane,
	type PaneGroupId,
	type PaneId,
	PaneLayout,
	type TabHost,
	type TabShows,
	usePaneShown,
} from "@earendil-works/pi-roam/v1/web/layout";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddViewButton, addable, hasAddChoices } from "./add-view.tsx";
import { TRANSCRIPT, viewEntries } from "./area-grid.ts";
import type { AreaActions, AreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import { SESSION_SETTINGS_OVERVIEW, SessionSettingsPart } from "./session-settings-route.ts";
import { SessionStrip } from "./session-strip.tsx";
import { SessionTabsProvider, useSessionTabsOf } from "./session-tabs.ts";
import type { SessionThingRows } from "./session-things.tsx";
import { codingManage } from "./settings-route.tsx";
import { offering } from "./tab-items.ts";
import { useThingPlace } from "./thing-place.ts";

/**
 * Session `session`'s area of `conversation` (`undefined` until the main one is known: its side entries wait for it)
 * from `moves`, the registry's side `entries` and those its "+" menus offer (`menu`), the session's `things`,
 * and `transcript` the transcript with its composer. `extendIntoTitleBar` asks to use the
 * shared row; in native windows the grid stays below the bar.
 */
export const SessionArea = memo(function SessionArea({
	session,
	conversation,
	moves,
	entries,
	menu,
	things,
	transcript,
	extendIntoTitleBar,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly moves: AreaMoves;
	readonly entries: readonly SidePart[];
	readonly menu: readonly SidePart[];
	readonly things: SessionThingRows;
	readonly transcript: ReactNode;
	readonly extendIntoTitleBar?: true;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { grid, focused, act } = moves;
	const names = useReported<string>();
	const found = useReported<TabShows>();
	const host = useMemo((): TabHost => ({ kind: "session", session }), [session]);
	// New… and Share read the session: what the reader may make there, whether they may share it.
	const held = useWorkspace(session, MAKES);
	// What the app's own items in a tab's menu open. Offered in the app's own session screen alone: an app placing the
	// frame has its own ways to share and set (one installed as a thing's window has none).
	const [sharing, setSharing] = useState<TabTarget>();
	const { side } = moves;
	const opens = useMemo((): TabOpens | undefined => {
		if (extendIntoTitleBar !== true) return undefined;
		return {
			share: setSharing,
			settings: (target) => {
				if (target.kind === "workspace") return side.open(SessionSettingsPart, SESSION_SETTINGS_OVERVIEW);
				const { thing, workspace } = target;
				side.open(SessionSettingsPart, {
					kind: "thing",
					thing,
					...(workspace === session ? {} : { workspace }),
				});
			},
		};
	}, [extendIntoTitleBar, side, session]);
	const mayShare = held.kind === "ready" && held.held.can.share !== undefined;
	const chat = useMemo((): TabShows => {
		const target = { kind: "workspace", workspace: session } as const;
		const shows = { host, kind: "workspace", target, workspaceKind: SessionWorkspace.name } as const;
		return opens === undefined ? shows : offeringOf(shows, target, mayShare, opens);
	}, [host, session, mayShare, opens]);
	const kept = useReported<boolean>();
	const offered = useMemo(() => addable(menu, moves.openParts), [menu, moves.openParts]);
	const unopened = useMemo(() => {
		if (things.kind !== "ready") return things;
		return { kind: "ready" as const, rows: things.rows.filter((row) => !moves.openThings.has(row.thing)) };
	}, [things, moves.openThings]);
	// Each view with its entry (a side entry's; none for a thing), found once per change of the area: the panes, the
	// tabs' model and the names use it.
	const views = useMemo(
		() =>
			viewEntries(grid).map(([pane, view]) => ({
				pane,
				view,
				entry: view.kind === "part" ? entries.find((each) => each.part === view.part) : undefined,
			})),
		[grid, entries],
	);
	const panes = useMemo(
		(): readonly Pane[] => [
			{
				pane: TRANSCRIPT,
				title: t("chat"),
				closable: false,
				content: transcript,
				shows: chat,
			},
			...views.flatMap(({ pane, view, entry }): Pane[] => {
				if (view.kind === "part" && entry === undefined) return [];
				return [
					{
						pane,
						title:
							entry === undefined
								? (names.of.get(pane) ?? t("loading"))
								: (names.of.get(pane) ?? entry.tabTitle(view.piece) ?? text(entry.title)),
						icon: entry?.icon,
						closable: true,
						unseen: grid.unseen.includes(pane),
						keepMounted: entry === undefined ? kept.of.get(pane) === true : entry.keepMounted,
						shows:
							entry === undefined
								? found.of.get(pane)
								: { host, kind: "part", target: undefined, part: entry.part, piece: view.piece },
						content: (
							<ViewContent
								act={act}
								className={moves.narrow && entry?.part === SessionSettingsPart.part ? styles.inset : undefined}
								conversation={conversation}
								entry={entry}
								onKeep={kept.set}
								pane={pane}
								piece={view.piece}
								session={session}
								thing={view.kind === "thing" ? view.thing : undefined}
							/>
						),
					},
				];
			}),
		],
		[
			views,
			grid.unseen,
			names.of,
			found.of,
			kept.of,
			kept.set,
			host,
			chat,
			t,
			text,
			transcript,
			act,
			conversation,
			session,
			moves.narrow,
		],
	);
	const kinds = useMemo(() => new Map(views.map(({ pane, view }) => [pane, view.kind])), [views]);
	const area = useRef<HTMLDivElement>(null);
	// New…: the add sheet at the session, while the reader may make something there; `group` where it opens (none: the
	// area's rule, a phone's).
	const mayMake = held.kind === "ready" && held.held.data.makes.length > 0;
	const [adding, setAdding] = useState<{ readonly group: PaneGroupId | undefined }>();
	const make = useMemo(() => (mayMake ? () => setAdding({ group: undefined }) : undefined), [mayMake]);
	const tabs = useSessionTabsOf(panes, grid.tree, focused, kinds, offered, unopened, act, make, area);
	const groupEnd = useCallback(
		(group: PaneGroupId) => (
			<AddViewButton
				entries={tabs.entries}
				group={group}
				make={tabs.make}
				onAdd={act.add}
				onMake={(at) => setAdding({ group: at })}
				things={tabs.things}
			/>
		),
		[tabs.entries, tabs.things, tabs.make, act],
	);
	return (
		<SessionTabsProvider value={tabs}>
			<div className={styles.area} data-coding-area={focused} ref={area}>
				{views.map(({ pane, view, entry }) => {
					if (view.kind === "thing")
						return (
							<LocatedThing
								host={host}
								key={pane}
								onName={names.set}
								onShows={found.set}
								opens={opens}
								pane={pane}
								session={session}
								thing={view.thing}
							/>
						);
					const reporter = entry?.tabName;
					return reporter === undefined ? null : (
						<PartName
							key={pane}
							onName={names.set}
							pane={pane}
							piece={view.piece}
							reporter={reporter}
							session={session}
						/>
					);
				})}
				{moves.narrow ? (
					<SessionStrip panes={panes} tabs={tabs} />
				) : (
					<PaneLayout
						extendIntoTitleBar={extendIntoTitleBar}
						focused={focused}
						groupEnd={hasAddChoices(tabs) ? groupEnd : undefined}
						onChange={act.arrange}
						onClose={act.close}
						onFocus={act.focus}
						panes={panes}
						tree={grid.tree}
					/>
				)}
				{adding === undefined ? null : (
					<AddThing
						onAdded={(added) => {
							setAdding(undefined);
							// A session holds no workspaces: what it makes is a thing.
							if (added.kind === "thing") act.add({ kind: "thing", thing: added.thing }, adding.group);
						}}
						onClose={() => setAdding(undefined)}
						workspace={session}
					/>
				)}
				{sharing === undefined ? null : (
					<ManageDialog
						onClose={() => setSharing(undefined)}
						thing={sharing.kind === "thing" ? sharing.thing : undefined}
						workspace={sharing.workspace}
					/>
				)}
			</div>
		</SessionTabsProvider>
	);
});

/** What a tab shows that can be shared: a thing where it is seen from, or the session. */
type TabTarget = Exclude<TabShows["target"], undefined>;

/** What opens the Share and the Settings of what a tab shows. */
type TabOpens = { readonly share: (target: TabTarget) => void; readonly settings: (target: TabTarget) => void };

/** `shows` with its tab offering the Settings of `target` by `opens`, and its Share where the reader `mayShare` it. */
function offeringOf(shows: TabShows, target: TabTarget, mayShare: boolean, opens: TabOpens): TabShows {
	return offering(shows, {
		share: mayShare ? () => opens.share(target) : undefined,
		settings: () => opens.settings(target),
	});
}

/** What New… reads of the session: what the reader may make there. */
const MAKES = ["makes"] as const;

/**
 * What the views' own components report by pane (a thing's name and what its tab shows, from its `LocatedThing`; whether
 * a thing's view keeps mounted, from its `PlacedThing`); `undefined` drops a pane's, as its view goes.
 */
function useReported<T>() {
	const [of, setOf] = useState<ReadonlyMap<PaneId, T>>(new Map());
	const set = useCallback(
		(pane: PaneId, value: T | undefined) =>
			setOf((known) => {
				if (known.get(pane) === value) return known;
				const next = new Map(known);
				if (value === undefined) next.delete(pane);
				else next.set(pane, value);
				return next;
			}),
		[],
	);
	return { of, set };
}

/**
 * A thing view's name, reported to `onName`: the thing's own (its path rows' last), "Not available" when denied; and what
 * its tab shows, reported to `onShows`: the thing where it is seen from, with its kind, nothing until it is found there;
 * offering by `opens` its Settings, and its Share where its kind is shared on its own (its face's `share`) and the reader
 * may share it there (its row's `shares`, as Share itself asks).
 */
function LocatedThing({
	pane,
	host,
	session,
	thing,
	onName,
	onShows,
	opens,
}: {
	readonly host: TabHost;
	readonly pane: PaneId;
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly onName: (pane: PaneId, name: string | undefined) => void;
	readonly opens: TabOpens | undefined;
	readonly onShows: (pane: PaneId, shows: TabShows | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const place = useThingPlace(session, thing);
	const located = useLocate(place.kind === "ready" ? { kind: "thing", workspace: place.workspace, thing } : undefined);
	const name =
		place.kind === "unavailable"
			? t("notAvailable")
			: place.kind === "failed"
				? place.error
				: located.kind === "ready"
					? located.placement === "workspace"
						? located.path.at(-1)?.name
						: located.row.name
					: located.kind === "unavailable"
						? t("notAvailable")
						: located.kind === "failed"
							? located.error
							: undefined;
	useEffect(() => onName(pane, name), [pane, name, onName]);
	useEffect(() => () => onName(pane, undefined), [pane, onName]);
	const workspace = place.kind === "ready" ? place.workspace : undefined;
	const row = locatedThing(located);
	const thingKind = row?.kind;
	// A kind shared through its place alone (configuration: a login, a tool set) has no Share on its Settings face either.
	const faces = useThingFaces();
	const mayShare = row?.shares === true && faces(row.kind).share;
	useEffect(() => {
		if (workspace === undefined || thingKind === undefined) {
			onShows(pane, undefined);
			return;
		}
		const target = { kind: "thing", workspace, thing } as const;
		const shows: TabShows = { host, kind: "thing", target, thingKind };
		onShows(pane, opens === undefined ? shows : offeringOf(shows, target, mayShare, opens));
	}, [pane, host, workspace, thing, thingKind, mayShare, opens, onShows]);
	useEffect(() => () => onShows(pane, undefined), [pane, onShows]);
	return null;
}

/** A side entry's tab name from what the page holds (its `tabName`), reported to `onName` by pane; dropped as it goes. */
function PartName({
	pane,
	session,
	piece,
	reporter: Reporter,
	onName,
}: {
	readonly pane: PaneId;
	readonly session: SessionId;
	readonly piece: readonly string[];
	readonly reporter: NonNullable<SidePart["tabName"]>;
	readonly onName: (pane: PaneId, name: string | undefined) => void;
}) {
	const report = useCallback((name: string | undefined) => onName(pane, name), [pane, onName]);
	useEffect(() => () => onName(pane, undefined), [pane, onName]);
	return <Reporter onName={report} piece={piece} session={session} />;
}

/**
 * One view's content (a side entry, or a thing), its moves to `act`, whether a thing's view keeps mounted to `onKeep`;
 * once shown, it counts as seen. Memoized over its view: another view's move renders nothing of it.
 */
export const ViewContent = memo(function ViewContent({
	className = styles.areaView,
	session,
	conversation,
	pane,
	entry,
	thing,
	piece,
	act,
	onKeep,
}: {
	readonly className?: string;
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly pane: PaneId;
	readonly entry: SidePart | undefined;
	readonly thing: ThingId | undefined;
	readonly piece: readonly string[];
	readonly act: AreaActions;
	readonly onKeep: (pane: PaneId, keep: boolean | undefined) => void;
}) {
	// Seen once it shows: a view kept mounted (`keepMounted`) mounts hidden when opened without the focus.
	const shown = usePaneShown();
	useEffect(() => {
		if (shown) act.seen(pane);
	}, [act, pane, shown]);
	const onPiece = useCallback<OnPiece>((next, how) => act.piece(pane, next, how), [act, pane]);
	const keep = useCallback((value: boolean | undefined) => onKeep(pane, value), [onKeep, pane]);
	if (entry !== undefined)
		return (
			<div className={className} data-coding-view={pane}>
				{conversation === undefined ? (
					<Skeleton data-coding-view-loading="" />
				) : (
					<entry.component conversation={conversation} onPiece={onPiece} piece={piece} session={session} />
				)}
			</div>
		);
	if (thing === undefined) return null;
	return (
		<div className={className} data-coding-view={pane}>
			<ThingContent onKeep={keep} onPiece={onPiece} piece={piece} session={session} thing={thing} />
		</div>
	);
});

/** A thing seen from the session or its place, or "Not available" (naming nothing) while the reader may not see it. */
function ThingContent({
	session,
	thing,
	piece,
	onPiece,
	onKeep,
}: {
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
	readonly onKeep: (keep: boolean | undefined) => void;
}) {
	const place = useThingPlace(session, thing);
	if (place.kind === "loading") return <Skeleton data-coding-view-loading="" />;
	if (place.kind === "unavailable") return <NotAvailable />;
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	return (
		<PlacedThing
			onKeep={onKeep}
			onPiece={onPiece}
			piece={piece}
			target={{ kind: "thing", workspace: place.workspace, thing }}
		/>
	);
}

/**
 * A thing's view by the order, as a tab resolves it, at `piece`; its Settings face where the order ends there. Tells
 * `onKeep` whether the view it shows keeps mounted (its `keepMounted`), and nothing (`undefined`) once it goes.
 */
function PlacedThing({
	target,
	piece,
	onPiece,
	onKeep,
}: {
	readonly target: Extract<Target, { readonly kind: "thing" }>;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
	readonly onKeep: (keep: boolean | undefined) => void;
}) {
	const pick = useViewOrder(target, { where: "tab" });
	const keep = pick.kind === "view" && pick.shown.entry.keepMounted;
	useEffect(() => onKeep(keep), [keep, onKeep]);
	useEffect(() => () => onKeep(undefined), [onKeep]);
	if (pick.kind === "loading") return <Skeleton data-coding-view-loading="" />;
	if (pick.kind === "settings") return <Settings manage={codingManage(target)} target={target} titled="host" />;
	if (pick.kind === "failed") return <ErrorLine text={pick.error} />;
	if (pick.kind !== "view") return <NotAvailable />;
	return <HostedView onPiece={onPiece} piece={piece} target={target} view={pick.shown.entry.id} />;
}
