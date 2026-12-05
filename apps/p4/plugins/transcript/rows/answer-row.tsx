// The agent's answer (Max's Answer spec; Ramiz's 4d05188c9 in p3): Markdown (the stand-in, by block, in `Prose`) in an
// article of its own, never a `Message` (Max's Message spec: "For the agent's answer: use Markdown instead"; a
// Message is what was said to the model), its thinking folded under "Thought", and below a finished answer the
// answer's own foot: Copy answer, Quote (when the host quotes into its composer: `onQuote`) at the start, its time at
// the end; a press on them leaves the focus where it is. A note between steps has no footer. The streaming answer is
// the same row, keyed as its committed entry will be, its text from the live slice: only it re-renders per frame, and
// its Markdown lexes only its open block.

import { Collapsible, CopyButton, IconButton } from "@earendil-works/elanor-react";
import { type EpochMs, epochPlus, NO_TIME } from "@earendil-works/p4/v1";
import { type AssistantMessage, type EntryRecord, ReplyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useRef } from "react";
import { type Block, blocksOf, StreamingBlocks } from "../blocks.ts";
import { answerOf } from "../content.ts";
import { useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import { answerKey } from "../rows.ts";
import type { ShownTracker } from "../shown.ts";
import { Markdown } from "../stand-ins/markdown.tsx";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** A committed answer: `final` when its turn is over (its footer). */
export function AnswerRow({ entry, final }: { readonly entry: EntryRecord; readonly final: boolean }) {
	const message = entry.model![0] as AssistantMessage;
	const { text, thinking } = useMemo(() => answerOf(message), [message]);
	const blocks = useMemo(() => blocksOf(text), [text]);
	// Only a committed answer reports itself shown: a partial one shares its time, and would mark it read unwritten.
	const { shown, quote } = useTranscript();
	const key = answerKey(message);
	return (
		<Answer
			tracker={shown}
			blocks={blocks}
			text={text}
			thinking={thinking}
			answeredAt={answerTime(message.timestamp)}
			final={final}
			onQuote={quote === undefined ? undefined : () => quote({ kind: "answer", key, markdown: text })}
		/>
	);
}

/** The answer being written, from the live slice (nothing once it is committed). */
export function StreamingRow() {
	const partial = useLiveSlice("answer");
	const blocks = useRef<StreamingBlocks | undefined>(undefined);
	blocks.current ??= new StreamingBlocks();
	if (partial === undefined) return null;
	const { text, thinking } = answerOf(partial as unknown as AssistantMessage);
	return (
		<Answer
			blocks={blocks.current.update(text)}
			text={text}
			thinking={thinking}
			answeredAt={answerTime(partial.timestamp)}
			final={false}
		/>
	);
}

/**
 * A press on an action of an answer's foot leaves the focus where it is (the composer: on a phone the keyboard stays
 * up, which a copy closed), and the button does not keep it. Both the pointer's press and the mouse's: iOS moves the
 * focus at the mouse event it makes after a tap, which a pointer's leaves alone (Ramiz's 4d05188c9). A key still
 * presses the button when it has the focus.
 */
const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/**
 * An answer's time: its assistant message's timestamp, milliseconds since the epoch as pi-ai stamps it (the read mark's
 * clock, target §20).
 */
function answerTime(timestamp: number): EpochMs {
	return epochPlus(NO_TIME, timestamp);
}

/** An answer's body and, when `final`, its footer; reports itself on screen to `tracker` when given one. */
function Answer(props: {
	readonly tracker?: ShownTracker;
	readonly blocks: readonly Block[];
	readonly text: string;
	readonly thinking: string;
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
	// lack its time, and an invalid date throws in `toISOString` (Ramiz's).
	const time = props.final && Number.isFinite(answeredAt) ? format(answeredAt) : undefined;
	return (
		<article ref={root} className={styles.answer} data-transcript-answer={props.final ? "final" : "note"}>
			{props.thinking === "" ? null : (
				<Collapsible.Root>
					<Collapsible.Trigger className={styles.thinkingTrigger}>{t("thought")}</Collapsible.Trigger>
					<Collapsible.Panel>
						<p className={styles.thinking}>{props.thinking}</p>
					</Collapsible.Panel>
				</Collapsible.Root>
			)}
			{props.text === "" ? null : <Markdown blocks={props.blocks} />}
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
