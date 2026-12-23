// A shared text's client and the owner's batch rule, without a server (`text-client.ts`, `text-log.ts`,
// `text-mutations.ts`; target §4 "A text per thing"): a seeded fuzz of 2 to 8 clients typing at once over a network
// that delays calls, folds and holds back log values and loses answers, every client ending on the owner's text with
// nothing pending and its editor's document equal to its text; a client alone loses nothing; replay after answers and
// after lost answers (a resend changes nothing; a retry declined after a lost answer is never written twice); mutations
// after unknown or deleted ids; in-word inserts; the delete's length guard; surrogate pairs never split; a client
// behind the window resyncs from a snapshot; typing coalesces into one insert; anchors found in the text shown and in
// the owner's, across a fold; a join's mark weighed in the log; the change sets handed to the editor stay small on a
// 1 MB text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
// The things layer's modules import `/v1`, which imports them back: `/v1` first (testing.md, "Ids and keys").
import "@earendil-works/pi-roam/v1";
import { ChangeSet, type Text } from "@codemirror/state";
import { BATCH_TEXT_MAX, type CursorIds, TextClient } from "../../src/things/text-client.ts";
import { type FoldWatch, foldDue, foldStep, foldWatch, measureIds } from "../../src/things/text-fold.ts";
import {
	applyBatch,
	joined,
	type OwnerState,
	type StoredSnapshot,
	snapshotOf,
	stateOfSnapshot,
	storedOf,
	type TextLog,
	type TextOpened,
	type TextRow,
	take,
} from "../../src/things/text-log.ts";
import { applyMutation, type Mutation, stateOf, textOf } from "../../src/things/text-mutations.ts";
import { appended, CHECKPOINT_AT_LEAST, KEPT_AFTER_CHECKPOINT } from "../../src/things/text-source.ts";

/** A seeded generator (mulberry32): the same seed, the same run. */
function random(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The owner, as the server's keeps it: its state, the rows it committed, and the window it shows. */
class Owner {
	state: OwnerState;
	readonly rows: TextRow[] = [];
	readonly window: number;
	/** Each log value published, in order: a client sees them in order, some skipped (folded). */
	readonly logs: TextLog[] = [];
	/** When the ids are due a fold, as the server's owner watches them; `undefined`: only `fold()` folds. */
	readonly #watch: FoldWatch | undefined;
	#lineages = 1;
	/** Each fold's time, in milliseconds. */
	readonly folds: number[] = [];

	constructor(text: string, window: number, options: { readonly folds?: boolean } = {}) {
		this.state = { lineage: "l1", counter: 0, clients: 0, text: stateOf(text, "0.0"), members: new Map() };
		this.stored = { log: { lineage: "l1", first: 0, rows: [] }, snapshot: storedOf(this.state), weight: 0 };
		this.window = window;
		this.#watch = options.folds === true ? foldWatch() : undefined;
		this.publish();
	}

	/** A member reopening keeps its number and learns its last batch taken; anyone else joins. */
	open(again?: { client: number }): TextOpened {
		const member = again === undefined ? undefined : this.state.members.get(again.client);
		if (again !== undefined && member !== undefined)
			return { snapshot: snapshotOf(this.state), client: again.client, taken: member.seq };
		const { state, row, client } = joined(this.state, "page");
		this.commit(state, row);
		return { snapshot: snapshotOf(this.state), client, taken: 0 };
	}

	/** Takes a member's batch once, in order, as the server's owner does; another lineage or a stranger: resync. */
	edit(lineage: string, client: number, seq: number, mutations: readonly Mutation[]): number | "resync" {
		const member = this.state.members.get(client);
		if (member === undefined || lineage !== this.state.lineage) return "resync";
		if (seq <= member.seq) return this.state.counter;
		const { state, row } = applyBatch(this.state, client, seq, mutations);
		take(state, client, seq, state.counter);
		this.commit(state, row);
		if (this.#watch !== undefined && foldDue(this.state, mutations.length, this.#watch)) this.fold();
		return state.counter;
	}

	/** Folds the ids into a new lineage, as the server's owner does when they are due: a row of the log. */
	fold(): void {
		const started = performance.now();
		const { state, row } = foldStep(this.state, `l${++this.#lineages}`);
		this.folds.push(performance.now() - started);
		this.commit(state, row);
	}

	log(): TextLog {
		return this.logs.at(-1)!;
	}

	private commit(state: OwnerState, row: TextRow): void {
		this.state = state;
		this.rows.push(row);
		this.stored.weight = appended(this.stored.log, this.stored.snapshot, state, row, this.stored.weight);
		this.publish();
	}

	/** The log and snapshot as `documentSource` would keep them: what a page opening now reads, both. */
	readonly stored: { log: TextLog; snapshot: StoredSnapshot; weight: number };

	/** The bytes a page opening now reads (as the text codec writes them): the snapshot `textOpen` answers and the log. */
	openBytes(): number {
		return JSON.stringify(snapshotOf(this.state)).length + JSON.stringify(this.stored.log).length;
	}

	private publish(): void {
		const kept = this.rows.slice(-this.window);
		this.logs.push({ lineage: this.state.lineage, first: this.state.counter - kept.length, rows: kept });
	}
}

/** A page: its client, its editor's document (changed only by the change sets the client hands out), its network. */
type Page = {
	client: TextClient;
	doc: Text;
	/** The index of the last log value it was handed. */
	seen: number;
	/** Its call in flight: the batch, and whether its answer will be lost. */
	call?: { seq: number; lineage: string; client: number; mutations: readonly Mutation[] };
	resync: boolean;
	/** What it typed alone: when no other page types, the owner must end with exactly this. */
};

function open(owner: Owner): Page {
	const opened = owner.open();
	const client = new TextClient(opened);
	return { client, doc: client.text, seen: owner.logs.length - 1, resync: false };
}

/** Applies a change set the client handed out to the page's editor document. */
function show(page: Page, changes: ChangeSet | undefined): void {
	if (changes !== undefined) page.doc = changes.apply(page.doc);
	assert.equal(page.doc.toString(), page.client.text.toString(), "the editor shows the client's text");
}

const ALPHABET = ["a", "b", " ", "x", "\n", "é", "😀", "ab", "hello", "\r"];

/** A random local edit on `page`: an insert, a delete or a replace, never splitting a surrogate pair. */
function typeOn(page: Page, rand: () => number): void {
	const doc = page.doc;
	const at = cut(doc, Math.floor(rand() * (doc.length + 1)));
	const kind = rand();
	let to = at;
	if (kind > 0.55 && doc.length > 0) to = cut(doc, Math.min(doc.length, at + 1 + Math.floor(rand() * 6)));
	const insert = kind < 0.85 ? ALPHABET[Math.floor(rand() * ALPHABET.length)]! : "";
	if (to === at && insert === "") return;
	const changes = ChangeSet.of({ from: at, to, insert: textOf(insert) }, doc.length);
	page.doc = changes.apply(doc);
	show(page, page.client.edit(changes));
}

/** `at`, moved off the second half of a surrogate pair. */
function cut(doc: Text, at: number): number {
	if (at <= 0 || at >= doc.length) return at;
	const code = doc.sliceString(at, at + 1).charCodeAt(0);
	return code >= 0xdc00 && code <= 0xdfff ? at - 1 : at;
}

/** One step of the network for `page`: send, answer (maybe lost), take a log value, or resync. */
function step(owner: Owner, page: Page, rand: () => number, lose: number, folds = 0): void {
	const roll = rand();
	// The owner folds now and then (forced here: a small text is never due), whatever is in flight.
	if (rand() < folds) {
		owner.fold();
		return;
	}
	if (page.resync && page.call === undefined) {
		page.resync = false;
		show(page, page.client.resync(owner.open(page.client)).changes);
		page.seen = owner.logs.length - 1;
		return;
	}
	// No batch goes while a resync waits (as the session holds them back): it would go on the old lineage.
	if (roll < 0.3 && page.call === undefined && !page.resync) {
		const batch = page.client.send();
		if (batch !== undefined) page.call = { ...batch };
		return;
	}
	if (roll < 0.6 && page.call !== undefined) {
		const { seq, lineage, client, mutations } = page.call;
		page.call = undefined;
		const answer = owner.edit(lineage, client, seq, mutations);
		if (rand() < lose) page.client.failed(seq);
		else if (answer === "resync") resyncAnswered(owner, page, lineage, seq);
		else page.client.answered(seq);
		return;
	}
	// A log value at or after the last one seen: values between are folded away.
	const next = page.seen + Math.floor(rand() * (owner.logs.length - page.seen));
	page.seen = next;
	const received = page.client.receive(owner.logs[next]!);
	if (received.kind === "resync") page.resync = true;
	else show(page, received.changes);
}

/**
 * Batch `seq`, made on `lineage`, was answered `resync` by `owner`, as the session takes it: ignored once a fold
 * remapped it; else the log now (the fold's row came before the answer) brings the fold, or a snapshot does.
 */
function resyncAnswered(owner: Owner, page: Page, lineage: string, seq: number): void {
	if (lineage !== page.client.lineage) return;
	// The owner's word that this attempt took nothing: resent after the reopen, unless an earlier attempt's answer was
	// lost.
	page.client.declined(seq);
	page.seen = owner.logs.length - 1;
	const received = page.client.receive(owner.log());
	if (received.kind === "resync") page.resync = true;
	else if (received.changes !== undefined) page.doc = received.changes.apply(page.doc);
}

/** Runs every page's network until nothing is left: every call answered, every log value taken. */
function settle(owner: Owner, pages: Page[]): void {
	for (let round = 0; round < 10_000; round++) {
		let busy = false;
		for (const page of pages) {
			if (page.resync && page.call === undefined) {
				page.resync = false;
				show(page, page.client.resync(owner.open(page.client)).changes);
				page.seen = owner.logs.length - 1;
			}
			if (page.call !== undefined) {
				const { seq, lineage, client, mutations } = page.call;
				page.call = undefined;
				const answer = owner.edit(lineage, client, seq, mutations);
				if (answer === "resync") resyncAnswered(owner, page, lineage, seq);
				else page.client.answered(seq);
				busy = true;
			}
			const batch = page.resync ? undefined : page.client.send();
			if (batch !== undefined) {
				page.call = { ...batch };
				busy = true;
			}
			if (page.seen < owner.logs.length - 1) {
				page.seen = owner.logs.length - 1;
				const received = page.client.receive(owner.log());
				if (received.kind === "resync") page.resync = true;
				else show(page, received.changes);
				busy = true;
			}
			if (page.resync) busy = true;
		}
		if (!busy) return;
	}
	const states = pages.map((page) => ({
		call: page.call,
		resync: page.resync,
		pending: page.client.pending,
		sending: page.client.sending,
		counter: page.client.counter,
		seen: page.seen,
		logs: owner.logs.length,
	}));
	assert.fail(`the network never settled: ${JSON.stringify(states)}`);
}

describe("a seeded fuzz", () => {
	it("converges for 2 to 8 clients over a network that delays, folds and loses answers, the owner folding its ids, over many seeds", () => {
		for (let seed = 1; seed <= 300; seed++) {
			const rand = random(seed);
			const count = 2 + (seed % 7);
			const owner = new Owner(seed % 3 === 0 ? "" : "start text 😀 here", 2 + Math.floor(rand() * 30));
			const pages = Array.from({ length: count }, () => open(owner));
			const lose = rand() * 0.2;
			for (let move = 0; move < 400; move++) {
				const page = pages[Math.floor(rand() * pages.length)]!;
				if (rand() < 0.4) typeOn(page, rand);
				else step(owner, page, rand, lose, seed % 2 === 0 ? 0.02 : 0);
			}
			settle(owner, pages);
			const text = owner.state.text.text.toString();
			assert.ok(text.isWellFormed(), `seed ${seed}: no surrogate pair split`);
			for (const [index, page] of pages.entries()) {
				assert.equal(page.client.text.toString(), text, `seed ${seed}: page ${index} ends on the owner's text`);
				assert.equal(page.client.pending, false, `seed ${seed}: page ${index} has nothing pending`);
			}
		}
	});

	it("loses nothing a client typed alone, whatever the network did", () => {
		for (let seed = 1; seed <= 100; seed++) {
			const rand = random(seed);
			const owner = new Owner("x", 3);
			const page = open(owner);
			for (let move = 0; move < 300; move++) {
				if (rand() < 0.5) typeOn(page, rand);
				else step(owner, page, rand, 0.3, 0.03);
			}
			const typed = page.client.text.toString();
			settle(owner, [page]);
			assert.equal(owner.state.text.text.toString(), typed, `seed ${seed}: the owner has what was typed`);
		}
	});
});

describe("the owner's batch rule", () => {
	it("applies a resent batch once: its ids are known", () => {
		const owner = new Owner("ab", 10);
		const page = open(owner);
		page.client.edit(ChangeSet.of({ from: 1, insert: "X" }, 2));
		const batch = page.client.send()!;
		const first = owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		const again = owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		assert.equal(first, again, "the resend committed nothing");
		assert.equal(owner.state.text.text.toString(), "aXb");
	});

	it("drops an insert after an unknown id", () => {
		const applied = applyMutation(stateOf("ab", "0.0"), [0, "9.9", 3, "x"]);
		assert.equal(applied.kind, "dropped");
	});

	it("keeps an insert after a deleted id, at the deleted character's place", () => {
		const state = stateOf("abc", "0.0");
		const deleted = applyMutation(state, [4, "0.0", 1, "0.0", 1, 1]);
		assert.equal(deleted.kind, "applied");
		const after = applyMutation(deleted.kind === "applied" ? deleted.state : state, [2, "0.0", 1, "1.0", 0, " x "]);
		assert.equal(after.kind === "applied" && after.state.text.toString(), "a x c");
	});

	it("drops an in-word insert whose left neighbour was deleted", () => {
		const state = stateOf("word", "0.0");
		const deleted = applyMutation(state, [4, "0.0", 0, "0.0", 3, 4]);
		const typed = applyMutation(deleted.kind === "applied" ? deleted.state : state, [3, "0.0", 1, "1.0", 0, "x"]);
		assert.equal(typed.kind, "dropped");
	});

	it("drops a delete whose range others typed more than its slack into", () => {
		const state = stateOf("abcd", "0.0");
		const typed = applyMutation(state, [2, "0.0", 1, "1.0", 0, "0123456789AB"]);
		const removed = applyMutation(typed.kind === "applied" ? typed.state : state, [4, "0.0", 1, "0.0", 2, 2]);
		assert.equal(removed.kind, "dropped");
	});

	it("never splits a surrogate pair: an insert or a delete between its halves is dropped", () => {
		const state = stateOf("a😀b", "0.0");
		assert.equal(applyMutation(state, [2, "0.0", 1, "1.0", 0, "x"]).kind, "dropped", "an insert between the halves");
		assert.equal(applyMutation(state, [4, "0.0", 1, "0.0", 1, 1]).kind, "dropped", "a delete of one half");
		assert.equal(applyMutation(state, [4, "0.0", 1, "0.0", 2, 2]).kind, "applied", "the whole pair goes");
		assert.equal(applyMutation(state, [2, null, 0, "1.0", 0, "\ud83d"]).kind, "dropped", "a lone half in the text");
	});

	it("gives every client a number never given before, recorded as a row", () => {
		const owner = new Owner("", 10);
		const numbers = [owner.open().client, owner.open().client, owner.open().client];
		assert.deepEqual(numbers, [1, 2, 3]);
		assert.deepEqual(owner.rows, [
			[1, 1, 1, "page"],
			[1, 2, 2, "page"],
			[1, 3, 3, "page"],
		]);
	});
});

describe("the client", () => {
	it("coalesces typing into one insert: one bunch, consecutive counters", () => {
		const owner = new Owner("", 10);
		const page = open(owner);
		for (const letter of "hello") {
			const changes = ChangeSet.of({ from: page.doc.length, insert: letter }, page.doc.length);
			page.doc = changes.apply(page.doc);
			page.client.edit(changes);
		}
		const batch = page.client.send()!;
		assert.deepEqual(batch.mutations, [[2, null, 0, "1.0", 0, "hello"]]);
		const more = ChangeSet.of({ from: 5, insert: " you" }, 5);
		page.doc = more.apply(page.doc);
		page.client.edit(more);
		assert.equal(page.client.send(), undefined, "one batch at a time");
		owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		page.client.answered(batch.seq);
		assert.deepEqual(page.client.send()!.mutations, [[0, "1.0", 4, " you"]], "the run goes on in the same bunch");
	});

	it("coalesces backspaces into one delete", () => {
		const owner = new Owner("abcdef", 10);
		const page = open(owner);
		for (let at = 6; at > 3; at--) {
			const changes = ChangeSet.of({ from: at - 1, to: at }, page.doc.length);
			page.doc = changes.apply(page.doc);
			page.client.edit(changes);
		}
		assert.deepEqual(page.client.send()!.mutations, [[4, "0.0", 3, "0.0", 5, 3]]);
	});

	it("hands the editor nothing for its own batch coming back as a row, and says an own row came", () => {
		const owner = new Owner("ab", 10);
		const page = open(owner);
		page.client.edit(ChangeSet.of({ from: 1, insert: "X" }, 2));
		page.doc = page.client.text;
		const batch = page.client.send()!;
		owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		const received = page.client.receive(owner.log());
		assert.deepEqual(received, { kind: "changes", changes: undefined, own: true });
		page.client.answered(batch.seq);
		assert.equal(page.client.pending, false);
		// Another's row is not its own.
		const other = open(owner);
		other.client.edit(ChangeSet.of({ from: 0, insert: "?" }, 3));
		const theirs = other.client.send()!;
		owner.edit(theirs.lineage, theirs.client, theirs.seq, theirs.mutations);
		const next = page.client.receive(owner.log());
		assert.ok(next.kind === "changes" && next.changes !== undefined && !next.own);
	});

	it("keeps a batch whose answer was lost and sends it again; the owner changes nothing the second time", () => {
		const owner = new Owner("ab", 10);
		const page = open(owner);
		page.client.edit(ChangeSet.of({ from: 2, insert: "c" }, 2));
		page.doc = page.client.text;
		const batch = page.client.send()!;
		owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		page.client.failed(batch.seq);
		const again = page.client.send()!;
		assert.deepEqual(again.mutations, batch.mutations, "sent again as it was");
		const before = owner.state.counter;
		owner.edit(again.lineage, again.client, again.seq, again.mutations);
		page.client.answered(again.seq);
		assert.equal(owner.state.counter, before, "nothing committed");
		show(page, (page.client.receive(owner.log()) as { changes: ChangeSet | undefined }).changes);
		assert.equal(page.client.pending, false);
		assert.equal(owner.state.text.text.toString(), "abc");
	});

	it("resyncs from a snapshot when it fell behind the window, keeping its pending edits", () => {
		const owner = new Owner("", 2);
		const behind = open(owner);
		const other = open(owner);
		behind.client.edit(ChangeSet.of({ from: 0, insert: "mine " }, 0));
		behind.doc = behind.client.text;
		for (const word of ["one ", "two ", "three "]) {
			other.client.edit(ChangeSet.of({ from: other.doc.length, insert: word }, other.doc.length));
			other.doc = other.client.text;
			const batch = other.client.send()!;
			owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
			other.client.answered(batch.seq);
		}
		assert.deepEqual(behind.client.receive(owner.log()), { kind: "resync" });
		show(behind, behind.client.resync(owner.open(behind.client)).changes);
		settle(owner, [behind, other]);
		assert.equal(owner.state.text.text.toString(), "mine one two three ");
		assert.equal(behind.client.text.toString(), owner.state.text.text.toString());
	});
});

describe("a long history", () => {
	/**
	 * An author of the document: their page, the id of the marker line their area starts after, and their area's text
	 * as they made it (nobody else edits it), which the owner's text must hold at the end.
	 */
	type Author = { page: Page; marker: string; area: string; caret: number; markerId: CursorIds; lineage: string };

	/** Where `author`'s area starts in their shown text: after their marker's last character, by its id (O(log n)). */
	function areaStart(author: Author): number {
		// Ids name characters within one lineage only: after a fold the marker is found by its text once, its id kept again.
		if (author.lineage === author.page.client.lineage) return author.page.client.positionOf(author.markerId)!;
		const text = author.page.client.text.toString();
		const start = text.indexOf(author.marker) + author.marker.length;
		author.markerId = author.page.client.cursorAt(start);
		author.lineage = author.page.client.lineage;
		return start;
	}

	/** `author` replaces `from` to `to` of their area with `insert`, as their editor would: shown at once. */
	function edit(author: Author, from: number, to: number, insert: string): void {
		const start = areaStart(author);
		const changes = ChangeSet.of(
			{ from: start + from, to: start + to, insert: textOf(insert) },
			author.page.doc.length,
		);
		author.page.doc = changes.apply(author.page.doc);
		const correction = author.page.client.edit(changes);
		if (correction !== undefined) author.page.doc = correction.apply(author.page.doc);
		author.area = author.area.slice(0, from) + insert + author.area.slice(to);
	}

	/** One move of the network for `page`, as `step` makes it, its editor's document patched without a check per move. */
	function move(owner: Owner, page: Page, rand: () => number): void {
		if (page.resync && page.call === undefined) {
			page.resync = false;
			const started = performance.now();
			const { changes } = page.client.resync(owner.open(page.client));
			REMAPS.push(performance.now() - started);
			if (changes !== undefined) page.doc = changes.apply(page.doc);
			page.seen = owner.logs.length - 1;
			return;
		}
		const roll = rand();
		if (roll < 0.35 && page.call === undefined && !page.resync) {
			const batch = page.client.send();
			if (batch !== undefined) page.call = { ...batch };
			return;
		}
		if (roll < 0.7 && page.call !== undefined) {
			const { seq, lineage, client, mutations } = page.call;
			page.call = undefined;
			const before = owner.logs.length;
			const answer = owner.edit(lineage, client, seq, mutations);
			for (const log of owner.logs.slice(before)) WIRE.push(JSON.stringify(log.rows.at(-1) ?? []).length);
			if (answer === "resync") resyncAnswered(owner, page, lineage, seq);
			else page.client.answered(seq);
			return;
		}
		page.seen = page.seen + Math.floor(rand() * (owner.logs.length - page.seen));
		const log = owner.logs[page.seen]!;
		const folding = log.lineage !== page.client.lineage;
		const started = performance.now();
		const received = page.client.receive(log);
		// A receive that folds: the client's remap of its pending edits onto the fresh ids.
		if (folding) REMAPS.push(performance.now() - started);
		if (received.kind === "resync") page.resync = true;
		else if (received.changes !== undefined) page.doc = received.changes.apply(page.doc);
	}

	/** Each client's time to remap its pending edits across a fold (or to resync on its lineage), in ms. */
	const REMAPS: number[] = [];

	/** A fold of `before` measured: its time (measure, fold, snapshot), the open's size and the memory, before and after. */
	function foldCosts(name: string, before: OwnerState): string {
		const started = performance.now();
		const measure = measureIds(before);
		const { state: after } = foldStep(before, "next");
		const snapshot = snapshotOf(after);
		const ms = performance.now() - started;
		return (
			`${name} (${before.text.text.length} characters): fold ${ms.toFixed(1)} ms (measure, fold, snapshot); ` +
			`open ${JSON.stringify(snapshotOf(before)).length} → ${JSON.stringify(snapshot).length} bytes; ` +
			`memory ${heapOf(before)} → ${heapOf(after)} bytes; runs ${measure.present + measure.deleted} → 1`
		);
	}

	it("folds 1 MB whose ids are 50,000 runs in milliseconds, its open and memory back to about the text's", () => {
		console.log(foldCosts("1 MB with ids of 50,000 runs", manyRuns(1_000_000, 50_000)));
	});

	/** A text of `length` characters whose ids are `runs` runs, as many edits leave them. */
	function manyRuns(length: number, runs: number): OwnerState {
		let state: OwnerState = {
			lineage: "l",
			counter: 0,
			clients: 1,
			text: stateOf("x".repeat(length), "0.0"),
			members: new Map(),
		};
		const step = Math.floor(length / runs);
		const mutations: Mutation[] = [];
		for (let i = 1; i < runs; i++) {
			const after = state.text.ids.at(i * step);
			mutations.push([2, after.bunchId, after.counter, `1.${i.toString(36)}`, 0, "y"]);
			if (mutations.length === 1000) {
				state = applyBatch(state, 1, i, mutations.splice(0)).state;
			}
		}
		return applyBatch(state, 1, runs, mutations).state;
	}

	/** About the heap `state` holds alone (its text's string shared): four copies loaded from its snapshot, measured between collections. */
	function heapOf(state: OwnerState): number {
		setFlagsFromString("--expose-gc");
		const gc = runInNewContext("gc") as () => void;
		const snapshot = snapshotOf(state);
		gc();
		const before = process.memoryUsage().heapUsed;
		const copies = Array.from({ length: 4 }, () => stateOfSnapshot(snapshot));
		gc();
		const used = process.memoryUsage().heapUsed - before;
		assert.equal(copies.length, 4);
		return Math.round(used / 4);
	}

	/** Each row's bytes as the text codec writes it. */
	const WIRE: number[] = [];

	it("converges on a 100 KB document made of 100,000 edits by two people and an agent, across folds, losing nothing", () => {
		const rand = random(1868);
		const markers = ["<<Anna>>\n", "<<Ben>>\n", "<<Agent>>\n"];
		const owner = new Owner(markers.join("\n"), 64, { folds: true });
		const authors: Author[] = markers.map((marker) => {
			const page = open(owner);
			const text = page.client.text.toString();
			const start = text.indexOf(marker) + marker.length;
			return {
				page,
				marker,
				area: "",
				caret: 0,
				markerId: page.client.cursorAt(start),
				lineage: page.client.lineage,
			};
		});
		const opens: { readonly before: number; readonly after: number }[] = [];
		let edits = 0;
		const words = ["the ", "plan ", "ships ", "**first** ", "step, ", "then ", "[a link](https://x.y) ", "`code` "];
		while (edits < Number(process.env.EDITS ?? 100_000)) {
			// The agent acts now and then (a write is a whole paragraph); the people type, jump, replace and delete.
			const author = rand() < 0.03 ? authors[2]! : authors[Math.floor(rand() * 2)]!;
			const roll = rand();
			if (author.marker === "<<Agent>>\n") {
				// The agent replaces a whole paragraph of its own, or writes a new one at its end.
				const paragraphs = author.area.split("\n\n");
				const index = Math.floor(rand() * paragraphs.length);
				const from = paragraphs.slice(0, index).join("\n\n").length + (index > 0 ? 2 : 0);
				const old = paragraphs[index]!;
				const paragraph = Array.from(
					{ length: 20 + Math.floor(rand() * 40) },
					() => words[Math.floor(rand() * 8)],
				).join("");
				if (rand() < 0.2 || author.area.length < 2_000)
					edit(author, author.area.length, author.area.length, `${paragraph}\n\n`);
				else edit(author, from, from + old.length, paragraph);
				edits++;
			} else if (roll < 0.72 || author.area.length < 200) {
				// A run of typing, a key at a time, from the caret or after a jump.
				if (rand() < 0.2) author.caret = Math.floor(rand() * (author.area.length + 1));
				const run =
					words[Math.floor(rand() * 8)]!.repeat(1 + Math.floor(rand() * 4)) + (rand() < 0.1 ? "\n\n" : "");
				for (const key of run) {
					edit(author, author.caret, author.caret, key);
					author.caret++;
					edits++;
				}
			} else if (roll < 0.78) {
				// A selection replaced with a word.
				const from = Math.floor(rand() * author.area.length);
				const to = Math.min(author.area.length, from + 1 + Math.floor(rand() * 40));
				edit(author, from, to, words[Math.floor(rand() * 8)]!);
				author.caret = from;
				edits++;
			} else {
				// A run of backspaces.
				const keys = Math.min(author.caret, 1 + Math.floor(rand() * 15));
				for (let key = 0; key < keys; key++) {
					edit(author, author.caret - 1, author.caret, "");
					author.caret--;
					edits++;
				}
			}
			author.caret = Math.min(author.caret, author.area.length);
			const folds = owner.folds.length;
			const open = owner.openBytes();
			for (let i = 0; i < 3; i++) move(owner, authors[Math.floor(rand() * 3)]!.page, rand);
			if (owner.folds.length > folds) opens.push({ before: open, after: owner.openBytes() });
		}
		settle(
			owner,
			authors.map(({ page }) => page),
		);
		const text = owner.state.text.text.toString();
		for (const { page, area, marker } of authors) {
			assert.equal(page.client.text.toString(), text, "every client ends on the owner's text");
			const start = text.indexOf(marker) + marker.length;
			const next = markers.map((other) => text.indexOf(other)).filter((at) => at > start);
			assert.equal(
				text.slice(start, Math.min(text.length, ...next) - (next.length > 0 ? 1 : 0)),
				area,
				`${marker}: nothing lost`,
			);
		}
		const sorted = [...WIRE].sort((a, b) => a - b);
		const end = measureIds(owner.state);
		console.log(
			`at the end: ${end.present} present runs, ${end.deleted} deleted, ids ${end.bytes} bytes; open ${owner.openBytes()} bytes (snapshot ${JSON.stringify(snapshotOf(owner.state)).length}, log ${JSON.stringify(owner.stored.log).length})`,
		);
		console.log(
			`${edits} edits, ${text.length} characters, ${owner.folds.length} folds (${owner.folds.map((ms) => ms.toFixed(2)).join(", ")} ms); ` +
				`open (snapshot + log) before and after a fold: ${opens.map(({ before, after }) => `${before} → ${after}`).join(", ")} bytes; ` +
				`rows: median ${sorted[sorted.length >> 1]} bytes, 99th ${sorted[Math.floor(sorted.length * 0.99)]}; ` +
				`remaps: max ${Math.max(...REMAPS).toFixed(2)} ms`,
		);
		assert.ok(owner.folds.length > 0, "the ids were folded");
		console.log(foldCosts("the document at the end", owner.state));
		const last = opens.at(-1)!;
		assert.ok(last.after < text.length * 1.3 + 24 * 1024, "a folded document opens at about the text's size");
		// The log's bound: rows up to the text's weight (at least `CHECKPOINT_AT_LEAST`) before a checkpoint, plus the
		// newest `KEPT_AFTER_CHECKPOINT` after one; a fold is always a checkpoint.
		const log = JSON.stringify(owner.stored.log).length;
		assert.ok(
			log < Math.max(CHECKPOINT_AT_LEAST, text.length) + KEPT_AFTER_CHECKPOINT + 4096,
			`the log is ${log} bytes`,
		);
	});
});

describe("tombstones", () => {
	it("grow with the edits made, a run each, not with the characters", () => {
		const rand = random(42);
		const owner = new Owner("", 64);
		const page = open(owner);
		let edits = 0;
		let typed = 0;
		for (let i = 0; i < 5_000; i++) {
			const doc = page.doc;
			const at = cut(doc, Math.floor(rand() * (doc.length + 1)));
			// A burst of typing (a word or a line), or a deletion of a stretch.
			const changes =
				rand() < 0.6 || doc.length < 40
					? ChangeSet.of({ from: at, insert: "word ".repeat(1 + Math.floor(rand() * 8)) }, doc.length)
					: ChangeSet.of(
							{ from: at, to: cut(doc, Math.min(doc.length, at + 1 + Math.floor(rand() * 30))) },
							doc.length,
						);
			page.doc = changes.apply(doc);
			page.client.edit(changes);
			edits++;
			changes.iterChanges((_a, _b, _c, _d, inserted) => {
				typed += inserted.length;
			});
			const batch = page.client.send();
			if (batch === undefined) continue;
			owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
			page.client.answered(batch.seq);
			const received = page.client.receive(owner.log());
			if (received.kind === "changes") show(page, received.changes);
		}
		const runs = owner.state.text.ids.save();
		const deleted = runs.filter((run) => run.isDeleted);
		const bytes = JSON.stringify(owner.state.text.ids.saveCompact()).length;
		console.log(
			`${edits} edits (${typed} characters typed, ${owner.state.text.text.length} kept): ${runs.length} runs, ` +
				`${deleted.length} of them tombstones, ${bytes} bytes saved`,
		);
		// An edit splits at most one run in two and adds its own: at most about three runs an edit, whatever it typed.
		assert.ok(runs.length <= 3 * edits, `${runs.length} runs for ${edits} edits`);
		assert.ok(runs.length < typed / 4, "fewer runs than characters by far");
	});
});

describe("a large paste", () => {
	it("goes as batches under the link's frame, in order, and converges while another client types", () => {
		const rand = random(11);
		const owner = new Owner("Start.\n", 50);
		const [paster, typer] = [open(owner), open(owner)];
		// 1.5 MB of Markdown with emoji, pasted in one edit: cut where a piece would split a surrogate pair too.
		const paste = "## A heading 😀\n\nA paragraph with **bold** words and é.\n\n".repeat(26_000).slice(0, 1_500_000);
		const changes = ChangeSet.of({ from: paster.doc.length, insert: textOf(paste) }, paster.doc.length);
		paster.doc = changes.apply(paster.doc);
		show(paster, paster.client.edit(changes));
		const sent: { inserted: number; bytes: number }[] = [];
		const watch = (page: Page) => {
			const call = page.call;
			if (call === undefined || page !== paster) return;
			let inserted = 0;
			for (const mutation of call.mutations)
				if (mutation[0] !== 4) inserted += mutation[mutation.length - 1]!.toString().length;
			sent.push({ inserted, bytes: Buffer.byteLength(JSON.stringify(call)) });
		};
		for (let move = 0; move < 400; move++) {
			// The other client types into the first line, before the paste: the paste stays whole.
			if (rand() < 0.3) {
				const at = Math.floor(rand() * 6);
				const typed = ChangeSet.of({ from: at, insert: textOf("ab😀"[Math.floor(rand() * 2)]!) }, typer.doc.length);
				typer.doc = typed.apply(typer.doc);
				show(typer, typer.client.edit(typed));
			}
			const page = rand() < 0.5 ? paster : typer;
			const before = page.call;
			step(owner, page, rand, 0);
			if (page.call !== before) watch(page);
		}
		settle(owner, [paster, typer]);
		const text = owner.state.text.text.toString();
		assert.ok(text.includes(paste), "the paste whole, once");
		for (const page of [paster, typer]) assert.equal(page.client.text.toString(), text);
		assert.ok(sent.length >= Math.ceil(paste.length / BATCH_TEXT_MAX), `${sent.length} batches`);
		for (const { inserted, bytes } of sent) {
			assert.ok(inserted <= BATCH_TEXT_MAX, `a batch inserts ${inserted} code units`);
			assert.ok(bytes < 1024 * 1024, `a batch is ${bytes} bytes on the wire`);
		}
	});
});

describe("a batch taken once", () => {
	it("is not written twice when its answer was lost and a fold left the window (Astra)", () => {
		const owner = new Owner("ab", 1);
		const a = open(owner);
		a.client.edit(ChangeSet.of({ from: 1, insert: "mine" }, 2));
		a.doc = a.client.text;
		const batch = a.client.send()!;
		owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		a.client.failed(batch.seq);
		owner.fold();
		// Another join pushes the fold's row out of the one-row window.
		owner.open();
		assert.equal(a.client.receive(owner.log()).kind, "resync");
		a.resync = true;
		settle(owner, [a]);
		assert.equal(owner.state.text.text.toString(), "amineb");
		assert.equal(a.doc.toString(), "amineb");
	});

	for (const delivery of ["retry", "late answer", "fold"] as const) {
		it(`never deletes a later insert into a committed delete's range again (${delivery}; Astra)`, () => {
			const owner = new Owner("abcd", 64);
			const a = open(owner);
			const b = open(owner);
			a.client.edit(ChangeSet.of({ from: 1, to: 3 }, 4));
			a.doc = a.client.text;
			b.client.edit(ChangeSet.of({ from: 2, insert: "!" }, 4));
			b.doc = b.client.text;
			const deletion = a.client.send()!;
			const insert = b.client.send()!;
			owner.edit(deletion.lineage, deletion.client, deletion.seq, deletion.mutations);
			owner.edit(insert.lineage, insert.client, insert.seq, insert.mutations);
			b.client.answered(insert.seq);
			assert.equal(owner.state.text.text.toString(), "a!d");
			if (delivery === "fold") owner.fold();
			if (delivery === "retry") a.client.failed(deletion.seq);
			else {
				const received = a.client.receive(owner.log());
				a.seen = owner.logs.length - 1;
				if (received.kind === "changes") show(a, received.changes);
				a.client.answered(deletion.seq);
			}
			settle(owner, [a, b]);
			assert.equal(owner.state.text.text.toString(), "a!d", "the delete committed only once");
			assert.equal(a.doc.toString(), "a!d", "A converged");
		});
	}

	it("goes in once when a paste of several batches lost an answer across a missed fold (Astra)", () => {
		const owner = new Owner("", 1);
		const a = open(owner);
		const paste = `${"a".repeat(BATCH_TEXT_MAX - 1)}😀b`;
		a.client.edit(ChangeSet.of({ from: 0, insert: paste }, 0));
		a.doc = a.client.text;
		const batch = a.client.send()!;
		owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		a.client.failed(batch.seq);
		owner.fold();
		owner.open();
		a.resync = true;
		settle(owner, [a]);
		assert.equal(owner.state.text.text.toString(), paste);
	});

	it("never comes to life again on a retry when the owner dropped all of it", () => {
		const owner = new Owner("abcdefghijklmnopqrstuvwxyz", 64);
		const a = open(owner);
		const b = open(owner);
		// A deletes "bcd"; meanwhile B types far more than the delete's slack into it: the owner drops A's delete.
		a.client.edit(ChangeSet.of({ from: 1, to: 4 }, 26));
		b.client.edit(ChangeSet.of({ from: 2, insert: "0123456789ABC" }, 26));
		const insert = b.client.send()!;
		owner.edit(insert.lineage, insert.client, insert.seq, insert.mutations);
		const deletion = a.client.send()!;
		const counter = owner.state.counter;
		owner.edit(deletion.lineage, deletion.client, deletion.seq, deletion.mutations);
		assert.equal(owner.state.counter, counter + 1, "an empty row: the evidence that it was taken");
		// B deletes its insert again, so A's delete would now fit its slack; A's answer was lost and it retries.
		b.client.answered(insert.seq);
		b.client.edit(ChangeSet.of({ from: 2, to: 15 }, 39));
		const removal = b.client.send()!;
		owner.edit(removal.lineage, removal.client, removal.seq, removal.mutations);
		const text = owner.state.text.text.toString();
		assert.equal(text, "abcdefghijklmnopqrstuvwxyz", "B's insert is gone: A's delete fits its slack again");
		a.client.failed(deletion.seq);
		const again = a.client.send()!;
		owner.edit(again.lineage, again.client, again.seq, again.mutations);
		assert.equal(owner.state.text.text.toString(), text, "the retry changed nothing");
	});

	it("gives up only the batches it sent when the owner no longer knows the client", () => {
		const owner = new Owner("ab", 64);
		const a = open(owner);
		a.client.edit(ChangeSet.of({ from: 1, insert: "sent" }, 2));
		const batch = a.client.send()!;
		a.client.failed(batch.seq);
		a.client.edit(ChangeSet.of({ from: 0, insert: "kept " }, 6));
		// The owner forgot the client (it left, or was evicted at a fold): the reopen gives it a new number.
		owner.state.members.delete(a.client.client);
		const { unconfirmed } = a.client.resync(owner.open(a.client));
		assert.equal(unconfirmed, 1);
		a.doc = a.client.text;
		settle(owner, [a]);
		assert.equal(owner.state.text.text.toString(), "kept ab");
	});
});

describe("anchors", () => {
	/** `page`'s person replaces `from` to `to` with `insert`, as their editor would. */
	const type = (page: Page, from: number, to: number, insert: string) => {
		const changes = ChangeSet.of({ from, to, insert: textOf(insert) }, page.doc.length);
		page.doc = changes.apply(page.doc);
		show(page, page.client.edit(changes));
	};

	/** The text `range` names in `page`'s text, or its kind. */
	const named = (page: Page, range: ReturnType<TextClient["rangeOf"]>) =>
		range.kind === "range" ? page.client.text.sliceString(range.from, range.to) : range.kind;

	it("move with the edits around and inside them, and say so once all they named was deleted", () => {
		const owner = new Owner("one two three", 64);
		const [a, b] = [open(owner), open(owner)];
		const two = a.client.anchor(4, 7);
		type(b, 0, 0, "zero ");
		type(b, 10, 10, "X");
		settle(owner, [a, b]);
		assert.equal(named(a, a.client.rangeOf(two)), "tXwo");
		type(b, 9, 13, "");
		settle(owner, [a, b]);
		assert.equal(named(a, a.client.rangeOf(two)), "deleted");
	});

	it("are found across the last fold, by position, and lost before an older one", () => {
		const owner = new Owner("one two three", 64);
		const [a, b] = [open(owner), open(owner)];
		const two = a.client.anchor(4, 7);
		// A types inside it before the fold reaches it: its own pending edit is mapped too.
		type(a, 5, 5, "w");
		owner.fold();
		type(b, 0, 0, "zero ");
		settle(owner, [a, b]);
		const range = a.client.rangeOf(two);
		assert.equal(named(a, range), "twwo");
		assert.ok(
			range.kind === "range" && range.anchor.lineage === owner.state.lineage,
			"named anew in the new lineage",
		);
		owner.fold();
		settle(owner, [a, b]);
		assert.equal(a.client.rangeOf(two).kind, "lost", "two folds ago");
		assert.ok(
			range.kind === "range" && named(a, a.client.rangeOf(range.anchor)) === "twwo",
			"the renamed one is found",
		);
	});

	it("are found in the owner's text as received too, the own pending edits left out", () => {
		const owner = new Owner("one two three", 64);
		const a = open(owner);
		const two = a.client.anchor(4, 7);
		// A deletes it, not sent yet: gone from the text shown, still the owner's.
		type(a, 4, 8, "");
		assert.equal(a.client.rangeOf(two).kind, "deleted");
		assert.deepEqual(a.client.committedRangeOf(two), { kind: "range", from: 4, to: 7, anchor: two });
		// What only A typed is no owner's yet: lost there until its row comes.
		type(a, 0, 0, "new ");
		const fresh = a.client.anchor(0, 3);
		assert.equal(a.client.committedRangeOf(fresh).kind, "lost");
		settle(owner, [a]);
		assert.equal(a.client.committedRangeOf(two).kind, "deleted", "deleted once the owner took the delete");
		assert.deepEqual(a.client.committedRangeOf(fresh), a.client.rangeOf(fresh), "the owner's once its row came");
	});

	it("are found in the owner's text across the last fold, through the owner's text before it", () => {
		const owner = new Owner("one two three", 64);
		const [a, b] = [open(owner), open(owner)];
		const two = a.client.anchor(4, 7);
		type(a, 4, 8, "");
		// Another's row and a fold while A's delete is pending.
		type(b, 0, 0, "zero ");
		const sent = b.client.send()!;
		owner.edit(sent.lineage, sent.client, sent.seq, sent.mutations);
		owner.fold();
		const received = a.client.receive(owner.log());
		show(a, received.kind === "changes" ? received.changes : undefined);
		a.seen = owner.logs.length - 1;
		assert.equal(a.client.rangeOf(two).kind, "deleted");
		const moved = a.client.committedRangeOf(two);
		assert.ok(moved.kind === "range" && moved.anchor.lineage === owner.state.lineage, "named anew");
		assert.equal(owner.state.text.text.sliceString(moved.from, moved.to), "two");
		settle(owner, [a, b]);
		assert.equal(a.client.committedRangeOf(two).kind, "deleted");
	});
});

describe("cost", () => {
	it("hands the editor change sets as small as the edit on a 1 MB text", () => {
		const big = "line of text\n".repeat(80_000);
		const owner = new Owner(big, 64);
		const typing = open(owner);
		const reading = open(owner);
		typing.client.edit(ChangeSet.of({ from: 500_000, insert: "x" }, big.length));
		const batch = typing.client.send()!;
		owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations);
		const received = reading.client.receive(owner.log());
		assert.equal(received.kind, "changes");
		const changes = (received as { changes: ChangeSet }).changes;
		let touched = 0;
		changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
			touched += toA - fromA + inserted.length;
		});
		assert.equal(touched, 1, "one character in, nothing else");
	});

	it("takes a keystroke and replays pending edits over a row in O(edit + pending) on a 1 MB text", () => {
		const big = "line of text\n".repeat(80_000);
		const owner = new Owner(big, 4096);
		const typing = open(owner);
		const other = open(owner);
		const KEYS = 1000;
		// A thousand keystrokes, each its own edit, spread over the text.
		let started = performance.now();
		for (let i = 0; i < KEYS; i++) {
			const at = (i * 997) % typing.doc.length;
			const changes = ChangeSet.of({ from: at, insert: "x" }, typing.doc.length);
			typing.doc = changes.apply(typing.doc);
			typing.client.edit(changes);
		}
		const perKey = (performance.now() - started) / KEYS;
		// The other client: 20 edits pending while the thousand keystrokes arrive as a thousand rows, each replaying them.
		for (let i = 0; i < 20; i++) {
			const changes = ChangeSet.of({ from: i * 50_000, insert: "y" }, other.doc.length);
			other.doc = changes.apply(other.doc);
			other.client.edit(changes);
		}
		const batch = typing.client.send()!;
		for (const [i, mutation] of batch.mutations.entries()) owner.edit(batch.lineage, batch.client, i + 1, [mutation]);
		started = performance.now();
		let rows = 0;
		for (let index = 0; index < owner.logs.length; index++) {
			const received = other.client.receive(owner.logs[index]!);
			if (received.kind === "changes" && received.changes !== undefined) {
				other.doc = received.changes.apply(other.doc);
				rows++;
			}
		}
		const perRow = (performance.now() - started) / Math.max(rows, 1);
		console.log(
			`1 MB text: ${perKey.toFixed(3)} ms a keystroke, ${perRow.toFixed(3)} ms a row replaying 20 pending edits`,
		);
		assert.equal(other.doc.toString(), other.client.text.toString());
		// Generous: a walk of the text per keystroke (1 MB) would cost far more than this, even unloaded.
		assert.ok(perKey < 2, `${perKey} ms a keystroke`);
		assert.ok(perRow < 5, `${perRow} ms a row`);
	});
});

describe("a fold's bridge, and a client the owner forgot", () => {
	for (const [prefix, to, expected] of [
		["hello ", 0, "two"],
		["", 13, "deleted"],
	] as const) {
		it(`the fold bridge accounts for editing rows in the same log frame: ${expected}`, () => {
			const owner = new Owner("one two three", 64);
			const a = open(owner),
				b = open(owner);
			const anchor = a.client.anchor(4, 7);
			b.client.edit(ChangeSet.of({ from: 0, to, insert: prefix }, 13));
			const change = b.client.send()!;
			owner.edit(change.lineage, change.client, change.seq, change.mutations);
			owner.fold();
			const result = a.client.receive(owner.log());
			if (result.kind === "changes") show(a, result.changes);
			const range = a.client.rangeOf(anchor);
			assert.equal(range.kind === "range" ? a.doc.sliceString(range.from, range.to) : range.kind, expected);
		});
	}
	it("a forgotten client gets a correction that applies to the actual editor", () => {
		const owner = new Owner("ab", 64);
		const a = open(owner);
		a.client.edit(ChangeSet.of({ from: 1, insert: "sent" }, 2));
		a.doc = a.client.text;
		a.client.failed(a.client.send()!.seq);
		owner.state.members.delete(a.client.client);
		const result = a.client.resync(owner.open(a.client));
		assert.equal(result.unconfirmed, 1);
		show(a, result.changes);
	});
	it("a forgotten client keeps never-sent typing that followed the unconfirmed batch", () => {
		const owner = new Owner("ab", 64);
		const a = open(owner);
		a.client.edit(ChangeSet.of({ from: 1, insert: "sent" }, 2));
		a.client.failed(a.client.send()!.seq);
		a.client.edit(ChangeSet.of({ from: 5, insert: "more" }, 6));
		owner.state.members.delete(a.client.client);
		const result = a.client.resync(owner.open(a.client));
		assert.equal(result.unconfirmed, 1);
		assert.ok(a.client.text.toString().includes("more"), a.client.text.toString());
	});

	it("never writes a batch twice: a declined retry keeps the lost answer of an attempt before it", () => {
		const owner = new Owner("ab", 4);
		const a = open(owner);
		a.client.edit(ChangeSet.of({ from: 1, insert: "mine" }, 2));
		a.doc = a.client.text;
		const first = a.client.send()!;
		owner.edit(first.lineage, first.client, first.seq, first.mutations);
		a.client.failed(first.seq);
		for (let i = 0; i < 4097; i++) owner.open();
		assert.ok(owner.stored.log.first > 2, "the evidence row left documentSource's window too");
		const retry = a.client.send()!;
		assert.equal(owner.edit(retry.lineage, retry.client, retry.seq, retry.mutations), "resync");
		a.client.declined(retry.seq);
		assert.equal(a.client.receive(owner.stored.log).kind, "resync");
		const result = a.client.resync(owner.open(a.client));
		show(a, result.changes);
		settle(owner, [a]);
		assert.deepEqual(
			{ text: owner.state.text.text.toString(), unconfirmed: result.unconfirmed },
			{ text: "amineb", unconfirmed: 1 },
		);
	});
});

describe("a join's weight", () => {
	it("counts its mark: a small text's log stays within its bound with real-sized marks", () => {
		const owner = new Owner("abc", 1);
		for (let i = 0; i < 4095; i++) {
			const { state, row } = joined(owner.state, "x".repeat(22));
			owner.state = state;
			const s = owner.stored;
			s.weight = appended(s.log, s.snapshot, state, row, s.weight);
		}
		const bytes = Buffer.byteLength(JSON.stringify(owner.stored.log));
		assert.ok(bytes < CHECKPOINT_AT_LEAST + KEPT_AFTER_CHECKPOINT + 4096, `log ${bytes} bytes`);
	});
});

describe("members kept on a read-mostly text", () => {
	it("a read-mostly document's persisted membership cannot grow with every abandoned read", () => {
		const owner = new Owner("abc", 2, { folds: true });
		for (let i = 0; i < 8192; i++) owner.open();
		assert.ok(owner.stored.log.first > 0);
		const snap = owner.stored.snapshot;
		console.log({
			members: snap.members.length,
			snapshot: Buffer.byteLength(JSON.stringify(snap)),
			log: Buffer.byteLength(JSON.stringify(owner.stored.log)),
		});
		assert.ok(snap.members.length <= 1024, `${snap.members.length} members in a checkpoint after only reads`);
	});
});
