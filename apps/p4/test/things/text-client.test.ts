// A shared text's client and the owner's batch rule, without a server (`text-client.ts`, `text-log.ts`,
// `text-mutations.ts`; target §4 "A text per thing"): a seeded fuzz of 2 to 8 clients typing at once over a network
// that delays calls, folds and holds back log values and loses answers, every client ending on the owner's text with
// nothing pending and its editor's document equal to its text; a client alone loses nothing; replay after answers and
// after lost answers (a resend changes nothing); anchors unknown or deleted; in-word inserts; the delete's length guard;
// surrogate pairs never split; a client behind the window resyncs from a snapshot; typing coalesces into one insert;
// the change sets handed to the editor stay small on a 1 MB text.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
// The things layer's modules import `/v1`, which imports them back: `/v1` first (testing.md, "Helpers").
import "@earendil-works/p4/v1";
import { ChangeSet, type Text } from "@codemirror/state";
import { TextClient } from "../../src/things/text-client.ts";
import {
	applyBatch,
	joined,
	type LogState,
	snapshotOf,
	type TextLog,
	type TextOpened,
	type TextRow,
} from "../../src/things/text-log.ts";
import { applyMutation, type Mutation, stateOf, textOf } from "../../src/things/text-mutations.ts";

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
	state: LogState;
	readonly rows: TextRow[] = [];
	readonly window: number;
	/** Each log value published, in order: a client sees them in order, some skipped (folded). */
	readonly logs: TextLog[] = [];

	constructor(text: string, window: number) {
		this.state = { lineage: "l1", counter: 0, clients: 0, text: stateOf(text, "0.0") };
		this.window = window;
		this.publish();
	}

	open(again?: { lineage: string; client: number }): TextOpened {
		// A client resyncing on the same lineage keeps its number: no join, nobody pushed out of the window.
		if (again !== undefined && again.lineage === this.state.lineage)
			return { snapshot: snapshotOf(this.state), client: again.client };
		const { state, row, client } = joined(this.state);
		this.commit(state, row!);
		return { snapshot: snapshotOf(this.state), client };
	}

	edit(lineage: string, client: number, seq: number, mutations: readonly Mutation[]): number | "resync" {
		if (lineage !== this.state.lineage) return "resync";
		const { state, row } = applyBatch(this.state, client, seq, mutations);
		if (row !== undefined) this.commit(state, row);
		return this.state.counter;
	}

	log(): TextLog {
		return this.logs.at(-1)!;
	}

	private commit(state: LogState, row: TextRow): void {
		this.state = state;
		this.rows.push(row);
		this.publish();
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
function step(owner: Owner, page: Page, rand: () => number, lose: number): void {
	const roll = rand();
	if (page.resync && page.call === undefined) {
		page.resync = false;
		show(page, page.client.resync(owner.open(page.client)));
		page.seen = owner.logs.length - 1;
		return;
	}
	if (roll < 0.3 && page.call === undefined) {
		const batch = page.client.send();
		if (batch !== undefined) page.call = { ...batch };
		return;
	}
	if (roll < 0.6 && page.call !== undefined) {
		const { seq, lineage, client, mutations } = page.call;
		page.call = undefined;
		const answer = owner.edit(lineage, client, seq, mutations);
		if (rand() < lose) page.client.failed(seq);
		else if (answer === "resync") {
			page.client.failed(seq);
			page.resync = true;
		} else page.client.answered(seq, answer);
		return;
	}
	// A log value at or after the last one seen: values between are folded away.
	const next = page.seen + Math.floor(rand() * (owner.logs.length - page.seen));
	page.seen = next;
	const received = page.client.receive(owner.logs[next]!);
	if (received.kind === "resync") page.resync = true;
	else show(page, received.changes);
}

/** Runs every page's network until nothing is left: every call answered, every log value taken. */
function settle(owner: Owner, pages: Page[]): void {
	for (let round = 0; round < 10_000; round++) {
		let busy = false;
		for (const page of pages) {
			if (page.resync && page.call === undefined) {
				page.resync = false;
				show(page, page.client.resync(owner.open(page.client)));
				page.seen = owner.logs.length - 1;
			}
			if (page.call !== undefined) {
				const { seq, lineage, client, mutations } = page.call;
				page.call = undefined;
				const answer = owner.edit(lineage, client, seq, mutations);
				if (answer === "resync") {
					page.client.failed(seq);
					page.resync = true;
				} else page.client.answered(seq, answer);
				busy = true;
			}
			const batch = page.client.send();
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
	it("converges for 2 to 8 clients over a network that delays, folds and loses answers, over many seeds", () => {
		for (let seed = 1; seed <= 300; seed++) {
			const rand = random(seed);
			const count = 2 + (seed % 7);
			const owner = new Owner(seed % 3 === 0 ? "" : "start text 😀 here", 2 + Math.floor(rand() * 30));
			const pages = Array.from({ length: count }, () => open(owner));
			const lose = rand() * 0.2;
			for (let move = 0; move < 400; move++) {
				const page = pages[Math.floor(rand() * pages.length)]!;
				if (rand() < 0.4) typeOn(page, rand);
				else step(owner, page, rand, lose);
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
				else step(owner, page, rand, 0.3);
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
			[1, 1, 1],
			[1, 2, 2],
			[1, 3, 3],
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
		page.client.answered(batch.seq, owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations) as number);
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

	it("hands the editor nothing for its own batch coming back as a row", () => {
		const owner = new Owner("ab", 10);
		const page = open(owner);
		page.client.edit(ChangeSet.of({ from: 1, insert: "X" }, 2));
		page.doc = page.client.text;
		const batch = page.client.send()!;
		const counter = owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations) as number;
		const received = page.client.receive(owner.log());
		assert.deepEqual(received, { kind: "changes", changes: undefined });
		page.client.answered(batch.seq, counter);
		assert.equal(page.client.pending, false);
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
		page.client.answered(again.seq, owner.edit(again.lineage, again.client, again.seq, again.mutations) as number);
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
			other.client.answered(
				batch.seq,
				owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations) as number,
			);
		}
		assert.deepEqual(behind.client.receive(owner.log()), { kind: "resync" });
		show(behind, behind.client.resync(owner.open(behind.client)));
		settle(owner, [behind, other]);
		assert.equal(owner.state.text.text.toString(), "mine one two three ");
		assert.equal(behind.client.text.toString(), owner.state.text.text.toString());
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
			page.client.answered(batch.seq, owner.edit(batch.lineage, batch.client, batch.seq, batch.mutations) as number);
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
