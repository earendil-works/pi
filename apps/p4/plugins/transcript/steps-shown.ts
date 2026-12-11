// Which run the steps view shows in a session, kept in the page's state while the view shows it: the view writes it,
// and each run's line reads it for its pressed look (Max's Ticker spec: "The line keeps its pressed background, so it
// is clear which run the view is about").

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { usePageState } from "@earendil-works/p4/v1/web";
import { transcriptPlugin } from "./plugin.ts";

/** The run the steps view shows: its conversation and its first step's id (`stepId`); none while it shows none. */
export type ShownRun = { readonly conversation: ConversationKey; readonly run: string } | undefined;

const SHOWN = transcriptPlugin.id("steps-shown");

/**
 * The run the steps view of `session` shows, and its setter. Page state is shared by every plugin, so the key starts
 * with the plugin's name; a session's id (a UUID) holds no `:`.
 */
export function useShownRun(session: SessionId): readonly [ShownRun, (run: ShownRun) => void] {
	return usePageState<ShownRun>(`${SHOWN}:${session}`, undefined);
}
