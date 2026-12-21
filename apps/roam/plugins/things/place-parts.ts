// The things plugin's place registries of parts (`PublicAddressParts`, `ShareParts`): one compose and one drawer for
// both. Written without JSX: the contract's modules are plain TypeScript.

import { type ComposeContext, collectedByKey, type RegistryTable } from "@earendil-works/pi-roam/v1";
import { type ComponentType, createElement, Fragment, type ReactElement } from "react";

/**
 * A part, a place registry's entry: where it shows (`slot`), its name (`<plugin>.<short>`), its place there (ties in
 * plugin order) and its component, given `P`.
 */
export type PlacePart<S extends string, P extends object> = {
	readonly slot: S;
	readonly part: string;
	readonly order: number;
	readonly component: ComponentType<P>;
};

/** Composes a place registry of parts: by `order`, ties in plugin order; a `part` contributed twice is reported, the first kept. */
export function composePlaceParts<E extends { readonly part: string; readonly order: number }>(
	table: RegistryTable<readonly E[]>,
	{ report }: ComposeContext,
): readonly E[] {
	// A stable sort keeps plugin order among ties.
	return Array.from(collectedByKey(table, (entry) => entry.part, report).values(), ({ value }) => value).sort(
		(a, b) => a.order - b.order,
	);
}

/**
 * The entries of `parts` at `slot` (none while the registry loads), each given `props` in an element of its own named
 * by its part (`attribute`).
 */
export function placePartsAt<S extends string, P extends object>(
	parts: readonly PlacePart<S, P>[] | undefined,
	slot: S,
	attribute: string,
	props: P,
): ReactElement {
	return createElement(
		Fragment,
		null,
		(parts ?? NO_PARTS)
			.filter((entry) => entry.slot === slot)
			.map(({ part, component }) =>
				createElement("div", { [attribute]: part, key: part }, createElement(component, props)),
			),
	);
}

/** No parts (the registry loading): one value. */
const NO_PARTS: readonly never[] = [];
