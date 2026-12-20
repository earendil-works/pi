// What other plugins show where a link would work only on this device (target §10): a place registry of parts, each a
// way another device could still reach this Pi through its plugin (a relay's address, an offer to set one up), drawn
// by `order`. A part draws nothing for a reader who can't use or act on it. Written without JSX: the contract's modules
// are plain TypeScript.

import { type ComposeContext, collectedByKey, type RegistryTable } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { type ComponentType, createElement, Fragment } from "react";
import { thingsPlugin } from "./plugin.ts";

/**
 * A part, a place registry's entry: where it shows (`invite`: under an invite link that works only on this device;
 * `device`: in "Sign in another device" while the Pi has no host name of its own), its name (`<plugin>.<short>`), its
 * place there (ties in plugin order) and its component.
 */
export type PublicAddressPart = {
	readonly slot: "invite" | "device";
	readonly part: string;
	readonly order: number;
	readonly component: ComponentType;
};

/** Every plugin's parts, by `order`, ties in plugin order; a `part` contributed twice is reported, the first kept. */
export const PublicAddressParts = thingsPlugin.registry<readonly PublicAddressPart[], readonly PublicAddressPart[]>(
	"public-address-parts",
	{ version: 1 },
);

/** Composes `PublicAddressParts` (see the registry). */
export function composePublicAddressParts(
	table: RegistryTable<readonly PublicAddressPart[]>,
	{ report }: ComposeContext,
): readonly PublicAddressPart[] {
	// A stable sort keeps plugin order among ties.
	return Array.from(collectedByKey(table, (entry) => entry.part, report).values(), ({ value }) => value).sort(
		(a, b) => a.order - b.order,
	);
}

/** The parts at `slot`, each in an element of its own named by its part (`data-public-address-part`). */
export function PublicAddressPartsAt({ slot }: { readonly slot: PublicAddressPart["slot"] }) {
	const parts = useRegistry(PublicAddressParts) ?? NO_PARTS;
	return createElement(
		Fragment,
		null,
		parts
			.filter((entry) => entry.slot === slot)
			.map(({ part, component: Part }) =>
				createElement("div", { "data-public-address-part": part, key: part }, createElement(Part)),
			),
	);
}

/** No parts: one value. */
const NO_PARTS: readonly PublicAddressPart[] = [];
