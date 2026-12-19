// The session's own view (`pi.transcript.session`, target §21): the main conversation's transcript and composer.
// It opens where no app draws the session; the coding app draws its own frame from the same parts, with the plugins'
// `SessionParts` (a subagent's tab among them), which this view doesn't show: it opens no subagent. What shows a session
// marks it read, never the transcript: the view writes the reader's `ReadAt` with the newest answer its transcript
// reports shown, as target §20's frame does. Showing it holds the session's presence (`SessionPresence`): the reader is
// here.

import { Notice } from "@earendil-works/elanor-react";
import { sessionOf } from "@earendil-works/p4/v1";
import { AgentConversation, SessionPresence } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	type RouteShape,
	useHeld,
	usePreHold,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import {
	MainConversationOf,
	type MainConversationTold,
	NOT_TOLD,
	SessionPlaceCommands,
} from "@earendil-works/p4/v1/web/sessions";
import { useEffect, useRef, useState } from "react";
import { preHoldSessionComposer } from "./composer-ahead.ts";
import { AttachDrop, SessionComposer, type SessionComposerHandle, Transcript, TranscriptDock } from "./contract.web.ts";
import { useMarkRead } from "./mark-read.ts";
import styles from "./session-view.module.css";

/** A hold reading no member. */
const NO_READ = [] as const;

/**
 * A session's own view: its main conversation and the composer. Its host keys it by the session, so what it keeps for
 * one (the newest answer reported, a write's refusal) never shows for another.
 */
export function SessionScreen({ workspace }: WorkspaceViewProps<readonly [], undefined>) {
	// The view of the session workspace kind: its workspace is a session.
	const session = sessionOf(workspace);
	const composer = useRef<SessionComposerHandle>(null);
	// The session's main conversation (its summary's `main`: the transcript loads until the session's hold answers it)
	// and its agent thing's refusal, told by `MainConversationOf` (which renders for the session's row facts, so this view
	// doesn't): a switch of the session's tree moves it, and the view draws the new one.
	const [{ main, agent }, setTold] = useState<MainConversationTold>(NOT_TOLD);
	// The same object the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	// The composer mounts once the feed's Send is known, a round trip later: what it reads first is asked for now.
	const preHold = usePreHold();
	useEffect(() => {
		if (main !== undefined) preHoldSessionComposer(preHold, session, main);
	}, [preHold, session, main]);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const loading = agent === undefined && (main === undefined || feed.kind === "loading");
	const { onShown, error } = useMarkRead(session);
	// Showing the session is being here (target §9, "Who is here"): the reader counts in its presence while it shows.
	useHeld(SessionPresence, { session }, NO_READ);
	return (
		<AttachDrop to={composer}>
			<div className={styles.view} data-transcript-session={session}>
				{error === undefined ? null : (
					<Notice.Root className={styles.notice} data-notice="warning" semantic="warning">
						<Notice.Icon />
						<Notice.Title>{error}</Notice.Title>
					</Notice.Root>
				)}
				<MainConversationOf onTold={setTold} session={session} />
				{/* The session's agent thing refused or failed: no main conversation to show, said so. */}
				{agent?.kind === "failed" ? <ErrorLine text={agent.error} /> : null}
				{agent?.kind === "unavailable" ? <NotAvailable /> : null}
				<Transcript
					conversation={main}
					session={session}
					onShown={onShown}
					onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
					onPickModel={writes ? () => composer.current?.pickModel() : undefined}
				/>
				<TranscriptDock>
					{loading ? <div aria-hidden data-composer-placeholder="" inert /> : null}
					{/* Whichever composer `Components` has, only for a reader who may write: a swapped one gates nothing
					itself. Keyed by its conversation: what one composer showed (a pick, a refusal) never shows in another's. */}
					{writes && main !== undefined ? (
						<SessionComposer conversation={main} key={main} ref={composer} session={session} />
					) : null}
				</TranscriptDock>
				<SessionPlaceCommands session={session} />
			</div>
		</AttachDrop>
	);
}

/** The view's piece: none. An address of an older version naming a subagent's (`~c/<conversation>`) shows the session. */
export const sessionRoute: RouteShape<undefined> = {
	parse: () => ({ value: undefined, inner: [] }),
	format: () => [],
};
