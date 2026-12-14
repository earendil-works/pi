// Which runs the steps views of a session show, kept in a page slot per session: each steps view adds its own entry
// while it shows a run (by its `useId`, so two views of one session, in two areas or two frames, each keep theirs) and
// takes only its own away when it stops, also when a plugin reload unmounts it; each run's line reads whether a steps
// view shows its run, for its pressed look (Max's Ticker spec: "The line keeps its pressed background, so it is clear
// which run the view is about"), and re-renders only when that changes. Two views of one session showing different
// runs both mark their lines in each area: the slot knows views, not areas.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { slotOf, useHost, usePageSlot } from "@earendil-works/p4/v1/web";
import { useEffect, useId, useSyncExternalStore } from "react";
import { transcriptWeb } from "./web-plugin.ts";

/** A run a steps view shows: the view (its `useId`), the run's conversation and its first step's id (`stepId`). */
type ShownRun = { readonly viewer: string; readonly conversation: ConversationKey; readonly run: string };

/** None shown. */
const NONE: readonly ShownRun[] = [];

/** The runs each session's steps views show, by session. */
const StepsShown = transcriptWeb.pageSlot<readonly ShownRun[]>("steps-shown-runs", { initial: NONE });

/** Marks `run` of `conversation` shown by the calling steps view of `session` while it shows it. */
export function useShowRun(session: SessionId, conversation: ConversationKey, run: string): void {
	const viewer = useId();
	const [, set] = usePageSlot(StepsShown, session);
	// Its entry replaced in one set when it shows another run (the line it left and the line it shows render once each),
	// taken away when the view goes.
	useEffect(() => {
		set((before) => [...before.filter((each) => each.viewer !== viewer), { viewer, conversation, run }]);
	}, [set, viewer, conversation, run]);
	useEffect(() => () => set((before) => before.filter((each) => each.viewer !== viewer)), [set, viewer]);
}

/** Whether a steps view of `session` shows `run` of `conversation` (none: no run yet, not shown). */
export function useRunShown(session: SessionId, conversation: ConversationKey, run: string | undefined): boolean {
	const slot = slotOf(useHost(), StepsShown, session);
	return useSyncExternalStore(slot.subscribe, () =>
		run === undefined ? false : slot.read().some((each) => each.conversation === conversation && each.run === run),
	);
}
