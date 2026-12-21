// The session on a talking step (`TourChat`), as the reference embeds it: the session's own view composed from its parts
// (its main conversation's transcript, the composer in its dock), filling its place. The tour talks in it: the step's
// card with Back and Next above the composer, the tour's alone, never in the session, and its Share on a line of its
// own above the composer, at its end, where the coding app's session shows who is here. On the make step an intro
// stands in the transcript's place, the composer under it, both centred; once the agent was asked anything, the
// transcript shows under the intro too, in a short box of its own that scrolls. Showing it marks the answers read and counts the reader in the session's presence, as the
// session's own view does. The tour is the session's area (`SessionSideProvider`): a thing a card opens (the agent's
// `open` card, its name and Open) shows in the tour's right column (`onOpen`); entries (a file, a terminal) open nowhere.

import { Notice } from "@earendil-works/elanor-react";
import { sessionOf, type ThingId } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, NotAvailable, type SidePartToken, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	type SessionSide,
	SessionSideProvider,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useId, useMemo, useRef } from "react";
import type { ChatProps } from "./step-props.ts";
import styles from "./tour-chat.module.css";

/** A hold reading no member. */
const NO_READ = [] as const;

/**
 * What the session on a talking step takes besides `ChatProps`: the intro (`null`: the transcript shows), the card, and
 * where a thing it opens goes (the tour's right column).
 */
type TourChatProps = ChatProps & {
	readonly intro: ReactNode;
	readonly children: ReactNode;
	readonly onOpen: (thing: ThingId) => void;
	/** The tour's Share, above the composer at its end. */
	readonly share: ReactNode;
	/** Whether the agent was asked anything: the intro shows the transcript under it. */
	readonly asked: boolean;
};

/** The session on a talking step, the step's card in it (see the file's head). */
export function TourChat({ session, intro, children, onOpen, share, asked }: TourChatProps) {
	const id = sessionOf(session);
	const area = useId();
	const side = useMemo<SessionSide>(
		() => ({
			area,
			// The overloads' two forms: a thing's id (a text), or an entry's token, which the tour has no pane for.
			open: (target: SidePartToken<unknown> | ThingId) => {
				if (typeof target === "string") onOpen(target);
			},
		}),
		[area, onOpen],
	);
	const composer = useRef<SessionComposerHandle>(null);
	const mainHold = useMainConversation(id);
	const main = mainHold.kind === "ready" ? mainHold.main : undefined;
	// The object the composer holds too: the composer shows only for a reader who may send.
	const feed = useHeld(
		AgentConversation,
		main === undefined ? undefined : { session: id, conversation: main },
		NO_READ,
	);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const { onShown, error } = useMarkRead(id);
	useHeld(SessionPresence, { session: id }, NO_READ);
	const transcript = (
		<Transcript
			conversation={main}
			onPickModel={writes ? () => composer.current?.pickModel() : undefined}
			onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
			onShown={onShown}
			session={id}
		/>
	);
	return (
		<SessionSideProvider value={side}>
			<AttachDrop to={composer}>
				<div className={styles.chat} data-asking={intro === null ? undefined : ""} data-tour-chat={session}>
					{error === undefined ? null : (
						<Notice.Root data-notice="warning" semantic="warning">
							<Notice.Icon />
							<Notice.Title>{error}</Notice.Title>
						</Notice.Root>
					)}
					{mainHold.kind === "failed" ? <ErrorLine text={mainHold.error} /> : null}
					{mainHold.kind === "unavailable" ? <NotAvailable /> : null}
					{intro === null ? (
						transcript
					) : (
						<>
							<header className={styles.intro} data-tour-intro="">
								{intro}
							</header>
							{asked ? (
								<div className={styles.recent} data-tour-recent="">
									{transcript}
								</div>
							) : null}
						</>
					)}
					<TranscriptDock>
						{/* None on the make and anywhere steps: the composer alone. */}
						{children === null ? null : (
							<section className={styles.step} data-tour-talk="">
								{children}
							</section>
						)}
						{/* Share comes with the composer, never before it: the composer arriving under it would move it (up, the
						    intro and composer being centred) after its tip was placed, and the tip doesn't follow. Keyed by its
						    conversation: what one composer showed never shows in another's. */}
						{writes && main !== undefined ? (
							<>
								<div className={styles.dockLine}>{share}</div>
								<SessionComposer conversation={main} key={main} ref={composer} session={id} />
							</>
						) : null}
					</TranscriptDock>
				</div>
			</AttachDrop>
		</SessionSideProvider>
	);
}
