// The other plugins' parts of Home (`HomeParts`) as Home draws them: the chips under the returning Home's welcome
// (`useWelcomeParts`), and where Craft an app's next tap goes (`useCraftWay`): Craft an app itself (`CRAFT_PATH`) unless
// the first `craft` part says a path for now.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, useMemo, useState } from "react";
import { type CraftWayProps, type HomePart, HomeParts } from "./contract.web.ts";
import { CRAFT_PATH } from "./destinations.ts";

/** A `welcome` part of `HomeParts`. */
export type WelcomePart = Extract<HomePart, { readonly slot: "welcome" }>;

/** The `welcome` parts, in plugin order. */
export function useWelcomeParts(): readonly WelcomePart[] {
	const parts = useRegistry(HomeParts);
	return useMemo(() => {
		const found: WelcomePart[] = [];
		for (const { value } of parts?.values() ?? []) if (value.slot === "welcome") found.push(value);
		return found;
	}, [parts]);
}

/**
 * Where Craft an app's next tap goes (`path`), and the `craft` part telling it (`way`, drawing nothing), which the
 * caller places in its tree. Craft an app itself while no part says otherwise (none, or not told yet).
 */
export type CraftWay = { readonly path: string; readonly way: ReactNode };

/** Where Craft an app's next tap goes for the reader (see `CraftWay`). */
export function useCraftWay(): CraftWay {
	const parts = useRegistry(HomeParts);
	const Way = useMemo(() => firstWay(parts?.values() ?? []), [parts]);
	const [told, setTold] = useState<string | null>(null);
	if (Way === undefined) return NO_WAY;
	return { path: told ?? CRAFT_PATH, way: <Way onPath={setTold} /> };
}

const NO_WAY: CraftWay = { path: CRAFT_PATH, way: null };

/** The first `craft` part's way, in plugin order. */
function firstWay(parts: Iterable<{ readonly value: HomePart }>): ComponentType<CraftWayProps> | undefined {
	for (const { value } of parts) if (value.slot === "craft") return value.way;
	return undefined;
}
