// The transcript pane of a session's view: a session's conversation. It holds the session's `Transcript` (the worker's
// one object per conversation, starting the worker), shows the window of entries with "Load earlier" before it and the
// running answer and the queued messages after it (Read), and the composer on the entries' column (Send; its stop
// button with Stop, while a run is under way). Kept at the bottom while the reader is there.

import { Button } from "@earendil-works/elanor-react";
import { Me, type MessagesOf, type RefState, Transcript, type Translator, withGranted } from "@earendil-works/p3/v1";
import type { ConversationView, InboxState, LiveState } from "@earendil-works/p3/v1/web";
import { useHold, useLive, useMessages, useRefState, useWatch } from "@earendil-works/p3/v1/web";
import { useLayoutEffect, useMemo, useRef } from "react";
import { MessageComposer } from "./composer.tsx";
import { type EntriesReader, useEarlier } from "./earlier.ts";
import { Entries } from "./entries.tsx";
import { messages } from "./messages.ts";
import type { QueuedInput, Senders } from "./person-message.tsx";
import { usePersonNames } from "./person-names.ts";
import styles from "./transcript-pane.module.css";

/** Session `session`'s conversation, as the caller's ticks on the session let them read it, send and stop. */
export function TranscriptPane(props: { readonly session: string }) {
	const ref = useHold(Transcript, { session: props.session });
	const live = useLive(ref);
	const reader = withGranted(live, "view", "entries");
	const sender = withGranted(live, "send");
	const stopper = withGranted(live, "stop");
	const state = useRefState(ref);
	// The worker sends Durable's conversation view as it is (`null` until it arrived).
	const view = (useWatch(reader?.view) ?? undefined) as ConversationView | null | undefined;
	// Its items are Durable's entries, as the worker read them.
	const read = useMemo<EntriesReader | undefined>(
		() =>
			reader === undefined ? undefined : (query, ctx) => reader.entries(query, ctx) as ReturnType<EntriesReader>,
		[reader],
	);
	const earlier = useEarlier(read, view ?? undefined);
	// Same array while neither part changes, so a streamed piece of the answer re-renders no entry row (see `Entries`).
	const windowed = view?.entries;
	const entries = useMemo(() => [...earlier.entries, ...(windowed ?? [])], [earlier.entries, windowed]);
	// The window's documents are Durable's built-in ones: `pi.live` is the live state, `pi.inbox` the inputs waiting for
	// the run's next step or its end (absent until the first input). The inbox keeps its identity until it changes, so
	// a streamed piece of the answer re-renders no queued message.
	const inbox = view?.docs["pi.inbox"] as InboxState | undefined;
	const queued = useMemo(
		() => (inbox?.items ?? []).filter((item): item is QueuedInput => item.mode !== "write"),
		[inbox],
	);
	const senders = useSenders(props.session);
	const scroller = useStickToBottom(view, senders);
	const { t } = useMessages(messages);
	if (state?.kind === "failed" && state.cause.kind === "denied") return <p className={styles.note}>{t("denied")}</p>;
	if (state?.kind === "ended") return <p className={styles.note}>{t("ended")}</p>;
	const liveState = (view?.docs["pi.live"] ?? {}) as LiveState;
	return (
		<div
			className={styles.pane}
			data-transcript={live === undefined ? "loading" : sender === undefined ? "reader" : "writer"}
		>
			<div className={styles.scroll} onScroll={scroller.onScroll} ref={scroller.ref}>
				{earlier.more ? (
					<Button
						className={styles.earlier}
						data-load-earlier=""
						density="compact"
						hierarchy="tertiary"
						onClick={earlier.load}
						pending={earlier.loading}
					>
						{t("loadEarlier")}
					</Button>
				) : null}
				{earlier.error === undefined ? null : <p className={styles.error}>{earlier.error}</p>}
				{reader === undefined && live !== undefined ? null : view === undefined || view === null ? (
					<p className={styles.note}>{waiting(state, t)}</p>
				) : view.entries.length === 0 &&
					earlier.entries.length === 0 &&
					liveState.run === undefined &&
					queued.length === 0 ? (
					<p className={styles.note} data-empty="">
						{t("empty")}
					</p>
				) : (
					<Entries entries={entries} live={liveState} queued={queued} senders={senders} />
				)}
			</div>
			{sender === undefined ? null : (
				<div className={styles.dock}>
					<div className={styles.column}>
						<MessageComposer
							draft={props.session}
							send={(text, ctx) => {
								// The sent message will appear at the end.
								scroller.toEnd();
								// One id per message: the worker takes a resend of it (by the link) only once.
								return sender.send({ text, requestId: crypto.randomUUID() }, ctx);
							}}
							stop={
								stopper === undefined || liveState.run === undefined ? undefined : (ctx) => stopper.stop(ctx)
							}
							workspace={props.session}
						/>
					</div>
				</div>
			)}
		</div>
	);
}

/** What the pane says while it has no view: loading, the session's failure, or a retry under way. */
function waiting(state: RefState | undefined, t: Translator<"transcript", MessagesOf<typeof messages>>): string {
	if (state?.kind !== "failed") return t("loading");
	if (state.cause.kind === "broken") return t("broken", state.cause.error.message);
	return t("reconnecting");
}

/** The reader and the names of the people of session `session`, for the sender lines. */
function useSenders(session: string): Senders {
	const me = useWatch(useLive(useHold(Me, {}))?.me);
	const reader = me?.kind === "person" ? me.id : undefined;
	const nameOf = usePersonNames(session);
	return useMemo(() => ({ reader, nameOf }), [reader, nameOf]);
}

/** How close to the end (in pixels) counts as at the end. */
const NEAR_END = 48;

/**
 * Keeps the scroller at its end while the reader is there: each new `view`, and new `senders` (sender lines that
 * appear, the reader's own messages moving sides), scroll down unless the reader scrolled up. Read in a layout effect,
 * before the browser paints the new rows. `toEnd` goes to the end and stays there.
 */
function useStickToBottom(view: unknown, senders: Senders) {
	const ref = useRef<HTMLDivElement>(null);
	const atEnd = useRef(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `senders` is not read; it can change the rows' height.
	useLayoutEffect(() => {
		const element = ref.current;
		if (element !== null && atEnd.current && view !== undefined) element.scrollTop = element.scrollHeight;
	}, [view, senders]);
	return {
		ref,
		toEnd: () => {
			atEnd.current = true;
			const element = ref.current;
			if (element !== null) element.scrollTop = element.scrollHeight;
		},
		onScroll: () => {
			const element = ref.current;
			if (element !== null) {
				atEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight < NEAR_END;
			}
		},
	};
}
