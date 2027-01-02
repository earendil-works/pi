// In place of the transcript's `conversation-hold.ts`: the feed is the page's own fake server, there from the start.

import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import type { ConversationHold } from "../plugins/transcript/conversation-hold.ts";
import { ConversationModel, type FeedRef } from "../plugins/transcript/conversation-model.ts";
import { FRAMES } from "../plugins/transcript/live-store.ts";
import { SERVER } from "./start.ts";

const feed = SERVER.feed as unknown as FeedRef;
const model = new ConversationModel(feed, FRAMES);
const HOLD = {
	kind: "ready",
	conversation: "bench",
	feed: { data: {}, can: { read: feed }, plain: {} },
	model,
} as unknown as ConversationHold;

export function useConversationHold(): ConversationHold {
	const { overlap } = useAction();
	const run = useEffectEvent(overlap);
	useEffect(() => model.follow(run), []);
	return HOLD;
}
