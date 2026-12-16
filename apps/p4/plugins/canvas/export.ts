// A board as a PNG on the page (`board-view.tsx`'s menu): its items drawn into a standalone SVG in the reader's theme
// colours, painted into a canvas at 2× and encoded by the browser, at most `EXPORT_SIDE_MAX` pixels on
// its longest side (a board's coordinates reach ±1,000,000: past a browser canvas's limits the tab crashes or the image
// comes out blank), scaled down past it and said so. Text is drawn as SVG text (a picture with HTML in it can't be
// read back from a canvas): its own line breaks kept, wrapped at its box's width by an estimate of the font's width.

import type { Item, Rect } from "./contract.ts";
import { boundsOf } from "./geometry.ts";
import { STROKE_WIDTH } from "./items-svg.tsx";

/** The longest side of an exported picture, in pixels. */
export const EXPORT_SIDE_MAX = 8192;

/** How many pixels a board unit takes in an export, before the side's bound. */
const EXPORT_SCALE = 2;

/** An exported picture: its PNG, and whether it was scaled down to fit `EXPORT_SIDE_MAX`. */
export type Exported = { readonly png: Blob; readonly reduced: boolean };

/**
 * `items` as a PNG of the region they cover, a margin around it, coloured as `board` (the board view's element, whose
 * CSS variables hold the palette in the reader's theme) shows them.
 */
export async function exported(items: readonly Item[], board: Element): Promise<Exported> {
	const bounds = boundsOf(items);
	const margin = Math.max(16, 0.04 * Math.max(bounds.w, bounds.h));
	const region: Rect = {
		x: bounds.x - margin,
		y: bounds.y - margin,
		w: bounds.w + 2 * margin,
		h: bounds.h + 2 * margin,
	};
	const wanted = EXPORT_SCALE * Math.max(region.w, region.h);
	const scale = Math.min(EXPORT_SCALE, EXPORT_SIDE_MAX / Math.max(1, Math.max(region.w, region.h)));
	const [width, height] = [Math.max(1, Math.round(region.w * scale)), Math.max(1, Math.round(region.h * scale))];
	const svg = svgOf(items, region, width, height, paletteOf(board));
	const image = await loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("canvas: no 2D context");
	context.fillStyle = getComputedStyle(board).backgroundColor || "#ffffff";
	context.fillRect(0, 0, width, height);
	context.drawImage(image, 0, 0, width, height);
	const png = await new Promise<Blob>((resolve, reject) =>
		canvas.toBlob((blob) => (blob === null ? reject(new Error("canvas: no PNG")) : resolve(blob)), "image/png"),
	);
	return { png, reduced: wanted > EXPORT_SIDE_MAX };
}

/** The palette's colours as `board` resolves them now, by name. */
function paletteOf(board: Element): (name: Item["style"]["color"]) => string {
	const style = getComputedStyle(board);
	return (name) => style.getPropertyValue(`--canvas-${name}`).trim() || "#1f2328";
}

/** `items` as a standalone SVG showing `region` at `width` by `height` pixels. */
function svgOf(
	items: readonly Item[],
	region: Rect,
	width: number,
	height: number,
	color: (name: Item["style"]["color"]) => string,
): string {
	const body = items.map((item) => itemSvg(item, color(item.style.color))).join("");
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
		`viewBox="${region.x} ${region.y} ${region.w} ${region.h}">${body}</svg>`
	);
}

/** One item as standalone SVG markup, in `color`. */
function itemSvg(item: Item, color: string): string {
	const { x, y, w, h, rotation, style, body } = item;
	const width = STROKE_WIDTH[style.stroke];
	const fill = style.fill === "none" ? "none" : color;
	const opacity = style.fill === "tint" ? 0.18 : 1;
	const turn = rotation === 0 ? "" : ` transform="rotate(${(rotation * 180) / Math.PI} ${x + w / 2} ${y + h / 2})"`;
	const lines = `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;
	switch (body.kind) {
		case "pencil": {
			const points: string[] = [];
			for (let i = 0; i + 1 < body.points.length; i += 2) {
				points.push(`${x + body.points[i]! * w},${y + body.points[i + 1]! * h}`);
			}
			return `<polyline${turn} fill="none" ${lines} points="${points.join(" ")}"/>`;
		}
		case "rect":
			return `<rect${turn} x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" fill-opacity="${opacity}" ${lines}/>`;
		case "ellipse":
			return `<ellipse${turn} cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" fill-opacity="${opacity}" ${lines}/>`;
		case "line": {
			const [x1, y1, x2, y2] = [x + body.x1 * w, y + body.y1 * h, x + body.x2 * w, y + body.y2 * h];
			const head = Math.max(10, width * 4);
			const heads = [
				body.arrow === "none" ? "" : `<path fill="none" ${lines} d="${arrowhead(x1, y1, x2, y2, head)}"/>`,
				body.arrow === "both" ? `<path fill="none" ${lines} d="${arrowhead(x2, y2, x1, y1, head)}"/>` : "",
			].join("");
			return `<g${turn}><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${lines}/>${heads}</g>`;
		}
		case "text": {
			const rows = wrapped(body.text, w, body.size);
			const spans = rows
				.map((row, i) => `<tspan x="${x}" dy="${i === 0 ? body.size : body.size * 1.25}">${escaped(row)}</tspan>`)
				.join("");
			return `<text${turn} x="${x}" y="${y}" fill="${color}" font-family="system-ui, sans-serif" font-size="${body.size}">${spans}</text>`;
		}
	}
}

/** `text`'s lines at `size` within `width` board units: its own breaks, then words past an estimate of the width. */
function wrapped(text: string, width: number, size: number): string[] {
	// About how wide a character of the page's sans-serif font is, in ems.
	const perChar = 0.55 * size;
	const rows: string[] = [];
	for (const paragraph of text.split("\n")) {
		let row = "";
		for (const word of paragraph.split(" ")) {
			const next = row === "" ? word : `${row} ${word}`;
			if (row !== "" && next.length * perChar > width) {
				rows.push(row);
				row = word;
			} else row = next;
		}
		rows.push(row);
	}
	return rows;
}

/** An arrowhead's two wings at (`x2`, `y2`), pointing away from (`x1`, `y1`), `length` units long. */
function arrowhead(x1: number, y1: number, x2: number, y2: number, length: number): string {
	const angle = Math.atan2(y2 - y1, x2 - x1);
	const wing = (side: number) => {
		const a = angle + Math.PI - side * (Math.PI / 7);
		return `${x2 + length * Math.cos(a)} ${y2 + length * Math.sin(a)}`;
	};
	return `M${wing(-1)} L${x2} ${y2} L${wing(1)}`;
}

/** `text` safe inside SVG markup. */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** An image loaded from `src`. */
function loaded(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error("canvas: the picture could not be drawn"));
		image.src = src;
	});
}
