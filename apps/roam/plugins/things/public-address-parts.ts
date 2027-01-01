// What other plugins show where a link would work only on this device (target §10): a place registry of parts, each a
// way another device could still reach this Pi through its plugin (a relay's address, an offer to set one up), drawn
// by `order`. A part draws nothing for a reader who can't use or act on it.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { composePlaceParts, type PlacePart, placePartsAt } from "./place-parts.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A part (`PlacePart`): `invite`, under an invite link that works only on this device; `device`, in "Sign in another
 * device" while the Pi has no host name of its own.
 */
export type PublicAddressPart = PlacePart<"invite" | "device", NoProps>;

/** A part's props: none. */
type NoProps = Record<never, never>;

/** Every plugin's parts, by `order`, ties in plugin order; a `part` contributed twice is reported, the first kept. */
export const PublicAddressParts = thingsPlugin.registry<readonly PublicAddressPart[], readonly PublicAddressPart[]>(
	"public-address-parts",
	{ version: 1 },
);

/** Composes `PublicAddressParts` (see the registry). */
export const composePublicAddressParts = composePlaceParts<PublicAddressPart>;

/** `PublicAddressPartsAt` drawn: the parts at `slot`, each in an element of its own named by its part (`data-public-address-part`). */
export function PublicAddressPartsView({ slot }: { readonly slot: PublicAddressPart["slot"] }) {
	return placePartsAt(useRegistry(PublicAddressParts), slot, "data-public-address-part", NO_PROPS);
}

/** No props: one value. */
const NO_PROPS: NoProps = {};
