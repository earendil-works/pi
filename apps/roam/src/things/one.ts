// A kind's seeded thing (its `seed`, target §3, §8): the store's making of it, and `OneThing` for server code.
// It is made in Pi through the make path, fixed there (no caller removes, moves or links it elsewhere), at the store's
// start and when the kinds change, for a kind registered while none of its plugin's exists. `OneThing` only follows
// what is on disk.

import {
	type Ctx,
	type FacetHost,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	reportError,
	type TableItem,
	type ThingId,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { OneThing, ThingKinds, ThingsStore } from "./contract.server.ts";
import { pluginOfName, type Source, sourceKey } from "./contract.ts";
import type { KindInfo } from "./kind.ts";
import { type MakeStore, make } from "./make.ts";
import { isRestoreRefusal } from "./restores.ts";
import type { Made } from "./tree.ts";

/**
 * What `OneSeeding` works with: the kinds registered now, a read transaction, the store's make path, and whom to tell
 * a kind's seeded thing once found or made (the seeded kinds' pushers wait on it).
 */
export type SeedingStore = {
	kinds(): ReadonlyMap<KindName, TableItem<KindInfo>>;
	read<R>(fn: (tx: Tx) => Promise<R>, ctx: Ctx<PiRoamPrincipal>): Promise<R>;
	readonly make: MakeStore;
	seeded(kind: KindName, thing: ThingId): void;
};

/**
 * The store's making of the kinds' seeded things: one at a time per kind; an attempt keyed by its kind's registration, a
 * failure reported once per registration.
 */
export class OneSeeding {
	readonly #store: SeedingStore;
	/** The seeded things being made, by kind: a second ask waits for the first. */
	readonly #seeding = new Map<string, Promise<string>>();
	/** The kinds' registrations (`#registration`) whose seeded thing failed and was reported. */
	readonly #failed = new WeakSet<object>();
	/**
	 * The kinds' registrations whose last attempt a restore refused (not reported: expected), each tried once more when
	 * the restore ends (`afterRestore`).
	 */
	readonly #refused = new WeakSet<object>();

	constructor(store: SeedingStore) {
		this.#store = store;
	}

	/**
	 * Kind `kind`'s seeded thing: the one its plugin made, else one made in Pi through the make path, with the input of
	 * the generation registered now; `invalid` for a kind that asks for none.
	 */
	thing(kind: KindName, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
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
	 * Every kind that asks for a seeded thing has it, once its kind is registered: at the start, and when the registries
	 * change. A failure is reported once per registration; the next start, or a change, tries again.
	 */
	async all(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		for (const [kind, { value }] of this.#store.kinds()) {
			if (value.seed === undefined) continue;
			await this.thing(kind, ctx).catch(() => {});
		}
	}

	/**
	 * The seeded things a restore refused, once it ended (`ThingsStore.endRestore`): each kind's attempt still under way
	 * is let settle first; then a registration whose attempt the restore refused (that one, or an earlier one settled
	 * already) is tried once more. A registration whose seed failed otherwise is left as it was (reported once, tried
	 * again at the next start or registry change), and a refusal never keeps a later real failure from being reported.
	 */
	async afterRestore(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		for (const [kind, { value }] of this.#store.kinds()) {
			if (value.seed === undefined) continue;
			await this.#seeding.get(kind)?.catch(() => {});
			const registered = this.#registration(kind);
			if (registered !== undefined && this.#refused.delete(registered)) await this.thing(kind, ctx).catch(() => {});
		}
	}

	/**
	 * `thing`'s work, one per kind at a time. An attempt that fails while its kind's registration changed (a reinstall
	 * that joined it) is made again with the new one; an unchanged registration's failure ends it.
	 */
	async #seed(kind: KindName, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
		const { kinds, read, make: store } = this.#store;
		for (;;) {
			const entry = kinds().get(kind);
			const seed = entry?.value.seed;
			const registered = this.#registration(kind);
			if (entry === undefined || seed === undefined || registered === undefined) {
				throw invalid("args", `things: ${kind} has no seeded thing`);
			}
			const unchanged = () => this.#registration(kind) === registered;
			try {
				const by: Source = { kind: "plugin", plugin: pluginOfName(kind) };
				const found = await read((tx) => store.tree.one(tx, kind, by), ctx);
				if (found !== undefined) {
					this.#store.seeded(kind, found);
					return found;
				}
				const workspace = (await read((tx) => store.tree.root(tx), ctx))!;
				// A plugin reloaded during the reads: asked again of the new registrations, so the maker, the input and
				// the schema `make` reads (at once, before its first wait) are one generation's.
				if (!unchanged()) continue;
				const made = await make(
					store,
					{ makes: "thing", kind, workspace, name: seed.name, input: seed.input, by },
					ctx,
					{
						// A thing kind's make made a thing's id.
						commit: (tx, made) => store.tree.makeOne(tx, made as Made<ThingId>),
						structure: undefined,
					},
				);
				this.#store.seeded(kind, made);
				return made;
			} catch (error) {
				if (!unchanged()) continue;
				// A restore's refusal is expected: kept for the restore's end, never reported (nor counted as reported).
				if (isRestoreRefusal(error)) {
					this.#refused.add(registered);
					throw error;
				}
				// Reported here only, once per registration whose attempt failed; every waiter (a seeding pass, a
				// server code's ask) gets the rejection.
				if (!this.#failed.has(registered)) {
					this.#failed.add(registered);
					reportError(`things: the seeded thing of ${kind}`, error, ctx);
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
	#registration(kind: KindName): object | undefined {
		return this.#store.make.hooks().get(kind)?.value;
	}
}

/** What `OneThing` answers while there is no thing. */
const NO_THING = "" as ThingId;

/**
 * Serves `OneThing` on `host`: the id of the thing the kind's plugin made of it (`""` while none exists, and for a kind
 * that asks for none).
 */
export function serveOne(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(OneThing, ({ kind }, self) => {
		const kinds = self.registry(ThingKinds);
		const store = self.get(ThingsStore, {});
		// The plugin that declared the kind: its source key, the maker the query searches for (a constant: the kind's name
		// names its plugin).
		const maker = { sourceKey: sourceKey({ kind: "plugin", plugin: pluginOfName(kind) }), kind };
		const made = self.liveQuery(store.things.ofMaker, maker, { first: 1 });
		// Only a kind that asks for a seeded thing has one: another thing its plugin made is no `OneThing`.
		return {
			thing: self.derive([kinds, made], ([table, page]) =>
				table.get(kind)?.value.seed === undefined ? NO_THING : (page.rows[0]?.thing ?? NO_THING),
			),
		};
	});
}
