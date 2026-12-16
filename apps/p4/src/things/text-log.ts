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
 * Batch `seq` of client `client`, taken by the owner: its counter and the mutations it applied (those it dropped left
 * out, so a row replays the same on every copy; none when it dropped them all: the row is still the evidence that the
 * batch was taken, so a retry of it changes nothing). Tag 0.
 */
export const EditRow = tuple([lit(0), Counter, ClientNumber, BatchSeq, arr(Mutation)]);

/**
 * A client given its number. With a `mark` (a digest of its caller's key: readers follow the log, and a caller key is
 * not theirs to see) it is a member of the text from here on, its batches taken in order; without (`""`), only the
 * number, for the server's own edits, which never retry. Persisted with the log, so no number is given twice and a
 * member's evidence survives restarts. Tag 1.
 */
export const JoinRow = tuple([lit(1), Counter, ClientNumber, str()]);

/**
 * The ids made anew (`text-fold.ts`): from here on the text is one fresh run of lineage `lineage`. Every copy folds the
 * same way, and a client maps its pending edits by position at this row: nothing typed is lost. Tag 2.
 */
export const FoldRow = tuple([lit(2), Counter, str()]);

/** A client gone: its session closed with nothing pending, so no batch of it can come any more. Tag 3. */
export const LeaveRow = tuple([lit(3), Counter, ClientNumber]);

/** One row of the log (see `EditRow`, `JoinRow`, `FoldRow`, `LeaveRow`). */
export const TextRow = union([EditRow, JoinRow, FoldRow, LeaveRow]);

/** One row of the log (see `TextRow`). */
export type TextRow = Static<typeof TextRow>;

/**
 * The log window clients follow: the text's `lineage` (its ids' history: another one means the ids were made anew), the
 * counter before the first row kept (`first`), and the newest rows.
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

/** The parts of a state every snapshot has: its lineage, counter, the last client number given, the text and its ids. */
const SnapshotFields = {
	lineage: str(),
	counter: int({ min: 0 }),
	clients: int({ min: 0 }),
	text: str(),
	ids: SavedIds,
};

/** A text's whole state at a counter, as `textOpen` answers it: no member's mark or evidence goes out with it. */
export const TextSnapshot = obj(SnapshotFields);

/** A text's whole state (see `TextSnapshot`). */
export type TextSnapshot = Static<typeof TextSnapshot>;

/**
 * A member as stored: its client number, its caller's mark, the last batch the owner took from it (0: none), and the
 * counter it was last heard at (its join or its last batch).
 */
export const StoredMember = tuple([ClientNumber, str({ min: 1 }), int({ min: 0 }), int({ min: 0 })]);

/** A text's whole state as a source stores it: a snapshot and its members, in the order they joined. */
export const StoredSnapshot = obj({ ...SnapshotFields, members: arr(StoredMember) });

/** A text's whole state as stored (see `StoredSnapshot`). */
export type StoredSnapshot = Static<typeof StoredSnapshot>;

/**
 * What `textOpen` answers: the state now, the caller's client number on it, and the last batch of that client the
 * owner took (0 for a new number): what a client reopening knows of its own batches, whatever happened meanwhile.
 */
export const TextOpened = obj({ snapshot: TextSnapshot, client: ClientNumber, taken: int({ min: 0 }) });

/** What `textOpen` answers (see `TextOpened`). */
export type TextOpened = Static<typeof TextOpened>;

/** A member of a text: its caller's mark, the last batch the owner took from it, and when it was last heard. */
export type Member = { readonly mark: string; readonly seq: number; readonly seen: number };

/**
 * The most members a text keeps: a member that left cleanly is gone at once (`LeaveRow`); one whose page died without
 * a word stays as evidence until a join finds more than this, the one heard from least recently going first. A member
 * so forgotten that comes back is answered `resync` and joins anew: what it sent and saw refused goes again, and only a
 * batch whose answer it never had is given up (it can't be told apart from one taken).
 */
export const KEEP_MEMBERS = 1024;

/**
 * A text's state at a counter, as both sides keep it. The text is persistent (rows answer new states sharing the
 * rest). `members` is the one mutable part, the owner's alone (a client keeps none: `undefined`): a map shared along a
 * state's line, changed only as the last act of a step (after every check that can refuse it) and by `applyRow`; a
 * source whose commit failed rebuilds its state from storage.
 */
export type LogState = {
	readonly lineage: string;
	readonly counter: number;
	/** The last client number given. */
	readonly clients: number;
	readonly text: TextState;
	readonly members: Map<number, Member> | undefined;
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
			taken(state, row[2], row[3], row[1]);
			return { state: { ...state, counter: row[1], text }, changes };
		}
		case 1:
			if (row[3] !== "") admit(state, row[2], row[3], row[1]);
			return { state: { ...state, counter: row[1], clients: Math.max(state.clients, row[2]) }, changes: [] };
		case 2:
			// The text stays as it is: only its ids change.
			return { state: { ...folded(state, row[2]), counter: row[1] }, changes: [] };
		case 3:
			state.members?.delete(row[2]);
			return { state: { ...state, counter: row[1] }, changes: [] };
	}
}

/** `snapshot` as a client's state (no members): O(n) once, on a join or a resync. */
export function stateOfSnapshot(snapshot: TextSnapshot): LogState {
	return {
		lineage: snapshot.lineage,
		counter: snapshot.counter,
		clients: snapshot.clients,
		// The schema's arrays are readonly; `loadCompact` only reads them.
		text: { ids: IdList.loadCompact(snapshot.ids as CompactSavedIdList), text: textOf(snapshot.text) },
		members: undefined,
	};
}

/** `stored` as the owner's state, its members in the order they joined: O(n) once, on a load. */
export function stateOfStored(stored: StoredSnapshot): LogState {
	const members = new Map<number, Member>();
	for (const [client, mark, seq, seen] of stored.members) members.set(client, { mark, seq, seen });
	return { ...stateOfSnapshot(stored), members };
}

/** `state` as a snapshot: O(n) once, on a `textOpen`. */
export function snapshotOf(state: LogState): TextSnapshot {
	return {
		lineage: state.lineage,
		counter: state.counter,
		clients: state.clients,
		text: state.text.text.toString(),
		ids: state.text.ids.saveCompact(),
	};
}

/** `state` as a source stores it: O(n) once, at a checkpoint or a fold. */
export function storedOf(state: LogState): StoredSnapshot {
	const members: [number, string, number, number][] = [];
	for (const [client, { mark, seq, seen }] of ownersMembers(state)) members.push([client, mark, seq, seen]);
	return { ...snapshotOf(state), members };
}

/** A row's counter. */
export function counterOf(row: TextRow): number {
	return row[1];
}

/** What the owner made of a step: its new state and the row it commits. */
export type Step = { readonly state: LogState; readonly row: TextRow };

/**
 * Batch `seq` of client `client` applied by the owner to `state`: its mutations in order, those it can't anchor
 * dropped, and the row recording them (an empty one when it dropped all). Its member's evidence is `take`'s, the
 * step's last act.
 */
export function applyBatch(state: LogState, client: number, seq: number, mutations: readonly Mutation[]): Step {
	let text = state.text;
	const applied: Mutation[] = [];
	for (const mutation of mutations) {
		const result = applyMutation(text, mutation);
		if (result.kind === "dropped") continue;
		text = result.state;
		applied.push(mutation);
	}
	const counter = state.counter + 1;
	return { state: { ...state, counter, text }, row: [0, counter, client, seq, applied] };
}

/** Records batch `seq` of `client` as taken in `state` (its row at `counter`): a step's last act (see `LogState`). */
export function take(state: LogState, client: number, seq: number, counter: number): void {
	taken(state, client, seq, counter);
}

/**
 * A new client of `state`, a member for the caller marked `mark` (`""`: a number only, the server's own): its number,
 * never given before, and the row that records it.
 */
export function joined(state: LogState, mark: string): Step & { readonly client: number } {
	const counter = state.counter + 1;
	const client = state.clients + 1;
	if (mark !== "") admit(state, client, mark, counter);
	return { state: { ...state, counter, clients: client }, row: [1, counter, client, mark], client };
}

/** Member `client` of `state` gone, and the row that records it. */
export function left(state: LogState, client: number): Step {
	const counter = state.counter + 1;
	ownersMembers(state).delete(client);
	return { state: { ...state, counter }, row: [3, counter, client] };
}

/** The members of the owner's `state` (a client's has none). */
export function ownersMembers(state: LogState): Map<number, Member> {
	// Only the owner reads its members, and its states are made from storage, with them.
	return state.members as Map<number, Member>;
}

/** Member `client` took batch `seq` at `counter`: heard from then. A client keeps no members. */
function taken(state: LogState, client: number, seq: number, counter: number): void {
	const member = state.members?.get(client);
	if (member !== undefined) state.members?.set(client, { mark: member.mark, seq, seen: counter });
}

/**
 * Client `client` a member for `mark` from `counter` on; past `KEEP_MEMBERS`, the one heard from least recently goes
 * (O(members), only at a join past the bound). A client keeps no members.
 */
function admit(state: LogState, client: number, mark: string, counter: number): void {
	const members = state.members;
	if (members === undefined) return;
	members.set(client, { mark, seq: 0, seen: counter });
	if (members.size <= KEEP_MEMBERS) return;
	let oldest: [number, number] | undefined;
	for (const [number, { seen }] of members) if (oldest === undefined || seen < oldest[1]) oldest = [number, seen];
	if (oldest !== undefined) members.delete(oldest[0]);
}
