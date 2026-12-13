// Which run the steps view shows in a session, kept in a page slot per session while the view shows it: the view
// writes it, and each run's line reads it for its pressed look (Max's Ticker spec: "The line keeps its pressed
// background, so it is clear which run the view is about").

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { usePageSlot } from "@earendil-works/p4/v1/web";
import { transcriptWeb } from "./web-plugin.ts";

/** The run the steps view shows: its conversation and its first step's id (`stepId`); none while it shows none. */
export type ShownRun = { readonly conversation: ConversationKey; readonly run: string } | undefined;

/** The run each session's steps view shows, by session. */
const StepsShown = transcriptWeb.pageSlot<ShownRun>("steps-shown", { initial: undefined });

/** The run the steps view of `session` shows, and its setter. */
export function useShownRun(session: SessionId): readonly [ShownRun, (run: ShownRun) => void] {
	return usePageSlot(StepsShown, session);
}
