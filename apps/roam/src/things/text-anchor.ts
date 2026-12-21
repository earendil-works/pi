// A stretch of a shared text named by its characters' ids (target §4, "A text per thing", "Anchors"): what a comment
// or a note on the text holds, so it moves with the edits around it and inside it, and says so once every character
// it named was deleted. Ids name characters within one lineage only (`text-fold.ts`): a page re-anchors what it holds
// at a fold by position (`FoldBridge`), and the owner answers only anchors of the text's lineage now.

import { int, lit, obj, type Static, str, tuple, union } from "@earendil-works/pi-roam/v1";
import type { ElementId, IdList } from "articulated";

/** An id as an anchor names it: its bunch and counter. */
const AnchorId = tuple([str({ min: 1 }), int({ min: 0 })]);

/** A stretch of a text: the lineage its ids are of, the id of its first character and of its last. */
export const TextAnchor = obj({ lineage: str(), start: AnchorId, end: AnchorId });

/** A stretch of a text (see `TextAnchor`). */
export type TextAnchor = Static<typeof TextAnchor>;

/** What an anchor names in a text now: its stretch's text and place, or nothing left of it (every character deleted). */
export const TextQuote = union([
	obj({ kind: lit("text"), from: int({ min: 0 }), to: int({ min: 0 }), text: str() }),
	obj({ kind: lit("deleted") }),
]);

/** What an anchor names in a text now (see `TextQuote`). */
export type TextQuote = Static<typeof TextQuote>;

/**
 * Where an anchor is in a text now: its stretch (from and to, and the anchor as the text's lineage names it now), every
 * character of it deleted, or `lost`: named in a lineage older than the last fold this side saw, or ids not here.
 */
export type AnchorRange =
	| { readonly kind: "range"; readonly from: number; readonly to: number; readonly anchor: TextAnchor }
	| { readonly kind: "deleted" }
	| { readonly kind: "lost" };

/** The stretch from `from` to `to` (excluded; `to > from`) of the text whose ids are `ids`, of lineage `lineage`. */
export function anchorOf(ids: IdList, lineage: string, from: number, to: number): TextAnchor {
	const start = ids.at(from);
	const end = ids.at(to - 1);
	return { lineage, start: [start.bunchId, start.counter], end: [end.bunchId, end.counter] };
}

/**
 * Where `anchor` (of the lineage `ids` are of) is in `ids`' text: O(log n). `undefined` when an id isn't known here (a
 * row not arrived yet, or ids no text of this lineage made).
 */
export function placeOf(ids: IdList, anchor: TextAnchor): { from: number; to: number } | "deleted" | undefined {
	const start: ElementId = { bunchId: anchor.start[0], counter: anchor.start[1] };
	const end: ElementId = { bunchId: anchor.end[0], counter: anchor.end[1] };
	if (!ids.isKnown(start) || !ids.isKnown(end)) return undefined;
	const from = ids.indexOf(start, "right");
	const to = ids.indexOf(end, "left") + 1;
	return to > from ? { from, to } : "deleted";
}

/**
 * The last fold a side saw: the ids of the text it showed right before it, of lineage `from` (tombstones included), and
 * right after it, of lineage `into`. Both name the same text character by character (a fold changes no character), so
 * an anchor of `from` maps onto `into` exactly, by position. Kept until the next fold.
 */
export type FoldBridge = {
	readonly from: string;
	readonly into: string;
	readonly before: IdList;
	readonly after: IdList;
};

/** `anchor`, of the bridge's old lineage, as the lineage it folded into names it; `deleted` when nothing of it was left. */
export function acrossFold(bridge: FoldBridge, anchor: TextAnchor): TextAnchor | "deleted" | undefined {
	const stretch = placeOf(bridge.before, anchor);
	if (stretch === undefined || stretch === "deleted") return stretch;
	return anchorOf(bridge.after, bridge.into, stretch.from, stretch.to);
}
