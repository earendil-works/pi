// The live tail's rows besides the streaming answer: a queued input (a pending message, its note below) and a run that
// ended without an answer (a notice with its reason), the thinking of a step in an opened activity, and an answer that
// failed.

import { Text } from "@earendil-works/elanor-react";
import { type AssistantMessage, type EntryRecord, useMessages } from "@earendil-works/p4/v1/web";
import { answerOf, imagesOf, textOf } from "../content.ts";
import { messages } from "../messages.ts";
import { Notice } from "../stand-ins/notice.tsx";
import { useLiveSlice } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";
import { UserMessage } from "./user-row.tsx";

/** Queued input `id`, while it is queued. */
export function QueuedRow({ id }: { readonly id: number }) {
	const { t } = useMessages(messages);
	const queued = useLiveSlice("queued").find((input) => input.id === id);
	if (queued === undefined) return null;
	const content = queued.content as Parameters<typeof textOf>[0];
	return (
		<UserMessage
			label={t("personMessage")}
			text={textOf(content)}
			images={<Images images={imagesOf(content)} />}
			pending
			footer={t("queuedNote")}
		/>
	);
}

/** The newest run that ended without an answer, with its reason. */
export function RunFailedRow() {
	const { t } = useMessages(messages);
	const failure = useLiveSlice("failure");
	if (failure === undefined) return null;
	return <Notice notice={{ kind: "event", text: t("runFailed"), detail: failure.detail ?? failure.reason }} />;
}

/** An answer that failed: its error. */
export function FailedRow({ entry }: { readonly entry: EntryRecord }) {
	const { t } = useMessages(messages);
	const message = entry.model![0] as AssistantMessage;
	return <Notice notice={{ kind: "event", text: t("answerFailed"), detail: message.errorMessage }} />;
}

/** The thinking of a step that wrote no text. */
export function ThoughtRow({ entry }: { readonly entry: EntryRecord }) {
	const { thinking } = answerOf(entry.model![0] as AssistantMessage);
	return <Text className={styles.thinking}>{thinking}</Text>;
}
