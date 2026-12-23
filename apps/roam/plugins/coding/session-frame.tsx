// The session frame (target §20): the main area for a session in the coding app, its main conversation's transcript
// beside the views of its area (a subagent's tab among them: the one way a subagent is viewed), the area stored per
// person, device and session. A reader who may not write (Send) gets no composer, whichever composer `Components` has.
// Only the main conversation's answers mark the session read; showing it holds the session's presence (the reader is
// here), and its dock says who else is (`session-here.tsx`), above the composer, to every reader. Archived or gone
// for the reader, it is "Not available" in place, the address kept.
//
// Placed by another app (`PlacedSessionFrame`), it keeps its focused view and conversation in its own state, never the
// address: no history step, Back is the placing app's; there it has a header of its own (`SessionHeader`), which the
// coding app's own session screen has not: the rail shows where it is, and while the rail is out of view the window's
// title bar names the session (`SessionTitle`). Only the app's own screen sets `extendIntoTitleBar`.
// In native windows the grid always starts below the bar.

import { Notice, Skeleton } from "@earendil-works/elanor-react";
import { Me, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	slotOf,
	type Target,
	useHeld,
	useHost,
	useHostedRoute,
	usePageSlot,
	usePreHold,
	useRegistry,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import {
	MainConversationOf,
	type MainConversationTold,
	NOT_TOLD,
	SessionPlaceCommands,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	ConversationCommands,
	SubagentAddress,
	SubagentPane,
	SubagentsBar,
} from "@earendil-works/pi-roam/v1/web/subagents";
import { TargetCommands } from "@earendil-works/pi-roam/v1/web/things";
import {
	AttachDrop,
	type OpenConversation,
	OpenConversationProvider,
	preHoldSessionComposer,
	type Quote,
	SessionCommands,
	SessionComposer,
	type SessionComposerHandle,
	SessionParts,
	SessionSideProvider,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
	createContext,
	memo,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { BelowTitleRow } from "./app-frame.tsx";
import { addressedMessage, type CodingRoute, codingRoute } from "./app-route.ts";
import { Areas, type StoredArea, TRANSCRIPT } from "./area-grid.ts";
import { useAreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import { SessionPinCommands } from "./commands.tsx";
import { type SessionFrameProps, SessionHere } from "./contract.web.ts";
import { SidePanelCommand } from "./pane-commands.tsx";
import { SessionTitle } from "./screen-title.tsx";
import { SessionArea } from "./session-area.tsx";
import { SessionElevated } from "./session-elevated.tsx";
import { SessionHeader } from "./session-header.tsx";
import { type FrameParts, frameParts } from "./session-parts.ts";
import { sessionSettingsPart } from "./session-settings.tsx";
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
	const parts = useMemo(
		() => (entries === undefined ? undefined : frameParts([...entries, sessionSettingsPart])),
		[entries],
	);
	// The session's main conversation (its summary's `main`, read with the session's own hold: the transcript loads
	// until it answers) and its agent thing's refusal, told by `MainConversationOf` (which renders for the session's row
	// facts, so this frame doesn't): a switch of the session's tree moves the main
	// conversation, and the frame draws the new one.
	const [{ main, agent }, setTold] = useState<MainConversationTold>(NOT_TOLD);
	// The first main key fills in the loading frame. Once known, only a new main conversation restarts it.
	const [frame, setFrame] = useState({ main, key: main ?? "" });
	if (main !== undefined && main !== frame.main) setFrame({ main, key: frame.main === undefined ? frame.key : main });
	const area = usePageSlot(Areas, session);
	// Following the address writes the grid on mount. Until the slot itself knows Me that would replace the
	// person's tabs and splits with the fresh grid, even if another holder has seen Me already.
	const { remove, subscribe, ready } = slotOf(useHost(), Areas, session);
	const areaReady = useSyncExternalStore(subscribe, ready);
	const denied = held.kind === "unavailable";
	const message = route.value.kind === "message" ? route.value : undefined;
	// The page can keep this frame drawn while another address resolves. Only the matching destination owns a reveal.
	const addressed = addressedMessage(session, route.value, useRoute()) === undefined ? undefined : message;
	// Met archived or gone for the reader: its stored area goes (the record of a session never met again is bounded by
	// the slot store's eviction).
	useEffect(() => {
		if (denied) remove();
	}, [denied, remove]);
	// An exact link focuses the normal conversation tab without rewriting the address or making a tab per message.
	// Tab actions still use the real route's go/replace, so selecting another view leaves the exact message.
	const areaRoute = useMemo<ViewRoute<CodingRoute> | undefined>(() => {
		if (message === undefined || main === undefined || message.conversation === main) return route;
		const part = parts?.side.find((part) => part.part === SubagentPane.part);
		if (part === undefined) return undefined;
		return { ...route, value: { kind: "side", part: part.part }, inner: part.pieceOf(message.conversation) };
	}, [route, main, parts, message]);
	const placed = useContext(FramePlace) === "placed";
	const frameState = (content: ReactNode) => (placed ? content : <BelowTitleRow>{content}</BelowTitleRow>);
	const failure = held.kind === "failed" ? held.error : agent?.kind === "failed" ? agent.error : undefined;
	return (
		<>
			<MainConversationOf onTold={setTold} session={session} />
			{denied || agent?.kind === "unavailable" ? (
				frameState(<NotAvailable />)
			) : failure !== undefined ? (
				frameState(<ErrorLine text={failure} />)
			) : !areaReady ? (
				frameState(<WaitingForArea />)
			) : // Wait for the main key before a reveal, so the first frame uses the conversation's current role.
			parts === undefined || (message !== undefined && main === undefined) ? (
				frameState(<Skeleton data-coding-frame-loading="" />)
			) : areaRoute === undefined ? (
				frameState(<NotAvailable />)
			) : (
				<FrameBody
					area={area}
					key={frame.key}
					main={main}
					message={addressed}
					parts={parts}
					route={areaRoute}
					session={session}
				/>
			)}
		</>
	);
}

/** The slot waits through a failed Me for its first value. Show the failure until then, not a permanent skeleton. */
function WaitingForArea() {
	const me = useHeld(Me, {}, ["me"]);
	if (me.kind === "failed") return <ErrorLine text={me.error} />;
	if (me.kind === "unavailable") return <NotAvailable />;
	// The member itself can fail even on a live hold. Only its first value matters here, not who it names.
	if (me.kind === "ready") void me.held.data.me;
	return <Skeleton data-coding-frame-loading="" />;
}

/**
 * The frame of a session the reader may see, showing its main conversation (`main`, once the session's hold answers
 * it), with the registry's `parts` and the session's stored `area`.
 */
const FrameBody = memo(function FrameBody({
	session,
	parts,
	route,
	main,
	area,
	message,
}: {
	readonly session: SessionId;
	readonly parts: FrameParts;
	readonly route: ViewRoute<CodingRoute>;
	readonly main: ConversationKey | undefined;
	readonly area: StoredArea;
	readonly message: Extract<CodingRoute, { kind: "message" }> | undefined;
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
			things.kind === "loading" || (things.kind === "ready" && things.rows.length === 0) ? undefined : (
				<SessionThings session={session} things={things} />
			),
		[things, session],
	);
	const { onShown, error: markError } = useMarkRead(session);
	const composer = useRef<SessionComposerHandle>(null);
	// The session as the things plugin's commands on a target take it (Copy link, Share…).
	const target = useMemo<Target>(() => ({ kind: "workspace", workspace: session }), [session]);
	const revealEntry = message?.conversation === main ? message?.entry : undefined;
	const subagentReveal = message?.conversation !== main ? message : undefined;
	// The same reference the transcript and the composer hold (`useHeld`), reading nothing: Send gives the composer, so
	// the Quote.
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	// The composer mounts once the feed's Send is known, a round trip later: what it reads first is asked for now.
	const preHold = usePreHold();
	useEffect(() => {
		if (main !== undefined) preHoldSessionComposer(preHold, session, main);
	}, [preHold, session, main]);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	// The dock's line waits for the conversation as the transcript and the composer do: no chips over a loading frame.
	const loading = main === undefined || feed.kind === "loading";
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
						{/* Keep the subagents' summary and Share above the composer, even for readers without Send. */}
						{loading ? null : (
							<div className={styles.dockLine}>
								<div className={styles.dockStart}>
									<SubagentsBar session={session} />
								</div>
								<SessionElevated session={session} />
								<SessionHere session={session} />
							</div>
						)}
						{/* Keyed by its conversation: what one composer showed (a pick, a refusal) never shows in another's. */}
						{writes && main !== undefined ? (
							<SessionComposer conversation={main} key={main} ref={composer} session={session} />
						) : null}
					</TranscriptDock>
				</div>
			</AttachDrop>
		),
		[main, writes, loading, pickModel, quote, onShown, markError, revealEntry, session],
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
					<SubagentAddress value={subagentReveal ?? null}>
						<SessionArea
							conversation={main}
							entries={parts.side}
							extendIntoTitleBar={placed ? undefined : true}
							menu={parts.menu}
							moves={moves}
							session={session}
							things={things}
							transcript={conversation}
						/>
					</SubagentAddress>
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
});
