// A kind's one thing (its `one`, target §3): `OneSeeding`, the store's making of it (in Pi, through the make path, at
// the store's start, when the kinds change, and again at once whenever it is deleted), and `OneThing` for server code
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
import type { KindInfo, OneThingDeclaration } from "./kind.ts";
import { type MakeStore, make } from "./make.ts";

/** What `OneSeeding` works with: the kinds registered now, a read transaction, and the store's make path. */
export type SeedingStore = {
	kinds(): ReadonlyMap<string, TableItem<KindInfo>>;
	read<R>(fn: (tx: Tx) => Promise<R>, ctx: Ctx<P4Principal>): Promise<R>;
	readonly make: MakeStore;
};

/** The store's making of the kinds' one things: one at a time per kind, a failure reported once per generation. */
export class OneSeeding {
	readonly #store: SeedingStore;
	/** The one things being made, by kind: a second ask waits for the first. */
	readonly #seeding = new Map<string, Promise<string>>();
	/** The kinds' data (one per generation) whose one thing failed and was reported: each is reported once. */
	readonly #failed = new WeakSet<KindInfo>();

	constructor(store: SeedingStore) {
		this.#store = store;
	}

	/**
	 * Kind `kind`'s one thing: the one its plugin made, else one made in Pi through the make path, with the input of
	 * the generation registered now; `invalid` for a kind that asks for none.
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
	 * registered: at the start, and when the registries change. A failure is reported once per generation of the kind;
	 * the next start, or a change, tries again.
	 */
	async all(ctx: Ctx<P4Principal>): Promise<void> {
		for (const [kind, { value }] of this.#store.kinds()) {
			if (value.one === undefined || !this.#memberInstalled(kind, value.one)) continue;
			await this.thing(kind, ctx).catch(() => {});
		}
	}

	/** Whether the family member a family's one thing names is installed (a `defineThing` kind's names none). */
	#memberInstalled(kind: string, one: OneThingDeclaration): boolean {
		return (
			one.familyMember === undefined || this.#store.make.familyMembers().get(kind)?.has(one.familyMember) === true
		);
	}

	/** `thing`'s work, one per kind at a time. */
	async #seed(kind: string, ctx: Ctx<P4Principal>): Promise<string> {
		const { kinds, read, make: store } = this.#store;
		for (;;) {
			const entry = kinds().get(kind);
			const one = entry?.value.one;
			if (entry === undefined || one === undefined) throw invalid("args", `things: ${kind} has no one thing`);
			// Made once its family member registers (the store seeds again then): waiting, not a failure to report.
			if (!this.#memberInstalled(kind, one)) {
				throw new ChordError({ code: "unavailable", message: `things: ${kind}'s one thing waits for its member` });
			}
			try {
				const by: Source = { kind: "plugin", plugin: entry.plugin };
				const found = await read((tx) => store.tree.one(tx, kind, by), ctx);
				if (found !== undefined) return found;
				const workspace = (await read((tx) => store.tree.root(tx), ctx))!;
				// Its plugin reloaded during the reads: asked again of the new generation, so the maker, the input and
				// the schema `make` reads (at once, before its first wait) are one generation's.
				if (kinds().get(kind)?.value !== entry.value) continue;
				return await make(
					store,
					{ kind, familyMember: one.familyMember, workspace, name: one.name, input: one.input, by },
					ctx,
					(tx, changes, made) => store.tree.makeOne(tx, changes, made),
				);
			} catch (error) {
				// Reported here only, once per generation of the kind whose attempt failed; every waiter (a seeding
				// pass, the re-seed after a delete) gets the rejection.
				if (!this.#failed.has(entry.value)) {
					this.#failed.add(entry.value);
					reportError(`things: the one thing of ${kind}`, error, ctx);
				}
				throw error;
			}
		}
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
