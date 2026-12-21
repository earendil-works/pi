// A thing held through an interface (`InterfaceRef<I>`, target §7): its own kind's reference, typed by `I`'s members.
// Its `granted` iterates truthfully: a kind tick like Edit may be granted. Types only: every host's holder uses it.

import type { GrantedName, Reference } from "@earendil-works/pi-roam/v1";
import type { ThingInterface } from "./interface.ts";

/** What a caller of interface `I` was granted: every name, its `has` typed by the interface's. */
export type InterfaceGranted<I extends ThingInterface> = Omit<ReadonlySet<string>, "has"> & {
	has(name: GrantedName<I["contract"]>): boolean;
};

/** A thing's reference typed by interface `I` (see the file's head). */
export type InterfaceRef<I extends ThingInterface = ThingInterface> = Omit<Reference<I["contract"]>, "granted"> & {
	readonly granted: InterfaceGranted<I>;
};
