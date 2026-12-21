// The records of values pushed from the config files to seeded kinds (`PolicyPushed`, target §4 "Policy"): the last
// file value pushed per kind and field, so a field is pushed again only once the file's value differs. Held in memory
// (a row per field a file sets, read whole at open) and written through the store's restore gate. An answered push is
// kept in memory first (a receipt) and then written: a receipt counts as a record at once, so a write that fails (a
// restore's gate, a database error) is written again at the next step, never answered by pushing the field again.
//
// Removals are the store's own bookkeeping, apart from any pusher: at each install the fields no layer's `kinds` entry
// names any more (those named at the install before, and those with a record or a receipt) are noted removed at that
// install's generation, synchronously, and their rows deleted in one transaction (again at a restore's end, when its
// gate refused it). A layer that can't be read, with nothing of it held, names nothing known: no field counts as
// removed then. The config reader counts generations per process, so none is stored: a row written since open carries
// its generation in memory (`stamped`), one present at open reads older than every install; a record older than its
// field's removal reads as absent (a field named again is pushed again even while the delete waits), and a receipt of a
// step older than its field's removal is refused (an answer from before a re-add). A removal is forgotten once nothing
// older than it is left: no row, no receipt and no step of that kind from before it.
// A kind's steps run one at a time across its pushers, each under a claim its pusher names: a step of a registration
// gone (its plugin reloaded or removed while it pushed) ends, its answers kept, before the next registration's step
// reads the records, so a field it pushed is never pushed again over a person's later edit. The pusher ends its claim
// whatever came of it (a cancelled wait, an answer it never received), so no claim is left behind.

import {
	awaitWithContext,
	type Context,
	type JsonValue,
	type KindName,
	query,
	type TableOf,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { isRestoreRefusal } from "./restores.ts";
import { PolicyPushed } from "./tables.ts";

/** A pushed value as the store keeps it: the value, and the generation that wrote it (`undefined`: before open). */
type Pushed = { readonly value: JsonValue; readonly stamped: number | undefined };

/** An answered push not written yet: the file value pushed, by a step of `generation`. */
export type Receipt = { readonly value: JsonValue; readonly generation: number };

/** A transaction through the store's restore gate. */
export type GatedTransact = <T>(body: (tx: Tx) => Promise<T>, ctx: Context) => Promise<T>;

/** Why a claim's wait for its kind's turn stopped: the claim was ended (its pusher gave it up). */
const CLAIM_ENDED = new Error("things: a push step's claim ended before its turn");

/** The pushed values of one store attempt (see the file's head). */
export class PushRecords {
	readonly #table: TableOf<typeof PolicyPushed>;
	readonly #transact: GatedTransact;
	/** Every row, by kind and field. */
	readonly #rows = new Map<KindName, Map<string, Pushed>>();
	/** The receipts not written yet, by kind and field. */
	readonly #receipts = new Map<KindName, Map<string, Receipt>>();
	/** Each removed field's latest removal still in use (see the file's head), by kind and field. */
	readonly #removed = new Map<KindName, Map<string, number>>();
	/** The fields the last install whose layers were known named, by kind. */
	#named: ReadonlyMap<KindName, ReadonlySet<string>> = new Map();
	/** The steps running, by kind: each step's generation, by its claim. */
	readonly #steps = new Map<KindName, Map<string, number>>();
	/** The end of each kind's step running now, by kind: the kind's next step begins after it. */
	readonly #ends = new Map<KindName, PromiseWithResolvers<void>>();
	/** The claims waiting for their kind's turn: ending one stops its wait. */
	readonly #waiting = new Map<string, (reason: unknown) => void>();
	/** The waiting claims ended meanwhile: never taken, though their kind's turn came in the same turn. */
	readonly #stopped = new Set<string>();

	constructor(table: TableOf<typeof PolicyPushed>, transact: GatedTransact) {
		this.#table = table;
		this.#transact = transact;
	}

	/** Reads every row (as the store opens, in its transaction `tx`). */
	async load(tx: Tx): Promise<void> {
		for await (const row of tx.rows(this.#table, query(PolicyPushed))) {
			rowsOf(this.#rows, row.kind).set(row.field, { value: row.value as JsonValue, stamped: undefined });
		}
	}

	/**
	 * Claim `claim` on kind `kind` at `generation` begins, once the kind's step running now ended (waited for under
	 * `context`; ending the claim meanwhile stops the wait): what ends it is `endStep`. While it runs, a removal newer
	 * than its generation is kept, so its receipts are refused. A context ended before the turn takes nothing. A claim's
	 * name is its step's alone, never used again (a pusher names each step anew): the waits are kept by name.
	 */
	async beginStep(kind: KindName, generation: number, claim: string, context: Context): Promise<void> {
		context.abortSignal?.throwIfAborted();
		for (let running = this.#ends.get(kind); running !== undefined; running = this.#ends.get(kind)) {
			const ended = Promise.withResolvers<never>();
			this.#waiting.set(claim, ended.reject);
			let stopped = false;
			try {
				await awaitWithContext(Promise.race([running.promise, ended.promise]), context);
			} finally {
				this.#waiting.delete(claim);
				stopped = this.#stopped.delete(claim);
			}
			// Ended in the turn the kind's running step ended too: the turn isn't taken.
			if (stopped) throw CLAIM_ENDED;
		}
		this.#ends.set(kind, Promise.withResolvers());
		rowsOf(this.#steps, kind).set(claim, generation);
	}

	/**
	 * Claim `claim` on kind `kind` ended: still waiting, its wait stops; running, the removals it kept may be forgotten
	 * and the kind's next step begins; else (never taken, or ended already) nothing.
	 */
	endStep(kind: KindName, claim: string): void {
		const waiting = this.#waiting.get(claim);
		if (waiting !== undefined) {
			this.#stopped.add(claim);
			waiting(CLAIM_ENDED);
		}
		const steps = this.#steps.get(kind);
		if (steps?.delete(claim) !== true) return;
		if (steps.size === 0) this.#steps.delete(kind);
		this.#ends.get(kind)?.resolve();
		this.#ends.delete(kind);
		this.#release(kind);
	}

	/**
	 * Kind `kind`'s records, by field, its receipts among them: a record older than its field's removal reads as
	 * absent.
	 */
	of(kind: KindName): ReadonlyMap<string, JsonValue> {
		const records = new Map<string, JsonValue>();
		const removed = this.#removed.get(kind);
		for (const [field, { value, stamped }] of this.#rows.get(kind) ?? NO_ROWS) {
			const at = removed?.get(field);
			if (at === undefined || (stamped !== undefined && stamped >= at)) records.set(field, value);
		}
		for (const [field, { value, generation }] of this.#receipts.get(kind) ?? NO_RECEIPTS) {
			const at = removed?.get(field);
			if (at === undefined || generation >= at) records.set(field, value);
		}
		return records;
	}

	/**
	 * Writes kind `kind`'s receipts (before a step decides anything); one a restore's gate refuses stays for the next
	 * step. Rejects when a write failed otherwise (the step runs again).
	 */
	async flush(kind: KindName, ctx: Context): Promise<void> {
		const receipts = this.#receipts.get(kind);
		if (receipts === undefined) return;
		for (const [field, receipt] of [...receipts]) await this.write(kind, field, receipt, ctx);
	}

	/**
	 * The install of generation `generation`, whose layers name `named` (each kind's fields some `kinds` entry sets;
	 * `undefined`: not known, a layer can't be read): every field named before or recorded that they don't name is noted
	 * removed now, then the rows older than their removal deleted (`dropRemoved`).
	 */
	removeUnnamed(
		named: ReadonlyMap<KindName, ReadonlySet<string>> | undefined,
		generation: number,
		ctx: Context,
	): Promise<void> {
		if (named === undefined) return Promise.resolve();
		const note = (kind: KindName, field: string) => {
			if (named.get(kind)?.has(field) !== true) rowsOf(this.#removed, kind).set(field, generation);
		};
		for (const [kind, fields] of this.#named) for (const field of fields) note(kind, field);
		for (const [kind, rows] of this.#rows) for (const field of rows.keys()) note(kind, field);
		for (const [kind, receipts] of this.#receipts) {
			for (const [field, { generation: at }] of receipts) {
				note(kind, field);
				// A receipt older than its field's removal will never be written.
				const removed = this.#removed.get(kind)?.get(field);
				if (removed !== undefined && at < removed) receipts.delete(field);
			}
		}
		this.#named = named;
		return this.dropRemoved(ctx);
	}

	/**
	 * Deletes, in one transaction, every row older than its field's removal (none: no transaction); then forgets the
	 * removals nothing older is left of. Rejects with the restore gate's refusal while a restore runs: its end calls this
	 * again.
	 */
	async dropRemoved(ctx: Context): Promise<void> {
		const older = () => {
			const due: { kind: KindName; field: string }[] = [];
			for (const [kind, removed] of this.#removed) {
				const rows = this.#rows.get(kind);
				for (const [field, at] of removed) {
					const row = rows?.get(field);
					if (row !== undefined && (row.stamped === undefined || row.stamped < at)) due.push({ kind, field });
				}
			}
			return due;
		};
		if (older().length > 0) {
			await this.#transact(async (tx) => {
				// Read again in the body: a row written since (a re-add's push at a later generation) stays.
				const due = older();
				for (const key of due) tx.delete(this.#table, key);
				// Gone from memory in the body (the next body sees it); a failed commit leaves them read as absent, so they
				// are pushed again: never a value kept that the database lost.
				for (const { kind, field } of due) this.#rows.get(kind)?.delete(field);
			}, ctx);
		}
		for (const kind of [...this.#removed.keys()]) this.#release(kind);
	}

	/** Clears kind `kind`'s records and receipts of `fields` (before a push: a crash from here pushes them again). */
	clear(kind: KindName, fields: readonly string[], ctx: Context): Promise<void> {
		const receipts = this.#receipts.get(kind);
		for (const field of fields) receipts?.delete(field);
		const rows = this.#rows.get(kind);
		const present = fields.filter((field) => rows?.has(field) === true);
		if (present.length === 0) return Promise.resolve();
		return this.#transact(async (tx) => {
			for (const field of present) tx.delete(this.#table, { kind, field });
			for (const field of present) rows!.delete(field);
		}, ctx);
	}

	/**
	 * Records `values` (by field) as pushed to kind `kind` by a step of generation `generation`: every field's receipt at
	 * once, before any write, then each field's row in a transaction of its own. A field removed at a later generation
	 * (an answer from before a re-add) is dropped, its siblings kept. A write a restore's gate refuses keeps its receipt
	 * (written at the next step); any other failure keeps it too, the other fields still written, and rejects (the step
	 * runs again, writing it).
	 */
	async set(kind: KindName, values: ReadonlyMap<string, JsonValue>, generation: number, ctx: Context): Promise<void> {
		const kept: [string, Receipt][] = [];
		for (const [field, value] of values) {
			const removed = this.#removed.get(kind)?.get(field);
			if (removed !== undefined && removed > generation) continue;
			const receipt: Receipt = { value, generation };
			rowsOf(this.#receipts, kind).set(field, receipt);
			kept.push([field, receipt]);
		}
		let failure: { readonly error: unknown } | undefined;
		for (const [field, receipt] of kept) {
			try {
				await this.write(kind, field, receipt, ctx);
			} catch (error) {
				failure ??= { error };
			}
		}
		if (failure !== undefined) throw failure.error;
	}

	/**
	 * Writes receipt `receipt` of kind `kind`'s field `field` in a transaction of its own (`set`'s and `flush`'s write):
	 * done, its receipt is dropped; one past the field's removal is dropped unwritten; a restore's refusal keeps it and
	 * resolves; any other failure keeps it and rejects.
	 */
	async write(kind: KindName, field: string, receipt: Receipt, ctx: Context): Promise<void> {
		const wrote: Pushed = { value: receipt.value, stamped: receipt.generation };
		let before: Pushed | undefined;
		try {
			await this.#transact(async (tx) => {
				// A removal noted while the write waited for its turn: an answer from before a re-add, never written.
				const removed = this.#removed.get(kind)?.get(field);
				if (removed !== undefined && removed > receipt.generation) return;
				// A newer receipt replaced this one meanwhile: it is the one to write.
				if (this.#receipts.get(kind)?.get(field) !== receipt) return;
				tx.put(this.#table, { kind, field, value: receipt.value });
				// Bodies run one at a time on the store's line: the next one sees this row.
				const rows = rowsOf(this.#rows, kind);
				before = rows.get(field);
				rows.set(field, wrote);
			}, ctx);
		} catch (error) {
			// A failed commit: the row as the database has it, unless a later write replaced it.
			const rows = this.#rows.get(kind);
			if (rows?.get(field) === wrote) {
				if (before === undefined) rows.delete(field);
				else rows.set(field, before);
			}
			if (isRestoreRefusal(error)) return;
			throw error;
		}
		this.#forget(kind, field, receipt);
	}

	/** Drops receipt `receipt` of kind `kind`'s field `field` (written, or refused), unless a newer one replaced it. */
	#forget(kind: KindName, field: string, receipt: Receipt): void {
		const receipts = this.#receipts.get(kind);
		if (receipts?.get(field) !== receipt) return;
		receipts.delete(field);
		if (receipts.size === 0) this.#receipts.delete(kind);
		this.#release(kind);
	}

	/** Forgets kind `kind`'s removals nothing older is left of: no row, receipt or running step from before it. */
	#release(kind: KindName): void {
		const removed = this.#removed.get(kind);
		if (removed === undefined) return;
		const rows = this.#rows.get(kind);
		const receipts = this.#receipts.get(kind);
		let oldest = Number.POSITIVE_INFINITY;
		for (const generation of this.#steps.get(kind)?.values() ?? []) oldest = Math.min(oldest, generation);
		for (const [field, at] of removed) {
			const row = rows?.get(field);
			const receipt = receipts?.get(field);
			if (row !== undefined && (row.stamped === undefined || row.stamped < at)) continue;
			if (receipt !== undefined && receipt.generation < at) continue;
			if (oldest < at) continue;
			removed.delete(field);
		}
		if (removed.size === 0) this.#removed.delete(kind);
	}

	/** Kind `kind`'s removals kept now, by field (each its generation). */
	removalsOf(kind: KindName): ReadonlyMap<string, number> {
		return this.#removed.get(kind) ?? NO_REMOVALS;
	}
}

/** No rows, receipts or removals. */
const NO_ROWS: ReadonlyMap<string, Pushed> = new Map();
const NO_RECEIPTS: ReadonlyMap<string, Receipt> = new Map();
const NO_REMOVALS: ReadonlyMap<string, number> = new Map();

/** `map`'s entry for `kind`, made when missing. */
function rowsOf<K, V>(map: Map<KindName, Map<K, V>>, kind: KindName): Map<K, V> {
	let rows = map.get(kind);
	if (rows === undefined) {
		rows = new Map();
		map.set(kind, rows);
	}
	return rows;
}
