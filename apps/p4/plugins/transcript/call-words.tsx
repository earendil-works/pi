// A call's words as a run's line and the steps view show them (Max's Ticker spec, "Label"): its kind's icon, then its
// verb in the selected weight, what it acts on (a command or a search in the code typeface, else words) and a quiet
// extra after a middle dot; a tool without words its name and its first short argument in the code typeface. The words
// are the tool card's (`callLabel`): the transcript knows no tool by name. And a failed call's word for how it failed.

import { InlineCode } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import {
	AutoAwesomeIcon,
	BuildIcon,
	ChatBubbleIcon,
	CodeIcon,
	DraftIcon,
	EditIcon,
	SearchIcon,
	SmartToyIcon,
	TerminalIcon,
	useMessages,
	useMessageText,
} from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { callLabel, shortArgument } from "./cards.ts";
import type { CallStatus, CardCall, Label, ToolCard } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rows/rows.module.css";

/** Each label kind's icon: a terminal for a command, a magnifier for a search, a page for a read, a pencil for an edit. */
const ICONS: Record<Label["kind"], ComponentType> = {
	command: TerminalIcon,
	search: SearchIcon,
	read: DraftIcon,
	edit: EditIcon,
	script: CodeIcon,
	agent: SmartToyIcon,
	file: DraftIcon,
	tool: BuildIcon,
};

/** The label kinds whose object is code (a command, a pattern): set in the code typeface. */
const CODE: ReadonlySet<Label["kind"]> = new Set(["command", "search"]);

/** `call`'s icon: its label's kind's, a wrench without a label. */
export function CallIcon({ card, call }: { readonly card: ToolCard | undefined; readonly call: CardCall }) {
	const Icon = ICONS[callLabel(card, call)?.kind ?? "tool"];
	return <Icon />;
}

/** A thought's icon: sparkles. */
export const ThoughtIcon = AutoAwesomeIcon;

/** `call`'s words without its icon: its card's label (`callLabel`), else its tool's name and first short argument. */
export function CallWords({ card, call }: { readonly card: ToolCard | undefined; readonly call: CardCall }) {
	const text = useMessageText();
	const label = callLabel(card, call);
	if (label === undefined) {
		const argument = shortArgument(call);
		return (
			<>
				<span className={styles.verb}>{call.name}</span>
				{argument === undefined ? null : " "}
				{argument === undefined ? null : <InlineCode variant="plain">{argument}</InlineCode>}
			</>
		);
	}
	return (
		<>
			<span className={styles.verb}>{text(label.verb)}</span>
			{label.object === undefined ? null : " "}
			{label.object === undefined ? null : CODE.has(label.kind) ? (
				<InlineCode variant="plain">{label.object}</InlineCode>
			) : (
				<bdi>{label.object}</bdi>
			)}
			{label.extra === undefined ? null : <Extra>{text(label.extra)}</Extra>}
		</>
	);
}

/** A thought's words: "Thinking…" while it is written, "Thought" after. */
export function ThoughtWords({ streaming }: { readonly streaming: boolean }) {
	const { t } = useMessages(messages);
	return <span className={styles.verb}>{streaming ? t("thinking") : t("thought")}</span>;
}

/** A note's icon (detail 1: a text calls follow, a step of its run): a speech bubble. */
export const NoteIcon = ChatBubbleIcon;

/** A note's words: "Note". */
export function NoteWords() {
	const { t } = useMessages(messages);
	return <span className={styles.verb}>{t("note")}</span>;
}

/**
 * How a failed call failed, in a word: its card's (`cardWord`, "exit 1"), else "Failed"; "Interrupted" for one a
 * restart cut; none for a call that didn't fail.
 */
export function useFailureWord(status: CallStatus, cardWord: MessageData | undefined): string | undefined {
	const { t } = useMessages(messages);
	const text = useMessageText();
	if (status === "interrupted") return t("statusInterrupted");
	if (status !== "error") return undefined;
	return cardWord === undefined ? t("statusError") : text(cardWord);
}

/** A quiet addition after a middle dot (a comma for screen readers). */
export function Extra({ negative, children }: { readonly negative?: true; readonly children: string }) {
	return (
		<span className={styles.extra} data-semantic={negative === undefined ? undefined : "negative"}>
			<span className={styles.hidden}>, </span>
			{children}
		</span>
	);
}
