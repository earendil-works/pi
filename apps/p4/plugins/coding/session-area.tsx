// A session's area (target §20, "The session frame"): under the session's header, the transcript and every view opened
// in it (a side entry of `SessionParts`, a thing by its id), from the area's moves (`area-moves.ts`). On a desktop it
// is the layout plugin's pane grid (`PaneLayout`): the transcript alone at first, never closable; views as tabs and
// panes the person drags, splits and resizes, each group's tabs ending in a "+" adding a view from that group
// (`add-view.tsx`) and a button bringing back one of the session's things there (`recall-things.tsx`); in the coding
// app's own session screen it draws in the window's title row (`titleRow`). On a phone one view shows at a time under
// the session's strip (`session-strip.tsx`), its views followed by a "+" chip. A side entry
// renders over its piece; a thing is shown where it lives where the reader is let in there, else seen from the session
// (`thing-place.ts`), by the view order, as a tab resolves it (its kind's view, else its Settings face), "Not
// available" (naming nothing) while the reader may not see it. A view's title is its entry's name for it from what the
// page holds (its `tabName`: a subagent's name) once reported, else its entry's own for its piece (an open file's
// name), else its entry's, or the thing's name (its path rows' last); its tab's icon the transcript's, an entry's own,
// none for a thing (a pending tab, the tree's, the layout draws in italics and keeps by itself); a view shown to the
// person counts as seen. A thing whose view keeps mounted (its kind's view declares `keepMounted`) is kept mounted,
// hidden, while another view shows, from its first drawing on: its view tells the area once the order picked it
// (`Pane.keepMounted`).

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
import { memo, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { AddViewButton, AddViewChip, addable } from "./add-view.tsx";
import { TRANSCRIPT, viewEntries } from "./area-grid.ts";
import type { AreaActions, AreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { RecallThingsButton, recallable } from "./recall-things.tsx";
import type { SidePart } from "./session-parts.ts";
import { SessionStrip } from "./session-strip.tsx";
import type { SessionThingRows } from "./session-things.tsx";
import { codingManage } from "./settings-route.tsx";
import { useThingPlace } from "./thing-place.ts";

/**
 * Session `session`'s area of `conversation` (`undefined` until the main one is known: its side entries wait for it)
 * from `moves`, the registry's side `entries` and those its "+" menus offer (`menu`), the session's `things` its
 * groups' recall buttons offer on a desktop, `transcript` the transcript with its composer, and `stripEnd` what the
 * phone's strip ends with (Things · N), and `titleRow` set where the grid draws in the window's title row (the
 * coding app's own session screen).
 */
export const SessionArea = memo(function SessionArea({
	session,
	conversation,
	moves,
	entries,
	menu,
	things,
	transcript,
	stripEnd,
	titleRow,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly moves: AreaMoves;
	readonly entries: readonly SidePart[];
	readonly menu: readonly SidePart[];
	readonly things: SessionThingRows;
	readonly transcript: ReactNode;
	readonly stripEnd?: ReactNode;
	readonly titleRow?: true;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { grid, focused, act } = moves;
	const names = useReported<string>();
	const kept = useReported<boolean>();
	const offered = useMemo(() => addable(menu, moves.openParts), [menu, moves.openParts]);
	const recalled = useMemo(() => recallable(things, moves.openThings), [things, moves.openThings]);
	const groupEnd = useCallback(
		(group: PaneGroupId) => (
			<>
				<AddViewButton entries={offered} group={group} onAdd={act.add} />
				<RecallThingsButton group={group} onAdd={act.add} things={recalled} />
			</>
		),
		[offered, recalled, act],
	);
	// Each view with its entry (a side entry's; none for a thing), found once a render: the panes and the names use it.
	const views = viewEntries(grid).map(([pane, view]) => ({
		pane,
		view,
		entry: view.kind === "part" ? entries.find((each) => each.part === view.part) : undefined,
	}));
	const panes: Pane[] = [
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
					keepMounted: kept.of.get(pane) === true,
					content: (
						<ViewContent
							act={act}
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
	];
	return (
		<div className={styles.area} data-coding-area={focused}>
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
			{moves.narrow ? (
				<SessionStrip
					act={act}
					add={offered.length === 0 ? undefined : <AddViewChip entries={offered} onAdd={act.add} />}
					end={stripEnd}
					focused={focused}
					panes={panes}
					tree={grid.tree}
				/>
			) : (
				<PaneLayout
					focused={focused}
					groupEnd={groupEnd}
					onChange={act.arrange}
					onClose={act.close}
					onFocus={act.focus}
					panes={panes}
					titleRow={titleRow}
					tree={grid.tree}
				/>
			)}
		</div>
	);
});

/**
 * What the views' own components report by pane (a thing's name, from its `ThingName`; whether a thing's view keeps
 * mounted, from its `PlacedThing`); `undefined` drops a pane's, as its view goes.
 */
function useReported<T>(): {
	readonly of: ReadonlyMap<PaneId, T>;
	readonly set: (pane: PaneId, value: T | undefined) => void;
} {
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
	session,
	conversation,
	pane,
	entry,
	thing,
	piece,
	act,
	onKeep,
}: {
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
			<div className={styles.areaView} data-coding-view={pane}>
				{conversation === undefined ? (
					<Skeleton data-coding-view-loading="" />
				) : (
					<entry.component conversation={conversation} onPiece={onPiece} piece={piece} session={session} />
				)}
			</div>
		);
	if (thing === undefined) return null;
	return (
		<div className={styles.areaView} data-coding-view={pane}>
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
