// The session's own view (`transcript.session`, target §21): the main conversation's transcript above its composer, no
// header. It opens where no app draws the session (`?view=transcript.session`, a Super Admin tab, a session outside
// Coding); inside the coding app the app draws its own frame from the same parts. The read mark from what it shows
// (`onShown` writing the reader's `ReadAt`) comes with ERNDL-1276, which builds `ReadAt`.

import { MAIN_CONVERSATION } from "@earendil-works/p4/v1";
import type { WorkspaceViewProps } from "@earendil-works/p4/v1/web";
import { SessionComposer, Transcript } from "./contract.web.ts";
import styles from "./session-view.module.css";

/** A session's own view: its main conversation and the composer. */
export function SessionView({ workspace }: WorkspaceViewProps) {
	return (
		<div className={styles.view} data-transcript-session={workspace}>
			<Transcript session={workspace} conversation={MAIN_CONVERSATION} />
			<SessionComposer session={workspace} conversation={MAIN_CONVERSATION} />
		</div>
	);
}
