// The session frame (target §20): the main area for a session inside the coding app: its header (name, status mark,
// gear, the header items of `SessionParts`, a toggle per side entry: pressed while the entry is open in the area;
// Things · N, which on a phone ends the area's strip instead), then the session's area (`session-area.tsx`): the
// transcript and the composer (the `Transcript` and `SessionComposer` tokens: a plugin swaps either through
// `Components`; the composer's pickers set the model), the transcript's `onShown` marking the session read, beside
// every view opened in the area (a side entry of `SessionParts`, a thing), whose opener it provides to what it shows
// (`useSessionSide`). The area is stored per person, device and session (`useStoredGrid`); a session met archived or
// gone for the reader drops its stored area. A reader who may write (Send) gets the composer, quotes an answer into it
// (`onQuote` to the composer's handle) and opens its model picker from a run that ended for want of a model
// (`onPickModel`); one who may not gets none of them, whichever composer `Components` has. Archived or gone for the
// reader, it is "Not available" in place, the address kept.

import { Skeleton } from "@earendil-works/elanor-react";
import { AgentConversation, MAIN_CONVERSATION, type SessionId, type Workspace, withTicks } from "@earendil-works/p4/v1";
import {
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	SessionParts,
	SessionSideProvider,
	type StoredGrid,
	type ThingHold,
	Transcript,
	useHeld,
	useLive,
	useMessages,
	useRegistry,
	useStoredGrid,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { CodingRoute } from "./app-route.ts";
import { type AreaGrid, areaGridKey, FRESH_AREA, parseAreaGrid } from "./area-grid.ts";
import { useAreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { useMarkRead } from "./mark-read.ts";
import { messages } from "./messages.ts";
import { SessionArea } from "./session-area.tsx";
import { SessionHeader } from "./session-header.tsx";
import { type FrameParts, frameParts } from "./session-parts.ts";
import { SessionThings, useSessionThings } from "./session-things.tsx";

/** Session `session`'s frame over the app's `route` (its area's focused view and that view's piece). */
export function SessionFrame({
	session,
	route,
}: {
	readonly session: SessionId;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session);
	const entries = useRegistry(SessionParts);
	const parts = useMemo(() => (entries === undefined ? undefined : frameParts(entries)), [entries]);
	const area = useStoredGrid(areaGridKey(session), { parse: parseAreaGrid, initial: FRESH_AREA });
	const denied = held.kind === "denied";
	const [, , drop] = area;
	// Met archived or gone for the reader: its stored area goes (the record of a session never met again is bounded
	// by the grid store's eviction).
	useEffect(() => {
		if (denied) drop();
	}, [denied, drop]);
	if (denied) return <Empty data="not-available" text={t("notAvailable")} />;
	if (parts === undefined) return <Skeleton data-coding-frame-loading="" />;
	return <FrameBody area={area} held={held} parts={parts} route={route} session={session} />;
}

/** The frame of a session the reader may see, with the registry's `parts` there and its stored `area`. */
function FrameBody({
	session,
	held,
	parts,
	route,
	area,
}: {
	readonly session: SessionId;
	readonly held: ThingHold<typeof Workspace>;
	readonly parts: FrameParts;
	readonly route: ViewRoute<CodingRoute>;
	readonly area: StoredGrid<AreaGrid>;
}) {
	const moves = useAreaMoves(route, parts.side, area);
	const things = useSessionThings(session);
	const thingsButton = things.length === 0 ? undefined : <SessionThings rows={things} session={session} />;
	const onShown = useMarkRead(session);
	const composer = useRef<SessionComposerHandle>(null);
	// The same reference the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const feed = useLive(useHeld(AgentConversation, { session, conversation: MAIN_CONVERSATION }));
	const writes = withTicks(feed, "send") !== undefined;
	// One function while the reader writes: the transcript renders again only for what it shows, not for the area.
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);
	// One element for the frame's life but for what it shows: the transcript pane renders it wherever the pane moves.
	const conversation = useMemo(
		() => (
			<div className={styles.conversation}>
				<Transcript
					conversation={MAIN_CONVERSATION}
					onPickModel={writes ? pickModel : undefined}
					onQuote={writes ? quote : undefined}
					onShown={onShown}
					session={session}
				/>
				{writes ? <SessionComposer conversation={MAIN_CONVERSATION} ref={composer} session={session} /> : null}
			</div>
		),
		[writes, pickModel, quote, onShown, session],
	);
	return (
		<SessionSideProvider value={moves.side}>
			<div className={styles.frame} data-coding-session={session}>
				<SessionHeader
					items={parts.header}
					onToggle={moves.act.toggle}
					open={moves.openParts}
					session={session}
					side={parts.side}
					things={moves.narrow ? undefined : thingsButton}
					workspace={held}
				/>
				<SessionArea
					conversation={conversation}
					entries={parts.side}
					moves={moves}
					session={session}
					stripEnd={thingsButton}
				/>
			</div>
		</SessionSideProvider>
	);
}
