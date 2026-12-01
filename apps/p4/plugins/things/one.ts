// A kind's one thing (its `one`, target §3): `OneSeeding`, the store's making of it (in Pi, through the make path, at
// the store's start, when the kinds or the family members change, and again at once whenever it is deleted; a
// family's waits, unreported, for the family member it names, target §7), and `OneThing` for server code
// of any plugin, live: the thing its plugin made of the kind, as the store's named query by maker finds it; that
// object only follows what is on disk.

import {
	ChordError,
	type Ctx,
	type FacetHost,
	invalid,
	type P4Principal,
	reportError,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { OneThing, ThingKinds, ThingsStore } from "./contract.server.ts";
import { type Source, sourceKey } from "./contract.ts";
import type { KindInfo } from "./kind.ts";
import { type MakeStore, make } from "./make.ts";

/** What `OneSeeding` works with: the kinds registered now, a read transaction, and the store's make path. */
export type SeedingStore = {
	kinds(): ReadonlyMap<string, TableItem<KindInfo>>;
	read<R>(fn: (tx: Tx) => Promise<R>, ctx: Ctx<P4Principal>): Promise<R>;
	readonly make: MakeStore;
};

/** The member registration a `defineThing` kind's one thing is made with: none (its one member is the kind). */
const NO_MEMBER: object = {};

/**
 * The store's making of the kinds' one things: one at a time per kind; an attempt keyed by its kind's and family
 * member's registrations, a failure reported once per such pair (target §7).
 */
export class OneSeeding {
	readonly #store: SeedingStore;
	/** The one things being made, by kind: a second ask waits for the first. */
	readonly #seeding = new Map<string, Promise<string>>();
	/** Per kind's registration (`#registration`), the member registrations whose one thing failed and was reported. */
	readonly #failed = new WeakMap<object, WeakSet<object>>();

	constructor(store: SeedingStore) {
		this.#store = store;
	}

	/**
	 * Kind `kind`'s one thing: the one its plugin made, else one made in Pi through the make path, with the input of
	 * the generation registered now; `invalid` for a kind that asks for none; `unavailable`, unreported, while the
	 * family member it names isn't installed.
	 */
	thing(kind: string, ctx: Ctx<P4Principal>): Promise<string> {
		const running = this.#seeding.get(kind);
		if (running !== undefined) return running;
		const seeded = this.#seed(kind, ctx);
		this.#seeding.set(kind, seeded);
		void seeded.then(
			() => this.#seeding.delete(kind),
			() => this.#seeding.delete(kind),
		);
		return seeded;
	}

	/**
	 * Every kind that asks for a one thing has it, once its kind (and, for a family, the family member it names) is
	 * registered: at the start, and when the registries change. A failure is reported once per registration pair; the
	 * next start, or a change, tries again.
	 */
	async all(ctx: Ctx<P4Principal>): Promise<void> {
		for (const [kind, { value }] of this.#store.kinds()) {
			if (value.one === undefined) continue;
			await this.thing(kind, ctx).catch(() => {});
		}
	}

	/**
	 * `thing`'s work, one per kind at a time. An attempt that fails while its kind's or member's registration changed
	 * (a reinstall that joined it) is made again with the new pair; an unchanged pair's failure ends it.
	 */
	async #seed(kind: string, ctx: Ctx<P4Principal>): Promise<string> {
		const { kinds, read, make: store } = this.#store;
		for (;;) {
			const entry = kinds().get(kind);
			const one = entry?.value.one;
			const registered = this.#registration(kind);
			if (entry === undefined || one === undefined || registered === undefined) {
				throw invalid("args", `things: ${kind} has no one thing`);
			}
			const member = this.#member(kind, one.familyMember);
			// Not installed: it waits (the member's registration seeds again), which is no failure and is not reported.
			if (member === undefined) throw waiting(kind);
			const unchanged = () =>
				this.#registration(kind) === registered && this.#member(kind, one.familyMember) === member;
			try {
				const by: Source = { kind: "plugin", plugin: entry.plugin };
				const found = await read((tx) => store.tree.one(tx, kind, by), ctx);
				if (found !== undefined) return found;
				const workspace = (await read((tx) => store.tree.root(tx), ctx))!;
				// A plugin reloaded during the reads: asked again of the new registrations, so the maker, the input and
				// the schema `make` reads (at once, before its first wait) are one generation's.
				if (!unchanged()) continue;
				return await make(
					store,
					{ kind, familyMember: one.familyMember, workspace, name: one.name, input: one.input, by },
					ctx,
					(tx, changes, made) => store.tree.makeOne(tx, changes, made),
				);
			} catch (error) {
				if (!unchanged()) continue;
				// Reported here only, once per registration pair whose attempt failed; every waiter (a seeding pass,
				// the re-seed after a delete) gets the rejection.
				const failed = this.#failed.get(registered) ?? new WeakSet<object>();
				this.#failed.set(registered, failed);
				if (!failed.has(member)) {
					failed.add(member);
					reportError(`things: the one thing of ${kind}`, error, ctx);
				}
				throw error;
			}
		}
	}

	/**
	 * Kind `kind`'s registration: its hooks' contribution (`thingServer`'s, made anew each time a facet registers the
	 * kind, its data beside it; kept while other plugins reload), what an attempt is keyed by; `undefined` while no plugin
	 * registers it. Its data alone is no registration: a reloaded facet registers the same declaration with new hooks.
	 */
	#registration(kind: string): object | undefined {
		return this.#store.make.hooks().get(kind)?.value;
	}

	/**
	 * The registration of the family member a kind's one thing names (`NO_MEMBER` for a `defineThing` kind's): what an
	 * attempt is keyed by beside the kind's; `undefined` while it isn't installed.
	 */
	#member(kind: string, familyMember: string | undefined): object | undefined {
		if (familyMember === undefined) return NO_MEMBER;
		return this.#store.make.familyMembers().get(kind)?.get(familyMember)?.value;
	}
}

/**
 * Serves `OneThing` on `host`: the id of the thing the kind's plugin made of it (`""` while none exists, and for a kind
 * that asks for none).
 */
export function serveOne(host: FacetHost<P4Principal>): void {
	host.serve(OneThing, ({ kind }, self) => {
		const kinds = self.registry(ThingKinds);
		const store = self.get(ThingsStore, {});
		// The plugin that serves the kind: its source key, the maker the query searches for.
		const maker = self.derive([kinds], ([table]) => ({
			sourceKey: sourceKey({ kind: "plugin", plugin: table.get(kind)?.plugin ?? "" }),
			kind,
		}));
		const made = self.liveQuery(store.things.ofMaker, maker, { first: 1 });
		// Only a kind that asks for a seeded thing has one: another thing its plugin made is no `OneThing`.
		return {
			thing: self.derive([kinds, made], ([table, page]) =>
				table.get(kind)?.value.one === undefined ? "" : (page.rows[0]?.thing ?? ""),
			),
		};
	});
}

/** The refusal of family `kind`'s one thing while the family member it names isn't installed. */
function waiting(kind: string): ChordError {
	return new ChordError({ code: "unavailable", message: `things: ${kind}'s one thing waits for its family member` });
}
