// The session frame (ERNDL-1278, target §20): the main area for a session inside the coding app: its header (name,
// status mark, gear, the contributed header items), then the transcript and the composer the coding app's registry
// picks (`frameParts`; the composer's pickers set the model), the transcript's `onShown` marking the session read. A
// reader who may write (Send) gets the composer and quotes an answer into it (`onQuote` to the composer's handle); one
// who may not gets neither, whatever composer the registry picked. Archived or gone for the reader, it is "Not
// available" in place, the address kept.

import { Skeleton } from "@earendil-works/elanor-react";
import { AgentConversation, MAIN_CONVERSATION, type SessionId, withTicks } from "@earendil-works/p4/v1";
import {
	type ComposerHandle,
	useHeld,
	useLive,
	useMessages,
	useRegistry,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useRef } from "react";
import styles from "./coding.module.css";
import { CodingSessionParts } from "./contract.web.ts";
import { Empty } from "./empty.tsx";
import { useMarkRead } from "./mark-read.ts";
import { messages } from "./messages.ts";
import { SessionHeader } from "./session-header.tsx";
import { frameParts } from "./session-parts.ts";

/** Session `session`'s frame. */
export function SessionFrame({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session);
	const entries = useRegistry(CodingSessionParts);
	const onShown = useMarkRead(session);
	const composer = useRef<ComposerHandle>(null);
	// The same reference the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const feed = useLive(useHeld(AgentConversation, { session, conversation: MAIN_CONVERSATION }));
	const writes = withTicks(feed, "send") !== undefined;
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	if (entries === undefined) return <Skeleton data-coding-frame-loading="" />;
	const { Transcript, Composer, header } = frameParts(entries);
	return (
		<div className={styles.frame} data-coding-session={session}>
			<SessionHeader items={header} session={session} workspace={held} />
			<Transcript
				conversation={MAIN_CONVERSATION}
				onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
				onShown={onShown}
				session={session}
			/>
			{writes ? <Composer conversation={MAIN_CONVERSATION} ref={composer} session={session} /> : null}
		</div>
	);
}
