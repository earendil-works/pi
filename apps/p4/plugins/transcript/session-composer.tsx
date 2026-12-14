// The composer wired to a conversation (`SessionComposer`, target §18): the field (`Composer`, whichever implementation
// the page has) sending through the feed's `submit` with a request id per send, steering or queued as the field says,
// and stopping through `abort` while the agent works for a holder with Stop; in its footer, `ModelPicker` over the
// session's agent thing (the conversation's choice, set with `setModel` by a holder of Configure, plain text for anyone
// else; a pick shows at once, a refused one comes back with a notice above the field; a pick or a close puts the focus
// back in the text, not on a touch screen), and at its end the conversation's figures (`ConversationFigures`: context,
// cache hit rate, cost), the context's size against the chosen model's window as the providers list it. No model to
// answer (none offered here, or the choice no longer offered) is said above the field, a state notice; so is an
// archived subagent's "Sending restores this subagent" for a reader with Archive on the agent thing, whose send
// restores it first (`archiveAgent`) and then submits; a reader without Archive gets no composer there. No composer
// shows while the agent thing loads, nor for a subagent while A's lists (its reports and its archived subagents,
// read while a subagent's composer shows) do; a refused or failed agent thing or list says so where the composer
// goes. A pick and a send go out at once, unordered against each other: the session's settings reach the worker
// eventually, so a send right after a pick may still go to the previous model. Nothing for a reader without Send (no
// disabled composer). It holds the same feed as the transcript (`useConversationHold`, which keeps the conversation's
// model following while it shows: its live slice `busy` included). It gives the field `check` over the
// conversation's `Mentions` on the same worker, held only while the feed is held with Send (so asking never starts a
// worker the feed hadn't).

import { Composer as ElanorComposer } from "@earendil-works/elanor-react";
import { type Context, type SessionId, uuidv7 } from "@earendil-works/p4/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/p4/v1/harness";
import { Mentions, type MentionWhere } from "@earendil-works/p4/v1/mentions";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import type { AgentConversation, AgentKind, SendPart, WhenBusy } from "@earendil-works/p4/v1/sessions";
import { type Access, ErrorLine, type Held, type ReadData, useHeld, useMessages } from "@earendil-works/p4/v1/web";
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
import {
	Composer,
	type ComposerHandle,
	type ComposerProps,
	type SessionComposerHandle,
	type SessionComposerProps,
} from "./contract.web.ts";
import { useConversationHold } from "./conversation-hold.ts";
import type { ConversationModel, ConversationModels } from "./conversation-model.ts";
import { conversationDraft } from "./draft.ts";
import { ConversationFigures } from "./figures.tsx";
import { messages } from "./messages.ts";
import { type ModelSetter, useModelChoice } from "./model-choice.ts";
import { useTouch } from "./touch.ts";
import { useSliceSubscribe } from "./transcript-context.ts";

/** A hold reading no member: `Mentions` has none. */
const NO_READ = [] as const;

/** What the composer reads of the session's agent thing: the choices, the session's model, the main one. */
const COMPOSER_READ = ["settings", "model", "main"] as const;

/**
 * What a subagent's composer reads besides: A's reports (a subagent's model follows its reported one) and its archived
 * subagents (whether a send restores it, and an archived one's model).
 */
const SUBAGENT_READ = ["conversations", "archivedConversations"] as const;

/** The session's composer (see the file's head). */
export function SessionComposerView(props: SessionComposerProps & { readonly models: ConversationModels }) {
	const hold = useConversationHold(props.models, props.session, props.conversation);
	const sender = hold.kind === "ready" ? hold.feed.can.send : undefined;
	// Loading, a refusal and a failure are the transcript's to say: no composer meanwhile.
	if (hold.kind !== "ready" || sender === undefined) return null;
	return <Wired {...props} model={hold.model} feed={hold.feed} sender={sender} />;
}

/**
 * The field over a feed granted Send (`sender`; and Read), with the session's agent thing's pickers in its footer,
 * once the agent thing (and for a subagent A's lists) is held: one composer from then on (a remount would lose the
 * focus).
 */
function Wired(
	props: SessionComposerProps & {
		readonly model: ConversationModel;
		readonly feed: Held<typeof AgentConversation>;
		readonly sender: Sender;
	},
) {
	const { model, feed, sender, session, conversation } = props;
	// `busy` as the conversation's live slice tells it (the composer's own hold of the feed keeps the model following).
	const busy = useSyncExternalStore(useSliceSubscribe(model.live, "busy"), () => model.live.get("busy"));
	// The session's own agent thing, held once per page with its choices.
	const hold = useSessionAgent(session, COMPOSER_READ);
	const agent = hold.kind === "ready" ? hold.held : undefined;
	const settings = agent?.data.settings;
	const sessionModel = agent?.data.model;
	// The session's main conversation (a switch of the session's tree moves it).
	const main = agent?.data.main ?? undefined;
	const configure = agent?.can.configure;
	// A's reports and archived subagents, read only by a subagent's composer: the main conversation's follows the
	// session's model, so other conversations' activity renders it not.
	const subagent = main !== undefined && conversation !== main;
	const lists = useSessionAgent<typeof SUBAGENT_READ | typeof NO_READ>(session, subagent ? SUBAGENT_READ : NO_READ);
	// What the read set reads: A's lists for a subagent's composer, nothing for the main one's.
	const listed: Partial<ReadData<typeof AgentKind.contract, typeof SUBAGENT_READ>> | undefined =
		subagent && lists.kind === "ready" ? lists.held.data : undefined;
	const conversations = listed?.conversations;
	const archived = listed?.archivedConversations;
	const restore = useRestore(agent?.can.archive, conversation, main, archived?.rows);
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
	const offered = useSessionModels(session, "own");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	// The models refused or failed: said above the field, instead of waiting for them for good.
	const unoffered =
		offered.kind === "failed" ? offered.error : offered.kind === "unavailable" ? offered.why : undefined;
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
	// An archived subagent's note first: a send restores it before anything answers.
	const state =
		restore?.kind === "archived"
			? { text: t("restoresSubagent"), live: false }
			: unoffered !== undefined
				? { text: unoffered, live: false }
				: noModel !== undefined
					? { text: noModel, live: answering }
					: undefined;
	const picker = useRef<ModelPickerHandle>(null);
	const field = useRef<ComposerHandle>(null);
	useImperativeHandle(
		props.ref,
		(): SessionComposerHandle => ({
			quote: (quote) => field.current?.quote(quote),
			insert: (value) => field.current?.insert(value),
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
		async (parts: readonly SendPart[], whenBusy: WhenBusy, ctx: Context) => {
			// An archived subagent is restored before it gets the message (a refused restore sends nothing).
			if (restore?.kind === "archived") await restore.archive.archiveAgent({ conversation, archived: false }, ctx);
			// The send's request id (the worker drops a repeat of it), no stored id.
			return sender.submit({ parts: [...parts], whenBusy, requestId: uuidv7() }, ctx);
		},
		[sender, restore, conversation],
	);
	const mentions = useHeld(Mentions, { session, conversation }, NO_READ);
	// Send's `check`: the reference's own method, one function while Send stays.
	const checker = mentions.kind === "ready" ? mentions.held.can.send?.check : undefined;
	const check = useMemo<ComposerProps["check"]>(
		() => checker && ((asked, ctx) => checker({ mentions: [...asked] }, ctx)),
		[checker],
	);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	// Stop's `abort`: the reference's own method, one function while Stop stays.
	const stop = feed.can.stop?.abort;
	// Where the composer goes, a refused or failed agent thing or list says so (the transcript's hold is ready).
	const missing = hold.kind === "ready" ? (subagent ? lists : undefined) : hold;
	if (missing?.kind === "failed") return <ErrorLine text={missing.error} />;
	if (missing?.kind === "unavailable") return <ErrorLine text={missing.why ?? t("composerUnavailable")} />;
	if (restore === undefined) return null;
	return (
		<Composer
			draft={conversationDraft(session, conversation)}
			where={where}
			send={send}
			check={check}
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
 * `archived` with what Archive gives (`archive`), which restores it; `undefined` while that isn't known (A's
 * archived subagents, followed while this composer shows a subagent's) or for a reader without Archive.
 */
function useRestore(
	archive: Archiver | undefined,
	conversation: ConversationKey,
	main: ConversationKey | undefined,
	archived: readonly ReportedRow[] | undefined,
): { readonly kind: "live" } | { readonly kind: "archived"; readonly archive: Archiver } | undefined {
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

/** What Archive gives of the agent thing. */
type Archiver = Access<typeof AgentKind.contract, "archive">;

/** What Send gives of the feed. */
type Sender = Access<typeof AgentConversation, "send">;
