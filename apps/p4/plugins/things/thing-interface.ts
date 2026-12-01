// An interface's owner on the server (target §7): `thingInterface(host, Interface)` serves one host-lifetime object per
// interface, `<name>.kind` (the name a thing kind's and a workspace kind's objects take too: Chord refuses a second
// serve of a name at load, so one plugin owns an interface, and no kind and interface share a name), which contributes
// the interface's history (each version's identity: name, version, fingerprint) to `ThingInterfaces`. Kinds bundle
// their own copies of an interface; the owner's history is what they are compared with.

import { contribute, type FacetHost, type P4Principal } from "@earendil-works/p4/v1";
import { ThingInterfaces } from "./contract.server.ts";
import { historyOf, type ThingInterface } from "./interface.ts";

/** Registers `face`'s owner on `host`: its history in `ThingInterfaces`, from an object of its own (`<name>.kind`). */
export function thingInterface(host: FacetHost<P4Principal>, face: ThingInterface): void {
	const versions = historyOf(face).map(({ identity }) => identity);
	contribute(host, `${face.name}.kind`, (self) => self.contribute(ThingInterfaces, { name: face.name, versions }));
}
