// Where an item is on the board, its rotation applied: its box's corners and bounds, a point of its box on the board
// and back, whether it meets a region, and whether a point touches it (the server's region reads, the page's eraser
// and text tool; `raster.ts` corners). Plain functions: every facet that places items imports them.

import type { Item, Rect } from "./contract.ts";

/** Where an item is: its box, rotated by `rotation` radians about its centre. */
export type Placed = Pick<Item, "x" | "y" | "w" | "h" | "rotation">;

/** A point on the board. */
export type BoardPoint = readonly [number, number];

/** A box's corners in units of it. */
const UNIT_SQUARE: readonly (readonly [number, number])[] = [
	[0, 0],
	[1, 0],
	[1, 1],
	[0, 1],
];

/** Whether `item`'s rotated box meets `region`. */
export function meets(item: Placed, region: Rect): boolean {
	const bounds = boundsOf([item]);
	return (
		bounds.x + bounds.w >= region.x &&
		bounds.x <= region.x + region.w &&
		bounds.y + bounds.h >= region.y &&
		bounds.y <= region.y + region.h
	);
}

/** `item`'s box's corners on the board, its rotation applied. */
export function corners(item: Placed): BoardPoint[] {
	const toBoard = placer(item);
	return UNIT_SQUARE.map(([u, v]) => toBoard(u, v));
}

/** The unrotated rectangle around `items`' rotated boxes (a zero-sized one at the origin for none). */
export function boundsOf(items: readonly Placed[]): Rect {
	if (items.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const item of items) {
		for (const [x, y] of corners(item)) {
			left = Math.min(left, x);
			top = Math.min(top, y);
			right = Math.max(right, x);
			bottom = Math.max(bottom, y);
		}
	}
	return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Where a point of `item`'s box (`u`, `v` in units of the box) lands on the board, its rotation applied. */
export function placer(item: Placed): (u: number, v: number) => BoardPoint {
	const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
	const [cos, sin] = [Math.cos(item.rotation), Math.sin(item.rotation)];
	return (u, v) => {
		const dx = item.x + u * item.w - cx;
		const dy = item.y + v * item.h - cy;
		return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
	};
}

/** Board point `point` in `item`'s unrotated frame: board units from its box's top left, its rotation undone. */
export function unrotated(item: Placed, [px, py]: BoardPoint): BoardPoint {
	const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
	const [cos, sin] = [Math.cos(-item.rotation), Math.sin(-item.rotation)];
	const [dx, dy] = [px - cx, py - cy];
	return [cx + dx * cos - dy * sin - item.x, cy + dx * sin + dy * cos - item.y];
}

/**
 * Whether board point `point` touches `item` within `tolerance` board units: a stroke or a line near its path, a filled
 * shape anywhere inside, an outlined one near its outline, a text anywhere in its box.
 */
export function touches(item: Item, point: BoardPoint, tolerance: number): boolean {
	const { body } = item;
	switch (body.kind) {
		case "pencil": {
			const toBoard = placer(item);
			let previous: BoardPoint | undefined;
			for (let i = 0; i + 1 < body.points.length; i += 2) {
				const next = toBoard(body.points[i]!, body.points[i + 1]!);
				if (distanceToSegment(point, previous ?? next, next) <= tolerance) return true;
				previous = next;
			}
			return false;
		}
		case "line": {
			const toBoard = placer(item);
			return distanceToSegment(point, toBoard(body.x1, body.y1), toBoard(body.x2, body.y2)) <= tolerance;
		}
		case "rect": {
			const [x, y] = unrotated(item, point);
			const within = x >= -tolerance && x <= item.w + tolerance && y >= -tolerance && y <= item.h + tolerance;
			if (!within) return false;
			if (item.style.fill !== "none") return true;
			return Math.min(Math.abs(x), Math.abs(item.w - x), Math.abs(y), Math.abs(item.h - y)) <= tolerance;
		}
		case "ellipse": {
			const [x, y] = unrotated(item, point);
			// Outside the box grown by `tolerance`, never: the radial slack below is the smaller radius's, which reaches
			// far past a long thin ellipse's ends.
			if (x < -tolerance || x > item.w + tolerance || y < -tolerance || y > item.h + tolerance) return false;
			const [rx, ry] = [Math.max(item.w / 2, 1e-9), Math.max(item.h / 2, 1e-9)];
			// How far out along its own radius the point is: 1 on the outline.
			const radial = Math.hypot((x - rx) / rx, (y - ry) / ry);
			const slack = tolerance / Math.min(rx, ry);
			return item.style.fill !== "none" ? radial <= 1 + slack : Math.abs(radial - 1) <= slack;
		}
		case "text": {
			const [x, y] = unrotated(item, point);
			return x >= -tolerance && x <= item.w + tolerance && y >= -tolerance && y <= item.h + tolerance;
		}
	}
}

/** How far point `p` is from the segment from `a` to `b`. */
function distanceToSegment([px, py]: BoardPoint, [ax, ay]: BoardPoint, [bx, by]: BoardPoint): number {
	const [dx, dy] = [bx - ax, by - ay];
	const length = dx * dx + dy * dy;
	const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
	return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
