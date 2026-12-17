// The transcript's virtual list: only the rows within 1.5 viewports of the viewport are in the DOM, between spacers.
// A row is measured in the commit that draws it, before the rows are placed again: drawn above the viewport, its
// height's difference from its estimate moves the scroll position, and a place read against the estimate would draw
// another range, whose change moves the position back, and so on within the commit. One `ResizeObserver` measures later
// changes and follows the end or keeps the anchor in its callback, before the frame paints. Scroll positions count from
// the top, so content arriving below the reader needs no correction.
//
// The list holds no room at its end: a row that gets shorter brings the rows below it up. What a running turn keeps
// steady is its own line's (the thought below a run's line only grows while the run goes on, and the answer replacing
// it takes its height: `rows/activity-row.tsx`, `in-place.ts`). Held at the list's end, room for every row that ever
// shrank stood as blank below the rows for the rest of the turn. The estimator learns from a row's first measurement
// only: a running line changes height at every step, and each change taken as a sample made the rows never drawn
// estimate too tall.
//
// Content changing above the reader keeps the first visible row in place: the browser's `overflow-anchor` (the spacers
// and the first row are never anchors), else by hand (Safari; Chromium at the first pixel, where it keeps none): a
// transform of the rows while a finger is down, a fling runs or a wheel scrolls (its momentum too), written to
// `scrollTop` at rest: a finger lifted without a scroll writes it at once, one that scrolled once the list is quiet
// (`scrollend`, or a wheel's rest without a scroll where no `scrollend` comes). The reader moving the list up (a wheel, a
// finger) stops following the end at once, so no layout pins the end back under their move. A range change that would drop exactly the rows the last one added keeps them (no oscillation at
// an edge). A hidden list measures nothing.
//
// A restore at Back, Forward or a reload (page.md, "Back keeps your own scrollers too") away from the end is the
// reader's place, so the list stops following the end instead of pinning it back. A missing committed row is loaded by
// its anchor, and the list says where it lies, so the chrome scrolls there.

import { IconButton } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import column from "../column.module.css";
import { type Glide, glideToEnd, tokenMs } from "./glide.ts";
import { Layout } from "./layout.ts";
import styles from "./virtual-list.module.css";

/** How far beyond the viewport rows are drawn, in viewports, each way. */
const OVERSCAN = 1.5;
/** Within this many viewports of the loaded start, earlier entries load. */
const EARLIER_WITHIN = 3;
/** Within this many pixels of the end, the reader is at the end. */
const AT_END = 4;

/** A wheel's scroll rests once no wheel event came for this many milliseconds. */
const WHEEL_REST = 150;

/** What the list draws and reports. */
type Reveal = {
	readonly visit: { readonly entry: number; readonly resume: boolean; isPlaced(): boolean; placed(): void };
	readonly key: string | undefined;
};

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
	/** Put this committed row in view once, using the list's estimated then measured positions. */
	readonly reveal?: Reveal | undefined;
	/** The to-end button's name ("Scroll to the end"). */
	readonly toEndLabel: string;
	/** The element the list scrolls (for observers that need it as their root). */
	readonly scrollerRef?: (element: HTMLDivElement | null) => void;
};

/**
 * Whether the page's chrome is putting the scroller back to a place the reader left it at, away from the end (Back,
 * Forward, a reload: it carries `data-restoring` meanwhile, `"end"` where the reader left it at its end, which the list
 * follows anyway; page.md "A list keeps its reader's row"): the reader's place, as if they scrolled there, so the list
 * neither follows the end nor keeps its first row by hand meanwhile (the chrome places it).
 */
function puttingBack(element: HTMLElement): boolean {
	const restoring = element.dataset.restoring;
	return restoring !== undefined && restoring !== "end";
}

/** Where the first visible row was: its key and its top relative to the scroll position. */
type Anchor = { readonly key: string; readonly top: number };

/** The virtual list (see the file's head). */
export function VirtualList<R extends { readonly key: string }>(props: VirtualListProps<R>) {
	const { rows, heights, estimate, anchorOf, anchorAliasOf } = props;
	const scroller = useRef<HTMLDivElement | null>(null);
	const content = useRef<HTMLDivElement | null>(null);
	const toEnd = useRef<HTMLButtonElement | null>(null);
	const [, redraw] = useState(0);
	// `away`: the reader scrolled away from the end; `staying`: the to-end button stays after its glide arrived.
	const [away, setAway] = useState(false);
	const [staying, setStaying] = useState(false);
	const shown = away || staying;
	const state = useRef({
		following: true,
		/** The to-end button's glide under way: the end isn't pinned meanwhile. */
		glide: undefined as Glide | undefined,
		stay: 0 as ReturnType<typeof setTimeout> | 0,
		range: [0, 0] as readonly [number, number],
		previous: [0, 0] as readonly [number, number],
		/** The layout `range` and `previous` index. */
		layout: undefined as Layout | undefined,
		anchor: undefined as Anchor | undefined,
		pending: 0,
		origin: 0,
		touching: false,
		/** The finger's height as it went down: a finger moving down scrolls the list up, away from the end. */
		touchY: 0,
		/** The scroll position at the last scroll event: a reader's scroll up from there never reaches the end. */
		lastTop: 0,
		/** The list scrolled since the finger went down: a lift without one writes its correction at once. */
		scrolledSinceTouch: false,
		/** Writes a correction held as a transform once the list is quiet after a gesture (`scrollend` may not come). */
		quiet: 0 as ReturnType<typeof setTimeout> | 0,
		/** A wheel's scroll goes on (Safari: its momentum too): the anchor is kept as a transform until it rests. */
		wheeling: false,
		wheelRest: 0 as ReturnType<typeof setTimeout> | 0,
		/** The reader moves the list (a wheel, a finger, a key, the scroll bar) until the scroll comes to rest. */
		user: false,
		/** The last scroll was ours (a pin, a glide's step, a kept anchor), not the reader's or the browser's. */
		ours: false,
		hidden: false,
		frame: 0,
		/** Where our last scroll moved to, until its scroll event came; none: no scroll of ours is outstanding. */
		programmatic: undefined as number | undefined,
		/** The rows that entered the DOM since the last layout effect: it measures them. */
		entered: new Set<HTMLElement>(),
		visit: undefined as Reveal["visit"] | undefined,
		/** The visit this list placed its message for: a restore to the end coming after it doesn't take its place. */
		placedHere: undefined as Reveal["visit"] | undefined,
		repeating: false,
		revealReady: false,
		revealFrame: 0,
		seeking: undefined as { key: string; abort: AbortController } | undefined,
		wantedAlias: undefined as string | undefined,
	});
	const latest = useRef(props);
	// Feature detection: the browser keeps the anchor itself where it has `overflow-anchor` (not Safari).
	const byHand = useMemo(() => !CSS.supports("overflow-anchor", "auto"), []);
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
		s.layout = layout;
	});

	/** The rows to draw for the scroll position now, and whether earlier entries are wanted. */
	const place = useCallback((reading = false) => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || s.hidden) return;
		const current = layoutRef.current;
		const view = element.clientHeight;
		// Where the reader is in the rows: the scroll position and what a finger's held correction moved, less the
		// column's room above its first row.
		const top = element.scrollTop + s.pending - s.origin;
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
			// Never the first row: it stays first as an earlier page arrives below it (the transcript's edge), so a reader
			// at the top would stay at the top of the new page, which loads the next one, up to the conversation's start.
			const first = Math.max(current.rowAt(top), Math.min(1, current.length - 1));
			s.anchor = { key: current.keys[first]!, top: current.offset(first) - top };
		}
		const { deferEarlier, onEarlier, reveal } = latest.current;
		if (
			(!deferEarlier || reading) &&
			(reveal === undefined || reveal.visit.isPlaced()) &&
			element.dataset.scrollWanted === undefined &&
			(top < EARLIER_WITHIN * view || (s.following && current.total - view < view))
		)
			onEarlier();
	}, []);

	const pin = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		// The end is a place of its own: a correction held as a transform (`keep`) would leave the rows off it.
		if (s.pending !== 0) {
			s.pending = 0;
			if (content.current !== null) content.current.style.transform = "";
		}
		const end = element.scrollHeight - element.clientHeight;
		if (element.scrollTop !== end) {
			state.current.programmatic = end;
			element.scrollTop = end;
		}
	}, []);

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
	 * Moves the scroll position by `delta` so the anchor stays: at once, or as a transform while a finger is down or a
	 * wheel's scroll goes on. Safari scrolls on its own thread: a position written meanwhile is undone by the scroll's
	 * next step, which goes on from where it was, so the rows jump by the correction and back.
	 */
	const keep = useCallback((delta: number) => {
		const s = state.current;
		const element = scroller.current;
		if (delta === 0 || element === null) return;
		if (s.touching || s.wheeling) {
			s.pending += delta;
			if (content.current !== null) content.current.style.transform = `translateY(${-s.pending}px)`;
			return;
		}
		s.programmatic = element.scrollTop + delta;
		element.scrollTop += delta;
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
		const at = String(Math.round(current.offset(index) + state.current.origin));
		if (element.dataset.scrollWantedAt !== at) element.dataset.scrollWantedAt = at;
	}, []);

	/** Follows the end, or keeps the first visible row where the rows above changed; then places the rows. */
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
				cancelAnimationFrame(s.revealFrame);
				// Give Chrome's parent layout effect or scroller observer a chance to start a saved restore first.
				if (visit !== undefined)
					s.revealFrame = requestAnimationFrame(() => {
						s.revealReady = true;
						redraw((n) => n + 1);
					});
			}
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
			if (putBack || restoreEnd) {
				// A visit that was interrupted before its message arrived still owes a jump after Back restores.
				if (ready && !reveal.visit.resume && (fromChrome || s.revealReady)) reveal.visit.placed();
				s.glide?.stop();
				s.glide = undefined;
			}
			const target = ready && !putBack && !restoreEnd && s.revealReady ? current.indexOf(reveal.key!) : undefined;
			if (restoreEnd) {
				s.following = true;
				setAway(false);
				pin();
			} else if (target !== undefined && element.clientHeight > 0) {
				s.following = false;
				s.glide?.stop();
				s.glide = undefined;
				s.user = false;
				// A correction held as a transform belongs to the place left: the reveal writes its own position.
				if (s.pending !== 0) {
					s.pending = 0;
					if (content.current !== null) content.current.style.transform = "";
				}
				const view = element.clientHeight;
				const top = Math.max(
					0,
					Math.min(current.offset(target) + s.origin - view / 4, element.scrollHeight - view),
				);
				if (element.scrollTop !== top) {
					s.programmatic = top;
					element.scrollTop = top;
				}
				// A first placement may have used estimates for unmounted rows. Finish after the target's band is drawn.
				const away = element.scrollHeight - view - element.scrollTop > AT_END;
				if (target >= s.range[0] && target < s.range[1]) {
					visit?.placed();
					s.placedHere = visit;
					s.following = !away;
				}
				setAway(away);
			} else if (s.following && s.glide === undefined && putBack) {
				s.following = false;
				setAway(true);
			} else if (s.following && s.glide === undefined) pin();
			// The browser keeps no anchor at the scroller's first pixel (Chromium): kept by hand there too.
			else if ((byHand || element.scrollTop <= 0) && s.anchor !== undefined && !putBack) {
				const index = current.indexOf(s.anchor.key);
				if (index !== undefined)
					keep(current.offset(index) - (element.scrollTop + s.pending - s.origin) - s.anchor.top);
			}
			place();
			seek();
		},
		[byHand, keep, pin, place, seek],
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

	// After every layout: measure the rows that entered the DOM (a hidden list measures nothing, its rows read 0), and
	// draw again if that changed the layout; then `afterLayout`.
	useLayoutEffect(() => {
		const s = state.current;
		const element = scroller.current;
		if (element === null) return;
		// The column's room above its first row (the fade's height): where the rows' offsets start in the scroller.
		if (content.current !== null) s.origin = Number.parseFloat(getComputedStyle(content.current).paddingBlockStart);
		const entered = [...s.entered];
		s.entered.clear();
		if (element.clientHeight > 0 && measure(entered)) redraw((n) => n + 1);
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

	/** Calls `then` once the list had no scroll for a wheel's rest, unless a finger or a wheel moves it then. */
	const quietThen = useCallback((then: () => void) => {
		const s = state.current;
		clearTimeout(s.quiet);
		s.quiet = setTimeout(() => {
			if (!s.touching && !s.wheeling) then();
		}, WHEEL_REST);
	}, []);

	/** Writes a transform held while a finger was down to the scroll position. */
	const settle = useCallback(() => {
		const s = state.current;
		const element = scroller.current;
		if (s.pending === 0 || element === null) return;
		const delta = s.pending;
		s.pending = 0;
		if (content.current !== null) content.current.style.transform = "";
		s.programmatic = element.scrollTop + delta;
		element.scrollTop += delta;
		// The rows drawn were placed with the held correction: placed again now, as the write may scroll nothing (the
		// position at its end already, where the write is cut), and then no scroll event places them.
		place();
	}, [place]);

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
			// Follow the end (or keep the anchor) and place the rows now, before this frame paints: a redraw renders in a
			// task after the paint, so a growing row would be painted below the viewport first. A drawn row's height
			// moves neither spacer (they stand for the rows outside the range); `place` draws again itself when the range
			// changes.
			afterLayout();
		});
		return observing;
	}, [afterLayout, take]);
	useEffect(() => () => observer?.disconnect(), [observer]);
	// Unmounted, nothing of the list waits: a queued placing frame would keep `place`, and through `latest` the props and
	// what they close over (after an apply, the code of the generation the list was rendered by), while the browser holds
	// its frames back.
	useEffect(
		() => () => {
			state.current.glide?.stop();
			clearTimeout(state.current.stay);
			cancelAnimationFrame(state.current.frame);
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

	// The reader's own input marks a scroll as theirs until it rests (passive listeners: scrolling never waits on them).
	const attach = useCallback(
		(element: HTMLDivElement) => {
			scroller.current = element;
			latest.current.scrollerRef?.(element);
			observer?.observe(element);
			const s = state.current;
			// The reader's own move stops a glide where it is, and where it stopped says whether the list follows the end
			// (the glide's own end, which would have said so, never comes).
			const reading = () => {
				s.user = true;
				if (s.glide === undefined) return;
				s.glide.stop();
				s.glide = undefined;
				const atEnd = element.scrollHeight - element.clientHeight - element.scrollTop <= AT_END;
				s.following = atEnd;
				setAway(!atEnd);
				clearTimeout(s.stay);
				setStaying(false);
			};
			// The reader moving the list up, away from the end: it stops following at once, before a layout could pin the
			// end back under their move (the scroll event, which says so too, comes after it).
			const leaving = () => {
				if (!s.following || s.glide !== undefined) return;
				if (element.scrollHeight - element.clientHeight <= AT_END) return;
				s.following = false;
				setAway(true);
			};
			// A finger lifted, or its gesture taken by the browser (`touchcancel`): the move held by hand is written, at
			// once when the finger scrolled nothing (no scroll, so no `scrollend`, would come), else once the list is
			// quiet (its momentum done), also where `scrollend` never comes.
			const lifted = () => {
				s.touching = false;
				if (!s.scrolledSinceTouch || !("onscrollend" in window)) settle();
				else quietThen(settle);
			};
			// A wheel's scroll rests once no wheel event came for a while (Safari sends its momentum's as wheel events
			// too). Not at `scrollend`: Safari's comes between a finger's lift and its momentum, whose next step undoes
			// a write then.
			const wheeled = (event: Event) => {
				reading();
				if ((event as WheelEvent).deltaY < 0) leaving();
				if (!byHand) return;
				s.wheeling = true;
				clearTimeout(s.wheelRest);
				s.wheelRest = setTimeout(() => {
					s.wheeling = false;
					settle();
				}, WHEEL_REST);
			};
			const listeners: [string, (event: Event) => void][] = [
				["wheel", wheeled],
				["pointerdown", reading],
				["keydown", reading],
				[
					"touchstart",
					(event: Event) => {
						s.touching = true;
						s.scrolledSinceTouch = false;
						s.touchY = fingerY(event) ?? 0;
						reading();
					},
				],
				[
					"touchmove",
					(event: Event) => {
						const y = fingerY(event);
						if (y !== undefined && y > s.touchY + AT_END) leaving();
					},
				],
				["touchend", lifted],
				["touchcancel", lifted],
				[
					"scrollend",
					() => {
						if (s.touching || s.wheeling) return;
						// Our scroll ending doesn't end the reader's move: under load a pin's scroll and its end come after
						// the reader's wheel event, and the wheel's own scroll after them.
						if (!s.ours) s.user = false;
						settle();
					},
				],
			];
			for (const [type, listener] of listeners) element.addEventListener(type, listener, { passive: true });
			// The chrome starting to put the list back, or asking for a row: heard at once, not at the next layout.
			const marks = new MutationObserver(() => afterLayout(true));
			marks.observe(element, { attributes: true, attributeFilter: ["data-restoring", "data-scroll-wanted"] });
			return () => {
				marks.disconnect();
				cancelAnimationFrame(s.frame);
				cancelAnimationFrame(s.revealFrame);
				clearTimeout(s.wheelRest);
				clearTimeout(s.quiet);
				s.wheeling = false;
				s.visit = undefined;
				s.seeking?.abort.abort();
				s.seeking = undefined;
				s.wantedAlias = undefined;
				for (const [type, listener] of listeners) element.removeEventListener(type, listener);
				latest.current.scrollerRef?.(null);
				scroller.current = null;
			};
		},
		[observer, settle, quietThen, afterLayout, byHand],
	);

	const onScroll = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		// Only the reader's own moves say where they want to be, and the chrome putting the reader's place back (`putBack`):
		// ours (a glide's too), and the browser's anchoring as rows grow, don't.
		s.ours = s.programmatic !== undefined && Math.abs(element.scrollTop - s.programmatic) <= 1;
		s.programmatic = undefined;
		if (s.touching) s.scrolledSinceTouch = true;
		// A correction still held once the finger lifted waits for the list to be quiet (its momentum done).
		else if (s.pending !== 0 && !s.wheeling) quietThen(settle);
		// A wheel's scroll held as a transform that reached an edge is written now, before the end is read: at the top, the
		// rows the transform moved above it can't be scrolled to until it is (the edge stops the scroll anyway); at the end
		// of the rows, which the transform moved up by the rows grown above, the scroll would go on past them into blank
		// (seen: a screen of blank while scrolling down to a subagent's report, until the wheel rested).
		const end = element.scrollHeight - element.clientHeight;
		if (s.wheeling && s.pending > 0 && (element.scrollTop <= 0 || element.scrollTop + s.pending >= end)) settle();
		// Within `AT_END` of the end, a move up is still the reader leaving it (their wheel event said so already): read as
		// at the end, the list followed it again and pinned it under each step of the move, which jittered. Only exactly at
		// the end (the content shrank under them) does a move up stay there.
		const up = element.scrollTop < s.lastTop;
		s.lastTop = element.scrollTop;
		const atEnd = up ? end - element.scrollTop < 1 : end - element.scrollTop <= AT_END;
		const putBack = puttingBack(element);
		if ((s.user || putBack) && s.glide === undefined && !s.ours && s.following !== atEnd) {
			s.following = atEnd;
			setAway(!atEnd);
			if (!atEnd) {
				clearTimeout(s.stay);
				setStaying(false);
			}
		}
		// Neither the reader's move nor ours took the list off the end it follows: put back now, as no layout may come to
		// pin it (Safari's rubber band settling at the end it started from after a pin moved the end, at a turn's end).
		else if (s.following && !atEnd && !s.user && !s.ours && s.glide === undefined && !s.touching && !s.wheeling)
			pin();
		cancelAnimationFrame(s.frame);
		const reading = s.user && !s.ours && element.dataset.restoring === undefined && s.glide === undefined;
		const visit = latest.current.reveal?.visit;
		s.frame = requestAnimationFrame(() => place(reading && latest.current.reveal?.visit === visit));
	};

	// A press glides to the end and follows it again; the button stays for a press and a release once there. A hidden
	// button (fading out) takes no press. The press keeps the focus where it was (`onPointerDown`), so a phone's
	// keyboard stays open.
	const goToEnd = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || !away) return;
		s.following = true;
		s.user = false;
		setAway(false);
		setStaying(true);
		clearTimeout(s.stay);
		s.glide?.stop();
		s.glide = glideToEnd(
			element,
			(top) => {
				s.programmatic = top;
				element.scrollTop = top;
			},
			() => {
				s.glide = undefined;
				pin();
				const stay =
					tokenMs(element, "--semantic-transition-movement-press-duration") +
					tokenMs(element, "--semantic-transition-movement-release-duration");
				s.stay = setTimeout(() => setStaying(false), stay);
			},
		);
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
				style={byHand ? { overflowAnchor: "none" } : undefined}
			>
				{/* Select all's region (`data-selectable`): the rows drawn, the list being virtual. */}
				<div ref={content} className={`${styles.content} ${column.column}`} data-selectable="">
					<div className={styles.spacer} style={{ height: layout.offset(first) }} data-transcript-spacer="top" />
					{rows.slice(first, end).map((row, at) => {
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
								className={`${styles.row}${first + at === 0 ? ` ${styles.firstRow}` : ""}${alias === undefined ? "" : ` ${styles.rowWithAlias}`}`}
							>
								{alias === undefined ? null : (
									<span aria-hidden="true" className={styles.anchorAlias} data-scroll-anchor={alias} />
								)}
								{props.renderRow(row, reveal?.visit)}
							</div>
						);
					})}
					<div
						className={styles.spacer}
						style={{ height: total - layout.offset(end) }}
						data-transcript-spacer="bottom"
					/>
				</div>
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

/** The range drawn and the one before it. */
type Drawn = {
	readonly range: readonly [number, number];
	readonly previous: readonly [number, number];
};

/**
 * What `layout` draws from `state` (laid out by `state.layout`): rows came or went (a commit, an earlier page), the
 * range keeps its rows, by key, so the rows drawn stay the same and the browser's anchor (one of them) stays in the DOM.
 */
function drawnOf(state: Drawn & { readonly layout: Layout | undefined }, layout: Layout): Drawn {
	const before = state.layout;
	if (before === undefined || before === layout) return { range: state.range, previous: state.previous };
	return { range: remap(state.range, before, layout), previous: remap(state.previous, before, layout) };
}

/** `range`, indexes of `from`'s rows, as indexes of the same rows in `to` (by key; a row gone keeps its index). */
function remap(range: readonly [number, number], from: Layout, to: Layout): readonly [number, number] {
	if (range[1] <= range[0]) return range;
	const first = to.indexOf(from.keys[range[0]]!) ?? range[0];
	const last = to.indexOf(from.keys[range[1] - 1]!) ?? range[1] - 1;
	return last >= first ? [first, last + 1] : [first, first + (range[1] - range[0])];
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
