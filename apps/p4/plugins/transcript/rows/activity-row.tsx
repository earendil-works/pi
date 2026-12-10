// A run of the agent's work between two texts as one line (p3's activity wheel, on Elanor's Ticker): while the agent
// works, each step rolls in as it happens, the newest facing the reader in the present tense ("Running npm test") and
// breathing, a failed one negative, the newest thought below the line (`Ticker.Detail`); once the run is over the line
// rolls to its summary in the past tense ("Read 3 files, ran 2 commands · 6 steps") and turns quiet. The run's time and
// a chevron end the line; pressed, it opens the run's steps as rows of their own below it. The words are the tool
// cards' (`ToolCards`): the transcript knows no tool by name. It rolls only for what this element saw happen (`live`):
// a conversation opened again mounts its lines at their newest item. It re-renders when a step comes or a call's status
// changes, never for a call's output or a streamed token: a streaming thought and a streaming call's words are
// components of their own over the streaming answer.

import { InlineCode, Ticker } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId, TableItem } from "@earendil-works/p4/v1";
import {
	type AssistantMessage,
	AutoAwesomeIcon,
	BuildIcon,
	CodeIcon,
	DraftIcon,
	EditIcon,
	type EntryRecord,
	ExpandLessIcon,
	ExpandMoreIcon,
	SearchIcon,
	SmartToyIcon,
	TerminalIcon,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import {
	type ComponentType,
	type ReactElement,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { activityWords, callLabel, callStatus, cardCallOf, genericWords } from "../cards.ts";
import { answerOf, entryTime } from "../content.ts";
import {
	type CallStatus,
	type CardCall,
	type Label,
	type ToolCard,
	type ToolCardEntry,
	ToolCards,
} from "../contract.web.ts";
import type { LiveSlices, LiveStore } from "../live-store.ts";
import { messages } from "../messages.ts";
import { type CallRef, type RunState, type Step, stepId, streamingParts, thoughtId } from "../rows.ts";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** No steps: the run's line before anything of it is committed. */
export const NO_STEPS: readonly Step[] = [];

/**
 * The line of a run of `steps`, open or not, where it stands (`state`, see `RunState`): while
 * not settled it also shows the streaming answer's steps (those after its text with `after`, else those before it).
 * `answeredAt`: the run ends in an answer of only thinking, reported shown at that time.
 */
export function ActivityRow(props: {
	readonly steps: readonly Step[];
	readonly open: boolean;
	readonly state: RunState;
	readonly after: boolean;
	readonly answeredAt: EpochMs | undefined;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	const { model, toggle, session, shown } = useTranscript();
	const { steps, state, open, answeredAt } = props;
	const going = state === "going";
	const calls = useMemo(() => steps.flatMap((step) => (step.kind === "call" ? [step.call] : [])), [steps]);
	const statuses = useStatuses(model.live, calls);
	const committedAt = useMemo(() => new Set(steps.map((step) => entryTime(entryOf(step)))), [steps]);
	const streaming = useStreamingSteps(model.live, state !== "settled", props.after, committedAt);
	// Whether this element saw its run going on: only then are its new steps and its end happening before the reader.
	const watched = useRef(false);
	if (going) watched.current = true;
	const root = useRef<HTMLDivElement>(null);
	useEffect(
		() => (answeredAt === undefined || root.current === null ? undefined : shown.watch(root.current, answeredAt)),
		[shown, answeredAt],
	);
	const items = [
		...stepItems(steps, statuses, cards, session),
		...streaming.map((step) => streamingItem(step, cards)),
	];
	if (going && items.length === 0)
		items.push(
			<Ticker.Item key="waiting" value="waiting">
				<BuildIcon />
				{t("working")}
			</Ticker.Item>,
		);
	if (!going) {
		const failed = statuses.filter(failedStatus).length;
		// Thinking is named only when it is all the run did: nearly every model thinks before it acts (p3's).
		const words =
			calls.length === 0
				? t("thought")
				: activityWords(
						calls,
						cards,
						text,
						(count) => t("used", count),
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
	// An opened run is kept by its first step (`stepId`), the streaming one's until it is committed.
	const first = steps[0];
	const opens =
		first !== undefined ? stepId(first) : streaming[0] === undefined ? undefined : streamingId(streaming[0]);
	return (
		<Ticker.Root ref={root} active={going} live={watched.current}>
			<Ticker.Line
				className={styles.line}
				data-transcript-activity=""
				render={(line) => (
					<button
						{...line}
						type="button"
						aria-expanded={open}
						// A line before any step has nothing to open.
						onClick={() => (opens === undefined ? undefined : toggle(opens, !open))}
					/>
				)}
			>
				<Ticker.Viewport>{items}</Ticker.Viewport>
				<Ticker.End aria-hidden>
					<RunTime from={startOf(steps, streaming)} to={going ? undefined : endOf(steps, streaming)} />
					{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				</Ticker.End>
			</Ticker.Line>
			{thought === undefined ? null : (
				<Ticker.Detail data-transcript-thought="">
					{thought.kind === "streaming" ? <StreamingThought at={thought.at} /> : thoughtWords(thought.text)}
				</Ticker.Detail>
			)}
		</Ticker.Root>
	);
}

/** The committed steps' items, each call's words in its status (`statuses`, in the calls' order). */
function stepItems(
	steps: readonly Step[],
	statuses: readonly CallStatus[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	session: SessionId,
): ReactElement[] {
	const items: ReactElement[] = [];
	let index = 0;
	for (const step of steps) {
		if (step.kind === "thought") {
			const value = stepId(step);
			items.push(
				<Ticker.Item key={value} value={value}>
					<ThoughtWords streaming={false} />
				</Ticker.Item>,
			);
			continue;
		}
		const status = statuses[index++]!;
		items.push(
			<Ticker.Item
				key={step.call.toolCall}
				value={step.call.toolCall}
				semantic={failedStatus(status) ? "negative" : "neutral"}
			>
				<CallWords card={cardOf(cards, step.call)} call={cardCallOf(step.call, status, session)} />
			</Ticker.Item>,
		);
	}
	return items;
}

/** A streaming step's item, valued as its committed item will be. */
function streamingItem(
	step: StreamingStep,
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
): ReactElement {
	const value = streamingId(step);
	return (
		<Ticker.Item key={value} value={value}>
			{step.kind === "thought" ? (
				<ThoughtWords streaming={step.streaming} />
			) : (
				<StreamingCallWords at={step.at} toolCall={step.toolCall} card={cards?.get(step.name)?.value.card} />
			)}
		</Ticker.Item>
	);
}

/** Whether a call's status is a failure: an error, or cut by a restart. */
function failedStatus(status: CallStatus): boolean {
	return status === "error" || status === "interrupted";
}

/** A step of the streaming answer, before it is committed: its thinking, or a call whose arguments still stream. */
type StreamingStep =
	| { readonly kind: "thought"; readonly at: number; readonly streaming: boolean }
	| { readonly kind: "call"; readonly at: number; readonly toolCall: string; readonly name: string };

const NO_STREAMING: readonly StreamingStep[] = [];

/**
 * The streaming answer's steps the line shows while it `streams` (see `ActivityRow`), none once it is committed among
 * `committedAt` (the live slices lag the entries by a frame): the same array until a step comes or a thought ends, so a
 * token renders nothing here.
 */
function useStreamingSteps(
	live: LiveStore,
	streams: boolean,
	after: boolean,
	committedAt: ReadonlySet<number>,
): readonly StreamingStep[] {
	const kept = useRef<readonly StreamingStep[]>(NO_STREAMING);
	const subscribe = useCallback(
		(listener: () => void) => (streams ? live.subscribe("answer", listener) : () => {}),
		[live, streams],
	);
	return useSyncExternalStore(subscribe, () => {
		const next = streams ? streamingStepsOf(live.get("answer"), after, committedAt) : NO_STREAMING;
		const before = kept.current;
		if (before.length === next.length && before.every((step, i) => sameStep(step, next[i]!))) return before;
		kept.current = next;
		return next;
	});
}

/**
 * `answer`'s steps: its thinking (one thought, streaming while its last part is thinking) before its text, its calls on
 * the side of its text `after` names (before it when it has none yet).
 */
function streamingStepsOf(
	answer: LiveSlices["answer"],
	after: boolean,
	committedAt: ReadonlySet<number>,
): readonly StreamingStep[] {
	if (answer === undefined || committedAt.has(answer.timestamp)) return NO_STREAMING;
	const parts = streamingParts(answer);
	const steps: StreamingStep[] = [];
	const at = answer.timestamp;
	if (!after && parts.thinking)
		steps.push({ kind: "thought", at, streaming: answer.content.at(-1)?.type === "thinking" });
	if (parts.text === after) {
		for (const part of answer.content)
			if (part.type === "toolCall") steps.push({ kind: "call", at, toolCall: part.id, name: part.name });
	}
	return steps;
}

/** A streaming step's id, as its committed step's (`stepId`). */
function streamingId(step: StreamingStep): string {
	return step.kind === "thought" ? thoughtId(step.at) : step.toolCall;
}

/** Whether two streaming steps show the same, field by field. */
function sameStep(one: StreamingStep, other: StreamingStep): boolean {
	if (one.kind === "thought")
		return other.kind === "thought" && one.at === other.at && one.streaming === other.streaming;
	return other.kind === "call" && one.at === other.at && one.toolCall === other.toolCall && one.name === other.name;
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

/** Each label kind's icon, as p3's steps have them. */
const ICONS: Record<Label["kind"], ComponentType> = {
	command: TerminalIcon,
	search: SearchIcon,
	read: DraftIcon,
	edit: EditIcon,
	script: CodeIcon,
	agent: SmartToyIcon,
	file: DraftIcon,
	tool: BuildIcon,
};

/** The label kinds whose object is code (a command, a pattern): set in the code typeface. */
const CODE: ReadonlySet<Label["kind"]> = new Set(["command", "search"]);

/** A call's words: its card's icon, verb and object (`callLabel`), else the generic words. */
function CallWords({ card, call }: { readonly card: ToolCard | undefined; readonly call: CardCall }) {
	const text = useMessageText();
	const label = callLabel(card, call);
	if (label === undefined)
		return (
			<>
				<BuildIcon />
				<bdi>{genericWords(call)}</bdi>
			</>
		);
	const Icon = ICONS[label.kind];
	return (
		<>
			<Icon />
			<span className={styles.verb}>{text(label.verb)}</span>
			{label.object === undefined ? null : " "}
			{label.object === undefined ? null : CODE.has(label.kind) ? (
				<InlineCode variant="plain">{label.object}</InlineCode>
			) : (
				<bdi>{label.object}</bdi>
			)}
		</>
	);
}

/** A streaming call's words, from its arguments as they stream (only this re-renders per frame). */
function StreamingCallWords(props: {
	readonly at: number;
	readonly toolCall: string;
	readonly card: ToolCard | undefined;
}) {
	const { session } = useTranscript();
	const answer = useLiveSlice("answer");
	const part =
		answer?.timestamp === props.at
			? answer.content.find((each) => each.type === "toolCall" && each.id === props.toolCall)
			: undefined;
	if (part?.type !== "toolCall") return null;
	const call: CardCall = {
		name: part.name,
		args: { kind: "object", value: part.arguments },
		status: "pending",
		session,
	};
	return <CallWords card={props.card} call={call} />;
}

/** A thought's words: "Thinking…" while it streams, "Thought" after. */
function ThoughtWords({ streaming }: { readonly streaming: boolean }) {
	const { t } = useMessages(messages);
	return (
		<>
			<AutoAwesomeIcon />
			<span className={styles.verb}>{streaming ? t("thinking") : t("thought")}</span>
		</>
	);
}

/** A quiet addition to the summary, after a dot (a comma for screen readers). */
function Extra({ negative, children }: { readonly negative?: true; readonly children: string }) {
	return (
		<span className={styles.extra} data-semantic={negative === undefined ? undefined : "negative"}>
			<span className={styles.hidden}>, </span>
			{children}
		</span>
	);
}

/** The newest thought of a going run: the streaming answer's, else its newest committed one's words. */
function newestThought(
	steps: readonly Step[],
	streaming: readonly StreamingStep[],
):
	| { readonly kind: "streaming"; readonly at: number }
	| { readonly kind: "committed"; readonly text: string }
	| undefined {
	const live = streaming.find((step) => step.kind === "thought");
	if (live !== undefined) return { kind: "streaming", at: live.at };
	const step = steps.findLast((each) => each.kind === "thought");
	return step === undefined
		? undefined
		: { kind: "committed", text: answerOf(step.entry.model![0] as AssistantMessage).thinking };
}

/** The streaming answer's thought as it is written (only this re-renders per token). */
function StreamingThought({ at }: { readonly at: number }) {
	const answer = useLiveSlice("answer");
	if (answer?.timestamp !== at) return null;
	return thoughtWords(answerOf(answer as unknown as AssistantMessage).thinking);
}

/**
 * A thought's words as the line shows them below it: without the blank lines around and between its paragraphs, which
 * below a line this quiet leave gaps (p3's).
 */
function thoughtWords(thinking: string): string {
	return thinking.trim().replace(/\n\s*\n/g, "\n");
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
