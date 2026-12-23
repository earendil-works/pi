// The steps view (`StepsPane`, Max's Ticker spec, "Opening the steps"): one run's thoughts and calls on a timeline.
// It holds the transcript's feed and model and finds the run in the committed rows by one of its steps. A run the
// loaded entries don't hold (an address opened again after a reload) is further back: Load earlier loads the page
// before. Its calls' files are read as the transcript reads its answers' paths (a path reader of its own), so a step's
// file and a picture's open the file as a chip does.

import { Button, ImageViewer, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AssistantMessage,
	type EntryRecord,
	ErrorLine,
	type Held,
	useAction,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	memo,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { KnownMentionsContext } from "./answer-chips.tsx";
import { CallParts, DescriptionWords, OUTPUT_PART, StepEnd } from "./call-parts.tsx";
import { stepInput, stepOutput, timelineStatus } from "./call-step.ts";
import { CallIcon, CallWords, NoteIcon, NoteWords, ThoughtIcon, ThoughtWords, useFailureWord } from "./call-words.tsx";
import { callFailed, cardCallOf, toolCallOf } from "./cards.ts";
import { sharedRows } from "./committed-rows.ts";
import { answerOf, entryTime } from "./content.ts";
import type { CardCall, SidePartProps, StepsSpot, ToolCall, ToolCard, ToolDiagnostic } from "./contract.web.ts";
import { ToolCards } from "./contract.web.ts";
import { useConversationHold } from "./conversation-hold.ts";
import type { ConversationModel, ConversationModels, Earlier } from "./conversation-model.ts";
import { DetailLevel } from "./detail.ts";
import { WaitingLines } from "./in-place.ts";
import { KnownMentions } from "./known-mentions.ts";
import { ChipsProvider } from "./mention-chip.tsx";
import { copyWithMentions } from "./mention-copy.ts";
import { messages } from "./messages.ts";
import { PathMentions, PathMentionsContext } from "./path-mentions.ts";
import { ConversationPathReader } from "./path-reader.tsx";
import { PictureUrls } from "./picture-urls.ts";
import { type PictureItem, PictureViewer } from "./picture-viewer.tsx";
import { plainText } from "./quote-text.ts";
import { Reveals } from "./reveals.ts";
import { LoadEarlier } from "./rows/edge-row.tsx";
import { type CallRef, goingIndex, type Step, stepId } from "./rows.ts";
import { ShownTracker } from "./shown.ts";
import * as Timeline from "./stand-ins/timeline.tsx";
import { useShowRun } from "./steps-shown.ts";
import styles from "./steps-view.module.css";
import { type StreamingStep, streamingCallPart, streamingId, useStreamingSteps } from "./streaming-steps.ts";
import {
	TranscriptContext,
	type TranscriptShared,
	useCallSlots,
	useCallStatus,
	useLiveSelection,
	useLiveSlice,
	useTranscript,
} from "./transcript-context.ts";

/** The steps view of the run its piece names, or what to press when it names none. */
export function StepsView(props: SidePartProps<StepsSpot | undefined> & { readonly models: ConversationModels }) {
	const spot = props.route.value;
	if (spot === undefined) return <Empty />;
	// One per run: another run pressed starts its opened steps and its scroll over.
	return (
		<RunSteps key={`${spot.conversation}/${spot.run}`} session={props.session} spot={spot} models={props.models} />
	);
}

/** What the view says without a run to show. */
function Empty() {
	const { t } = useMessages(messages);
	return <Said text={t("stepsEmpty")} />;
}

/** One line in the view's middle: what it has instead of steps (none to show, loading, no Read). */
function Said({ text }: { readonly text: string }) {
	return (
		<div className={styles.empty} data-transcript-steps="">
			<Text className={styles.muted}>{text}</Text>
		</div>
	);
}

/** Why the view has no steps to show: a failed hold or watch (a watch with Retry). */
function Failed({ error, onRetry }: { readonly error: string; readonly onRetry?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.empty} data-transcript-steps="" data-transcript-failed="">
			<ErrorLine text={error} />
			{onRetry === undefined ? null : (
				<Button data-transcript-retry="" density="compact" hierarchy="secondary" onClick={onRetry}>
					{t("retry")}
				</Button>
			)}
		</div>
	);
}

/** The run of `spot` once its conversation's feed is held (as the transcript holds it); the pane's and the sheet's. */
export function RunSteps(props: {
	readonly session: SessionId;
	readonly spot: StepsSpot;
	readonly models: ConversationModels;
}) {
	const { t } = useMessages(messages);
	const { session, spot } = props;
	const hold = useConversationHold(props.models, session, spot.conversation);
	switch (hold.kind) {
		case "loading":
			return <Said text={t("loading")} />;
		case "unavailable":
			return <Said text={hold.why ?? t("denied")} />;
		case "failed":
			return <Failed error={hold.error} />;
		case "ready":
			return <Run feed={hold.feed} session={session} spot={spot} model={hold.model} />;
	}
}

/** The run's steps on the timeline, inside the shared parts its steps read (the model, its live slices, its images). */
function Run(props: {
	readonly session: SessionId;
	readonly spot: StepsSpot;
	readonly model: ConversationModel;
	readonly feed: Held<typeof AgentConversation>;
}) {
	const { session, spot, model, feed } = props;
	// Nothing here reports what shows: a tracker that observes nothing, never listened to.
	const [shown] = useState(() => new ShownTracker(() => {}));
	// The steps show whole: nothing is written in here, and no line waits for an answer.
	const [reveals] = useState(() => new Reveals(new Set()));
	const [waiting] = useState(() => new WaitingLines());
	const [pictures] = useState(() => ImageViewer.createHandle<PictureItem>());
	const pictureUrls = useMemo(() => new PictureUrls(model.feed), [model.feed]);
	useEffect(() => () => pictureUrls.close(), [pictureUrls]);
	// Where its chips open from; no labels: the steps draw no answer that could name a mention by one.
	const mentions = useMemo(
		() => new KnownMentions({ workspace: session, session, conversation: spot.conversation }),
		[session, spot.conversation],
	);
	// One per run (`RunSteps` is keyed by it); a reader of another place asks every path again (`setReader`).
	const [paths] = useState(() => new PathMentions());
	const shared = useMemo<TranscriptShared>(
		() => ({
			model,
			deferEarlier: false,
			loadGapsManually: false,
			feed,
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
		[model, feed, session, spot.conversation, shown, reveals, waiting, pictures, pictureUrls],
	);
	useShowRun(session, spot.conversation, spot.run);
	const state = useSyncExternalStore(model.subscribe, () => model.state());
	const { t } = useMessages(messages);
	const { overlap } = useAction(feed);
	if (state === "waiting") return <Said text={t("loading")} />;
	if (state === "missing") return <Said text={t("missing")} />;
	if (state === "failed") return <Failed error={t("conversationFailed")} onRetry={() => model.retry(overlap)} />;
	return (
		<TranscriptContext value={shared}>
			<KnownMentionsContext value={mentions}>
				<PathMentionsContext value={paths}>
					<ChipsProvider>
						<ConversationPathReader paths={paths} where={mentions.where} />
						<PictureViewer handle={pictures} urls={pictureUrls} />
						<Steps spot={spot} />
					</ChipsProvider>
				</PathMentionsContext>
			</KnownMentionsContext>
		</TranscriptContext>
	);
}

/**
 * The run's committed steps (from the rows built as the transcript builds them) and, while it is the run going on, the
 * streaming answer's; a run the loaded entries don't hold is further back (`FurtherBack`), or not there once the
 * conversation's start is loaded. Exported for its component test, which renders it inside a transcript's shared parts.
 */
export function Steps({ spot }: { readonly spot: StepsSpot }) {
	const { t } = useMessages(messages);
	const { model, session } = useTranscript();
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const earlier = useSyncExternalStore(model.subscribe, () => model.earlier());
	const cards = useRegistry(ToolCards);
	const [detail] = usePreference(DetailLevel);
	// Whole runs, thinking among the calls (detail 2), also where the transcript shows thinking or calls as rows of their
	// own (3 and 4): a press names the run by one of its steps; at 1 a turn's one run, its notes among them. Shared with
	// the transcript's at the same level (1 or 2): one build per commit.
	const runs = detail === 1 ? 1 : 2;
	const committed = useMemo(
		() => sharedRows(model, items, cards, session, runs),
		[model, items, cards, session, runs],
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
	// As p2's activity panel: until the reader opens or closes a step, the pressed step is open, else the newest call
	// still running (it closes as it ends and the next one opens); their first open or close takes over.
	const running = going ? runningCall(steps, streaming) : undefined;
	const followed = spot.step ?? running;
	// Never changed in place: a new array per change (Timeline takes a mutable one).
	const [chosen, setChosen] = useState<string[]>();
	const open = useMemo(() => chosen ?? (followed === undefined ? [] : [followed]), [chosen, followed]);
	// A later press on the line at another step opens that one too.
	const [pressed, setPressed] = useState(spot.step);
	if (pressed !== spot.step) {
		setPressed(spot.step);
		if (spot.step !== undefined && !open.includes(spot.step)) setChosen([...open, spot.step]);
	}
	const root = useRef<HTMLDivElement>(null);
	useStepScroll(root, spot.step, steps.length + streaming.length);
	if (!known) return earlier === "start" ? <Said text={t("runGone")} /> : <FurtherBack earlier={earlier} />;
	return (
		<div ref={root} className={styles.steps} data-transcript-steps={spot.run} onCopy={copyWithMentions}>
			<Timeline.Root value={open} onValueChange={(value) => setChosen(value.map(String))}>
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
 * The newest call of a going run not over yet, by its step's id: a streaming one (its arguments still coming), else a
 * committed one with no result.
 */
function runningCall(steps: readonly Step[], streaming: readonly StreamingStep[]): string | undefined {
	const call = streaming.findLast((step) => step.kind === "call");
	if (call !== undefined) return streamingId(call);
	const committed = steps.findLast((step) => step.kind === "call" && step.call.result === undefined);
	return committed === undefined ? undefined : stepId(committed);
}

/** A run further back than the loaded entries: Load earlier, its load going on, or its failure with Retry. */
function FurtherBack({ earlier }: { readonly earlier: Exclude<Earlier, "start"> }) {
	const { t } = useMessages(messages);
	const { model, feed } = useTranscript();
	const { overlap } = useAction(feed);
	const failed = earlier === "failed";
	return (
		<div className={styles.empty} data-transcript-steps="" data-transcript-further={earlier}>
			<Text className={styles.muted} role={failed ? "alert" : undefined}>
				{failed ? t("earlierFailed") : t("runFurther")}
			</Text>
			{earlier === "loading" ? (
				<Text className={styles.muted}>{t("loadingEarlier")}</Text>
			) : failed ? (
				<Button
					data-transcript-load-earlier=""
					density="compact"
					hierarchy="secondary"
					onClick={() => model.retryEarlier(overlap)}
				>
					{t("retry")}
				</Button>
			) : (
				<LoadEarlier onClick={() => model.loadEarlier(overlap)} />
			)}
		</div>
	);
}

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

/**
 * A committed call's step, its status and output live from its slot while it runs (a settled one follows nothing
 * live). Each step is a memo: a step appended or a run's start renders only what changed.
 */
const CallStep = memo(function CallStep({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const [slot, nested] = useCallSlots(call);
	const status = useCallStatus(call);
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: the generic words.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const cardCall = useMemo(() => cardCallOf(call, status, session), [call, status, session]);
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return <CallItem id={call.toolCall} card={card} call={cardCall} tool={tool} />;
});

/** A call of the streaming answer, its arguments still streaming: running, its input from its arguments so far. */
const StreamingCallStep = memo(function StreamingCallStep({
	step,
}: {
	readonly step: Extract<StreamingStep, { kind: "call" }>;
}) {
	const { session } = useTranscript();
	// Its own part of the streaming answer: a token of another call's arguments renders nothing here.
	const part = useLiveSelection("answer", (answer) => streamingCallPart(answer, step.at, step.toolCall));
	const cards = useRegistry(ToolCards);
	const calls = useMemo(() => {
		if (part === undefined) return undefined;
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
});

/** A call's step: its words and description, opening to its input and its output. */
function CallItem(props: {
	readonly id: string;
	readonly card: ToolCard | undefined;
	readonly call: CardCall;
	readonly tool: ToolCall;
}) {
	const { id, card, call, tool } = props;
	const failed = callFailed(call.status);
	const failure = useFailureWord(call.status, call.status === "error" ? card?.failure?.(tool) : undefined);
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
	const { detail: Detail } = card ?? {};
	return (
		<Timeline.Item value={id} data-step={id} data-transcript-step={call.name} status={timelineStatus(call.status)}>
			<Timeline.Trigger
				icon={<CallIcon card={card} call={call} />}
				end={
					failure === undefined && tool.durationMs === undefined ? undefined : (
						<StepEnd word={failure} negative durationMs={tool.durationMs} />
					)
				}
			>
				<Timeline.Title>
					<CallWords card={card} call={call} />
				</Timeline.Title>
				{description === undefined || description === "" ? null : (
					<Timeline.Description>
						<DescriptionWords description={description} />
					</Timeline.Description>
				)}
			</Timeline.Trigger>
			<Timeline.Panel>
				<CallParts
					place="run"
					tool={tool}
					file={card?.file?.(tool)}
					input={input}
					output={output}
					part={Detail === undefined ? OUTPUT_PART : { kind: "own", node: <Detail call={tool} /> }}
				/>
				<StepNotes diagnostics={tool.diagnostics} />
			</Timeline.Panel>
		</Timeline.Item>
	);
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

/** A committed thought's step: "Thought", its first line, opening to the whole of it. */
const ThoughtStep = memo(function ThoughtStep(props: {
	readonly id: string;
	readonly text: string;
	readonly streaming: boolean;
}) {
	const { id, text, streaming } = props;
	const first = firstWords(text);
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
});

/** A note's step (detail 1: a text calls follow): "Note", its first line, opening to the whole of it. */
const NoteStep = memo(function NoteStep(props: { readonly id: string; readonly text: string }) {
	const { id, text } = props;
	const first = firstWords(text);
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
});

/** The streaming answer's thought, as it is written (only this re-renders per token). */
const StreamingThoughtStep = memo(function StreamingThoughtStep({
	step,
}: {
	readonly step: Extract<StreamingStep, { kind: "thought" }>;
}) {
	const answer = useLiveSlice("answer");
	const text = answer?.timestamp === step.at ? answerOf(answer as unknown as AssistantMessage).thinking : "";
	return <ThoughtStep id={streamingId(step)} text={text} streaming={step.streaming} />;
});

/** A text's first non-empty line, trimmed and verbatim (code: `pi__things` keeps its underscores). */
function firstLine(text: string): string {
	return (text.split("\n").find((each) => each.trim() !== "") ?? "").trim();
}

/** Markdown's first non-empty line as plain words (`plainText`: markers out, code spans and `snake_case` kept). */
function firstWords(markdown: string): string {
	return plainText(firstLine(markdown));
}

/** A thought's text: its answer's thinking. */
function thinkingOf(entry: EntryRecord): string {
	return answerOf(entry.model![0] as AssistantMessage).thinking;
}

/** The entry `step` came from: its call's answer (or its result, when only that is loaded), or its thought's. */
function entryOf(step: Step): EntryRecord {
	return step.kind === "call" ? step.call.entry : step.entry;
}
