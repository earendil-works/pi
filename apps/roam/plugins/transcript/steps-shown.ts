// Which runs the steps views of a session show, kept in a page slot per session, for the run's line's pressed look.
// Each view keeps its own entry (by its `useId`, so two views of one session each keep theirs) and takes only its own
// away when it stops, also when a plugin reload unmounts it. A line re-renders only when its look changes; a line
// outside an area is never marked (it opens no view).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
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
 * The runs each session's steps views show, by session. A slot kept only in the page (no `stored`) has no version, so a
 * change of its entries' shape is a change of its name: a live reload never reads an entry of the old shape.
 */
const StepsShown = transcriptWeb.pageSlot<readonly ShownRun[]>("steps-shown-in-areas", { initial: NONE });

/**
 * Marks `run` of `conversation` shown by the calling steps view of `session`, in its area, while it shows it: not while
 * its pane is kept mounted, hidden (`usePaneShown`).
 */
export function useShowRun(session: SessionId, conversation: ConversationKey, run: string): void {
	const viewer = useId();
	const area = useSessionSide()?.area ?? viewer;
	const shown = usePaneShown();
	// The setter alone, no subscription: a view showing a run renders not for another area's change.
	const { set } = slotOf(useHost(), StepsShown, session);
	// Its entry replaced in one set when it shows another run (the line it left and the line it shows render once each),
	// taken away while its pane is hidden and when the view goes.
	useEffect(() => {
		set((before) => {
			const others = before.filter((each) => each.viewer !== viewer);
			return shown ? [...others, { viewer, area, conversation, run }] : others;
		});
	}, [set, viewer, area, conversation, run, shown]);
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
