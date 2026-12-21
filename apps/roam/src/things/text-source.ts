// Where a shared text lives (target §4, "A text per thing"): its source loads it, persists every row its owner
// commits, and brings in changes made outside (a file changed on disk). The owner (`thing-text.ts`) holds no state of
// its own: each of its steps runs in the source's transaction, on the state as committed, so a row is published and
// persisted in one commit, and a step never sees a state another step is changing.
//
// `documentSource` keeps a text in the base's store for the declaration (one persisted log and snapshot per thing): the
// log window clients follow, checkpointed into the snapshot once the rows weigh as much as it, and at every fold (a new
// lineage of ids, `text-fold.ts`), so the log stays bounded however long the history. A source that brings in changes
// made outside (a file's watcher) does so through `follow`.

import {
	arr,
	ChordError,
	type Ctx,
	type FacetHost,
	keyed,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	type Self,
	type Static,
	type StoreSelf,
	str,
	type TableItem,
	ThingId,
	uuidv7,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { IdList } from "articulated";
import type { DocumentDefiner, Local } from "../api/v1/shared/plugin.ts";
import { thingsPlugin } from "./plugin.ts";
import {
	applyRow,
	type OwnerState,
	StoredSnapshot,
	stateOfStored,
	storedOf,
	type TextLog,
	TextLog as TextLogSchema,
	type TextRow,
} from "./text-log.ts";
import { type Mutation, stateOf } from "./text-mutations.ts";

/** What a step of the owner answers: the state after it, the row it commits (none: it changed nothing), its result. */
export type TextStep<R> = { readonly state: OwnerState; readonly row: TextRow | undefined; readonly result: R };

/** The owner's own edits, for a source's outside changes. */
export type SourceEdits = {
	/**
	 * Makes the text `next`, applied as mutations merged with whoever types: with `base` (the text the source last
	 * had, a file's content before the change on disk), only what changed from `base` to `next`; without, the whole.
	 */
	setText(next: string, ctx: Ctx<PiRoamPrincipal>, options?: { readonly base?: string }): Promise<void>;
};

/**
 * A text's source (see the file's head). The owner calls `commit` for every step, on the source's line: `step` is
 * synchronous (no I/O), gets the state as committed and answers the row to append with the state after it.
 */
export type TextSource = {
	/** The log window clients follow (the kind's text member). */
	readonly log: Watchable<TextLog>;
	/** Runs `step` in the source's transaction on the state as committed; its row is published and persisted in it. */
	commit<R>(step: (current: OwnerState) => TextStep<R>, ctx: Ctx<PiRoamPrincipal>): Promise<R>;
	/**
	 * Answers `look` on the state as committed, writing nothing: at once from the state the source keeps when the log it
	 * publishes is that state's (a cursor's check of its client), else in its transaction. `look` changes nothing.
	 */
	read<R>(look: (current: OwnerState) => R, ctx: Ctx<PiRoamPrincipal>): Promise<R>;
	/**
	 * Gives a text nothing was stored for yet its first state, `text` (a new thing's, from its make's input): answers
	 * whether it did (`false`: one is stored already, which stays). After it, every read finds `text`, never the seed.
	 */
	start(text: string, ctx: Ctx<PiRoamPrincipal>): Promise<boolean>;
	/** Starts bringing in outside changes through `edits` (a file's watcher); answers the stop. None for a document. */
	follow?(edits: SourceEdits): () => void;
};

/** What a declaration's `source` gets to make one thing's source with: the thing and its store's handle. */
export type SourceArgs<T extends ThingId = ThingId> = {
	readonly thing: T;
	readonly store: TextStoreHandle;
};

/** One thing's place in the declaration's store, for `documentSource`: its log and the writer of its transactions. */
export type TextStoreHandle = {
	/** The thing's log window, pinned while the owner lives. */
	readonly log: Watchable<TextLog>;
	/** Runs `fn` on the thing's log and snapshot drafts in the store's transaction. */
	change<R>(fn: (log: TextLog, snapshot: StoredSnapshot) => R, ctx: Ctx<PiRoamPrincipal>): Promise<R>;
};

/**
 * Rows the log keeps besides those checkpointed into the snapshot, for clients a moment behind: about 16 KiB of rows (a few
 * hundred batches). A client further behind reads a snapshot (`textOpen`).
 */
export const KEPT_AFTER_CHECKPOINT = 16 * 1024;

/**
 * The least weight of rows before a checkpoint: below it a checkpoint (writing the whole text) would cost more than the
 * rows it saves a load. Past it, the rows go into the snapshot once they weigh as much as it, so the store writes at most about
 * twice what was edited, and a load or a join replays at most about as much as the text.
 */
export const CHECKPOINT_AT_LEAST = 64 * 1024;

/**
 * The text kept in the declaration's store, its first open seeded with `seed` (the text it starts from where nothing
 * is stored yet, a document's newest version; empty when left out).
 */
export function documentSource(
	store: TextStoreHandle,
	options: { readonly seed?: (ctx: Ctx<PiRoamPrincipal>) => Promise<string> } = {},
): TextSource {
	// The state as last committed and the weight of the rows after the snapshot, kept beside the stored drafts: a step
	// that finds another counter stored (a commit that failed after its step ran) rebuilds both from them.
	let kept: Kept | undefined;
	let seeded: string | undefined;
	const commit: TextSource["commit"] = async (step, ctx) => {
		// Read before the transaction, which takes no other I/O; only a text never stored needs it.
		if (store.log.value.lineage === "" && seeded === undefined) seeded = (await options.seed?.(ctx)) ?? "";
		return store.change((log, snapshot) => {
			const current = keptOf(kept, log, snapshot, seeded ?? "");
			const { state, row, result } = step(current.state);
			if (row === undefined) {
				kept = current;
				return result;
			}
			if (log.lineage === "") start(log, snapshot, current.state);
			kept = { state, weight: appended(log, snapshot, state, row, current.weight) };
			return result;
		}, ctx);
	};
	return {
		log: store.log,
		commit,
		read: (look, ctx) => {
			const log = store.log.value;
			const now = kept?.state;
			if (now !== undefined && now.lineage === log.lineage && now.counter === log.first + log.rows.length)
				return Promise.resolve(look(now));
			return commit((current) => ({ state: current, row: undefined, result: look(current) }), ctx);
		},
		start: (text, ctx) =>
			store.change((log, snapshot) => {
				if (log.lineage !== "") return false;
				start(log, snapshot, freshState(text));
				kept = undefined;
				return true;
			}, ctx),
	};
}

/** The state as committed and the weight of the stored rows after its snapshot. */
type Kept = { readonly state: OwnerState; readonly weight: number };

/**
 * The state as committed: `kept` while it is at the stored counter, else rebuilt from the stored snapshot and rows
 * (O(n): the first step after a load, or after a commit failed), or a new lineage seeded with `seed` where nothing is
 * stored.
 */
function keptOf(kept: Kept | undefined, log: TextLog, snapshot: StoredSnapshot, seed: string): Kept {
	if (log.lineage === "") return { state: freshState(seed), weight: 0 };
	const counter = log.first + log.rows.length;
	if (kept?.state.lineage === log.lineage && kept.state.counter === counter) return kept;
	let state = stateOfStored(snapshot);
	let weight = 0;
	for (const row of log.rows) {
		if (row[1] <= state.counter) continue;
		state = applyRow(state, row).state;
		weight += weightOf(row);
	}
	return { state, weight };
}

/** A text's first state, `text`, before any row: a lineage of its own, its ids one run, no members. */
function freshState(text: string): OwnerState {
	return { lineage: uuidv7(), counter: 0, clients: 0, text: stateOf(text, "0.0"), members: new Map() };
}

/** A text's first stored state: its lineage and seed as the snapshot, the log empty after it. */
function start(log: TextLog, snapshot: StoredSnapshot, seeded: OwnerState): void {
	Object.assign(snapshot, storedOf(seeded));
	log.lineage = seeded.lineage;
	log.first = 0;
}

/**
 * Appends `row`, the step that made `state`, to `log`, the rows after `snapshot` weighing `weight` before it, and writes
 * a checkpoint when one is due: at every fold (its fresh ids are the snapshot, and the rows before it go but the newest,
 * the fold's row among them, so a client a moment behind folds as the owner did), else once the rows weigh enough.
 * Answers the weight of the rows after the snapshot now. What `documentSource` keeps; a test's owner keeps the same.
 */
export function appended(
	log: TextLog,
	snapshot: StoredSnapshot,
	state: OwnerState,
	row: TextRow,
	weight: number,
): number {
	log.rows.push(row);
	log.lineage = state.lineage;
	const after = weight + weightOf(row);
	if (row[0] === 2) return checkpointed(log, snapshot, state);
	return checkpoint(log, snapshot, state, after) ?? after;
}

/**
 * Writes a checkpoint once the rows (weighing `weight`) weigh as much as the snapshot, and at least
 * `CHECKPOINT_AT_LEAST` (`checkpointed`). Answers the weight of the rows kept after it, or `undefined`: none written.
 */
function checkpoint(log: TextLog, snapshot: StoredSnapshot, state: OwnerState, weight: number): number | undefined {
	if (weight < Math.max(CHECKPOINT_AT_LEAST, state.text.text.length)) return undefined;
	return checkpointed(log, snapshot, state);
}

/**
 * The snapshot becomes `state` (its members with it: the evidence of every batch taken stays), and the log keeps its
 * newest rows up to `KEPT_AFTER_CHECKPOINT` for clients a moment behind. Answers the kept rows' weight.
 */
function checkpointed(log: TextLog, snapshot: StoredSnapshot, state: OwnerState): number {
	Object.assign(snapshot, storedOf(state));
	let kept = 0;
	let keep = log.rows.length;
	while (keep > 0 && kept + weightOf(log.rows[keep - 1]!) <= KEPT_AFTER_CHECKPOINT)
		kept += weightOf(log.rows[--keep]!);
	log.rows.splice(0, keep);
	log.first += keep;
	return kept;
}

/** About what a row costs stored or sent: its inserted text (a join's mark) and a few bytes per mutation and row. */
function weightOf(row: TextRow): number {
	if (row[0] === 1) return 16 + row[3].length;
	if (row[0] !== 0) return 16;
	let weight = 16;
	for (const mutation of row[4]) weight += 24 + insertedOf(mutation).length;
	return weight;
}

/** The text `mutation` inserts (none for a delete). */
function insertedOf(mutation: Mutation): string {
	switch (mutation[0]) {
		case 0:
		case 1:
			return mutation[3];
		case 2:
		case 3:
			return mutation[5];
		case 4:
			return "";
	}
}

/** The writer of a declaration's store: runs a step on one thing's drafts in the store's transaction. */
type TextWriter = {
	readonly name: string;
	readonly contract: TextStoreOwner["Store"];
	change<R>(thing: ThingId, fn: (log: TextLog, snapshot: StoredSnapshot) => R, ctx: Ctx<PiRoamPrincipal>): Promise<R>;
};

/**
 * Every text declaration's store writer, by the declaration's name; served by the things plugin, never exported: a
 * writer checks no caller.
 */
export const TextWriters = thingsPlugin.registry<TextWriter, ReadonlyMap<string, TableItem<TextWriter>>>(
	"text-writers",
	{ version: 1 },
);

/**
 * The version of every text store's log and snapshot (`TextLog`, `StoredSnapshot`): their schemas are the base's, so a
 * change to them is the base's, a higher version here with its migration of both (data.md). No plugin chooses it.
 */
const TEXT_STORE_VERSION = 1;

/** The version of a declaration's keys document (`Keys`): its own, the log's and snapshot's staying where they are. */
const TEXT_KEYS_VERSION = 1;

/** The version of a declaration's store contract (its members): 2 tracks a thing's keyed texts. */
const TEXT_STORE_CONTRACT_VERSION = 2;

/**
 * Where a thing's text of `key` is kept in the declaration's store: the thing's own text (key `""`) under the thing's
 * id, as it always was; a keyed one under `<thing>/<key>`.
 */
export function storedAs(thing: ThingId, key: string): ThingId {
	// A store key is a string: a keyed text's is no thing's id, only a place in the store.
	return (key === "" ? thing : `${thing}/${key}`) as ThingId;
}

/** A declaration's store: its documents and its contract. */
export type TextStoreOwner = ReturnType<typeof defineTextStore>;

/**
 * Declares the store of text declaration `name`: every thing's log (persisted, keyed by the thing, followed by its
 * clients) and snapshot (persisted, read only by its owner's steps).
 */
export function defineTextStore(name: string, definers: { readonly local: Local; readonly document: DocumentDefiner }) {
	const version = TEXT_STORE_VERSION;
	const Logs = definers.document(`${name}-log`, {
		schema: TextLogSchema,
		version,
		keyed: true,
		persist: true,
		initial: (): TextLog => ({ lineage: "", first: 0, rows: [] }),
		// A new base once its deltas outnumber its rows: about one row's weight written per commit, and a load replays at
		// most as many deltas as it has rows.
		checkpointWhen: (value, _ops, { deltasSinceBase }) => deltasSinceBase >= Math.max(16, value.rows.length),
	});
	const Snapshots = definers.document(`${name}-snapshot`, {
		schema: StoredSnapshot,
		version,
		keyed: true,
		persist: true,
		initial: (): StoredSnapshot => ({ lineage: "", counter: 0, clients: 0, text: "", ids: EMPTY_IDS, members: [] }),
		// Written whole at a checkpoint and at a fold: one base each time.
		checkpointWhen: () => true,
	});
	// Each thing's keyed texts (other than its own, key `""`): what its retirement retires besides its own text.
	const Keys = definers.document(`${name}-keys`, {
		schema: TextKeysSchema,
		version: TEXT_KEYS_VERSION,
		keyed: true,
		persist: true,
		initial: (): TextKeys => ({ keys: [] }),
		checkpointWhen: () => true,
	});
	const Store = definers.local(`${name}-store`, {
		version: TEXT_STORE_CONTRACT_VERSION,
		params: {},
		members: {
			/** Thing `key`'s log window. */
			logs: keyed(TextLogSchema),
			/** Notes thing `thing`'s text of `key` (not `""`) as one of its texts, retired with it; safe to repeat. */
			track: method(obj({ thing: ThingId, key: str({ min: 1 }) })),
			/**
			 * Retires thing `thing`'s texts, its own and every keyed one (`key` left out), or its text of `key` alone; safe
			 * to repeat.
			 */
			retire: method(obj({ thing: ThingId, key: opt(str()) })),
		},
	});
	return { name, Logs, Snapshots, Keys, Store };
}

/** A thing's keyed texts, by key (see `defineTextStore`'s `Keys`). */
const TextKeysSchema = obj({ keys: arr(str()) });

/** A thing's keyed texts (see `TextKeysSchema`). */
type TextKeys = Static<typeof TextKeysSchema>;

/** No ids, saved compactly. */
const EMPTY_IDS = IdList.new().saveCompact();

/** Serves the store `owner` declares on `host`, with its writer in `TextWriters`. */
export function serveTextStore(
	host: FacetHost<PiRoamPrincipal>,
	{ name, Logs, Snapshots, Keys, Store }: TextStoreOwner,
): void {
	host.serve(Store, (_params, self: StoreSelf<PiRoamPrincipal>) => {
		const logs = self.document(Logs);
		const snapshots = self.document(Snapshots);
		const keys = self.document(Keys);
		self.contribute(TextWriters, {
			name,
			contract: Store,
			change: (thing, fn, ctx) =>
				self.tx(async (tx) => fn(await tx.draft(logs, thing), await tx.draft(snapshots, thing)), ctx),
		});
		return {
			logs,
			track: async ({ thing, key }, ctx) => {
				await self.tx(async (tx) => {
					const kept = await tx.draft(keys, thing);
					if (!kept.keys.includes(key)) kept.keys.push(key);
				}, ctx);
				return null;
			},
			retire: async ({ thing, key }, ctx) => {
				await self.tx(async (tx) => {
					const kept = await tx.draft(keys, thing);
					// One key alone, or the thing's own text and every key it has.
					const going = key === undefined ? ["", ...kept.keys] : [key];
					for (const each of going) {
						await tx.retire(logs, storedAs(thing, each));
						await tx.retire(snapshots, storedAs(thing, each));
					}
					if (key === undefined) await tx.retire(keys, thing);
					else kept.keys = kept.keys.filter((one) => one !== key);
				}, ctx);
				return null;
			},
		};
	});
}

/**
 * Thing `thing`'s handle on store `owner`, in its text owner's factory (it pins the thing's log): the writer is read at
 * each change, so a reload's new store serves it; one of another version is refused, never handed this version's step.
 */
export function textStoreHandle(
	self: Self<PiRoamPrincipal>,
	{ name, Store }: TextStoreOwner,
	thing: ThingId,
): TextStoreHandle {
	const log = self.get(Store, {}).logs.at(thing);
	const writers = self.registry(TextWriters);
	return {
		log,
		change: (fn, ctx) => {
			// The store went live with its writer before this owner did (the owner pins the store's key), so a writer
			// missing now is one a reload took away: refused, never waited for.
			const writer = writers.value.get(name)?.value;
			if (writer === undefined)
				throw new ChordError({ code: "released", message: `${name}: its store no longer serves it` });
			if (writer.contract.version !== Store.version || writer.contract.fingerprint !== Store.fingerprint)
				throw new ChordError({ code: "contract_mismatch", message: `${name}: its store serves another version` });
			return writer.change(thing, fn, ctx);
		},
	};
}
