// The session's own view (`transcript.session`, target §21): the main conversation's transcript above its composer, no
// header. It opens where no app draws the session (`?view=transcript.session`, a Super Admin tab, a session outside
// Coding); inside the coding app the app draws its own frame from the same parts. A reader who may write (Send) quotes
// an answer into the composer; one who may not gets no Quote. The read mark from what it shows (`onShown` writing the
// reader's `ReadAt`) comes with ERNDL-1276, which builds `ReadAt`.

import { MAIN_CONVERSATION, withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLive, type WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import { useRef } from "react";
import { TranscriptFeed } from "./contract.ts";
import { type ComposerHandle, SessionComposer, Transcript } from "./contract.web.ts";
import styles from "./session-view.module.css";

/** A session's own view: its main conversation and the composer. */
export function SessionView({ workspace }: WorkspaceViewProps) {
	const composer = useRef<ComposerHandle>(null);
	// The same reference the transcript and the composer hold (`useHeld`): Send gives the composer, so the Quote.
	const live = useLive(useHeld(TranscriptFeed, { session: workspace, conversation: MAIN_CONVERSATION }));
	const writes = withTicks(live, "send") !== undefined;
	return (
		<div className={styles.view} data-transcript-session={workspace}>
			<Transcript
				session={workspace}
				conversation={MAIN_CONVERSATION}
				onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
			/>
			<SessionComposer session={workspace} conversation={MAIN_CONVERSATION} ref={composer} />
		</div>
	);
}
