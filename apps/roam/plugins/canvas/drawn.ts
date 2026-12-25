// What the agents' tools say and take of items (`worker.ts`): an item as the agent draws it, in board coordinates
// (`DrawItem`), made into the kind's `NewItem` (a box, and positions in units of it); and an item as the agent reads
// it, compact (`shownOf`: a stroke's points counted, not listed). The agent thinks in board coordinates; the board
// stores a stroke and a line relative to their box, so a resize scales them.

import { arr, Caller, lit, num, obj, oneOf, opt, type Static, str, union, uuidv7 } from "@earendil-works/pi-roam/v1";
import {
	Arrowheads,
	Coordinate,
	Extent,
	Fill,
	type Item,
	type ItemBody,
	ItemId,
	type NewItem,
	Palette,
	Rotation,
	STROKE_POINTS_MAX,
	StrokeWidth,
	TEXT_MAX,
} from "./contract.ts";
import { EM, glyphOf, LINE } from "./stroke-font.ts";

/** An item's look as the agent gives it: each field optional (ink, medium, no fill). */
const LOOK = { color: opt(Palette), stroke: opt(StrokeWidth), fill: opt(Fill) };

/** A closed shape's box as the agent gives it. */
const SHAPE_BOX = { x: Coordinate, y: Coordinate, w: Extent, h: Extent, rotation: opt(Rotation), ...LOOK };

/**
 * An item as the agent draws it, in board coordinates (x right, y down):
 * - `rect`, `ellipse`: the shape filling the box `x`, `y`, `w`, `h`;
 * - `line`: from (`x1`, `y1`) to (`x2`, `y2`), with `arrow`'s arrowheads (none by default);
 * - `pencil`: a freehand stroke through `points` (`[x0, y0, x1, y1, …]`);
 * - `text`: `text` with its top left at `x`, `y`, `size` units high (24 by default), wrapped at `width` when given.
 */
export const DrawItem = union([
	obj({ kind: oneOf("rect", "ellipse"), ...SHAPE_BOX }),
	obj({
		kind: lit("line"),
		x1: Coordinate,
		y1: Coordinate,
		x2: Coordinate,
		y2: Coordinate,
		arrow: opt(Arrowheads),
		...LOOK,
	}),
	obj({ kind: lit("pencil"), points: arr(Coordinate, { min: 4, max: 2 * STROKE_POINTS_MAX }), ...LOOK }),
	obj({
		kind: lit("text"),
		x: Coordinate,
		y: Coordinate,
		text: str({ min: 1, max: TEXT_MAX }),
		size: opt(num({ min: 4, max: 400 })),
		width: opt(Extent),
		rotation: opt(Rotation),
		...LOOK,
	}),
]);

/** An item as the agent draws it (see `DrawItem`). */
export type DrawItem = Static<typeof DrawItem>;

/** A text's height when the agent gives none, in board units. */
const TEXT_SIZE = 24;

/** `drawn` as the kind's new item, with an id of its own. */
export function newItemOf(drawn: DrawItem): NewItem {
	const style = { color: drawn.color ?? "ink", stroke: drawn.stroke ?? "medium", fill: drawn.fill ?? "none" } as const;
	// Minted here, its one cast: an item's id is its maker's (`ItemId`).
	const id = uuidv7() as ItemId;
	switch (drawn.kind) {
		case "rect":
		case "ellipse": {
			const { x, y, w, h } = drawn;
			return { id, x, y, w, h, rotation: drawn.rotation ?? 0, style, body: { kind: drawn.kind } };
		}
		case "line": {
			const box = boxOf([drawn.x1, drawn.y1, drawn.x2, drawn.y2]);
			const [x1, y1, x2, y2] = inBox(box, [drawn.x1, drawn.y1, drawn.x2, drawn.y2]);
			return {
				id,
				...box,
				rotation: 0,
				style,
				body: { kind: "line", x1, y1, x2, y2, arrow: drawn.arrow ?? "none" },
			};
		}
		case "pencil": {
			const box = boxOf(drawn.points);
			return { id, ...box, rotation: 0, style, body: { kind: "pencil", points: inBox(box, drawn.points) } };
		}
		case "text": {
			const size = drawn.size ?? TEXT_SIZE;
			const w = drawn.width ?? widthOf(drawn.text, size);
			const lines = drawn.width === undefined ? drawn.text.split("\n").length : linesAt(drawn.text, size, w);
			const h = (lines * LINE * size) / EM;
			const body: ItemBody = { kind: "text", text: drawn.text, size };
			return { id, x: drawn.x, y: drawn.y, w, h, rotation: drawn.rotation ?? 0, style, body };
		}
	}
}

/** An item as the agent reads it: its box, look and author, a text's words, a line's arrowheads, a stroke's size. */
export const ShownItem = titled(
	obj({
		id: ItemId,
		kind: oneOf("pencil", "rect", "ellipse", "line", "text"),
		x: num(),
		y: num(),
		w: num(),
		h: num(),
		rotation: num(),
		color: Palette,
		stroke: StrokeWidth,
		fill: Fill,
		by: Caller,
		text: opt(str()),
		size: opt(num()),
		arrow: opt(Arrowheads),
		points: opt(num()),
	}),
	"BoardItem",
);

/** `schema` with a name for code mode's types: `api()` writes it once, not in every answer that lists items. */
function titled<S extends object>(schema: S, title: string): S {
	return { ...schema, title };
}

/** An item as the agent reads it (see `ShownItem`). */
export type ShownItem = Static<typeof ShownItem>;

/** `item` as the agent reads it (see `ShownItem`): numbers rounded to a tenth of a unit. */
export function shownOf(item: Item): ShownItem {
	const { id, x, y, w, h, rotation, style, author, body } = item;
	const shown = {
		id,
		kind: body.kind,
		x: tenth(x),
		y: tenth(y),
		w: tenth(w),
		h: tenth(h),
		rotation: Math.round(rotation * 1000) / 1000,
		...style,
		by: author,
	};
	switch (body.kind) {
		case "text":
			return { ...shown, text: body.text, size: body.size };
		case "line":
			return { ...shown, arrow: body.arrow };
		case "pencil":
			return { ...shown, points: body.points.length / 2 };
		default:
			return shown;
	}
}

/** `value` rounded to a tenth. */
function tenth(value: number): number {
	return Math.round(value * 10) / 10;
}

/** The box around board coordinates `points` (`[x0, y0, …]`). */
function boxOf(points: readonly number[]): { x: number; y: number; w: number; h: number } {
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (let i = 0; i + 1 < points.length; i += 2) {
		left = Math.min(left, points[i]!);
		right = Math.max(right, points[i]!);
		top = Math.min(top, points[i + 1]!);
		bottom = Math.max(bottom, points[i + 1]!);
	}
	return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Board coordinates `points` in units of `box`, to four decimals (0 along a side the box has no length on). */
function inBox(box: { x: number; y: number; w: number; h: number }, points: readonly number[]): number[] {
	return points.map((value, i) => {
		const [start, length] = i % 2 === 0 ? [box.x, box.w] : [box.y, box.h];
		return length === 0 ? 0 : Math.round(((value - start) / length) * 10_000) / 10_000;
	});
}

/** How wide `text`'s longest line draws at `size`, in board units. */
function widthOf(text: string, size: number): number {
	let widest = 0;
	for (const line of text.split("\n")) {
		let advance = 0;
		for (const char of line) advance += glyphOf(char).advance;
		widest = Math.max(widest, advance);
	}
	return Math.max(1, (widest * size) / EM);
}

/** How many lines `text` wraps into at `size` within `width` board units. */
function linesAt(text: string, size: number, width: number): number {
	let lines = 0;
	for (const paragraph of text.split("\n")) {
		let line = 0;
		lines++;
		for (const word of paragraph.split(" ")) {
			let advance = 0;
			for (const char of ` ${word}`) advance += glyphOf(char).advance;
			if (line > 0 && ((line + advance) * size) / EM > width) {
				lines++;
				line = advance;
			} else line += advance;
		}
	}
	return lines;
}
