// The board as a picture for the agent (`view`, a board's mention): its items drawn into RGB pixels on white, each
// through its box and rotation, over a light grid labelled with board coordinates so the agent maps what it sees to
// the numbers its tools take. Lines are anti-aliased capsules, closed shapes filled scanline by scanline, text drawn in
// the stroke font (`stroke-font.ts`). Colours are the palette's light theme. No dependency: `png.ts` encodes the
// result. The page draws the board itself; this is for the agent only.

import { type Item, REACH, type Rect } from "./contract.ts";
import { EM, type Glyph, glyphOf, LINE } from "./stroke-font.ts";

/**
 * A picture: its size in pixels and its pixels, three bytes (red, green, blue) each, row by row from the top; and how
 * many of the items it was given it left out (its work budget spent: `WORK_MAX`).
 */
export type Raster = {
	readonly width: number;
	readonly height: number;
	readonly pixels: Uint8Array;
	readonly left: number;
};

/**
 * How many pixels one picture blends at most: a few hundred milliseconds of work. A board of long zigzag strokes or
 * thousands of filled shapes would otherwise hold the session's worker for minutes; past it the rest of the items are
 * left out, and the picture says how many.
 */
export const WORK_MAX = 40_000_000;

/** Which part of the board a picture shows, and how many pixels a board unit takes. */
export type Frame = { readonly region: Rect; readonly scale: number };

/** The longest side of a board's picture, in pixels: the model's image limits fit it further. */
export const PICTURE_SIDE_MAX = 1600;

/** The most pixels a board unit takes: a small region is enlarged at most this much. */
const SCALE_MAX = 2;

/** The frame showing `region` within `PICTURE_SIDE_MAX` pixels a side. */
export function frameOf(region: Rect): Frame {
	const scale = Math.min(
		SCALE_MAX,
		PICTURE_SIDE_MAX / Math.max(region.w, 1),
		PICTURE_SIDE_MAX / Math.max(region.h, 1),
	);
	return { region, scale };
}

/** What an empty board's picture shows. */
const EMPTY_REGION: Rect = { x: 0, y: 0, w: 800, h: 600 };

/** The part of the board `items` cover, rotated boxes included, with a margin; a default region for none. */
export function regionOf(items: readonly Item[]): Rect {
	if (items.length === 0) return EMPTY_REGION;
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const item of items) {
		for (const [x, y] of corners(item)) {
			left = Math.min(left, x);
			top = Math.min(top, y);
			right = Math.max(right, x);
			bottom = Math.max(bottom, y);
		}
	}
	const margin = Math.max(40, 0.05 * Math.max(right - left, bottom - top));
	// Within the board's reach: a region is a `Rect`, whose coordinates the schema bounds.
	const x = Math.max(-REACH, left - margin);
	const y = Math.max(-REACH, top - margin);
	return { x, y, w: Math.min(REACH, right + margin) - x, h: Math.min(REACH, bottom + margin) - y };
}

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

/** `items` (by `z`) drawn as `frame` shows them, over the grid. */
export function render(items: readonly Item[], frame: Frame): Raster {
	const canvas = new Canvas(
		Math.max(1, Math.round(frame.region.w * frame.scale)),
		Math.max(1, Math.round(frame.region.h * frame.scale)),
	);
	drawGrid(canvas, frame);
	let left = 0;
	for (const item of items) {
		if (canvas.work > WORK_MAX) left++;
		else if (meets(item, frame.region)) drawItem(canvas, item, frame);
	}
	return { width: canvas.width, height: canvas.height, pixels: canvas.pixels, left };
}

/** A colour: red, green, blue, 0 to 255 each. */
type Color = readonly [number, number, number];

/** The palette's colours in the light theme, by name. */
const PALETTE: Readonly<Record<Item["style"]["color"], Color>> = {
	ink: [31, 35, 40],
	gray: [110, 119, 129],
	red: [207, 34, 46],
	orange: [188, 76, 0],
	yellow: [191, 135, 0],
	green: [26, 127, 55],
	blue: [9, 105, 218],
	violet: [130, 80, 223],
};

/** How wide each stroke draws, in board units. */
const STROKE: Readonly<Record<Item["style"]["stroke"], number>> = { thin: 2, medium: 4, thick: 8 };

/** How opaque a tinted fill is. */
const TINT = 0.18;

/** The grid's lines and labels. */
const GRID: Color = [234, 238, 242];
const LABEL: Color = [140, 149, 159];

/** The grid's spacings, in board units: the first at least `GRID_PIXELS_MIN` pixels apart is drawn. */
const GRID_STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000];
const GRID_PIXELS_MIN = 60;

/** How high the grid's labels are, in pixels. */
const LABEL_PIXELS = 11;

/** A point in pixels. */
type Pixel = readonly [number, number];

/** RGB pixels on white, blended into. */
class Canvas {
	readonly width: number;
	readonly height: number;
	readonly pixels: Uint8Array;
	/** How many pixels it blended so far (`WORK_MAX` bounds a picture's). */
	work = 0;

	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
		this.pixels = new Uint8Array(width * height * 3).fill(255);
	}

	/** Blends `color` into pixel (`x`, `y`) at `alpha`. */
	blend(x: number, y: number, color: Color, alpha: number): void {
		this.work++;
		const at = (y * this.width + x) * 3;
		for (let c = 0; c < 3; c++)
			this.pixels[at + c] = Math.round(this.pixels[at + c]! * (1 - alpha) + color[c]! * alpha);
	}

	/**
	 * A segment from `a` to `b`, `radius` pixels either side, round at both ends, anti-aliased. Only the band around
	 * the segment is visited: on each row, the pixels within `radius + 1` of it (a diagonal across the picture costs its
	 * length times its width, not the area of its box).
	 */
	segment(a: Pixel, b: Pixel, radius: number, color: Color, alpha = 1): void {
		const [x0, y0] = a;
		const [x1, y1] = b;
		const reach = radius + 1;
		const top = Math.max(0, Math.floor(Math.min(y0, y1) - reach));
		const bottom = Math.min(this.height - 1, Math.ceil(Math.max(y0, y1) + reach));
		const dx = x1 - x0;
		const dy = y1 - y0;
		const length = dx * dx + dy * dy;
		for (let y = top; y <= bottom; y++) {
			const [from, to] = bandOf(x0, y0, x1, y1, y + 0.5, reach);
			const left = Math.max(0, Math.floor(from));
			const right = Math.min(this.width - 1, Math.ceil(to));
			for (let x = left; x <= right; x++) {
				const px = x + 0.5 - x0;
				const py = y + 0.5 - y0;
				const t = length === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / length));
				const distance = Math.hypot(px - t * dx, py - t * dy);
				const cover = Math.min(1, radius + 0.5 - distance);
				if (cover > 0) this.blend(x, y, color, cover * alpha);
			}
		}
	}

	/** A polyline through `points`. */
	polyline(points: readonly Pixel[], radius: number, color: Color): void {
		if (points.length === 1) this.segment(points[0]!, points[0]!, radius, color);
		for (let i = 1; i < points.length; i++) this.segment(points[i - 1]!, points[i]!, radius, color);
	}

	/** The polygon through `points` filled (even-odd, by pixel centres). */
	fill(points: readonly Pixel[], color: Color, alpha: number): void {
		const top = Math.max(0, Math.floor(Math.min(...points.map(([, y]) => y))));
		const bottom = Math.min(this.height - 1, Math.ceil(Math.max(...points.map(([, y]) => y))));
		for (let y = top; y <= bottom; y++) {
			const centre = y + 0.5;
			const crossings: number[] = [];
			for (let i = 0; i < points.length; i++) {
				const [ax, ay] = points[i]!;
				const [bx, by] = points[(i + 1) % points.length]!;
				if (ay <= centre !== by <= centre) crossings.push(ax + ((centre - ay) / (by - ay)) * (bx - ax));
			}
			crossings.sort((a, b) => a - b);
			for (let i = 0; i + 1 < crossings.length; i += 2) {
				const from = Math.max(0, Math.ceil(crossings[i]! - 0.5));
				const to = Math.min(this.width - 1, Math.floor(crossings[i + 1]! - 0.5));
				for (let x = from; x <= to; x++) this.blend(x, y, color, alpha);
			}
		}
	}
}

/**
 * The span of the row at height `y` that can hold points within `reach` of the segment from (`x0`, `y0`) to
 * (`x1`, `y1`): the row's crossing of the band of that half width around the segment's line, within the segment's own
 * columns widened by `reach`. Every point of the capsule is in it; the distance check decides each pixel.
 */
function bandOf(x0: number, y0: number, x1: number, y1: number, y: number, reach: number): [number, number] {
	const lo = Math.min(x0, x1) - reach;
	const hi = Math.max(x0, x1) + reach;
	const rise = y1 - y0;
	if (Math.abs(rise) < 1e-9) return [lo, hi];
	const x = x0 + ((y - y0) / rise) * (x1 - x0);
	const half = (reach * Math.hypot(x1 - x0, rise)) / Math.abs(rise);
	return [Math.max(lo, x - half), Math.min(hi, x + half)];
}

/** The grid: lines at the first spacing wide enough, each labelled with its coordinate at the top and the left. */
function drawGrid(canvas: Canvas, { region, scale }: Frame): void {
	const step = GRID_STEPS.find((each) => each * scale >= GRID_PIXELS_MIN) ?? GRID_STEPS.at(-1)!;
	for (let x = Math.ceil(region.x / step) * step; x <= region.x + region.w; x += step) {
		const px = (x - region.x) * scale;
		canvas.segment([px, 0], [px, canvas.height], 0.5, GRID);
		drawText(canvas, String(x), [px + 3, 2], LABEL_PIXELS, 0, LABEL);
	}
	for (let y = Math.ceil(region.y / step) * step; y <= region.y + region.h; y += step) {
		const py = (y - region.y) * scale;
		canvas.segment([0, py], [canvas.width, py], 0.5, GRID);
		drawText(canvas, String(y), [3, py + 2], LABEL_PIXELS, 0, LABEL);
	}
}

/** One item as `frame` shows it. */
function drawItem(canvas: Canvas, item: Item, frame: Frame): void {
	const color = PALETTE[item.style.color];
	const radius = Math.max(0.6, (STROKE[item.style.stroke] * frame.scale) / 2);
	const toPixel = placer(item, frame);
	const { body } = item;
	switch (body.kind) {
		case "pencil": {
			const points: Pixel[] = [];
			for (let i = 0; i + 1 < body.points.length; i += 2) points.push(toPixel(body.points[i]!, body.points[i + 1]!));
			canvas.polyline(points, radius, color);
			return;
		}
		case "rect":
		case "ellipse": {
			const outline = body.kind === "rect" ? RECT : ELLIPSE;
			const points = outline.map(([u, v]) => toPixel(u, v));
			if (item.style.fill !== "none") canvas.fill(points, color, item.style.fill === "tint" ? TINT : 1);
			canvas.polyline([...points, points[0]!], radius, color);
			return;
		}
		case "line": {
			const from = toPixel(body.x1, body.y1);
			const to = toPixel(body.x2, body.y2);
			canvas.segment(from, to, radius, color);
			const head = Math.max(8, radius * 5);
			if (body.arrow !== "none") drawArrowhead(canvas, from, to, head, radius, color);
			if (body.arrow === "both") drawArrowhead(canvas, to, from, head, radius, color);
			return;
		}
		case "text": {
			const size = body.size * frame.scale;
			const lines = wrapped(body.text, item.w > 0 ? item.w / body.size : Infinity);
			lines.forEach((line, row) => {
				const [x, y] = toPixel(0, 0);
				drawText(canvas, line, [x, y], size, item.rotation, color, row);
			});
			return;
		}
	}
}

/** A rectangle's corners in units of its box. */
const RECT: readonly (readonly [number, number])[] = [
	[0, 0],
	[1, 0],
	[1, 1],
	[0, 1],
];

/** An ellipse's outline in units of its box: 64 points. */
const ELLIPSE: readonly (readonly [number, number])[] = Array.from({ length: 64 }, (_, i) => {
	const angle = (i / 64) * 2 * Math.PI;
	return [0.5 + 0.5 * Math.cos(angle), 0.5 + 0.5 * Math.sin(angle)] as const;
});

/** An arrowhead at `tip`, pointing away from `from`, `length` pixels long. */
function drawArrowhead(canvas: Canvas, from: Pixel, tip: Pixel, length: number, radius: number, color: Color): void {
	const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
	for (const side of [-1, 1]) {
		const wing = angle + Math.PI - side * (Math.PI / 7);
		canvas.segment(tip, [tip[0] + length * Math.cos(wing), tip[1] + length * Math.sin(wing)], radius, color);
	}
}

/**
 * `text`'s lines: its own line breaks, each wrapped at word breaks once it passes `width` ems (a word longer than a
 * line stays whole on its own).
 */
function wrapped(text: string, width: number): string[] {
	const lines: string[] = [];
	for (const paragraph of text.split("\n")) {
		let line = "";
		for (const word of paragraph.split(" ")) {
			const next = line === "" ? word : `${line} ${word}`;
			if (line !== "" && advanceOf(next) / EM > width) {
				lines.push(line);
				line = word;
			} else line = next;
		}
		lines.push(line);
	}
	return lines;
}

/** How wide `text` draws, in font units. */
function advanceOf(text: string): number {
	let width = 0;
	for (const char of text) width += glyphOf(char).advance;
	return width;
}

/**
 * `text` drawn with its line's top left at `origin` (pixels), `size` pixels to the em, rotated by `rotation` about
 * `origin`, `row` lines down.
 */
function drawText(
	canvas: Canvas,
	text: string,
	origin: Pixel,
	size: number,
	rotation: number,
	color: Color,
	row = 0,
): void {
	const unit = size / EM;
	const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
	const radius = Math.max(0.5, size / 22);
	let pen = 0;
	for (const char of text) {
		const glyph: Glyph = glyphOf(char);
		for (const stroke of glyph.strokes) {
			const points = stroke.map(([gx, gy]): Pixel => {
				const x = (pen + gx) * unit;
				const y = (row * LINE + gy) * unit;
				return [origin[0] + x * cos - y * sin, origin[1] + x * sin + y * cos];
			});
			canvas.polyline(points, radius, color);
		}
		pen += glyph.advance;
	}
}

/** Where a point of `item`'s box (`u`, `v` in units of the box) lands in pixels, its rotation applied. */
function placer(item: Item, { region, scale }: Frame): (u: number, v: number) => Pixel {
	const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
	const [cos, sin] = [Math.cos(item.rotation), Math.sin(item.rotation)];
	return (u, v) => {
		const dx = item.x + u * item.w - cx;
		const dy = item.y + v * item.h - cy;
		return [(cx + dx * cos - dy * sin - region.x) * scale, (cy + dx * sin + dy * cos - region.y) * scale];
	};
}

/** `item`'s box's corners on the board, its rotation applied. */
function corners(item: Item): (readonly [number, number])[] {
	const [cx, cy] = [item.x + item.w / 2, item.y + item.h / 2];
	const [cos, sin] = [Math.cos(item.rotation), Math.sin(item.rotation)];
	return RECT.map(([u, v]) => {
		const dx = (u - 0.5) * item.w;
		const dy = (v - 0.5) * item.h;
		return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos] as const;
	});
}
