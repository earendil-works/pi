// A session's area (target §20, "The session frame"): under the session's header, the transcript and every view opened
// in it (a side entry of `SessionParts`, a thing by its id), from the area's moves (`area-moves.ts`). On a desktop it
// is the layout plugin's pane grid (`PaneLayout`): the transcript alone at first, never closable; views as tabs and
// panes the person drags, splits and resizes, each group's tabs ending in a "+" for side entries and the session's
// things (`add-view.tsx`). In the coding app's own session screen the grid can use the title row when the chrome
// shares it. On a phone one view shows at a time under the session's strip (`session-strip.tsx`), with the same
// choices. The area's tabs as a model
// (`session-tabs.ts`) reach everything it draws (`useSessionTabs`: the strip, the transcript's dock). A side entry
// renders over its piece; a thing is shown where it lives where the reader is let in there, else seen from the session
// (`thing-place.ts`), by the view order, as a tab resolves it (its kind's view, else its Settings face), "Not
// available" (naming nothing) while the reader may not see it. A view's title is its entry's name for it from what the
// page holds (its `tabName`: a subagent's name) once reported, else its entry's own for its piece (an open file's
// name), else its entry's, or the thing's name (its path rows' last); its tab's icon the transcript's, an entry's own,
// none for a thing (a pending tab, the tree's, the layout draws in italics and keeps by itself); a view shown to the
// person counts as seen. A side entry declaring `keepMounted` (the Changes pane), and a thing whose view keeps mounted
// (its kind's view declares `keepMounted`), is kept mounted, hidden, while another view shows (`Pane.keepMounted`); a
// thing's from its first drawing on: its view tells the area once the order picked it.

import { Skeleton } from "@earendil-works/elanor-react";
import type { SessionId, ThingId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import {
	ChatBubbleIcon,
	ErrorLine,
	HostedView,
	NotAvailable,
	type OnPiece,
	Settings,
	type Target,
	useLocate,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import { useViewOrder } from "@earendil-works/p4/v1/web/kit";
import { type Pane, type PaneGroupId, type PaneId, PaneLayout } from "@earendil-works/p4/v1/web/layout";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddViewButton, addable, ThingsHere } from "./add-view.tsx";
import { TRANSCRIPT, viewEntries } from "./area-grid.ts";
import type { AreaActions, AreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import { SessionSettingsPart } from "./session-settings-route.ts";
import { SessionStrip } from "./session-strip.tsx";
import { SessionTabsProvider, useSessionTabsOf } from "./session-tabs.ts";
import type { SessionThingRows } from "./session-things.tsx";
import { codingManage } from "./settings-route.tsx";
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
	const kept = useReported<boolean>();
	const offered = useMemo(() => addable(menu, moves.openParts), [menu, moves.openParts]);
	// Plugins get the things missing from tabs.views. The built-in "+" lists the whole inventory in session order.
	const unopened = useMemo(() => {
		if (things.kind !== "ready") return things;
		return { kind: "ready" as const, rows: things.rows.filter((row) => !moves.openThings.has(row.thing)) };
	}, [things, moves.openThings]);
	const inventory = useMemo(() => {
		if (things.kind === "loading" || (things.kind === "ready" && things.rows.length === 0)) return undefined;
		return { ...things, open: moves.openThings };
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
			{ pane: TRANSCRIPT, title: t("chat"), icon: ChatBubbleIcon, closable: false, content: transcript },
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
		[views, grid.unseen, names.of, kept.of, kept.set, t, text, transcript, act, conversation, session, moves.narrow],
	);
	const kinds = useMemo(() => new Map(views.map(({ pane, view }) => [pane, view.kind])), [views]);
	const area = useRef<HTMLDivElement>(null);
	const tabs = useSessionTabsOf(panes, grid.tree, focused, kinds, offered, unopened, act, area);
	const groupEnd = useCallback(
		(group: PaneGroupId) => <AddViewButton entries={tabs.entries} group={group} onAdd={act.add} />,
		[tabs.entries, act],
	);
	return (
		<SessionTabsProvider value={tabs}>
			<div className={styles.area} data-coding-area={focused} ref={area}>
				{views.map(({ pane, view, entry }) => {
					if (view.kind === "thing")
						return <ThingName key={pane} onName={names.set} pane={pane} session={session} thing={view.thing} />;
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
				<ThingsHere value={inventory}>
					{moves.narrow ? (
						<SessionStrip panes={panes} tabs={tabs} />
					) : (
						<PaneLayout
							extendIntoTitleBar={extendIntoTitleBar}
							focused={focused}
							groupEnd={groupEnd}
							onChange={act.arrange}
							onClose={act.close}
							onFocus={act.focus}
							panes={panes}
							tree={grid.tree}
						/>
					)}
				</ThingsHere>
			</div>
		</SessionTabsProvider>
	);
});

/**
 * What the views' own components report by pane (a thing's name, from its `ThingName`; whether a thing's view keeps
 * mounted, from its `PlacedThing`); `undefined` drops a pane's, as its view goes.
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

/** A thing view's name, reported to `onName`: the thing's own (its path rows' last), "Not available" when denied. */
function ThingName({
	pane,
	session,
	thing,
	onName,
}: {
	readonly pane: PaneId;
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly onName: (pane: PaneId, name: string | undefined) => void;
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
	useEffect(() => act.seen(pane), [act, pane]);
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
