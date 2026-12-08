// The session frame (target §20): the main area for a session inside the coding app: its header (name, status mark,
// gear, the header items of `SessionParts`, a toggle per side entry), then the transcript and the composer (the
// `Transcript` and `SessionComposer` tokens: a plugin swaps either through `Components`; the composer's pickers set the
// model), the transcript's `onShown` marking the session read, and the side pane with the side entries of
// `SessionParts` (`side-moves.ts`: right of the conversation on a desktop, resizable; the phone's full-screen sheet),
// whose opener it provides to what it shows (`useSessionSide`). A reader who may write (Send) gets the composer, quotes
// an answer into it (`onQuote` to the composer's handle) and opens its model picker from a run that ended for want of
// a model (`onPickModel`); one who may not gets none of them, whichever composer
// `Components` has. Archived or gone for the reader, it is "Not available" in place, the address kept, and its side
// pane gone with its sheet.

import { Skeleton } from "@earendil-works/elanor-react";
import { AgentConversation, MAIN_CONVERSATION, type SessionId, type Workspace, withTicks } from "@earendil-works/p4/v1";
import {
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	SessionParts,
	SessionSideProvider,
	type ThingHold,
	Transcript,
	useHeld,
	useLive,
	useMessages,
	useRegistry,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useCallback, useMemo, useRef } from "react";
import type { CodingRoute } from "./app-route.ts";
import styles from "./coding.module.css";
import { Empty } from "./empty.tsx";
import { useMarkRead } from "./mark-read.ts";
import { messages } from "./messages.ts";
import { SessionHeader } from "./session-header.tsx";
import { type FrameParts, frameParts } from "./session-parts.ts";
import { SideDivider } from "./side-divider.tsx";
import { useSideMoves } from "./side-moves.ts";
import { SidePane, SideSheet } from "./side-pane.tsx";
import type { SideWidth } from "./side-width.ts";

/** Session `session`'s frame over the app's `route` (its side pane's piece), the pane `sideWidth` wide on a desktop. */
export function SessionFrame({
	session,
	route,
	sideWidth,
}: {
	readonly session: SessionId;
	readonly route: ViewRoute<CodingRoute>;
	readonly sideWidth: SideWidth;
}) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session);
	const entries = useRegistry(SessionParts);
	const parts = useMemo(() => (entries === undefined ? undefined : frameParts(entries)), [entries]);
	// Denied, the frame's body unmounts, its side pane's sheet with it: Back never spends a step on a hidden drawer.
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	if (parts === undefined) return <Skeleton data-coding-frame-loading="" />;
	return <FrameBody held={held} parts={parts} route={route} session={session} sideWidth={sideWidth} />;
}

/** The frame of a session the reader may see, with the registry's `parts` there. */
function FrameBody({
	session,
	held,
	parts,
	route,
	sideWidth: [width, setWidth],
}: {
	readonly session: SessionId;
	readonly held: ThingHold<typeof Workspace>;
	readonly parts: FrameParts;
	readonly route: ViewRoute<CodingRoute>;
	readonly sideWidth: SideWidth;
}) {
	const moves = useSideMoves(route, parts.side);
	const body = useRef<HTMLDivElement>(null);
	const pane = useRef<HTMLElement>(null);
	const onShown = useMarkRead(session);
	const composer = useRef<SessionComposerHandle>(null);
	// The same reference the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const feed = useLive(useHeld(AgentConversation, { session, conversation: MAIN_CONVERSATION }));
	const writes = withTicks(feed, "send") !== undefined;
	// One function while the reader writes: the transcript renders again only for what it shows, not for the pane.
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);
	const { shown } = moves;
	const paneProps = { session, entries: parts.side, piece: route.inner, moves };
	return (
		<SessionSideProvider value={moves.side}>
			<div className={styles.frame} data-coding-session={session}>
				<SessionHeader
					items={parts.header}
					onToggle={moves.toggle}
					session={session}
					shown={shown?.part}
					side={parts.side}
					workspace={held}
				/>
				<div className={styles.sessionBody} ref={body}>
					<div className={styles.conversation}>
						<Transcript
							conversation={MAIN_CONVERSATION}
							onPickModel={writes ? pickModel : undefined}
							onQuote={writes ? quote : undefined}
							onShown={onShown}
							session={session}
						/>
						{writes ? (
							<SessionComposer conversation={MAIN_CONVERSATION} ref={composer} session={session} />
						) : null}
					</div>
					{shown !== undefined && !moves.narrow ? (
						<>
							<SideDivider body={body} onWidth={setWidth} pane={pane} width={width} />
							<SidePane {...paneProps} pane={pane} shown={shown} width={width} />
						</>
					) : null}
				</div>
				{shown !== undefined && moves.narrow ? <SideSheet {...paneProps} shown={shown} /> : null}
			</div>
		</SessionSideProvider>
	);
}
