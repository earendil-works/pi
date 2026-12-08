// Facets (§16): a plugin's setup for one host, typed by the app's principal type. A setup only declares: the types and
// registries it serves, its contributions to registries (slice 8), the host's presence lists and principal keys; it
// has no documents, routines or natives, so a facet cannot fail after `load`.

import type { Context } from "../context/index.ts";
import type { AcceptsTable, AdmittedOf, Contract } from "../contracts/index.ts";
import type { Principal } from "../data/index.ts";
import type { Contribution, Registry, RegistryProvider } from "../registries/index.ts";
import type { Watchable } from "../watch.ts";
import type { Admit } from "./admission.ts";
import type { Factory } from "./attempt.ts";
import type { Presence } from "./presence.ts";

/**
 * What a setup serves types and registries with (valid only while the setup runs), and the host's presence lists and
 * principal keys.
 */
export interface FacetHost<P extends Principal = Principal> {
	/**
	 * Serves a type on this host with `factory`; a remote type's factory gets the principal its object is for.
	 * `options.accepts` maps the older versions it still serves (checked here: a declaration error rejects the load or
	 * the reload). A remote type whose contract declares an `admission` or ticks takes `options.admit` (required), and
	 * its factory the admitted value (slice 14 §2.1, slice 15 §1.2).
	 */
	serve<C extends Contract>(Type: C, factory: Factory<C, P>, ...options: ServeArguments<C, P>): void;
	/**
	 * Serves registry `R` on this host (its defining plugin's facet, the one provider, D1): `compose` builds the value
	 * from the table, `accepts` adapts older versions. A second serve of a registry is refused at `load`.
	 */
	serve<C, V>(R: Registry<C, V>, provider: RegistryProvider<C, V>): void;
	/** `host.references(Type)`: the references to objects of `Type` on this host (§19), for factories to derive from. */
	references<C extends Contract>(Type: C): Watchable<readonly Presence<C, P>[]>;
	/**
	 * The principal key of `principal` on this host (`HostOptions.principalKey`, its canonical JSON by default; §4), for
	 * data kept per principal as remote objects are: valid for the host's life, in factories too.
	 */
	principalKey(principal: P, context: Context): string;
}

/**
 * `host.serve`'s options argument: required, with `admit`, for a contract that takes an admission (it declares an
 * `admission` or ticks, slice 15 §1.2, D149); optional otherwise.
 */
export type ServeArguments<C extends Contract, P extends Principal = Principal> = [AdmittedOf<C>] extends [never]
	? [options?: ServeOptions<C, P>]
	: [options: ServeOptions<C, P> & { readonly admit: Admit<C, P> }];

/** What `host.serve` takes besides the type and the factory. */
export type ServeOptions<C extends Contract = Contract, P extends Principal = Principal> = {
	/**
	 * The type's admission (slice 14 §2.1; remote types whose contract declares an `admission` or ticks, and only those:
	 * either without the other, or on a `local` type, is a declaration error): run first in every
	 * attempt, it reads data about the caller and returns a watchable of `allow(value)` or `deny(reason)`; the factory is
	 * handed the value, with `granted`.
	 */
	readonly admit?: Admit<C, P>;
	/**
	 * The older versions of `C` this provider still binds, with the mappings their edits need (Q10, `checkAccepts`):
	 * an older consumer's state members mapped per binding, its calls' arguments and results mapped.
	 */
	readonly accepts?: AcceptsTable<C>;
	/**
	 * How long, in milliseconds, a live object with params stays live after its last reference is released (0 by
	 * default): a reference within that time reuses it, with its documents and dependencies.
	 */
	readonly linger?: number;
	/**
	 * Its calls start no `chord.method` span (`true`): Chord's telemetry ingest, whose every call would otherwise record
	 * a span about the telemetry it writes. Traced by default.
	 */
	readonly untraced?: true;
};

/** What a facet's setup declares with besides the host: its contributions to registries (R21). */
export interface FacetSelf {
	/**
	 * Contributes `value` to registry `R` while this plugin is loaded: a plain value, or a Chord watchable of one
	 * (followed: its change recomposes). At most one per registry.
	 */
	contribute<C>(R: Registry<C, unknown>, value: Contribution<C>): void;
}

/** What a setup served, by kind: a type (its contract, factory and options), or a registry (its provider). */
export type ServedEntry =
	| {
			readonly kind: "type";
			readonly contract: Contract;
			readonly factory: ServedFactory;
			readonly options: ServedOptions;
	  }
	| {
			readonly kind: "registry";
			readonly registry: Registry<unknown, unknown>;
			readonly provider: RegistryProvider<unknown, unknown>;
	  };

/** A contribution a setup declared. */
export type FacetContribution = { readonly registry: Registry<unknown, unknown>; readonly value: unknown };

/** A factory as a setup served it, of either kind (the host dispatches on its contract's kind and admission). */
type ServedFactory = (...args: never[]) => unknown;

/** A type's options as a setup served them: its `admit` plugin code staging checks and calls. */
type ServedOptions = Omit<ServeOptions, "admit"> & { readonly admit?: (...args: never[]) => unknown };

/** A plugin's facet for hosts of the app's principal type `P` (type only: nothing is checked at runtime). */
export type Facet<P extends Principal> = {
	readonly setup: (host: FacetHost<P>, self: FacetSelf) => void;
	/** Type only: the principal type, invariant, so a host takes only facets typed for exactly its `P`. */
	readonly "~principal"?: (principal: P) => P;
};

/** Defines a facet; base code binds `P` once, next to its principal type. */
export function defineFacet<P extends Principal>(setup: (host: FacetHost<P>, self: FacetSelf) => void): Facet<P> {
	return { setup };
}

/**
 * Runs a facet's setup and returns the types and registries it served and its contributions, in order; `host` gives
 * the host's presence lists and principal keys.
 */
export function setUp<P extends Principal>(
	name: string,
	facet: Facet<P>,
	host: Pick<FacetHost<P>, "references" | "principalKey">,
): { readonly served: readonly ServedEntry[]; readonly contributions: readonly FacetContribution[] } {
	const served: ServedEntry[] = [];
	const contributions: FacetContribution[] = [];
	let open = true;
	const assertOpen = (what: string): void => {
		if (!open) throw new Error(`${name}: ${what} is valid only in the facet's setup`);
	};
	const facetHost: FacetHost<P> = {
		serve: (Type: Contract | Registry<unknown, unknown>, implementation: unknown, options: ServedOptions = {}) => {
			assertOpen("host.serve");
			// Served types and registries are dispatched by their kind; a factory matches its own contract, a provider
			// its own registry.
			if (Type.kind === "registry") {
				served.push({
					kind: "registry",
					registry: Type,
					provider: implementation as RegistryProvider<unknown, unknown>,
				});
			} else {
				served.push({ kind: "type", contract: Type, factory: implementation as ServedFactory, options });
			}
		},
		references: host.references,
		principalKey: host.principalKey,
	};
	const self: FacetSelf = {
		contribute: (registry, value) => {
			assertOpen("self.contribute");
			if (contributions.some((each) => each.registry.name === registry.name)) {
				throw new Error(`${name}: registry ${registry.name} is contributed to twice`);
			}
			contributions.push({ registry: registry as Registry<unknown, unknown>, value });
		},
	};
	try {
		facet.setup(facetHost, self);
	} finally {
		open = false;
	}
	return { served, contributions };
}
