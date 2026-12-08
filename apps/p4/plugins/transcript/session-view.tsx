// The session's own view (`p4.transcript.session`, target §21): the main conversation's transcript above its composer,
// no header. It opens where no app draws the session (`?view=p4.transcript.session`, a Super Admin tab, a session
// outside Coding); inside the coding app the app draws its own frame from the same parts and the plugins'
// `SessionParts`, which this view doesn't show (no header items, no side pane: `useSessionSide()` is `undefined` here).
// A reader who may write (Send) gets the composer and quotes an answer into it; one who may not gets neither, whichever
// composer `Components` has (as the coding app's frame). What shows a session marks it read, never the transcript: the
// view writes the reader's `ReadAt` with the newest answer the transcript reports shown (`onShown`), as target §20's
// frame does.

import { Notice } from "@earendil-works/elanor-react";
import {
	AgentConversation,
	type EpochMs,
	MAIN_CONVERSATION,
	MyMarks,
	type SessionId,
	sessionOf,
	withTicks,
} from "@earendil-works/p4/v1";
import { useAction, useHeld, useLive, type WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SessionComposer, type SessionComposerHandle, Transcript } from "./contract.web.ts";
import { markRead } from "./mark-read.ts";
import styles from "./session-view.module.css";

/**
 * A session's own view: its main conversation and the composer. The page keeps a view it showed when it shows another
 * workspace in it, so what the view holds for a session (the newest answer reported, a write's refusal) starts over
 * with the workspace (Astra, recheck of dd8ebf53b: a refusal answering the session left showed on the one gone to).
 */
export function SessionScreen(props: WorkspaceViewProps) {
	return <SessionContents key={props.workspace} {...props} />;
}

/** The view's contents for one session (see `SessionScreen`). */
function SessionContents({ workspace }: WorkspaceViewProps) {
	// The view of the session workspace kind: its workspace is a session.
	const session = sessionOf(workspace);
	const composer = useRef<SessionComposerHandle>(null);
	// The same reference the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const live = useLive(useHeld(AgentConversation, { session, conversation: MAIN_CONVERSATION }));
	const writes = withTicks(live, "send") !== undefined;
	const { onShown, error } = useMarkRead(session);
	return (
		<div className={styles.view} data-transcript-session={session}>
			{error === undefined ? null : (
				<Notice.Root data-notice="warning" semantic="warning">
					<Notice.Icon />
					<Notice.Title>{error}</Notice.Title>
				</Notice.Root>
			)}
			<Transcript
				session={session}
				conversation={MAIN_CONVERSATION}
				onShown={onShown}
				onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
				onPickModel={writes ? () => composer.current?.pickModel() : undefined}
			/>
			{/* Whichever composer `Components` has, only for a reader who may write: a swapped one gates nothing itself. */}
			{writes ? <SessionComposer session={session} conversation={MAIN_CONVERSATION} ref={composer} /> : null}
		</div>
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
	const marks = useHeld(MyMarks, {});
	const action = useAction();
	// The newest answer reported, with the session it was reported for (the view may show another one since).
	const [shown, setShown] = useState<{ readonly session: SessionId; readonly answeredAt: EpochMs }>();
	const onShown = useCallback(
		(answeredAt: EpochMs) =>
			setShown((before) =>
				before?.session === session && before.answeredAt >= answeredAt ? before : { session, answeredAt },
			),
		[session],
	);
	// `run` may be a new function each render (the error text's); read through a ref, so only a new report or the
	// marks' arrival writes.
	const run = useRef(action.run);
	useLayoutEffect(() => {
		run.current = action.run;
	});
	useEffect(() => {
		if (marks === undefined || shown?.session !== session) return;
		run.current((ctx) => markRead(marks, session, shown.answeredAt, ctx));
	}, [marks, shown, session]);
	return { onShown, error: action.error };
}
