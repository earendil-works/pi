// A session's area (target §20, "The session frame"): under the session's header, the transcript and every view opened
// in it (a side entry of `SessionParts`, a thing by its id), from the area's moves (`area-moves.ts`). On a desktop it is
// the layout plugin's pane grid (`PaneLayout`): the transcript alone at first, never closable; views as tabs and panes
// the person drags, splits and resizes. On a phone one view shows at a time under the session's strip
// (`session-strip.tsx`). A side entry renders over its piece; a thing is shown where it lives where the reader is let
// in there, else seen from the session (`thing-place.ts`), by the view order, as a tab resolves it (its kind's view,
// else its Settings face), "Not available" (naming nothing) while the reader may not see it. A view's title is its
// entry's own for its piece (an open file's name), else its entry's, or the thing's name (its path rows' last); its
// tab's icon the transcript's, an entry's own, none for a thing (a pending tab, the tree's, the layout draws in
// italics and keeps by itself); a view shown to the person is no longer unseen.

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
import { type Pane, type PaneId, PaneLayout } from "@earendil-works/p4/v1/web/layout";
import { memo, type ReactNode, useCallback, useEffect, useState } from "react";
import { TRANSCRIPT, viewEntries } from "./area-grid.ts";
import type { AreaActions, AreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import { SessionStrip } from "./session-strip.tsx";
import { codingManage } from "./settings-route.tsx";
import { useThingPlace } from "./thing-place.ts";

/**
 * Session `session`'s area of `conversation` (`undefined` until the main one is known: its side entries wait for it)
 * from `moves`, the registry's side `entries`, `transcript` the transcript with its composer, and `stripEnd` what the
 * phone's strip ends with (Things · N).
 */
export const SessionArea = memo(function SessionArea({
	session,
	conversation,
	moves,
	entries,
	transcript,
	stripEnd,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly moves: AreaMoves;
	readonly entries: readonly SidePart[];
	readonly transcript: ReactNode;
	readonly stripEnd?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { grid, focused, act } = moves;
	const names = useNames();
	const panes: Pane[] = [
		{ pane: TRANSCRIPT, title: t("chat"), icon: ChatBubbleIcon, closable: false, content: transcript },
		...viewEntries(grid).flatMap(([pane, view]): Pane[] => {
			const entry = view.kind === "part" ? entries.find((each) => each.part === view.part) : undefined;
			if (view.kind === "part" && entry === undefined) return [];
			return [
				{
					pane,
					title:
						entry === undefined
							? (names.of.get(pane) ?? t("loading"))
							: (entry.tabTitle(view.piece) ?? text(entry.title)),
					icon: entry?.icon,
					closable: true,
					unseen: grid.unseen.includes(pane),
					content: (
						<ViewContent
							act={act}
							conversation={conversation}
							entry={entry}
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
			{viewEntries(grid).map(([pane, view]) =>
				view.kind === "thing" ? (
					<ThingName key={pane} onName={names.set} pane={pane} session={session} thing={view.thing} />
				) : null,
			)}
			{moves.narrow ? (
				<SessionStrip act={act} end={stripEnd} focused={focused} panes={panes} tree={grid.tree} />
			) : (
				<PaneLayout
					focused={focused}
					onChange={act.arrange}
					onClose={act.close}
					onFocus={act.focus}
					panes={panes}
					tree={grid.tree}
				/>
			)}
		</div>
	);
});

/** The things' names as their `ThingName`s report them; a view's entry goes with the view. */
function useNames(): {
	readonly of: ReadonlyMap<PaneId, string>;
	readonly set: (pane: PaneId, name: string | undefined) => void;
} {
	const [of, setOf] = useState<ReadonlyMap<PaneId, string>>(new Map());
	const set = useCallback(
		(pane: PaneId, name: string | undefined) =>
			setOf((known) => {
				if (known.get(pane) === name) return known;
				const next = new Map(known);
				if (name === undefined) next.delete(pane);
				else next.set(pane, name);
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

/**
 * One view's content (a side entry, or a thing), its moves to `act`; once shown, it is no longer unseen. Memoized over
 * its view: another view's move renders nothing of it.
 */
export const ViewContent = memo(function ViewContent({
	session,
	conversation,
	pane,
	entry,
	thing,
	piece,
	act,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly pane: PaneId;
	readonly entry: SidePart | undefined;
	readonly thing: ThingId | undefined;
	readonly piece: readonly string[];
	readonly act: AreaActions;
}) {
	useEffect(() => act.seen(pane), [act, pane]);
	const onPiece = useCallback<OnPiece>((next, how) => act.piece(pane, next, how), [act, pane]);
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
			<ThingContent onPiece={onPiece} piece={piece} session={session} thing={thing} />
		</div>
	);
});

/** A thing seen from the session or its place, or "Not available" (naming nothing) while the reader may not see it. */
function ThingContent({
	session,
	thing,
	piece,
	onPiece,
}: {
	readonly session: SessionId;
	readonly thing: ThingId;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const place = useThingPlace(session, thing);
	if (place.kind === "loading") return <Skeleton data-coding-view-loading="" />;
	if (place.kind === "unavailable") return <NotAvailable />;
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	return <PlacedThing onPiece={onPiece} piece={piece} target={{ kind: "thing", workspace: place.workspace, thing }} />;
}

/** A thing's view by the order, as a tab resolves it, at `piece`; its Settings face where the order ends there. */
function PlacedThing({
	target,
	piece,
	onPiece,
}: {
	readonly target: Extract<Target, { readonly kind: "thing" }>;
	readonly piece: readonly string[];
	readonly onPiece: OnPiece;
}) {
	const pick = useViewOrder(target, { where: "tab" });
	if (pick.kind === "loading") return <Skeleton data-coding-view-loading="" />;
	if (pick.kind === "settings") return <Settings manage={codingManage(target)} target={target} titled="host" />;
	if (pick.kind === "failed") return <ErrorLine text={pick.error} />;
	if (pick.kind !== "view") return <NotAvailable />;
	return <HostedView onPiece={onPiece} piece={piece} target={target} view={pick.shown.entry.id} />;
}
