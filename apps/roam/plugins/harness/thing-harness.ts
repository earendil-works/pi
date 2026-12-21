// A shaping kind's harness part (`thingHarness`, target §6, §7): agent tools and prompt text for the held things.
// Every call of a facet's setup goes into the facet's one contribution per registry (the collector, target §19): in
// `pi.harness.parts` the first by plugin name wins a kind and a second is reported; `pi.harness.interface-parts` keeps
// one entry per plugin and interface, all applied (a plugin's second for one interface reported). Acting kinds give
// their tools with `thingTools` instead and are never held.

import type { FacetSelf, KindName, TableItem } from "@earendil-works/pi-roam/v1";
import {
	type AnyKind,
	collect,
	type InterfaceIdentity,
	type KindInfo,
	type ThingInterface,
} from "@earendil-works/pi-roam/v1";
import type { HarnessPart, HeldThing, InterfaceHeld, SessionObjects } from "./harness-part.ts";
import { harnessPlugin } from "./plugin.ts";

/**
 * A kind as `pi.harness.parts` holds it: its name, its data with its version chain (what a holder through an interface
 * selects a binding from), and its part over the held things, if it gives one.
 */
export type ThingHarness = {
	readonly kind: KindName;
	readonly info: KindInfo;
	readonly part?: KindPart;
};

/**
 * A kind's part: what the agent gets from the held things of the kind, with the session's objects (the registry keeps
 * it as any kind's).
 */
export type KindPart = (things: readonly HeldThing[], objects: SessionObjects) => HarnessPart;

/** The kinds on this worker, by kind name (the first by plugin name wins a kind; a second is reported). */
export const ThingHarnessParts = harnessPlugin.registry<
	readonly ThingHarness[],
	ReadonlyMap<string, TableItem<ThingHarness>>
>("parts", { version: 1 });

/**
 * An interface-wide part as `pi.harness.interface-parts` holds it: the interface version it was built against.
 */
export type InterfaceHarness = {
	readonly interface: InterfaceIdentity;
	readonly part: (things: readonly InterfaceHeld[], objects: SessionObjects) => HarnessPart;
};

/** The interface-wide parts by interface name: each plugin's, by plugin name, all applied. */
export const InterfaceHarnessParts = harnessPlugin.registry<
	readonly InterfaceHarness[],
	ReadonlyMap<string, readonly TableItem<InterfaceHarness>[]>
>("interface-parts", { version: 1 });

/**
 * The slot of plugin `plugin`'s interface-wide part for interface `name` (`InterfaceHarnessParts`):
 * `<interface>@<plugin>`, where the holding lists the things held as that interface for it, and the name its extension
 * is installed under (a kind's slot is its name, which holds `@` only first, a scoped package's; a slot holds one after
 * its interface's name, so the two never meet).
 */
export function interfaceSlot(name: string, plugin: string): string {
	return `${name}@${plugin}`;
}

/**
 * What a part's function answers: a `HarnessPart` naming no field `HarnessPart` lacks (each such key typed `never`), so
 * a field it lacks or a misspelled one (a part's `namespace`) is a type error, which a callback's inferred return
 * type is not checked for otherwise (`P` is that return type, so it is left unconstrained: a constraint would fall back
 * to `HarnessPart` itself for an answer naming no field of it). The keys are each arm's of a union (`keyof` of a union
 * is only the keys its arms share).
 */
export type ExactPart<P> = P &
	HarnessPart &
	Record<Exclude<P extends unknown ? keyof P : never, keyof HarnessPart>, never>;

/**
 * Registers the kind named `name` on this worker without a part, made by `kind` at its first read (a thing of it held
 * through an interface): a plugin declaring many kinds (the providers' 44 built-in ones, 9 versions each) makes none at
 * its worker's start.
 */
export function lazyKindHarness(self: FacetSelf, name: KindName, kind: () => AnyKind): void {
	const entry: ThingHarness = {
		kind: name,
		get info() {
			return kind().info;
		},
	};
	collect(self, ThingHarnessParts, [entry]);
}

/**
 * Registers `Kind` on this worker and, with `part`, gives the agent what the things of the kind it holds give: `part`
 * is called with every held thing of the kind, nearest last (by depth, then id), and the session's objects, again
 * whenever that list, a grant or the objects change, and also with none.
 */
export function thingHarness<K extends AnyKind, P>(
	self: FacetSelf,
	Kind: K,
	part?: (things: readonly HeldThing<K>[], objects: SessionObjects) => ExactPart<P>,
): void;
/**
 * Gives the agent what the things implementing `Interface` it holds give, whatever their kind: `part` is called with
 * each held as `Interface` (its binding selected for this interface version), as a kind's part is.
 */
export function thingHarness<I extends ThingInterface, P>(
	self: FacetSelf,
	Interface: I,
	part: (things: readonly InterfaceHeld<I>[], objects: SessionObjects) => ExactPart<P>,
): void;
export function thingHarness(
	self: FacetSelf,
	target: AnyKind | ThingInterface,
	part?: (things: never, objects: SessionObjects) => HarnessPart,
): void {
	if (target.kind === "thing") {
		// The holding gives a kind's part only things of that kind: of its contract.
		const entry: ThingHarness = { kind: target.name, info: target.info };
		collect(self, ThingHarnessParts, [part === undefined ? entry : { ...entry, part: part as KindPart }]);
		return;
	}
	// The holding gives an interface's part only things held as that interface: typed by it.
	collect(self, InterfaceHarnessParts, [{ interface: target.identity, part: part as InterfaceHarness["part"] }]);
}
