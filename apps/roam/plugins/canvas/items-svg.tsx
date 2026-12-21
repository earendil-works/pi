// A board's items as SVG on the page: each item one memoized element (`ItemSvg`), redrawn only when its row object
// changes, placed through its box and rotation; a pencil stroke smoothed at render through its points' midpoints (the
// stored points untouched); colours from the palette's names, per theme, through the board's CSS variables; text wraps
// at its box's width in the page's own font.

import { memo } from "react";
import styles from "./board.module.css";
import type { Item, ItemStyle, NewItem } from "./contract.ts";

/** How wide each stroke draws, in board units (as the agent's picture draws them). */
export const STROKE_WIDTH: Readonly<Record<ItemStyle["stroke"], number>> = { thin: 2, medium: 4, thick: 8 };

/** An item as the page draws it: on the board, or being drawn (no `z`, no author yet). */
type Drawn = Pick<Item, "id" | "x" | "y" | "w" | "h" | "rotation" | "style" | "body"> | NewItem;

/** One item as SVG: `faded` while an eraser passes over it. */
export const ItemSvg = memo(function ItemSvg({ item, faded }: { readonly item: Drawn; readonly faded?: boolean }) {
	const { x, y, w, h, rotation, style, body } = item;
	const stroke = `var(--canvas-${style.color})`;
	const width = STROKE_WIDTH[style.stroke];
	const fill = style.fill === "none" ? "none" : stroke;
	const fillOpacity = style.fill === "tint" ? 0.18 : 1;
	const degrees = (rotation * 180) / Math.PI;
	const transform = rotation === 0 ? undefined : `rotate(${degrees} ${x + w / 2} ${y + h / 2})`;
	const common = { "data-item": item.id, opacity: faded === true ? 0.3 : 1, transform };
	switch (body.kind) {
		case "pencil":
			return (
				<path
					{...common}
					d={smoothPath(body.points, item)}
					fill="none"
					stroke={stroke}
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={width}
				/>
			);
		case "rect":
			return (
				<rect
					{...common}
					fill={fill}
					fillOpacity={fillOpacity}
					height={h}
					stroke={stroke}
					strokeLinejoin="round"
					strokeWidth={width}
					width={w}
					x={x}
					y={y}
				/>
			);
		case "ellipse":
			return (
				<ellipse
					{...common}
					cx={x + w / 2}
					cy={y + h / 2}
					fill={fill}
					fillOpacity={fillOpacity}
					rx={w / 2}
					ry={h / 2}
					stroke={stroke}
					strokeWidth={width}
				/>
			);
		case "line": {
			const [x1, y1, x2, y2] = [x + body.x1 * w, y + body.y1 * h, x + body.x2 * w, y + body.y2 * h];
			const head = Math.max(10, width * 4);
			return (
				<g {...common} fill="none" stroke={stroke} strokeLinecap="round" strokeWidth={width}>
					<line x1={x1} x2={x2} y1={y1} y2={y2} />
					{body.arrow === "none" ? null : <path d={arrowhead(x1, y1, x2, y2, head)} />}
					{body.arrow === "both" ? <path d={arrowhead(x2, y2, x1, y1, head)} /> : null}
				</g>
			);
		}
		case "text":
			// Room past the box: the page's font runs wider than the stroke font a box is measured in (`drawn.ts`), and a
			// word cut onto a line of its own reads worse than a text a little past its box. Never cut at the bottom: a
			// text's lines are all drawn (`overflow: visible`), however many it has grown to since its box was measured.
			return (
				<foreignObject
					{...common}
					height={Math.max(h, body.size * 1.4)}
					overflow="visible"
					width={Math.max(w, 1) * 1.3 + body.size}
					x={x}
					y={y}
				>
					<div className={styles.text} style={{ color: stroke, fontSize: body.size, lineHeight: 1.25 }}>
						{body.text}
					</div>
				</foreignObject>
			);
	}
});

/**
 * A stroke's path through `points` (`[u0, v0, …]` in units of the box), smoothed: quadratic curves through the
 * midpoints of its segments, so a stroke drawn with a mouse reads as a pen's.
 */
function smoothPath(points: readonly number[], box: Pick<Item, "x" | "y" | "w" | "h">): string {
	const at = (i: number): [number, number] => [box.x + points[i]! * box.w, box.y + points[i + 1]! * box.h];
	const count = points.length / 2;
	const [x0, y0] = at(0);
	if (count === 1) return `M${x0} ${y0} L${x0} ${y0}`;
	if (count === 2) {
		const [x1, y1] = at(2);
		return `M${x0} ${y0} L${x1} ${y1}`;
	}
	let path = `M${x0} ${y0}`;
	for (let i = 1; i < count - 1; i++) {
		const [cx, cy] = at(2 * i);
		const [nx, ny] = at(2 * (i + 1));
		path += ` Q${cx} ${cy} ${(cx + nx) / 2} ${(cy + ny) / 2}`;
	}
	const [lx, ly] = at(2 * (count - 1));
	return `${path} L${lx} ${ly}`;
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
