// The composer wired to a conversation (`SessionComposer`, target §18): the field (`Composer`, whichever implementation
// the page has) sending through the feed's `submit` with a request id per send, and stopping through `abort` while the
// agent works for a holder with Stop; in its footer, the model and thinking pickers of the session's agent thing
// (Ramiz's, ported from p3's max-roam: the conversation's choice, set with `setModel` by a holder of Configure,
// disabled for anyone else; a pick shows at once, a refused one comes back with a notice above the field). Picks and
// sends leave in the conversation's order (`WriteOrder`, shared by every placement), so a send goes to the model picked
// before it. Nothing for a reader without Send (no disabled composer). It holds the same feed as the transcript
// (`useHeld`) and keeps the conversation's model following while it shows.

import {
	AgentKind,
	type Context,
	MAIN_CONVERSATION,
	type ModelChoice,
	type WithTicks,
	withTicks,
} from "@earendil-works/p4/v1";
import { useHeld, useLive, useSessionModels, useThings, useWatch } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { TranscriptFeed } from "./contract.ts";
import { Composer, REFUSED_WITH_NOTICE, type SessionComposerProps } from "./contract.web.ts";
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";
import { type ModelSetter, useModelChoice } from "./model-choice.ts";
import { modelFacts } from "./model-facts.ts";
import { ModelPickers } from "./model-pickers.tsx";
import { PickRefused } from "./write-order.ts";

/** The session's composer (see the file's head). */
export function SessionComposerView(props: SessionComposerProps & { readonly models: ConversationModels }) {
	const live = useLive(useHeld(TranscriptFeed, { session: props.session, conversation: props.conversation }));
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
	// The session's own agent thing: its kind's last row, linked right here (rows come nearest last). `useHeld`, not
	// `useThing`: the thing's id is known only once the row is there (until ERNDL-1484 makes it the session's id:
	// `useThing(AgentKind, session, session)`).
	const listed = useThings(session, { of: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	// The hold names the followed members read below (`model` is a plain member: it always comes).
	const agent = useLive(
		useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.id } : undefined, {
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
	const choice = useModelChoice(saved, setter, model.writes);
	const models = useSessionModels(session);
	const facts = useMemo(() => modelFacts(models, choice.chosen ?? null), [models, choice.chosen]);
	const footer = useMemo(
		() => (
			<ModelPickers disabled={setter === undefined || saved === undefined} facts={facts} onChoose={choice.choose} />
		),
		[setter, saved, facts, choice.choose],
	);
	const { by } = choice;
	// In the conversation's order: after the picks before it (by any placement), so it goes to the model picked; a pick
	// it waited on that is refused refuses it, told by this placement's notice when the pick was its own.
	const send = useCallback(
		(text: string, ctx: Context) =>
			model.writes
				.send(() => feed.submit({ text, requestId: crypto.randomUUID() }, ctx))
				.catch((error: unknown) => {
					if (error instanceof PickRefused) throw error.by === by ? REFUSED_WITH_NOTICE : error.reason;
					throw error;
				}),
		[model, feed, by],
	);
	const stopper = withTicks(feed, "stop");
	const stop = useMemo(() => stopper && ((ctx: Context) => stopper.abort(ctx)), [stopper]);
	return (
		<Composer
			draft={`${session}/${conversation}`}
			workspace={session}
			send={send}
			stop={busy ? stop : undefined}
			footer={footer}
			notice={choice.notice}
			ref={props.ref}
		/>
	);
}

/** A conversation's model choice: its own, else the session's (the main one) or its reported model (a subagent's). */
function savedChoice(
	conversation: string,
	settings: readonly { readonly conversation: string; readonly model?: ModelChoice | null }[] | undefined,
	sessionModel: ModelChoice | null | undefined,
	conversations: readonly { readonly conversation: string; readonly model: ModelChoice | null }[] | undefined,
): ModelChoice | null | undefined {
	if (settings === undefined) return undefined;
	const own = settings.find((row) => row.conversation === conversation)?.model;
	if (own !== undefined) return own;
	if (conversation === MAIN_CONVERSATION) return sessionModel;
	return conversations?.find((row) => row.conversation === conversation)?.model;
}

/** A feed granted Read and Send. */
type Sender = WithTicks<typeof TranscriptFeed, ["read", "send"]>;
