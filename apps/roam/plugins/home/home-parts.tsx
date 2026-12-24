// The other plugins' parts of Home (`HomeParts`) as Home draws them: the tiles after Coding (`useHomeTiles`), one for
// each `tile` part that told one, in plugin order.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useCallback, useLayoutEffect, useMemo, useState } from "react";
import { type HomePart, HomeParts, type HomeTile, type HomeTileProps } from "./contract.web.ts";

/** A tile a part told, under its part's name (its key on the page, `data-app-tile`). */
export type ToldTile = { readonly part: string; readonly tile: HomeTile };

/**
 * The tiles after Coding (`tiles`: in plugin order, those whose part tells none now left out) and the `tile` parts'
 * components telling them (`ways`, drawing nothing), which the caller places in its tree.
 */
export type HomeTiles = { readonly tiles: readonly ToldTile[]; readonly ways: ReactNode };

/** The tiles after Coding for the reader (see `HomeTiles`). */
export function useHomeTiles(): HomeTiles {
	const parts = useRegistry(HomeParts);
	const ways = useMemo(() => tileParts(parts?.values() ?? []), [parts]);
	const [told, setTold] = useState<ReadonlyMap<string, HomeTile>>(NONE_TOLD);
	const tell = useCallback((part: string, tile: HomeTile | null) => {
		setTold((was) => {
			if ((was.get(part) ?? null) === tile) return was;
			const next = new Map(was);
			if (tile === null) next.delete(part);
			else next.set(part, tile);
			return next;
		});
	}, []);
	const tiles = useMemo(
		() =>
			ways.flatMap(({ part }) => {
				const tile = told.get(part);
				return tile === undefined ? [] : [{ part, tile }];
			}),
		[ways, told],
	);
	return {
		tiles,
		ways: ways.map(({ part, component }) => <TileWay component={component} key={part} part={part} tell={tell} />),
	};
}

const NONE_TOLD: ReadonlyMap<string, HomeTile> = new Map();

/** The `tile` parts, in plugin order. */
function tileParts(parts: Iterable<{ readonly value: HomePart }>): readonly HomePart[] {
	const tiles: HomePart[] = [];
	for (const { value } of parts) if (value.slot === "tile") tiles.push(value);
	return tiles;
}

/** What `TileWay` takes: a `tile` part's component, its name, and where it tells its tile. */
type TileWayProps = {
	readonly part: string;
	readonly component: ComponentType<HomeTileProps>;
	readonly tell: (part: string, tile: HomeTile | null) => void;
};

/** One `tile` part's component, its tile told under its name; gone (the part removed), its tile with it. */
function TileWay({ part, component: Way, tell }: TileWayProps) {
	// Stable for the part, so a part's effect that depends on it runs only when its own tile changes.
	const onTile = useCallback((tile: HomeTile | null) => tell(part, tile), [part, tell]);
	useLayoutEffect(() => () => tell(part, null), [part, tell]);
	return <Way onTile={onTile} />;
}
