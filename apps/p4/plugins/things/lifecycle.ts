// A removed thing's `deleted` hooks (clearing what its kind and its family member keep in it, target §4, §22), run by
// the things store and kept durable in `things.pending`, written in the commit that removed the thing: a hook that
// fails is tried again, with backoff and at every start, until it succeeds. The family member's runs first, then the
// family's (target §4), the family member and its version kept even after an uninstall. A delete whose kind no loaded
// plugin contributes waits until one does; a kind that contributes no hook needs none. One thing's delete never runs
// twice at once: a store attempt that ends waits for the hooks it started before the next one resumes. (A new thing's
// `making` runs before the commit that makes it: see `make.ts`; what it prepared for an id that does not stand is
// cleared the same way, `undo`.) Deletion R's run again after calls under way is ERNDL-1251's.

import {
	arr,
	type Ctx,
	defineTable,
	int,
	json,
	oneOf,
	type P4Principal,
	reportError,
	type Static,
	sleep,
	str,
	type TableOf,
	type Tx,
	untilAborted,
} from "@earendil-works/p4/v1";
import type { ServerHooks } from "./hooks.ts";

/** The parts of a thing whose hooks run: its kind's (a family's) and its family member's. */
export const HookPart = oneOf("kind", "member");

/** One part of a thing whose hooks run (see `HookPart`). */
export type HookPart = Static<typeof HookPart>;

/**
 * A thing removed (or never made after its `making` started) whose parts have not cleared it yet: its kind, family
 * member and the member's declaration the thing was at (its version and fingerprint: only a member that reads it, of
 * that declaration or a newer version, clears it, target §7), and
 * the parts whose `deleted` runs (a removed thing: both; a make refused: those whose `making` started).
 */
export const Pending = defineTable("things.pending", {
	version: 1,
	columns: {
		thing: str(),
		kind: str(),
		familyMember: str(),
		memberVersion: int(),
		memberFingerprint: str(),
		parts: json(arr(HookPart), { version: 1 }),
	},
	key: ["thing"],
});

/** A row of `Pending`: the thing, its kind, family member and its declaration, and the parts whose `deleted` runs. */
export type PendingRow = {
	readonly thing: string;
	readonly kind: string;
	readonly familyMember: string;
	readonly memberVersion: number;
	readonly memberFingerprint: string;
	readonly parts: HookPart[];
};

/** What the lifecycle needs of the store: its writes (one commit each, the index following) and its reads. */
export type LifecycleStore = {
	/** The pending table. */
	readonly table: TableOf<typeof Pending>;
	/** Runs `fn` as one write of the store under `ctx`. */
	write<R>(fn: (tx: Tx) => Promise<R>, ctx: Ctx<P4Principal>): Promise<R>;
	/** Every pending row. */
	pending(ctx: Ctx<P4Principal>): Promise<readonly PendingRow[]>;
	/**
	 * The `deleted` hooks of `row`'s parts now, the member's first (the reverse of `making`'s order); `undefined` while
	 * no plugin registers the kind, or no member that reads the row's declaration is installed (it waits).
	 */
	deletes(row: PendingRow): readonly NonNullable<ServerHooks<unknown>["deleted"]>[] | undefined;
};

/** The delay after a delete hook's first failure; it doubles up to `LONGEST`. */
const FIRST_DELAY = 1_000;
const LONGEST = 60_000;

/** The delete hooks of one store object's removed things (see the file's head). */
export class Lifecycle {
	readonly #store: LifecycleStore;
	readonly #live = Promise.withResolvers<Ctx<P4Principal>>();
	/** The store's own context once it serves. */
	#serving: Ctx<P4Principal> | undefined;
	/** The things whose delete is being tried, so one is never tried twice at once, and their tries. */
	readonly #retiring = new Map<string, Promise<void>>();

	constructor(store: LifecycleStore) {
		this.#store = store;
	}

	/**
	 * The store's routine while it is live (its `ctx` the store's own): resumes what was pending, then waits; once the
	 * attempt ends, it ends after the delete hooks it started (the next attempt's `resume` never overlaps them).
	 */
	async serve(ctx: Ctx<P4Principal>): Promise<void> {
		this.#serving = ctx;
		this.#live.resolve(ctx);
		await this.resume(ctx);
		await untilAborted(ctx);
		await Promise.all(this.#retiring.values());
	}

	/**
	 * `thing`, removed in a commit that wrote its pending row: its kind's delete hook runs (again, until it succeeds).
	 */
	retire(row: PendingRow): void {
		const { thing } = row;
		if (this.#retiring.has(thing)) return;
		const trying = this.#retire(row).finally(() => this.#retiring.delete(thing));
		this.#retiring.set(thing, trying);
	}

	/**
	 * Every pending delete, tried again: at the start, and whenever the kinds' hooks change (a missing plugin back). It
	 * ends with `ctx` (the routine's) when the store never got to serve (its `onLive` failed first, a close or a reload
	 * during it), so a close never waits for it (ERNDL-1187).
	 */
	async resume(ctx: Ctx<P4Principal>): Promise<void> {
		const own = await this.#served(ctx);
		if (own === undefined) return;
		for (const row of await this.#store.pending(own)) this.retire(row);
	}

	/**
	 * The parts of `row.thing` whose `making` started prepared it, and it does not stand (its commit failed, a later
	 * `making` threw, or another seeded thing won); only their `deleted` runs:
	 * a pending row, written under the store's own context (`ctx`, the caller's, may be cancelled), keeps the cleanup
	 * due until the kind's delete hook ran, also when its plugin went meanwhile (it runs once one serves the kind
	 * again). A storage failure is reported: what is left is the accepted crash case, content under an id nobody knows.
	 */
	async undo(row: PendingRow, ctx: Ctx<P4Principal>): Promise<void> {
		const { thing, kind } = row;
		const own = await this.#served(ctx);
		if (own === undefined) {
			reportError(
				`things: the cleanup of ${kind}'s ${thing}, never made, could not be kept (the store closed)`,
				undefined,
				ctx,
			);
			return;
		}
		try {
			await this.#store.write(async (tx) => {
				tx.put(this.#store.table, row);
				return null;
			}, own);
		} catch (error) {
			reportError(`things: the cleanup of ${kind}'s ${thing}, never made, could not be kept`, error, ctx);
			return;
		}
		this.retire(row);
	}

	/**
	 * The store's own context once it serves; `undefined` if `ctx` aborts first (the store never served). Once served
	 * it is answered at once (no listener on `ctx`).
	 */
	async #served(ctx: Ctx<P4Principal>): Promise<Ctx<P4Principal> | undefined> {
		if (this.#serving !== undefined) return this.#serving;
		return Promise.race([this.#live.promise, untilAborted(ctx).then(() => undefined)]);
	}

	async #retire(row: PendingRow): Promise<void> {
		const { thing, kind } = row;
		const ctx = await this.#live.promise;
		try {
			for (let delay = FIRST_DELAY; !(await this.#retireOnce(row, ctx)); delay = Math.min(delay * 2, LONGEST)) {
				await sleep(delay, ctx);
			}
		} catch (error) {
			// The store's attempt ended (its context aborted the wait): the next one resumes from what is pending.
			if (ctx.abortSignal?.aborted === true) return;
			reportError(`things: the delete of ${kind}'s ${thing}; tried again at the next start`, error, ctx);
		}
	}

	/** One try of `thing`'s delete: whether it is over (cleared, nothing to clear, or waiting for its kind's plugin). */
	async #retireOnce(row: PendingRow, ctx: Ctx<P4Principal>): Promise<boolean> {
		const { thing, kind } = row;
		const deletes = this.#store.deletes(row);
		// No plugin contributes the kind now: it waits, and the next `resume` (the plugin back) tries again.
		if (deletes === undefined) return true;
		try {
			for (const deleted of deletes) await deleted(thing, ctx);
		} catch (error) {
			reportError(`things: the delete hook of ${kind} for ${thing}; tried again later`, error, ctx);
			return false;
		}
		await this.#store.write(async (tx) => {
			tx.delete(this.#store.table, { thing });
			return null;
		}, ctx);
		return true;
	}
}
