// `window.bench`: what any list says when asked, measured the same way for all of them, from its rows' elements.

import { eachFrame } from "./each-frame.ts";
import { painting } from "./painting.ts";
import { PARAMS } from "./params.ts";
import { COMMIT, MARKS, mark, RUN } from "./record.ts";
import { GIVEN, PLUG, SERVER } from "./start.ts";

/** The element that scrolls. */
export function scroller(): HTMLElement | null {
	return PLUG?.page
		? (document.scrollingElement as HTMLElement)
		: document.querySelector<HTMLElement>("#root [data-transcript-scroller]");
}

/** Every row's wrapper that is in the page, top to bottom. */
function rows(): readonly HTMLElement[] {
	const all = [...document.querySelectorAll<HTMLElement>("#root [data-row-key]")];
	if (PLUG?.round?.() !== true) return all;
	const tops = new Map(all.map((row) => [row, row.getBoundingClientRect().top]));
	return all.sort((a, b) => tops.get(a)! - tops.get(b)!);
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
	const row = all[firstAt(all, top)];
	return row === undefined ? undefined : { key: row.dataset.rowKey!, top: row.getBoundingClientRect().top - top };
}

/** The first of `all` whose lower edge is below `top`. */
function firstAt(all: NodeListOf<HTMLElement>, top: number): number {
	let low = 0;
	let high = all.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (all[middle]!.getBoundingClientRect().bottom <= top) low = middle + 1;
		else high = middle;
	}
	return low;
}

/** Where row `key` is now, from the area's top; `undefined` once it isn't drawn. */
function topOf(key: string): number | undefined {
	const row = document.querySelector(`#root [data-row-key="${CSS.escape(key)}"]`);
	return row === null ? undefined : row.getBoundingClientRect().top - area().top;
}

/**
 * Follows what the reader sees: each call answers how many px it went down (up: below 0) since the last one, by the first of the
 * rows in view then that is still the same element. By elements, never by keys: as an older page arrives, the run's row below the
 * chat's edge gives its key (`act:edge`) to another one. `undefined`: nothing seen before is left.
 */
function track(): () => number | undefined {
	let kept: { readonly row: HTMLElement; readonly key: string | undefined; readonly top: number }[] = [];
	return () => {
		const view = area();
		const from = view.top;
		const still = kept.find(({ row, key }) => row.isConnected && row.dataset.rowKey === key);
		const went = still === undefined ? undefined : still.row.getBoundingClientRect().top - from - still.top;
		const all = rows();
		kept = [];
		for (let at = firstAt(all, from); at < all.length && kept.length < 8; at++) {
			const row = all[at]!;
			const { top } = row.getBoundingClientRect();
			if (top >= view.bottom) break;
			// The chat's upper edge stays first as older rows come in below it: no one reads it.
			if (row.dataset.rowKey === "edge") continue;
			kept.push({ row, key: row.dataset.rowKey, top: top - from });
		}
		return went;
	};
}

/**
 * How many px of the code in view have no colour now, and how many of those are in the block being written, which the app colours
 * only once it is complete. By lines: a line of words without an element in it is uncoloured.
 */
function uncoloured(): { readonly px: number; readonly written: number } {
	const view = area();
	const all = rows();
	let px = 0;
	let written = 0;
	const inView = (element: Element) => {
		const { top, bottom } = element.getBoundingClientRect();
		return Math.max(0, Math.min(bottom, view.bottom) - Math.max(top, view.top));
	};
	for (let at = firstAt(all, view.top); at < all.length; at++) {
		const row = all[at]!;
		if (row.getBoundingClientRect().top >= view.bottom) break;
		const blocks = row.querySelectorAll("pre > code");
		blocks.forEach((code, n) => {
			if (inView(code) === 0) return;
			let bare = 0;
			if (code.childElementCount === 0) bare = code.textContent!.trim() === "" ? 0 : inView(code);
			else
				for (const line of code.children)
					if (line.childElementCount === 0 && line.textContent!.trim() !== "") bare += inView(line);
			if (SERVER.writing && at === all.length - 1 && n === blocks.length - 1 && endsIn(row, code)) written += bare;
			else px += bare;
		});
	}
	return { px: Math.round(px), written: Math.round(written) };
}

/**
 * How many px of the view show no content now, as the page knows it (what is laid out but not painted it can't know): `none`, where no
 * row is though the chat goes on there, and `asleep`, rows that only keep their room (`data-spare`, or `data-asleep` for any list).
 */
function missing(): { readonly none: number; readonly asleep: number } {
	const view = area();
	const all = rows();
	let none = 0;
	let asleep = 0;
	// Down to where rows were seen; above the chat's upper edge and below its last row there is nothing to miss.
	let seen = all[0]?.dataset.rowKey === "edge" ? Math.max(view.top, all[0].getBoundingClientRect().top) : view.top;
	let last: HTMLElement | undefined;
	for (let at = firstAt(all, view.top); at < all.length; at++) {
		const row = all[at]!;
		const { top, bottom } = row.getBoundingClientRect();
		if (top >= view.bottom) break;
		none += Math.max(0, top - seen);
		if (row.dataset.spare !== undefined || row.dataset.asleep !== undefined) asleep += Math.min(bottom, view.bottom) - Math.max(top, view.top);
		seen = Math.max(seen, bottom);
		last = row;
	}
	if (last === undefined || last.dataset.rowKey !== GIVEN.rows.at(-1)?.key) none += Math.max(0, view.bottom - seen);
	return { none: Math.round(none), asleep: Math.round(asleep) };
}

/** Whether `code` is the last thing in `row`'s Markdown. */
function endsIn(row: HTMLElement, code: Element): boolean {
	const text = row.querySelector("[data-transcript-markdown]")?.textContent?.trimEnd() ?? "";
	return text.endsWith(code.textContent!.trimEnd());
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
	track,
	uncoloured,
	missing,
	eachFrame,
	/** The rows the page holds for the list, drawn or not. */
	get loaded() {
		return GIVEN.rows.length;
	},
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
	/**
	 * Whether WebKit has to paint the scroller itself (`painting.ts`): `why`, and each layer that holds rows with the elements counted in it, its
	 * rows and those without a layer. None where the page scrolls.
	 */
	painting() {
		const element = PLUG?.page ? null : scroller();
		return element === null ? undefined : painting(element);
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
