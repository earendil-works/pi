// How much of a turn the transcript shows, a setting in the person's own modal route: the rest goes on its run's lines
// and into the steps view.

import { oneOf } from "@earendil-works/pi-roam/v1";
import { transcriptPlugin } from "./plugin.ts";

/**
 * How much of a turn shows. 1: only its answer and results, its notes, thinking and calls on one line per turn. 2 (the
 * default): its texts, thinking and calls on a line between them. 3: its thinking as a row of its own, closed, only
 * runs of calls on lines. 4: its thinking open in full and each call a row of its own, no lines.
 */
export type Detail = 1 | 2 | 3 | 4;

/** Whether answers with more tool calls are shown as notes in the activity row. */
export function groupsNotes(detail: Detail): boolean {
	return detail === 1;
}

/** The person's detail level, for all of their pages. */
export const DetailLevel = transcriptPlugin.preference<Detail>("detail", {
	version: 1,
	schema: oneOf(1, 2, 3, 4),
	default: 2,
});
