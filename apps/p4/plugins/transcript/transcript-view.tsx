// The `Transcript` component (target §18): a session's conversation as rows, newest at the bottom, in the virtual list.
// It holds the conversation's feed (`useConversationHold`: the composer shares the same reference), takes the page's model
// of it (the transcript Durable gives, the live slices), and builds the committed rows only when the items change (a
// commit, a page, the reader's detail level), the live tail only when its rows come or go; while the agent works, the
// last committed row, a run's line, goes on as the run's (`goingIndex`, `goingRow`). It reports the newest answer shown
// (`onShown`) and writes no read mark; it tells the cards with `arrived` of their calls that end while it is shown
// (`arrivals.ts`). Its answers read their mentions against the conversation's inputs' and the session's people
// (`KnownMentionsContext`), and their paths through the path reader it renders once (`ConversationPathReader`,
// `PathMentionsContext`). Without Read it says so; while the feed loads, a skeleton; a failed hold or watch says so (a
// watch with Retry). Mounted, it warms the page's code colors (`useWarmCodeColors`), so the code of a step opened
// later colors on its first paint.

import {
	Button,
	ImageViewer,
	type ImageViewerItem,
	Message,
	Prose,
	SkeletonText,
	Text,
} from "@earendil-works/elanor-react";
import type { Context, SessionId, TableItem } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { AgentConversation } from "@earendil-works/p4/v1/sessions";
import {
	type AssistantMessage,
	ErrorLine,
	type Held,
	useAction,
	useMe,
	useMessages,
	useRegistry,
	useWarmCodeColors,
} from "@earendil-works/p4/v1/web";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import {
	Fragment,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { KnownMentionsContext } from "./answer-chips.tsx";
import { Arrivals } from "./arrivals.ts";
import { standaloneTools } from "./cards.ts";
import { sharedRows } from "./committed-rows.ts";
import { answerOf, contentOf, imagesOf, saidOf, textOf } from "./content.ts";
import { type Quote, type ToolCardEntry, ToolCards, type TranscriptProps, useSessionSide } from "./contract.web.ts";
import { useConversationHold } from "./conversation-hold.ts";
import type { ConversationModel, ConversationModels } from "./conversation-model.ts";
import { type Detail, DetailLevel } from "./detail.ts";
import { WaitingLines } from "./in-place.ts";
import { useKnownMentions } from "./known-mentions.ts";
import type { Estimable, RowEstimator } from "./list/estimate.ts";
import type { KeptHeights } from "./list/heights.ts";
import { VirtualList } from "./list/virtual-list.tsx";
import type { LiveStore } from "./live-store.ts";
import { ChipsProvider } from "./mention-chip.tsx";
import { messages } from "./messages.ts";
import { PathMentions, PathMentionsContext } from "./path-mentions.ts";
import { ConversationPathReader } from "./path-reader.tsx";
import { PictureUrls } from "./picture-urls.ts";
import { PictureViewer } from "./picture-viewer.tsx";
import { openedTexts, Reveals } from "./reveals.ts";
import { RowView } from "./rows/row-view.tsx";
import {
	type AnyRow,
	type CallRef,
	goingIndex,
	goingRow,
	type Row,
	streamingParts,
	type TailRow,
	tailRows,
} from "./rows.ts";
import { SendersContext, useSenders } from "./senders.ts";
import { ShownTracker } from "./shown.ts";
import styles from "./transcript.module.css";
import { TranscriptContext, type TranscriptShared, useSliceSubscribe } from "./transcript-context.ts";

/** What the page facet gives every transcript: the models of the held feeds, the kept heights, the estimator. */
export type TranscriptParts = {
	readonly models: ConversationModels;
	readonly heights: KeptHeights;
	readonly estimator: RowEstimator;
};

/** The transcript of a session's conversation (see the file's head). */
export function TranscriptView(props: TranscriptProps & { readonly parts: TranscriptParts }) {
	const { t } = useMessages(messages);
	// Its steps' code (a script, a read file, an edit) then colors on its first paint.
	useWarmCodeColors();
	const hold = useConversationHold(props.parts.models, props.session, props.conversation);
	switch (hold.kind) {
		// No conversation yet holds nothing: the loading rows.
		case "loading":
			return <Loading />;
		case "unavailable":
			return (
				<Text className={styles.denied} data-transcript-denied="">
					{hold.why ?? t("denied")}
				</Text>
			);
		case "failed":
			return <Failed error={hold.error} />;
		case "ready":
			return <HeldConversation {...props} conversation={hold.conversation} model={hold.model} feed={hold.feed} />;
	}
}

/** What a held conversation's parts take: a known conversation, the transcript's parts, its feed and its model. */
type HeldProps = TranscriptProps & {
	readonly conversation: ConversationKey;
	readonly parts: TranscriptParts;
	readonly feed: Held<typeof AgentConversation>;
	readonly model: ConversationModel;
};

/**
 * A held conversation: a skeleton until its first view arrives, its rows then; a key of no conversation says so, a
 * watch that failed too, with Retry.
 */
function HeldConversation(props: HeldProps) {
	const { t } = useMessages(messages);
	const { model } = props;
	const { overlap } = useAction(props.feed);
	const state = useSyncExternalStore(model.subscribe, () => model.state());
	// Send's `withdraw`: the reference's own method, one function while Send stays.
	const taker = props.feed.can.send?.withdraw;
	const withdraw = useMemo(() => taker && ((item: number, ctx: Context) => taker({ item }, ctx)), [taker]);
	switch (state) {
		case "waiting":
			return <Loading />;
		case "missing":
			return (
				<Text className={styles.denied} data-transcript-missing="">
					{t("missing")}
				</Text>
			);
		case "failed":
			return <Failed error={t("conversationFailed")} onRetry={() => model.retry(overlap)} />;
		case "ready":
			// One per conversation: a host that shows another one in the same place starts its rows, list and shown
			// answers over (a newer answer shown elsewhere never hides this one's; Astra, recheck of dd8ebf53b).
			return <Conversation key={`${props.session}/${props.conversation}`} {...props} withdraw={withdraw} />;
	}
}

/** The conversation couldn't be had: why, and Retry where trying again may help. */
function Failed({ error, onRetry }: { readonly error: string; readonly onRetry?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.failed} data-transcript-failed="">
			<ErrorLine text={error} />
			{onRetry === undefined ? null : (
				<Button data-transcript-retry="" density="compact" hierarchy="secondary" onClick={onRetry}>
					{t("retry")}
				</Button>
			)}
		</div>
	);
}

/**
 * A conversation in its simplest shape while it loads: a question of one line, then an answer of this many lines, three
 * times; it ends with an answer, as the transcript opens at its end (Ramiz's 4d05188c9).
 */
const LOADING_ANSWERS = [3, 4, 3] as const;

/**
 * A conversation still loading: a question is a loading bubble at the end side (`Message.Skeleton`), an answer lines of
 * text across the column, not a bubble (Max's Message spec: "For a conversation that is still loading: use Skeleton
 * instead"). A progress bar, not a live region: Elanor's skeletons are hidden from assistive technology, and
 * "Loading…" is no announcement.
 */
function Loading() {
	const { t } = useMessages(messages);
	return (
		<div
			className={styles.loading}
			role="progressbar"
			aria-label={t("loadingConversation")}
			aria-busy="true"
			data-transcript-loading=""
		>
			{LOADING_ANSWERS.map((lines, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the rows are a fixed list.
				<Fragment key={index}>
					<Message.Skeleton align="end" lines={1} />
					<Prose>
						<Text>
							<SkeletonText lines={lines} />
						</Text>
					</Prose>
				</Fragment>
			))}
		</div>
	);
}

/** A held conversation's rows in the list, with the feed's `withdraw` (with Send). */
function Conversation(props: HeldProps & { readonly withdraw: TranscriptShared["withdraw"] }) {
	const { t } = useMessages(messages);
	const { model, parts, session, conversation, withdraw } = props;
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const cards = useRegistry(ToolCards);
	const standalone = useMemo(() => standaloneTools(cards), [cards]);
	const [detail] = usePreference(DetailLevel);
	// Shared with the steps view at the same level: one build per commit.
	const committed = useMemo(
		() => sharedRows(model, items, cards, session, detail),
		[model, items, cards, session, detail],
	);
	// One per shown conversation (`Conversation` is keyed by it): the texts there as it opens show at once.
	const [reveals] = useState(() => new Reveals(openedTexts(committed, model.live.get("answer"))));
	const [waiting] = useState(() => new WaitingLines());
	// Before the rows render: an answer added at the end since the last render is written in.
	reveals.arrived(committed);
	// While a text on screen is still written in, the turn is not over for the reader: the list holds its end.
	const writing = useSyncExternalStore(reveals.subscribe, reveals.anyWriting);
	const keys = useMemo(() => new Set(committed.map((row) => row.key)), [committed]);
	// The edge row at least.
	const last = committed.at(-1)!;
	const tail = useTail(model.live, keys, last, standalone, detail);
	useArrivals(model, session, committed, cards);
	const busy = useSyncExternalStore(useSliceSubscribe(model.live, "busy"), () => model.live.get("busy"));
	// Whether the streaming answer has words: a boolean, so a token renders nothing here.
	const answering = useSyncExternalStore(useSliceSubscribe(model.live, "answer"), () => {
		const answer = model.live.get("answer");
		return answer !== undefined && streamingParts(answer).text;
	});
	// That row as the run's line while the agent works: a new object only when one of them changes. At detail 1 words
	// being written may still be a note of the run: its line goes on.
	const index = goingIndex(committed);
	const line = committed[index]!;
	const current = useMemo(() => goingRow(line, busy, answering && detail !== 1), [line, busy, answering, detail]);
	const rows = useMemo<readonly AnyRow[]>(
		() =>
			tail.length === 0 && current === line
				? committed
				: [...committed.slice(0, index), current, ...committed.slice(index + 1), ...tail],
		[committed, index, line, current, tail],
	);
	// The host's callbacks, read when used (an answer shown, a press): a new function each render of the host re-renders
	// no row. Written after each commit: a render React drops never reaches them.
	const host = useRef(props);
	useLayoutEffect(() => {
		host.current = props;
	});
	const [shown] = useState(() => new ShownTracker((at) => host.current.onShown?.(at)));
	useEffect(() => shown.listen(), [shown]);
	const quoting = props.onQuote !== undefined;
	const quote = useMemo(() => (quoting ? (q: Quote) => host.current.onQuote?.(q) : undefined), [quoting]);
	const picking = props.onPickModel !== undefined;
	const pickModel = useMemo(() => (picking ? () => host.current.onPickModel?.() : undefined), [picking]);
	const [pictures] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const pictureUrls = useMemo(() => new PictureUrls(model.feed), [model.feed]);
	useEffect(() => () => pictureUrls.close(), [pictureUrls]);
	// The viewer's focus on close when its picture's row left the list: the transcript's scroller.
	const scroller = useRef<HTMLElement | null>(null);
	const finalFocus = useCallback(() => scroller.current, []);
	const shared = useMemo<TranscriptShared>(
		() => ({
			model,
			feed: props.feed,
			session,
			conversation,
			shown,
			reveals,
			waiting,
			quote,
			pickModel,
			withdraw,
			pictures,
			pictureUrls,
		}),
		[
			model,
			props.feed,
			session,
			conversation,
			shown,
			reveals,
			waiting,
			quote,
			pickModel,
			withdraw,
			pictures,
			pictureUrls,
		],
	);
	const senders = useSenders(session);
	const mentions = useKnownMentions(session, conversation, items);
	// One per shown conversation: `Conversation` is keyed by it.
	const [paths] = useState(() => new PathMentions());
	const shownAs = `${session}/${conversation}`;
	const heights = useMemo(() => parts.heights.of(shownAs), [parts.heights, shownAs]);
	// Shown once committed: a render React drops keeps nothing and drops no other conversation's heights.
	useLayoutEffect(() => parts.heights.shown(shownAs, heights), [parts.heights, shownAs, heights]);
	const { estimator } = parts;
	// Each row's estimable, made once per row object (rows are kept while unchanged): a layout after each commit asks
	// for every row not measured yet, and would read their texts again. A streaming or queued row's text changes under
	// one object: made anew each time.
	const estimables = useMemo(() => new WeakMap<AnyRow, Estimable>(), []);
	const estimableOf = useCallback(
		(row: AnyRow) => {
			if (row.kind === "streaming" || row.kind === "queued") return estimable(row, model);
			let known = estimables.get(row);
			if (known === undefined) {
				known = estimable(row, model);
				estimables.set(row, known);
			}
			return known;
		},
		[estimables, model],
	);
	const estimate = useCallback((row: AnyRow) => estimator.estimate(estimableOf(row)), [estimator, estimableOf]);
	const measured = useCallback(
		(row: AnyRow, height: number) => estimator.learn(estimableOf(row), height),
		[estimator, estimableOf],
	);
	const renderRow = useCallback((row: AnyRow) => <RowView row={row} />, []);
	const { overlap } = useAction(props.feed);
	const onEarlier = useCallback(() => model.loadEarlier(overlap), [model, overlap]);
	return (
		<TranscriptContext value={shared}>
			<SendersContext value={senders}>
				<KnownMentionsContext value={mentions}>
					<PathMentionsContext value={paths}>
						<ChipsProvider>
							<ConversationPathReader paths={paths} where={mentions.where} />
							<PictureViewer handle={pictures} urls={pictureUrls} finalFocus={finalFocus} />
							{/* A named region (a labelled `section`), never a live region (`role="log"`): Elanor's Ticker and
					    Marker announce a run's line and a marker themselves, and inside a live region they would be read
					    twice. */}
							<section
								className={styles.transcript}
								aria-label={t("sessionView")}
								data-transcript={conversation}
							>
								<VirtualList
									rows={rows}
									heights={heights}
									estimate={estimate}
									measured={measured}
									renderRow={renderRow}
									holding={busy || writing}
									onEarlier={onEarlier}
									toEndLabel={t("toEnd")}
									scrollerRef={(element) => {
										scroller.current = element;
										shown.root(element);
										if (element !== null) estimator.resize(element.clientWidth);
									}}
								/>
							</section>
						</ChipsProvider>
					</PathMentionsContext>
				</KnownMentionsContext>
			</SendersContext>
		</TranscriptContext>
	);
}

/**
 * Tells each card with `arrived` of its calls that end while this transcript is shown (`Arrivals`), with the reader and
 * the session area around it, both read when a call ends.
 */
function useArrivals(
	model: ConversationModel,
	session: SessionId,
	committed: readonly Row[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
): void {
	const me = useMe();
	const side = useSessionSide();
	const latest = useRef({ me, side, cards });
	useLayoutEffect(() => {
		latest.current = { me, side, cards };
	});
	const arrivals = useMemo(
		() =>
			new Arrivals(
				session,
				(tool) => latest.current.cards?.get(tool)?.value.card.arrived !== undefined,
				(call) => {
					const { me: reader, side: around, cards: now } = latest.current;
					now?.get(call.name)?.value.card.arrived?.(call, {
						reader: reader?.kind === "person" ? reader.person : undefined,
						side: around,
					});
				},
			),
		[session],
	);
	useLayoutEffect(() => arrivals.refs(callsOf(committed)), [arrivals, committed]);
	useEffect(() => {
		const { live } = model;
		// What is there when the transcript comes was never seen running.
		arrivals.items(model.items());
		arrivals.live(live.get("slots"), live.get("nested"));
		const onLive = () => arrivals.live(live.get("slots"), live.get("nested"));
		const stops = [
			model.subscribe(() => arrivals.items(model.items())),
			live.subscribe("slots", onLive),
			live.subscribe("nested", onLive),
		];
		return () => {
			for (const stop of stops) stop();
		};
	}, [model, arrivals]);
}

/** The committed rows' calls, by call id. */
function callsOf(rows: readonly Row[]): ReadonlyMap<string, CallRef> {
	const calls = new Map<string, CallRef>();
	for (const row of rows) {
		if (row.kind === "activity") {
			for (const step of row.steps) if (step.kind === "call") calls.set(step.call.toolCall, step.call);
		} else if (row.kind === "call" || row.kind === "step" || row.kind === "nested")
			calls.set(row.call.toolCall, row.call);
	}
	return calls;
}

/** The live tail's rows, a new array only when its rows come or go (not per token). */
function useTail(
	live: LiveStore,
	committed: ReadonlySet<string>,
	last: Row,
	standalone: ReadonlySet<string>,
	detail: Detail,
): readonly TailRow[] {
	const previous = useRef<readonly TailRow[]>([]);
	const subscribe = useCallback(
		(listener: () => void) => {
			const keys = ["answer", "queued", "compactions", "failure", "busy"] as const;
			// A running script's calls come and go with its nested slots: followed only where a tool is standalone.
			const stops = (standalone.size === 0 ? keys : [...keys, "nested" as const]).map((key) =>
				live.subscribe(key, listener),
			);
			return () => {
				for (const stop of stops) stop();
			};
		},
		[live, standalone],
	);
	return useSyncExternalStore(subscribe, () => {
		const rows = tailRows(
			{
				answer: live.get("answer"),
				busy: live.get("busy"),
				failure: live.get("failure"),
				compactions: live.get("compactions"),
				queued: live.get("queued"),
				nested: live.get("nested"),
			},
			committed,
			last,
			standalone,
			detail,
			previous.current,
		);
		previous.current = rows;
		return rows;
	});
}

/** What the estimator reads of `row`: its kind, its text's length, its images. */
function estimable(row: AnyRow, model: ConversationModel): Estimable {
	switch (row.kind) {
		case "user": {
			const { content } = saidOf(row.entry, row.entry.model?.[0]?.content);
			return { kind: row.kind, chars: textOf(content).length, images: imagesOf(content) };
		}
		case "entry": {
			const content = contentOf(row.entry);
			return { kind: row.kind, chars: textOf(content).length, images: imagesOf(content) };
		}
		case "answer":
			return { kind: row.kind, chars: answerOf(row.entry.model![0] as AssistantMessage).text.length, images: [] };
		case "streaming": {
			// Its text so far, as an answer's: the estimator learns from each frame's height, which grows with the text
			// (its thinking is its run's line).
			const partial = model.live.get("answer");
			const chars = partial === undefined ? 0 : answerOf(partial as unknown as AssistantMessage).text.length;
			return { kind: row.kind, chars, images: [] };
		}
		case "queued": {
			const input = model.live.get("queued").find((each) => each.id === row.item);
			return { kind: row.kind, chars: textOf(saidOf(input?.entry, input?.content).content).length, images: [] };
		}
		default:
			return { kind: row.kind, chars: 0, images: [] };
	}
}
