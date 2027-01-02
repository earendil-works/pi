// The agent's answer (Max's Answer spec): Elanor's Markdown in an article of its own, never a `Message` (a Message is
// what was said to the model). The streaming answer is the same row and the same component, keyed as its committed
// entry will be, so committing it keeps its elements (a code block scrolled sideways, an open `<details>`): only it
// re-renders per frame. The row under a finished answer is the `AnswerFoot` token's (the built-in `answer-foot.tsx`).

import { CopyButton, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import { type AssistantMessage, ReplyIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type ReactElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnswerParts } from "../answer-markdown.tsx";
import { isLong } from "../answer-parts.ts";
import { type AnswerReveal, useRevealing } from "../answer-reveal.ts";
import { answerOf } from "../content.ts";
import { AnswerFoot } from "../contract.web.ts";
import { useLayerClass } from "../list/layered-rows.ts";
import { type MessageTime, useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import { type AnswerRowOf, answerKey } from "../rows.ts";
import type { ShownTracker } from "../shown.ts";
import { useStreamingAnswer, useTranscript } from "../transcript-context.ts";
import { AnswerFootImpl } from "./answer-foot.tsx";
import styles from "./rows.module.css";

/**
 * An answer, committed (`answer`: `final` when its turn is over, its footer) or being written (`streaming`, from the
 * live slice); `alone`, the key of the run's line it stands in place of. A committed answer that mounts so is written
 * in only when it came while the transcript showed (its reveal kept since).
 */
export function AnswerRow({ row }: { readonly row: AnswerRowOf }) {
	const partial = useStreamingAnswer(row);
	const { shown, quote, reveals } = useTranscript();
	// SAFETY: a committed answer's entry holds its assistant message; the live answer is the JSON form of one.
	const message =
		row.kind === "answer" ? (row.entry.model![0] as AssistantMessage) : (partial as AssistantMessage | undefined);
	const text = useMemo(() => (message === undefined ? "" : answerOf(message).text), [message]);
	const [reveal] = useState(() =>
		row.kind === "streaming" ? reveals.answer(row.key) : reveals.kept(row.streamingKey),
	);
	if (message === undefined || text === "") return null;
	const key = answerKey(message);
	const committed = row.kind === "answer";
	return (
		<Answer
			id={key}
			// Only a committed answer reports itself shown: a partial one shares its time, and would mark it read unwritten.
			tracker={committed ? shown : undefined}
			text={text}
			writing={!committed}
			answeredAt={answerTime(message.timestamp)}
			final={committed && row.final}
			reveal={reveal}
			alone={row.alone}
			onQuote={!committed || quote === undefined ? undefined : () => quote({ kind: "answer", key, markdown: text })}
		/>
	);
}

/**
 * A press on an action of an answer's foot leaves the focus where it is (the composer: on a phone the keyboard stays
 * up, which a copy would close), and the button does not keep it. Both the pointer's press and the mouse's: iOS moves
 * the focus at the mouse event it makes after a tap, which a pointer's leaves alone. A key still presses the button
 * when it has the focus.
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
	readonly reveal: AnswerReveal | undefined;
	readonly alone: string | undefined;
	/** Quotes the answer into the host's composer (a finished answer's footer action). */
	readonly onQuote?: (() => void) | undefined;
}) {
	const { tracker, answeredAt, reveal, alone, writing } = props;
	const { model, reveals, waiting } = useTranscript();
	// What follows the text waits for its last letter (the Text reveal spec).
	const revealing = useRevealing(reveal);
	useLayoutEffect(() => {
		// Read busy only as the reveal starts. A run holds the list until its last letter, but an answer
		// arriving whole outside a run must not turn it in the first place.
		if (!revealing || !model.live.get("busy")) return;
		reveals.writing(props.id, true);
		return () => reveals.writing(props.id, false);
	}, [model, reveals, props.id, revealing]);
	useEffect(() => {
		if (!writing) reveal?.complete();
	}, [reveal, writing]);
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
	// A long answer's parts are pictures of their own in Safari; then its foot is one too, as nothing else of it paints.
	const ownLayer = useLayerClass();
	const foot =
		props.final && !revealing ? (
			<Foot id={props.id} arrived={reveal !== undefined} onQuote={props.onQuote} text={props.text} time={time} />
		) : null;
	return (
		<article
			ref={root}
			className={alone === undefined ? styles.answer : `${styles.answer} ${styles.alone}`}
			data-transcript-answer={props.final ? "final" : "note"}
			data-transcript-alone={alone === undefined ? undefined : ""}
			data-handover={handover === undefined ? undefined : ""}
		>
			{handover === undefined ? null : <Handover line={handover} />}
			<AnswerParts text={props.text} writing={writing} reveal={reveal} />
			{foot !== null && ownLayer !== undefined && isLong(props.text) ? <div className={ownLayer}>{foot}</div> : foot}
		</article>
	);
}

/**
 * Answer `id`'s foot, drawn by the `AnswerFoot` token from its data and the built-in pieces: Copy (of `text`), Quote
 * where `onQuote` is given, the `time` where it has one.
 */
function Foot(props: {
	readonly id: string;
	readonly text: string;
	readonly time: MessageTime | undefined;
	readonly arrived: boolean;
	readonly onQuote: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { id, text, time, arrived, onQuote } = props;
	const answer = useMemo(() => ({ key: id, markdown: text }), [id, text]);
	return (
		<AnswerFoot
			answer={answer}
			arrived={arrived}
			BuiltIn={AnswerFootImpl}
			copy={
				<ActionTip label={t("copyAnswer")}>
					<CopyButton
						value={text}
						aria-label={t("copyAnswer")}
						copiedLabel={t("copied")}
						onPointerDown={keepFocus}
						onMouseDown={keepFocus}
					/>
				</ActionTip>
			}
			quote={onQuote ?? null}
			quoteButton={
				onQuote === undefined ? null : (
					<ActionTip label={t("quote")}>
						<IconButton
							aria-label={t("quote")}
							data-transcript-quote=""
							onPointerDown={keepFocus}
							onMouseDown={keepFocus}
							onClick={onQuote}
						>
							<ReplyIcon />
						</IconButton>
					</ActionTip>
				)
			}
			time={time ?? null}
			timeNode={
				time === undefined ? null : (
					<time className={styles.answerTime} dateTime={time.dateTime}>
						{time.label}
					</time>
				)
			}
		/>
	);
}

/**
 * An action of an answer's foot, `children`, with `label` as its tooltip on a desktop (a pointer resting on it); none
 * on a phone, where there is no pointer to rest.
 */
function ActionTip({ label, children }: { readonly label: string; readonly children: ReactElement }) {
	const narrow = useNarrowViewport();
	return (
		<Tooltip.Root disabled={narrow}>
			<Tooltip.Trigger render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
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
