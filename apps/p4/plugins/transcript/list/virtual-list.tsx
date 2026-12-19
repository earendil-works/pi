// The transcript's virtual list: only the rows within 1.5 viewports of the viewport are in the DOM, between spacers.
// A row is measured in the commit that draws it, before the rows are placed again: drawn above the viewport, its
// height's difference from its estimate moves the scroll position, and a place read against the estimate would draw
// another range, whose change moves the position back, and so on within the commit. One `ResizeObserver` measures later
// changes and keeps the position in its callback, before the frame paints. Scroll positions count from the top, so
// content arriving below the reader needs no correction.
//
// One owner moves the scroll position at a time (`Owner`): the list following its end, the reader's place, the to-end
// button's glide, a message revealed for this visit, or the chrome putting the reader's place back (page.md, "Back
// keeps your own scrollers too"). Under the reader's gesture (`gesture.ts`: a finger or the mouse down, a fling's or a
// wheel's scroll still running) nothing writes the position: Safari's scrolling thread goes on from the position it
// had and undoes the write a step later (the rows jump by it and back), iOS stops a fling on one. Following the end
// waits for the gesture to settle, and a correction is taken by the reserve: room above the first row while earlier
// entries may still come, which a row growing above the reader (an earlier page arriving among them) takes from and a
// row shrinking adds to, so the rows the reader sees stay where they are with no write at all; the reader may scroll
// into it while a page loads, which then fills it from its end. Once the gesture settled the reserve is put back to
// its size by one write that keeps the view (a view resting in it goes to the first row), and without earlier entries
// it goes. A correction the reserve can't take (none left) is held as a transform of the rows, written once the
// gesture settled, or at once where the rows it shows lie past the scroll range. The reader moving the list up (a
// wheel, a finger) stops following at once; reaching the end follows again.
//
// The reader's place is the first visible row (never the list's first row, its edge: it stays first as an earlier page
// arrives below it, so a reader at the top would stay at the top of each new page and load the next): where it is on
// screen and in the scrolled content. The list keeps it itself, in every browser (`overflow-anchor: none`): Chromium's
// own anchoring keeps none after a jump into rows not drawn yet (it chose no row in the spacer), nor at the scroller's
// first pixel, and under the reader's gesture the list can't tell whether it did (correcting too would move the reader
// twice). A row is known by its anchor (`anchorOf`, or an alias of it), never by its element alone: an element stays
// where its render key does, and a render key can pass to another row (a run's row is keyed after the row before it:
// once an earlier page arrives above the run right below the edge, the run before it takes its key and element). The
// rows after it are kept too, each a fallback for the one before, as a row can leave (a gap filled). With no row of the
// reader's kept, a reader at the top would stay at the top of each new page and load the next, to the conversation's
// start. Rows coming or going draw the rows around where the reader is meant to be (the end, or their place by its
// row), so a page arriving above draws a viewport, not the page.
//
// The list holds no room at its end: a row that gets shorter brings the rows below it up. Only while a row animates its
// own height (an answered request card shrinking) does the end hold that row where it was on screen, with room below
// the rows for as long as they end above the viewport's bottom, then glide to the end (`holdForMotion`). What a running turn keeps
// steady is its own line's (`rows/activity-row.tsx`). The estimator learns from a row's first measurement only: a
// running line changes height at every step, and each change taken as a sample made the rows never drawn estimate too
// tall. A range change that would drop exactly the rows the last one added keeps them (no oscillation at an edge). A
// hidden list measures nothing. A missing committed row is loaded by its anchor, and the list says where it lies, so
// the chrome scrolls there.

import { IconButton } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import column from "../column.module.css";
import { ScrollGesture } from "./gesture.ts";
import { type Glide, glideToEnd, tokenMs } from "./glide.ts";
import { Layout } from "./layout.ts";
import styles from "./virtual-list.module.css";

/** How far beyond the viewport rows are drawn, in viewports, each way. */
const OVERSCAN = 1.5;
/** Within this many viewports of the loaded start, earlier entries load. */
const EARLIER_WITHIN = 3;
/** Within this many pixels of the end, the reader is at the end. */
const AT_END = 4;

/** How many rows from the reader's first visible row on are kept as their place (see the file's head). */
const KEPT_ROWS = 3;

/**
 * The reserve's size while earlier entries may come (see the file's head), in pixels: about a page of earlier entries
 * (100 entries are 6,000 to 14,000 pixels), so a page or two arriving under a fling are taken whole. The reader can scroll into
 * it, and once the conversation's start arrived under a gesture, what is left of it stands blank above the first row
 * until the gesture settled: bigger is not better.
 */
const RESERVE = 20_000;

/** A visit's message to put in view once. */
type Visit = { readonly entry: number; readonly resume: boolean; isPlaced(): boolean; placed(): void };

/** What the list draws and reports. */
type Reveal = { readonly visit: Visit; readonly key: string | undefined };

export type VirtualListProps<R extends { readonly key: string }> = {
	readonly rows: readonly R[];
	/** The conversation's kept heights (measured rows, by key), written as rows are measured. */
	readonly heights: Map<string, number>;
	/** A row's height before it is measured. */
	readonly estimate: (row: R) => number;
	/** A row was measured for the first time (the estimator learns from it). */
	readonly measured: (row: R, height: number) => void;
	/** Draws a row (memoized by the row: an unchanged row is the same object). */
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
	/** The row's identity for layout and scroll restoration, separate from a live row's render key. */
	readonly anchorOf: (row: R) => string;
	/** A previous anchor that still names the row, such as a streaming answer's key after commit. */
	readonly anchorAliasOf: (row: R) => string | undefined;
	/** Load directly around a missing committed anchor. Returns whether the key names a committed entry. */
	readonly restoreAnchor: (key: string, signal: AbortSignal) => boolean;
	/** Wait for the reader to scroll before paging earlier on an addressed visit. */
	readonly deferEarlier: boolean;
	/** Earlier entries are wanted: the reader is near the loaded start, or there is less than a viewport above. */
	readonly onEarlier: () => void;
	/** Earlier entries may still come (the conversation's start isn't loaded): the list keeps its reserve above them. */
	readonly more: boolean;
	/** Put this committed row in view once, using the list's estimated then measured positions. */
	readonly reveal?: Reveal | undefined;
	/** The to-end button's name ("Scroll to the end"). */
	readonly toEndLabel: string;
	/** The element the list scrolls (for observers that need it as their root). */
	readonly scrollerRef?: (element: HTMLDivElement | null) => void;
};

/**
 * Who moves the scroll position (see the file's head): the list following its end, the reader's place (its first
 * visible row kept where rows above change), the to-end button's glide, a message revealed for this visit (steered to
 * until its row is drawn where the position put it), or the chrome putting the reader's place back (it places the
 * list meanwhile).
 */
type Owner =
	| { readonly kind: "end" }
	| { readonly kind: "place" }
	| { readonly kind: "glide"; readonly glide: Glide }
	| { readonly kind: "reveal" }
	| { readonly kind: "restore" };

const END: Owner = { kind: "end" };
const PLACE: Owner = { kind: "place" };
const REVEAL: Owner = { kind: "reveal" };
const RESTORE: Owner = { kind: "restore" };

/**
 * A row kept as the reader's place (their first visible row, or one after it): its element and its anchor (the row now
 * drawn under that anchor, or an alias of it, is the row), and its top as it was on screen (from the viewport's top) and
 * in the scrolled content (the screen's plus the scroll position, read together).
 */
type Anchor = {
	readonly element: HTMLElement;
	readonly key: string;
	readonly screen: number;
	readonly content: number;
};

/**
 * Where the viewport's top is in the rows: by a row's key, and how far below that row's top (it survives rows coming or
 * going; negative for a row below the viewport's top).
 */
type Position = { readonly key: string; readonly offset: number };

/** A reveal steers for at most this many frames (rows measured on the way move its row), then counts as placed. */
const STEER_FRAMES = 60;

/**
 * Whether the page's chrome is putting the scroller back to a place the reader left it at, away from the end (Back,
 * Forward, a reload: it carries `data-restoring` meanwhile, `"end"` where the reader left it at its end, which the list
 * puts itself at; page.md "A list keeps its reader's row"): the reader's place, which the chrome places.
 */
function puttingBack(element: HTMLElement): boolean {
	const restoring = element.dataset.restoring;
	return restoring !== undefined && restoring !== "end";
}

/** The virtual list (see the file's head). */
export function VirtualList<R extends { readonly key: string }>(props: VirtualListProps<R>) {
	const { rows, heights, estimate, anchorOf, anchorAliasOf } = props;
	const scroller = useRef<HTMLDivElement | null>(null);
	const content = useRef<HTMLDivElement | null>(null);
	const topSpacer = useRef<HTMLDivElement | null>(null);
	const endRoom = useRef<HTMLDivElement | null>(null);
	/** Ends a hold for a row's motion (`holdForMotion`): set once the callbacks it needs are made. */
	const endHold = useRef<() => void>(() => {});
	const toEnd = useRef<HTMLButtonElement | null>(null);
	const [, redraw] = useState(0);
	// `away`: the list is off its end; `staying`: the to-end button stays after its glide arrived.
	const [away, setAway] = useState(false);
	const [staying, setStaying] = useState(false);
	const shown = away || staying;
	const state = useRef({
		owner: END as Owner,
		/** The reader's gesture, from the scroller's attaching on. */
		gesture: undefined as ScrollGesture | undefined,
		stay: 0 as ReturnType<typeof setTimeout> | 0,
		range: [0, 0] as readonly [number, number],
		previous: [0, 0] as readonly [number, number],
		/** The range the last commit drew (`range` runs ahead of it until React draws it). */
		committed: [0, 0] as readonly [number, number],
		/** The layout `range` and `previous` index. */
		layout: undefined as Layout | undefined,
		/** The scroller's height as last read (a render's range after rows changed uses it). */
		view: 0,
		/** The column's room above its first row (the fade's height); the rows' offsets start below it and the reserve. */
		origin: 0,
		/** The room above the first row that takes corrections under the reader's gesture (see the file's head). */
		reserve: props.more ? RESERVE : 0,
		/** The reader's first visible rows, first first (see the file's head). */
		anchors: [] as readonly Anchor[],
		/** Where the viewport's top is, by the row at it and by each of the next rows (see the file's head). */
		positions: [] as readonly Position[],
		/** A correction held as the rows' transform while the reader scrolls, written once the scroll settles. */
		pending: 0,
		/** The scroll position at the last scroll event or write: a gesture whose list still moves goes on. */
		lastTop: 0,
		/** Where the list's last pin moved from: a scroll back there undoes the pin (Safari's rubber band settling). */
		pinnedFrom: undefined as number | undefined,
		/** The finger's height as it went down: a finger moving down scrolls the list up, away from the end. */
		touchY: 0,
		hidden: false,
		/** Where our last write moved to, until its scroll event came; none: no write of ours is outstanding. */
		programmatic: undefined as number | undefined,
		/** The rows that entered the DOM since the last layout effect: it measures them. */
		entered: new Set<HTMLElement>(),
		/** Room below the rows while the end is held for a row's height motion (`holdForMotion`). */
		room: 0,
		holding: false,
		/** The row a hold keeps, and its top on screen (from the viewport's top) as it starts. */
		held: undefined as { readonly row: Element; readonly screen: number } | undefined,
		holdGeneration: 0,
		/** The drawn rows' tops on screen as the list last pinned its end (`keepScreens`). */
		screens: new WeakMap<Element, number>(),
		/** The rows drawn while the list last showed, by key: hidden, it draws no other (they would measure 0). */
		shownKeys: new Set<string>(),
		visit: undefined as Visit | undefined,
		/** The visit this list placed its message for: a restore to the end coming after it doesn't take its place. */
		placedHere: undefined as Visit | undefined,
		repeating: false,
		revealReady: false,
		revealFrame: 0,
		/** Frames the current reveal steered for, of them the last in a row its row stood still, and the next one's request. */
		steered: 0,
		still: 0,
		steerFrame: 0,
		seeking: undefined as { key: string; abort: AbortController } | undefined,
		wantedAlias: undefined as string | undefined,
	});
	const latest = useRef(props);
	const layout = useMemo(
		() =>
			new Layout(
				rows.map(anchorOf),
				heights,
				(index) => estimate(rows[index]!),
				(index) => anchorAliasOf(rows[index]!),
			),
		[rows, heights, estimate, anchorOf, anchorAliasOf],
	);
	const layoutRef = useRef(layout);
	// What this render draws, from the state as it is now; the commit writes it to the state from the state as it is
	// then (a frame's placing may have moved the range meanwhile), so a render React drops changes nothing.
	const s = state.current;
	const total = layout.total;
	const drawn = drawnOf(s, layout);
	const [first, end] = clampRange(drawn.range, layout.length);
	const wantedAlias = s.wantedAlias;
	const aliasIndex = wantedAlias === undefined ? undefined : layout.indexOf(wantedAlias);
	// What the callbacks below read (a frame's placing, the observer's measuring, a press), and the state as drawn,
	// written after each commit before the measuring effect below: a render React drops never reaches them.
	useLayoutEffect(() => {
		latest.current = props;
		layoutRef.current = layout;
		const committed = drawnOf(s, layout);
		s.range = committed.range;
		s.previous = committed.previous;
		s.committed = clampRange(committed.range, layout.length);
		s.layout = layout;
		if (!s.hidden) s.shownKeys = new Set(rows.slice(s.committed[0], s.committed[1]).map((row) => row.key));
	});

	/**
	 * The rows to draw for the scroll position now, where the reader is in them, and whether earlier entries are wanted;
	 * whether the rows in the viewport are not drawn yet (a jump: the next commit draws them).
	 */
	const place = useCallback((reading = false) => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || s.hidden) return false;
		const current = layoutRef.current;
		const view = element.clientHeight;
		s.view = view;
		// Where the reader is in the rows: the scroll position and what a held correction moved, less the column's room
		// and the reserve above its first row.
		const top = element.scrollTop + s.pending - s.origin - s.reserve;
		const wanted = current.range(top - OVERSCAN * view, top + view + OVERSCAN * view);
		// Back to the range before the last change: keep the last one (the rows it added stay), but only while it still
		// draws every row in the viewport (a jump elsewhere always draws what it shows).
		const band = current.range(top, top + view);
		const back = wanted[0] === s.previous[0] && wanted[1] === s.previous[1];
		const covers = s.range[0] <= band[0] && s.range[1] >= band[1];
		const next = back && covers ? s.range : wanted;
		if (next[0] !== s.range[0] || next[1] !== s.range[1]) {
			s.previous = s.range;
			s.range = next;
			redraw((n) => n + 1);
		}
		if (current.length > 0) {
			const index = Math.max(current.rowAt(top), Math.min(1, current.length - 1));
			const positions: Position[] = [];
			for (let i = index; i < Math.min(index + KEPT_ROWS, current.length); i++)
				positions.push({ key: current.keys[i]!, offset: top - current.offset(i) });
			s.positions = positions;
		}
		const { deferEarlier, onEarlier, reveal } = latest.current;
		if (
			(!deferEarlier || reading) &&
			(reveal === undefined || reveal.visit.isPlaced()) &&
			element.dataset.scrollWanted === undefined &&
			(top < EARLIER_WITHIN * view || (s.owner.kind === "end" && current.total - view < view))
		)
			onEarlier();
		return band[0] < s.committed[0] || band[1] > s.committed[1];
	}, []);

	/** Whether the reader moves the list (nothing writes its position meanwhile). */
	const gestured = useCallback(() => state.current.gesture?.active === true, []);

	/** Writes the scroll position `top`, marked as ours. */
	const write = useCallback((top: number) => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		s.programmatic = top;
		element.scrollTop = top;
		s.lastTop = element.scrollTop;
	}, []);

	/** The reserve is `reserve` pixels from now on: the top spacer, which holds it, drawn so before the next paint. */
	const setReserve = useCallback((reserve: number) => {
		const s = state.current;
		s.reserve = reserve;
		if (topSpacer.current !== null)
			topSpacer.current.style.height = `${reserve + layoutRef.current.offset(s.committed[0])}px`;
	}, []);

	/** Drops a correction held as the rows' transform (the position written next is a place of its own). */
	const dropHeld = useCallback(() => {
		const s = state.current;
		if (s.pending === 0) return;
		s.pending = 0;
		if (content.current !== null) content.current.style.transform = "";
	}, []);

	/** The room below the rows is `room` pixels, drawn so before the next paint. */
	const setRoom = useCallback((room: number) => {
		state.current.room = room;
		if (endRoom.current !== null) endRoom.current.style.height = room === 0 ? "" : `${room}px`;
	}, []);

	/**
	 * Following the end while a row animates its height (a card shrinking to its answered state): the row stays where it
	 * was on screen, so the rows above don't move while it changes and rows arriving below come into view as it shrinks,
	 * with room below the rows where they end above the viewport's bottom. Once no row's height moves, a short glide
	 * takes the list to its end. Whether it holds.
	 */
	const holdForMotion = useCallback((): boolean => {
		const element = scroller.current;
		const rowsBox = content.current;
		const s = state.current;
		if (element === null || rowsBox === null) return false;
		const moving = rowsBox.getAnimations({ subtree: true }).filter(resizes);
		if (moving.length === 0 && !s.holding) return false;
		const target = moving[0]?.effect instanceof KeyframeEffect ? moving[0].effect.target : null;
		const row = target instanceof Element ? rowOf(rowsBox, target) : undefined;
		if (!s.holding) {
			if (row === undefined) return false;
			s.holding = true;
			s.held = { row, screen: s.screens.get(row) ?? screenTop(element, row) };
		}
		const held = s.held;
		if (held?.row.isConnected) {
			const top = element.scrollTop + screenTop(element, held.row) - held.screen;
			// Room for the rows' shortfall below the held view, so the browser doesn't pull the position up.
			setRoom(Math.max(0, top + element.clientHeight - (element.scrollHeight - s.room)));
			if (Math.abs(element.scrollTop - top) >= 1) write(top);
		}
		if (moving.length > 0) {
			const generation = ++s.holdGeneration;
			void Promise.allSettled(moving.map((animation) => animation.finished)).then(() => {
				if (s.holdGeneration === generation && s.holding) endHold.current();
			});
		}
		return true;
	}, [setRoom, write]);

	/** The drawn rows on screen as the list followed its end: where a row that starts to move was (`holdForMotion`). */
	const keepScreens = useCallback(() => {
		const element = scroller.current;
		const rowsBox = content.current;
		const s = state.current;
		s.screens = new WeakMap();
		if (element === null || rowsBox === null) return;
		const rows = rowsBox.children;
		for (let index = rows.length - 2; index > 0; index--) {
			const top = screenTop(element, rows[index]!);
			s.screens.set(rows[index]!, top);
			if (top < 0) break;
		}
	}, []);

	/** Puts the list at its end, unless the reader moves it. */
	const pin = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
		if (gestured()) return;
		// The end is a place of its own: a held correction would leave the rows off it.
		dropHeld();
		if (holdForMotion()) return;
		const end = element.scrollHeight - element.clientHeight;
		if (element.scrollTop !== end) {
			state.current.pinnedFrom = element.scrollTop;
			write(end);
		}
		keepScreens();
	}, [dropHeld, gestured, holdForMotion, keepScreens, write]);

	/**
	 * The reader's first visible row and the rows after it as they are now (none while following the end, which keeps no
	 * row).
	 */
	const captureAnchor = useCallback(() => {
		const element = scroller.current;
		const rowsBox = content.current;
		const s = state.current;
		s.anchors = [];
		if (element === null || rowsBox === null || s.owner.kind === "end" || s.hidden) return;
		// The rows drawn, between the two spacers.
		const drawnRows = rowsBox.children;
		const last = drawnRows.length - 2;
		if (last < 1) return;
		const viewTop = element.getBoundingClientRect().top;
		let low = 1;
		let high = last;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (drawnRows[middle]!.getBoundingClientRect().bottom <= viewTop) low = middle + 1;
			else high = middle;
		}
		// Never the list's first row (see the file's head).
		if (low === 1 && s.committed[0] === 0 && last > 1) low = 2;
		const anchors: Anchor[] = [];
		for (let index = low; index < Math.min(low + KEPT_ROWS, last + 1); index++) {
			const row = drawnRows[index] as HTMLElement;
			const top = row.getBoundingClientRect().top - viewTop;
			anchors.push({ element: row, key: row.dataset.scrollAnchor!, screen: top, content: top + element.scrollTop });
		}
		s.anchors = anchors;
	}, []);

	/**
	 * `owner` moves the scroll position from now on (see `Owner`). A correction held for the reader's place goes with it:
	 * the next owner writes a place of its own (the chrome measures the rows untransformed).
	 */
	const own = useCallback(
		(owner: Owner) => {
			const s = state.current;
			if (s.owner === owner) return;
			if (s.owner.kind === "glide") s.owner.glide.stop();
			if (owner.kind !== "place") dropHeld();
			s.owner = owner;
			if (owner.kind === "end" || owner.kind === "glide") setAway(false);
			else if (owner.kind !== "reveal") {
				setAway(true);
				clearTimeout(s.stay);
				setStaying(false);
			}
			captureAnchor();
		},
		[captureAnchor, dropHeld],
	);

	// A hold for a row's motion ends with a short glide to the end: down to rows still below the view, or, where the
	// rows end above the view's bottom, the room taken away (the rows come down to the end).
	useLayoutEffect(() => {
		endHold.current = () => {
			const element = scroller.current;
			const s = state.current;
			s.holding = false;
			s.held = undefined;
			if (element === null || s.owner.kind !== "end") return setRoom(0);
			if (s.room === 0) {
				const glide = glideToEnd(element, write, () => {
					own(END);
					pin();
				});
				own({ kind: "glide", glide });
				return;
			}
			const from = s.room;
			const duration = tokenMs(element, "--semantic-transition-movement-scroll-duration");
			const start = performance.now();
			const step = (now: number) => {
				if (s.owner.kind !== "end" || s.holding) return;
				const t = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
				setRoom(Math.round(from * (1 - t) ** 3));
				pin();
				if (t < 1) requestAnimationFrame(step);
			};
			requestAnimationFrame(step);
		};
	}, [own, pin, setRoom, write]);

	/**
	 * Whether a held correction of `hold` must be written now, even while the reader scrolls: the rows it shows are past
	 * an end of the scroll range (blank in the viewport). Not under a finger (iOS ignores the write then).
	 */
	const pastEdge = useCallback((hold: number) => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || s.gesture?.pressed === true || hold === 0) return false;
		const shown = element.scrollTop + hold;
		return shown < 0 || shown > element.scrollHeight - element.clientHeight;
	}, []);

	/**
	 * Keeps the reader's row by `delta` (how far it moved down): at once by the scroll position, or while the reader
	 * scrolls by the reserve, else held as the rows' transform (see the file's head).
	 */
	const correct = useCallback(
		(delta: number) => {
			const element = scroller.current;
			const s = state.current;
			if (element === null) return;
			let rest = delta;
			if (gestured()) {
				// A row grown above takes from the reserve (as much as it has), a shrunk one adds to it.
				const taken = Math.min(rest, s.reserve);
				if (taken !== 0) setReserve(s.reserve - taken);
				rest -= taken;
				if (rest === 0) return;
				if (!pastEdge(s.pending + rest)) {
					s.pending += rest;
					if (content.current !== null)
						content.current.style.transform = s.pending === 0 ? "" : `translateY(${-s.pending}px)`;
					return;
				}
			}
			const shift = s.pending + rest;
			dropHeld();
			write(element.scrollTop + shift);
		},
		[dropHeld, gestured, pastEdge, setReserve, write],
	);

	/**
	 * Writes a correction held while the reader scrolled (where its rows lie past the scroll range), and places the rows
	 * by it.
	 */
	const flushHeld = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || s.pending === 0) return;
		const shift = s.pending;
		dropHeld();
		write(element.scrollTop + shift);
		// The rows drawn were placed with the held correction: placed again now, as the write may scroll nothing (the
		// position at its end already, where the write is cut), and then no scroll event places them.
		place();
	}, [dropHeld, place, write]);

	/**
	 * At rest, for the reader's place or the end: the reserve back to its size (none without earlier entries) and a held
	 * correction written, in one write that keeps the view; a view left in the reserve goes to the first row.
	 */
	const rebase = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || gestured() || element.clientHeight === 0) return;
		if (s.owner.kind !== "place" && s.owner.kind !== "end") return;
		const size = latest.current.more ? RESERVE : 0;
		const shown = Math.max(element.scrollTop + s.pending, s.reserve);
		if (s.pending === 0 && s.reserve === size && shown === element.scrollTop) return;
		dropHeld();
		const top = shown + size - s.reserve;
		setReserve(size);
		if (s.owner.kind === "end") pin();
		else write(top);
		captureAnchor();
		place();
	}, [captureAnchor, dropHeld, gestured, pin, place, setReserve, write]);

	/**
	 * Keeps the reader's row where it was on screen (in the content while they scroll: the browser scrolls on its own
	 * thread, so a place on screen read later can include scrolling no event reported yet; at rest on screen, as a
	 * clamp of the browser's at an edge keeps what the reader sees). A shift under half a pixel keeps the old anchor, so
	 * small shifts that add up are still corrected. A kept row not drawn now (it left, or its anchor is gone) gives way to
	 * the next one.
	 */
	const keepPlace = useCallback(() => {
		const element = scroller.current;
		const rowsBox = content.current;
		const s = state.current;
		if (element === null || rowsBox === null) return;
		let anchor: Anchor | undefined;
		let row: HTMLElement | undefined;
		for (const kept of s.anchors) {
			row = drawnRow(kept, rowsBox, layoutRef.current);
			if (row === undefined) continue;
			anchor = kept;
			break;
		}
		if (anchor === undefined || row === undefined) {
			captureAnchor();
			return;
		}
		const scrolling = gestured();
		const top = row.getBoundingClientRect().top - element.getBoundingClientRect().top;
		const delta = scrolling ? top + element.scrollTop - anchor.content : top - anchor.screen;
		if (Math.abs(delta) < 0.5) return;
		correct(delta);
		captureAnchor();
	}, [captureAnchor, correct, gestured]);

	/** Row `row` is `height` high: kept, and in the layout; whether its height there changed. */
	const take = useCallback((row: HTMLElement, height: number) => {
		const current = layoutRef.current;
		const { rows: shown, heights: kept, measured } = latest.current;
		const key = row.dataset.scrollAnchor!;
		const index = current.indexOf(key);
		if (index === undefined) return false;
		kept.set(key, height);
		// The estimator learns from a row's first measurement only (see the file's head).
		const first = !current.isMeasured(index);
		if (!current.setHeight(index, height)) return false;
		if (first) measured(shown[index]!, height);
		return true;
	}, []);

	/**
	 * Answers the row the chrome wants to put the list back by (`data-scroll-wanted`). Report its offset as the layout
	 * changes, or ask once for a missing committed row. An ordinary list can still page for a structural row.
	 */
	const seek = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
		const s = state.current;
		const wanted = s.repeating ? undefined : element.dataset.scrollWanted;
		const current = layoutRef.current;
		const index = wanted === undefined ? undefined : current.indexOf(wanted);
		const alias = index !== undefined && current.keys[index] !== wanted ? wanted : undefined;
		if (s.wantedAlias !== alias) {
			s.wantedAlias = alias;
			redraw((n) => n + 1);
		}
		if (s.seeking !== undefined && s.seeking.key !== wanted) {
			s.seeking.abort.abort();
			s.seeking = undefined;
		}
		if (wanted === undefined) {
			delete element.dataset.scrollWantedAt;
			return;
		}
		if (index === undefined) {
			delete element.dataset.scrollWantedAt;
			const { deferEarlier, restoreAnchor, onEarlier, reveal } = latest.current;
			if (s.seeking !== undefined || (reveal?.visit.resume && !reveal.visit.isPlaced())) return;
			const abort = new AbortController();
			if (restoreAnchor(wanted, abort.signal)) s.seeking = { key: wanted, abort };
			else if (!deferEarlier) onEarlier();
			return;
		}
		const at = String(Math.round(current.offset(index) + state.current.origin + state.current.reserve));
		if (element.dataset.scrollWantedAt !== at) element.dataset.scrollWantedAt = at;
	}, []);

	/**
	 * Steers the visit's message (row `target`) a quarter of a viewport down from the top: by its row's box once drawn,
	 * else by the layout's estimate. Placed once its row stood still there at two steps in a row (a step at each layout
	 * and each frame; rows measured on the way move it), else steered again next frame (the rows drawn for the new position may change nothing the observer
	 * reports: drawn again then); not while a finger is down. After `STEER_FRAMES` the visit is over where it stands.
	 */
	const steer = useCallback(
		(target: number, visit: Visit) => {
			const s = state.current;
			const element = scroller.current!;
			if (s.owner.kind !== "reveal") {
				own(REVEAL);
				s.steered = 0;
				s.still = 0;
			}
			const view = element.clientHeight;
			const current = layoutRef.current;
			const at = current.offset(target);
			const row = content.current?.querySelector<HTMLElement>(":scope > [data-reveal-entry]");
			const wanted =
				row == null
					? at + s.origin + s.reserve - view / 4
					: element.scrollTop + row.getBoundingClientRect().top - element.getBoundingClientRect().top - view / 4;
			const top = Math.max(0, Math.min(wanted, element.scrollHeight - view));
			const still = row != null && Math.abs(element.scrollTop - top) <= 1;
			if (!still && s.gesture?.pressed !== true) write(top);
			// The rows around the message are drawn, whatever range the edge rule kept (it keeps one only while it draws
			// the viewport, which the rows' estimates may misjudge).
			if (target < s.range[0] || target >= s.range[1]) {
				s.range = current.range(at - OVERSCAN * view, at + (1 + OVERSCAN) * view);
				s.previous = s.range;
				redraw((n) => n + 1);
			}
			s.still = still ? s.still + 1 : 0;
			const away = fromEnd(element) > AT_END;
			setAway(away);
			cancelAnimationFrame(s.steerFrame);
			if (s.still >= 2 || s.steered >= STEER_FRAMES) {
				visit.placed();
				s.placedHere = visit;
				own(away ? PLACE : END);
				return;
			}
			s.steerFrame = requestAnimationFrame(() => {
				s.steered += 1;
				redraw((n) => n + 1);
			});
		},
		[own, write],
	);

	/**
	 * The reader moves the list while a message of this visit is steered to or still on its way: the visit is over, and
	 * no later jump takes the list from them.
	 */
	const readerTakes = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		const visit = latest.current.reveal?.visit;
		if (visit !== undefined && !visit.isPlaced()) visit.placed();
		if (element === null || s.owner.kind !== "reveal") return;
		own(fromEnd(element) <= AT_END ? END : PLACE);
	}, [own]);

	/**
	 * Moves the position by whoever owns it (see `Owner`), after a layout or the chrome's mark changed; then places the
	 * rows. `fromChrome`: the chrome's mark changed (its restore starts or ends).
	 */
	const afterLayout = useCallback(
		(fromChrome = false) => {
			const s = state.current;
			const element = scroller.current;
			if (element === null) return;
			const current = layoutRef.current;
			const { reveal } = latest.current;
			const visit = reveal?.visit;
			if (s.visit !== visit) {
				// Closing the phone drawer can start a saved restore just before the same hit renews the screen.
				s.repeating = visit !== undefined && s.visit?.entry === visit.entry;
				s.visit = visit;
				s.revealReady = false;
				s.steered = 0;
				cancelAnimationFrame(s.revealFrame);
				// Give Chrome's parent layout effect or scroller observer a chance to start a saved restore first.
				if (visit !== undefined)
					s.revealFrame = requestAnimationFrame(() => {
						s.revealReady = true;
						redraw((n) => n + 1);
					});
			}
			// Hidden (no height: a phone's pane not shown), the rows read 0: nothing moves until it shows again, the
			// reader's row kept by the place it had then.
			if (element.clientHeight === 0) return;
			const placed = visit?.isPlaced();
			const ready = reveal?.key !== undefined && !placed;
			const restoring = element.dataset.restoring;
			if (s.repeating && placed && restoring === undefined) s.repeating = false;
			const putBack = !s.repeating && puttingBack(element);
			// The end, which the list follows anyway, is no place a message revealed for this visit (being steered to, or
			// placed by this list) gives up: the chrome's say-so comes after the visit's own placing when the list mounts
			// anew for it (a phone's tab shown again).
			const revealOwns = visit !== undefined && (ready || s.placedHere === visit);
			const restoreEnd = !s.repeating && restoring === "end" && !revealOwns;
			// A visit that was interrupted before its message arrived still owes a jump after Back restores.
			if ((putBack || restoreEnd) && ready && !reveal.visit.resume && (fromChrome || s.revealReady))
				reveal.visit.placed();
			const target = ready && !putBack && !restoreEnd && s.revealReady ? current.indexOf(reveal.key!) : undefined;
			if (restoreEnd) {
				own(END);
				pin();
			} else if (target !== undefined) steer(target, reveal!.visit);
			else if (putBack) own(RESTORE);
			else {
				// The chrome's restore or a reveal over: the reader's place, or the end where the list stands at it.
				if (s.owner.kind === "restore" || s.owner.kind === "reveal") own(fromEnd(element) <= AT_END ? END : PLACE);
				if (s.owner.kind === "end") pin();
				else if (s.owner.kind === "place") keepPlace();
				rebase();
			}
			place();
			seek();
		},
		[keepPlace, own, pin, place, rebase, seek, steer],
	);

	/** Measures `rows` now; whether that changed the layout. */
	const measure = useCallback(
		(rows: readonly HTMLElement[]) => {
			let changed = false;
			for (const row of rows) {
				const box = row.getBoundingClientRect();
				if (take(row, box.height)) changed = true;
			}
			return changed;
		},
		[take],
	);

	// After every layout: measure the rows drawn (a hidden list measures nothing, its rows read 0), and draw again if that
	// changed the layout; then `afterLayout`.
	useLayoutEffect(() => {
		const s = state.current;
		const element = scroller.current;
		if (element === null) return;
		// A padding not laid out (no style sheet: jsdom) reads as no number: no room then.
		if (content.current !== null)
			s.origin = Number.parseFloat(getComputedStyle(content.current).paddingBlockStart) || 0;
		const entered = [...s.entered];
		s.entered.clear();
		// Every drawn row, not only those that entered: a row drawn before may have changed in this commit too, and the
		// observer would report it only after the rows were placed and the reader's row kept by its old height.
		const drawnRows = content.current?.querySelectorAll<HTMLElement>(":scope > [data-scroll-anchor]") ?? [];
		if (element.clientHeight > 0 && measure([...drawnRows])) redraw((n) => n + 1);
		afterLayout();
		// Measured again once the renders this commit's layout effects asked for are in, still before the frame paints: a
		// row's own layout effect may change its height there (Elanor's Show more clamps a long message so). Kept as first
		// read, a subagent's report at the end held its whole text's height until the observer's next callback, the range
		// moved off the row meanwhile and back on, measuring it whole again every few frames: the list flickered, blank.
		if (entered.length > 0)
			queueMicrotask(() => {
				if (scroller.current === null || scroller.current.clientHeight === 0) return;
				if (!measure(entered.filter((row) => row.isConnected))) return;
				redraw((n) => n + 1);
				afterLayout();
			});
	});

	/**
	 * The reader's scroll settled: the reserve put back and a held correction written, the end followed again, the
	 * reader's row taken.
	 */
	const settled = useCallback(() => {
		rebase();
		if (state.current.owner.kind === "end") pin();
		captureAnchor();
		place();
	}, [captureAnchor, pin, place, rebase]);

	// One observer per list: the drawn rows' heights, and the scroller's own size. A hidden scroller (no height: a phone
	// pane not shown) measures nothing (its rows would read 0) and draws nothing anew until it shows again.
	const observer = useMemo(() => {
		if (typeof ResizeObserver === "undefined") return undefined;
		const observing: ResizeObserver = new ResizeObserver((entries) => {
			const s = state.current;
			const element = scroller.current;
			if (element === null) return;
			const hidden = element.clientHeight === 0;
			if (hidden !== s.hidden) {
				s.hidden = hidden;
				redraw((n) => n + 1);
			}
			// Hidden, the rows report a size of 0: nothing is measured (nor drawn anew) until the list shows again.
			if (hidden) return;
			let changed = false;
			for (const entry of entries) {
				const row = entry.target as HTMLElement;
				// The viewport itself changed size (a pane resized, a phone's keyboard, the composer growing).
				if (row === element) {
					changed = true;
					continue;
				}
				// One box: a row is never fragmented. Its size is the layout's, as the commit's `getBoundingClientRect`
				// reads it.
				const box = entry.borderBoxSize[0]!;
				if (take(row, box.blockSize)) changed = true;
			}
			if (!changed) return;
			// Move the position by its owner and place the rows now, before this frame paints: a redraw renders in a task
			// after the paint, so a growing row would be painted below the viewport first. A drawn row's height moves
			// neither spacer (they stand for the rows outside the range); `place` draws again itself when the range
			// changes.
			afterLayout();
		});
		return observing;
	}, [afterLayout, take]);
	useEffect(() => () => observer?.disconnect(), [observer]);
	// Unmounted, nothing of the list waits: a queued frame would keep the list's callbacks, and through `latest` the props
	// and what they close over (after an apply, the code of the generation the list was rendered by), while the browser
	// holds its frames back.
	useEffect(
		() => () => {
			const s = state.current;
			if (s.owner.kind === "glide") s.owner.glide.stop();
			clearTimeout(s.stay);
			cancelAnimationFrame(s.steerFrame);
		},
		[],
	);

	// A row entering the DOM is measured by the commit's layout effect, then observed; one leaving it is no longer
	// observed (an observed element that left reports a size of 0).
	const observeRow = useCallback(
		(element: HTMLDivElement) => {
			const { entered } = state.current;
			entered.add(element);
			observer?.observe(element);
			return () => {
				entered.delete(element);
				observer?.unobserve(element);
			};
		},
		[observer],
	);

	// The reader's own input: their gesture (passive listeners: scrolling never waits on them).
	const attach = useCallback(
		(element: HTMLDivElement) => {
			scroller.current = element;
			latest.current.scrollerRef?.(element);
			observer?.observe(element);
			const s = state.current;
			const gesture = new ScrollGesture(settled, () => element.scrollTop !== s.lastTop, {
				frame: (callback) => {
					const frame = requestAnimationFrame(callback);
					return () => cancelAnimationFrame(frame);
				},
				now: () => performance.now(),
			});
			s.gesture = gesture;
			s.lastTop = element.scrollTop;
			const atEnd = () => fromEnd(element) <= AT_END;
			// The reader's own move stops a glide where it is, and where it stopped says whether the list follows the end
			// (the glide's own end, which would have said so, never comes).
			const reading = () => {
				if (s.owner.kind === "glide") own(atEnd() ? END : PLACE);
			};
			// The reader moving the list up, away from the end: it stops following at once, before a layout could pin the
			// end back under their move (the scroll event, which says so too, comes after it).
			const leaving = () => {
				if (s.owner.kind !== "end" || element.scrollHeight - element.clientHeight <= AT_END) return;
				own(PLACE);
			};
			// The element a finger went down on: a scroll that takes its row out of the DOM leaves the finger's events with
			// it, the lift too (it no longer reaches the list), so the lift is heard there as well.
			let touched: EventTarget | null = null;
			const untouch = () => {
				touched?.removeEventListener("touchend", lifted);
				touched?.removeEventListener("touchcancel", lifted);
				touched = null;
			};
			// A finger or the mouse lifted, at the end: the list follows it again.
			function lifted(): void {
				untouch();
				gesture.lift();
				if (s.owner.kind === "place" && atEnd()) own(END);
			}
			const wheeled = (event: Event) => {
				gesture.wheel();
				reading();
				readerTakes();
				if ((event as WheelEvent).deltaY < 0) leaving();
			};
			// A touch alone doesn't stop following (a tap on a button at the end); a finger moving the list up does.
			const listeners: [string, (event: Event) => void][] = [
				["wheel", wheeled],
				[
					"pointerdown",
					(event: Event) => {
						// Touches go by their touch events: a scrolling touch cancels its pointer.
						if ((event as PointerEvent).pointerType === "touch") return;
						gesture.press();
						reading();
					},
				],
				[
					"keydown",
					() => {
						gesture.wheel();
						reading();
					},
				],
				[
					"touchstart",
					(event: Event) => {
						gesture.press();
						s.touchY = fingerY(event) ?? 0;
						untouch();
						touched = event.target;
						if (touched !== element) {
							touched?.addEventListener("touchend", lifted, { passive: true });
							touched?.addEventListener("touchcancel", lifted, { passive: true });
						}
						reading();
					},
				],
				[
					"touchmove",
					(event: Event) => {
						readerTakes();
						const y = fingerY(event);
						if (y !== undefined && y > s.touchY + AT_END) leaving();
					},
				],
				["touchend", lifted],
				["touchcancel", lifted],
			];
			for (const [type, listener] of listeners) element.addEventListener(type, listener, { passive: true });
			// The mouse can be released outside the list (dragging its scroll bar), or its release never come (a context
			// menu opened, the window left mid-press).
			const released = (event: Event) => {
				if ((event as PointerEvent).pointerType !== "touch") lifted();
			};
			window.addEventListener("pointerup", released, { passive: true });
			window.addEventListener("pointercancel", released, { passive: true });
			window.addEventListener("blur", lifted, { passive: true });
			element.addEventListener("contextmenu", lifted, { passive: true });
			// The chrome starting to put the list back, or asking for a row: heard at once, not at the next layout.
			const marks = new MutationObserver(() => afterLayout(true));
			marks.observe(element, { attributes: true, attributeFilter: ["data-restoring", "data-scroll-wanted"] });
			return () => {
				marks.disconnect();
				untouch();
				gesture.dispose();
				s.gesture = undefined;
				cancelAnimationFrame(s.revealFrame);
				cancelAnimationFrame(s.steerFrame);
				s.holdGeneration++;
				dropHeld();
				s.visit = undefined;
				s.seeking?.abort.abort();
				s.seeking = undefined;
				s.wantedAlias = undefined;
				for (const [type, listener] of listeners) element.removeEventListener(type, listener);
				window.removeEventListener("pointerup", released);
				window.removeEventListener("pointercancel", released);
				window.removeEventListener("blur", lifted);
				element.removeEventListener("contextmenu", lifted);
				latest.current.scrollerRef?.(null);
				scroller.current = null;
			};
		},
		[observer, settled, own, afterLayout, dropHeld, readerTakes],
	);

	// A scroll: the reader's own (by any input: a wheel, a finger, a key, the scroll bar) ends a visit's reveal, and
	// leaves or reaches the end (the list's own writes, a glide's and the chrome's don't); the reader's row is taken
	// where it is now, and the rows placed at once: a jump draws the viewport's rows before the next paint.
	const onScroll = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		s.gesture?.scrolled();
		const ours = s.programmatic !== undefined && Math.abs(element.scrollTop - s.programmatic) <= 1;
		s.programmatic = undefined;
		const up = s.lastTop - element.scrollTop;
		// The rubber band past the end (Safari) settling back: not a move of the reader's away from it.
		const bounced = s.lastTop > element.scrollHeight - element.clientHeight;
		s.lastTop = element.scrollTop;
		if (s.pending !== 0 && pastEdge(s.pending)) flushHeld();
		// Within `AT_END` of the end, a move up is still the reader leaving it (read as at the end, the list followed it
		// again and pinned it under each step of the move, which jittered); only exactly at the end does it stay there.
		const atEnd = up > 0 && !bounced ? fromEnd(element) < 1 : fromEnd(element) <= AT_END;
		const reader = gestured() && !ours;
		if (reader) readerTakes();
		// A scroll back to where the list's last pin moved from undoes the pin (Safari's rubber band settling at the end
		// it started from, after a pin moved the end): pinned back, once nothing holds the position.
		const unpinned =
			!ours && !reader && s.pinnedFrom !== undefined && Math.abs(element.scrollTop - s.pinnedFrom) <= 1;
		// Only a move up leaves the end (p2's rule): a scroll down short of an end that grows meanwhile still follows.
		// Without the reader's input too (find in page, a focused row brought into view), past the browser's clamp of a
		// pixel or so as the end comes up.
		const leaves = !ours && !bounced && !unpinned && (reader ? up > 0 : up >= 2);
		if (s.owner.kind === "end" && !atEnd && unpinned) pin();
		else if (leaves && s.owner.kind === "end" && !atEnd) own(PLACE);
		else if (reader && s.owner.kind === "place" && atEnd) own(END);
		else if (s.owner.kind !== "end") captureAnchor();
		// A scroll without the reader's input (a script's, find in page) may rest in the reserve.
		if (!ours && !reader) rebase();
		if (place(reader && element.dataset.restoring === undefined && s.owner.kind !== "glide"))
			flushSync(() => redraw((n) => n + 1));
	};

	// A press glides to the end and follows it again; the button stays for a press and a release once there. A hidden
	// button (fading out) takes no press. The press keeps the focus where it was (`onPointerDown`), so a phone's
	// keyboard stays open.
	const goToEnd = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || !away) return;
		setStaying(true);
		clearTimeout(s.stay);
		const visit = latest.current.reveal?.visit;
		if (visit !== undefined && !visit.isPlaced()) visit.placed();
		dropHeld();
		const glide = glideToEnd(element, write, () => {
			own(END);
			pin();
			const stay =
				tokenMs(element, "--semantic-transition-movement-press-duration") +
				tokenMs(element, "--semantic-transition-movement-release-duration");
			s.stay = setTimeout(() => setStaying(false), stay);
		});
		own({ kind: "glide", glide });
	};

	// A to-end button fading out with the focus hands it to the list, so the focus isn't lost to the page.
	useEffect(() => {
		if (!shown && toEnd.current !== null && toEnd.current === document.activeElement)
			scroller.current?.focus({ preventScroll: true });
	}, [shown]);

	return (
		<div className={`${styles.list} ${column.host}`}>
			{/* Focusable by script, so the to-end button can hand it the focus and the keys then scroll it. */}
			<div
				className={styles.scroller}
				data-transcript-scroller=""
				data-follows-end=""
				ref={attach}
				tabIndex={-1}
				onScroll={onScroll}
			>
				{/* Select all's region (`data-selectable`): the rows drawn, the list being virtual. */}
				<div ref={content} className={`${styles.content} ${column.column}`} data-selectable="">
					<div ref={topSpacer} style={{ height: s.reserve + layout.offset(first) }} data-transcript-spacer="top" />
					{rows.slice(first, end).map((row, at) => {
						if (s.hidden && !s.shownKeys.has(row.key)) return null;
						const anchor = layout.keys[first + at]!;
						const alias = first + at === aliasIndex ? wantedAlias : undefined;
						const reveal = props.reveal?.key === anchor ? props.reveal : undefined;
						return (
							<div
								key={row.key}
								data-row-key={row.key}
								data-reveal-entry={reveal?.visit.entry}
								data-scroll-anchor={anchor}
								ref={observeRow}
								className={alias === undefined ? styles.row : `${styles.row} ${styles.rowWithAlias}`}
							>
								{alias === undefined ? null : (
									<span aria-hidden="true" className={styles.anchorAlias} data-scroll-anchor={alias} />
								)}
								{props.renderRow(row, reveal?.visit)}
							</div>
						);
					})}
					<div style={{ height: total - layout.offset(end) }} data-transcript-spacer="bottom" />
				</div>
				<div ref={endRoom} aria-hidden="true" data-transcript-spacer="end-room" />
			</div>
			<div className={styles.fade} aria-hidden="true" />
			<div className={styles.actions}>
				{/* Always there, so it fades and scales in and out; out of the tab order while hidden. */}
				<span className={styles.toEnd} data-transcript-to-end="" data-shown={shown ? "" : undefined}>
					<IconButton
						ref={toEnd}
						aria-label={props.toEndLabel}
						density="default"
						hierarchy="secondary"
						tabIndex={shown ? 0 : -1}
						onClick={goToEnd}
						onPointerDown={(event) => event.preventDefault()}
					>
						<ArrowDownwardIcon />
					</IconButton>
				</span>
			</div>
		</div>
	);
}

/** The drawn row of `rowsBox` that holds `element`. */
function rowOf(rowsBox: Element, element: Element): Element | undefined {
	let row: Element | null = element;
	while (row !== null && row.parentElement !== rowsBox) row = row.parentElement;
	return row ?? undefined;
}

/** `row`'s top on screen, from the top of the scroller's viewport. */
function screenTop(scroller: Element, row: Element): number {
	return row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

/** Whether `animation` moves an element's height (a row's own motion, which the end holds for). */
function resizes(animation: Animation): boolean {
	if (animation.playState !== "running" || !(animation.effect instanceof KeyframeEffect)) return false;
	return animation.effect.getKeyframes().some((frame) => "blockSize" in frame || "height" in frame);
}

/** The range drawn and the one before it. */
type Drawn = {
	readonly range: readonly [number, number];
	readonly previous: readonly [number, number];
};

/** What `drawnOf` reads of the list's state. */
type DrawnState = Drawn & {
	readonly layout: Layout | undefined;
	readonly owner: Owner;
	readonly positions: readonly Position[];
	readonly view: number;
	readonly hidden: boolean;
};

/**
 * What `layout` draws from `state` (laid out by `state.layout`): rows came or went (a commit, an earlier page), the rows
 * around where the reader is meant to be (`intendedTop`), so the reader's row stays drawn and a page arriving above
 * draws a viewport, not the page. Hidden, or before the list knows its height, the rows drawn, by key: a hidden list
 * draws nothing anew (its rows would measure 0).
 */
function drawnOf(state: DrawnState, layout: Layout): Drawn {
	const before = state.layout;
	if (before === undefined || before === layout) return { range: state.range, previous: state.previous };
	const top = intendedTop(state, layout);
	if (top === undefined || state.view === 0 || state.hidden)
		return { range: remap(state.range, before, layout), previous: remap(state.previous, before, layout) };
	const range = layout.range(top - OVERSCAN * state.view, top + (1 + OVERSCAN) * state.view);
	return { range, previous: range };
}

/**
 * `range`, indexes of `from`'s rows, as indexes of the same rows in `to`, by key: from the first to the last of them
 * still there, so no row comes in that wasn't drawn (a streaming row replaced under a new key stays out); none when
 * none is.
 */
function remap(range: readonly [number, number], from: Layout, to: Layout): readonly [number, number] {
	let first: number | undefined;
	for (let i = range[0]; i < range[1] && first === undefined; i++) first = to.indexOf(from.keys[i]!);
	let last: number | undefined;
	for (let i = range[1] - 1; i >= range[0] && last === undefined; i--) last = to.indexOf(from.keys[i]!);
	return first === undefined || last === undefined || last < first ? [0, 0] : [first, last + 1];
}

/**
 * Where the viewport's top is meant to be in `layout`: the end the list follows, or by the reader's row and offset (the
 * first of the rows kept that `layout` still holds).
 */
function intendedTop(state: DrawnState, layout: Layout): number | undefined {
	if (state.owner.kind === "end") return layout.total - state.view;
	for (const position of state.positions) {
		const index = layout.indexOf(position.key);
		if (index !== undefined) return layout.offset(index) + position.offset;
	}
	return undefined;
}

/**
 * The row `anchor` was taken from as drawn now in `rowsBox` (laid out by `layout`): the row drawn under its anchor in
 * `layout` (by that anchor or an alias of it), its own element where that still is; none where it isn't drawn.
 */
function drawnRow(anchor: Anchor, rowsBox: HTMLElement, layout: Layout): HTMLElement | undefined {
	const index = layout.indexOf(anchor.key);
	if (index === undefined) return undefined;
	const key = layout.keys[index]!;
	if (anchor.element.isConnected && anchor.element.dataset.scrollAnchor === key) return anchor.element;
	for (const row of rowsBox.children) if ((row as HTMLElement).dataset.scrollAnchor === key) return row as HTMLElement;
	return undefined;
}

/** How far `element`'s scroll position is from its end. */
function fromEnd(element: HTMLElement): number {
	return element.scrollHeight - element.clientHeight - element.scrollTop;
}

/** `range` within `length` rows. */
function clampRange(range: readonly [number, number], length: number): readonly [number, number] {
	const end = Math.min(range[1], length);
	return [Math.min(range[0], end), end];
}

/** The first finger's height of a touch event; none for an event without fingers (a synthetic one carries none). */
function fingerY(event: Event): number | undefined {
	// Feature detection: an event dispatched as a plain `Event` has no `touches`.
	return "touches" in event ? (event as TouchEvent).touches[0]?.clientY : undefined;
}
