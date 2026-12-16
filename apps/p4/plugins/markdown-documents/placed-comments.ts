// Where the comments not sent yet are in the live text now: each anchor found in the text the session shows (O(log n)
// each), its stretch's place, or that every character of it was deleted. An anchor the session can't follow (made
// before a fold this page didn't see: a page loaded after it) is found again by its selected words, the first match in
// the text, and anchored anew; not found, its text is gone. What is seen is written back to the comments: an anchor
// named anew (across a fold, or found again), so the next page load finds it on the text's ids now, and a deletion
// (`null`), for good: kept as an anchor, a deletion would turn into a lost anchor at the next fold and be found again
// on other words.

import type { TextAnchor } from "@earendil-works/p4/v1";
import type { SlotHandle } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo } from "react";
import type { DraftComments } from "./comment-drafts.ts";
import type { OpenText, Shown } from "./live-text.ts";
import { wordsIn } from "./source-range.ts";

/** Where a comment is now: its stretch of the live text (offsets in it) and its anchor there, or deleted. */
export type Placement =
	| { readonly kind: "range"; readonly from: number; readonly to: number; readonly anchor: TextAnchor }
	| { readonly kind: "deleted" };

/**
 * Where each of `drafts`' comments is in `shown`, the text `session` shows now (one placement per comment, in order,
 * placed again at each change, a fold's too); anchors named anew written back through `slot`.
 */
export function usePlacedComments(
	session: OpenText["session"],
	shown: Shown,
	drafts: DraftComments | null,
	slot: SlotHandle<DraftComments | null>,
): readonly Placement[] {
	const placements = useMemo(() => {
		if (drafts === null) return NONE;
		// The text as a string only when a comment must be found by its words.
		let text: string | undefined;
		return drafts.comments.map((comment): Placement => {
			if (comment.anchor === null) return DELETED;
			const range = session.rangeOf(comment.anchor);
			if (range.kind !== "lost") return range;
			text ??= shown.text.toString();
			const found = comment.selected === "" ? undefined : wordsIn(text, comment.selected);
			if (found === undefined) return DELETED;
			return { kind: "range", from: found.start, to: found.end, anchor: session.anchor(found.start, found.end) };
		});
	}, [session, shown, drafts]);
	useEffect(() => {
		if (drafts === null) return;
		const renamed = drafts.comments.map((comment, index) => {
			const anchor = anchorOf(placements[index]!);
			return anchor === comment.anchor ? comment : { ...comment, anchor };
		});
		// Only the comments these placements are of: another pane may have changed them meanwhile.
		if (renamed.some((comment, index) => comment !== drafts.comments[index]) && slot.read() === drafts)
			slot.set({ ...drafts, comments: renamed });
	}, [drafts, placements, slot]);
	return placements;
}

/** What a comment keeps of `placement`: its anchor as the text names it now, or `null`: deleted. */
function anchorOf(placement: Placement): TextAnchor | null {
	return placement.kind === "range" ? placement.anchor : null;
}

const NONE: readonly Placement[] = [];

const DELETED: Placement = { kind: "deleted" };
