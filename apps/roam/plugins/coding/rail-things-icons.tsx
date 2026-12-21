// The rail's things switch's icons (target §20, "The rail"): Material's layers drawn with one, two or three layers, one
// more for each step of what the rail shows (none, content, all). Drawn as Elanor's icons are: 20 px, the text's
// colour, hidden from assistive technology (the button's label names it).

import type { ComponentType } from "react";
import type { RailThings } from "./rail-model.ts";

/** The things switch's icon for each state. */
export const THINGS_ICONS: Readonly<Record<RailThings, ComponentType>> = {
	none: layers("M480 -216L144 -480L480 -744L816 -480ZM480 -308L698.9 -480L480 -652L261.1 -480Z"),
	content: layers(
		"M480 -312L144 -576L480 -840L816 -576ZM480 -404L698.9 -576L480 -748L261.1 -576ZM480 -120L144 -384L202 -430L480 -211.6L758 -430L816 -384Z",
	),
	all: layers(
		"M480 -394L180 -630L480 -866L780 -630ZM480 -486L663.1 -630L480 -774L296.9 -630ZM480 -244L180 -480L238 -526L480 -335.6L722 -526L780 -480ZM480 -94L180 -330L238 -376L480 -185.6L722 -376L780 -330Z",
	),
};

/** An icon of `path`, on Material's 960 grid. */
function layers(path: string): ComponentType {
	return function LayersIcon() {
		return (
			<svg aria-hidden="true" fill="currentColor" focusable="false" height={20} viewBox="0 -960 960 960" width={20}>
				<path d={path} />
			</svg>
		);
	};
}
