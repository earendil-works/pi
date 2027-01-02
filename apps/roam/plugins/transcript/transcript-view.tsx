// The `Transcript` component (target §18): a session's conversation as rows in its list, newest at the bottom.
// Committed rows are built only when the items change (a commit, a page, the detail level), the live tail only when its
// rows come or go. It writes no read mark. Mounted, it warms the page's code colors, so a step opened later colors on
// its first paint.

import { Button, ImageViewer, Message, Prose, SkeletonText, Text } from "@earendil-works/elanor-react";
import type { EntryId } from "@earendil-works/pi-durable";
import { type Context, reportError, type SessionId, type TableItem, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AssistantMessage,
	type EntryRecord,
	ErrorLine,
	type Held,
	useAction,
	useComponent,
	useMessages,
	useRegistry,
	useScreenId,
	useWarmCodeColors,
} from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	Fragment,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { KnownMentionsContext } from "./answer-chips.tsx";
import { isLong } from "./answer-parts.ts";
import { Arrivals } from "./arrivals.ts";
import { type Standalone, standaloneTools } from "./cards.ts";
import column from "./column.module.css";
import { InColumn } from "./column.tsx";
import { sharedRows } from "./committed-rows.ts";
import { answerOf } from "./content.ts";
import {
	AnswerFoot,
	MessageFoot,
	type Quote,
	RunHead,
	RunLine,
	SenderLine,
	type ToolCardEntry,
	ToolCards,
	type TranscriptProps,
	useSessionSide,
} from "./contract.web.ts";
import { useConversationHold } from "./conversation-hold.ts";
import type { ConversationModel, ConversationModels } from "./conversation-model.ts";
import { type Detail, DetailLevel } from "./detail.ts";
import { type HandedShown, useHandedSends } from "./handed-sends.tsx";
import { WaitingLines } from "./in-place.ts";
import { useKnownMentions } from "./known-mentions.ts";
import listStyles from "./list/plain-list.module.css";
import { PlainList } from "./list/plain-list.tsx";
import type { LiveStore } from "./live-store.ts";
import { ChipsProvider } from "./mention-chip.tsx";
import { useCopyWithMentions } from "./mention-copy.ts";
import { MessageSenderLine } from "./message-sender.tsx";
import { messages } from "./messages.ts";
import { PathMentions, PathMentionsContext } from "./path-mentions.ts";
import { ConversationPathReader } from "./path-reader.tsx";
import { PictureUrls } from "./picture-urls.ts";
import { type PictureItem, PictureViewer } from "./picture-viewer.tsx";
import { openedTexts, Reveals } from "./reveals.ts";
import { RowCache } from "./row-cache.ts";
import { AnswerFootImpl } from "./rows/answer-foot.tsx";
import { StartEdge } from "./rows/edge-row.tsx";
import { HandedRow } from "./rows/handed-row.tsx";
import { RowView } from "./rows/row-view.tsx";
import { BuiltInRunLine } from "./rows/run-row.tsx";
import {
	type AnyRow,
	anchoredEntry,
	type CallRef,
	goingIndex,
	goingRow,
	messageEntry,
	type Row,
	type RunHeadRow,
	scrollAnchor,
	scrollAnchorAlias,
	streamingParts,
	type TailRow,
	tailRows,
	withRunHeads,
} from "./rows.ts";
import { SendersContext, useSenders } from "./senders.ts";
import { ShownTracker } from "./shown.ts";
import { StepsSheet } from "./steps-sheet.tsx";
import styles from "./transcript.module.css";
import { TranscriptContext, type TranscriptShared, useSliceSubscribe } from "./transcript-context.ts";

/** What the page facet gives every transcript: the models of the held feeds and the visits' reveals. */
export type TranscriptParts = {
	readonly models: ConversationModels;
	readonly visits: Map<string, RevealVisit>;
};

/** The transcript of a session's conversation (see the file's head). */
export function TranscriptView(props: TranscriptProps & { readonly parts: TranscriptParts }) {
	const { t } = useMessages(messages);
	// Its steps' code (a script, a read file, an edit) then colors on its first paint.
	useWarmCodeColors();
	const hold = useConversationHold(props.parts.models, props.session, props.conversation);
	// The reader's messages handed into it on their way (a new session's first one): shown while it loads too.
	const handed = useHandedSends(props.session, props.conversation);
	switch (hold.kind) {
		// No conversation yet holds nothing: the loading rows, or the messages on their way into it.
		case "loading":
			return handed.length === 0 ? <Loading /> : <HandedWhileLoading handed={handed} />;
		case "unavailable":
			if (props.revealEntry !== undefined) return <MessageUnavailable />;
			return (
				<InColumn>
					<Text className={styles.denied} data-transcript-denied="">
						{hold.why ?? t("denied")}
					</Text>
				</InColumn>
			);
		case "failed":
			return <Failed error={hold.error} />;
		case "ready":
			return (
				<HeldConversation
					{...props}
					conversation={hold.conversation}
					model={hold.model}
					feed={hold.feed}
					handed={handed}
				/>
			);
	}
}

/** What a held conversation's parts take: a known conversation, the transcript's parts, its feed and its model. */
type HeldProps = TranscriptProps & {
	readonly conversation: ConversationKey;
	readonly parts: TranscriptParts;
	readonly feed: Held<typeof AgentConversation>;
	readonly model: ConversationModel;
	readonly handed: readonly HandedShown[];
};

type RevealVisit = {
	readonly placement: NonNullable<TranscriptProps["revealPlacement"]>;
	readonly kind: "pending" | "placed";
};

type MessageRequest = {
	readonly entry: EntryId;
	readonly attempt: number;
	readonly resume: boolean;
	isPlaced(): boolean;
	placed(): void;
};

/** Twice the browser's usual history, like the Chrome scroller's record. */
const KEPT_VISITS = 100;

/**
 * A held conversation: a skeleton until its first view arrives, its rows then; a key of no conversation says so, a
 * watch that failed too, with Retry.
 */
function HeldConversation(props: HeldProps) {
	const { t } = useMessages(messages);
	const { model } = props;
	const { overlap } = useAction(props.feed);
	const state = useSyncExternalStore(model.subscribe, () => model.state());
	const {
		revealEntry,
		revealPlacement: placement = "main",
		session,
		conversation,
		parts: { visits },
	} = props;
	const screen = useScreenId();
	const visitKey = revealEntry === undefined ? undefined : `${screen}/${session}/${conversation}/${revealEntry}`;
	const [attempt, retry] = useState(0);
	const request = useMemo<MessageRequest | undefined>(() => {
		if (visitKey === undefined || revealEntry === undefined) return undefined;
		const previous = visits.get(visitKey);
		return {
			entry: revealEntry,
			attempt,
			resume: previous !== undefined && (previous.kind === "pending" || previous.placement !== placement),
			isPlaced: () => {
				const visit = visits.get(visitKey);
				return visit?.kind === "placed" && visit.placement === placement;
			},
			placed: () => {
				visits.set(visitKey, { placement, kind: "placed" });
			},
		};
	}, [revealEntry, visitKey, visits, placement, attempt]);
	// Back to a pending visit still owes a jump. Switching the conversation between main and side takes the same
	// visit to a different scroller, so the old scroller's placement does not count there.
	useLayoutEffect(() => {
		if (visitKey === undefined) return;
		const previous = visits.get(visitKey);
		visits.delete(visitKey);
		visits.set(visitKey, previous?.placement === placement ? previous : { placement, kind: "pending" });
		if (visits.size > KEPT_VISITS) visits.delete(visits.keys().next().value!);
	}, [visitKey, visits, placement]);
	const run = useEffectEvent(overlap);
	const [reveal, setReveal] = useState<{
		readonly model: ConversationModel;
		readonly request: MessageRequest;
		readonly kind: "found" | "missing" | "failed";
	}>();
	const answer = reveal?.model === model && reveal.request === request ? reveal.kind : undefined;
	const pending = request !== undefined && answer === undefined;
	const [shown, setShown] = useState<ConversationModel>();
	useLayoutEffect(() => {
		if (state === "ready" && (request === undefined || answer === "found")) setShown(model);
	}, [model, state, request, answer]);
	useLayoutEffect(() => {
		if (state !== "ready" || request === undefined || answer !== undefined) return;
		const abort = new AbortController();
		void run((ctx) => model.reveal(request.entry, withAbortSignal(abort.signal, ctx))).then((result) => {
			if (abort.signal.aborted) return;
			if (result.kind === "failed") reportError("transcript: revealed entry", result.error);
			setReveal({ model, request, kind: result.kind === "done" ? (result.value ? "found" : "missing") : "failed" });
		});
		return () => abort.abort();
	}, [model, request, state, answer]);
	// Send's `withdraw`: the reference's own method, one function while Send stays.
	const taker = props.feed.can.send?.withdraw;
	const withdraw = useMemo(() => taker && ((item: number, ctx: Context) => taker({ item }, ctx)), [taker]);
	switch (state) {
		case "waiting":
			return props.handed.length === 0 ? <Loading /> : <HandedWhileLoading handed={props.handed} />;
		case "missing":
			if (props.revealEntry !== undefined) return <MessageUnavailable />;
			return (
				<InColumn>
					<Text className={styles.denied} data-transcript-missing="">
						{t("missing")}
					</Text>
				</InColumn>
			);
		case "failed":
			return <Failed error={t("conversationFailed")} onRetry={() => model.retry(overlap)} />;
		case "ready":
			if (pending && shown !== model) return <Loading />;
			if (answer === "missing") return <MessageUnavailable />;
			if (answer === "failed") return <Failed error={t("revealFailed")} onRetry={() => retry((n) => n + 1)} />;
			// One per conversation: a host that shows another one in the same place starts its rows, list and shown
			// answers over (a newer answer shown elsewhere never hides this one's).
			return (
				<Conversation
					key={`${props.session}/${props.conversation}`}
					{...props}
					request={request}
					pending={pending}
					withdraw={withdraw}
				/>
			);
	}
}

function MessageUnavailable() {
	const { t } = useMessages(messages);
	return (
		<InColumn>
			<Text className={styles.denied} data-transcript-message-unavailable="" role="status">
				{t("messageUnavailable")}
			</Text>
		</InColumn>
	);
}

/** The conversation couldn't be had: why, and Retry where trying again may help. */
function Failed({ error, onRetry }: { readonly error: string; readonly onRetry?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<InColumn>
			<div className={styles.failed} data-transcript-failed="">
				<ErrorLine text={error} />
				{onRetry === undefined ? null : (
					<Button data-transcript-retry="" density="compact" hierarchy="secondary" onClick={onRetry}>
						{t("retry")}
					</Button>
				)}
			</div>
		</InColumn>
	);
}

/**
 * A conversation in its simplest shape while it loads: a question of one line, then an answer of this many lines, three
 * times; it ends with an answer, as the transcript opens at its end.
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
		<InColumn>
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
		</InColumn>
	);
}

/**
 * The reader's messages handed into a conversation still loading (a new session's: nothing before them), in place of
 * the loading rows: laid out as the list will draw them once the conversation is held (its scroller, column and rows,
 * the start's edge first), so nothing moves when it takes over.
 */
function HandedWhileLoading({ handed }: { readonly handed: readonly HandedShown[] }) {
	return (
		<div className={`${listStyles.list} ${column.host}`} data-transcript-handed="">
			<div className={listStyles.scroller}>
				<div className={`${listStyles.content} ${column.column}`}>
					<div className={listStyles.row}>
						<StartEdge />
					</div>
					{handed.map((each) => (
						<div className={listStyles.row} key={each.id}>
							<HandedRow id={each.id} />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

/** Handed send `shown`'s row in the list, keyed by its send. */
function handedRow(shown: HandedShown): TailRow {
	return { kind: "handed", key: `h:${shown.id}`, id: shown.id };
}

/** The growing answer, run and tool outputs stay off the settled rows' layers. */
function settled(row: AnyRow): boolean {
	switch (row.kind) {
		case "streaming":
		case "working":
		case "compacting":
		case "live-nested":
			return false;
		case "activity":
			return row.state === "settled";
		case "call":
		case "step":
			return row.call.result !== undefined;
		case "results":
			return row.results[0]?.call.result !== undefined;
		default:
			return true;
	}
}

/**
 * What a list that lets far rows go or sets long ones apart asks of a row besides: whether all of it is ours, words
 * nobody works in (`mayRest`), and whether it is too long to share a layer. What a plugin draws is never let go: its own
 * entries and cards, and a row with a part it replaced (what it puts into a row of ours the list sees itself,
 * `list/plugin-parts.ts`). A long answer stays too: its parts go one by one (`AnswerParts`).
 */
function useResting(): { readonly mayRest: (row: AnyRow) => boolean; readonly ownLayer: (row: AnyRow) => boolean } {
	const answers = useComponent(AnswerFoot) === AnswerFootImpl;
	const lines = useComponent(RunLine) === BuiltInRunLine;
	const sender = useComponent(SenderLine) === MessageSenderLine;
	const said = useComponent(MessageFoot) === undefined && sender;
	return useMemo(() => {
		const mayRest = (row: AnyRow): boolean => {
			switch (row.kind) {
				case "answer":
					return answers && !isLongAnswer(row);
				case "activity":
					return lines && settled(row);
				case "user":
					return said;
				case "thought":
				case "marker":
					return true;
				default:
					return false;
			}
		};
		return { mayRest, ownLayer: isLongAnswer };
	}, [answers, lines, said]);
}

const long = new WeakMap<EntryRecord, boolean>();

/** Whether `row` is a committed answer that may be in several parts. */
function isLongAnswer(row: AnyRow): boolean {
	if (row.kind !== "answer") return false;
	let is = long.get(row.entry);
	if (is === undefined) {
		// SAFETY: a committed answer's entry holds its assistant message.
		is = isLong(answerOf(row.entry.model![0] as AssistantMessage).text);
		long.set(row.entry, is);
	}
	return is;
}

/** A held conversation's rows in the list, with the feed's `withdraw` (with Send). */
function Conversation(
	props: HeldProps & {
		readonly withdraw: TranscriptShared["withdraw"];
		readonly request: MessageRequest | undefined;
		readonly pending: boolean;
	},
) {
	const { t } = useMessages(messages);
	const { model, parts, session, conversation, withdraw } = props;
	const { request, pending } = props;
	const revealEntry = pending ? undefined : request?.entry;
	// The outgoing frame can remain drawn after the exact route has left it. Placing or dropping an address
	// cannot count as scrolling earlier in that frame.
	const [addressed, setAddressed] = useState(false);
	if (request !== undefined && !addressed) setAddressed(true);
	const deferEarlier = addressed || request !== undefined;
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const sparse = useSyncExternalStore(model.subscribe, () => model.loadGapsManually());
	const loadGapsManually = deferEarlier || sparse;
	const cards = useRegistry(ToolCards);
	const standalone = useMemo(() => standaloneTools(cards), [cards]);
	const [detail] = usePreference(DetailLevel);
	// Shared with the steps view at the same level: one build per commit.
	const committed = useMemo(
		() => sharedRows(model, items, cards, session, detail, revealEntry),
		[model, items, cards, session, detail, revealEntry],
	);
	const revealRow = useMemo(() => {
		if (revealEntry === undefined) return undefined;
		const row = committed.find((row) => messageEntry(row) === revealEntry);
		return row === undefined ? undefined : scrollAnchor(row);
	}, [committed, revealEntry]);
	const reveal = useMemo(
		() => (request === undefined ? undefined : { visit: request, key: revealRow }),
		[revealRow, request],
	);
	// One per shown conversation (`Conversation` is keyed by it): the texts there as it opens show at once.
	const [reveals] = useState(() => new Reveals(openedTexts(committed, model.live.get("answer"))));
	const [waiting] = useState(() => new WaitingLines());
	// Before the rows render: an answer added at the end since the last render is written in.
	reveals.arrived(committed);
	const keys = useMemo(() => {
		const held = new Set(committed.map((row) => row.key));
		for (const row of committed) {
			// A duplicate timestamp gives the committed row an entry-specific key. Still suppress its live twin.
			if (row.kind === "answer") held.add(row.streamingKey);
		}
		return held;
	}, [committed]);
	// The edge row at least.
	const last = committed.at(-1)!;
	const tail = useTail(model.live, keys, last, standalone, detail);
	useArrivals(model, session, committed, cards);
	const busy = useSyncExternalStore(useSliceSubscribe(model.live, "busy"), () => model.live.get("busy"));
	// The answer's foot comes with its last letter, often after the run ends. Standing on its end before
	// then, the list would move a reader further up by the height of the foot.
	const writing = useSyncExternalStore(reveals.subscribe, reveals.anyWriting);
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
	const { handed } = props;
	const hasRunHead = useComponent(RunHead) !== undefined;
	const [heads] = useState(() => new RowCache<RunHeadRow>());
	const rows = useMemo<readonly AnyRow[]>(() => {
		const shown =
			tail.length === 0 && current === line
				? committed
				: [...committed.slice(0, index), current, ...committed.slice(index + 1), ...tail];
		const all = handed.length === 0 ? shown : [...shown, ...handed.map(handedRow)];
		return hasRunHead ? withRunHeads(all, heads) : all;
	}, [committed, index, line, current, tail, handed, hasRunHead, heads]);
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
	const [pictures] = useState(() => ImageViewer.createHandle<PictureItem>());
	const pictureUrls = useMemo(() => new PictureUrls(model.feed), [model.feed]);
	useEffect(() => () => pictureUrls.close(), [pictureUrls]);
	// The viewer's focus on close when its picture's row left the list: the transcript's scroller.
	const scroller = useRef<HTMLElement | null>(null);
	useCopyWithMentions(scroller);
	const finalFocus = useCallback(() => scroller.current, []);
	const shared = useMemo<TranscriptShared>(
		() => ({
			model,
			deferEarlier,
			loadGapsManually,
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
			deferEarlier,
			loadGapsManually,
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
	const resting = useResting();
	const renderRow = useCallback((row: AnyRow, visit: object | undefined) => <RowView row={row} expand={visit} />, []);
	const { overlap } = useAction(props.feed);
	const onEarlier = useCallback(() => model.loadEarlier(overlap), [model, overlap]);
	const restoreAnchor = useCallback(
		(key: string, signal: AbortSignal) => {
			const entry = anchoredEntry(key);
			if (entry === undefined) return false;
			void overlap((ctx) => model.reveal(entry, withAbortSignal(signal, ctx))).then((result) => {
				if (result.kind === "failed" && !signal.aborted) reportError("transcript: restored entry", result.error);
			});
			return true;
		},
		[model, overlap],
	);
	if (revealEntry !== undefined && revealRow === undefined) return <MessageUnavailable />;
	return (
		<TranscriptContext value={shared}>
			<SendersContext value={senders}>
				<KnownMentionsContext value={mentions}>
					<PathMentionsContext value={paths}>
						<ChipsProvider>
							<ConversationPathReader paths={paths} where={mentions.where} />
							<PictureViewer handle={pictures} urls={pictureUrls} finalFocus={finalFocus} />
							<StepsSheet session={session} models={parts.models}>
								{/* A named region (a labelled `section`), never a live region (`role="log"`): Elanor's Ticker and
					    Marker announce a run's line and a marker themselves, and inside a live region they would be read
					    twice. */}
								<section
									className={styles.transcript}
									aria-label={t("sessionView")}
									data-transcript={conversation}
								>
									{pending ? <Text role="status">{t("findingMessage")}</Text> : null}
									<PlainList
										rows={rows}
										renderRow={renderRow}
										settled={settled}
										{...resting}
										anchorOf={scrollAnchor}
										anchorAliasOf={scrollAnchorAlias}
										restoreAnchor={restoreAnchor}
										reveal={reveal}
										deferEarlier={deferEarlier}
										earlier={committed[0]?.kind === "edge" && committed[0].more}
										growing={busy || writing}
										onEarlier={onEarlier}
										toEndLabel={t("toEnd")}
										scrollerRef={(element) => {
											scroller.current = element;
											shown.root(element);
										}}
									/>
								</section>
							</StepsSheet>
						</ChipsProvider>
					</PathMentionsContext>
				</KnownMentionsContext>
			</SendersContext>
		</TranscriptContext>
	);
}

/**
 * Tells each card with `arrived` of its calls that end while this transcript is shown (`Arrivals`), with the session
 * area around it, read when a call ends.
 */
function useArrivals(
	model: ConversationModel,
	session: SessionId,
	committed: readonly Row[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
): void {
	const side = useSessionSide();
	const latest = useRef({ side, cards });
	useLayoutEffect(() => {
		latest.current = { side, cards };
	});
	const arrivals = useMemo(
		() =>
			new Arrivals(
				session,
				(tool) => latest.current.cards?.get(tool)?.value.card.arrived !== undefined,
				(call) => {
					const { side: around, cards: now } = latest.current;
					now?.get(call.name)?.value.card.arrived?.(call, { side: around });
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
	standalone: Standalone,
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
