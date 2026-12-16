// Where an item is on the board, its rotation applied (`raster.ts`, the server's region reads): its box's corners, and
// whether it meets a region. Plain functions: every facet that places items imports them.

import type { Item, Rect } from "./contract.ts";

/** A box's corners in units of it. */
const UNIT_SQUARE: readonly (readonly [number, number])[] = [
	[0, 0],
	[1, 0],
	[1, 1],
	[0, 1],
];

/** Whether `item`'s rotated box meets `region`. */
export function meets(item: Item, region: Rect): boolean {
	const points = corners(item);
	return (
		Math.max(...points.map(([x]) => x)) >= region.x &&
		Math.min(...points.map(([x]) => x)) <= region.x + region.w &&
		Math.max(...points.map(([, y]) => y)) >= region.y &&
		Math.min(...points.map(([, y]) => y)) <= region.y + region.h
	);
}

/** `item`'s box's corners on the board, its rotation applied. */
export function corners(item: Item): (readonly [number, number])[] {
	const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
	const [cos, sin] = [Math.cos(item.rotation), Math.sin(item.rotation)];
	return UNIT_SQUARE.map(([u, v]) => {
		const dx = (u - 0.5) * item.w;
		const dy = (v - 0.5) * item.h;
		return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos] as const;
	});
}
