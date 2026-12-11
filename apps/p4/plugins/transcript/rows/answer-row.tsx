// The live answer keeps its row when committed. Only a finished answer has footer actions; notes between steps do not.

import { CopyButton, IconButton } from "@earendil-works/elanor-react";
import { type EpochMs, epochOf } from "@earendil-works/p4/v1";
import { type AssistantMessage, type EntryRecord, ReplyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef } from "react";
import { AnswerMarkdown } from "../answer-markdown.tsx";
import { answerOf } from "../content.ts";
import { useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import { answerKey } from "../rows.ts";
import type { ShownTracker } from "../shown.ts";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** A committed answer: `final` when its turn is over (its footer). */
export function AnswerRow({ entry, final }: { readonly entry: EntryRecord; readonly final: boolean }) {
	const message = entry.model![0] as AssistantMessage;
	const { text } = useMemo(() => answerOf(message), [message]);
	// Only a committed answer reports itself shown: a partial one shares its time, and would mark it read unwritten.
	const { shown, quote } = useTranscript();
	const key = answerKey(message);
	return (
		<Answer
			tracker={shown}
			text={text}
			writing={false}
			answeredAt={answerTime(message.timestamp)}
			final={final}
			onQuote={quote === undefined ? undefined : () => quote({ kind: "answer", key, markdown: text })}
		/>
	);
}

/** The answer being written, from the live slice (nothing once it is committed). */
export function StreamingRow() {
	const partial = useLiveSlice("answer");
	if (partial === undefined) return null;
	const { text } = answerOf(partial as unknown as AssistantMessage);
	if (text === "") return null;
	return <Answer text={text} writing={true} answeredAt={answerTime(partial.timestamp)} final={false} />;
}

/**
 * A press on an action of an answer's foot leaves the focus where it is (the composer: on a phone the keyboard stays
 * up, which a copy closed), and the button does not keep it. Both the pointer's press and the mouse's: iOS moves the
 * focus at the mouse event it makes after a tap, which a pointer's leaves alone. A key still
 * presses the button when it has the focus.
 */
const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/**
 * An answer's time: its assistant message's timestamp, milliseconds since the epoch as pi-ai stamps it (the read mark's
 * clock, target §20).
 */
function answerTime(timestamp: number): EpochMs {
	return epochOf(timestamp);
}

/** An answer's body and, when `final`, its footer; reports itself on screen to `tracker` when given one. */
function Answer(props: {
	readonly tracker?: ShownTracker;
	readonly text: string;
	/**
	 * More of the text is on its way (a streaming answer): its block still being written shows its mentions as
	 * written.
	 */
	readonly writing: boolean;
	readonly answeredAt: EpochMs;
	readonly final: boolean;
	/** Quotes the answer into the host's composer (a finished answer's footer action). */
	readonly onQuote?: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { tracker, answeredAt } = props;
	const root = useRef<HTMLElement>(null);
	useEffect(
		() => (root.current === null ? undefined : tracker?.watch(root.current, answeredAt)),
		[tracker, answeredAt],
	);
	const format = useMessageTime();
	// Only a finished answer shows its time: none formatted on a streaming frame. Trust boundary: a stored entry may
	// lack its time, and an invalid date throws in `toISOString`.
	const time = props.final && Number.isFinite(answeredAt) ? format(answeredAt) : undefined;
	return (
		<article ref={root} className={styles.answer} data-transcript-answer={props.final ? "final" : "note"}>
			<AnswerMarkdown text={props.text} writing={props.writing} />
			{props.final ? (
				<div className={styles.answerFoot}>
					<div className={styles.answerActions}>
						<CopyButton
							value={props.text}
							aria-label={t("copyAnswer")}
							copiedLabel={t("copied")}
							onPointerDown={keepFocus}
							onMouseDown={keepFocus}
						/>
						{props.onQuote === undefined ? null : (
							<IconButton
								aria-label={t("quote")}
								data-transcript-quote=""
								onPointerDown={keepFocus}
								onMouseDown={keepFocus}
								onClick={props.onQuote}
							>
								<ReplyIcon />
							</IconButton>
						)}
					</div>
					{time === undefined ? null : (
						<time className={styles.answerTime} dateTime={time.dateTime}>
							{time.label}
						</time>
					)}
				</div>
			) : null}
		</article>
	);
}
