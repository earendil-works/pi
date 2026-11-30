// Tick images (D149): each version's ticks mapped to the ticks of a later version they became. A version records the
// step from the version before it (`VersionData.tickStep`); what an older version's ticks are at the current version
// is composed from those steps on first use and kept with the history, so a long history costs nothing until a stored
// grant row or an older consumer asks for its version.

import type { ContractData, TickData } from "./contract.ts";

/**
 * Each tick of one version mapped to the ticks of a later one it became: itself (unchanged, changed), its new name, a
 * split's targets, or none (removed).
 */
export type TickImages = ReadonlyMap<string, readonly string[]>;

/**
 * The images of the version at `index` of `data`'s history at its current version; `undefined` outside the history (an
 * index it has no version at). Composed on first use from the nearest newer version already composed (the current
 * version's ticks map to themselves), each version's kept for the history's life; a version whose step changed no
 * tick (`tickStep` undefined) shares the next version's map.
 */
export function imagesAt(data: ContractData, index: number): TickImages | undefined {
	const { versions } = data;
	if (versions[index] === undefined) return undefined;
	let cache = composed.get(data);
	if (cache === undefined) {
		cache = [];
		composed.set(data, cache);
	}
	const known = cache[index];
	if (known !== undefined) return known;
	let at = index + 1;
	while (at < versions.length && cache[at] === undefined) at++;
	let images: TickImages;
	if (at < versions.length) images = cache[at]!;
	else {
		at = versions.length - 1;
		images = sameTicks(versions[at]!.ticks);
		cache[at] = images;
	}
	for (at--; at >= index; at--) {
		const step = versions[at + 1]!.tickStep;
		if (step !== undefined) images = composeImages(step, images);
		cache[at] = images;
	}
	return images;
}

/** Each history's composed images by version index, made as they are asked for: gone with the history. */
const composed = new WeakMap<ContractData, TickImages[]>();

/** Each of `ticks` mapped to itself: a version's images of its own ticks. */
export function sameTicks(ticks: readonly TickData[]): TickImages {
	return new Map(ticks.map(({ name }) => [name, [name]]));
}

/**
 * `earlier` (an older version's ticks mapped to the next version's) carried through `later` (the next version's ticks
 * mapped to a later one's): the older version's ticks mapped to the later version's, as a new map.
 */
export function composeImages(earlier: TickImages, later: TickImages): TickImages {
	const images = new Map<string, readonly string[]>();
	for (const [tick, next] of earlier) {
		images.set(
			tick,
			next.flatMap((name) => later.get(name) ?? []),
		);
	}
	return images;
}
