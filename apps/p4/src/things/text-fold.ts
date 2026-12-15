// When a shared text's ids are made anew (target §4, "A text per thing", "Folds"): a deleted id stays known (a
// tombstone), so an insert sent after it still lands, and every edit splits runs of ids. Over a long history the id list
// outgrows the text: a 100 KB document after 100,000 edits would carry a list of 1-2 MB to every open, in memory and in
// storage. So the owner folds: the text as it is, with fresh ids (one run), no tombstones, as a new lineage. The fold is
// a row of the log like any other (`FoldRow`): every copy makes the same fresh ids from the same text, and a client maps
// its pending edits by position at that row (`text-client.ts`), exactly, so nothing it typed is lost. A client further
// behind than the log's window reads the new snapshot and maps them over the difference of the texts instead.
//
// Measured every so many mutations (`FoldWatch`): one walk of the list's runs, O(runs), at most once per eighth of its
// runs' worth of mutations, so its cost per mutation stays constant.

import { IdList } from "articulated";
import type { LogState, TextRow } from "./text-log.ts";

/**
 * A fold is due once the saved id list weighs more than a quarter of the text plus this: an open then carries at most
 * about a quarter more than the text, and a list this small is not worth even a fold's small cost (one row every client
 * applies, an O(pending) remap of their edits, one snapshot the store writes).
 */
export const FOLD_IDS_BEYOND = 16 * 1024;

/** How many mutations at least between two measures of the list: a small text is measured no more often than this. */
const MEASURE_EVERY = 256;

/** What the owner keeps between measures: the mutations applied since the last, and the list's runs then. */
export type FoldWatch = { since: number; runs: number };

/** A watch for a text opened now: measured at its first chance. */
export function foldWatch(): FoldWatch {
	return { since: MEASURE_EVERY, runs: 0 };
}

/** The list's shape, as a measure finds it: its runs present and deleted, and its saved size. */
export type IdsMeasure = { readonly present: number; readonly deleted: number; readonly bytes: number };

/** The list of `state` measured: O(its runs). */
export function measureIds(state: LogState): IdsMeasure {
	let present = 0;
	let deleted = 0;
	for (const run of state.text.ids.save()) {
		if (run.isDeleted) deleted++;
		else present++;
	}
	return { present, deleted, bytes: savedBytes(state) };
}

/** About the bytes of `state`'s ids saved compactly as JSON: each bunch id quoted, each number's digits and a comma. */
function savedBytes(state: LogState): number {
	const saved = state.text.ids.saveCompact();
	let bytes = 0;
	for (const bunch of saved.bunchIds) bytes += bunch.length + 3;
	for (const numbers of [saved.signedCounts, saved.startCounterDeltas, saved.startCounterValues])
		for (const n of numbers) bytes += (n < 0 ? 2 : 1) + (n === 0 ? 1 : Math.floor(Math.log10(Math.abs(n))) + 1);
	return bytes;
}

/**
 * Whether `state` is due a fold, after `mutations` more were applied (`watch` keeps count): its deleted runs outnumber
 * its present ones, or its saved list outweighs a quarter of the text plus `FOLD_IDS_BEYOND`. Measures only when enough
 * mutations passed.
 */
export function foldDue(state: LogState, mutations: number, watch: FoldWatch): boolean {
	watch.since += mutations;
	if (watch.since < Math.max(MEASURE_EVERY, watch.runs / 8)) return false;
	watch.since = 0;
	const { present, deleted, bytes } = measureIds(state);
	watch.runs = present + deleted;
	return deleted > present || bytes > state.text.text.length / 4 + FOLD_IDS_BEYOND;
}

/**
 * The most members a text keeps past a fold: a member that left cleanly is gone at once (`LeaveRow`); one whose session
 * died without a word stays as evidence until a fold finds more than this, the oldest going first. A client so long
 * gone reopens as a new member, and its batch whose answer it never had is not sent again (it can't be told apart from
 * one taken).
 */
export const KEEP_MEMBERS = 1024;

/**
 * `state` folded into lineage `lineage`: the same text (the same rope, shared) and counter, its ids one fresh run, no
 * tombstones, its members past `KEEP_MEMBERS` gone (the oldest first: they joined in order). O(1) but for those.
 */
export function folded(state: LogState, lineage: string): LogState {
	let over = state.members.size - KEEP_MEMBERS;
	for (const client of state.members.keys()) {
		if (over-- <= 0) break;
		state.members.delete(client);
	}
	const { text } = state.text;
	const ids =
		text.length === 0 ? IdList.new() : IdList.new().insertAfter(null, { bunchId: "0.0", counter: 0 }, text.length);
	return { ...state, lineage, text: { ids, text } };
}

/** The fold of `state` into lineage `lineage` as a step of the owner: the folded state at the next counter and its row. */
export function foldStep(state: LogState, lineage: string): { readonly state: LogState; readonly row: TextRow } {
	const counter = state.counter + 1;
	return { state: { ...folded(state, lineage), counter }, row: [2, counter, lineage] };
}
