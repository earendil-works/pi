// The live tail's rows besides the streaming answer: a queued input (a pending message, its note below) and a run that
// ended without an answer (a notice with its reason, and Pick a model where it ended for want of one), an answer's
// thinking in an opened run, and an answer that failed.

import { Notice, Text } from "@earendil-works/elanor-react";
import { inputAuthor } from "@earendil-works/p4/v1";
import { type AssistantMessage, type EntryRecord, useMessages } from "@earendil-works/p4/v1/web";
import { use } from "react";
import { answerOf, imagesOf, saidOf, textOf } from "../content.ts";
import type { QueuedInput } from "../live-store.ts";
import { useMessageLabels } from "../message-labels.ts";
import { messages } from "../messages.ts";
import { SendersContext, SOMEONE, sameAuthor, senderOf } from "../senders.ts";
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

/**
 * The newest run that ended without an answer, with its reason; one that ended for want of a model offers Pick a model
 * where the transcript can open the composer's picker (`pickModel`). Nothing switches the model by itself.
 */
export function RunFailedRow() {
	const { t } = useMessages(messages);
	const failure = useLiveSlice("failure");
	const { pickModel } = useTranscript();
	if (failure === undefined) return null;
	const pick =
		failure.reason === "no_model" && pickModel !== undefined
			? { label: t("pickModel"), onPress: pickModel }
			: undefined;
	return <FailureNotice action={pick} detail={failure.detail ?? failure.reason} text={t("runFailed")} />;
}

/** An answer that failed: its error. */
export function FailedRow({ entry }: { readonly entry: EntryRecord }) {
	const { t } = useMessages(messages);
	const message = entry.model![0] as AssistantMessage;
	return <FailureNotice action={undefined} detail={message.errorMessage} text={t("answerFailed")} />;
}

/**
 * A row's failure: negative, its detail shown below it, and the way out when there is one (`action`). Never live: rows
 * mount and unmount as the reader scrolls, and each would be announced again.
 */
function FailureNotice({
	text,
	detail,
	action,
}: {
	readonly text: string;
	readonly detail: string | undefined;
	readonly action: { readonly label: string; readonly onPress: () => void } | undefined;
}) {
	return (
		<Notice.Root data-notice="negative" defaultOpen live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title>{text}</Notice.Title>
			{action === undefined ? null : (
				<Notice.Actions>
					<Notice.Action data-notice-action="" onClick={action.onPress}>
						{action.label}
					</Notice.Action>
				</Notice.Actions>
			)}
			{detail === undefined ? null : <Notice.Detail>{detail}</Notice.Detail>}
		</Notice.Root>
	);
}

/** An answer's thinking, as a step of an opened run. */
export function ThoughtRow({ entry }: { readonly entry: EntryRecord }) {
	const { thinking } = answerOf(entry.model![0] as AssistantMessage);
	return <Text className={styles.thinking}>{thinking}</Text>;
}
