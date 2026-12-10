// A thing held through an interface (target §7): `InterfaceRef<I>` is the reference to the thing's own kind's object,
// typed by interface `I`'s members (each present only while the caller's grant gives it, as on any reference); its
// `granted` iterates truthfully (a kind tick like Edit may be granted), its `has` typed by the interface's ticks and
// members. Types only: every host's holder of an interface (`thingAs`, the worker's held things, the page's) uses it.

import type { GrantedName, Reference } from "@earendil-works/p4/v1";
import type { ThingInterface } from "./interface.ts";

/** What a caller of interface `I` was granted: every name, its `has` typed by the interface's. */
export type InterfaceGranted<I extends ThingInterface> = Omit<ReadonlySet<string>, "has"> & {
	has(name: GrantedName<I["contract"]>): boolean;
};

/** A thing's reference typed by interface `I` (see the file's head). */
export type InterfaceRef<I extends ThingInterface = ThingInterface> = Omit<Reference<I["contract"]>, "granted"> & {
	readonly granted: InterfaceGranted<I>;
};
