// A registry on a host (slice 8 §1): its provider (replaced or removed by a reload, slice 7b §3), its contributions in table order (`contribution.ts`), the table
// and its lazy composition (marked when the table changes, composed when read or followed, in the batch's
// deliveries), the reports of conflicts and failures (once per episode) and of contributions nobody serves, and the
// values its readers follow by version. What it derived from a contribution or from its provider is dropped in the
// batch where that input leaves, along registries contributed to other registries too (§17), so a reload's retired
// code is never kept by a table nobody reads.

import { ChordError } from "../data/index.ts";
import { invalid } from "../data/internal.ts";
import type { UnboundClock } from "../host/unbound-clock.ts";
import { type Batch, handedOut, type NativeStart } from "../state/internal.ts";
import type { RegistryContribution } from "./contribution.ts";
import type { ComposeContext, RegistryConflict, RegistryEntry, RegistryProvider, RegistryTable } from "./registry.ts";
import { RegistryValueSource } from "./value.ts";

/** What a registry reports to its host's `onError`, by kind; each once per episode. */
export type RegistryError =
	/** `compose` reported a conflict it resolved. */
	| {
			readonly kind: "registry_conflict";
			readonly registry: string;
			readonly message: string;
			readonly plugins: readonly string[];
	  }
	/** `compose` (or an older version's `value` adapter) threw: the last good composition stays. */
	| { readonly kind: "registry_failed"; readonly registry: string; readonly error: unknown }
	/** A watchable contribution failed or ended, or its `contribution` adapter threw: it is left out until it heals. */
	| {
			readonly kind: "contribution_failed";
			readonly registry: string;
			readonly plugin: string;
			readonly type?: string;
			readonly error: unknown;
	  }
	/** A contribution of a version the provider does not accept (newer, or older without an adapter) is left out. */
	| {
			readonly kind: "contribution_refused";
			readonly registry: string;
			readonly plugin: string;
			readonly type?: string;
			readonly version: number;
	  }
	/**
	 * At a publication, or when a host-lifetime object's contributions enter, the registry has contributions and no
	 * plugin here serves it (`unavailable/undeclared` for its readers): its contributing plugins in table order; again
	 * only once they change.
	 */
	| { readonly kind: "registry_undeclared"; readonly registry: string; readonly plugins: readonly string[] };

/** The provider as served: the defining plugin's version, `compose` and adapters. */
type Provider = { readonly version: number; readonly provider: RegistryProvider<unknown, unknown> };

/** A table as built: its entries, and the contributions they came from, in the same order. */
type Built = { readonly table: RegistryTable<unknown>; readonly from: readonly RegistryContribution[] };

/** A good composition: its value and the contributions of the table it was composed from. */
type Good = { readonly value: unknown; readonly from: readonly RegistryContribution[] };

/**
 * Checks a registry provider as a setup served it (declaration policy: plugin code is bundled without type checks):
 * `compose` is a function.
 */
export function checkProvider(name: string, provider: RegistryProvider<unknown, unknown>): void {
	if (typeof provider?.compose !== "function") throw new Error(`registry ${name}: compose is a function`);
}

/** One registry of a host. */
export class RegistryRecord {
	readonly name: string;
	readonly #batch: Batch;
	readonly #report: (error: RegistryError) => void;
	#provider: Provider | undefined;
	/** The contributions of live contributors, sorted by plugin, then type (a facet's first). */
	#contributions: readonly RegistryContribution[] = [];
	/**
	 * The last table composed, kept so an unchanged table composes nothing; `undefined` once an entry of it left, and
	 * then the record is dirty.
	 */
	#table: Built | undefined;
	#dirty = true;
	/**
	 * The last good composition, kept while `compose` throws until a contribution it was built from leaves or the
	 * provider changes.
	 */
	#good: Good | undefined;
	/** The failure of composing `#table` (its stack text, no frames): dropped with the table. */
	#failure: { readonly error: unknown } | undefined;
	/** A failure episode is open (reported once): kept apart from the failure, which goes with its inputs. */
	#failing = false;
	/** Set while its table is built and composed: a read then is a cycle of registries. */
	#composing = false;
	/** The conflicts the last good composition reported, by key: a conflict is reported once per episode. */
	#conflicts = new Set<string>();
	/** The values readers follow, by version; made by the first reader of a version. */
	readonly #values = new Map<number, RegistryValueSource>();
	/** The host's clock of unbound waits: a value of it waited for while it has none is on it. */
	readonly clock: UnboundClock;
	/** The contributing plugins `registry_undeclared` named last (joined); `undefined` since a provider served it. */
	#undeclared: string | undefined;

	constructor(name: string, batch: Batch, report: (error: RegistryError) => void, clock: UnboundClock) {
		this.name = name;
		this.#batch = batch;
		this.#report = report;
		this.clock = clock;
	}

	/** The newest registry version its contributions were built against; `undefined` without contributions. */
	get newestContribution(): number | undefined {
		if (this.#contributions.length === 0) return undefined;
		return Math.max(...this.#contributions.map(({ version }) => version));
	}

	/** The provider's version; `undefined` while none serves it. */
	get providedVersion(): number | undefined {
		return this.#provider?.version;
	}

	/** The value readers of `version` follow. */
	value(version: number): RegistryValueSource {
		let value = this.#values.get(version);
		if (value === undefined) {
			value = new RegistryValueSource(this, version, this.#batch);
			this.#values.set(version, value);
		}
		return value;
	}

	/**
	 * Serves the registry with `provider` at `version` (the defining plugin's facet, checked by `checkProvider` when
	 * its setup ran), replacing the provider a reload changed, inside a batch: the table composes again (lazily). What
	 * the provider before computed goes, at any version: its composition (no fallback to it when the new `compose`
	 * throws first), its readers' mappings and its adaptations of contributions, and what other registries built from
	 * them. A staging that failed never gets here: the old provider still serves.
	 */
	serve(version: number, provider: RegistryProvider<unknown, unknown>): void {
		this.#provider = { version, provider };
		this.#providerChanged();
	}

	/**
	 * A reload removed the defining plugin, inside a batch: no provider serves it; its readers' values fail
	 * `unavailable/undeclared` (a reader parked on it waits `not_served`), its contributions stay in the table; what
	 * the provider computed goes as with `serve`.
	 */
	unserve(): void {
		this.#provider = undefined;
		this.#providerChanged();
	}

	/** The first composition of a served registry, at `load`'s publication or a reload's commit, inside its batch. */
	composeServed(): void {
		if (this.#provider === undefined) return;
		this.start();
	}

	/**
	 * After a publication's batch, or a batch where an object's contributions entered: with contributions and no
	 * provider, reports `registry_undeclared` naming the contributing plugins, unless the same ones were reported since
	 * a provider last served it.
	 */
	reportUndeclared(): void {
		if (this.#provider !== undefined) {
			this.#undeclared = undefined;
			return;
		}
		if (this.#contributions.length === 0) return;
		const plugins = [...new Set(this.#contributions.map(({ contributor }) => contributor.plugin))];
		const key = plugins.join("\u0000");
		if (key === this.#undeclared) return;
		this.#undeclared = key;
		this.#report({ kind: "registry_undeclared", registry: this.name, plugins });
	}

	/** Adds a live contributor's contribution, inside a batch: the table changes. */
	add(contribution: RegistryContribution): void {
		const at = this.#contributions.findIndex((other) => compareContributors(contribution, other) < 0);
		// A new list per change (contributors come and go rarely): a composition keeps the one it was built from.
		this.#contributions = this.#contributions.toSpliced(at < 0 ? this.#contributions.length : at, 0, contribution);
		contribution.follow();
		this.#invalidate();
	}

	/**
	 * Removes an ending contributor's contribution, inside a batch: the table changes, and what was derived from its
	 * entry goes now (`#retire`).
	 */
	remove(contribution: RegistryContribution): void {
		const at = this.#contributions.indexOf(contribution);
		if (at < 0) return;
		this.#contributions = this.#contributions.toSpliced(at, 1);
		contribution.unfollow();
		this.#retire(contribution, new Set());
		this.#invalidate();
	}

	/**
	 * The entry `contribution` gave was retired, inside a batch: it is another registry's value whose composition was
	 * retired. What was derived from that entry goes now; `visited` holds the registries whose values were retired in
	 * this walk already (a ring of registries ends).
	 */
	entryRetired(contribution: RegistryContribution, visited: Set<RegistryRecord>): void {
		this.#retire(contribution, visited);
		this.#invalidate();
	}

	/** A followed contribution changed, inside a batch: the table is marked, composed when read or followed. */
	contributionChanged(): void {
		this.#invalidate();
	}

	/**
	 * The current composition, composed now when the table changed: the value, or `compose`'s failure with the last
	 * good one; `unavailable/undeclared` while no provider serves it. A read while it composes is a cycle.
	 */
	start(): NativeStart<unknown> {
		if (this.#composing) throw invalid("cycle", `registry ${this.name} is read while it composes`);
		if (this.#provider === undefined) {
			const error = new ChordError({
				code: "unavailable",
				reason: "undeclared",
				message: `registry ${this.name}: no plugin serves it here`,
			});
			return { kind: "failed", error, last: undefined };
		}
		if (this.#dirty) this.#recompose(this.#provider);
		const failure = this.#failure;
		if (failure !== undefined) return { kind: "failed", error: failure.error, last: this.#good };
		// A composed table without a failure has a good value (a dropped one leaves the record dirty).
		return { kind: "value", value: this.#good!.value };
	}

	/** The adapter mapping the composed value back for readers of `version`; `undefined` when there is none. */
	valueAdapter(version: number): ((current: never) => unknown) | undefined {
		return this.#provider?.provider.accepts?.[version]?.value;
	}

	/** Runs an adapter of the provider as a pure compute, counted. */
	adapt<T>(adapter: () => T): T {
		this.#batch.count("chord.registry.adapts");
		return this.#batch.compute(adapter);
	}

	/** Reports a contribution left out (`contribution_failed`, `contribution_refused`; the caller keeps the episode). */
	reportContribution(error: RegistryError): void {
		this.#report(error);
	}

	/**
	 * Reports a throw of `compose` or of a value adapter, kept as its stack text (`registry_failed`; the caller keeps the
	 * episode).
	 */
	failed(error: unknown): void {
		this.#report({ kind: "registry_failed", registry: this.name, error });
	}

	/**
	 * The host closed: the contributions stop following their sources, the values end (a value kept by a reader still
	 * reads the last composition, or `released/closed` when it was retired and nothing composes any more).
	 */
	close(): void {
		for (const contribution of this.#contributions) contribution.unfollow();
		this.#contributions = [];
		if (this.#good === undefined && this.#failure === undefined) {
			const message = `registry ${this.name}: closed`;
			this.#failure = { error: new ChordError({ code: "released", reason: "closed", message }) };
		}
		this.#table = undefined;
		this.#dirty = false;
		for (const value of this.#values.values()) value.close();
		this.#values.clear();
	}

	/**
	 * A provider came, went or was replaced, inside a batch: what the one before computed goes (the table, whose
	 * entries it may have adapted, the composition and its failure, the contributions' adaptations, the readers'
	 * mappings and what other registries built from them), and every version's value is marked, whether or not its
	 * dependents read it since the last change. A read that found no provider, or one of another version, composed
	 * nothing, so the table may still be dirty, and a dirty table only lists (`#invalidate`): its readers would never
	 * learn of it.
	 */
	#providerChanged(): void {
		this.#dirty = true;
		this.#table = undefined;
		this.#good = undefined;
		this.#failure = undefined;
		this.#failing = false;
		for (const contribution of this.#contributions) contribution.providerChanged();
		const visited = new Set<RegistryRecord>([this]);
		for (const value of this.#values.values()) value.providerChanged(visited);
	}

	/**
	 * `contribution`'s entry left (its contributor ended, or the registry value it is was retired): the table built with
	 * it goes with the failure composed from that table, and the good composition built with it goes with what its
	 * readers and other registries made of it (decision 5: an entry whose contributor ended may hold a closed native,
	 * and its code may be retired). A contribution that was left out (refused, failed) leaving changes neither: the
	 * table it was not in composes nothing new.
	 */
	#retire(contribution: RegistryContribution, visited: Set<RegistryRecord>): void {
		if (this.#table?.from.includes(contribution)) {
			this.#table = undefined;
			this.#failure = undefined;
		}
		if (!this.#good?.from.includes(contribution)) return;
		this.#good = undefined;
		if (visited.has(this)) return;
		visited.add(this);
		for (const value of this.#values.values()) value.compositionRetired(visited);
	}

	/**
	 * The table changed: every version's value is marked and listed (each lists itself once per batch); while it is
	 * not composed since an earlier change, only listed (its dependents are marked already).
	 */
	#invalidate(): void {
		if (this.#dirty) {
			for (const value of this.#values.values()) value.relisted();
			return;
		}
		this.#dirty = true;
		for (const value of this.#values.values()) value.recomposed();
	}

	/**
	 * Builds the table and composes it, unless it is the last one composed, entry for entry (`compose` is pure). A
	 * throw is a failure episode: reported once, kept as its stack text (no live frames), the last good composition
	 * kept (`#retire` drops it once a contribution it was built from leaves); conflicts are reported once per episode,
	 * as their message and plugins.
	 */
	#recompose({ version, provider }: Provider): void {
		this.#dirty = false;
		this.#composing = true;
		try {
			const built = this.#build(version, provider);
			if (built === this.#table) return;
			this.#table = built;
			const { table } = built;
			const conflicts = new Map<string, RegistryConflict>();
			const context: ComposeContext = {
				report: (conflict) =>
					conflicts.set(`${conflict.message}\u0000${conflict.plugins.join("\u0000")}`, conflict),
			};
			let value: unknown;
			try {
				this.#batch.count("chord.registry.composes");
				value = this.#batch.compute(() => provider.compose(table, context));
			} catch (error) {
				this.#failure = { error: handedOut(error) };
				if (!this.#failing) this.failed(this.#failure.error);
				this.#failing = true;
				return;
			}
			this.#good = { value, from: built.from };
			this.#failure = undefined;
			this.#failing = false;
			for (const [key, conflict] of conflicts) {
				if (this.#conflicts.has(key)) continue;
				this.#report({ kind: "registry_conflict", registry: this.name, ...conflict });
			}
			this.#conflicts = new Set(conflicts.keys());
		} finally {
			this.#composing = false;
		}
	}

	/** The table of the live contributions now; the last one itself when every entry is the same object. */
	#build(version: number, provider: RegistryProvider<unknown, unknown>): Built {
		const previous = this.#table;
		const table: RegistryEntry<unknown>[] = [];
		const from: RegistryContribution[] = [];
		let same = previous !== undefined;
		for (const contribution of this.#contributions) {
			const entry = contribution.entry(version, provider);
			if (entry === undefined) continue;
			if (same && previous!.table[table.length] !== entry) same = false;
			table.push(entry);
			from.push(contribution);
		}
		return same && previous!.table.length === table.length ? previous! : { table, from };
	}
}

/** Table order: by plugin name, then type, a facet (no type) first; code point order, never load order. */
function compareContributors(a: RegistryContribution, b: RegistryContribution): number {
	const left = a.contributor;
	const right = b.contributor;
	if (left.plugin !== right.plugin) return left.plugin < right.plugin ? -1 : 1;
	const leftType = left.type ?? "";
	const rightType = right.type ?? "";
	if (leftType === rightType) return 0;
	return leftType < rightType ? -1 : 1;
}
