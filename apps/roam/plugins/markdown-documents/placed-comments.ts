// Where the comments not sent yet are in the live text: each anchor found in the text the session shows (O(log n)
// each), its stretch's place, or that every character of it was deleted. An anchor the session can't follow (made
// before a fold this page didn't see: a page loaded after it) is found again by its selected words, the first match in
// the text, and anchored anew; not found, its text is gone. That is what the panel shows. What the comments keep is
// the owner's committed text's (`session.committedRangeOf`, told at each acknowledgement of the person's own edits): an
// anchor named anew (across a fold, or found again), so the next page load finds it on the text's ids now, and a
// deletion (`null`), for good: kept as an anchor, a deletion would turn into a lost anchor at the next fold and be found
// again on other words. A deletion only the person's own pending edits made is shown but not kept: the owner may
// refuse those edits, and the words come back.

import type { TextAnchor } from "@earendil-works/pi-roam/v1";
import type { SlotHandle } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo } from "react";
import type { DraftComment, DraftComments } from "./comment-drafts.ts";
import type { OpenText, Shown } from "./live-text.ts";
import { wordsIn } from "./source-range.ts";

/** Where a comment is now: its stretch of the live text (offsets in it) and its anchor there, or deleted. */
export type Placement =
	| { readonly kind: "range"; readonly from: number; readonly to: number; readonly anchor: TextAnchor }
	| { readonly kind: "deleted" };

/**
 * Where each of `drafts`' comments is in `shown`, the text `session` shows now (one placement per comment, in order,
 * placed again at each change, a fold's and an acknowledgement's too); what the committed text says of each written back
 * through `slot` (`committedAnchorOf`).
 */
export function usePlacedComments(
	session: OpenText["session"],
	shown: Shown,
	drafts: DraftComments | null,
	slot: SlotHandle<DraftComments | null>,
): readonly Placement[] {
	const placements = useMemo(() => {
		if (drafts === null) return NONE;
		const text = textOnce(shown.text);
		return drafts.comments.map((comment) => placementOf(session, comment, text));
	}, [session, shown, drafts]);
	useEffect(() => {
		if (drafts === null) return;
		const text = textOnce(shown.text);
		const kept = drafts.comments.map((comment) => {
			const anchor = committedAnchorOf(session, comment, text);
			return anchor === undefined || anchor === comment.anchor ? comment : { ...comment, anchor };
		});
		// Only the comments these placements are of: another pane may have changed them meanwhile.
		if (kept.some((comment, index) => comment !== drafts.comments[index]) && slot.read() === drafts)
			slot.set({ ...drafts, comments: kept });
	}, [session, shown, drafts, slot]);
	return placements;
}

/**
 * Where `comment` is in the text as the owner committed it: its anchor as that text names it, `null` once every
 * character of it is deleted there, or `undefined` while that can't be told (it is found again only on characters the
 * person's own pending edits made, or not found while some are pending). `text` is the text shown, read only when the
 * comment must be found by its words.
 */
export function committedAnchorOf(
	session: OpenText["session"],
	comment: DraftComment,
	text: () => string,
): TextAnchor | null | undefined {
	if (comment.anchor === null) return null;
	const committed = session.committedRangeOf(comment.anchor);
	if (committed.kind === "range") return committed.anchor;
	if (committed.kind === "deleted") return null;
	const found = comment.selected === "" ? undefined : wordsIn(text(), comment.selected);
	if (found === undefined) return session.pending ? undefined : null;
	const again = session.committedRangeOf(session.anchor(found.start, found.end));
	return again.kind === "range" ? again.anchor : undefined;
}

/** Where `comment` is in the text `session` shows (`text`, read only when it must be found by its words). */
export function placementOf(session: OpenText["session"], comment: DraftComment, text: () => string): Placement {
	if (comment.anchor === null) return DELETED;
	const range = session.rangeOf(comment.anchor);
	if (range.kind !== "lost") return range;
	const found = comment.selected === "" ? undefined : wordsIn(text(), comment.selected);
	if (found === undefined) return DELETED;
	return { kind: "range", from: found.start, to: found.end, anchor: session.anchor(found.start, found.end) };
}

/** `text` as a string, made at the first call only: a comment is found by its words rarely, and the string is O(n). */
export function textOnce(text: OpenText["session"]["text"]): () => string {
	let string: string | undefined;
	return () => {
		string ??= text.toString();
		return string;
	};
}

const NONE: readonly Placement[] = [];

const DELETED: Placement = { kind: "deleted" };
