// The agent's answer (Max's Answer spec): Elanor's Markdown, each of its blocks a row of its own (`answer-blocks.ts`), the
// first an article, never a `Message` (a Message is what was said to the model). The streaming answer's rows are the same
// component, keyed as its committed entry's will be, so committing it keeps their elements (a code block scrolled
// sideways, an open `<details>`): only the block being written re-renders per frame. The row under a finished answer's
// last block is the `AnswerFoot` token's (the built-in `answer-foot.tsx`).

import { CopyButton, IconButton, Tooltip } from "@earendil-works/elanor-react";
import { type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import { type AssistantMessage, ReplyIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import {
	type ReactElement,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { AnswerBlock } from "../answer-markdown.tsx";
import { useReveal, useRevealing } from "../answer-reveal.ts";
import { AnswerFoot } from "../contract.web.ts";
import { type MessageTime, useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import type { AnswerPart, AnswerRowOf } from "../rows.ts";
import { useTranscript } from "../transcript-context.ts";
import { AnswerFootImpl } from "./answer-foot.tsx";
import styles from "./rows.module.css";

/**
 * Block `part` of answer `answer`, committed (`answer`: `final` when its turn is over, its footer below its last block)
 * or being written (`streaming`, from the live slice); the first `alone`: in the place of its run's line. A committed
 * answer that mounts is written in only when it came while the transcript showed (its reveal kept since). Each block
 * reports the answer shown, so the answer counts as shown with any part of it, as one element would.
 */
export function AnswerRow({ answer, part }: { readonly answer: AnswerRowOf; readonly part: AnswerPart }) {
	const { cut, start, first, last, ringed } = part;
	const { shown, quote, reveals, waiting, model } = useTranscript();
	const { block, kind, after, growing } = useSyncExternalStore(cut.subscribe, () => cut.view(start));
	const committed = answer.kind === "answer";
	const [reveal] = useState(() => (committed ? reveals.kept(answer.streamingKey) : reveals.answer(answer.key)));
	const root = useRef<HTMLDivElement>(null);
	useReveal(reveal, start, root, committed);
	// What follows the text waits for its last letter (the Text reveal spec).
	const revealing = useRevealing(reveal);
	useLayoutEffect(() => {
		// Read busy only as the reveal starts. A run holds the list until its last letter, but an answer
		// arriving whole outside a run must not turn it in the first place.
		if (!revealing || !model.live.get("busy")) return;
		const id = `${answer.key}#${start}`;
		reveals.writing(id, true);
		return () => reveals.writing(id, false);
	}, [model, reveals, answer.key, start, revealing]);
	// SAFETY: a committed answer's entry holds its assistant message.
	const message = committed ? (answer.entry.model![0] as AssistantMessage) : undefined;
	// Only a committed answer reports itself shown: a partial one shares its time, and would mark it read unwritten.
	const answeredAt = message === undefined ? undefined : epochOf(message.timestamp);
	useEffect(
		() => (answeredAt === undefined ? undefined : shown.watch(root.current!, answeredAt)),
		[shown, answeredAt],
	);
	// The waiting line it takes the place of, as painted now: it is still there in the render that mounts this.
	const alone = first ? answer.alone : undefined;
	const [handover] = useState(() => (alone === undefined ? undefined : waiting.copy(alone)));
	const final = committed && answer.final;
	const text = committed ? cut.text : undefined;
	const className = [
		styles.answer,
		alone === undefined ? "" : styles.alone,
		// As tall as the line it takes the place of, which a block after it makes the answer anyway.
		alone !== undefined && last ? styles.lineHigh : "",
	]
		.filter((each) => each !== "")
		.join(" ");
	return (
		<AnswerBlock
			block={block}
			growing={growing && !committed}
			text={text}
			root={{
				article: first,
				ref: root,
				className,
				"data-transcript-answer": final ? "final" : "note",
				"data-transcript-alone": alone === undefined ? undefined : "",
				"data-handover": handover === undefined ? undefined : "",
				"data-block": kind,
				"data-after": after,
				"data-more": last ? undefined : "",
				"data-ring": ringed ? "" : undefined,
				// The list leaves the ring to what has an edge of its own.
				"data-reveal-border": ringed && first ? "" : undefined,
			}}
		>
			{handover === undefined ? null : <Handover line={handover} />}
			{final && last && !revealing ? (
				<div className={styles.footPlace} data-text-context="ui">
					<Foot
						id={answer.streamingKey}
						arrived={reveal !== undefined}
						onQuote={
							quote === undefined
								? undefined
								: () => quote({ kind: "answer", key: answer.streamingKey, markdown: cut.text })
						}
						text={cut.text}
						answeredAt={answeredAt!}
					/>
				</div>
			) : null}
		</AnswerBlock>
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
 * Answer `id`'s foot, drawn by the `AnswerFoot` token from its data and the built-in pieces: Copy (of `text`), Quote
 * where `onQuote` is given, the time it was written at (`answeredAt`) where it has one.
 */
function Foot(props: {
	readonly id: string;
	readonly text: string;
	readonly answeredAt: EpochMs;
	readonly arrived: boolean;
	readonly onQuote: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { id, text, answeredAt, arrived, onQuote } = props;
	const format = useMessageTime();
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString`.
	const time: MessageTime | undefined = Number.isFinite(answeredAt) ? format(answeredAt) : undefined;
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
