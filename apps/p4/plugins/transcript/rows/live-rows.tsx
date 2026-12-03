// The live tail's rows besides the streaming answer: a queued input (a pending message, its note below) and a run that
// ended without an answer (a notice with its reason), the thinking of a step in an opened activity, and an answer that
// failed.

import { Text } from "@earendil-works/elanor-react";
import { type AssistantMessage, type EntryRecord, useMessages } from "@earendil-works/p4/v1/web";
import { answerOf, imagesOf, textOf } from "../content.ts";
import type { QueuedInput } from "../live-store.ts";
import { useMessageLabels } from "../message-labels.ts";
import { messages } from "../messages.ts";
import { Notice } from "../stand-ins/notice.tsx";
import { useLiveSlice } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";
import { UserMessage } from "./user-row.tsx";

/**
 * Queued input `id`, while it is queued: faded, no time; the last of a run queued the same way carries the run's note
 * (steer or follow-up; Ramiz's 0aadb2233 and c6fedb0e8, without the sender, which comes with ERNDL-1485: his run is
 * one sender's, p4's every message's until then; nor his Edit beside the reader's own, moved to ERNDL-981).
 */
export function QueuedRow({ id }: { readonly id: number }) {
	const labels = useMessageLabels();
	const inputs = useLiveSlice("queued").filter(
		(input): input is QueuedInput & { readonly mode: "steer" | "followUp" } => input.mode !== "write",
	);
	const at = inputs.findIndex((input) => input.id === id);
	const queued = inputs[at];
	if (queued === undefined) return null;
	const content = queued.content as Parameters<typeof textOf>[0];
	const shared = inputs[at + 1]?.mode === queued.mode;
	return (
		<UserMessage
			text={textOf(content)}
			images={<Images images={imagesOf(content)} />}
			pending
			footer={shared ? undefined : labels.queued(queued.mode)}
		/>
	);
}

/** The newest run that ended without an answer, with its reason. */
export function RunFailedRow() {
	const { t } = useMessages(messages);
	const failure = useLiveSlice("failure");
	if (failure === undefined) return null;
	return <Notice notice={{ kind: "failure", text: t("runFailed"), detail: failure.detail ?? failure.reason }} />;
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
