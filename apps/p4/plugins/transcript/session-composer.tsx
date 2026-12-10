// The composer wired to a conversation (`SessionComposer`, target §18): the field (`Composer`, whichever implementation
// the page has) sending through the feed's `submit` with a request id per send, and stopping through `abort` while the
// agent works for a holder with Stop; in its footer, `ModelPicker` over the session's agent thing (the conversation's
// choice, set with `setModel` by a holder of Configure, plain text for anyone else; a pick shows at once, a refused one
// comes back with a notice above the field; a pick or a close puts the focus back in the text, not on a touch screen),
// and at its end the conversation's figures (`ConversationFigures`: context, cache hit rate, cost), the context's size
// against the chosen model's window as the providers list it. No model to answer (none offered here, or the choice no
// longer offered) is said above the field, a state notice. A pick and a send go out at once, unordered against each
// other: the session's settings reach the worker eventually, so a send right after a pick may still go to the previous
// model. Nothing for a reader without Send (no disabled
// composer). It holds the same feed as the transcript (`useHeld`) and keeps the conversation's model following while
// it shows. It gives the field `check` over the conversation's `Mentions` on the same worker, held only while the feed
// is held with Send (so asking never starts a worker the feed hadn't).

import { Composer as ElanorComposer } from "@earendil-works/elanor-react";
import {
	AgentConversation,
	AgentKind,
	type Context,
	type ConversationKey,
	MAIN_CONVERSATION,
	Mentions,
	type MentionWhere,
	type ModelChoice,
	type ProviderRows,
	type SendPart,
	type SessionId,
	type WithTicks,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ModelPicker,
	type ModelPickerHandle,
	useHeld,
	useLive,
	useModelNotice,
	useSessionModels,
	useThings,
	useWatch,
} from "@earendil-works/p4/v1/web";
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
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";
import { ConversationFigures } from "./figures.tsx";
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
	const busy = useSyncExternalStore(
		(listener) => model.live.subscribe("busy", listener),
		() => model.live.get("busy"),
	);
	// The session's own agent thing: its kind's last row, living right here (rows come nearest last). `useHeld`, not
	// `useThing`: the thing's id is known only once the row is there (until ERNDL-1484 makes it the session's id:
	// `useThing(AgentKind, session, session)`).
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	// The hold names the followed members read below (`model` is a plain member: it always comes).
	const agent = useLive(
		useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.thing } : undefined, {
			follow: ["settings", "conversations"],
		}),
	);
	const read = withTicks(agent, "read");
	const settings = useWatch(read?.settings);
	const sessionModel = useWatch(read?.model);
	const conversations = useWatch(read?.conversations);
	const configure = withTicks(agent, "configure");
	// This conversation's own choice, else what it follows: the session's model for the main conversation, a
	// subagent's own reported model for another; the agent thing is the one source the session header reads too.
	const saved = savedChoice(conversation, settings?.rows, sessionModel, conversations?.rows);
	const setter = useMemo<ModelSetter | undefined>(
		() =>
			configure === undefined
				? undefined
				: (choice, ctx) => configure.setModel({ conversation, model: choice }, ctx),
		[configure, conversation],
	);
	const models = useSessionModels(session);
	const choice = useModelChoice(saved, setter, models);
	// The choice loads with the agent thing: until then, as the models loading.
	const shownModels = saved === undefined ? undefined : models;
	const noModel = useModelNotice(shownModels, choice.chosen);
	// Announced only when it starts while the person watches: one there as the models and the choice arrive is no news.
	const [answering, setAnswering] = useState(false);
	if (!answering && models !== undefined && choice.chosen !== undefined && noModel === undefined) setAnswering(true);
	const state = useMemo(
		() => (noModel === undefined ? undefined : { text: noModel, live: answering }),
		[noModel, answering],
	);
	const picker = useRef<ModelPickerHandle>(null);
	const field = useRef<ComposerHandle>(null);
	useImperativeHandle(
		props.ref,
		(): SessionComposerHandle => ({
			quote: (quote) => field.current?.quote(quote),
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
		(parts: readonly SendPart[], ctx: Context) =>
			feed.submit({ parts: [...parts], requestId: crypto.randomUUID() }, ctx),
		[feed],
	);
	const mentions = withTicks(useLive(useHeld(Mentions, { session, conversation })), "send");
	const check = useMemo<ComposerProps["check"]>(
		() => mentions && ((asked, ctx) => mentions.check({ mentions: [...asked] }, ctx)),
		[mentions],
	);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const stopper = withTicks(feed, "stop");
	const stop = useMemo(() => stopper && ((ctx: Context) => stopper.abort(ctx)), [stopper]);
	return (
		<Composer
			draft={`${session}/${conversation}`}
			where={where}
			send={send}
			check={check}
			stop={busy ? stop : undefined}
			footer={footer}
			notice={choice.notice}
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

/** A conversation's model choice: its own, else the session's (the main one) or its reported model (a subagent's). */
function savedChoice(
	conversation: ConversationKey,
	settings: readonly { readonly conversation: ConversationKey; readonly model?: ModelChoice | null }[] | undefined,
	sessionModel: ModelChoice | null | undefined,
	conversations: readonly { readonly conversation: ConversationKey; readonly model: ModelChoice | null }[] | undefined,
): ModelChoice | null | undefined {
	if (settings === undefined) return undefined;
	const own = settings.find((row) => row.conversation === conversation)?.model;
	if (own !== undefined) return own;
	if (conversation === MAIN_CONVERSATION) return sessionModel;
	return conversations?.find((row) => row.conversation === conversation)?.model;
}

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

/** A feed granted Read and Send. */
type Sender = WithTicks<typeof AgentConversation, ["read", "send"]>;
