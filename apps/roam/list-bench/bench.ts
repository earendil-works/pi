// `window.bench`: what any list says when asked, measured the same way for all of them, from its rows' elements.

import { PARAMS } from "./params.ts";
import { COMMIT, MARKS, mark, RUN } from "./record.ts";
import { PLUG, SERVER } from "./start.ts";

/** The element that scrolls. */
export function scroller(): HTMLElement | null {
	return PLUG?.page
		? (document.scrollingElement as HTMLElement)
		: document.querySelector<HTMLElement>("#root [data-transcript-scroller]");
}

/** Every row's wrapper that is in the page, top to bottom. */
function rows(): NodeListOf<HTMLElement> {
	return document.querySelectorAll<HTMLElement>("#root [data-row-key]");
}

/** What holds the rows, for an observer of them. */
export function rowsBox(): Element | null {
	return PLUG?.page ? document.getElementById("root") : scroller();
}

/** Where rows can be seen: the scroller's box, or the window between the bars. */
function area(): { readonly top: number; readonly bottom: number; readonly left: number; readonly width: number } {
	if (PLUG?.page) {
		const top = document.getElementById("top")!.getBoundingClientRect().bottom;
		const bottom = document.getElementById("foot")!.getBoundingClientRect().top;
		return { top, bottom, left: 0, width: innerWidth };
	}
	const { top, bottom, left, width } = scroller()!.getBoundingClientRect();
	return { top, bottom, left, width };
}

/** How many px the last row's lower edge lies below the area's: 0 at the end, above 0 before it. */
function atEnd(): number {
	const all = rows();
	const last = all[all.length - 1];
	return last === undefined ? 0 : last.getBoundingClientRect().bottom - area().bottom;
}

function following(): boolean {
	if (PLUG?.following !== undefined) return PLUG.following();
	const button = document.querySelector<HTMLElement>("[data-transcript-to-end]");
	return button === null ? Math.abs(atEnd()) < 4 : button.dataset.shown === undefined;
}

/** The first row with a part of it in the area, and where its top is from the area's. */
function firstVisible(): { readonly key: string; readonly top: number } | undefined {
	const { top } = area();
	const all = rows();
	let low = 0;
	let high = all.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (all[middle]!.getBoundingClientRect().bottom <= top) low = middle + 1;
		else high = middle;
	}
	const row = all[low];
	return row === undefined ? undefined : { key: row.dataset.rowKey!, top: row.getBoundingClientRect().top - top };
}

/** Where row `key` is now, from the area's top; `undefined` once it isn't drawn. */
function topOf(key: string): number | undefined {
	const row = document.querySelector(`#root [data-row-key="${CSS.escape(key)}"]`);
	return row === null ? undefined : row.getBoundingClientRect().top - area().top;
}

/** A message's key the page can go to before its rows are there: the first one at or after entry `at`. */
function messageAt(at: number): string | undefined {
	const entry = SERVER.chat.entries.slice(at).find(({ kind }) => kind === "pi.harness.input");
	return entry === undefined ? undefined : `e:${entry.id}`;
}

let ready = false;

/**
 * Brings the reader to where `?start` says, as a script can with any list: up by two views at a time, waiting at the top for rows,
 * until that message is drawn, then to its upper edge.
 */
function goToStart(): void {
	const key = PARAMS.start === "end" ? undefined : messageAt(PARAMS.start === "mid" ? Math.floor(PARAMS.chat / 2) : 0);
	const began = performance.now();
	let still = 0;
	const done = (off: number) => {
		ready = true;
		mark("ready", { start: PARAMS.start, key, off: Math.round(off), rows: rows().length });
	};
	const step = () => {
		const element = scroller();
		if (element === null || rows().length === 0) return void requestAnimationFrame(step);
		if (key === undefined) return done(atEnd());
		const top = topOf(key);
		if (top === undefined) {
			const before = element.scrollTop;
			element.scrollBy({ top: -2 * element.clientHeight, behavior: "instant" });
			// At the top of what is drawn, a list may wait for rest before it draws more.
			return void setTimeout(step, element.scrollTop === before ? 100 : 0);
		}
		// Older pages, chips and heights still come in: it has to stand there for half a second.
		const before = element.scrollTop;
		if (Math.abs(top) > 1) element.scrollBy({ top, behavior: "instant" });
		still = Math.abs(top) <= 1 || element.scrollTop === before ? still + 1 : 0;
		if (still >= 30 || performance.now() - began > 60_000) return done(top);
		requestAnimationFrame(step);
	};
	step();
}

export const BENCH = {
	list: PARAMS.list,
	commit: COMMIT,
	run: RUN,
	params: PARAMS,
	marks: MARKS,
	server: SERVER,
	atEnd,
	firstVisible,
	topOf,
	get following() {
		return following();
	},
	get rows() {
		return rows().length;
	},
	get firstKey() {
		return rows()[0]?.dataset.rowKey;
	},
	get lastKey() {
		const all = rows();
		return all[all.length - 1]?.dataset.rowKey;
	},
	get elements() {
		return document.querySelectorAll("#root *").length;
	},
	get layers() {
		return PLUG?.layers?.();
	},
	/** Whether the reader stands where `?start` says. */
	get ready() {
		return ready;
	},
	/** `waiting`: a run goes on. */
	get state() {
		return SERVER.busy ? "waiting" : "idle";
	},
	get area() {
		return area();
	},
	/** All of it in one plain object. */
	now() {
		const element = scroller();
		return {
			list: PARAMS.list,
			atEnd: Math.round(atEnd()),
			following: following(),
			first: firstVisible(),
			rows: rows().length,
			firstKey: BENCH.firstKey,
			lastKey: BENCH.lastKey,
			state: BENCH.state,
			entries: SERVER.chat.entries.length,
			scrollTop: element?.scrollTop,
			scrollHeight: element?.scrollHeight,
			clientHeight: element?.clientHeight,
		};
	},
};

export function installBench(): void {
	(window as unknown as { bench: typeof BENCH }).bench = BENCH;
	goToStart();
	if (!PARAMS.blink) return;
	const square = document.getElementById("blink")!;
	square.hidden = false;
	let on = false;
	const turn = () => {
		on = !on;
		square.style.background = on ? "#000" : "#fff";
		requestAnimationFrame(turn);
	};
	requestAnimationFrame(turn);
}
