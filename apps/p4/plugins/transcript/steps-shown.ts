// Which runs the steps views of a session show, kept in a page slot per session: each steps view adds its own entry
// while it shows a run (by its `useId`, so two views of one session, in two areas or two frames, each keep theirs),
// with the area it shows in (`SessionSide.area`; outside an area its own key), and takes only its own away when it
// stops, also when a plugin reload unmounts it; each run's line reads whether a steps view of its own area shows its
// run, for its pressed look (Max's Ticker spec: "The line keeps its pressed background, so it is clear which run the
// view is about"), and re-renders only when that changes. Two areas of one session showing different runs each mark
// only their own line; a line outside an area is never marked (it opens no view).

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { slotOf, useHost } from "@earendil-works/p4/v1/web";
import { useEffect, useId, useSyncExternalStore } from "react";
import { useSessionSide } from "./contract.web.ts";
import { transcriptWeb } from "./web-plugin.ts";

/**
 * A run a steps view shows: the view (its `useId`), the area it shows in, the run's conversation and its first step's
 * id (`stepId`).
 */
type ShownRun = {
	readonly viewer: string;
	readonly area: string;
	readonly conversation: ConversationKey;
	readonly run: string;
};

/** None shown. */
const NONE: readonly ShownRun[] = [];

/**
 * The runs each session's steps views show, by session. Its name is new with the entries' `area`: a slot kept only in the
 * page (no `stored`) has no version, so a change of its shape is a change of its name, and a live reload never reads an
 * entry of the old shape.
 */
const StepsShown = transcriptWeb.pageSlot<readonly ShownRun[]>("steps-shown-in-areas", { initial: NONE });

/** Marks `run` of `conversation` shown by the calling steps view of `session`, in its area, while it shows it. */
export function useShowRun(session: SessionId, conversation: ConversationKey, run: string): void {
	const viewer = useId();
	const area = useSessionSide()?.area ?? viewer;
	// The setter alone, no subscription: a view showing a run renders not for another area's change.
	const { set } = slotOf(useHost(), StepsShown, session);
	// Its entry replaced in one set when it shows another run (the line it left and the line it shows render once each),
	// taken away when the view goes.
	useEffect(() => {
		set((before) => [...before.filter((each) => each.viewer !== viewer), { viewer, area, conversation, run }]);
	}, [set, viewer, area, conversation, run]);
	useEffect(
		() => () => {
			set((before) => before.filter((each) => each.viewer !== viewer));
		},
		[set, viewer],
	);
}

/**
 * Whether a steps view of `session` in the caller's area shows `run` of `conversation` (none: no run yet; outside an
 * area: not shown).
 */
export function useRunShown(session: SessionId, conversation: ConversationKey, run: string | undefined): boolean {
	const area = useSessionSide()?.area;
	const slot = slotOf(useHost(), StepsShown, session);
	return useSyncExternalStore(slot.subscribe, () =>
		run === undefined || area === undefined
			? false
			: slot.read().some((each) => each.area === area && each.conversation === conversation && each.run === run),
	);
}
