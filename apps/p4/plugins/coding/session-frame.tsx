// The session frame (target §20): the main area for a session inside the coding app, bound to one of its conversations
// (the main one, or a subagent's after `~c/<conversation>`, target §9 "Subagents"): its header (the session's name and
// status mark, or for a subagent "‹ session › subagent" (`SubagentTitle`, ‹ back to the main one); the conversation's
// location; settings button, the header items of `SessionParts`, a toggle per side entry a toggle opens: pressed while
// the entry is open in the area; Things · N, which on a phone ends the area's strip instead), then the conversation's
// area (`session-area.tsx`): its transcript and composer (the `Transcript` and `SessionComposer` tokens: a plugin swaps
// either through `Components`; the composer's pickers set its model), a drop zone for files together (`AttachDrop`:
// files dropped anywhere on them go to the composer), beside every view opened in that area (a side entry of
// `SessionParts`, a thing), whose opener it provides to what it shows (`useSessionSide`). Header items and side entries
// get the conversation, so they act on it (Files at its folder). Each conversation's area is stored on its own per
// person, device and session (the stored page slot `Areas`, `area-grid.ts`): going to a subagent and back shows each
// one's layout again; a session met archived or gone for the reader drops the shown one's. A reader who may write
// (Send) gets the composer, quotes an answer into it (`onQuote` to the composer's handle) and opens its model picker
// from a run that ended for want of a model (`onPickModel`); one who may not gets none of them, whichever composer
// `Components` has. The subagents' bar (`SubagentsBar`) sits above the main conversation's composer; the frame's
// conversation opener (`OpenConversationProvider`) goes to a subagent's view and back through the area's moves. Only
// the main conversation's answers mark the session read (the transcript's `useMarkRead`; a refusal shows above the
// transcript). Archived or gone for the reader, it is "Not available" in place, the address kept. Placed by another app
// (`SessionFrame`, `contract.web.ts`: `PlacedSessionFrame`), the frame keeps its focused view and conversation in its
// own state, never the address (no history step: Back is the placing app's), and its settings button opens the
// session's Settings face where moves go (`useLinks().open`). The header goes to the window's title bar, a placed
// frame's to the frame's own top (`MainHeader`, `HeaderPlace`).

import { Notice, Skeleton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	slotOf,
	useHeld,
	useHost,
	useHostedRoute,
	useLinks,
	usePageSlot,
	useRegistry,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import { SubagentsBar } from "@earendil-works/p4/v1/web/subagents";
import {
	AttachDrop,
	type OpenConversation,
	OpenConversationProvider,
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	SessionParts,
	SessionSideProvider,
	Transcript,
	useMarkRead,
} from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type CodingRoute, codingRoute } from "./app-route.ts";
import { Areas, areaPart, type StoredArea } from "./area-grid.ts";
import { useAreaMoves } from "./area-moves.ts";
import styles from "./coding.module.css";
import type { SessionFrameProps } from "./contract.web.ts";
import { HeaderPlace } from "./main-header.tsx";
import { SessionArea } from "./session-area.tsx";
import { SessionHeader } from "./session-header.tsx";
import { type FrameParts, frameParts } from "./session-parts.ts";
import { SessionThings, useSessionThings } from "./session-things.tsx";
import { OpenSettings } from "./settings-route.tsx";

/** Session `session`'s frame placed by another app: `SessionFrame`'s implementation (see the file's head). */
export function PlacedSessionFrame({ session }: SessionFrameProps) {
	// Keyed by its session: another session starts at its main conversation's transcript.
	return <Placed key={session} session={session} />;
}

/** The frame over a route of its own: its moves change only its piece, which no address holds. */
function Placed({ session }: SessionFrameProps) {
	const [piece, setPiece] = useState<readonly string[]>([]);
	const route = useHostedRoute(codingRoute, piece, setPiece);
	const links = useLinks();
	// The settings button opens the session's Settings face where moves go (the placing app's Settings piece, else the
	// base's face): it never shows in the frame, so there is nothing to close.
	const settings = useCallback(
		() => links.open({ kind: "workspace", workspace: session }, SETTINGS_FACE),
		[links, session],
	);
	return (
		<OpenSettings.Provider value={settings}>
			<HeaderPlace.Provider value="frame">
				<div className={styles.placed}>
					<RoutedSessionFrame route={route} session={session} />
				</div>
			</HeaderPlace.Provider>
		</OpenSettings.Provider>
	);
}

const SETTINGS_FACE = { kind: "settings" } as const;

/**
 * The frame holds the session's workspace for its states alone (denied, failed, ready): its header holds `info` and
 * its mark `activity`, so a fact changing (a message, a run starting or ending) renders the mark alone.
 */
const NO_READ = [] as const;

/** Session `session`'s frame over the app's `route` (the conversation it is bound to, its area's focused view). */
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
	// The conversation the view is bound to: a subagent's the address names (`null`: the main one, named or not).
	const named = conversationOf(route.value);
	const bound = named === main ? null : named;
	const part = areaPart(session, bound);
	const area = usePageSlot(Areas, part);
	const { remove } = slotOf(useHost(), Areas, part);
	const denied = held.kind === "unavailable";
	// Met archived or gone for the reader: its stored area goes (the record of a session never met again, and a
	// subagent's area not shown then, are bounded by the slot store's eviction).
	useEffect(() => {
		if (denied) remove();
	}, [denied, remove]);
	if (denied) return <NotAvailable />;
	if (held.kind === "failed") return <ErrorLine text={held.error} />;
	// The session's agent thing refused or failed: no conversation to show, said so instead of loading for good.
	if (mainHold.kind === "unavailable") return <NotAvailable />;
	if (mainHold.kind === "failed") return <ErrorLine text={mainHold.error} />;
	if (parts === undefined) return <Skeleton data-coding-frame-loading="" />;
	return (
		<FrameBody
			area={area}
			bound={bound}
			// Each conversation's view starts over: its own area, header and composer.
			key={bound ?? ""}
			main={main}
			parts={parts}
			route={route}
			session={session}
		/>
	);
}

/** The conversation the app's route binds the session view to: a subagent's, else `null` (the main one). */
function conversationOf(route: CodingRoute): ConversationKey | null {
	switch (route.kind) {
		case "conversation":
		case "side":
		case "thing":
			return route.conversation;
		default:
			return null;
	}
}

/**
 * The frame of a session the reader may see, bound to conversation `bound` (`null`: the main one, `main` once A
 * answers it), with the registry's `parts` there and that conversation's stored `area`.
 */
function FrameBody({
	session,
	parts,
	route,
	bound,
	main,
	area,
}: {
	readonly session: SessionId;
	readonly parts: FrameParts;
	readonly route: ViewRoute<CodingRoute>;
	readonly bound: ConversationKey | null;
	readonly main: ConversationKey | undefined;
	readonly area: StoredArea;
}) {
	const moves = useAreaMoves(route, bound, parts.side, area);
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
	// The conversation shown: the subagent's the view is bound to, else the main one.
	const shown = bound ?? main;
	const subagent = bound !== null;
	// The same reference the transcript and the composer hold (`useHeld`), reading nothing: Send gives the composer, so
	// the Quote.
	const feed = useHeld(AgentConversation, shown === undefined ? undefined : { session, conversation: shown }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const { act } = moves;
	const open = useCallback<OpenConversation>(
		(conversation) => act.conversation(conversation === main ? null : conversation),
		[act, main],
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
						<Notice.Root data-notice="warning" semantic="warning">
							<Notice.Icon />
							<Notice.Title>{markError}</Notice.Title>
						</Notice.Root>
					)}
					<Transcript
						conversation={shown}
						onPickModel={writes ? pickModel : undefined}
						onQuote={writes ? quote : undefined}
						// The session's read mark follows its main conversation's answers, never a subagent's.
						onShown={subagent ? undefined : onShown}
						session={session}
					/>
					{main !== undefined && !subagent ? <SubagentsBar session={session} /> : null}
					{/* Keyed by its conversation: what one composer showed (a pick, a refusal) never shows in another's. */}
					{writes && shown !== undefined ? (
						<SessionComposer conversation={shown} key={shown} ref={composer} session={session} />
					) : null}
				</div>
			</AttachDrop>
		),
		[main, shown, subagent, writes, pickModel, quote, onShown, markError, session],
	);
	return (
		<OpenConversationProvider value={open}>
			<SessionSideProvider value={moves.side}>
				<div className={styles.frame} data-coding-session={session}>
					<SessionHeader
						conversation={shown}
						items={parts.header}
						onToggle={moves.act.toggle}
						open={moves.openParts}
						session={session}
						side={parts.toggles}
						subagent={subagent}
						things={moves.narrow ? undefined : thingsButton}
					/>
					<SessionArea
						conversation={shown}
						entries={parts.side}
						moves={moves}
						session={session}
						stripEnd={thingsButton}
						transcript={conversation}
					/>
				</div>
			</SessionSideProvider>
		</OpenConversationProvider>
	);
}
