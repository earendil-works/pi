// The "max pi roam experience" rendering of one session: p2 Elanor's conversation UI (plugins/chat/web.tsx
// `Conversation`, pared to what p3 serves) over p3's transcript object. The transcript and the steps of a run sit in p2
// Elanor's view grid; the composer is the transcript plugin's, in p2 Elanor's dock (composer.tsx). The data side is p3's
// (`Transcript`: Durable's conversation view and older entries, send, stop); everything else drawn is p2 Elanor's
// ported code (./chat, ./ui, ./model).

import {
	BACKGROUND_CONTEXT,
	Me,
	SessionObject,
	Transcript,
	WorkspaceContents,
	WorkspacePeople,
	withGranted,
} from "@earendil-works/p3/v1";
import type { ConversationView } from "@earendil-works/p3/v1/web";
import {
	ChatBubbleIcon,
	StepsIcon,
	TargetView,
	ThingParts,
	useComponent,
	useHold,
	useLive,
	useNames,
	useRefState,
	useRegistry,
	useScreenId,
	useWatch,
	Views as ViewsRegistry,
	viewsKey,
} from "@earendil-works/p3/v1/web";
import type { TranscriptItem } from "@earendil-works/pi-durable";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SessionModels } from "../providers/contract.ts";
import type { ComposerHandle, ComposerProps } from "../transcript/contract.web.tsx";
import { ConversationStatus, ModelPickers } from "./actions.tsx";
import styles from "./chat/chat.module.css";
import { ChatView } from "./chat/chat-view.tsx";
import { selectedMarkdown } from "./chat/quote-text.ts";
import { StepsView } from "./chat/steps.tsx";
import { ConversationPane, type PersonNameOf, type Queued, type Quoting } from "./chat/transcript.tsx";
import {
	DEFAULT,
	fromSaved,
	openSteps,
	type PluginView,
	pluginViewOf,
	shownSteps,
	toSaved,
	useOneAtATime,
	type Views,
	withPluginViews,
} from "./chat/views.tsx";
import { RoamComposer } from "./composer.tsx";
import { type EntriesReader, useEarlier } from "./earlier.ts";
import { buildTranscript, type ChatItem, chatItems, DEFAULT_DETAIL, type TranscriptData } from "./model/index.ts";
import { useModelChoice } from "./model-choice.ts";
import { modelFacts } from "./model-facts.ts";
import roam from "./roam.module.css";
import { toolActivities } from "./tools.ts";
import { ViewGrid, type ViewGridView, ViewLayout, type VirtualListHandle } from "./ui/index.ts";

/** The rows' measured heights, kept per session while the page lives: the transcript lays out at once as it was. */
const HEIGHTS = new Map<string, Map<string, number>>();
const heightsOf = (session: string): Map<string, number> => {
	let map = HEIGHTS.get(session);
	if (map === undefined) {
		map = new Map();
		HEIGHTS.set(session, map);
	}
	return map;
};

const NO_ITEMS: readonly TranscriptItem[] = [];

/**
 * No gaps to fill: `useEarlier` loads every entry between the earlier pages and the window. A module constant: a new
 * function per render would redraw every row with each streamed piece.
 */
const NO_GAP_FILL = (): void => {};

/**
 * The arrangement of a session's views on this device: page state while the page lives, the browser's storage across
 * loads (as p2 Elanor kept it per device; the server-saved arrangement has no p3 home yet). The component is keyed by
 * the session, so the state is per session.
 */
function useSessionViews(session: string): readonly [Views, (change: (views: Views) => Views) => void] {
	const [views, setViews] = useState<Views>(() => {
		try {
			const text = localStorage.getItem(`max-roam.views.${session}`);
			// A trust boundary: what the browser's storage holds (another version's, a person's edit).
			return text === null ? DEFAULT : fromSaved(JSON.parse(text));
		} catch {
			return DEFAULT;
		}
	});
	const change = useCallback(
		(edit: (views: Views) => Views) => {
			setViews((before) => {
				const next = edit(before);
				if (next !== before) {
					try {
						localStorage.setItem(`max-roam.views.${session}`, JSON.stringify(toSaved(next)));
					} catch {
						// Storage full or refused (a private window): the arrangement lives as long as the page.
					}
				}
				return next;
			});
		},
		[session],
	);
	return [views, change];
}

/**
 * The names of the people of `session` by person id, for the sender lines; a new function only when the list changes.
 * `WorkspacePeople` is read whole (it has no further pages), with the same params as the composer's suggestions, so
 * both share one hold on the wire.
 */
function usePersonNames(session: string): PersonNameOf {
	const list = useWatch(useLive(useHold(WorkspacePeople, { workspace: session, view: useScreenId() }))?.list);
	return useMemo(() => {
		const names = new Map(
			(list?.rows ?? []).flatMap(({ party, name }) =>
				party.kind === "person" && name !== "" ? [[party.person, name] as const] : [],
			),
		);
		return (person) => names.get(person);
	}, [list]);
}

/** The first message of a session made on the new-session screen; `requestId` is made once, `sent` set once sent. */
export type FirstMessage = {
	readonly text: string;
	readonly requestId: string;
	readonly sent?: Promise<unknown> | undefined;
};

/**
 * Session `session`, drawn as p2 Elanor drew a conversation; `title` is the session thing's name. `firstMessage`: the
 * message a just-made session was started with, sent once its transcript admits sending, unless it went already
 * (`sent`); `onFirstMessageSent` is told of the send.
 */
export function RoamSessionView(props: {
	readonly session: string;
	readonly title?: string | undefined;
	readonly firstMessage?: FirstMessage | undefined;
	readonly onFirstMessageSent?: ((session: string, sent: Promise<unknown>) => void) | undefined;
}) {
	const { session } = props;
	const ref = useHold(Transcript, { session });
	const live = useLive(ref);
	const reader = withGranted(live, "view", "entries");
	const sender = withGranted(live, "send");
	const stopper = withGranted(live, "stop");
	const state = useRefState(ref);
	// The worker sends Durable's conversation view unchanged (`null` until it arrives).
	const view = (useWatch(reader?.view) ?? undefined) as ConversationView | null | undefined;
	const read = useMemo<EntriesReader | undefined>(
		// Its items are Durable's entries, as the worker read them.
		() =>
			reader === undefined ? undefined : (query, ctx) => reader.entries(query, ctx) as ReturnType<EntriesReader>,
		[reader],
	);
	const earlier = useEarlier(read, view ?? undefined);
	const me = useWatch(useLive(useHold(Me, {}))?.me);
	const personNames = usePersonNames(session);
	// The first message of a session made on the new-session screen, sent once: a later mount reuses `first.sent`. The
	// composer shows a refusal (`sending`). The send is kept in state as well as reported: it may settle before
	// `firstMessage` comes back with it.
	const first = props.firstMessage;
	const [sending, setSending] = useState<ComposerProps["sending"]>();
	const onFirstMessageSent = props.onFirstMessageSent;
	useEffect(() => {
		if (first === undefined || sender === undefined) return;
		const sent = first.sent ?? sender.send({ text: first.text, requestId: first.requestId }, BACKGROUND_CONTEXT);
		setSending({ text: first.text, sent });
		if (first.sent === undefined) onFirstMessageSent?.(session, sent);
	}, [first, sender, session, onFirstMessageSent]);
	// The session's row (its model choice) and the models it may use, for the pickers below the composer.
	const heldSession = useLive(useHold(SessionObject, { workspace: session, thing: session }));
	// `row` is state for everyone let in, not a grantable member: it is never in `granted`, so it is read as is.
	const modelSetter = withGranted(heldSession, "setModel");
	const row = useWatch(heldSession?.row);
	const models = useWatch(useLive(useHold(SessionModels, { session }))?.models);

	// p3's view and loaded earlier pages as the model's transcript rows.
	const items = useMemo<readonly TranscriptItem[]>(() => {
		if (view === undefined || view === null) return NO_ITEMS;
		const rows: TranscriptItem[] = [];
		if (earlier.more || earlier.entries.length > 0) rows.push({ kind: "earlier" });
		// The app's EntryRecord and the model's are the same shape from two copies of pi-durable (the app's source and
		// the plugin's types): the branded ids differ only nominally.
		type ModelEntry = Extract<TranscriptItem, { kind: "entry" }>["entry"];
		for (const entry of earlier.entries) rows.push({ kind: "entry", entry: entry as unknown as ModelEntry });
		for (const entry of view.entries) rows.push({ kind: "entry", entry: entry as unknown as ModelEntry });
		return rows;
	}, [view, earlier.entries, earlier.more]);
	const data = useMemo<TranscriptData>(
		// The view's documents are Durable's built-in ones, as the model reads them.
		() => ({ items, docs: (view === undefined || view === null ? {} : view.docs) as TranscriptData["docs"] }),
		[items, view],
	);
	const transcript = useMemo(() => buildTranscript(data), [data]);
	const shown = useMemo(
		() => chatItems(transcript.items, transcript.working, true, toolActivities, DEFAULT_DETAIL),
		[transcript.items, transcript.working],
	);
	const queued = useMemo<readonly Queued[]>(
		() => transcript.queued.map((entry) => ({ ...entry, key: `queued:${entry.id}` })),
		[transcript.queued],
	);

	// The views (transcript, steps, and the session's things) in p2 Elanor's grid, kept per device.
	const oneAtATime = useOneAtATime();
	const [views, changeViews] = useSessionViews(session);
	// The session's things that have a view (a note, a canvas, a terminal): p2 Elanor's plugin views. One that appears
	// while the page is open comes to the front; the first look at the session shows what it has as tabs.
	const contents = useWatch(useLive(useHold(WorkspaceContents, { workspace: session, view: useScreenId() }))?.list);
	const registry = useRegistry(ViewsRegistry);
	const names = useNames();
	const parts = useRegistry(ThingParts);
	const Target = useComponent(TargetView);
	const seen = useRef<{ first: boolean; stamps: Map<string, number> }>({ first: true, stamps: new Map() });
	const pluginViews = useMemo<readonly PluginView[] | undefined>(() => {
		if (contents === undefined || registry === undefined) return undefined;
		const rows = contents.rows.filter(
			(row) => !row.hidden && (registry.get(viewsKey({ kind: "thing", thingKind: row.kind }))?.length ?? 0) > 0,
		);
		const batch = seen.current.first;
		seen.current.first = false;
		return rows.map((row) => {
			let stamp = seen.current.stamps.get(row.thing);
			if (stamp === undefined) {
				// The first batch opens as quiet tabs (stamp 1); a thing that comes later comes to the front.
				stamp = batch ? 1 : Date.now();
				seen.current.stamps.set(row.thing, stamp);
			}
			return {
				id: row.thing,
				kind: row.kind,
				title: names.thing(row.kind, row.name),
				focus: stamp,
				created: stamp,
			};
		});
	}, [contents, registry, names]);
	const applied = useRef(false);
	useEffect(() => {
		if (pluginViews === undefined) return;
		const seeding = !applied.current;
		applied.current = true;
		changeViews((current) => {
			// What the session has when the page first sees it stays closed (only marked seen): a view opens for what
			// the agent makes or shows while the page is open, or by the reader's own arranging. The saved
			// arrangement's marks win: a view open on this device stays open.
			const seeded = seeding
				? {
						...current,
						shown: {
							...Object.fromEntries(pluginViews.map((view) => [view.id, view.focus])),
							...current.shown,
						},
					}
				: current;
			return withPluginViews(seeded, pluginViews, null, oneAtATime, Date.now());
		});
	}, [pluginViews, oneAtATime, changeViews]);
	const [stepTarget, setStepTarget] = useState<{ item: string; step: string | undefined; press: number }>();
	const showDetail = useCallback(
		(item: string, step: string | undefined) => {
			setStepTarget((before) => ({ item, step, press: (before?.press ?? 0) + 1 }));
			changeViews((current) => openSteps(current, item, oneAtATime));
		},
		[changeViews, oneAtATime],
	);
	const changeGrid = useCallback(
		(grid: ViewLayout.ViewGridLayout) =>
			changeViews((current) => {
				const left = new Set(ViewLayout.viewsOf(grid));
				const map = new Map([...current.views].filter(([id]) => left.has(id)));
				return { ...current, grid, views: map };
			}),
		[changeViews],
	);
	const list = useRef<VirtualListHandle | null>(null);

	// The last answer: whose model answers (for the window), and its usage (for the figures).
	const entries = view === undefined || view === null ? undefined : view.entries;
	const lastAssistant = useMemo(() => {
		const entry = entries?.findLast((e) => e.kind === "pi.assistant");
		const message = entry?.model?.[0];
		return message !== undefined && "role" in message && message.role === "assistant" ? message : undefined;
	}, [entries]);
	const { chosen, choose, notice, applied: modelApplied } = useModelChoice(row?.model, modelSetter);
	const facts = useMemo(
		() =>
			modelFacts(
				models,
				chosen,
				lastAssistant === undefined ? undefined : { provider: lastAssistant.provider, model: lastAssistant.model },
			),
		[models, chosen, lastAssistant],
	);
	const detail = shownSteps(views);
	const loading = view === undefined || view === null;
	const empty = !loading && shown.length === 0 && queued.length === 0;
	const denied = state?.kind === "failed" && state.cause.kind === "denied";

	// Memoized: a new footer renders the composer's root again, which must not happen with each piece of a streaming
	// answer.
	const usageDoc = view === undefined || view === null ? undefined : view.docs["pi.usage"];
	const fresh = loading ? false : transcript.items.length === 0;
	const footer = useMemo(
		() => (
			<>
				<ModelPickers facts={facts} disabled={modelSetter === undefined} onChoose={choose} />
				<ConversationStatus
					latest={lastAssistant?.usage}
					usageDoc={usageDoc}
					limit={facts.contextWindow}
					fresh={fresh}
				/>
			</>
		),
		[facts, modelSetter, choose, lastAssistant, usageDoc, fresh],
	);
	// Quotes go to the composer placed below, which decides their form (contract.web.tsx's `Quote`). A stable object:
	// the transcript's rows are memoized on it.
	const composer = useRef<ComposerHandle>(null);
	const writes = sender !== undefined;
	const quoting = useMemo<Quoting | undefined>(
		() =>
			writes
				? {
						answer: ({ key, text }) => composer.current?.quote({ kind: "answer", key, markdown: text }),
						text: (markdown) => composer.current?.quote({ kind: "text", markdown }),
						selection: ({ parts }) =>
							composer.current?.quote({ kind: "text", markdown: selectedMarkdown(parts) }),
					}
				: undefined,
		[writes],
	);
	// No composer for a reader who may not send (Max's Composer spec): a field that cannot be used is noise.
	const dock = writes ? (
		<RoamComposer
			ref={composer}
			footer={footer}
			draft={session}
			send={async (text, ctx) => {
				// A pick applies before the next message is sent (Max's Composer spec, "Pick a model / level"). If the pick
				// is refused, so is the send; the pick's notice says why (the owner's decision).
				await modelApplied();
				return sender.send({ text, requestId: crypto.randomUUID() }, ctx);
			}}
			sending={sending}
			notice={notice}
			stop={stopper === undefined || !transcript.busy ? undefined : (ctx) => stopper.stop(ctx)}
			workspace={session}
		/>
	) : null;
	const transcriptView = (
		<ChatView>
			<ConversationPane
				key={session}
				title={props.title || "Untitled"}
				loading={loading}
				empty={empty}
				items={shown}
				queued={queued}
				compacting={transcript.compactions.some((compaction) => compaction.blocking)}
				working={transcript.working}
				retrying={transcript.retry}
				tools={toolActivities}
				reader={me?.kind === "person" ? me.id : undefined}
				names={personNames}
				list={list}
				heights={heightsOf(session)}
				detail={detail}
				onDetail={showDetail}
				quoting={quoting}
				onLoadEarlier={earlier.more ? earlier.load : undefined}
				onFillGap={NO_GAP_FILL}
			/>
			{dock}
		</ChatView>
	);
	const describe = (id: string): ViewGridView | undefined => {
		const viewOf = views.views.get(id);
		if (viewOf?.kind === "transcript")
			return { title: "Transcript", icon: <ChatBubbleIcon />, content: transcriptView };
		const thing = pluginViewOf(viewOf);
		if (thing !== undefined) {
			const shared = pluginViews?.find((each) => each.id === thing);
			if (shared === undefined) return undefined;
			const Icon = parts?.get(shared.kind)?.value.Icon ?? ChatBubbleIcon;
			return {
				title: shared.title,
				icon: <Icon />,
				content:
					Target === undefined ? null : (
						<div className={roam.thingView}>
							<Target target={{ kind: "thing", workspace: session, thing }} />
						</div>
					),
				closable: true,
			};
		}
		if (viewOf?.kind === "steps") {
			const run = shown.find(
				(item): item is Extract<ChatItem, { type: "activity" }> =>
					item.type === "activity" && item.key === viewOf.item,
			);
			const target = stepTarget?.item === viewOf.item ? stepTarget : undefined;
			return {
				title: "Steps",
				icon: <StepsIcon />,
				content: (
					<StepsView
						key={viewOf.item}
						item={run}
						tools={toolActivities}
						step={target?.step}
						press={target?.press ?? 0}
					/>
				),
			};
		}
		return undefined;
	};
	if (denied) return <p className={roam.note}>You have no access to this session.</p>;
	return (
		<div className={styles.main} data-max-roam="">
			<ViewGrid
				layout={views.grid}
				onLayoutChange={changeGrid}
				view={describe}
				oneAtATime={oneAtATime}
				aria-label="Views"
				empty={null}
			/>
		</div>
	);
}
