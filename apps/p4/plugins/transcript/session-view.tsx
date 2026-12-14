// The session's own view (`pi.transcript.session`, target §21): the main conversation's transcript above its composer,
// no header. It opens where no app draws the session (`?view=pi.transcript.session`, a hosted view, a session outside
// Coding); inside the coding app the app draws its own frame from the same parts and the plugins'
// `SessionParts`, which this view doesn't show (no header items, no area: `useSessionSide()` is `undefined` here).
// A reader who may write (Send) gets the composer and quotes an answer into it; one who may not gets neither, whichever
// composer `Components` has (as the coding app's frame). What shows a session marks it read, never the transcript: the
// view writes the reader's `ReadAt` with the newest answer the main conversation's transcript reports shown
// (`onShown`), as target §20's frame does. Its piece names a subagent's conversation shown in place of the main one
// (`~c/<conversation>`, target §9 "Subagents"): the subagents' bar (`SubagentsBar`) sits above the main conversation's
// composer; above a subagent's transcript, the view's one header line: its breadcrumb (`SubagentTitle`) and where it
// works (`SessionLocation` for its conversation); the view's conversation opener (`OpenConversationProvider`) pushes a
// subagent's piece and goes back to the main conversation. The whole view is a drop zone for files, which go to its
// composer (`AttachDrop`).

import { Notice } from "@earendil-works/elanor-react";
import { checkValue, type EpochMs, MyMarks, type SessionId, sessionOf } from "@earendil-works/p4/v1";
import { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	type RouteShape,
	useAction,
	useHeld,
	type ViewRoute,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { SessionLocation, useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import { SubagentsBar, SubagentTitle } from "@earendil-works/p4/v1/web/subagents";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	AttachDrop,
	type OpenConversation,
	OpenConversationProvider,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
} from "./contract.web.ts";
import { markRead } from "./mark-read.ts";
import styles from "./session-view.module.css";

/** A hold reading no member. */
const NO_READ = [] as const;

/**
 * A session's own view: its main conversation and the composer. Its host keys it by the session, so what it keeps for
 * one (the newest answer reported, a write's refusal) never shows for another.
 */
export function SessionScreen({ workspace, route }: WorkspaceViewProps<readonly [], ConversationKey | undefined>) {
	// The view of the session workspace kind: its workspace is a session.
	const session = sessionOf(workspace);
	const composer = useRef<SessionComposerHandle>(null);
	// The session's main conversation (A's `main`; the transcript loads until A answers it): a switch of the session's
	// tree moves it, and the view draws the new one.
	const mainHold = useMainConversation(session);
	const main = mainHold.kind === "ready" ? mainHold.main : undefined;
	// The conversation shown: the subagent's the piece names, else the main one.
	const shown = route.value ?? main;
	const subagent = shown !== undefined && shown !== main;
	// The same object the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const feed = useHeld(AgentConversation, shown === undefined ? undefined : { session, conversation: shown }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const { onShown, error } = useMarkRead(session);
	const open = useConversationOpener(route, main);
	return (
		<OpenConversationProvider value={open}>
			<AttachDrop to={composer}>
				<div className={styles.view} data-transcript-session={session}>
					{error === undefined ? null : (
						<Notice.Root data-notice="warning" semantic="warning">
							<Notice.Icon />
							<Notice.Title>{error}</Notice.Title>
						</Notice.Root>
					)}
					{/* The session's agent thing refused or failed: no main conversation to show, said so. */}
					{route.value === undefined && mainHold.kind === "failed" ? <ErrorLine text={mainHold.error} /> : null}
					{route.value === undefined && mainHold.kind === "unavailable" ? <NotAvailable /> : null}
					{subagent ? (
						<div className={styles.subagent} data-transcript-subagent={shown}>
							<SubagentTitle conversation={shown} session={session} />
							<SessionLocation conversation={shown} session={session} />
						</div>
					) : null}
					<Transcript
						conversation={shown}
						session={session}
						// The session's read mark follows its main conversation's answers, never a subagent's.
						onShown={subagent ? undefined : onShown}
						onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
						onPickModel={writes ? () => composer.current?.pickModel() : undefined}
					/>
					{main !== undefined && !subagent ? <SubagentsBar session={session} /> : null}
					{/* Whichever composer `Components` has, only for a reader who may write: a swapped one gates nothing itself.
				Keyed by its conversation: what one composer showed (a pick, a refusal) never shows in another's. */}
					{writes && shown !== undefined ? (
						<SessionComposer conversation={shown} key={shown} ref={composer} session={session} />
					) : null}
				</div>
			</AttachDrop>
		</OpenConversationProvider>
	);
}

/** The piece's segment before a subagent's conversation. */
const CONVERSATION_SEGMENT = "~c";

/** The view's piece: none for the main conversation, `~c/<conversation>` for a subagent's. */
export const sessionRoute: RouteShape<ConversationKey | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		const [first, key, ...inner] = segments;
		// A conversation's key, checked: the address is a trust boundary.
		if (first !== CONVERSATION_SEGMENT || key === undefined || checkValue(ConversationKey, key) !== undefined)
			return undefined;
		return { value: key as ConversationKey, inner };
	},
	format: (value) => (value === undefined ? [] : [CONVERSATION_SEGMENT, value]),
};

/**
 * The view's conversation opener (see the file's head): a subagent's is a step to its piece, the main conversation's
 * a step back (`replace`, which the history owner turns into a Back when the entry below is the main one's).
 */
function useConversationOpener(
	route: ViewRoute<ConversationKey | undefined>,
	main: ConversationKey | undefined,
): OpenConversation {
	// Read when a conversation opens; written after each commit (a render React drops never reaches it).
	const latest = useRef({ route, main });
	useLayoutEffect(() => {
		latest.current = { route, main };
	});
	return useMemo<OpenConversation>(
		() => (conversation) => {
			const { route: now, main: mainNow } = latest.current;
			if (conversation === mainNow) {
				if (now.value !== undefined) now.replace(undefined);
			} else if (conversation !== now.value) now.go(conversation);
		},
		[],
	);
}

/**
 * The reader's read mark on `session` from what the transcript shows: the newest answer reported (`onShown`) is
 * written (`markRead`) once the reader's `MyMarks` is held (a report before then is kept, not lost); a refusal other
 * than for being lower is the view's `error`.
 */
function useMarkRead(session: SessionId): {
	readonly onShown: (answeredAt: EpochMs) => void;
	readonly error: string | undefined;
} {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	const { overlap, error } = useAction(marks);
	// The newest answer reported, with the session it was reported for (the view may show another one since).
	const [shown, setShown] = useState<{ readonly session: SessionId; readonly answeredAt: EpochMs }>();
	const onShown = useCallback(
		(answeredAt: EpochMs) =>
			setShown((before) =>
				before?.session === session && before.answeredAt >= answeredAt ? before : { session, answeredAt },
			),
		[session],
	);
	// A new report, or the marks' arrival, writes; a write again of the same value changes nothing (the mark only rises).
	useEffect(() => {
		if (marks === undefined || shown?.session !== session) return;
		void overlap((ctx) => markRead(marks.plain, session, shown.answeredAt, ctx));
	}, [marks, shown, session, overlap]);
	return { onShown, error };
}
