// The session frame (target §20): the main area for a session in the coding app, its main conversation's transcript
// beside the views of its area (a subagent's tab among them: the one way a subagent is viewed), the area stored per
// person, device and session. A reader who may not write (Send) gets no composer, whichever composer `Components` has.
// Only the main conversation's answers mark the session read; showing it holds the session's presence (the reader is
// here). Archived or gone for the reader, it is "Not available" in place, the address kept.
//
// Placed by another app (`PlacedSessionFrame`), it keeps its focused view and conversation in its own state, never the
// address: no history step, Back is the placing app's; there it has a header of its own (`SessionHeader`), which the
// coding app's own session screen has not: the rail shows where it is, and while the rail is out of view the window's
// title bar names the session (`SessionTitle`).

import { Notice, Skeleton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation, SessionPresence } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	slotOf,
	type Target,
	useHeld,
	useHost,
	useHostedRoute,
	usePageSlot,
	useRegistry,
	useScreenId,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useRoute } from "@earendil-works/p4/v1/web/kit";
import { SessionPlaceCommands, useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import {
	ConversationCommands,
	revealKey,
	SubagentPane,
	SubagentReveal,
	SubagentsBar,
} from "@earendil-works/p4/v1/web/subagents";
import { TargetCommands } from "@earendil-works/p4/v1/web/things";
import {
	AttachDrop,
	type OpenConversation,
	OpenConversationProvider,
	type Quote,
	SessionCommands,
	SessionComposer,
	type SessionComposerHandle,
	SessionParts,
	SessionSideProvider,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/p4/v1/web/transcript";
import type { EntryId } from "@earendil-works/pi-durable";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { addressedMessage, type CodingRoute, codingRoute } from "./app-route.ts";
import { Areas, type StoredArea, TRANSCRIPT } from "./area-grid.ts";
import { useAreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { SessionPinCommands } from "./commands.tsx";
import type { SessionFrameProps } from "./contract.web.ts";
import { SidePanelCommand } from "./pane-commands.tsx";
import { SessionTitle } from "./screen-title.tsx";
import { SessionArea } from "./session-area.tsx";
import { SessionHeader } from "./session-header.tsx";
import { type FrameParts, frameParts } from "./session-parts.ts";
import { SessionThings, useSessionThings } from "./session-things.tsx";
import { useShownThings } from "./shown-things.ts";

/** Where the frame is drawn: in the coding app, or placed by another app, which gives it its header. */
const FramePlace = createContext<"app" | "placed">("app");

/** Session `session`'s frame placed by another app: `SessionFrame`'s implementation (see the file's head). */
export function PlacedSessionFrame({ session }: SessionFrameProps) {
	// Keyed by its session: another session starts at its main conversation's transcript.
	return <Placed key={session} session={session} />;
}

/** The frame over a route of its own: its moves change only its piece, which no address holds. */
function Placed({ session }: SessionFrameProps) {
	const [piece, setPiece] = useState<readonly string[]>([]);
	const route = useHostedRoute(codingRoute, piece, setPiece);
	return (
		<FramePlace.Provider value="placed">
			<div className={styles.placed}>
				<RoutedSessionFrame route={route} session={session} />
			</div>
		</FramePlace.Provider>
	);
}

/**
 * The frame holds the session's workspace for its states alone (denied, failed, ready): its header holds `info` and
 * its mark `activity`, so a fact changing (a message, a run starting or ending) renders the mark alone.
 */
const NO_READ = [] as const;

/** Session `session`'s frame over the app's `route` (its area's focused view, an exact message). */
export function RoutedSessionFrame({
	session,
	route,
}: {
	readonly session: SessionId;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const held = useWorkspace(session, NO_READ);
	const entries = useRegistry(SessionParts);
	const parts = useMemo(() => (entries === undefined ? undefined : frameParts(entries)), [entries]);
	// The session's main conversation (A's `main`; the transcript loads until A answers it): a switch of the session's
	// tree moves it, and the frame draws the new one.
	const mainHold = useMainConversation(session);
	const main = mainHold.kind === "ready" ? mainHold.main : undefined;
	// The first main key fills in the loading frame. Once known, only a new main conversation restarts it.
	const [frame, setFrame] = useState({ main, key: main ?? "" });
	if (main !== undefined && main !== frame.main) setFrame({ main, key: frame.main === undefined ? frame.key : main });
	const area = usePageSlot(Areas, session);
	const { remove } = slotOf(useHost(), Areas, session);
	const denied = held.kind === "unavailable";
	const reveal = route.value.kind === "message";
	// Met archived or gone for the reader: its stored area goes (the record of a session never met again is bounded by
	// the slot store's eviction).
	useEffect(() => {
		if (denied) remove();
	}, [denied, remove]);
	// A message in another conversation than the main one (a subagent's): that conversation's tab, in place of the
	// address (a step back would land on it again), revealing it once the tab is the view shown: handed over earlier, a
	// tab open already would reveal it while hidden behind the transcript the message's address shows, and count it done.
	const other =
		route.value.kind === "message" && main !== undefined && route.value.conversation !== main
			? route.value
			: undefined;
	const host = useHost();
	const screen = useScreenId();
	const handing = useRef<{ readonly conversation: ConversationKey; readonly entry: EntryId } | undefined>(undefined);
	useEffect(() => {
		const entry = parts?.side.find((part) => part.part === SubagentPane.part);
		if (other === undefined || entry === undefined) return;
		handing.current = { conversation: other.conversation, entry: other.entry };
		route.replace({ kind: "side", part: entry.part }, entry.pieceOf(other.conversation));
	}, [other, parts, route]);
	useEffect(() => {
		const handed = handing.current;
		if (handed === undefined || route.value.kind !== "side" || route.value.part !== SubagentPane.part) return;
		handing.current = undefined;
		slotOf(host, SubagentReveal, revealKey(session, handed.conversation)).set({ entry: handed.entry, screen });
	}, [route, host, session, screen]);
	if (denied) return <NotAvailable />;
	if (held.kind === "failed") return <ErrorLine text={held.error} />;
	// The session's agent thing refused or failed: no conversation to show, said so instead of loading for good.
	if (mainHold.kind === "unavailable") return <NotAvailable />;
	if (mainHold.kind === "failed") return <ErrorLine text={mainHold.error} />;
	// Wait for the main key before a reveal, so the first frame uses the conversation's current role.
	if (parts === undefined || (reveal && mainHold.kind === "loading")) return <Skeleton data-coding-frame-loading="" />;
	return <FrameBody area={area} key={frame.key} main={main} parts={parts} route={route} session={session} />;
}

/**
 * The frame of a session the reader may see, showing its main conversation (`main`, once A answers it), with the
 * registry's `parts` and the session's stored `area`.
 */
function FrameBody({
	session,
	parts,
	route,
	main,
	area,
}: {
	readonly session: SessionId;
	readonly parts: FrameParts;
	readonly route: ViewRoute<CodingRoute>;
	readonly main: ConversationKey | undefined;
	readonly area: StoredArea;
}) {
	const moves = useAreaMoves(route, parts.side, area);
	const placed = useContext(FramePlace) === "placed";
	// Showing the session is being here (`SessionPresence`), with or without a header to say who else is.
	useHeld(SessionPresence, { session }, NO_READ);
	// What the agents show the people viewing the session opens in this area.
	useShownThings(session, moves.side);
	const things = useSessionThings(session);
	const thingsButton = useMemo(
		() =>
			things.kind === "ready" && things.rows.length === 0 ? undefined : (
				<SessionThings session={session} things={things} />
			),
		[things, session],
	);
	const { onShown, error: markError } = useMarkRead(session);
	const composer = useRef<SessionComposerHandle>(null);
	// The session as the things plugin's commands on a target take it (Copy link, Share…).
	const target = useMemo<Target>(() => ({ kind: "workspace", workspace: session }), [session]);
	// The page can keep this frame drawn while another address resolves. Only the matching destination owns a reveal,
	// and only a message of the main conversation reveals here (another's opens its tab).
	const addressed = addressedMessage(session, route.value, useRoute());
	const revealEntry = route.value.kind === "message" && route.value.conversation === main ? addressed : undefined;
	// The same reference the transcript and the composer hold (`useHeld`), reading nothing: Send gives the composer, so
	// the Quote.
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const { act, side } = moves;
	// A subagent's tab in this area (a chip of a transcript, a row of the summary's list, a command); the main
	// conversation's transcript focused.
	const open = useCallback<OpenConversation>(
		(conversation) => {
			if (conversation === main) act.focus(TRANSCRIPT, { by: "tab" });
			else side.open(SubagentPane, conversation);
		},
		[act, side, main],
	);
	// One function while the reader writes: the transcript renders again only for what it shows, not for the area.
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);
	// One element for the frame's life but for what it shows: the transcript pane renders it wherever the pane moves.
	const conversation = useMemo(
		() => (
			<AttachDrop to={composer}>
				<div className={styles.conversation}>
					{/* A read mark the server refused (not for being lower: that one is done). */}
					{markError === undefined ? null : (
						<Notice.Root className={styles.notice} data-notice="warning" semantic="warning">
							<Notice.Icon />
							<Notice.Title>{markError}</Notice.Title>
						</Notice.Root>
					)}
					<Transcript
						conversation={main}
						onPickModel={writes ? pickModel : undefined}
						onQuote={writes ? quote : undefined}
						onShown={onShown}
						revealEntry={revealEntry}
						session={session}
					/>
					<TranscriptDock>
						{main === undefined ? null : <SubagentsBar session={session} />}
						{/* Keyed by its conversation: what one composer showed (a pick, a refusal) never shows in another's. */}
						{writes && main !== undefined ? (
							<SessionComposer conversation={main} key={main} ref={composer} session={session} />
						) : null}
					</TranscriptDock>
				</div>
			</AttachDrop>
		),
		[main, writes, pickModel, quote, onShown, markError, revealEntry, session],
	);
	return (
		<OpenConversationProvider value={open}>
			<SessionSideProvider value={moves.side}>
				<div className={styles.frame} data-coding-session={session}>
					{placed ? (
						<SessionHeader conversation={main} items={parts.header} session={session} things={thingsButton} />
					) : (
						<SessionTitle session={session} />
					)}
					<SessionArea
						conversation={main}
						entries={parts.side}
						menu={parts.menu}
						moves={moves}
						session={session}
						things={things}
						transcript={conversation}
					/>
					<SessionPlaceCommands session={session} />
					<SessionPinCommands session={session} />
					<ConversationCommands session={session} />
					{main === undefined ? null : <SessionCommands conversation={main} session={session} />}
					<SidePanelCommand moves={moves} />
					<TargetCommands target={target} />
				</div>
			</SessionSideProvider>
		</OpenConversationProvider>
	);
}
