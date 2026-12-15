// A shared text's log (target §4, "A text per thing"): the rows its owner commits, in order, each one counter more than
// the one before. A client follows the newest rows (`TextLog`, the kind's `text` state: each batch one small row on the
// wire, never the text) and reads the whole state once (`TextSnapshot`, `textOpen`) when it joins or falls behind the
// window. Rows travel as tuples, their first element the tag. A fold (the ids made anew, `text-fold.ts`) is a row too.

import { arr, int, lit, obj, type Static, str, tuple, union } from "@earendil-works/p4/v1";
import { type CompactSavedIdList, IdList } from "articulated";
import { folded } from "./text-fold.ts";
import { applyMutation, Mutation, type TextChange, type TextState, textOf } from "./text-mutations.ts";

/** A client's number on a text: given by the owner at `textOpen`, never twice; its bunches are `<number>.<k>`. */
export const ClientNumber = int({ min: 1 });

/** A batch's number among its client's (1 for its first). */
export const BatchSeq = int({ min: 1 });

/** A row's counter: 1 for a text's first row, one more for each. */
export const Counter = int({ min: 1 });

/**
 * A batch the owner applied: its counter, the client and batch it came from, and the mutations it applied (those it
 * dropped are left out, so a row replays the same on every copy). Tag 0.
 */
export const EditRow = tuple([lit(0), Counter, ClientNumber, BatchSeq, arr(Mutation, { min: 1 })]);

/** A client given its number (persisted with the log, so no number is given twice). Tag 1. */
export const JoinRow = tuple([lit(1), Counter, ClientNumber]);

/**
 * The ids made anew (`text-fold.ts`): from here on the text is one fresh run of lineage `lineage`. Every copy folds the
 * same way, and a client maps its pending edits by position at this row: nothing typed is lost. Tag 2.
 */
export const FoldRow = tuple([lit(2), Counter, str()]);

/** One row of the log (see `EditRow`, `JoinRow`, `FoldRow`). */
export const TextRow = union([EditRow, JoinRow, FoldRow]);

/** One row of the log (see `TextRow`). */
export type TextRow = Static<typeof TextRow>;

/**
 * The log window clients follow: the text's `lineage` (its ids' history: another one means the ids were made anew, so
 * a client resyncs from a snapshot), the counter before the first row kept (`first`), and the newest rows.
 */
export const TextLog = obj({ lineage: str(), first: int({ min: 0 }), rows: arr(TextRow) });

/** The log window (see `TextLog`). */
export type TextLog = Static<typeof TextLog>;

/** A text's ids as `articulated` saves them compactly (`IdList.saveCompact`): runs, tombstones included. */
export const SavedIds = obj({
	bunchIds: arr(str()),
	signedCounts: arr(int()),
	startCounterDeltas: arr(int()),
	startCounterValues: arr(int()),
});

/**
 * A text's whole state at a counter: its lineage, the last client number given (`clients`), the text and its ids. What
 * a source stores and what `textOpen` answers (with the caller's new number beside it).
 */
export const TextSnapshot = obj({
	lineage: str(),
	counter: int({ min: 0 }),
	clients: int({ min: 0 }),
	text: str(),
	ids: SavedIds,
});

/** A text's whole state (see `TextSnapshot`). */
export type TextSnapshot = Static<typeof TextSnapshot>;

/** What `textOpen` answers: the state now and the caller's new client number on it. */
export const TextOpened = obj({ snapshot: TextSnapshot, client: ClientNumber });

/** What `textOpen` answers (see `TextOpened`). */
export type TextOpened = Static<typeof TextOpened>;

/** A text's state at a counter, as both sides keep it (persistent: rows answer new states). */
export type LogState = {
	readonly lineage: string;
	readonly counter: number;
	/** The last client number given. */
	readonly clients: number;
	readonly text: TextState;
};

/** What applying a row did: the new state and the changes it made to the text, in order. */
export type RowApplied = { readonly state: LogState; readonly changes: readonly TextChange[] };

/** `row` applied to `state` (its counter is the next one: rows apply in order). */
export function applyRow(state: LogState, row: TextRow): RowApplied {
	switch (row[0]) {
		case 0: {
			let text = state.text;
			const changes: TextChange[] = [];
			for (const mutation of row[4]) {
				const applied = applyMutation(text, mutation);
				// Every mutation in a row applied where it was committed, on the same state: it applies here too.
				if (applied.kind === "dropped") continue;
				text = applied.state;
				changes.push(applied.change);
			}
			return { state: { ...state, counter: row[1], text }, changes };
		}
		case 1:
			return { state: { ...state, counter: row[1], clients: Math.max(state.clients, row[2]) }, changes: [] };
		case 2:
			// The text stays as it is: only its ids change.
			return { state: { ...folded(state, row[2]), counter: row[1] }, changes: [] };
	}
}

/** `snapshot` as a state: O(n) once, on a join or a resync. */
export function stateOfSnapshot(snapshot: TextSnapshot): LogState {
	return {
		lineage: snapshot.lineage,
		counter: snapshot.counter,
		clients: snapshot.clients,
		text: { ids: IdList.loadCompact(snapshot.ids as CompactSavedIdList), text: textOf(snapshot.text) },
	};
}

/** `state` as a snapshot: O(n) once, on a `textOpen` or a store's fold. */
export function snapshotOf(state: LogState): TextSnapshot {
	return {
		lineage: state.lineage,
		counter: state.counter,
		clients: state.clients,
		text: state.text.text.toString(),
		ids: state.text.ids.saveCompact(),
	};
}

/** Whether `row` is batch `seq` of client `client`. */
export function isBatch(row: TextRow, client: number, seq: number): boolean {
	return row[0] === 0 && row[2] === client && row[3] === seq;
}

/** A row's counter. */
export function counterOf(row: TextRow): number {
	return row[1];
}

/** What the owner made of a batch: its new state and the row it commits, none when every mutation was dropped. */
export type BatchApplied = { readonly state: LogState; readonly row: TextRow | undefined };

/** Batch `seq` of client `client` applied by the owner to `state`: its mutations in order, those it can't anchor dropped. */
export function applyBatch(state: LogState, client: number, seq: number, mutations: readonly Mutation[]): BatchApplied {
	let text = state.text;
	const applied: Mutation[] = [];
	for (const mutation of mutations) {
		const result = applyMutation(text, mutation);
		if (result.kind === "dropped") continue;
		text = result.state;
		applied.push(mutation);
	}
	if (applied.length === 0) return { state, row: undefined };
	const counter = state.counter + 1;
	return { state: { ...state, counter, text }, row: [0, counter, client, seq, applied] };
}

/** A new client on `state`: its number, never given before, and the row that records it. */
export function joined(state: LogState): BatchApplied & { readonly client: number } {
	const counter = state.counter + 1;
	const client = state.clients + 1;
	return { state: { ...state, counter, clients: client }, row: [1, counter, client], client };
}
