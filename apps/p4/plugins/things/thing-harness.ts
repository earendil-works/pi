// A shaping kind's harness part (target §6, §7): `thingHarness(self, Kind, part?)` registers a kind on a session's
// worker, with its data and version chain, and gives the agent tools and prompt text for the things of the kind it
// holds, with the session's objects (`SessionObjects`; no part: the kind registered only); `thingHarness(self,
// Interface, part)` gives one part over the held things of every kind implementing the interface, typed by it. Every
// call of a facet's setup goes into the facet's one contribution per registry (the collector, target §19):
// `p4.things.harness-parts`, where the first by plugin name wins a kind and a second is reported;
// `p4.things.interface-harness-parts`, one entry per plugin and interface, all applied (a plugin's second for one
// interface reported). The sessions plugin's holding publishes the held things, the harness calls the parts. Acting
// kinds give their tools with `thingTools` (`thing-tools.ts`) instead and are never held.

import type { FacetSelf, KindName, TableItem } from "@earendil-works/p4/v1";
import { collect } from "./collect.ts";
import type { HarnessPart, HeldThing, InterfaceHeld, SessionObjects } from "./contract.worker.ts";
import type { InterfaceIdentity, ThingInterface } from "./interface.ts";
import type { AnyKind, KindInfo } from "./kind.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A kind as `p4.things.harness-parts` holds it: its name, its data with its version chain (what a
 * holder through an interface selects a binding from), and its part over the held things, if it gives one.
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
export const ThingHarnessParts = thingsPlugin.registry<
	readonly ThingHarness[],
	ReadonlyMap<string, TableItem<ThingHarness>>
>("harness-parts", { version: 1 });

/**
 * A kind whose things the agent holds at the kind's own binding on this worker though no part of the kind may take
 * them: its name and its data with its version chain (`holdKind`).
 */
export type HeldKind = { readonly kind: KindName; readonly info: KindInfo };

/** The kinds held without a part on this worker, by kind name (the first by plugin name wins; a second is reported). */
export const HeldKinds = thingsPlugin.registry<readonly HeldKind[], ReadonlyMap<string, TableItem<HeldKind>>>(
	"held-kinds",
	{ version: 1 },
);

/**
 * Has the holding hold the things of `Kind` the agent is given at the kind's own binding on this worker, also when no
 * part of the kind takes them: for what reads `session.things(Kind)` outside a part (a mentioned thing's expansion,
 * `thingMention`). A kind with a part is held already.
 */
export function holdKind(self: FacetSelf, Kind: AnyKind): void {
	collect(self, HeldKinds, [{ kind: Kind.name, info: Kind.info }]);
}

/**
 * An interface-wide part as `p4.things.interface-harness-parts` holds it: the interface version it was
 * built against.
 */
export type InterfaceHarness = {
	readonly interface: InterfaceIdentity;
	readonly part: (things: readonly InterfaceHeld[], objects: SessionObjects) => HarnessPart;
};

/** The interface-wide parts by interface name: each plugin's, by plugin name, all applied. */
export const InterfaceHarnessParts = thingsPlugin.registry<
	readonly InterfaceHarness[],
	ReadonlyMap<string, readonly TableItem<InterfaceHarness>[]>
>("interface-harness-parts", { version: 1 });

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
 * a field the API dropped or misspelled (a part's old `namespace`) is a type error, which a callback's inferred return
 * type is not checked for otherwise (`P` is that return type, so it is left unconstrained: a constraint would fall back
 * to `HarnessPart` itself for an answer naming no field of it). The keys are each arm's of a union (`keyof` of a union
 * is only the keys its arms share).
 */
export type ExactPart<P> = P &
	HarnessPart &
	Record<Exclude<P extends unknown ? keyof P : never, keyof HarnessPart>, never>;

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
