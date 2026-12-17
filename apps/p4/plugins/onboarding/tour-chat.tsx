// The session embedded in the card on a talking step (`TourChat`), as the reference embeds it: the session's own view
// composed from its parts (its main conversation's transcript, the composer in its dock), filling its place. Each
// step's prompt (`promptOf`) replaces the composer's draft as the step opens; the person sends it. Showing it marks the
// answers read and counts the reader in the session's presence, as the session's own view does.

import { Notice } from "@earendil-works/elanor-react";
import { sessionOf } from "@earendil-works/p4/v1";
import { AgentConversation, SessionPresence } from "@earendil-works/p4/v1/sessions";
import { ErrorLine, NotAvailable, useHeld } from "@earendil-works/p4/v1/web";
import { useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useRef } from "react";
import type { TextKey } from "./step-copy.ts";
import type { ChatProps } from "./step-props.ts";
import type { TourStep } from "./steps.ts";
import styles from "./tour-chat.module.css";
import type { TourFacts } from "./tour-facts.ts";

/** A hold reading no member. */
const NO_READ = [] as const;

/** The session embedded in the card (see the file's head). */
export function TourChat({ session, prompt }: ChatProps) {
	const id = sessionOf(session);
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
	// The step's prompt replaces the draft as the composer's handle arrives (it comes once the composer's own holds are
	// ready, after this view's commit), and again when the prompt changes: a new callback, which React calls anew.
	const attach = useCallback(
		(handle: SessionComposerHandle | null) => {
			composer.current = handle;
			if (handle !== null && prompt !== undefined) handle.fill(prompt);
		},
		[prompt],
	);
	return (
		<AttachDrop to={composer}>
			<div className={styles.chat} data-tour-chat={session}>
				{error === undefined ? null : (
					<Notice.Root data-notice="warning" semantic="warning">
						<Notice.Icon />
						<Notice.Title>{error}</Notice.Title>
					</Notice.Root>
				)}
				{mainHold.kind === "failed" ? <ErrorLine text={mainHold.error} /> : null}
				{mainHold.kind === "unavailable" ? <NotAvailable /> : null}
				<Transcript
					conversation={main}
					onPickModel={writes ? () => composer.current?.pickModel() : undefined}
					onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
					onShown={onShown}
					session={id}
				/>
				<TranscriptDock>
					{/* Keyed by its conversation: what one composer showed never shows in another's. */}
					{writes && main !== undefined ? (
						<SessionComposer conversation={main} key={main} ref={attach} session={id} />
					) : null}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
}

/**
 * The prompt step `step` puts in the composer, as the reference's: the tools question on `ask`, asked again once the
 * coding tools are disabled, the widget on `make`, the agent asked about itself once the project has its instructions,
 * the plugin on `plugins`; none elsewhere (the draft is left as it is).
 */
export function promptOf(step: TourStep, facts: TourFacts): TextKey | undefined {
	switch (step) {
		case "ask":
			return "askTools";
		case "disable":
			return facts.toolsDisabled === true ? "askAgain" : undefined;
		case "make":
			return "askWidget";
		case "instructions":
			return facts.instructions === true ? "askAbout" : undefined;
		case "plugins":
			return "askPlugin";
		default:
			return undefined;
	}
}
