// The live tail's rows besides the streaming answer: a queued input (a pending message, its note below) and a run that
// ended without an answer (a notice with its reason; for want of a model, Pick a model when the host opens its
// composer's picker), the thinking of a step in an opened activity, and an answer that failed.

import { Text } from "@earendil-works/elanor-react";
import { inputAuthor } from "@earendil-works/p4/v1";
import { type AssistantMessage, type EntryRecord, useMessages } from "@earendil-works/p4/v1/web";
import { use } from "react";
import { answerOf, imagesOf, saidOf, textOf } from "../content.ts";
import type { QueuedInput } from "../live-store.ts";
import { useMessageLabels } from "../message-labels.ts";
import { messages } from "../messages.ts";
import { SendersContext, SOMEONE, sameAuthor, senderOf } from "../senders.ts";
import { Notice } from "../stand-ins/notice.tsx";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";
import { UserMessage } from "./user-row.tsx";

/**
 * Queued input `item`, while it is queued, by its sender: faded, no time; the last of a run queued the same way by one
 * sender carries the run's note (steer or follow-up; Ramiz's 0aadb2233 and c6fedb0e8, without his Edit beside the
 * reader's own, moved to ERNDL-981).
 */
export function QueuedRow({ item }: { readonly item: number }) {
	const labels = useMessageLabels();
	const senders = use(SendersContext);
	const inputs = useLiveSlice("queued").filter(
		(input): input is QueuedInput & { readonly mode: "steer" | "followUp" } => input.mode !== "write",
	);
	const at = inputs.findIndex((input) => input.id === item);
	const queued = inputs[at];
	if (queued === undefined) return null;
	const { author, content, mentions } = saidOf(queued.entry, queued.content);
	const next = inputs[at + 1];
	const shared = next !== undefined && next.mode === queued.mode && sameAuthor(author, inputAuthor(next.entry));
	return (
		<UserMessage
			// An entry of another plugin's kind (no harness author): "Someone", as once committed; no entry at all is a
			// plain input, placed as Durable's own `pi.user`.
			sender={queued.entry !== undefined && author === undefined ? SOMEONE : senderOf(author, senders)}
			text={textOf(content)}
			mentions={mentions}
			images={<Images images={imagesOf(content)} />}
			pending
			footer={shared ? undefined : labels.queued(queued.mode)}
		/>
	);
}

/** The newest run that ended without an answer, with its reason; for want of a model, the host's Pick a model. */
export function RunFailedRow() {
	const { t } = useMessages(messages);
	const failure = useLiveSlice("failure");
	const { pickModel } = useTranscript();
	if (failure === undefined) return null;
	const pick =
		failure.reason === "no_model" && pickModel !== undefined
			? { label: t("pickModel"), onPress: pickModel }
			: undefined;
	return (
		<Notice
			notice={{ kind: "failure", text: t("runFailed"), detail: failure.detail ?? failure.reason, action: pick }}
		/>
	);
}

/** An answer that failed: its error. */
export function FailedRow({ entry }: { readonly entry: EntryRecord }) {
	const { t } = useMessages(messages);
	const message = entry.model![0] as AssistantMessage;
	return <Notice notice={{ kind: "failure", text: t("answerFailed"), detail: message.errorMessage }} />;
}

/** The thinking of a step that wrote no text. */
export function ThoughtRow({ entry }: { readonly entry: EntryRecord }) {
	const { thinking } = answerOf(entry.model![0] as AssistantMessage);
	return <Text className={styles.thinking}>{thinking}</Text>;
}
