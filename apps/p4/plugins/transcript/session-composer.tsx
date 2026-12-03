// The composer wired to a conversation (`SessionComposer`, target §18): the field (`Composer`, whichever implementation
// the page has) sending through the feed's `submit` with a request id per send, and stopping through `abort` while the
// agent works for a holder with Stop. Nothing for a reader without Send (no disabled composer). It holds the same feed
// as the transcript (`useHeld`) and keeps the conversation's model following while it shows.

import { type Context, type WithTicks, withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLive } from "@earendil-works/p4/v1/web";
import { useCallback, useSyncExternalStore } from "react";
import { TranscriptFeed } from "./contract.ts";
import { Composer, type SessionComposerProps } from "./contract.web.ts";
import type { ConversationModel, ConversationModels, FeedRef } from "./conversation-model.ts";

/** The session's composer (see the file's head). */
export function SessionComposerView(props: SessionComposerProps & { readonly models: ConversationModels }) {
	const live = useLive(useHeld(TranscriptFeed, { session: props.session, conversation: props.conversation }));
	const sender = withTicks(live, "read", "send");
	if (sender === undefined) return null;
	// Read gives the parts of the feed the model uses.
	return <Wired {...props} model={props.models.of(sender as unknown as FeedRef)} feed={sender} />;
}

/** The field over a feed granted Send (and Read): Stop while the agent works, for a holder with Stop. */
function Wired(props: SessionComposerProps & { readonly model: ConversationModel; readonly feed: Sender }) {
	const { model, feed } = props;
	useSyncExternalStore(model.subscribe.bind(model), () => model.arrived());
	const busy = useSyncExternalStore(
		(listener) => model.live.subscribe("busy", listener),
		() => model.live.get("busy"),
	);
	const send = useCallback(
		async (text: string, ctx: Context) => {
			await feed.submit({ text, requestId: crypto.randomUUID() }, ctx);
		},
		[feed],
	);
	const stopper = withTicks(feed, "stop");
	const stop = useCallback(
		async (ctx: Context) => {
			await stopper?.abort(ctx);
		},
		[stopper],
	);
	return (
		<Composer
			draft={`${props.session}/${props.conversation}`}
			send={send}
			stop={busy && stopper !== undefined ? stop : undefined}
		/>
	);
}

/** A feed granted Read and Send. */
type Sender = WithTicks<typeof TranscriptFeed, ["read", "send"]>;
