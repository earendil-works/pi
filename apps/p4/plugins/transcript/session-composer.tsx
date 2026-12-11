// The composer wired to a conversation (`SessionComposer`, target §18): the field (`Composer`, whichever implementation
// the page has) sending through the feed's `submit` with a request id per send, and stopping through `abort` while the
// agent works for a holder with Stop; in its footer, `ModelPicker` over the session's agent thing (the conversation's
// choice, set with `setModel` by a holder of Configure, plain text for anyone else; a pick shows at once, a refused one
// comes back with a notice above the field; a pick or a close puts the focus back in the text, not on a touch screen),
// and at its end the conversation's figures (`ConversationFigures`: context, cache hit rate, cost), the context's size
// against the chosen model's window as the providers list it. No model to answer (none offered here, or the choice no
// longer offered) is said above the field, a state notice; so is an archived subagent's "Sending restores this
// subagent" for a reader with Archive on the agent thing, whose send restores it first (`archiveAgent`) and then
// submits; a reader without Archive gets no composer there, nor anyone while it isn't known yet whether the subagent is
// archived (A's archived list, followed while a subagent's composer shows). A pick and a send go out at once, unordered against each
// other: the session's settings reach the worker eventually, so a send right after a pick may still go to the previous
// model. Nothing for a reader without Send (no disabled
// composer). It holds the same feed as the transcript (`useHeld`) and keeps the conversation's model following while
// it shows. It gives the field `check` over the conversation's `Mentions` on the same worker, held only while the feed
// is held with Send (so asking never starts a worker the feed hadn't), and `recall`: the reader's own messages among
// the entries the page holds (the newest window and the pages loaded before it).

import { Composer as ElanorComposer } from "@earendil-works/elanor-react";
import { type Context, type SessionId, type WithTicks, withTicks } from "@earendil-works/p4/v1";
import { type ConversationKey, INPUT_ENTRY, type ModelChoice } from "@earendil-works/p4/v1/harness";
import { Mentions, type MentionWhere } from "@earendil-works/p4/v1/mentions";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import { AgentConversation, type AgentKind, type SendPart } from "@earendil-works/p4/v1/sessions";
import { useHeld, useLive, useMe, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import {
	ModelPicker,
	type ModelPickerHandle,
	useModelNotice,
	useSessionModels,
} from "@earendil-works/p4/v1/web/providers";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import {
	type RefObject,
	useCallback,
	useImperativeHandle,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { saidValue, toParts } from "./chips.tsx";
import { contentOf, saidOf, textOf } from "./content.ts";
import {
	Composer,
	type ComposerHandle,
	type ComposerProps,
	type SessionComposerHandle,
	type SessionComposerProps,
} from "./contract.web.ts";
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";
import { conversationDraft } from "./draft.ts";
import { ConversationFigures } from "./figures.tsx";
import { messages } from "./messages.ts";
import { type ModelSetter, useModelChoice } from "./model-choice.ts";
import { useTouch } from "./touch.ts";

/** The session's composer (see the file's head). */
export function SessionComposerView(props: SessionComposerProps & { readonly models: ConversationModels }) {
	const live = useLive(useHeld(AgentConversation, { session: props.session, conversation: props.conversation }));
	const sender = withTicks(live, "read", "send");
	if (sender === undefined) return null;
	// Read gives the parts of the feed the model uses.
	return <Wired {...props} model={props.models.of(sender as unknown as FeedRef)} feed={sender} />;
}

/**
 * The field over a feed granted Send (and Read), with the session's agent thing's pickers in its footer. One composer
 * for the field's life: the pickers fill in as the agent thing is found and held (a remount would lose the focus).
 */
function Wired(props: SessionComposerProps & { readonly model: ConversationModel; readonly feed: Sender }) {
	const { model, feed, session, conversation } = props;
	useSyncExternalStore(model.subscribe, () => model.state());
	// --- Recall: the reader's earlier messages, for ArrowUp in the empty field ---
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const me = useMe();
	const reader = me?.kind === "person" ? me.person : undefined;
	// Read again at each commit, never per token: a long paste or a quote was sent as its text and comes back as it.
	const recall = useMemo(() => {
		const recalled: SendPart[][] = [];
		for (const item of items) {
			if (item.kind !== "entry" || item.entry.kind !== INPUT_ENTRY) continue;
			const { author, content, mentions } = saidOf(item.entry, contentOf(item.entry));
			const text = textOf(content);
			if (author?.kind === "person" && author.person === reader && text.trim() !== "")
				recalled.push(toParts(saidValue(text, mentions)));
		}
		return recalled;
	}, [items, reader]);
	// --- End of recall ---
	const busy = useSyncExternalStore(
		(listener) => model.live.subscribe("busy", listener),
		() => model.live.get("busy"),
	);
	// The session's own agent thing, held once per page with its choices and conversations (`model` is a plain member).
	const agent = useSessionAgent(session);
	const read = withTicks(agent, "read");
	const settings = useWatch(read?.settings);
	const sessionModel = useWatch(read?.model);
	const conversations = useWatch(read?.conversations);
	// The session's main conversation (a switch of the session's tree moves it).
	const main = useWatch(read?.main) ?? undefined;
	const configure = withTicks(agent, "configure");
	// A subagent's composer follows A's archived subagents too: whether a send restores it, and an archived one's model.
	const subagent = main !== undefined && conversation !== main;
	const archived = useWatch(subagent ? read?.archivedConversations : undefined);
	const restore = useRestore(agent, conversation, main, archived?.rows);
	// This conversation's own choice, else what it follows: the session's model for the main conversation, a
	// subagent's own reported model for another (archived or not); the agent thing is the one source the session header
	// reads too.
	const saved = savedChoice(conversation, main, settings?.rows, sessionModel, conversations?.rows, archived?.rows);
	const setter = useMemo<ModelSetter | undefined>(
		() =>
			configure === undefined
				? undefined
				: (choice, ctx) => configure.setModel({ conversation, model: choice }, ctx),
		[configure, conversation],
	);
	const models = useSessionModels(session, "own");
	const choice = useModelChoice(saved, setter, models);
	// The choice loads with the agent thing: until then, as the models loading.
	const shownModels = saved === undefined ? undefined : models;
	const noModel = useModelNotice(shownModels, choice.chosen);
	// Announced only when it starts while the person watches: one there as the models and the choice arrive is no news.
	const [answering, setAnswering] = useState(false);
	if (!answering && models !== undefined && choice.chosen !== undefined && noModel === undefined) setAnswering(true);
	const { t } = useMessages(messages);
	// A subagent's composer names it: its registry name on A.
	const name =
		conversation === main ? undefined : settings?.rows.find((row) => row.conversation === conversation)?.name;
	const state = useMemo(
		() =>
			// An archived subagent's note first: a send restores it before anything answers.
			restore?.kind === "archived"
				? { text: t("restoresSubagent"), live: false }
				: noModel !== undefined
					? { text: noModel, live: answering }
					: undefined,
		[noModel, answering, restore, t],
	);
	const picker = useRef<ModelPickerHandle>(null);
	const field = useRef<ComposerHandle>(null);
	useImperativeHandle(
		props.ref,
		(): SessionComposerHandle => ({
			quote: (quote) => field.current?.quote(quote),
			// Read when asked: the field's handle answers it only while files can attach there.
			get attach() {
				return field.current?.attach;
			},
			pickModel: () => picker.current?.open(),
		}),
		[],
	);
	const size = contextWindow(shownModels, choice.chosen);
	const footer = useMemo(
		() => (
			<>
				<FooterPicker
					models={shownModels}
					onChange={setter === undefined ? undefined : choice.choose}
					picker={picker}
					session={session}
					value={choice.chosen ?? null}
				/>
				<ConversationFigures model={model} size={size} />
			</>
		),
		[shownModels, setter, choice.chosen, choice.choose, session, model, size],
	);
	const send = useCallback(
		async (parts: readonly SendPart[], ctx: Context) => {
			// An archived subagent is restored before it gets the message (a refused restore sends nothing).
			if (restore?.kind === "archived") await restore.archive.archiveAgent({ conversation, archived: false }, ctx);
			return feed.submit({ parts: [...parts], requestId: crypto.randomUUID() }, ctx);
		},
		[feed, restore, conversation],
	);
	const mentions = withTicks(useLive(useHeld(Mentions, { session, conversation })), "send");
	const check = useMemo<ComposerProps["check"]>(
		() => mentions && ((asked, ctx) => mentions.check({ mentions: [...asked] }, ctx)),
		[mentions],
	);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const stopper = withTicks(feed, "stop");
	const stop = useMemo(() => stopper && ((ctx: Context) => stopper.abort(ctx)), [stopper]);
	if (restore === undefined) return null;
	return (
		<Composer
			draft={conversationDraft(session, conversation)}
			where={where}
			send={send}
			check={check}
			recall={recall}
			stop={busy ? stop : undefined}
			footer={footer}
			notice={choice.notice}
			placeholder={name === undefined ? undefined : t("placeholderTo", name)}
			state={state}
			ref={field}
		/>
	);
}

/**
 * `ModelPicker` in the composer's footer, a toolbar's ghost triggers: inside `Composer.Root`, so a pick or a close puts
 * the focus back in its text at the caret; not on a touch screen, where that would raise the keyboard.
 */
function FooterPicker(props: {
	/** Where its empty list adds a model provider: the session. */
	readonly session: SessionId;
	readonly models: readonly ProviderRows[] | undefined;
	readonly value: ModelChoice | null;
	readonly onChange: ((choice: ModelChoice) => void) | undefined;
	/** Receives the picker's handle while it can change the choice (the composer's `pickModel`). */
	readonly picker: RefObject<ModelPickerHandle | null>;
}) {
	const actions = ElanorComposer.useActions();
	const touch = useTouch();
	const returnFocus = useCallback(() => actions.focus({ at: "caret" }), [actions]);
	return (
		<ModelPicker
			addProvidersAt={props.session}
			models={props.models}
			onChange={props.onChange}
			ref={props.picker}
			returnFocus={touch ? undefined : returnFocus}
			value={props.value}
			variant="ghost"
		/>
	);
}

/**
 * A conversation's model choice: its own, else the session's (the main one, `main`) or its reported model (a
 * subagent's, a branch's).
 */
function savedChoice(
	conversation: ConversationKey,
	main: ConversationKey | undefined,
	settings: readonly { readonly conversation: ConversationKey; readonly model?: ModelChoice | null }[] | undefined,
	sessionModel: ModelChoice | null | undefined,
	conversations: readonly ReportedRow[] | undefined,
	archived: readonly ReportedRow[] | undefined,
): ModelChoice | null | undefined {
	if (settings === undefined) return undefined;
	const own = settings.find((row) => row.conversation === conversation)?.model;
	if (own !== undefined) return own;
	if (conversation === main) return sessionModel;
	const listed = conversations?.find((row) => row.conversation === conversation);
	return (listed ?? archived?.find((row) => row.conversation === conversation))?.model;
}

/** A conversation as A's lists report it, as far as the composer reads it. */
type ReportedRow = { readonly conversation: ConversationKey; readonly model: ModelChoice | null };

/**
 * The context window of the model `choice` names among `models`: `undefined` while either loads, `null` without a
 * model or for one no longer offered.
 */
function contextWindow(
	models: readonly ProviderRows[] | undefined,
	choice: ModelChoice | null | undefined,
): number | null | undefined {
	if (models === undefined || choice === undefined) return undefined;
	if (choice === null) return null;
	const row = models.find(({ provider }) => provider === choice.provider);
	return row?.models.find((info) => info.model === choice.model)?.contextWindow ?? null;
}

/**
 * Whether a send to `conversation` restores it first: `live`, it isn't archived (the main conversation never is);
 * `archived` with the agent thing narrowed to Archive, which restores it; `undefined` while that isn't known (A's
 * archived subagents, followed while this composer shows a subagent's) or for a reader without Archive.
 */
function useRestore(
	agent: ReturnType<typeof useSessionAgent>,
	conversation: ConversationKey,
	main: ConversationKey | undefined,
	archived: readonly ReportedRow[] | undefined,
): { readonly kind: "live" } | { readonly kind: "archived"; readonly archive: Archiver } | undefined {
	const archive = withTicks(agent, "archive");
	return useMemo(() => {
		if (main === undefined) return undefined;
		if (conversation === main) return LIVE;
		if (archived === undefined) return undefined;
		if (!archived.some((row) => row.conversation === conversation)) return LIVE;
		return archive === undefined ? undefined : { kind: "archived", archive };
	}, [main, archived, conversation, archive]);
}

/** A conversation not archived. */
const LIVE = { kind: "live" } as const;

/** The agent thing narrowed to Archive. */
type Archiver = WithTicks<typeof AgentKind.contract, ["archive"]>;

/** A feed granted Read and Send. */
type Sender = WithTicks<typeof AgentConversation, ["read", "send"]>;
