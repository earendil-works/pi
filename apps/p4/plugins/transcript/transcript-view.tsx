// The `Transcript` component (target §18): a session's conversation as rows, newest at the bottom, in the virtual
// list. It holds the conversation's feed through `useHeld` (the composer shares the same reference), takes the page's
// model of it (the transcript Durable gives, the live slices), and builds the committed rows only when the items change
// (a commit, a page), the live tail only when its rows come or go. It reports the newest answer shown (`onShown`) and
// writes no read mark. Without Read it says so; while the feed loads, a skeleton.

import { Message, Prose, SkeletonText, Text } from "@earendil-works/elanor-react";
import { AgentConversation, type ConversationKey, type SessionId, withTicks } from "@earendil-works/p4/v1";
import {
	type AssistantMessage,
	useHeld,
	useLive,
	useMessages,
	usePageState,
	useRefState,
} from "@earendil-works/p4/v1/web";
import { Fragment, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { answerOf, contentOf, imagesOf, saidOf, textOf } from "./content.ts";
import type { Quote, TranscriptProps } from "./contract.web.ts";
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";
import type { Estimable, RowEstimator } from "./list/estimate.ts";
import type { KeptHeights } from "./list/heights.ts";
import { VirtualList } from "./list/virtual-list.tsx";
import type { LiveStore } from "./live-store.ts";
import { ChipsProvider } from "./mention-chip.tsx";
import { messages } from "./messages.ts";
import { transcriptPlugin } from "./plugin.ts";
import { RowCache } from "./row-cache.ts";
import { RowView } from "./rows/row-view.tsx";
import { type AnyRow, CallCache, committedRows, type Row, type TailRow, tailRows } from "./rows.ts";
import { SendersContext, useSenders } from "./senders.ts";
import { ShownTracker } from "./shown.ts";
import styles from "./transcript.module.css";
import { TranscriptContext, type TranscriptShared } from "./transcript-context.ts";

/** What the page facet gives every transcript: the models of the held feeds, the kept heights, the estimator. */
export type TranscriptParts = {
	readonly models: ConversationModels;
	readonly heights: KeptHeights;
	readonly estimator: RowEstimator;
};

/** The transcript of a session's conversation (see the file's head). */
export function TranscriptView(props: TranscriptProps & { readonly parts: TranscriptParts }) {
	const { t } = useMessages(messages);
	const ref = useHeld(AgentConversation, { session: props.session, conversation: props.conversation });
	const live = useLive(ref);
	const state = useRefState(ref);
	const reader = withTicks(live, "read");
	if (reader !== undefined) {
		// Read gives `view`, `entries` and `image`: the parts of the feed the model uses.
		const model = props.parts.models.of(reader as unknown as FeedRef);
		return <Held {...props} model={model} />;
	}
	if (state?.kind === "failed" || (live !== undefined && reader === undefined)) {
		return (
			<Text className={styles.denied} data-transcript-denied="">
				{t("denied")}
			</Text>
		);
	}
	return <Loading />;
}

/** A held conversation: a skeleton until its first view arrives, its rows then; a key of no conversation says so. */
function Held(props: TranscriptProps & { readonly parts: TranscriptParts; readonly model: ConversationModel }) {
	const { t } = useMessages(messages);
	const state = useSyncExternalStore(props.model.subscribe, () => props.model.state());
	switch (state) {
		case "waiting":
			return <Loading />;
		case "missing":
			return (
				<Text className={styles.denied} data-transcript-missing="">
					{t("missing")}
				</Text>
			);
		case "ready":
			// One per conversation: a host that shows another one in the same place starts its rows, list and shown
			// answers over (a newer answer shown elsewhere never hides this one's; Astra, recheck of dd8ebf53b).
			return <Conversation key={`${props.session}/${props.conversation}`} {...props} />;
	}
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

/** No activity opened. */
const NO_OPEN: ReadonlySet<string> = new Set();

const OPEN = transcriptPlugin.id("open");

/**
 * The page-state key of the activities opened in `session`'s `conversation`: page state is shared by every plugin, so
 * the key starts with the plugin's name; a session's id (a UUID) and a conversation's key (decimal) hold no `:`.
 */
function openKey(session: SessionId, conversation: ConversationKey): string {
	return `${OPEN}:${session}:${conversation}`;
}

/** A held conversation's rows in the list. */
function Conversation(props: TranscriptProps & { readonly parts: TranscriptParts; readonly model: ConversationModel }) {
	const { t } = useMessages(messages);
	const { model, parts, session, conversation } = props;
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const [open, setOpen] = usePageState(openKey(session, conversation), NO_OPEN);
	const caches = useRef<{ rows: RowCache<Row>; calls: CallCache } | undefined>(undefined);
	caches.current ??= { rows: new RowCache(), calls: new CallCache() };
	const committed = useMemo(
		() => committedRows(items, open, caches.current!.rows, caches.current!.calls),
		[items, open],
	);
	const keys = useMemo(() => new Set(committed.map((row) => row.key)), [committed]);
	const tail = useTail(model.live, keys);
	const rows = useMemo<readonly AnyRow[]>(
		() => (tail.length === 0 ? committed : [...committed, ...tail]),
		[committed, tail],
	);
	const busy = useSyncExternalStore(
		(listener) => model.live.subscribe("busy", listener),
		() => model.live.get("busy"),
	);
	const onShown = useRef(props.onShown);
	onShown.current = props.onShown;
	const shown = useMemo(() => new ShownTracker((at) => onShown.current?.(at)), []);
	// The host's quote, read when pressed: a new function each render of the host re-renders no row.
	const onQuote = useRef(props.onQuote);
	onQuote.current = props.onQuote;
	const quoting = props.onQuote !== undefined;
	const quote = useMemo(() => (quoting ? (q: Quote) => onQuote.current?.(q) : undefined), [quoting]);
	// The host's model pick, read when pressed, as the quote.
	const onPickModel = useRef(props.onPickModel);
	onPickModel.current = props.onPickModel;
	const picking = props.onPickModel !== undefined;
	const pickModel = useMemo(() => (picking ? () => onPickModel.current?.() : undefined), [picking]);
	useEffect(() => () => shown.close(), [shown]);
	const toggle = useCallback(
		(key: string, opened: boolean) => {
			const next = new Set(open);
			if (opened) next.add(key);
			else next.delete(key);
			setOpen(next);
		},
		[open, setOpen],
	);
	const shared = useMemo<TranscriptShared>(
		() => ({ model, session, conversation, toggle, shown, quote, pickModel }),
		[model, session, conversation, toggle, shown, quote, pickModel],
	);
	const senders = useSenders(session);
	const heights = useMemo(
		() => parts.heights.of(`${session}/${conversation}`),
		[parts.heights, session, conversation],
	);
	const { estimator } = parts;
	const estimate = useCallback((row: AnyRow) => estimator.estimate(estimable(row, model)), [estimator, model]);
	const measured = useCallback(
		(row: AnyRow, height: number) => estimator.learn(estimable(row, model), height),
		[estimator, model],
	);
	const renderRow = useCallback((row: AnyRow) => <RowView row={row} />, []);
	const onEarlier = useCallback(() => model.loadEarlier(), [model]);
	return (
		<TranscriptContext value={shared}>
			<SendersContext value={senders}>
				<ChipsProvider>
					<div
						className={styles.transcript}
						role="log"
						aria-label={t("sessionView")}
						data-transcript={conversation}
					>
						<VirtualList
							rows={rows}
							heights={heights}
							estimate={estimate}
							measured={measured}
							renderRow={renderRow}
							holding={busy}
							onEarlier={onEarlier}
							jumpLabel={t("jump")}
							scrollerRef={(element) => {
								shown.root(element);
								if (element !== null) estimator.resize(element.clientWidth);
							}}
						/>
					</div>
				</ChipsProvider>
			</SendersContext>
		</TranscriptContext>
	);
}

/** The live tail's rows, a new array only when its rows come or go (not per token). */
function useTail(live: LiveStore, committed: ReadonlySet<string>): readonly TailRow[] {
	const previous = useRef<readonly TailRow[]>([]);
	const subscribe = useCallback(
		(listener: () => void) => {
			const stops = (["answer", "queued", "compactions", "failure", "busy"] as const).map((key) =>
				live.subscribe(key, listener),
			);
			return () => {
				for (const stop of stops) stop();
			};
		},
		[live],
	);
	return useSyncExternalStore(subscribe, () => {
		const rows = tailRows(
			{
				answer: live.get("answer"),
				busy: live.get("busy"),
				failure: live.get("failure"),
				compactions: live.get("compactions"),
				queued: live.get("queued"),
			},
			committed,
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
			// Its text so far, as an answer's: the estimator learns from each frame's height, which grows with the text (the
			// thinking is folded under "Thought").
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
