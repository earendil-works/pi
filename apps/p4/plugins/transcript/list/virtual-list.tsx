// The transcript's virtual list: only the rows overlapping the viewport and 1.5 viewports each way are in the DOM,
// between two spacers; the rest are heights in the `Layout`, measured once drawn (kept per conversation) or estimated.
// A row is measured in the commit that draws it, before the rows are placed again: drawn above the viewport, its
// height's difference from its estimate moves the scroll position (the browser's anchor), and a place read against the
// estimate would draw another range without it, whose change moves the position back, and so on within the commit. One
// `ResizeObserver` measures the drawn rows' changes after that, and follows the end or keeps the anchor in its
// callback, before the frame paints. Scroll positions count from the top, so content arriving below the reader needs no
// correction. At the end the list follows the end as rows grow; scrolling away stops following (the `away` state), and
// the to-end button over the list's lower edge glides it back (`glide.ts`), staying for a press's time after it arrived
// (Max's Transcript spec, "Going back to the end"). While the turn goes on (`holding`: the agent works, or a text on
// screen is still written in), the end holds its measured room below the rows (a row replaced by a shorter one, a
// shorter thought after a longer one, leaves room the next content fills, so nothing below moves; an estimate never
// holds room; rows removed with none arriving, queued messages taken back, give their room back); once the turn is
// over the room closes as a disclosure does, the rows at the end coming down with it (Max's Ticker spec). Content changing above the reader keeps the first
// visible row in place: the browser's `overflow-anchor` where it has it (the spacers are never anchors), else by hand
// (Safari): held as a transform of the rows while a finger is down or a fling runs, written to `scrollTop` at rest. A
// range change that would drop exactly the rows the last one added keeps them (no oscillation at an edge). A hidden
// list (a phone pane not shown) measures nothing. The chrome puts the scroller back where the reader left it at Back,
// Forward and a reload (page.md, "Back keeps your own scrollers too"): a restore away from the end is the reader's
// place, so the list stops following the end instead of pinning it back (`puttingBack`). A row the chrome puts it back by
// that the list hasn't loaded (`data-scroll-wanted`: after a reload, or once the conversation's hold let go) is loaded,
// earlier pages one after another, and the list says where it lies (`data-scroll-wanted-at`), so the chrome scrolls
// there and then places the row drawn (`seek`).

import { IconButton } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Glide, glideToEnd, tokenMs } from "./glide.ts";
import { Layout } from "./layout.ts";
import styles from "./virtual-list.module.css";

/** How far beyond the viewport rows are drawn, in viewports, each way. */
const OVERSCAN = 1.5;
/** Within this many viewports of the loaded start, earlier entries load. */
const EARLIER_WITHIN = 3;
/** Within this many pixels of the end, the reader is at the end. */
const AT_END = 4;

/** What the list draws and reports. */
export type VirtualListProps<R extends { readonly key: string }> = {
	readonly rows: readonly R[];
	/** The conversation's kept heights (measured rows, by key), written as rows are measured. */
	readonly heights: Map<string, number>;
	/** A row's height before it is measured. */
	readonly estimate: (row: R) => number;
	/** A row was measured. */
	readonly measured: (row: R, height: number) => void;
	/** Draws a row (memoized by the row: an unchanged row is the same object). */
	readonly renderRow: (row: R) => ReactNode;
	/** The turn goes on (the agent works, a text is still written in): the end holds its room. */
	readonly holding: boolean;
	/** Earlier entries are wanted: the reader is near the loaded start, or there is less than a viewport above. */
	readonly onEarlier: () => void;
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
	const { rows, heights, estimate } = props;
	const scroller = useRef<HTMLDivElement | null>(null);
	const content = useRef<HTMLDivElement | null>(null);
	const held = useRef<HTMLDivElement | null>(null);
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
		held: 0,
		/** The end's held room as last drawn (the bottom spacer's part past the rows). */
		room: 0,
		pending: 0,
		origin: 0,
		touching: false,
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
	});
	const latest = useRef(props);
	// Feature detection: the browser keeps the anchor itself where it has `overflow-anchor` (not Safari).
	const byHand = useMemo(() => !CSS.supports("overflow-anchor", "auto"), []);
	const layout = useMemo(
		() =>
			new Layout(
				rows.map((row) => row.key),
				(key, index) => heights.get(key) ?? estimate(rows[index]!),
			),
		[rows, heights, estimate],
	);
	const layoutRef = useRef(layout);
	// What this render draws, from the state as it is now; the commit writes it to the state from the state as it is
	// then (a frame's placing may have moved the range meanwhile), so a render React drops changes nothing.
	const s = state.current;
	const total = layout.total;
	const drawn = drawnOf(s, layout, props.holding);
	const [first, end] = clampRange(drawn.range, layout.length);
	// What the callbacks below read (a frame's placing, the observer's measuring, a press), and the state as drawn,
	// written after each commit before the measuring effect below: a render React drops never reaches them.
	useLayoutEffect(() => {
		latest.current = props;
		layoutRef.current = layout;
		const committed = drawnOf(s, layout, props.holding);
		s.range = committed.range;
		s.previous = committed.previous;
		s.held = committed.held;
		s.room = committed.room;
		s.layout = layout;
	});

	/** The rows to draw for the scroll position now, and whether earlier entries are wanted. */
	const place = useCallback(() => {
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
			const first = current.rowAt(top);
			s.anchor = { key: current.keys[first]!, top: current.offset(first) - top };
		}
		if (top < EARLIER_WITHIN * view || (s.following && current.total - view < view)) latest.current.onEarlier();
	}, []);

	const pin = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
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
		const key = row.dataset.rowKey!;
		const index = current.indexOf(key);
		if (index === undefined) return false;
		kept.set(key, height);
		if (!current.setHeight(index, height)) return false;
		measured(shown[index]!, height);
		return true;
	}, []);

	/** Moves the scroll position by `delta` so the anchor stays: at once, or as a transform while a finger is down. */
	const keep = useCallback((delta: number) => {
		const s = state.current;
		const element = scroller.current;
		if (delta === 0 || element === null) return;
		if (s.touching) {
			s.pending += delta;
			if (content.current !== null) content.current.style.transform = `translateY(${-s.pending}px)`;
			return;
		}
		s.programmatic = element.scrollTop + delta;
		element.scrollTop += delta;
	}, []);

	/**
	 * Answers the row the chrome wants to put the list back by (`data-scroll-wanted`): loads earlier entries until it is
	 * among the rows, then says where its top lies in the scroller (`data-scroll-wanted-at`), again as the layout
	 * changes; drops the answer once the chrome wants none.
	 */
	const seek = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
		const wanted = element.dataset.scrollWanted;
		if (wanted === undefined) {
			delete element.dataset.scrollWantedAt;
			return;
		}
		const current = layoutRef.current;
		const index = current.indexOf(wanted);
		if (index === undefined) {
			latest.current.onEarlier();
			return;
		}
		const at = String(Math.round(current.offset(index) + state.current.origin));
		if (element.dataset.scrollWantedAt !== at) element.dataset.scrollWantedAt = at;
	}, []);

	/** Follows the end, or keeps the first visible row where the rows above changed; then places the rows. */
	const afterLayout = useCallback(() => {
		const s = state.current;
		const element = scroller.current;
		if (element === null) return;
		const current = layoutRef.current;
		const putBack = puttingBack(element);
		if (s.following && s.glide === undefined && putBack) {
			s.following = false;
			setAway(true);
		} else if (s.following && s.glide === undefined) pin();
		else if (byHand && s.anchor !== undefined && !putBack) {
			const index = current.indexOf(s.anchor.key);
			if (index !== undefined)
				keep(current.offset(index) - (element.scrollTop + s.pending - s.origin) - s.anchor.top);
		}
		place();
		seek();
	}, [byHand, keep, pin, place, seek]);

	// After every layout: measure the rows that entered the DOM (a hidden list measures nothing, its rows read 0), and
	// draw again if that changed the layout (the end's held room counts from its total); then `afterLayout`.
	useLayoutEffect(() => {
		const s = state.current;
		const element = scroller.current;
		if (element === null) return;
		// The column's room above its first row (the fade's height): where the rows' offsets start in the scroller.
		if (content.current !== null) s.origin = Number.parseFloat(getComputedStyle(content.current).paddingBlockStart);
		let changed = false;
		if (element.clientHeight > 0) {
			for (const row of s.entered) if (take(row, row.getBoundingClientRect().height)) changed = true;
		}
		s.entered.clear();
		if (changed) redraw((n) => n + 1);
		afterLayout();
	});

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
	}, []);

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
				if (take(row, entry.borderBoxSize[0]?.blockSize ?? row.offsetHeight)) changed = true;
			}
			// While the agent writes, the end keeps the most room the rows had, as measured: an estimate never counts (a
			// new row's estimate held would stay as empty room below it once it measured shorter).
			if (latest.current.holding) s.held = Math.max(s.held, layoutRef.current.total);
			if (!changed) return;
			// Follow the end (or keep the anchor) and place the rows now, before this frame paints: a redraw renders in a
			// task after the paint, so a growing row would be painted below the viewport first. A drawn row's height
			// moves neither spacer (they stand for the rows outside the range), so only a change of the end's held room
			// draws again; `place` draws again itself when the range changes. The new room is written now too: followed
			// against the old one, a row filling the room would move the rows up, and the redraw back down.
			const room = Math.max(s.held - layoutRef.current.total, 0);
			if (room !== s.room) {
				if (held.current !== null) held.current.style.height = `${room}px`;
				s.room = room;
				redraw((n) => n + 1);
			}
			afterLayout();
		});
		return observing;
	}, [afterLayout, take]);
	useEffect(() => () => observer?.disconnect(), [observer]);
	useEffect(
		() => () => {
			state.current.glide?.stop();
			clearTimeout(state.current.stay);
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
			// A finger lifted, or its gesture taken by the browser (`touchcancel`): the move held by hand is written.
			const lifted = () => {
				s.touching = false;
				if (!("onscrollend" in window)) settle();
			};
			const listeners: [string, () => void][] = [
				["wheel", reading],
				["pointerdown", reading],
				["keydown", reading],
				[
					"touchstart",
					() => {
						s.touching = true;
						reading();
					},
				],
				["touchend", lifted],
				["touchcancel", lifted],
				[
					"scrollend",
					() => {
						if (s.touching) return;
						// Our scroll ending doesn't end the reader's move: under load a pin's scroll and its end come after
						// the reader's wheel event, and the wheel's own scroll after them.
						if (!s.ours) s.user = false;
						settle();
					},
				],
			];
			for (const [type, listener] of listeners) element.addEventListener(type, listener, { passive: true });
			// The chrome starting to put the list back, or asking for a row: heard at once, not at the next layout.
			const marks = new MutationObserver(afterLayout);
			marks.observe(element, { attributes: true, attributeFilter: ["data-restoring", "data-scroll-wanted"] });
			return () => {
				marks.disconnect();
				for (const [type, listener] of listeners) element.removeEventListener(type, listener);
				latest.current.scrollerRef?.(null);
				scroller.current = null;
			};
		},
		[observer, settle, afterLayout],
	);

	const onScroll = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		const atEnd = element.scrollHeight - element.clientHeight - element.scrollTop <= AT_END;
		// Only the reader's own moves say where they want to be, and the chrome putting the reader's place back (`putBack`):
		// ours (a glide's too), and the browser's anchoring as rows grow, don't.
		s.ours = s.programmatic !== undefined && Math.abs(element.scrollTop - s.programmatic) <= 1;
		const putBack = puttingBack(element);
		if ((s.user || putBack) && s.glide === undefined && !s.ours && s.following !== atEnd) {
			s.following = atEnd;
			setAway(!atEnd);
			if (!atEnd) {
				clearTimeout(s.stay);
				setStaying(false);
			}
		}
		s.programmatic = undefined;
		cancelAnimationFrame(s.frame);
		s.frame = requestAnimationFrame(place);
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
		<div className={styles.list}>
			{/* Focusable by script, so the to-end button can hand it the focus and the keys then scroll it. */}
			<div
				className={styles.scroller}
				data-transcript-scroller=""
				ref={attach}
				tabIndex={-1}
				onScroll={onScroll}
				style={byHand ? { overflowAnchor: "none" } : undefined}
			>
				<div ref={content} className={styles.content}>
					<div className={styles.spacer} style={{ height: layout.offset(first) }} data-transcript-spacer="top" />
					{rows.slice(first, end).map((row) => (
						<div
							key={row.key}
							data-row-key={row.key}
							data-scroll-anchor={row.key}
							ref={observeRow}
							className={styles.row}
						>
							{props.renderRow(row)}
						</div>
					))}
					<div
						className={styles.spacer}
						style={{ height: total - layout.offset(end) }}
						data-transcript-spacer="bottom"
					/>
					{/* The end's held room: set at once while the turn goes on, closing once it is over. */}
					<div
						ref={held}
						className={styles.room}
						style={{ height: drawn.room }}
						data-transcript-room=""
						data-closing={props.holding ? undefined : ""}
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

/** The range drawn, the one before it, and the end's held room (all of it, and the part past the rows). */
type Drawn = {
	readonly range: readonly [number, number];
	readonly previous: readonly [number, number];
	readonly held: number;
	readonly room: number;
};

/**
 * What `layout` draws from `state` (laid out by `state.layout`): the room the end held (raised by the measurements) is
 * released when the turn is over (`holding` false). Rows came or went (a commit, an earlier page): the range keeps its
 * rows, by key, so the rows drawn stay the same and the browser's anchor (one of them) stays in the DOM. Rows removed
 * with none arriving give back the room they held (queued messages taken back, a run's steps closed): the held room is
 * for rows replaced by shorter ones, never for rows that are gone.
 */
function drawnOf(
	state: Omit<Drawn, "room"> & { readonly layout: Layout | undefined },
	layout: Layout,
	holding: boolean,
): Drawn {
	const held = holding ? state.held : 0;
	const before = state.layout;
	if (before === undefined || before === layout)
		return { range: state.range, previous: state.previous, held, room: Math.max(held - layout.total, 0) };
	const kept = held > 0 ? Math.max(held - before.heightRemoved(layout), 0) : 0;
	return {
		range: remap(state.range, before, layout),
		previous: remap(state.previous, before, layout),
		held: kept,
		room: Math.max(kept - layout.total, 0),
	};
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
