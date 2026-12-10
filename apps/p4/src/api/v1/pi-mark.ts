// The Pi mark (`/v1/web`): p2's favicon (`apps/p2/public/icons/favicon.svg`), the pixel π in the brand colours, drawn
// inline (four cells square, crisp at any size); the chrome's app switcher (Home) and the coding app's start. Written
// with `createElement`: `/v1/web` loads as plain modules (Node strips types but runs no JSX).

import { createElement } from "react";

/** The mark's cells: fill, width, height, x, y. */
const CELLS = [
	["rgb(228 138 122)", 3, 1, 0, 0],
	["rgb(228 138 122)", 1, 1, 2, 1],
	["rgb(79 142 179)", 1, 3, 0, 1],
	["rgb(79 142 179)", 1, 1, 1, 2],
	["rgb(234 182 93)", 1, 2, 3, 2],
] as const;

/** The Pi mark at `size` px; decorative (its control names it). */
export function PiMark({ size }: { readonly size: number }) {
	return createElement(
		"svg",
		{
			"aria-hidden": "true",
			height: size,
			shapeRendering: "crispEdges",
			viewBox: "0 0 4 4",
			width: size,
			xmlns: "http://www.w3.org/2000/svg",
		},
		// Children as arguments, not a list: they need no keys.
		...CELLS.map(([fill, width, height, x, y]) => createElement("rect", { fill, height, width, x, y })),
	);
}
