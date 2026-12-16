// The tour's chat: the onboarding session's main conversation, embedded in the tour while it talks to the session. The
// transcript fills the room, the composer at the bottom, as in a session's own view; the step's card stands right
// above the composer, in the conversation's column, so its controls stay in sight next to where the person types. The tour holds the composer's handle: a step's suggestion goes into the
// message box through it (`insert`, as a person's insert), and the person sends it.

import { sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import {
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/p4/v1/web/transcript";
import type { ReactNode, RefObject } from "react";
import styles from "./tour.module.css";

/** The session's conversation, `children` (the step's card) above its composer, the composer's handle in `composer`. */
export function TourChat({
	session,
	composer,
	children,
}: {
	readonly session: WorkspaceId;
	readonly composer: RefObject<SessionComposerHandle | null>;
	readonly children: ReactNode;
}) {
	const id = sessionOf(session);
	const held = useMainConversation(id);
	const main = held.kind === "ready" ? held.main : undefined;
	// Answers read here are read: the coding app shows none of them as new.
	const { onShown } = useMarkRead(id);
	return (
		<div className={styles.chat} data-onboarding-tour-chat="">
			<div className={styles.conversation}>
				<Transcript conversation={main} onShown={onShown} session={id} />
				<TranscriptDock>
					{children}
					{main === undefined ? null : (
						<SessionComposer conversation={main} key={main} ref={composer} session={id} />
					)}
				</TranscriptDock>
			</div>
		</div>
	);
}
