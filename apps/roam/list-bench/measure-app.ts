// The same measures for the app's own page: a script put in before the page's (`accept.mjs`), which answers as the bench's `window.bench` does.

import { eachFrame } from "./each-frame.ts";
import { area, atEnd, firstVisible, following, keyOf, measure, missing, rows, topOf, track, uncoloured } from "./measure.ts";
import { painting } from "./painting.ts";

/** The transcript that shows: a page can hold more than one. */
function scroller(): HTMLElement | null {
	return [...document.querySelectorAll<HTMLElement>("[data-transcript-scroller]")].find((each) => each.clientHeight > 0) ?? null;
}

measure({
	root: "[data-transcript-scroller]",
	area: () => {
		const element = scroller();
		// Between two chats none shows.
		if (element === null) return { top: 0, bottom: 0, left: 0, width: 0 };
		const { top, bottom, left, width } = element.getBoundingClientRect();
		// What the dock stands over below the last row (`--transcript-dock-overlap`).
		const room = Number.parseFloat(getComputedStyle(element.querySelector("[data-selectable]") ?? element).paddingBottom) || 0;
		return { top, bottom: bottom - room, left, width };
	},
	// The page doesn't say: the last block of the last row counts as being written while its text still changes.
	writing: () => true,
	// Every row after the last drawn one would be a hole at the end: the list keeps its end drawn.
	lastKey: () => {
		const all = rows();
		return all.length === 0 ? undefined : keyOf(all[all.length - 1]!);
	},
});

const BENCH = {
	app: true,
	atEnd,
	firstVisible,
	topOf,
	track,
	uncoloured,
	missing,
	eachFrame,
	units: rows,
	get following() {
		return following();
	},
	get rows() {
		return scroller() === null ? 0 : rows().length;
	},
	get firstKey() {
		return rows()[0]?.dataset.rowKey;
	},
	get elements() {
		return document.querySelectorAll("*").length;
	},
	get ready() {
		return scroller() !== null && rows().length > 1;
	},
	get area() {
		return area();
	},
	painting: () => painting(scroller()!),
	now: () => {
		const element = scroller()!;
		return {
			atEnd: Math.round(atEnd()),
			following: following(),
			first: firstVisible(),
			rows: rows().length,
			scrollTop: element.scrollTop,
			scrollHeight: element.scrollHeight,
			clientHeight: element.clientHeight,
		};
	},
};
(window as unknown as { bench: typeof BENCH }).bench = BENCH;
