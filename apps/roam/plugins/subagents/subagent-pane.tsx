// A subagent's tab in a session's area (`SubagentPane`, target §9 "Subagents"): its transcript and, for a reader who may
// write to it, its composer beside the conversation the area shows, so the person watches it work and writes to it
// without leaving where they are; a tab per subagent, named by its name (`SubagentTabName`, from its conversation's
// choice alone): the one way a subagent is viewed. Its read mark is none: only the main conversation's answers mark the
// session read.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { type RouteShape, useHeld, usePageSlot, useScreenId } from "@earendil-works/pi-roam/v1/web";
import {
	AttachDrop,
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	type SidePartProps,
	type SideTabNameProps,
	Transcript,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { SubagentAddress } from "./contract.web.ts";
import { SubagentReveal } from "./reveal-slot.ts";
import styles from "./subagents.module.css";

/** The tab's piece: the subagent's conversation, checked (the address is a trust boundary). */
export const subagentRoute: RouteShape<ConversationKey> = {
	parse: (segments) => {
		const [key, ...inner] = segments;
		if (key === undefined || checkValue(ConversationKey, key) !== undefined) return undefined;
		return { value: key as ConversationKey, inner };
	},
	format: (conversation) => [conversation],
};

/** A hold reading no member: the feed's Send alone. */
const NO_READ = [] as const;

/**
 * The tab: subagent `route.value`'s transcript over its composer (see the file's head). The composer, Quote and the
 * model pick only for a reader with Send: a swapped composer gates nothing itself, as in the session's views.
 */
export function SubagentPaneView({ session, route }: SidePartProps<ConversationKey>) {
	const conversation = route.value;
	// The same reference the transcript and the composer hold (`useHeld`), reading nothing: Send gives the composer.
	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const composer = useRef<SessionComposerHandle>(null);
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);
	const address = useContext(SubagentAddress);
	const [reveal] = usePageSlot(SubagentReveal, `${session}:${conversation}`);
	const screen = useScreenId();
	const legacy = address === undefined && reveal?.screen === screen ? reveal : undefined;
	const revealEntry = address?.conversation === conversation ? address.entry : legacy?.entry;
	// Keep the remount behavior for older hosts that signal a new visit by writing the slot again.
	const [mounted, setMounted] = useState(0);
	const [previous, setPrevious] = useState(legacy);
	if (legacy !== previous) {
		setPrevious(legacy);
		if (legacy !== undefined) setMounted(mounted + 1);
	}
	return (
		<AttachDrop to={composer}>
			<div className={styles.pane} data-subagents-pane={conversation}>
				<Transcript
					conversation={conversation}
					key={mounted}
					onPickModel={writes ? pickModel : undefined}
					onQuote={writes ? quote : undefined}
					revealEntry={revealEntry}
					revealPlacement="side"
					session={session}
				/>
				{writes ? (
					<TranscriptDock>
						{/* Keyed by its conversation: what one composer showed never shows in another's. */}
						<SessionComposer conversation={conversation} key={conversation} ref={composer} session={session} />
					</TranscriptDock>
				) : null}
			</div>
		</AttachDrop>
	);
}

/** What the tab's name reads of its conversation's choice: the subagent's name (an archived one's too). */
const NAME_READ = ["name"] as const;

/**
 * The tab's name: the subagent's, from its conversation's choice alone, so another conversation's activity renders it
 * not (none while it loads or names none: the entry's title stays).
 */
export function SubagentTabName({ session, value, onName }: SideTabNameProps<ConversationKey>) {
	const choice = useHeld(ConversationChoice, { session, conversation: value }, NAME_READ);
	const name = choice.kind === "ready" ? (choice.held.data.name ?? undefined) : undefined;
	useEffect(() => onName(name), [name, onName]);
	return null;
}
