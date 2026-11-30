// Where a tab being dragged would land, from the point under the pointer: among the tabs of a group (between two of
// them), into a group (on its content), or beside a group (near an edge of its content). The elements carry what
// is needed as data attributes, so this works from the DOM as it is drawn.

import type { ViewGridSide } from "./layout.ts";

/** A place under the pointer. `bar` is where the line between two tabs goes, from the tab strip's start (px). */
export type DropTarget =
	| { readonly kind: "tabs"; readonly group: string; readonly index: number; readonly bar: number }
	| { readonly kind: "group"; readonly group: string; readonly side: ViewGridSide | undefined };

/** A drop within this distance (px) of a group's edge, or this share of its size, splits it; whichever is more. */
const EDGE = 40;
const EDGE_SHARE = 0.2;

/**
 * The side of a group's content a point is near enough to split it there: undefined in its middle (into the group).
 * Near two edges at once (a corner), the nearer one by share of the size, so a corner of a wide group splits it
 * sideways.
 */
export function sideAt(x: number, y: number, rect: DOMRect): ViewGridSide | undefined {
	const left = x - rect.left;
	const top = y - rect.top;
	const bandX = Math.min(Math.max(EDGE, rect.width * EDGE_SHARE), rect.width / 3);
	const bandY = Math.min(Math.max(EDGE, rect.height * EDGE_SHARE), rect.height / 3);
	if (left > bandX && left < rect.width - bandX && top > bandY && top < rect.height - bandY) return undefined;
	const distances: [ViewGridSide, number][] = [
		["left", left / bandX],
		["right", (rect.width - left) / bandX],
		["top", top / bandY],
		["bottom", (rect.height - top) / bandY],
	];
	return distances.reduce((nearest, side) => (side[1] < nearest[1] ? side : nearest))[0];
}

/**
 * What lies under the point (`x`, `y`) of the page: a tab strip, or a group's content. `splits`: whether a group's
 * edges split it (not where one view shows at a time).
 */
export function targetAt(x: number, y: number, splits: boolean): DropTarget | undefined {
	const element = document.elementFromPoint(x, y);
	const strip = element?.closest<HTMLElement>("[data-view-strip]");
	if (strip?.dataset.viewStrip) {
		const tabs = [...strip.querySelectorAll<HTMLElement>("[data-view-tab]")];
		const stripRect = strip.getBoundingClientRect();
		let index = tabs.length;
		for (const [at, tab] of tabs.entries()) {
			const rect = tab.getBoundingClientRect();
			if (x < rect.left + rect.width / 2) {
				index = at;
				break;
			}
		}
		const before = tabs[index];
		const after = tabs[index - 1];
		const edge = before
			? before.getBoundingClientRect().left
			: after
				? after.getBoundingClientRect().right
				: stripRect.left;
		return { kind: "tabs", group: strip.dataset.viewStrip, index, bar: edge - stripRect.left + strip.scrollLeft };
	}
	const panel = element?.closest<HTMLElement>("[data-view-panel]");
	if (panel?.dataset.viewPanel) {
		const side = splits ? sideAt(x, y, panel.getBoundingClientRect()) : undefined;
		return { kind: "group", group: panel.dataset.viewPanel, side };
	}
	return undefined;
}
