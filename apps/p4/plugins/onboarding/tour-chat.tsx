// The session on a talking step (`TourChat`), as the reference embeds it: the session's own view composed from its parts
// (its main conversation's transcript, the composer in its dock), filling its place. The tour talks in it: the step's
// card with Back and Next above the composer, the tour's alone, never in the session. Until the person asks the agent
// anything on the make step, an intro stands in the transcript's place, the composer under it, both centred. Each step's prompt (`promptOf`) replaces the composer's draft as the step opens;
// the person sends it. Showing it marks the answers read and counts the reader in the session's presence, as the
// session's own view does. The tour is the session's area (`SessionSideProvider`): a thing a card opens (the agent's
// `open` card, its name and Open) shows in the tour's right column (`onOpen`); entries (a file, a terminal) open nowhere.

import { Notice } from "@earendil-works/elanor-react";
import { sessionOf, type ThingId } from "@earendil-works/p4/v1";
import { AgentConversation, SessionPresence } from "@earendil-works/p4/v1/sessions";
import { ErrorLine, NotAvailable, type SidePartToken, useHeld } from "@earendil-works/p4/v1/web";
import { useMainConversation } from "@earendil-works/p4/v1/web/sessions";
import {
	AttachDrop,
	SessionComposer,
	type SessionComposerHandle,
	type SessionSide,
	SessionSideProvider,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/p4/v1/web/transcript";
import { type ReactNode, useCallback, useId, useMemo, useRef } from "react";
import type { TextKey } from "./step-copy.ts";
import type { ChatProps } from "./step-props.ts";
import type { TourStep } from "./steps.ts";
import styles from "./tour-chat.module.css";
import type { TourFacts } from "./tour-facts.ts";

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
};

/** The session on a talking step, the step's card in it (see the file's head). */
export function TourChat({ session, prompt, intro, children, onOpen }: TourChatProps) {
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
						<Transcript
							conversation={main}
							onPickModel={writes ? () => composer.current?.pickModel() : undefined}
							onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
							onShown={onShown}
							session={id}
						/>
					) : (
						<header className={styles.intro} data-tour-intro="">
							{intro}
						</header>
					)}
					<TranscriptDock>
						{/* None on the make step until its widget is there: the composer alone, holding the ask. */}
						{children === null ? null : (
							<section className={styles.step} data-tour-talk="">
								{children}
							</section>
						)}
						{/* Keyed by its conversation: what one composer showed never shows in another's. */}
						{writes && main !== undefined ? (
							<SessionComposer conversation={main} key={main} ref={attach} session={id} />
						) : null}
					</TranscriptDock>
				</div>
			</AttachDrop>
		</SessionSideProvider>
	);
}

/**
 * The prompt step `step` puts in the composer: the bubble wrap to ask for on `make` until its widget is there, the agent
 * asked about itself once the project has its instructions, the plugin on `plugins`; none elsewhere (the draft is left
 * as it is).
 */
export function promptOf(step: TourStep, facts: TourFacts): TextKey | undefined {
	switch (step) {
		case "make":
			return facts.widgetThing === undefined ? "craftPrompt" : undefined;
		case "instructions":
			return facts.instructions === true ? "askAbout" : undefined;
		case "plugins":
			return "askPlugin";
		default:
			return undefined;
	}
}
