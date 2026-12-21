// The other plugins' parts of Home (`HomeParts`) as Home draws them: the tile beside Coding (`useHomeTile`), the first
// `tile` part's, once it told one.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useMemo, useState } from "react";
import { type HomePart, HomeParts, type HomeTile, type HomeTileProps } from "./contract.web.ts";

/**
 * The tile beside Coding (`tile`: none while no part tells one) and the `tile` part's component telling it (`way`,
 * drawing nothing), which the caller places in its tree.
 */
export type HomeTileWay = { readonly tile: HomeTile | undefined; readonly way: ReactNode };

/** The tile beside Coding for the reader (see `HomeTileWay`). */
export function useHomeTile(): HomeTileWay {
	const parts = useRegistry(HomeParts);
	const Way = useMemo(() => firstWay(parts?.values() ?? []), [parts]);
	const [told, setTold] = useState<HomeTile | null>(null);
	if (Way === undefined) return NO_TILE;
	return { tile: told ?? undefined, way: <Way onTile={setTold} /> };
}

const NO_TILE: HomeTileWay = { tile: undefined, way: null };

/** The first `tile` part's component, in plugin order. */
function firstWay(parts: Iterable<{ readonly value: HomePart }>): ComponentType<HomeTileProps> | undefined {
	for (const { value } of parts) if (value.slot === "tile") return value.component;
	return undefined;
}
