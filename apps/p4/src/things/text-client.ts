// A shared text on a client (target §4, "A text per thing"): server reconciliation, as jot does it. The client keeps the
// owner's state as of the last row it applied, and its own pending batches; the text it shows is the pending batches
// replayed over that state. Its own edits show at once (they apply to the shown text and join the open batch); each
// row from the owner applies to the owner's state and the pending batches replay over it. Replay is idempotent (an
// insert whose ids are known is skipped, a delete of deleted characters changes nothing), so a batch sent again after
// its answer was lost does no harm. No transforms: a mutation names ids, which mean the same on every state.
//
// Cost: an edit or a row costs O(edit · log n); a replay O(pending · log n). The changes handed to the editor are
// CodeMirror change sets built from the mutations' own changes (never a diff of the whole text), trimmed so text that
// went out and came back unchanged (a client's own batch coming back as a row) changes nothing on screen.

import { ChangeSet, type ChangeSpec, type Text } from "@codemirror/state";
import type { ElementId, IdList } from "articulated";
import { applyRow, type LogState, stateOfSnapshot, type TextLog, type TextOpened, type TextRow } from "./text-log.ts";
import {
	type Applied,
	applyMutation,
	type Mutation,
	splitsPair,
	type TextChange,
	type TextState,
	textOf,
} from "./text-mutations.ts";

/** A batch on its way: what the client sends as `textEdit`'s arguments (with its lineage and number). */
export type OutgoingBatch = {
	readonly lineage: string;
	readonly client: number;
	readonly seq: number;
	readonly mutations: readonly Mutation[];
};

/** What a log value means to the client: changes for the editor (none: `undefined`), or a resync to do first. */
export type Received =
	| { readonly kind: "changes"; readonly changes: ChangeSet | undefined }
	| { readonly kind: "resync" };

/** A cursor as ids: the id to its left (`null` bunch: the start), so text typed at it by others goes to its right. */
export type CursorIds = readonly [bunch: string | null, counter: number];

/**
 * Where a batch is: `open` takes more edits (not sent yet), `ready` waits to be sent as it is (sent once and its call
 * failed, or closed by a later batch), `out` is being sent, `answered` was applied by the owner at `counter` and waits
 * for that row.
 */
type BatchState =
	| { readonly kind: "open" }
	| { readonly kind: "ready" }
	| { readonly kind: "out" }
	| { readonly kind: "answered"; readonly counter: number };

/** A pending batch: its number, its mutations in order, the text they insert (UTF-16 code units), and where it is. */
type Batch = { readonly seq: number; mutations: Mutation[]; inserted: number; state: BatchState };

/**
 * The most text one batch inserts, in UTF-16 code units: a batch is one call over the page's link, whose frame carries
 * at most 1 MiB, and a code unit is at most 3 bytes of UTF-8 (a surrogate pair 4 for two), so a batch stays under
 * 768 KiB plus its ids. A longer insert (a paste of a large file) is cut into consecutive inserts of one run, each batch
 * its own call, sent in order: the owner applies them as one insert.
 */
export const BATCH_TEXT_MAX = 256 * 1024;

/** Where the editor's text stood before a change: the text shown, and the change taking the pending edits off it. */
type From = { readonly before: Text; readonly undo: ChangeSet };

/** The client's own run of ids it is typing into: its bunch and the next counter. */
type OwnRun = { readonly bunch: string; next: number };

/** Characters a word is made of: an insert next to one is in a word (jot's rule, Unicode letters and digits). */
const WORD = /[\p{L}\p{N}_]/u;

/** A shared text as one client sees and edits it (see the file's head). */
export class TextClient {
	#server: LogState;
	#client: number;
	#shown: TextState;
	/** From the owner's text to the shown one: the pending batches' changes. */
	#pendingChanges: ChangeSet;
	readonly #pending: Batch[] = [];
	#nextSeq = 1;
	#bunches = 0;
	#run: OwnRun | undefined;

	/** A client of the text `opened` describes (the owner's state at a counter and this client's number). */
	constructor(opened: TextOpened) {
		this.#server = stateOfSnapshot(opened.snapshot);
		this.#client = opened.client;
		this.#shown = this.#server.text;
		this.#pendingChanges = ChangeSet.empty(this.#shown.text.length);
	}

	/** The text shown: the owner's with the pending batches replayed over it. */
	get text(): Text {
		return this.#shown.text;
	}

	/** The ids of the text shown. */
	get ids(): IdList {
		return this.#shown.ids;
	}

	/** This client's number on the text. */
	get client(): number {
		return this.#client;
	}

	/** The lineage of the owner's state it follows. */
	get lineage(): string {
		return this.#server.lineage;
	}

	/** The counter of the last row applied. */
	get counter(): number {
		return this.#server.counter;
	}

	/** Whether a batch is being sent. */
	get sending(): boolean {
		return this.#pending.some((batch) => batch.state.kind === "out");
	}

	/** Whether edits wait to be sent or answered. */
	get pending(): boolean {
		return this.#pending.length > 0;
	}

	/**
	 * Takes the editor's `changes` (on the shown text) as mutations into the open batch. Answers the correction the
	 * editor applies when a change couldn't be taken as it was (one splitting a surrogate pair), else `undefined`.
	 */
	edit(changes: ChangeSet): ChangeSet | undefined {
		const before = this.#shown.text;
		let made = ChangeSet.empty(before.length);
		let dropped = false;
		changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
			// In the text as the changes before this one left it, this one starts at `fromB`.
			if (toA > fromA) {
				const applied = this.#take(this.#deleteOf(fromB, fromB + (toA - fromA)));
				if (applied.kind === "applied") made = made.compose(changeSet(applied.change, made.newLength));
				else dropped = true;
			}
			const text = inserted.toString();
			for (let at = 0; at < text.length; ) {
				const end = pieceEnd(text, at);
				const mutation = this.#insertOf(fromB + at, text.slice(at, end));
				const applied = mutation === undefined ? undefined : this.#take(mutation);
				if (applied?.kind === "applied") made = made.compose(changeSet(applied.change, made.newLength));
				else dropped = true;
				at = end;
			}
		});
		this.#pendingChanges = this.#pendingChanges.compose(made);
		return dropped ? trimmed(changes.invert(before).compose(made), changes.apply(before)) : undefined;
	}

	/** The next batch to send, unless one is being sent: the oldest not sent (marked `out`). */
	send(): OutgoingBatch | undefined {
		if (this.sending) return undefined;
		const batch = this.#pending.find((pending) => pending.state.kind === "open" || pending.state.kind === "ready");
		if (batch === undefined) return undefined;
		batch.state = { kind: "out" };
		return { lineage: this.#server.lineage, client: this.#client, seq: batch.seq, mutations: batch.mutations };
	}

	/** Batch `seq` was applied by the owner at `counter` (or applied nothing by then): dropped once that row is here. */
	answered(seq: number, counter: number): void {
		const batch = this.#pending.find((pending) => pending.seq === seq);
		if (batch === undefined) return;
		if (counter <= this.#server.counter) this.#pending.splice(this.#pending.indexOf(batch), 1);
		else batch.state = { kind: "answered", counter };
	}

	/** Batch `seq`'s call failed (the link went, the owner restarted): it is sent again, as it was. */
	failed(seq: number): void {
		const batch = this.#pending.find((pending) => pending.seq === seq);
		if (batch !== undefined) batch.state = { kind: "ready" };
	}

	/**
	 * Batch `seq` was refused for good (the text would grow past its bound): dropped, its edits taken back. Answers the
	 * editor's changes.
	 */
	refused(seq: number): ChangeSet | undefined {
		const at = this.#pending.findIndex((pending) => pending.seq === seq);
		if (at < 0) return undefined;
		this.#pending.splice(at, 1);
		return this.#replayed(this.#server, ChangeSet.empty(this.#server.text.text.length));
	}

	/** Takes the owner's log window: its new rows apply, the pending batches replay. */
	receive(log: TextLog): Received {
		const server = this.#server;
		// Nothing stored yet when this value was made: the snapshot read since is newer.
		if (log.lineage === "") return { kind: "changes", changes: undefined };
		if (log.first > server.counter) return { kind: "resync" };
		const from = this.#from();
		let state = server;
		const changes: TextChange[] = [];
		for (let at = server.counter - log.first; at < log.rows.length; at++) {
			const row = log.rows[at]!;
			// A fold: the pending edits are mapped by position onto the fresh ids, exactly, before it applies.
			if (row[0] === 2) this.#refold(state, row);
			const applied = applyRow(state, row);
			state = applied.state;
			changes.push(...applied.changes);
		}
		// Another lineage with no fold among the rows taken: the window lost it.
		if (state.lineage !== log.lineage) return { kind: "resync" };
		if (state === server) return { kind: "changes", changes: undefined };
		this.#dropAnswered(state.counter);
		return {
			kind: "changes",
			changes: this.#replayed(state, sequential(changes, server.text.text.length), from),
		};
	}

	/**
	 * Fold row `row` arrived on `state`, the owner's state right before it: the pending batches, replayed over it, are
	 * changes by position, made anew as one open batch on the folded state's fresh ids (which match `state`'s text
	 * character by character). A batch out is superseded: the owner refuses it on the old lineage, and its answer finds
	 * nothing here. The text shown doesn't change. Cost: O(pending · log n).
	 */
	#refold(state: LogState, row: Extract<TextRow, readonly [2, ...unknown[]]>): void {
		const positional = sequential(replayedOver(state.text, this.#pending).changes, state.text.text.length);
		this.#pending.splice(0, this.#pending.length);
		this.#run = undefined;
		this.#shown = applyRow(state, row).state.text;
		this.#pendingChanges = ChangeSet.empty(state.text.text.length);
		this.edit(positional);
	}

	/**
	 * Takes a snapshot read after a resync was asked for (no batch being sent): the owner's state now and this client's
	 * number (its own again on the same lineage, else a new one). The pending batches replay over it by their ids.
	 * Answers the editor's changes.
	 */
	resync(opened: TextOpened): ChangeSet | undefined {
		const before = this.#server.text.text;
		const server = stateOfSnapshot(opened.snapshot);
		// The same number on the same lineage keeps its bunches: a new one starts its own.
		if (opened.client !== this.#client) {
			this.#client = opened.client;
			this.#bunches = 0;
		}
		this.#run = undefined;
		if (server.lineage !== this.#server.lineage) return this.#remapped(server);
		// Applied batches are in the snapshot: what is answered was there before it was answered.
		this.#pending.splice(
			0,
			this.#pending.length,
			...this.#pending.filter((batch) => batch.state.kind !== "answered"),
		);
		return this.#replayed(server, differenceOf(before, server.text.text));
	}

	/**
	 * Takes `server`, a snapshot of another lineage (the owner folded the ids, `text-fold.ts`), whose ids the pending
	 * mutations don't name: they are mapped by position instead. The answered batches are in the snapshot already: they
	 * go onto the old state first, so they are no difference. The others' changes on that state are mapped over the
	 * difference to the snapshot's text (`ChangeSet.map`), and made anew as one open batch on the new ids. Nothing typed
	 * is lost. Answers the editor's changes. Cost: one difference of the two texts (O(n), once per fold) and O(pending).
	 */
	#remapped(server: LogState): ChangeSet | undefined {
		const shownBefore = this.#shown.text;
		const answered = this.#pending.filter((batch) => batch.state.kind === "answered");
		const base = replayedOver(this.#server.text, answered).state;
		const remaining = this.#pending.filter((batch) => batch.state.kind !== "answered");
		const pending = sequential(replayedOver(base, remaining).changes, base.text.length);
		const difference = differenceOf(base.text, server.text.text);
		const mapped = pending.map(difference);
		this.#server = server;
		this.#shown = server.text;
		this.#pending.splice(0, this.#pending.length);
		this.#pendingChanges = ChangeSet.empty(server.text.text.length);
		// Made anew on the new ids, as the editor's own edits are.
		this.edit(mapped);
		return trimmed(pending.invert(base.text).compose(difference).compose(this.#pendingChanges), shownBefore);
	}

	/** The cursor at `position` of the shown text, as ids. */
	cursorAt(position: number): CursorIds {
		const id = this.#shown.ids.cursorAt(position, "left");
		return id === null ? [null, 0] : [id.bunchId, id.counter];
	}

	/** Where `cursor` is in the shown text, or `undefined` when its id is unknown here (not arrived yet, or remade). */
	positionOf([bunch, counter]: CursorIds): number | undefined {
		if (bunch === null) return 0;
		const id: ElementId = { bunchId: bunch, counter };
		const { ids } = this.#shown;
		return ids.isKnown(id) ? ids.cursorIndex(id, "left") : undefined;
	}

	/**
	 * The owner's new state is `server`, reached from the old one by `rows` (changes on its text): the pending batches
	 * replay over it. Answers the editor's changes, from the text shown before to the one shown now.
	 */
	#replayed(server: LogState, rows: ChangeSet, from: From = this.#from()): ChangeSet | undefined {
		const { before, undo } = from;
		this.#server = server;
		const replayed = replayedOver(server.text, this.#pending);
		const redo = sequential(replayed.changes, server.text.text.length);
		this.#shown = replayed.state;
		this.#pendingChanges = redo;
		// Nothing pending before: the rows are the change. Else the pending edits came off, the rows went in, and the
		// pending edits went back on: trimmed, what came back unchanged changes nothing.
		if (undo.empty) return rows.empty && redo.empty ? undefined : rows.compose(redo);
		return trimmed(undo.compose(rows).compose(redo), before);
	}

	/** Where the editor's text stands now: the text shown, and the change taking the pending edits off it. */
	#from(): From {
		return { before: this.#shown.text, undo: this.#pendingChanges.invert(this.#server.text.text) };
	}

	/** Drops the answered batches whose rows have arrived (the owner's counter is now `counter`). */
	#dropAnswered(counter: number): void {
		for (let at = this.#pending.length - 1; at >= 0; at--) {
			const { state } = this.#pending[at]!;
			if (state.kind === "answered" && state.counter <= counter) this.#pending.splice(at, 1);
		}
	}

	/**
	 * Applies `mutation` to the shown text and puts it into the open batch, joined with the one before when it can; a
	 * batch it would take past `BATCH_TEXT_MAX` is closed first, and it goes into a new one.
	 */
	#take(mutation: Mutation): Applied {
		const applied = applyMutation(this.#shown, mutation);
		if (applied.kind === "dropped") return applied;
		const size = applied.change.insert.length;
		const open = this.#pending.at(-1);
		if (open?.state.kind === "open" && open.inserted + size > BATCH_TEXT_MAX) open.state = { kind: "ready" };
		const batch = this.#openBatch();
		batch.inserted += size;
		const last = batch.mutations.at(-1);
		const joined = last === undefined ? undefined : joinedOf(last, mutation, this.#shown.ids);
		if (joined === undefined) batch.mutations.push(mutation);
		else batch.mutations[batch.mutations.length - 1] = joined;
		this.#shown = applied.state;
		return applied;
	}

	/** The batch taking edits: the newest if still open, else a new one. */
	#openBatch(): Batch {
		const last = this.#pending.at(-1);
		if (last?.state.kind === "open") return last;
		const batch: Batch = { seq: this.#nextSeq++, mutations: [], inserted: 0, state: { kind: "open" } };
		this.#pending.push(batch);
		return batch;
	}

	/** The delete of the shown text from `from` to `to`. */
	#deleteOf(from: number, to: number): Mutation {
		const { ids } = this.#shown;
		const start = ids.at(from);
		const end = ids.at(to - 1);
		return [4, start.bunchId, start.counter, end.bunchId, end.counter, to - from];
	}

	/** The insert of `content` at `at` of the shown text, continuing the client's run when it types at its end. */
	#insertOf(at: number, content: string): Mutation | undefined {
		const { ids, text } = this.#shown;
		if (splitsPair(text, at) || !content.isWellFormed()) return undefined;
		const after = at === 0 ? null : ids.at(at - 1);
		const inWord =
			WORD.test(content[0]!) && (WORD.test(text.sliceString(at - 1, at)) || WORD.test(text.sliceString(at, at + 1)));
		const run = this.#run;
		if (after !== null && run !== undefined && after.bunchId === run.bunch && after.counter + 1 === run.next) {
			run.next += content.length;
			return [inWord ? 1 : 0, after.bunchId, after.counter, content];
		}
		const bunch = `${this.#client.toString(36)}.${(this.#bunches++).toString(36)}`;
		this.#run = { bunch, next: content.length };
		return [inWord ? 3 : 2, after?.bunchId ?? null, after?.counter ?? 0, bunch, 0, content];
	}
}

/**
 * Where the piece of `text` starting at `at` ends: `BATCH_TEXT_MAX` code units on, or the text's end, never between
 * the halves of a surrogate pair.
 */
function pieceEnd(text: string, at: number): number {
	const end = at + BATCH_TEXT_MAX;
	if (end >= text.length) return text.length;
	return isHigh(text.charCodeAt(end - 1)) ? end - 1 : end;
}

/** `batches`' mutations applied in order over `state`, those that can't be dropped: the state after them and their changes. */
function replayedOver(
	state: TextState,
	batches: readonly Batch[],
): { readonly state: TextState; readonly changes: TextChange[] } {
	let over = state;
	const changes: TextChange[] = [];
	for (const batch of batches) {
		for (const mutation of batch.mutations) {
			const applied = applyMutation(over, mutation);
			if (applied.kind === "dropped") continue;
			over = applied.state;
			changes.push(applied.change);
		}
	}
	return { state: over, changes };
}

/**
 * `changes`, each on the text the ones before it left (from a text of `length`), as one change set. Composed pairwise:
 * O(k log k) for k changes, where composing them one by one would cost O(k²) (each compose walks both sets).
 */
function sequential(changes: readonly TextChange[], length: number): ChangeSet {
	let sets: ChangeSet[] = [];
	let at = length;
	for (const change of changes) {
		const set = changeSet(change, at);
		sets.push(set);
		at = set.newLength;
	}
	if (sets.length === 0) return ChangeSet.empty(length);
	while (sets.length > 1) {
		const next: ChangeSet[] = [];
		for (let i = 0; i < sets.length; i += 2)
			next.push(i + 1 < sets.length ? sets[i]!.compose(sets[i + 1]!) : sets[i]!);
		sets = next;
	}
	return sets[0]!;
}

/** `change` as a change set on a text of `length`. */
function changeSet(change: TextChange, length: number): ChangeSet {
	return ChangeSet.of({ from: change.from, to: change.to, insert: textOf(change.insert) }, length);
}

/**
 * `last` and `next` as one mutation when `next` continues it (`ids`: the shown text's, `last` applied): typing on at
 * the end of a run extends its insert; a backspace or delete right beside a delete widens it. `undefined` otherwise.
 */
function joinedOf(last: Mutation, next: Mutation, ids: IdList): Mutation | undefined {
	if (next[0] === 0 || next[0] === 1) {
		// `next`'s anchor is `last`'s last id and its ids follow on: one run.
		if (last[0] === 0 || last[0] === 1) {
			if (last[1] !== next[1] || last[2] + last[3].length !== next[2]) return undefined;
			return [last[0], last[1], last[2], last[3] + next[3]];
		}
		if (last[0] === 2 || last[0] === 3) {
			if (last[3] !== next[1] || last[4] + last[5].length - 1 !== next[2]) return undefined;
			return [last[0], last[1], last[2], last[3], last[4], last[5] + next[3]];
		}
		return undefined;
	}
	if (next[0] !== 4 || last[0] !== 4) return undefined;
	const start = { bunchId: last[1], counter: last[2] };
	const end = { bunchId: last[3], counter: last[4] };
	// Only a delete the shown text took (a replay may have dropped it): its characters are gone, and its place is where
	// both its ends now point.
	if (!ids.isKnown(start) || !ids.isKnown(end) || ids.has(start) || ids.has(end)) return undefined;
	const place = ids.indexOf(start, "right");
	if (ids.indexOf({ bunchId: next[3], counter: next[4] }, "left") + 1 === place)
		return [4, next[1], next[2], last[3], last[4], last[5] + next[5]];
	if (ids.indexOf({ bunchId: next[1], counter: next[2] }, "right") === place)
		return [4, last[1], last[2], next[3], next[4], last[5] + next[5]];
	return undefined;
}

/**
 * `changes` (on `before`) with what each change took out and put back alike left out: the editor then changes only
 * what differs. Cost: the changed stretches' length, never the text's.
 */
function trimmed(changes: ChangeSet, before: Text): ChangeSet | undefined {
	const specs: ChangeSpec[] = [];
	changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
		const removed = before.sliceString(fromA, toA);
		const insert = inserted.toString();
		let head = 0;
		const shorter = Math.min(removed.length, insert.length);
		while (head < shorter && removed.charCodeAt(head) === insert.charCodeAt(head)) head++;
		let tail = 0;
		while (
			tail < shorter - head &&
			removed.charCodeAt(removed.length - 1 - tail) === insert.charCodeAt(insert.length - 1 - tail)
		)
			tail++;
		// Never between the halves of a surrogate pair.
		if (head > 0 && isHigh(removed.charCodeAt(head - 1))) head--;
		if (tail > 0 && isLow(removed.charCodeAt(removed.length - tail))) tail--;
		if (head + tail === removed.length && head + tail === insert.length) return;
		specs.push({
			from: fromA + head,
			to: toA - tail,
			insert: textOf(insert.slice(head, insert.length - tail)),
		});
	});
	return specs.length === 0 ? undefined : ChangeSet.of(specs, before.length);
}

/**
 * The change from `before` to `after` as one stretch: what lies between their common start and end. O(n) once: only a
 * resync, which has no rows to go by, takes it.
 */
function differenceOf(before: Text, after: Text): ChangeSet {
	const a = before.toString();
	const b = after.toString();
	let head = 0;
	const shorter = Math.min(a.length, b.length);
	while (head < shorter && a.charCodeAt(head) === b.charCodeAt(head)) head++;
	let tail = 0;
	while (tail < shorter - head && a.charCodeAt(a.length - 1 - tail) === b.charCodeAt(b.length - 1 - tail)) tail++;
	if (head > 0 && isHigh(a.charCodeAt(head - 1))) head--;
	if (tail > 0 && isLow(a.charCodeAt(a.length - tail))) tail--;
	return ChangeSet.of(
		head + tail >= a.length && head + tail >= b.length
			? []
			: [{ from: head, to: a.length - tail, insert: textOf(b.slice(head, b.length - tail)) }],
		a.length,
	);
}

function isHigh(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

function isLow(code: number): boolean {
	return code >= 0xdc00 && code <= 0xdfff;
}
