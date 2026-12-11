// The agent's answer (Max's Answer spec; Ramiz's 4d05188c9 in p3): Elanor's Markdown (`AnswerMarkdown`) in an
// article of its own, never a `Message` (Max's Message spec: "For the agent's answer: use Markdown instead"; a Message
// is what was said to the model), its text only (its thinking is its run's line, `activity-row.tsx`), and below a
// finished answer the answer's own foot: Copy answer, Quote (when the host quotes into its composer: `onQuote`) at the
// start, its time at the end; a press on them leaves the focus where it is. A note between steps has no footer. The
// streaming answer is the same row, keyed as its committed entry will be, its text from the live slice (nothing before
// its first words): only it re-renders per frame, and its Markdown treats only its last block as growing. Its mentions
// (paths, known labels) show as chips, but in the block still being written, which shows them as written. An answer
// that arrives while the reader watches is written in letter by letter (`WrittenIn`, the Text reveal spec), its foot
// fading in once its last letter shows; one there before shows at once. A turn's answer with nothing before it stands
// where its run's line waited (`alone`, `in-place.ts`): at least the line's height, its first line in the middle of
// it, fading in over a copy of that line fading out when the line was on screen.

import { CopyButton, IconButton, TextReveal } from "@earendil-works/elanor-react";
import { type EpochMs, epochOf } from "@earendil-works/p4/v1";
import { type AssistantMessage, type EntryRecord, ReplyIcon, useMessages } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnswerMarkdown } from "../answer-markdown.tsx";
import { answerOf } from "../content.ts";
import { useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import type { Reveal } from "../reveals.ts";
import { answerKey } from "../rows.ts";
import type { ShownTracker } from "../shown.ts";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import { WrittenIn } from "../written-in.tsx";
import styles from "./rows.module.css";

/**
 * A committed answer: `final` when its turn is over (its footer); `alone`, the key of the run's line it stands in place
 * of. Written in only when it came while the transcript showed (its reveal kept since).
 */
export function AnswerRow(props: {
	readonly entry: EntryRecord;
	readonly final: boolean;
	readonly alone: string | undefined;
}) {
	const message = props.entry.model![0] as AssistantMessage;
	const { text } = useMemo(() => answerOf(message), [message]);
	// Only a committed answer reports itself shown: a partial one shares its time, and would mark it read unwritten.
	const { shown, quote, reveals } = useTranscript();
	const key = answerKey(message);
	const [reveal] = useState(() => reveals.kept(key));
	return (
		<Answer
			id={key}
			tracker={shown}
			text={text}
			writing={false}
			answeredAt={answerTime(message.timestamp)}
			final={props.final}
			complete
			reveal={reveal}
			alone={props.alone}
			onQuote={quote === undefined ? undefined : () => quote({ kind: "answer", key, markdown: text })}
		/>
	);
}

/**
 * The answer `id` being written, from the live slice (nothing once it is committed); `alone`, the key of the run's line
 * it stands in place of.
 */
export function StreamingRow(props: { readonly id: string; readonly alone: string | undefined }) {
	const partial = useLiveSlice("answer");
	const { reveals } = useTranscript();
	if (partial === undefined) return null;
	const { text } = answerOf(partial as unknown as AssistantMessage);
	if (text === "") return null;
	return (
		<Answer
			id={props.id}
			writing={true}
			text={text}
			answeredAt={answerTime(partial.timestamp)}
			final={false}
			complete={false}
			reveal={reveals.of(props.id)}
			alone={props.alone}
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
	return epochOf(timestamp);
}

/**
 * Answer `id`'s body, written in as `reveal` says (none: shown as it is), and, when `final`, its footer once its last
 * letter shows; in the place of the run's line `alone` when given; reports itself on screen to `tracker` when given
 * one.
 */
function Answer(props: {
	readonly id: string;
	readonly tracker?: ShownTracker;
	readonly text: string;
	/**
	 * More of the text is on its way (a streaming answer): its block still being written shows its mentions as
	 * written.
	 */
	readonly writing: boolean;
	readonly answeredAt: EpochMs;
	readonly final: boolean;
	/** Whether all of its text arrived (committed). */
	readonly complete: boolean;
	readonly reveal: Reveal | undefined;
	readonly alone: string | undefined;
	/** Quotes the answer into the host's composer (a finished answer's footer action). */
	readonly onQuote?: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { tracker, answeredAt, reveal, alone } = props;
	const { reveals, waiting } = useTranscript();
	// What follows the text waits for its last letter (the Text reveal spec).
	const revealing = TextReveal.useRevealing(reveal?.handle ?? reveals.whole);
	// The waiting line it takes the place of, as painted now: it is still there in the render that mounts this.
	const [handover] = useState(() => (alone === undefined ? undefined : waiting.copy(alone)));
	const root = useRef<HTMLElement>(null);
	useEffect(
		() => (root.current === null ? undefined : tracker?.watch(root.current, answeredAt)),
		[tracker, answeredAt],
	);
	const format = useMessageTime();
	// Only a finished answer shows its time: none formatted on a streaming frame. Trust boundary: a stored entry may
	// lack its time, and an invalid date throws in `toISOString`.
	const time = props.final && Number.isFinite(answeredAt) ? format(answeredAt) : undefined;
	const markdown = <AnswerMarkdown text={props.text} writing={props.writing} />;
	return (
		<article
			ref={root}
			className={alone === undefined ? styles.answer : `${styles.answer} ${styles.alone}`}
			data-transcript-answer={props.final ? "final" : "note"}
			data-transcript-alone={alone === undefined ? undefined : ""}
			data-handover={handover === undefined ? undefined : ""}
		>
			{handover === undefined ? null : <Handover line={handover} />}
			{reveal === undefined ? (
				markdown
			) : (
				<WrittenIn id={props.id} reveal={reveal} complete={props.complete}>
					{markdown}
				</WrittenIn>
			)}
			{props.final && !revealing ? (
				<div className={styles.answerFoot} data-arrived={reveal === undefined ? undefined : ""}>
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

/**
 * The copy of the run's line an answer took the place of (`line`), over the answer, fading out as the answer fades in;
 * gone once it faded. Hidden from screen readers and out of reach: the answer is what is there.
 */
function Handover({ line }: { readonly line: HTMLElement }) {
	const attach = useCallback(
		(element: HTMLDivElement) => {
			element.append(line);
			// Its own fade's end, not one of the copy's (the line's breathing).
			const faded = (event: AnimationEvent) => {
				if (event.target === element) element.replaceChildren();
			};
			element.addEventListener("animationend", faded);
			return () => element.removeEventListener("animationend", faded);
		},
		[line],
	);
	return <div ref={attach} className={styles.handover} aria-hidden="true" inert data-transcript-handover="" />;
}
