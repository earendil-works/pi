// The composer wired to a conversation (`SessionComposer`, target §18): the field (`Composer`, whichever implementation
// the page has) sending through the feed's `submit` with a request id per send, and stopping through `abort` while the
// agent works for a holder with Stop; in its footer, the model and thinking pickers of the session's agent thing
// (Ramiz's, ported from p3's max-roam: the main conversation's choice, set with `setModel` by a holder of Configure,
// disabled for anyone else; a pick shows at once, a refused one comes back with a notice above the field). A send waits
// for the picks before it to be answered, so it goes to the picked model. Nothing for a reader without Send (no
// disabled composer). It holds the same feed as the transcript (`useHeld`) and keeps the conversation's model following
// while it shows.

import { AgentKind, type Context, MAIN_CONVERSATION, type WithTicks, withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLive, useSessionModels, useThings, useWatch } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { TranscriptFeed } from "./contract.ts";
import { Composer, type SessionComposerProps } from "./contract.web.ts";
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";
import { type ModelSetter, useModelChoice } from "./model-choice.ts";
import { modelFacts } from "./model-facts.ts";
import { ModelPickers } from "./model-pickers.tsx";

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
	// `useThing`: the thing's id is known only once the row is there.
	const listed = useThings(session, { of: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const agent = useLive(
		useHeld(AgentKind.contract, nearest?.from === null ? { workspace: session, thing: nearest.id } : undefined),
	);
	const read = withTicks(agent, "read");
	const settings = useWatch(read?.settings);
	const sessionModel = useWatch(read?.model);
	const configure = withTicks(agent, "configure");
	// What the main conversation was set to (its own choice), else the session's model: the agent thing's one source,
	// the session header's chip reads the same.
	const saved =
		settings === undefined || sessionModel === undefined
			? undefined
			: (settings.rows.find((row) => row.conversation === MAIN_CONVERSATION)?.model ?? sessionModel);
	const setter = useMemo<ModelSetter | undefined>(
		() =>
			configure === undefined
				? undefined
				: (choice, ctx) => configure.setModel({ conversation: MAIN_CONVERSATION, model: choice }, ctx),
		[configure],
	);
	const choice = useModelChoice(saved, setter);
	const models = useSessionModels(session);
	const facts = useMemo(() => modelFacts(models, choice.chosen ?? null), [models, choice.chosen]);
	const footer = useMemo(
		() => (
			<ModelPickers disabled={setter === undefined || saved === undefined} facts={facts} onChoose={choice.choose} />
		),
		[setter, saved, facts, choice.choose],
	);
	const { applied } = choice;
	// A send after a pick goes to the picked model: it waits for the picks' answers (refused: the text comes back).
	const send = useCallback(
		async (text: string, ctx: Context) => {
			await applied();
			return feed.submit({ text, requestId: crypto.randomUUID() }, ctx);
		},
		[applied, feed],
	);
	const stopper = withTicks(feed, "stop");
	const stop = useCallback((ctx: Context) => stopper!.abort(ctx), [stopper]);
	return (
		<Composer
			draft={`${session}/${conversation}`}
			workspace={session}
			send={send}
			stop={busy && stopper !== undefined ? stop : undefined}
			footer={footer}
			notice={choice.notice}
			ref={props.ref}
		/>
	);
}

/** A feed granted Read and Send. */
type Sender = WithTicks<typeof TranscriptFeed, ["read", "send"]>;
