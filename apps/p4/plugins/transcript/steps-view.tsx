// The steps view (`StepsPane`, a side entry of the session area; Max's Ticker spec, "Opening the steps"): one run of
// the agent's work, its thoughts and calls in order on a timeline (the Timeline stand-in). A call's title is its card's
// words (in the present tense while it runs), at its end, never cut, how it failed (its card's word: "exit 1", else
// Failed or Interrupted) and how long it ran; its description what its card says about it, else the first line of a
// failure's output or of its card's input; a thought's title "Thought" ("Thinking…" while it is written), its
// description its first line. Pressed, a step opens: a thought in full; a call its input (its card's, else its
// arguments as JSON) and its output (its card's `Detail` in its place, else its card's output, nothing when that is
// none, else what it gave back without Durable's diagnostics, a failure without output by its error's words; an image
// result as its images), each as code (`CodeSection`), and under them Durable's warnings and a read cut short, each a
// quiet line. It holds the conversation's feed through `useHeld` (the transcript's reference, its model the
// transcript's) and finds the run in the committed rows, built as at detail 2 (at 1 as at 1: a turn's one run), by one
// of its steps (`stepId`), with the streaming answer's steps while it is the run going on; a note's step (detail 1)
// opens to its text. It opens at the step the pressed line showed, opened, else at its end, and stays at its end as
// steps come; while it shows a run, the run's line keeps its pressed look (`useShownRun`). Its pictures open its own
// picture viewer.

import { ImageViewer, type ImageViewerItem, Text } from "@earendil-works/elanor-react";
import { type MessageData, type SessionId, withTicks } from "@earendil-works/p4/v1";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import {
	type AssistantMessage,
	type EntryRecord,
	useHeld,
	useLive,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CallIcon, CallWords, NoteIcon, NoteWords, ThoughtIcon, ThoughtWords } from "./call-words.tsx";
import {
	callFailed,
	callStatus,
	cardCallOf,
	resultPlacement,
	shownOutput,
	standaloneTools,
	toolCallOf,
} from "./cards.ts";
import { answerOf, entryTime } from "./content.ts";
import type {
	CallStatus,
	CardCall,
	SidePartProps,
	StepCode,
	StepsSpot,
	ToolCall,
	ToolCard,
	ToolDiagnostic,
} from "./contract.web.ts";
import { ToolCards } from "./contract.web.ts";
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";
import { DetailLevel } from "./detail.ts";
import { WaitingLines } from "./in-place.ts";
import { messages } from "./messages.ts";
import { PictureUrls } from "./picture-urls.ts";
import { PictureViewer } from "./picture-viewer.tsx";
import { Reveals } from "./reveals.ts";
import { RowCache } from "./row-cache.ts";
import { Images } from "./rows/images.tsx";
import rowStyles from "./rows/rows.module.css";
import { CallCache, type CallRef, committedRows, goingIndex, type Row, type Step, stepId } from "./rows.ts";
import { ShownTracker } from "./shown.ts";
import * as Timeline from "./stand-ins/timeline.tsx";
import { CodeSection } from "./step-code.tsx";
import { useShownRun } from "./steps-shown.ts";
import styles from "./steps-view.module.css";
import { type StreamingStep, streamingId, useStreamingSteps } from "./streaming-steps.ts";
import { TranscriptContext, type TranscriptShared, useLiveSlice, useTranscript } from "./transcript-context.ts";

/** The steps view of the run its piece names, or what to press when it names none. */
export function StepsView(props: SidePartProps<StepsSpot | undefined> & { readonly models: ConversationModels }) {
	const spot = props.route.value;
	if (spot === undefined) return <Empty />;
	// One per run: another run pressed starts its opened steps and its scroll over.
	return (
		<HeldRun key={`${spot.conversation}/${spot.run}`} session={props.session} spot={spot} models={props.models} />
	);
}

/** What the view says without a run to show. */
function Empty() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.empty} data-transcript-steps="">
			<Text className={styles.muted}>{t("stepsEmpty")}</Text>
		</div>
	);
}

/** The run of `spot` once its conversation's feed is held (as the transcript holds it). */
function HeldRun(props: {
	readonly session: SessionId;
	readonly spot: StepsSpot;
	readonly models: ConversationModels;
}) {
	const { session, spot } = props;
	const live = useLive(useHeld(AgentConversation, { session, conversation: spot.conversation }));
	const reader = withTicks(live, "read");
	if (reader === undefined) return <Empty />;
	// Read gives `view`, `entries` and `image`: the parts of the feed the model uses.
	return <Run session={session} spot={spot} model={props.models.of(reader as unknown as FeedRef)} />;
}

/** The run's steps on the timeline, inside the shared parts its steps read (the model, its live slices, its images). */
function Run(props: { readonly session: SessionId; readonly spot: StepsSpot; readonly model: ConversationModel }) {
	const { session, spot, model } = props;
	const [shown] = useState(() => new ShownTracker(() => {}));
	useEffect(() => () => shown.close(), [shown]);
	// The steps show whole: nothing is written in here, and no line waits for an answer.
	const [reveals] = useState(() => new Reveals(new Set()));
	const [waiting] = useState(() => new WaitingLines());
	const [pictures] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const pictureUrls = useMemo(() => new PictureUrls(model.feed), [model.feed]);
	useEffect(() => () => pictureUrls.close(), [pictureUrls]);
	const shared = useMemo<TranscriptShared>(
		() => ({
			model,
			session,
			conversation: spot.conversation,
			shown,
			reveals,
			waiting,
			quote: undefined,
			pickModel: undefined,
			withdraw: undefined,
			pictures,
			pictureUrls,
		}),
		[model, session, spot.conversation, shown, reveals, waiting, pictures, pictureUrls],
	);
	const [, setShowing] = useShownRun(session);
	useEffect(() => {
		setShowing({ conversation: spot.conversation, run: spot.run });
		return () => setShowing(undefined);
	}, [setShowing, spot.conversation, spot.run]);
	return (
		<TranscriptContext value={shared}>
			<PictureViewer handle={pictures} urls={pictureUrls} />
			<Steps spot={spot} />
		</TranscriptContext>
	);
}

/**
 * The run's committed steps (from the rows built as the transcript builds them) and, while it is the run going on, the
 * streaming answer's; nothing to show (`Empty`) for a run the loaded entries don't hold.
 */
function Steps({ spot }: { readonly spot: StepsSpot }) {
	const { model, session } = useTranscript();
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const caches = useRef<{ rows: RowCache<Row>; calls: CallCache } | undefined>(undefined);
	caches.current ??= { rows: new RowCache(), calls: new CallCache() };
	const cards = useRegistry(ToolCards);
	const standalone = useMemo(() => standaloneTools(cards), [cards]);
	const placement = useMemo(() => resultPlacement(cards, session), [cards, session]);
	const [detail] = usePreference(DetailLevel);
	// Whole runs, thinking among the calls (detail 2), also where the transcript shows thinking or calls as rows of their
	// own (3 and 4): a press names the run by one of its steps; at 1 a turn's one run, its notes among them.
	const runs = detail === 1 ? 1 : 2;
	const committed = useMemo(
		() => committedRows(items, caches.current!.rows, caches.current!.calls, standalone, placement, runs),
		[items, standalone, placement, runs],
	);
	const busy = useLiveSlice("busy");
	const index = committed.findIndex(
		(row) => row.kind === "activity" && row.steps.some((step) => stepId(step) === spot.run),
	);
	const row = committed[index];
	const steps = row?.kind === "activity" ? row.steps : NO_STEPS;
	// Going on: the last committed row, or a run not committed yet, while the agent works.
	const going = busy && (row === undefined || index === goingIndex(committed));
	const committedAt = useMemo(() => new Set(steps.map((step) => entryTime(entryOf(step)))), [steps]);
	const streaming = useStreamingSteps(model.live, going, false, committedAt);
	const first = streaming[0];
	const known = row !== undefined || (first !== undefined && streamingId(first) === spot.run);
	const [open, setOpen] = useState<readonly string[]>(() => (spot.step === undefined ? [] : [spot.step]));
	// A later press on the line at another step opens that one too.
	const [pressed, setPressed] = useState(spot.step);
	if (pressed !== spot.step) {
		setPressed(spot.step);
		if (spot.step !== undefined && !open.includes(spot.step)) setOpen([...open, spot.step]);
	}
	const root = useRef<HTMLDivElement>(null);
	useStepScroll(root, spot.step, steps.length + streaming.length);
	if (!known) return <Empty />;
	return (
		<div ref={root} className={styles.steps} data-transcript-steps={spot.run}>
			<Timeline.Root value={[...open]} onValueChange={(value) => setOpen(value.map(String))}>
				{steps.map((step) =>
					step.kind === "call" ? (
						<CallStep key={stepId(step)} call={step.call} />
					) : step.kind === "thought" ? (
						<ThoughtStep key={stepId(step)} id={stepId(step)} text={thinkingOf(step.entry)} streaming={false} />
					) : (
						<NoteStep
							key={stepId(step)}
							id={stepId(step)}
							text={answerOf(step.entry.model![0] as AssistantMessage).text}
						/>
					),
				)}
				{streaming.map((step) =>
					step.kind === "call" ? (
						<StreamingCallStep key={streamingId(step)} step={step} />
					) : (
						<StreamingThoughtStep key={streamingId(step)} step={step} />
					),
				)}
			</Timeline.Root>
		</div>
	);
}

/** No committed steps. */
const NO_STEPS: readonly Step[] = [];

/**
 * Scrolls the view to the opened step `step` (its line near the view's top) when it shows and at each press, else to
 * its end; and keeps a view at its end there as steps come (`count`).
 */
function useStepScroll(root: RefObject<HTMLDivElement | null>, step: string | undefined, count: number): void {
	const atEnd = useRef(true);
	useLayoutEffect(() => {
		const element = root.current;
		if (element === null) return;
		const target =
			step === undefined ? null : element.querySelector<HTMLElement>(`[data-step="${CSS.escape(step)}"]`);
		if (target !== null) target.scrollIntoView({ block: "start" });
		else element.lastElementChild?.lastElementChild?.scrollIntoView({ block: "end" });
		atEnd.current = target === null;
	}, [root, step]);
	useLayoutEffect(() => {
		const element = root.current;
		if (element === null || count === 0) return;
		const last = element.lastElementChild?.lastElementChild;
		if (atEnd.current) last?.scrollIntoView({ block: "end" });
	}, [root, count]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new step is a new last one to watch.
	useEffect(() => {
		const element = root.current;
		const last = element?.lastElementChild?.lastElementChild;
		if (element === null || last === undefined || last === null) return;
		// The view is at its end while its last step's foot is in sight: then it follows new steps.
		const watcher = new IntersectionObserver((entries) => {
			for (const entry of entries) atEnd.current = entry.isIntersecting;
		});
		watcher.observe(last);
		return () => watcher.disconnect();
	}, [root, count]);
}

/** A committed call's step, its status and output live from its slot while it runs. */
function CallStep({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const slot = useLiveSlice(`slot:${call.toolCall}`);
	const nested = useLiveSlice(`nested:${call.toolCall}`);
	const busy = useLiveSlice("busy");
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: the generic words.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const status = callStatus(call, slot, busy);
	const cardCall = useMemo(() => cardCallOf(call, status, session), [call, status, session]);
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return <CallItem id={call.toolCall} card={card} call={cardCall} tool={tool} />;
}

/** A call of the streaming answer, its arguments still streaming: running, its input from its arguments so far. */
function StreamingCallStep({ step }: { readonly step: Extract<StreamingStep, { kind: "call" }> }) {
	const { session } = useTranscript();
	const answer = useLiveSlice("answer");
	const cards = useRegistry(ToolCards);
	const part =
		answer?.timestamp === step.at
			? answer.content.find((each) => each.type === "toolCall" && each.id === step.toolCall)
			: undefined;
	const calls = useMemo(() => {
		if (part?.type !== "toolCall") return undefined;
		const call: CardCall = {
			name: part.name,
			args: { kind: "object", value: part.arguments },
			status: "pending",
			session,
		};
		const tool: ToolCall = { ...call, toolCall: step.toolCall, output: "", images: [], diagnostics: [] };
		return { call, tool };
	}, [part, session, step.toolCall]);
	if (calls === undefined) return null;
	return <CallItem id={step.toolCall} card={cards?.get(step.name)?.value.card} call={calls.call} tool={calls.tool} />;
}

/** A call's step: its words and description, opening to its input and its output. */
function CallItem(props: {
	readonly id: string;
	readonly card: ToolCard | undefined;
	readonly call: CardCall;
	readonly tool: ToolCall;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { id, card, call, tool } = props;
	const failed = callFailed(call.status);
	const failure = failureWord(call.status, card?.failure?.(tool), text, t("statusError"), t("statusInterrupted"));
	const input = stepInput(card, tool);
	const output = stepOutput(card, tool);
	// Its card's, else why it failed, else its input's first line when that is the tool's own (arguments as JSON say
	// nothing in a line).
	const description =
		card?.description?.(tool) ??
		(failed && output !== null
			? firstLine(output.code)
			: input === null || card?.input === undefined
				? undefined
				: firstLine(input.code));
	const { Detail } = card ?? {};
	return (
		<Timeline.Item value={id} data-step={id} data-transcript-step={call.name} status={timelineStatus(call.status)}>
			<Timeline.Trigger
				icon={<CallIcon card={card} call={call} />}
				end={
					failure === undefined && tool.durationMs === undefined ? undefined : (
						<StepEnd failure={failure} durationMs={tool.durationMs} />
					)
				}
			>
				<Timeline.Title>
					<CallWords card={card} call={call} />
				</Timeline.Title>
				{description === undefined || description === "" ? null : (
					<Timeline.Description>
						{typeof description === "string" ? description : text(description)}
					</Timeline.Description>
				)}
			</Timeline.Trigger>
			<Timeline.Panel>
				{input === null ? null : <CodeSection label={t("input")} code={input} />}
				{Detail !== undefined ? (
					<Detail call={tool} />
				) : (
					<>
						{tool.images.length === 0 ? null : (
							<Timeline.Section label={t("images", tool.images.length)}>
								<Images images={tool.images} />
							</Timeline.Section>
						)}
						{/* A result that is an image is the image: its text only says so. */}
						{tool.images.length > 0 && !failed ? null : output !== null ? (
							<CodeSection label={failed ? t("error") : t("output")} code={output} error={failed} />
						) : call.status === "pending" || call.status === "running" ? (
							<Text className={styles.muted}>{t("runningNow")}</Text>
						) : card?.output !== undefined ? null : (
							// A card that says its output is nothing shows nothing; the generic output says so.
							<Text className={styles.muted}>{t("noOutput")}</Text>
						)}
					</>
				)}
				<StepNotes diagnostics={tool.diagnostics} />
			</Timeline.Panel>
		</Timeline.Item>
	);
}

/**
 * How a failed call failed, in a word, as a step row says it: its card's (`cardWord`, "exit 1"), else `failed`;
 * `interrupted` for one a restart cut; none for a call that didn't fail.
 */
function failureWord(
	status: CallStatus,
	cardWord: MessageData | undefined,
	text: (message: MessageData) => string,
	failed: string,
	interrupted: string,
): string | undefined {
	if (status === "interrupted") return interrupted;
	if (status !== "error") return undefined;
	return cardWord === undefined ? failed : text(cardWord);
}

/** Durable's hint to the model at the end of a read cut short: the reader reads on with no offset. */
const MODEL_HINT = /\s*Use offset=\d+ to continue\.$/;

/**
 * Durable's notes a reader needs under a step: its warnings ("Output truncated…") and a read cut short ("Showing lines
 * 1-2000 of 5000", an info note coded `truncated`, its hint to the model left out), each one quiet line; its other
 * info notes say nothing new.
 */
function StepNotes({ diagnostics }: { readonly diagnostics: readonly ToolDiagnostic[] }) {
	const notes = diagnostics.filter(
		(each) => each.severity === "warn" || (each.severity === "info" && each.code === "truncated"),
	);
	return notes.map((note, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a call's diagnostics never move.
		<Text key={index} className={styles.muted} data-step-note="">
			{note.message.replace(MODEL_HINT, "")}
		</Text>
	));
}

/**
 * What stays at the end of a call's title line: how it failed (its card's word, "exit 1") and, once it ran, how long
 * it took, quietly.
 */
function StepEnd(props: { readonly failure: string | undefined; readonly durationMs: number | undefined }) {
	const { t } = useMessages(messages);
	const { failure, durationMs } = props;
	return (
		<>
			{failure === undefined ? null : (
				<span className={styles.failure} data-step-failure="">
					<span className={rowStyles.hidden}>, </span>
					{failure}
				</span>
			)}
			{durationMs === undefined ? null : (
				<span data-step-time="">
					<span className={rowStyles.hidden}>, </span>
					{failure === undefined ? null : <span aria-hidden="true"> · </span>}
					{t("stepTime", durationMs)}
				</span>
			)}
		</>
	);
}

/** A committed thought's step: "Thought", its first line, opening to the whole of it. */
function ThoughtStep(props: { readonly id: string; readonly text: string; readonly streaming: boolean }) {
	const { id, text, streaming } = props;
	const first = firstLine(text);
	return (
		<Timeline.Item value={id} data-step={id} data-transcript-step="thought" status={streaming ? "running" : "done"}>
			<Timeline.Trigger icon={<ThoughtIcon />}>
				<Timeline.Title>
					<ThoughtWords streaming={streaming} />
				</Timeline.Title>
				{first === "" ? null : <Timeline.Description>{first}</Timeline.Description>}
			</Timeline.Trigger>
			<Timeline.Panel>
				<Text className={styles.thought}>{text.trim()}</Text>
			</Timeline.Panel>
		</Timeline.Item>
	);
}

/** A note's step (detail 1: a text calls follow): "Note", its first line, opening to the whole of it. */
function NoteStep(props: { readonly id: string; readonly text: string }) {
	const { id, text } = props;
	const first = firstLine(text);
	return (
		<Timeline.Item value={id} data-step={id} data-transcript-step="note" status="done">
			<Timeline.Trigger icon={<NoteIcon />}>
				<Timeline.Title>
					<NoteWords />
				</Timeline.Title>
				{first === "" ? null : <Timeline.Description>{first}</Timeline.Description>}
			</Timeline.Trigger>
			<Timeline.Panel>
				<Text className={styles.thought}>{text.trim()}</Text>
			</Timeline.Panel>
		</Timeline.Item>
	);
}

/** The streaming answer's thought, as it is written (only this re-renders per token). */
function StreamingThoughtStep({ step }: { readonly step: Extract<StreamingStep, { kind: "thought" }> }) {
	const answer = useLiveSlice("answer");
	const text = answer?.timestamp === step.at ? answerOf(answer as unknown as AssistantMessage).thinking : "";
	return <ThoughtStep id={streamingId(step)} text={text} streaming={step.streaming} />;
}

/** A call's input: its card's, else its arguments as JSON (none without any). */
function stepInput(card: ToolCard | undefined, tool: ToolCall): StepCode | null {
	if (card?.input !== undefined) return card.input(tool);
	if (tool.args.kind === "cut") return { code: tool.args.text };
	return Object.keys(tool.args.value).length === 0
		? null
		: { code: JSON.stringify(tool.args.value, null, 2), language: "json" };
}

/** A call's output: its card's, else what it gave back (`shownOutput`; none while it has nothing). */
function stepOutput(card: ToolCard | undefined, tool: ToolCall): StepCode | null {
	if (card?.output !== undefined) return card.output(tool);
	const text = shownOutput(tool);
	return text === "" ? null : { code: text };
}

/** A call's status as the timeline shows it: under way, failed, or done (a cancelled call too: a stop isn't a failure). */
function timelineStatus(status: CallStatus): Timeline.TimelineStatus {
	switch (status) {
		case "pending":
		case "running":
		case "parked":
			return "running";
		case "error":
		case "interrupted":
			return "failed";
		case "done":
		case "cancelled":
			return "done";
	}
}

/** A text's first non-empty line, trimmed, without Markdown's emphasis and code markers. */
function firstLine(text: string): string {
	const line = text.split("\n").find((each) => each.trim() !== "") ?? "";
	return line.replace(/[*_`#>]+/g, "").trim();
}

/** A thought's text: its answer's thinking. */
function thinkingOf(entry: EntryRecord): string {
	return answerOf(entry.model![0] as AssistantMessage).thinking;
}

/** The entry `step` came from: its call's answer (or its result, when only that is loaded), or its thought's. */
function entryOf(step: Step): EntryRecord {
	return step.kind === "call" ? step.call.entry : step.entry;
}
