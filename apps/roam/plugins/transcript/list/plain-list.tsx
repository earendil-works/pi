// The transcript's list: every row drawn is plain DOM, laid out by the browser, and no row is placed by hand. A row is
// laid out whole once as it is drawn (its own height, no estimate), then skipped while off screen at that height
// (`content-visibility: auto`, `data-seen`), and the browser's scroll anchoring keeps the reader's row where rows come
// above it. A selection (also one dragged past the list's edge), find in page and copy see every row drawn.
//
// The list writes the scroll position only to follow its end, for the to-end glide, a revealed message and the
// chrome's Back (page.md, "A list keeps its reader's row"), and never under the reader's gesture (`gesture.ts`: a finger
// or the mouse down, a fling's or a wheel's scroll still running): following the end waits for it to settle. One owner
// moves it at a time (`Owner`).
//
// What is drawn: a conversation opens with its newest `KEEP_ROWS` rows, however many its model holds. Within a few
// viewports of the top, the list draws `STEP_ROWS` more rows above, from the model, and once every row the model holds
// is drawn asks for an earlier page; a page that arrives is drawn `STEP_ROWS` at a time as well. Back at the end and at
// rest, a conversation drawn past `TRIM_PAST` rows goes back to its newest `KEEP_ROWS` (never cutting a row a
// selection holds; the rows' data stays in the model).
//
// The top edge is never the row the browser keeps (`overflow-anchor: none` on it, and on the row after it or a gap,
// which is drawn anew as a page arrives there): it stays first as a page arrives below it, and a reader kept by it
// would be carried page by page to the conversation's start. Chromium keeps no row at the scroller's first pixel at
// all, so there no earlier page is asked for: the list steps a pixel down first (once no finger is down).
//
// In Safari the list doesn't count on scroll anchoring (`ANCHORS`): before 27 it has none, and from 27 on a finger undoes
// it. Nor on writes: near the reader's touch Safari drops one, or shows the old position for a frame or two after it. So
// nothing that changes around the reader is made up for by a write. The scroller stands on its end (`edges.ts`:
// `flex-direction: column-reverse`), so what comes or changes above them (an earlier page, rows drawn again, a message
// folding) moves nothing; what comes below them (an answer growing, a row, a keyboard taking the viewport's lower part)
// hangs past that end by a negative margin (`hold`), and what gets shorter there leaves room in its place. Back at the
// end and idle there, positions count from 0 again (`settleEnd`). And as nothing around the reader moves them, only the
// rows around them are drawn (`slide`), however far up they read.

import { IconButton } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon } from "@earendil-works/pi-roam/v1/web";
import {
	memo,
	type ReactNode,
	type RefCallback,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import column from "../column.module.css";
import { rowLayers, watchRowEffects } from "../row-effects.ts";
import { endTop, fromEnd, held, startTop } from "./edges.ts";
import { listenToReader, ScrollGesture, SETTLE_MS } from "./gesture.ts";
import { type Glide, glideToEnd, tokenMs } from "./glide.ts";
import { grownBelow, type KeptRow, keptAt, scaleOf, visibleRows } from "./keep-row.ts";
import { listNearness, NearContext } from "./near.ts";
import styles from "./plain-list.module.css";
import { RowIndex } from "./row-index.ts";
import { RowsAbove } from "./rows-above.ts";

/**
 * Whether the browser keeps the reader's row by itself (scroll anchoring) and the list counts on it. Where not, the
 * scroller stands on its end (`edges.ts`), so rows coming or changing above the reader move nothing with no write; a
 * small fallback (`keep-row.ts`) puts the reader's row back at rest when rows below it change (Safari drops a write
 * while its scroll moves: iOS stops the fling, macOS draws it for a frame and goes on from where it was).
 *
 * Never in WebKit, which has it from Safari 27 on: it keeps no row while a flick glides, and a finger caught on a glide
 * sends the page no touch event, so the list takes a finger held still for rest; as that finger moves, WebKit puts back
 * the position from before its anchoring, and the reader is thrown up by the rows just drawn, near the top again, so the
 * next ones follow, up to the conversation's start. No feature of the anchoring says so: WebKit is told by a font only
 * it has.
 */
const ANCHORS =
	typeof CSS === "undefined" ||
	(CSS.supports("overflow-anchor", "auto") && !CSS.supports("font", "-apple-system-body"));

/** Rows drawn as a conversation opens at its end, and what stays drawn back at the end and at rest. */
export const KEEP_ROWS = 30;
/** Back at the end and at rest, a conversation drawn past this many rows goes back to its newest `KEEP_ROWS`. */
const TRIM_PAST = 100;
/** Rows drawn above at a time scrolling up (few: one row can be screens high, and each step moves the scroll bar). */
const STEP_ROWS = 10;
/**
 * After this many steps in a row with no scroll between them each draws twice as many rows as the one before: each is a
 * commit of the last one's layout effect, and React stops at 50 of those (rows a few pixels high under a tall view).
 */
const EVEN_STEPS = 8;
/**
 * Fewer rows than this left above the drawn ones: the next earlier page is asked for already while they are drawn, so
 * a fast flick finds it there instead of reaching the top while it loads.
 */
const AHEAD_ROWS = 3 * STEP_ROWS;
/**
 * Within this many viewports of the top, rows let go of are drawn again, or earlier entries load. More in Safari,
 * where drawing them never moves the reader, so a flick seldom reaches the top of the drawn rows.
 */
const EARLIER_WITHIN = ANCHORS ? 3 : 10;
/**
 * In Safari the list draws only the rows around the reader (`slide`): a stock of so many views where they are heading, and
 * fewer behind them, let go of `LET_GO_PAST` views past that. None is drawn or let go of while they flick faster than `FAST`
 * pixels a millisecond: a frame that lays rows out is too long for WebKit to paint what such a flick brings into view,
 * which then shows empty. A flick that runs into the stock's edge stops there, and WebKit moves nothing more for that
 * stroke, also once rows came: so the stock is largest ahead.
 */
const DRAWN_AHEAD = 30;
const DRAWN_BEHIND = 16;
const LET_GO_PAST = 8;
const FAST = 1.5;
/** Rows drawn a step, one step every other frame: at rest, and while the reader scrolls slowly. */
const REST_ROWS = 6;
const SLOW_ROWS = 2;
/** Rows drawn at once where a flick stands at the edge of the stock: nothing moves there, so a long frame shows nothing. */
const EDGE_ROWS = 8;
/** More for keys and smooth wheels: none can come before the next edge (`ScrollGesture.gliding`). */
const GLIDE_ROWS = 24;
/** They come once it has stood there this many milliseconds: rows in a flick still going would be passed unpainted. */
const EDGE_WAIT_MS = 120;
/** With fewer rows than this left above the drawn ones, the next earlier page is asked for. */
const STOCK_ROWS = 240;
/** The newest rows are always drawn: a text being written there goes on writing. */
const TAIL_ROWS = 3;
/**
 * Back at the end, what hung past it is counted from 0 again only after this many milliseconds without a scroll: the one
 * write for it shows for a frame under a finger that goes up right after it (Safari).
 */
const IDLE_MS = 3000;
/** Within this many pixels of the end, the reader is at the end. */
const AT_END = 4;
/** A reveal steers for at most this many frames (rows drawn on the way move its row), then counts as placed. */
const STEER_FRAMES = 60;

/** A visit's message to put in view once. */
type Visit = { readonly entry: number; readonly resume: boolean; isPlaced(): boolean; placed(): void };

/** What the list draws and reports. */
type Reveal = { readonly visit: Visit; readonly key: string | undefined };

export type PlainListProps<R extends { readonly key: string }> = {
	readonly rows: readonly R[];
	/** Draws a row (memoized by the row: an unchanged row is the same object). */
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
	/** Whether this row is settled enough to paint separately (never the live answer). */
	readonly settled?: (row: R) => boolean;
	/** The row's identity for scroll restoration, separate from a live row's render key. */
	readonly anchorOf: (row: R) => string;
	/** A previous anchor that still names the row, such as a streaming answer's key after commit. */
	readonly anchorAliasOf: (row: R) => string | undefined;
	/** Load directly around a missing committed anchor. Returns whether the key names a committed entry. */
	readonly restoreAnchor: (key: string, signal: AbortSignal) => boolean;
	/** Wait for the reader to scroll before paging earlier on an addressed visit. */
	readonly deferEarlier: boolean;
	/** Whether entries earlier than the loaded ones are left to load. */
	readonly earlier: boolean;
	/**
	 * Whether rows at the end may grow (a run is going on: an answer streaming, a call's output): Safari moves the position
	 * by itself then (`onScroll`).
	 */
	readonly growing: boolean;
	/** Earlier entries are wanted: the reader is near the loaded start, or there is less than a viewport above. */
	readonly onEarlier: () => void;
	/** Put this committed row in view once. */
	readonly reveal?: Reveal | undefined;
	/** The to-end button's name ("Scroll to the end"). */
	readonly toEndLabel: string;
	/** The element the list scrolls (for observers that need it as their root). */
	readonly scrollerRef?: (element: HTMLDivElement | null) => void;
};

/**
 * Who moves the scroll position: the list following its end, the reader, the to-end button's glide, a message revealed
 * for this visit (steered to until it stands still), or the chrome putting the reader's place back.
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
 * Whether the page's chrome is putting the scroller back to a place the reader left it at, away from the end (Back,
 * Forward, a reload: it carries `data-restoring` meanwhile, `"end"` where the reader left it at its end, which the list
 * puts itself at; page.md "A list keeps its reader's row").
 */
function puttingBack(element: HTMLElement): boolean {
	const restoring = element.dataset.restoring;
	return restoring !== undefined && restoring !== "end";
}

/**
 * The heights the list last saw of its scroller, and their recent changes: when the last one was, and how many pixels
 * they changed together since a quiet `SETTLE_MS`.
 */
type SeenHeights = { lastHeight: number; lastClient: number; changedAt: number; changedBy: number };

/** Notes `element`'s content and viewport heights as the list's last seen ones, and their change as a recent one. */
function sawHeights(element: HTMLElement, seen: SeenHeights): void {
	const by = Math.abs(element.scrollHeight - seen.lastHeight) + Math.abs(element.clientHeight - seen.lastClient);
	seen.lastHeight = element.scrollHeight;
	seen.lastClient = element.clientHeight;
	if (by === 0) return;
	const now = performance.now();
	seen.changedBy = (now - seen.changedAt < SETTLE_MS ? seen.changedBy : 0) + by;
	seen.changedAt = now;
}

/** The plain list (see the file's head). */
export function PlainList<R extends { readonly key: string }>(props: PlainListProps<R>) {
	const { rows, anchorOf, anchorAliasOf } = props;
	const scroller = useRef<HTMLDivElement | null>(null);
	const content = useRef<HTMLDivElement | null>(null);
	const toEnd = useRef<HTMLButtonElement | null>(null);
	const [, redraw] = useState(0);
	// A step the layout effect takes again without a change of rows (a reveal ready to steer, a pane shown again).
	const [step, nextStep] = useState(0);
	// The list's placing (`afterLayout`) as the last commit has it: a reveal steers again each frame through it, with no
	// render of the list.
	const again = useRef<() => void>(undefined);
	// `away`: the list is off its end; `staying`: the to-end button stays after its glide arrived.
	const [away, setAway] = useState(false);
	const [staying, setStaying] = useState(false);
	// Defined from the first render: a gap drawn before the scroller is attached waits to be near too.
	const [near] = useState(() => (typeof IntersectionObserver === "undefined" ? undefined : listNearness()));
	const [layers] = useState(rowLayers);
	const shown = away || staying;
	// Opened at its end (not a visit's message), however many rows its model holds (shown again after its reader went up
	// to its start): its newest rows only, as a first visit.
	const [opening] = useState(() =>
		props.reveal === undefined && rows.length > KEEP_ROWS ? anchorOf(rows[rows.length - KEEP_ROWS]!) : undefined,
	);
	const state = useRef({
		owner: END as Owner,
		effects: undefined as ReturnType<typeof watchRowEffects>,
		gesture: undefined as ScrollGesture | undefined,
		stay: 0 as ReturnType<typeof setTimeout> | 0,
		/** The wait until `settleEnd`. */
		idle: 0 as ReturnType<typeof setTimeout> | 0,
		/**
		 * The first row drawn after the edge, by its anchor: rows before it are not drawn (let go of, or arrived above it
		 * with an earlier page). Pinned to the first row drawn after each commit, so a page arriving above is drawn a step
		 * at a time; none: every row (a cut whose row went).
		 */
		cut: opening,
		/**
		 * The last row drawn before the ones below that are let go of (`slide`), by its anchor; none: every row down to the
		 * end. The content ends there: an edge, whose next rows hang past it as they come (`hold`).
		 */
		last: undefined as string | undefined,
		/** The index after that row, as the last render drew it. */
		to: 0,
		/** How fast the reader scrolls, in pixels a millisecond, and when the last scroll event came. */
		speed: 0,
		/** Whether they last moved up, where the larger stock stands ready. */
		upward: true,
		/** Since when a flick stands at an edge of the stock; 0: it doesn't. */
		edgeSince: 0,
		scrolledAt: 0,
		/** Where the end stood at the last scroll event. */
		endWas: 0,
		/** Where it stood at their last wheel step or key. */
		endAsked: Infinity,
		/** The index of the first row drawn, as the last render drew it (0: the edge). */
		from: 0,
		/** Whether the edge is drawn, and the first row drawn after it. */
		edge: true,
		start: 1,
		first: undefined as string | undefined,
		/** Whether the list doesn't count on the browser to keep a row (`ANCHORS`): its fallback (`keep-row.ts`) does. */
		fallback: false,
		/** The reader's first visible rows as read at rest, for the fallback. */
		kept: [] as readonly KeptRow[],
		/** The scroll position at the last scroll event or write: a gesture whose list still moves goes on. */
		lastTop: 0,
		/**
		 * The scroller's content and viewport heights as the list last saw them (a scroll event, a write, the observer),
		 * and their recent changes: a move soon after, no larger than them, is WebKit's (`onScroll`).
		 */
		lastHeight: 0,
		lastClient: 0,
		changedAt: 0,
		changedBy: 0,
		/** Where the list's last pin moved from: a scroll back there undoes the pin (Safari's rubber band settling). */
		pinnedFrom: undefined as number | undefined,
		/** The reader scrolled since the list last asked for an earlier page (an addressed visit pages only then). */
		readerScrolled: false,
		/** The frame the next step above waits for (Safari), 0: none. */
		paced: 0,
		/** The steps drawn above since the last scroll or rest (`EVEN_STEPS`). */
		steps: 0,
		/** Rows mounted since the last `markSeen`, to mark seen once laid out. */
		fresh: [] as HTMLElement[],
		hidden: false,
		/** Where our last write moved to, until its scroll event came; none: no write of ours is outstanding. */
		programmatic: undefined as number | undefined,
		visit: undefined as Visit | undefined,
		/** The visit this list placed its message for: a restore to the end coming after it doesn't take its place. */
		placedHere: undefined as Visit | undefined,
		repeating: false,
		revealReady: false,
		revealFrame: 0,
		steered: 0,
		still: 0,
		steerFrame: 0,
		seeking: undefined as { key: string; abort: AbortController } | undefined,
		wantedAlias: undefined as string | undefined,
		/** The frame request that marks the rows drawn last seen (`markSeen`). */
		seenFrame: 0,
	});
	const latest = useRef(props);
	const index = useMemo(
		() =>
			new RowIndex(
				rows,
				(at) => anchorOf(rows[at]!),
				(at) => anchorAliasOf(rows[at]!),
			),
		[rows, anchorOf, anchorAliasOf],
	);
	const indexRef = useRef(index);
	const s = state.current;
	const cutAt = s.cut === undefined ? undefined : index.of(s.cut);
	// A cut whose row went (a gap filled, a run's row anchored anew) keeps about where the list was, not every row the
	// model holds; no cut: every row.
	const from = cutAt ?? (s.cut === undefined ? 0 : Math.max(0, Math.min(s.from, rows.length - KEEP_ROWS)));
	const start = Math.max(from, 1);
	// The top edge is always drawn (it says there is more while rows above wait): its going would move a reader at the
	// top, where no scroll position is left to keep them by.
	const edge = from <= 1 || rows[0]?.key === "edge";
	const lastAt = s.last === undefined ? undefined : index.of(s.last);
	const tail = Math.max(start, rows.length - TAIL_ROWS);
	// The rows drawn end here; those from `tail` on are kept out of sight meanwhile.
	const to = lastAt === undefined || lastAt + 1 >= tail ? rows.length : Math.max(start + 1, lastAt + 1);
	useLayoutEffect(() => {
		latest.current = props;
		indexRef.current = index;
		s.from = from;
		s.start = start;
		s.edge = edge;
		s.to = to;
		if (to === rows.length) s.last = undefined;
		s.first = index.anchors[start];
		// Pinned to the first row drawn: an earlier page arriving above it waits for the reader's steps up.
		s.cut = s.first;
	});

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
		sawHeights(element, s);
	}, []);

	/** The fallback reads the reader's first visible rows (at rest: what a correction puts back). */
	const readKept = useCallback(() => {
		const s = state.current;
		// The layers ahead of a flick start from them too (`rowLayers`).
		if ((!s.fallback && layers === undefined) || s.hidden) return;
		if (scroller.current === null || content.current === null) return;
		s.kept = s.owner.kind === "place" ? visibleRows(scroller.current, content.current) : [];
	}, [layers]);

	/** The fallback puts the reader's row back where it was, once, at rest; then reads it again. */
	const keepRow = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (!s.fallback || element === null || s.gesture?.active === true) return;
		const top = s.owner.kind === "place" ? keptAt(element, s.kept) : undefined;
		if (top !== undefined) write(top);
		readKept();
	}, [readKept, write]);

	/** Lets `pixels` of the content hang past the scroller's own end; less than 0: as much room below it (`edges.ts`). */
	const setHeld = useCallback((pixels: number) => {
		const element = scroller.current;
		if (element === null || content.current === null || held(element) === pixels) return;
		if (pixels === 0) delete element.dataset.held;
		else element.dataset.held = String(pixels);
		content.current.style.marginBlockEnd = pixels === 0 ? "" : `${-pixels}px`;
	}, []);

	/**
	 * In Safari, what came below the reader since their rows were read (an answer growing, a row arriving, a keyboard
	 * taking the viewport's lower part) hangs past the scroller's end: it stands on its end, so it would push them up. What
	 * got shorter there leaves room in its place. No write, so it holds under a finger and during a glide too; scrolling
	 * down goes on into it.
	 */
	const hold = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (!s.fallback || s.hidden || element === null || content.current === null || s.owner.kind !== "place") return;
		const grown = grownBelow(element, content.current, s.kept);
		if (grown === 0) return;
		setHeld(held(element) + grown);
		s.kept = s.kept.map((row) => ({ ...row, below: row.below + grown }));
	}, [setHeld]);

	/**
	 * At rest at position 0 with content hanging past it, where the browser lets nobody scroll on into it (its scroll
	 * height leaves it out: Chromium, as CSS has it; WebKit counts it): it comes back into reach, the reader's row in its
	 * place, with one write.
	 */
	const reachOn = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || held(element) <= 0 || s.owner.kind !== "place" || gestured()) return;
		if (element.scrollHeight >= content.current!.offsetHeight || element.scrollTop < -AT_END) return;
		const top = element.scrollTop - held(element);
		setHeld(0);
		write(top);
	}, [gestured, setHeld, write]);

	/** Draws from row `at` on (1 or less: every row, the edge first), from the next render on. */
	const drawFrom = useCallback((at: number) => {
		state.current.cut = at <= 1 ? undefined : indexRef.current.anchors[at];
		redraw((n) => n + 1);
	}, []);

	/** At the end and at rest: nothing hangs past it any more, the same rows counted from 0 again. */
	const settleEnd = useCallback(() => {
		const s = state.current;
		s.idle = 0;
		if (scroller.current === null || s.owner.kind !== "end" || gestured()) return;
		s.pinnedFrom = undefined;
		setHeld(0);
		write(0);
		again.current?.();
	}, [gestured, setHeld, write]);

	/** Puts the list at its end, unless the reader moves it. */
	const pin = useCallback(() => {
		const element = scroller.current;
		if (element === null || gestured()) return;
		if (held(element) !== 0) {
			// Where the browser scrolls on into what hangs there (`reachOn`), the end is reached as it is; room below the end
			// (something got shorter) goes at once.
			if (held(element) < 0 || element.scrollHeight < content.current!.offsetHeight) settleEnd();
			else if (state.current.idle === 0) state.current.idle = setTimeout(settleEnd, IDLE_MS);
		}
		if (element.scrollTop === endTop(element)) return;
		state.current.pinnedFrom = element.scrollTop;
		write(endTop(element));
	}, [gestured, settleEnd, write]);

	/** `owner` moves the scroll position from now on. */
	const own = useCallback(
		(owner: Owner) => {
			const s = state.current;
			if (s.owner === owner) return;
			if (s.owner.kind === "glide") s.owner.glide.stop();
			s.owner = owner;
			// The rows read for another owner, or before the list moved by one, are no longer where the reader is.
			s.kept = [];
			if (owner.kind === "place") readKept();
			if (owner.kind === "end" || owner.kind === "glide") setAway(false);
			else if (owner.kind !== "reveal") {
				setAway(true);
				clearTimeout(s.stay);
				setStaying(false);
			}
		},
		[readKept],
	);

	/** So much got shorter below a resting reader that the end came up into their view: they are at the end. */
	const endCameUp = useCallback(() => {
		const element = scroller.current;
		if (element === null || state.current.owner.kind !== "place" || gestured()) return;
		const all = state.current.to >= indexRef.current.anchors.length;
		if (all && held(element) < 0 && fromEnd(element) <= AT_END) own(END);
	}, [gestured, own]);

	/**
	 * Whether the list may ask for earlier entries now (`reading`: the reader scrolls): a visit's message placed first,
	 * on an addressed visit only once the reader scrolls, never while the chrome asks for a row.
	 */
	const earlierWanted = useCallback((reading: boolean) => {
		const { deferEarlier, reveal } = latest.current;
		return (
			(!deferEarlier || reading) &&
			(reveal === undefined || reveal.visit.isPlaced()) &&
			scroller.current?.dataset.scrollWanted === undefined
		);
	}, []);

	/** The drawn row at index `at` (its wrapper). */
	const rowAt = useCallback((at: number) => {
		const { edge, start, to } = state.current;
		if (at >= to) return undefined;
		return content.current?.children[at === 0 ? 0 : (edge ? 1 : 0) + at - start] as HTMLElement | undefined;
	}, []);

	/**
	 * In Safari, away from the end: draws a step of rows where the stock above (`top` pixels) or below the reader is short,
	 * lets go of rows far past it, and asks for the next step a frame later; nothing during a fast flick. None of it moves
	 * the reader: above them nothing does on a scroller that stands on its end, and what comes below is held (`hold`). Rows
	 * below leave room in their place, far from the reader, given back as they come down to it.
	 */
	const slide = useCallback(
		(top: number, view: number) => {
			const element = scroller.current!;
			const s = state.current;
			if (s.paced !== 0) return;
			const { anchors } = indexRef.current;
			const gap = s.to < anchors.length;
			const box = element.getBoundingClientRect();
			const scale = scaleOf(element);
			const lastRow = rowAt(s.to - 1);
			const below = lastRow === undefined ? 0 : (lastRow.getBoundingClientRect().bottom - box.bottom) / scale;
			const edge = (top < 2 && s.from > 1) || (gap && below < 2);
			if (!edge || !gestured()) s.edgeSince = 0;
			else {
				const now = performance.now();
				if (s.edgeSince === 0) s.edgeSince = now;
				if (now - s.edgeSince < EDGE_WAIT_MS) {
					s.paced = requestAnimationFrame(() => {
						s.paced = 0;
						again.current?.();
					});
					return;
				}
			}
			if (!edge && gestured() && (s.speed > FAST || s.gesture?.gliding)) return;
			const step = edge ? (s.gesture?.gliding ? GLIDE_ROWS : EDGE_ROWS) : gestured() ? SLOW_ROWS : REST_ROWS;
			let from = s.from;
			let to = s.to;
			const above = s.upward ? DRAWN_AHEAD : DRAWN_BEHIND;
			const under = s.upward ? DRAWN_BEHIND : DRAWN_AHEAD;
			// Where they are heading first.
			if (top < above * view && from > 1) from = Math.max(1, from - step);
			if (gap && below < under * view) to += step;
			// Never a row a selection holds.
			if (selected(content.current, s) === undefined) {
				const at = (pixels: number) => rowAtHeight(rowAt, s.start, s.to, pixels);
				if (top > (above + LET_GO_PAST) * view) from = Math.max(from, at(box.top - (above + 1) * view * scale));
				if (below > (under + LET_GO_PAST) * view)
					to = Math.min(to, at(box.bottom + (under + 1) * view * scale) + 1);
			}
			if (from === s.from && to === s.to) return;
			s.cut = from <= 1 ? undefined : anchors[from];
			s.last = to >= anchors.length - TAIL_ROWS ? undefined : anchors[to - 1];
			s.paced = requestAnimationFrame(() => {
				s.paced = requestAnimationFrame(() => {
					s.paced = 0;
					again.current?.();
				});
			});
			redraw((n) => n + 1);
		},
		[gestured, rowAt],
	);

	/**
	 * Near the top, draws `STEP_ROWS` more rows above, or asks for earlier entries once every row is drawn (at the first
	 * pixel, where the browser keeps no row, it steps a pixel down at rest first); at the end and at rest, goes back to the
	 * newest `KEEP_ROWS` past `TRIM_PAST` (`reading`: by the reader's own scroll).
	 */
	const check = useCallback(
		(reading = false) => {
			const element = scroller.current;
			const s = state.current;
			if (element === null || s.hidden || s.owner.kind === "restore" || s.owner.kind === "reveal") return;
			const view = element.clientHeight;
			// From the top, whichever edge the scroller stands on.
			const top = element.scrollTop - startTop(element);
			const room = element.scrollHeight - view;
			const length = indexRef.current.anchors.length;
			if (reading) s.readerScrolled = true;
			// Rows above not drawn yet (let go of, or arrived with an earlier page).
			const above = s.from > 1;
			const asks = () => {
				if (!earlierWanted(s.readerScrolled)) return;
				s.readerScrolled = false;
				latest.current.onEarlier();
			};
			if (s.owner.kind === "end") {
				// Filling a tall viewport stops short of the trim's bound, so the two never take turns.
				// In Safari rows above go at any moment: nothing there moves the reader.
				if ((s.fallback || !gestured()) && (length - s.from > TRIM_PAST || s.to < length)) {
					s.last = undefined;
					drawFrom(Math.min(length - KEEP_ROWS, selected(content.current, s) ?? length));
				} else if (room < view && above && length - s.from + STEP_ROWS <= TRIM_PAST) drawFrom(s.from - STEP_ROWS);
				else if (room < view && !above) asks();
				return;
			}
			if (s.fallback) {
				slide(top, view);
				if (top < DRAWN_AHEAD * view && s.from <= STOCK_ROWS && latest.current.earlier) asks();
				return;
			}
			if (top >= EARLIER_WITHIN * view) return;
			// No browser keeps a row at the first pixel: a step down first. A scroller standing on its end needs none.
			if (top < 1) {
				// At the first pixel a flick has ended (it ran into the top): only a finger still down holds the step back.
				if (room >= 1 && s.gesture?.pressed !== true && (above || latest.current.earlier)) write(1);
			} else if (above) {
				const rows = STEP_ROWS * 2 ** Math.max(0, s.steps - EVEN_STEPS);
				s.steps += 1;
				drawFrom(s.from - rows);
				if (s.from - rows <= AHEAD_ROWS && latest.current.earlier) asks();
			} else asks();
		},
		[drawFrom, earlierWanted, gestured, slide, write],
	);

	/** Draws row `at` and the rows after it, where it was let go of; whether it had to. */
	const drawn = useCallback(
		(at: number) => {
			const s = state.current;
			if (at === 0 ? s.edge : at >= s.start && at < s.to) return false;
			if (at >= s.to) {
				s.last = undefined;
				redraw((n) => n + 1);
				return true;
			}
			drawFrom(at - STEP_ROWS);
			return true;
		},
		[drawFrom],
	);

	/**
	 * Answers the row the chrome wants to put the list back by (`data-scroll-wanted`): draws it and reports where it
	 * lies, or asks once for a missing committed row (an ordinary list can still page for a structural row).
	 */
	const seek = useCallback(() => {
		const element = scroller.current;
		if (element === null) return;
		const s = state.current;
		const wanted = s.repeating ? undefined : element.dataset.scrollWanted;
		const current = indexRef.current;
		const at = wanted === undefined ? undefined : current.of(wanted);
		const alias = at !== undefined && current.anchors[at] !== wanted ? wanted : undefined;
		if (s.wantedAlias !== alias) {
			s.wantedAlias = alias;
			redraw((n) => n + 1);
		}
		if (s.seeking !== undefined && s.seeking.key !== wanted) {
			s.seeking.abort.abort();
			s.seeking = undefined;
		}
		if (wanted === undefined || at === undefined) delete element.dataset.scrollWantedAt;
		if (wanted === undefined) return;
		if (at === undefined) {
			const { deferEarlier, restoreAnchor, onEarlier, reveal } = latest.current;
			if (s.seeking !== undefined || (reveal?.visit.resume && !reveal.visit.isPlaced())) return;
			const abort = new AbortController();
			if (restoreAnchor(wanted, abort.signal)) s.seeking = { key: wanted, abort };
			else if (!deferEarlier) onEarlier();
			return;
		}
		if (drawn(at)) return;
		const row = rowAt(at)!;
		const top = row.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop;
		const said = String(Math.round(top));
		if (element.dataset.scrollWantedAt !== said) element.dataset.scrollWantedAt = said;
	}, [drawn, rowAt]);

	/**
	 * Steers the visit's message (row `target`) a quarter of a viewport down from the top. Placed once it stood still
	 * there at two steps in a row (a step at each layout and each frame: rows drawn on the way move it); not while a
	 * finger is down. After `STEER_FRAMES` the visit is over where it stands.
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
			if (drawn(target)) return;
			const view = element.clientHeight;
			const row = rowAt(target)!;
			const wanted =
				element.scrollTop + row.getBoundingClientRect().top - element.getBoundingClientRect().top - view / 4;
			const top = Math.max(startTop(element), Math.min(wanted, endTop(element)));
			const still = Math.abs(element.scrollTop - top) <= 1;
			if (!still && s.gesture?.pressed !== true) write(top);
			s.still = still ? s.still + 1 : 0;
			const off = fromEnd(element) > AT_END;
			setAway(off);
			cancelAnimationFrame(s.steerFrame);
			if (s.still >= 2 || s.steered >= STEER_FRAMES) {
				visit.placed();
				s.placedHere = visit;
				own(off ? PLACE : END);
				return;
			}
			s.steerFrame = requestAnimationFrame(() => {
				s.steered += 1;
				again.current?.();
			});
		},
		[drawn, own, rowAt, write],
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
	 * Moves the position by whoever owns it, after a layout or the chrome's mark changed (`fromChrome`: its restore starts
	 * or ends); then draws or lets go of rows, and answers the chrome.
	 */
	const afterLayout = useCallback(
		(fromChrome = false) => {
			const s = state.current;
			const element = scroller.current;
			if (element === null) return;
			const { reveal } = latest.current;
			const visit = reveal?.visit;
			if (s.visit !== visit) {
				// Closing the phone drawer can start a saved restore just before the same hit renews the screen.
				s.repeating = visit !== undefined && s.visit?.entry === visit.entry;
				s.visit = visit;
				s.revealReady = false;
				s.steered = 0;
				cancelAnimationFrame(s.revealFrame);
				// Give the chrome's parent layout effect or scroller observer a chance to start a saved restore first.
				if (visit !== undefined)
					s.revealFrame = requestAnimationFrame(() => {
						s.revealReady = true;
						nextStep((n) => n + 1);
					});
			}
			// Hidden (no height: a phone's pane not shown): nothing moves until it shows again.
			if (s.hidden || element.clientHeight === 0) return;
			hold();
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
			const target =
				ready && !putBack && !restoreEnd && s.revealReady ? indexRef.current.of(reveal.key!) : undefined;
			if (restoreEnd) {
				own(END);
				pin();
			} else if (target !== undefined) steer(target, reveal!.visit);
			else if (putBack) own(RESTORE);
			else {
				// The chrome's restore or a reveal over: the reader's place, or the end where the list stands at it.
				if (s.owner.kind === "restore" || s.owner.kind === "reveal") own(fromEnd(element) <= AT_END ? END : PLACE);
				if (s.owner.kind === "end") pin();
				else keepRow();
			}
			check();
			seek();
			s.effects?.settled();
		},
		[check, hold, keepRow, own, pin, seek, steer],
	);

	/**
	 * At the next frame, marks the rows mounted since seen (`data-seen`): laid out whole in this one, the browser
	 * remembers their height, and from then on skips them off screen at that height. Not while hidden: nothing is laid
	 * out then (they are marked once it shows).
	 */
	const markSeen = useCallback(function mark(): void {
		const s = state.current;
		if (s.hidden || s.seenFrame !== 0 || s.fresh.length === 0) return;
		// Two frames on: the first frame after a commit can run before that frame's layout, and the browser remembers a
		// height only from a frame it laid out. A list not laid out (in a pane hidden from its start) marks nothing.
		s.seenFrame = requestAnimationFrame(() => {
			// The rows this frame lays out. One mounted after it (an earlier page arriving as the first rows wait) waits its
			// own two frames: skipped before it was laid out, it would take the placeholder's height, and the browser, keeping
			// some row in place as those above shrink, would move the reader.
			const laid = s.fresh.length;
			s.seenFrame = requestAnimationFrame(() => {
				s.seenFrame = 0;
				if (s.hidden || (scroller.current?.clientHeight ?? 0) === 0) return;
				const seen = s.fresh.splice(0, laid).filter((row) => row.isConnected);
				for (const row of seen) row.dataset.seen = "";
				mark();
			});
		});
	}, []);

	/** A row's wrapper mounted: marked seen after its first layout (`markSeen`). */
	const mounted = useCallback((element: HTMLDivElement | null) => {
		// React calls a ref without a cleanup with null as its element goes.
		if (element !== null) state.current.fresh.push(element);
	}, []);

	const mountedSettled = useCallback(
		(element: HTMLDivElement) => {
			mounted(element);
			return layers?.mount(element);
		},
		[mounted, layers],
	);
	const mountedLive = useCallback(
		(element: HTMLDivElement) => {
			mounted(element);
			return layers?.mountLive(element);
		},
		[mounted, layers],
	);

	// After a commit that changed what it reads (the rows, the rows drawn, the reveal or a step): the end followed,
	// rows drawn or let go of, the chrome answered. Not after every commit: each reads the layout, which forces one. A
	// row growing and the viewport's size come by the observer, the reader's scroll by its event.
	// biome-ignore lint/correctness/useExhaustiveDependencies: what the layout effect reads, by its change.
	useLayoutEffect(() => {
		again.current = afterLayout;
		afterLayout();
		markSeen();
	}, [afterLayout, markSeen, index, from, start, to, edge, props.reveal, props.growing, step]);

	/** The reader's scroll settled: the end followed again, rows drawn or let go of. */
	const settled = useCallback(() => {
		const s = state.current;
		s.steps = 0;
		s.speed = 0;
		endCameUp();
		if (s.owner.kind === "end") pin();
		else reachOn();
		check();
		s.effects?.settled();
	}, [check, endCameUp, pin, reachOn]);

	// One observer per list, of the scroller's own size and the rows box's: the end followed before the frame paints, and
	// rows drawn while hidden (no height: a phone pane not shown) marked seen once it shows. The rows box by its border
	// box: its padding is the room at the list's end (`--transcript-dock-overlap`, a dock line coming in), which grows the
	// content with no change of the box's content size.
	const observer = useMemo(() => {
		if (typeof ResizeObserver === "undefined") return undefined;
		return new ResizeObserver(() => {
			const s = state.current;
			const element = scroller.current;
			if (element === null) return;
			const wasHidden = s.hidden;
			s.hidden = element.clientHeight === 0;
			if (s.hidden) return;
			// Shown again: what waited while hidden (a reveal's steps, the chrome's row, rows to draw) goes on in the
			// layout effect, and the rows drawn meanwhile are marked seen there.
			if (wasHidden) nextStep((n) => n + 1);
			hold();
			endCameUp();
			if (s.owner.kind === "end") pin();
			else keepRow();
			sawHeights(element, s);
		});
	}, [endCameUp, hold, keepRow, pin]);
	useEffect(() => () => observer?.disconnect(), [observer]);
	// Unmounted, nothing of the list waits: a queued frame would keep the list's callbacks, and through `latest` the props
	// and what they close over (after an apply, the code of the generation the list was rendered by).
	useEffect(
		() => () => {
			const s = state.current;
			if (s.owner.kind === "glide") s.owner.glide.stop();
			clearTimeout(s.stay);
			clearTimeout(s.idle);
			cancelAnimationFrame(s.steerFrame);
			cancelAnimationFrame(s.revealFrame);
			cancelAnimationFrame(s.seenFrame);
			cancelAnimationFrame(s.paced);
			s.seenFrame = 0;
		},
		[],
	);

	const observeContent = useCallback(
		(element: HTMLDivElement) => {
			content.current = element;
			observer?.observe(element, { box: "border-box" });
			return () => {
				observer?.unobserve(element);
				content.current = null;
			};
		},
		[observer],
	);

	// The scroller: its observers, and the reader's own input (`listenToReader`).
	const attach = useCallback(
		(element: HTMLDivElement) => {
			scroller.current = element;
			latest.current.scrollerRef?.(element);
			observer?.observe(element);
			const s = state.current;
			// A pane hidden from its start: its observer reports no first size of 0, only the size it shows at.
			s.hidden = element.clientHeight === 0;
			s.fallback = !ANCHORS;
			// One of the two keeps the reader's row, never both.
			if (s.fallback) element.style.overflowAnchor = "none";
			if (s.fallback) element.dataset.reversed = "";
			const stopNear = near?.attach(element);
			const moving = () => s.gesture?.active === true || s.owner.kind === "glide";
			s.effects = watchRowEffects(element, () => {}, moving);
			const stopLayers = layers?.attach(element, moving);
			const gesture = new ScrollGesture(
				settled,
				() => element.scrollTop !== s.lastTop,
				{
					frame: (callback) => {
						const frame = requestAnimationFrame(callback);
						return () => cancelAnimationFrame(frame);
					},
					now: () => performance.now(),
				},
				// Safari before 26.2 has no `scrollend`.
				s.fallback && "onscrollend" in element,
			);
			s.gesture = gesture;
			s.lastTop = element.scrollTop;
			// The first look: no change.
			s.lastHeight = element.scrollHeight;
			s.lastClient = element.clientHeight;
			const atEnd = () => fromEnd(element) <= AT_END && s.to >= indexRef.current.anchors.length;
			const unlisten = listenToReader(element, gesture, {
				// The reader's own move stops a glide where it is, and where it stopped says whether the list follows the end.
				started: () => {
					if (s.owner.kind === "glide") own(atEnd() ? END : PLACE);
					s.endAsked = Infinity;
				},
				stepped: () => {
					s.endAsked = endTop(element);
					// At an edge of the stock no scroll event comes: the turn of the wheel or the key asks.
					if (s.fallback && s.owner.kind === "place") check(true);
				},
				moved: () => {
					readerTakes();
					if (s.fallback && s.owner.kind === "place") check(true);
				},
				// Away from the end at once, before a layout could pin the end back under their move.
				up: () => {
					if (s.owner.kind === "end" && element.scrollHeight - element.clientHeight > AT_END) own(PLACE);
				},
				lifted: () => {
					if (s.owner.kind === "place" && atEnd()) own(END);
				},
			});
			// The chrome starting to put the list back, or asking for a row: heard at once, and the row it asks for drawn
			// before the frame paints (the chrome puts it back as soon as it is drawn).
			const marks = new MutationObserver(() => flushSync(() => afterLayout(true)));
			marks.observe(element, { attributes: true, attributeFilter: ["data-restoring", "data-scroll-wanted"] });
			return () => {
				marks.disconnect();
				stopNear?.();
				s.effects?.stop();
				s.effects = undefined;
				stopLayers?.();
				unlisten();
				gesture.dispose();
				s.gesture = undefined;
				cancelAnimationFrame(s.revealFrame);
				cancelAnimationFrame(s.steerFrame);
				s.visit = undefined;
				s.seeking?.abort.abort();
				s.seeking = undefined;
				s.wantedAlias = undefined;
				latest.current.scrollerRef?.(null);
				scroller.current = null;
			};
		},
		[observer, settled, own, afterLayout, readerTakes, near, layers, check],
	);

	// A scroll: the reader's own (by any input: a wheel, a finger, a key, the scroll bar) ends a visit's reveal, and
	// leaves or reaches the end (the list's own writes, a glide's and the chrome's don't); near the top, rows let go of are
	// drawn again, or earlier entries asked for.
	const onScroll = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		s.gesture?.scrolled();
		s.effects?.scrolled();
		s.steps = 0;
		const ours = s.programmatic !== undefined && Math.abs(element.scrollTop - s.programmatic) <= 1;
		if (!ours) {
			clearTimeout(s.idle);
			s.idle = 0;
		}
		s.programmatic = undefined;
		// Not as the chrome puts the list back or a message is steered to: those scrolls are no finger's.
		if (s.fallback && !ours && s.owner.kind === "place") s.gesture?.unheard();
		const up = s.lastTop - element.scrollTop;
		// Room below the end (something got shorter there) is given back as they come down into it: the last row stops at
		// the viewport's end.
		const room = element.scrollTop - held(element);
		if (held(element) < 0 && up < 0 && room > 0) setHeld(Math.min(0, held(element) + Math.min(-up, room)));
		// Back at the top from the bounce past it (Safari reports the rubber band as a position past the top): rested.
		const bouncedBack = s.fallback && s.lastTop < startTop(element) && element.scrollTop >= startTop(element);
		// The rubber band past the end (Safari) settling back: not a move of the reader's away from it.
		const bounced = s.lastTop > endTop(element);
		// A layout moved the position, not a find in page or a row brought into view: the heights changed since the list
		// last saw them, or the move is no larger than what they changed within `SETTLE_MS`, nor than a viewport. WebKit
		// scrolls a nested scroller on a thread of its own, which puts back positions it worked out from the layout before
		// (traced in the Mac app as a session opens and its composer comes in: the list pins the end, and a frame later
		// the position is 24 to 96 px higher, the heights the same). A viewport taller for one forced layout clamps the
		// position to that layout's end too. And as an answer grows, WebKit clamps the position while one of its blocks is
		// swapped for another (a code block closing), the heights before and after the same: there a move of less than half
		// a viewport is a layout's (find in page puts what was out of view in the middle).
		const laidOut =
			element.scrollHeight !== s.lastHeight ||
			element.clientHeight !== s.lastClient ||
			(s.fallback && latest.current.growing && up < element.clientHeight / 2) ||
			(performance.now() - s.changedAt < SETTLE_MS && up <= Math.min(s.changedBy, element.clientHeight));
		const now = performance.now();
		// Down to where the end stood a moment ago: the browser stopped them there, and an answer grew on before this event.
		const was = now - s.scrolledAt < SETTLE_MS ? Math.min(s.endWas, s.endAsked) : s.endAsked;
		const caughtUp = up < 0 && element.scrollTop >= was - AT_END;
		s.endWas = endTop(element);
		s.speed = Math.abs(up) / Math.max(8, now - s.scrolledAt);
		s.scrolledAt = now;
		if (Math.abs(up) > 2) s.upward = up > 0;
		s.lastTop = element.scrollTop;
		sawHeights(element, s);
		// Within `AT_END` of the end, a move up is still the reader leaving it (read as at the end, the list followed it
		// again and pinned it under each step of the move, which jittered); only exactly at the end does it stay there.
		const atEnd =
			(up > 0 && !bounced ? fromEnd(element) < 1 : fromEnd(element) <= AT_END || caughtUp) &&
			s.to >= indexRef.current.anchors.length;
		const reader = gestured() && !ours;
		if (reader) readerTakes();
		// A scroll back to where the list's last pin moved from undoes the pin (Safari's rubber band settling at the end
		// it started from, after a pin moved the end): pinned back, once nothing holds the position.
		const unpinned =
			!ours && !reader && s.pinnedFrom !== undefined && Math.abs(element.scrollTop - s.pinnedFrom) <= 1;
		// Only a move up leaves the end: a scroll down short of an end that grows meanwhile still follows.
		// Without the reader's input too (find in page, a focused row brought into view), past the browser's clamp of a
		// pixel or so as the end comes up, but not a layout's move: the end is pinned back.
		const moved = !ours && !reader && laidOut;
		const leaves = !ours && !bounced && !unpinned && (reader ? up > 0 : up >= 2);
		if (s.owner.kind === "end" && !atEnd && (unpinned || moved)) pin();
		else if (leaves && s.owner.kind === "end" && !atEnd) own(PLACE);
		else if (reader && s.owner.kind === "place" && atEnd) own(END);
		// Not on our own write's scroll: the fallback read the reader's rows as it wrote, and a row above changing height
		// before this event came (a long message folding under Show more) is what it still has to put back.
		if (!ours) {
			hold();
			// What got shorter below can have clamped the position before the room there was made: the row goes back.
			if (moved && s.fallback) keepRow();
			else readKept();
			reachOn();
		}
		// Following a growing answer isn't the reader's scroll: what is done of it gets its layers meanwhile.
		if (!ours || s.owner.kind === "glide") layers?.scrolled(element, s.kept[0]?.element, up);
		if (bouncedBack) s.gesture?.rested();
		check(reader && element.dataset.restoring === undefined && s.owner.kind !== "glide");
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
		// Rows let go of near the end are drawn first: the newest ones, as the list opens, from the first one selected on.
		if (s.to < rows.length) {
			s.last = undefined;
			flushSync(() => drawFrom(Math.min(rows.length - KEEP_ROWS, selected(content.current, s) ?? rows.length)));
			setHeld(0);
		}
		const glide = glideToEnd(element, write, () => {
			own(END);
			pin();
			check();
			s.effects?.settled();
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

	const wantedAlias = s.wantedAlias;
	const aliasAt = wantedAlias === undefined ? undefined : index.of(wantedAlias);
	const drawnRows: ReactNode[] = [];
	const tailRows: ReactNode[] = [];
	for (let at = edge ? 0 : start; at < rows.length; at = at === 0 ? start : at + 1) {
		const into = at < to ? drawnRows : tailRows;
		if (at === to) at = tail;
		const row = rows[at]!;
		const anchor = index.anchors[at]!;
		const reveal = props.reveal?.key === anchor ? props.reveal : undefined;
		into.push(
			<ListRow
				key={row.key}
				row={row}
				anchor={anchor}
				alias={at === aliasAt ? wantedAlias : undefined}
				visit={reveal?.visit}
				renderRow={props.renderRow}
				mounted={
					layers === undefined || props.settled === undefined
						? mounted
						: props.settled(row)
							? mountedSettled
							: mountedLive
				}
			/>,
		);
	}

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
				onScrollEnd={() => {
					if (state.current.fallback) state.current.gesture?.ended();
				}}
			>
				{/* Select all's region (`data-selectable`): every row drawn. */}
				<div ref={observeContent} className={`${styles.content} ${column.column}`} data-selectable="">
					<NearContext value={near?.nearness}>
						<RowsAbove value={start > 1}>{drawnRows}</RowsAbove>
						{tailRows.length === 0 ? null : (
							<div key="tail" className={styles.tail} aria-hidden="true" inert>
								{tailRows}
							</div>
						)}
					</NearContext>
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

/** What `ListRow` takes. */
type ListRowProps<R extends { readonly key: string }> = {
	readonly row: R;
	readonly anchor: string;
	readonly alias: string | undefined;
	readonly visit: Visit | undefined;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
	readonly mounted: RefCallback<HTMLDivElement>;
};

/** One row's wrapper: its keys for the page and the chrome. Drawn again only when what it shows changes. */
const ListRow = memo(
	function ListRow<R extends { readonly key: string }>(props: ListRowProps<R>) {
		const { row, anchor, alias, visit } = props;
		return (
			<div
				data-row-key={row.key}
				data-reveal-entry={visit?.entry}
				data-scroll-anchor={anchor}
				ref={props.mounted}
				className={alias === undefined ? styles.row : `${styles.row} ${styles.rowWithAlias}`}
			>
				{alias === undefined ? null : (
					<span aria-hidden="true" className={styles.anchorAlias} data-scroll-anchor={alias} />
				)}
				{props.renderRow(row, visit)}
			</div>
		);
	},
	(before, after) =>
		before.row === after.row &&
		before.anchor === after.anchor &&
		before.alias === after.alias &&
		before.visit === after.visit &&
		before.renderRow === after.renderRow &&
		before.mounted === after.mounted,
) as <R extends { readonly key: string }>(props: ListRowProps<R>) => ReactNode;

/** The index of the first row from `start` to before `to` whose bottom lies below `pixels` on the page. */
function rowAtHeight(
	rowAt: (at: number) => HTMLElement | undefined,
	start: number,
	to: number,
	pixels: number,
): number {
	let low = start;
	let high = to;
	while (low < high) {
		const middle = (low + high) >> 1;
		const row = rowAt(middle);
		if (row !== undefined && row.getBoundingClientRect().bottom <= pixels) low = middle + 1;
		else high = middle;
	}
	return low;
}

/**
 * The index of the first row the reader's selection holds in `rowsBox` (the edge first where `edge`, then the rows
 * from `start`), if it holds one.
 */
function selected(
	rowsBox: HTMLElement | null,
	drawn: { readonly edge: boolean; readonly start: number },
): number | undefined {
	const selection = document.getSelection();
	if (rowsBox === null || selection === null || selection.rangeCount === 0 || selection.isCollapsed) return undefined;
	for (let node: Node | null = selection.getRangeAt(0).startContainer; node !== null; node = node.parentNode) {
		if (node.parentNode === rowsBox) {
			const child = Array.prototype.indexOf.call(rowsBox.children, node);
			if (drawn.edge && child === 0) return 0;
			return drawn.start + child - (drawn.edge ? 1 : 0);
		}
		// A selection starting above the rows (Select all of the region): it holds every row.
		if (node === rowsBox) return drawn.edge ? 0 : drawn.start;
	}
	return undefined;
}
