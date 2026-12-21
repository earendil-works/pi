// A run of the agent's work between two texts as one line (an activity wheel, on Elanor's Ticker).
// The words are the tool cards' (`ToolCards`): the transcript knows no tool by name. It rolls only for what this
// element saw happen (`live`): a conversation opened again mounts its lines at their newest item. It re-renders when a
// step comes or a call's status changes, never for a call's output or a streamed token: a streaming thought and a
// streaming call's words are components of their own. The braille comet starting a running line is a stand-in until
// the design's own sign of a working agent.

import { Ticker } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId, TableItem } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessage,
	BuildIcon,
	ChevronRightIcon,
	type EntryRecord,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
	memo,
	type ReactElement,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { CallIcon, CallWords, Extra, NoteIcon, NoteWords, ThoughtIcon, ThoughtWords } from "../call-words.tsx";
import { activityWords, callFailed, callStatus, cardCallOf } from "../cards.ts";
import { answerOf, entryTime, thoughtWords } from "../content.ts";
import { type CallStatus, type CardCall, type ToolCard, type ToolCardEntry, ToolCards } from "../contract.web.ts";
import type { LiveStore } from "../live-store.ts";
import { messages } from "../messages.ts";
import { type CallRef, type RunState, type Step, stepId } from "../rows.ts";
import { useOpenSteps } from "../steps-sheet.tsx";
import { useRunShown } from "../steps-shown.ts";
import { type StreamingStep, streamingCallPart, streamingId, useStreamingSteps } from "../streaming-steps.ts";
import { useLiveSelection, useLiveSlice, useTranscript } from "../transcript-context.ts";
import { WrittenIn } from "../written-in.tsx";
import styles from "./rows.module.css";
import { WorkingMarkView } from "./working-mark.tsx";

/** No steps: the run's line before anything of it is committed. */
export const NO_STEPS: readonly Step[] = [];

/**
 * The line of a run of `steps` where it stands (`state`, see `RunState`): while not settled it also shows the streaming
 * answer's steps (those after its text with `after`, else those before it). `answeredAt`: the run ends in an answer of
 * only thinking, reported shown at that time. Where steps open (`useOpenSteps`: a phone's sheet, a session's area) the
 * line is a button that shows the run in the steps view at the step in front (at its end from the newest step or the
 * summary), with a chevron saying it goes somewhere and its pressed look while the view shows this run; elsewhere it
 * only turns. `line`: its row's key.
 */
export function ActivityRow(props: {
	readonly line: string;
	readonly steps: readonly Step[];
	readonly state: RunState;
	readonly after: boolean;
	readonly answeredAt: EpochMs | undefined;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	const { model, session, conversation, shown, reveals, waiting } = useTranscript();
	const openSteps = useOpenSteps();
	const { steps, state, answeredAt } = props;
	const going = state === "going";
	const calls = useMemo(() => steps.flatMap((step) => (step.kind === "call" ? [step.call] : [])), [steps]);
	const statuses = useStatuses(model.live, calls);
	const committedAt = useMemo(() => new Set(steps.map((step) => entryTime(entryOf(step)))), [steps]);
	const streaming = useStreamingSteps(model.live, state !== "settled", props.after, committedAt);
	// Whether this element saw its run going on: only then are its new steps and its end happening before the reader.
	// State set during render, React's way (a ref written here would keep what a dropped render saw).
	const [watched, setWatched] = useState(false);
	if (going && !watched) setWatched(true);
	const root = useRef<HTMLDivElement>(null);
	useEffect(
		() => (answeredAt === undefined || root.current === null ? undefined : shown.watch(root.current, answeredAt)),
		[shown, answeredAt],
	);
	// One item element per step while its status and card stay: a step appended or a status changed renders only that
	// item, never every committed step's words again (a run of N steps would cost N² over its life).
	const [kept] = useState(() => new WeakMap<Step, KeptItem>());
	const items = [
		...stepItems(steps, statuses, cards, session, kept),
		...streaming.map((step) => streamingItem(step, cards)),
	];
	const waits = going && items.length === 0;
	useLayoutEffect(
		() => (waits && root.current !== null ? waiting.show(props.line, root.current) : undefined),
		[waiting, waits, props.line],
	);
	if (waits)
		items.push(
			<Ticker.Item key="waiting" value="waiting">
				<BuildIcon />
				{t("working")}
			</Ticker.Item>,
		);
	if (!going) {
		const failed = statuses.filter(callFailed).length;
		// Thinking is named only when it is all the run did: nearly every model thinks before it acts (the spec's).
		const words =
			calls.length === 0
				? t("thought")
				: activityWords(
						calls,
						cards,
						text,
						(tool, count, place) => t("used", tool, count, place),
						(parts) => t("joined", parts),
					);
		items.push(
			<Ticker.Item key="done" value="done">
				{words}
				<Extra>{t("steps", steps.length + streaming.length)}</Extra>
				{failed === 0 ? null : <Extra negative>{t("failures", failed)}</Extra>}
			</Ticker.Item>,
		);
	}
	const thought = going ? newestThought(steps, streaming) : undefined;
	// The run is named by its first step (`stepId`), the streaming one's until it is committed.
	const first = steps[0];
	const run = first !== undefined ? stepId(first) : streaming[0] === undefined ? undefined : streamingId(streaming[0]);
	const last = steps.at(-1);
	const lastStreaming = streaming.at(-1);
	const newest =
		lastStreaming !== undefined ? streamingId(lastStreaming) : last === undefined ? undefined : stepId(last);
	const open = useRunShown(session, conversation, run);
	// A line before any step has nothing to show.
	const press =
		openSteps === undefined || run === undefined
			? undefined
			: (value: string | undefined) =>
					openSteps({
						conversation,
						run,
						// At the newest step or the summary the view opens at its end (the spec's).
						...(value === undefined || value === newest || value === "done" ? {} : { step: value }),
					});
	return (
		<Ticker.Root ref={root} active={going} live={watched}>
			<Ticker.Line
				className={styles.line}
				data-transcript-activity=""
				render={
					press === undefined
						? undefined
						: (line, { value }) => (
								<button {...line} type="button" aria-expanded={open} onClick={() => press(value)} />
							)
				}
			>
				{going ? (
					<span className={styles.working} data-transcript-working="">
						<WorkingMarkView working />
					</span>
				) : null}
				<Ticker.Viewport>{items}</Ticker.Viewport>
				<Ticker.End aria-hidden>
					<RunTime from={startOf(steps, streaming)} to={going ? undefined : endOf(steps, streaming)} />
					{press === undefined ? null : <ChevronRightIcon />}
				</Ticker.End>
			</Ticker.Line>
			{thought === undefined ? null : (
				<Ticker.Detail data-transcript-thought="">
					{/* Its room only grows while the run goes on: a shorter thought after a longer one moves nothing below. */}
					<div ref={onlyGrows}>
						{/* Keyed by the thought: a new one is written in from its first letter. */}
						<WrittenIn
							key={thought.id}
							id={thought.id}
							reveal={reveals.of(thought.id)}
							complete={thought.complete}
						>
							{thought.kind === "streaming" ? <StreamingThought at={thought.at} /> : thoughtWords(thought.text)}
						</WrittenIn>
					</div>
				</Ticker.Detail>
			)}
		</Ticker.Root>
	);
}

/** A step's item element as last made, with what it was made of (a thought's or note's: no status, no card). */
type KeptItem = {
	readonly status: CallStatus | undefined;
	readonly card: ToolCard | undefined;
	readonly element: ReactElement;
};

/**
 * The committed steps' items, each call's words in its status (`statuses`, in the calls' order); a step's element of
 * `kept` reused while its status and card stay (React then renders nothing of it).
 */
function stepItems(
	steps: readonly Step[],
	statuses: readonly CallStatus[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	session: SessionId,
	kept: WeakMap<Step, KeptItem>,
): ReactElement[] {
	const items: ReactElement[] = [];
	let index = 0;
	for (const step of steps) {
		const status = step.kind === "call" ? statuses[index++]! : undefined;
		const card = step.kind === "call" ? cardOf(cards, step.call) : undefined;
		const old = kept.get(step);
		if (old !== undefined && old.status === status && old.card === card) {
			items.push(old.element);
			continue;
		}
		const element = itemOf(step, status, card, session);
		kept.set(step, { status, card, element });
		items.push(element);
	}
	return items;
}

/** Committed step `step`'s item: a call's words in `status` with its `card`, a thought's or a note's. */
function itemOf(
	step: Step,
	status: CallStatus | undefined,
	card: ToolCard | undefined,
	session: SessionId,
): ReactElement {
	if (step.kind !== "call" || status === undefined) {
		const value = stepId(step);
		return (
			<Ticker.Item key={value} value={value}>
				{step.kind === "thought" ? <ThoughtIcon /> : <NoteIcon />}
				{step.kind === "thought" ? <ThoughtWords streaming={false} /> : <NoteWords />}
			</Ticker.Item>
		);
	}
	return (
		<Ticker.Item
			key={step.call.toolCall}
			value={step.call.toolCall}
			semantic={callFailed(status) ? "negative" : "neutral"}
		>
			<CallParts card={card} call={step.call} status={status} session={session} />
		</Ticker.Item>
	);
}

/**
 * A committed call's icon and words, both from one call object while the call and its status stay: its card's
 * `describe` and `running` get the same object for one unchanged step. A memo, as its item.
 */
const CallParts = memo(function CallParts(props: {
	readonly card: ToolCard | undefined;
	readonly call: CallRef;
	readonly status: CallStatus;
	readonly session: SessionId;
}) {
	const { card, call, status, session } = props;
	const input = useMemo(() => cardCallOf(call, status, session), [call, status, session]);
	return (
		<>
			<CallIcon card={card} call={input} />
			<CallWords card={card} call={input} />
		</>
	);
});

/** A streaming step's item, valued as its committed item will be. */
function streamingItem(
	step: StreamingStep,
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
): ReactElement {
	const value = streamingId(step);
	return (
		<Ticker.Item key={value} value={value}>
			{step.kind === "thought" ? (
				<>
					<ThoughtIcon />
					<ThoughtWords streaming={step.streaming} />
				</>
			) : (
				<StreamingCallWords at={step.at} toolCall={step.toolCall} card={cards?.get(step.name)?.value.card} />
			)}
		</Ticker.Item>
	);
}

const NO_STATUSES: readonly CallStatus[] = [];

/**
 * Each of `calls`' status, from its result, else its live slot: the same array until one changes, so a frame that
 * changes a slot's output but no status renders nothing.
 */
function useStatuses(live: LiveStore, calls: readonly CallRef[]): readonly CallStatus[] {
	const kept = useRef<readonly CallStatus[]>(NO_STATUSES);
	const subscribe = useCallback(
		(listener: () => void) => {
			const stops = [
				live.subscribe("busy", listener),
				...calls.flatMap((call) =>
					call.result === undefined ? [live.subscribe(`slot:${call.toolCall}`, listener)] : [],
				),
			];
			return () => {
				for (const stop of stops) stop();
			};
		},
		[live, calls],
	);
	return useSyncExternalStore(subscribe, () => {
		const busy = live.get("busy");
		const next = calls.map((call) => callStatus(call, live.get(`slot:${call.toolCall}`), busy));
		const before = kept.current;
		if (before.length === next.length && before.every((status, i) => status === next[i])) return before;
		kept.current = next;
		return next;
	});
}

/** The card of `call`'s tool; none for a call known only by its result (no arguments a card could read). */
function cardOf(cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined, call: CallRef): ToolCard | undefined {
	return call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
}

/** A streaming call's words, from its arguments as they stream (only this re-renders per frame). */
function StreamingCallWords(props: {
	readonly at: number;
	readonly toolCall: string;
	readonly card: ToolCard | undefined;
}) {
	const { session } = useTranscript();
	// Its own part of the streaming answer: the replica keeps an unchanged part's object, so a token of another call's
	// arguments renders nothing here.
	const part = useLiveSelection("answer", (answer) => streamingCallPart(answer, props.at, props.toolCall));
	const call = useMemo<CardCall | undefined>(
		() =>
			part === undefined
				? undefined
				: { name: part.name, args: { kind: "object", value: part.arguments }, status: "pending", session },
		[part, session],
	);
	if (call === undefined) return null;
	return (
		<>
			<CallIcon card={props.card} call={call} />
			<CallWords card={props.card} call={call} />
		</>
	);
}

/**
 * The newest thought of a going run, by its step id: the streaming answer's (`complete` once its block ended), else its
 * newest committed one's words.
 */
function newestThought(
	steps: readonly Step[],
	streaming: readonly StreamingStep[],
):
	| { readonly kind: "streaming"; readonly id: string; readonly at: number; readonly complete: boolean }
	| { readonly kind: "committed"; readonly id: string; readonly text: string; readonly complete: true }
	| undefined {
	const live = streaming.find((step) => step.kind === "thought");
	if (live !== undefined) return { kind: "streaming", id: streamingId(live), at: live.at, complete: !live.streaming };
	const step = steps.findLast((each) => each.kind === "thought");
	return step === undefined
		? undefined
		: {
				kind: "committed",
				id: stepId(step),
				text: answerOf(step.entry.model![0] as AssistantMessage).thinking,
				complete: true,
			};
}

/** The streaming answer's thought as it is written (only this re-renders per token). */
function StreamingThought({ at }: { readonly at: number }) {
	const answer = useLiveSlice("answer");
	if (answer?.timestamp !== at) return null;
	return thoughtWords(answerOf(answer as unknown as AssistantMessage).thinking);
}

/** The entry `step` came from: its call's answer (or its result, when only that is loaded), or its thought's. */
function entryOf(step: Step): EntryRecord {
	return step.kind === "call" ? step.call.entry : step.entry;
}

/** When the run began: its first step's answer, else the streaming answer's start; none before either. */
function startOf(steps: readonly Step[], streaming: readonly StreamingStep[]): number | undefined {
	const first = steps[0];
	return first !== undefined ? entryTime(entryOf(first)) : streaming[0]?.at;
}

/** When the run ended: the newest of its steps' times, a call's result's and the streaming answer's included. */
function endOf(steps: readonly Step[], streaming: readonly StreamingStep[]): number {
	let end = streaming.reduce((newest, step) => Math.max(newest, step.at), 0);
	for (const step of steps) {
		end = Math.max(end, entryTime(entryOf(step)));
		if (step.kind === "call" && step.call.result !== undefined) end = Math.max(end, entryTime(step.call.result));
	}
	return end;
}

/**
 * The run's time: counting while it goes on (written into the element each second: no render), its total after. From
 * its start (`from`, else when the line came), to `to`.
 */
function RunTime({ from, to }: { readonly from: number | undefined; readonly to: number | undefined }) {
	const { t } = useMessages(messages);
	const element = useRef<HTMLSpanElement>(null);
	const [came] = useState(() => Date.now());
	const start = from ?? came;
	useEffect(() => {
		if (to !== undefined) return;
		const write = () => {
			if (element.current !== null) element.current.textContent = t("elapsed", seconds(Date.now() - start));
		};
		write();
		const timer = setInterval(write, 1000);
		return () => clearInterval(timer);
	}, [start, to, t]);
	return <span ref={element}>{to === undefined ? null : t("elapsed", seconds(to - start))}</span>;
}

/** Whole seconds in `ms`, never below 0 (the worker's clock and the page's may differ). */
function seconds(ms: number): number {
	return Math.max(0, Math.floor(ms / 1000));
}

/** The lines Elanor's `Ticker.Detail` shows before it scrolls (its viewport's `max-block-size: 5lh`). */
const DETAIL_LINES = 5;

/**
 * Keeps `element` at least as tall as it has been since it mounted (a running line's thought, mounted while the run goes
 * on): a thought shorter than the one before keeps the room, so the rows below stay. Never more room than the thought's
 * frame shows (Elanor's `Ticker.Detail`: five lines, then it scrolls): a long thought's whole height kept under a short
 * one scrolled into blank lines. The room goes with the thought once the run is over.
 */
function onlyGrows(element: HTMLDivElement): () => void {
	let most = 0;
	const observer = new ResizeObserver(([entry]) => {
		const height = entry!.borderBoxSize[0]!.blockSize;
		if (height <= most) return;
		most = height;
		element.style.minBlockSize = `min(${height}px, ${DETAIL_LINES}lh)`;
	});
	observer.observe(element);
	return () => observer.disconnect();
}
