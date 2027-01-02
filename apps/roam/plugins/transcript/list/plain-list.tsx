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
// it. So nothing keeps the reader's row on its own there, and Safari drops a write while its scroll moves (iOS stops the
// fling, macOS draws it for a frame and goes on from where it was). So the scroller stands on the side that doesn't change (`edges.ts`): on its end while nothing grows there
// (`flex-direction: column-reverse`: rows coming or changing above the reader, an earlier page, rows drawn again, a
// message folding, move nothing, with no write, also during a flick), on its top while a run goes on (an answer growing
// below the reader moves nothing; rows above are drawn only at rest then). It turns at rest. What still moves the
// reader is put back at rest by a small fallback (`keep-row.ts`), with one write.

import { IconButton } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon } from "@earendil-works/pi-roam/v1/web";
import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import column from "../column.module.css";
import { endTop, fromEnd, reversed, startTop } from "./edges.ts";
import { listenToReader, ScrollGesture, SETTLE_MS } from "./gesture.ts";
import { type Glide, glideToEnd, tokenMs } from "./glide.ts";
import { GROUP_ROWS, type Group, type Grouped, grouped } from "./groups.ts";
import { type KeptRow, keptAt, visibleRows } from "./keep-row.ts";
import { listNearness, NearContext } from "./near.ts";
import styles from "./plain-list.module.css";
import { READY, Reach } from "./reach.ts";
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
/**
 * Back at the end and at rest, a conversation drawn past this many rows goes back to its newest `KEEP_ROWS`. In Safari
 * rows out of reach cost nothing until then (`reach.ts`).
 */
const TRIM_PAST = ANCHORS ? 100 : 400;
/** What it goes back to in Safari: about what is kept ready there (`READY`), not to be drawn again right away. */
const TRIM_TO = 150;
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
const AHEAD_ROWS = ANCHORS ? 3 * STEP_ROWS : 100;
/** Within this many viewports of the top, rows let go of are drawn again, or earlier entries load. */
const EARLIER_WITHIN = 3;
/**
 * In Safari rows are drawn ahead, a group a frame, until this many viewports of them lie above the reader: while they
 * rest, and under a flick only once fewer than the second are left (drawing takes the frames the flick needs to show
 * what is there).
 */
const AHEAD = { resting: READY, flicking: 5 } as const;
/** Milliseconds of a frame that drawing ahead may take under a flick: as many rows as fit by what the last ones took, at least two. */
const AHEAD_MS = 12;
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
	/** Whether rows at the end may grow (a run is going on: an answer streaming, a call's output). */
	readonly growing: boolean;
	/** The index of the first row that may still change, or a later one come after: those settled lie before it. */
	readonly settled?: number | undefined;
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
	const shown = away || staying;
	// The groups of rows out of reach, where rows lie in groups.
	const [reach] = useState(() =>
		ANCHORS || typeof IntersectionObserver === "undefined" ? undefined : new Reach(() => redraw((n) => n + 1)),
	);
	// Opened at its end (not a visit's message), however many rows its model holds (shown again after its reader went up
	// to its start): its newest rows only, as a first visit.
	const [opening] = useState(() =>
		props.reveal === undefined && rows.length > KEEP_ROWS ? anchorOf(rows[rows.length - KEEP_ROWS]!) : undefined,
	);
	const state = useRef({
		owner: END as Owner,
		gesture: undefined as ScrollGesture | undefined,
		stay: 0 as ReturnType<typeof setTimeout> | 0,
		/**
		 * The first row drawn after the edge, by its anchor: rows before it are not drawn (let go of, or arrived above it
		 * with an earlier page). Pinned to the first row drawn after each commit, so a page arriving above is drawn a step
		 * at a time; none: every row (a cut whose row went).
		 */
		cut: opening,
		/** The index of the first row drawn, as the last render drew it (0: the edge). */
		from: 0,
		/** The rows drawn in their groups, as the last commit has them (Safari). */
		grouped: undefined as Grouped | undefined,
		/** The frame request that draws the next group ahead (`ahead`), and the width the groups were laid out at. */
		aheadFrame: 0,
		width: 0,
		/** What a row drawn ahead takes, in milliseconds: the last ones', with some of those before. */
		rowMs: AHEAD_MS / GROUP_ROWS,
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
	const settled = props.settled ?? rows.length;
	// biome-ignore lint/correctness/useExhaustiveDependencies: where the settled rows end counts only as the list opens.
	const groups = useMemo(
		() =>
			ANCHORS
				? undefined
				: grouped(
						rows.map((row) => row.key),
						start,
						settled,
						s.grouped,
					),
		[rows, start],
	);
	useLayoutEffect(() => {
		latest.current = props;
		indexRef.current = index;
		s.from = from;
		s.start = start;
		s.edge = edge;
		s.first = index.anchors[start];
		s.grouped = groups;
		reach?.drawn();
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
		if (!s.fallback || s.hidden || scroller.current === null || content.current === null) return;
		s.kept = s.owner.kind === "place" ? visibleRows(scroller.current, groupBoxes(content.current)) : [];
	}, []);

	/** The fallback puts the reader's row back where it was, once, at rest; then reads it again. */
	const keepRow = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (!s.fallback || element === null || s.gesture?.active === true) return;
		const top = s.owner.kind === "place" ? keptAt(element, s.kept) : undefined;
		if (top !== undefined) write(top);
		readKept();
	}, [readKept, write]);

	/** Draws from row `at` on (1 or less: every row, the edge first), from the next render on. */
	const drawFrom = useCallback((at: number) => {
		state.current.cut = at <= 1 ? undefined : indexRef.current.anchors[at];
		redraw((n) => n + 1);
	}, []);

	/** Puts the list at its end, unless the reader moves it. */
	const pin = useCallback(() => {
		const element = scroller.current;
		if (element === null || gestured()) return;
		const end = endTop(element);
		if (element.scrollTop === end) return;
		state.current.pinnedFrom = element.scrollTop;
		write(end);
	}, [gestured, write]);

	/** `owner` moves the scroll position from now on. */
	const own = useCallback((owner: Owner) => {
		const s = state.current;
		if (s.owner === owner) return;
		if (s.owner.kind === "glide") s.owner.glide.stop();
		s.owner = owner;
		// The rows read for another owner, or before the list moved by one, are no longer where the reader is.
		s.kept = [];
		if (owner.kind === "end" || owner.kind === "glide") setAway(false);
		else if (owner.kind !== "reveal") {
			setAway(true);
			clearTimeout(s.stay);
			setStaying(false);
		}
	}, []);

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

	/**
	 * In Safari, a frame at a time while there is something to do: draws the nearest rows wanted within reach, those of a
	 * group that let go of them (`reach.ts`) or the next above the ones drawn, and has the groups left behind cost
	 * nothing. Each frame reads the layout first, as the last one left it, and changes it once.
	 */
	const ahead = useCallback(
		function next(): void {
			const s = state.current;
			if (reach === undefined || s.aheadFrame !== 0) return;
			s.aheadFrame = requestAnimationFrame((from) => {
				s.aheadFrame = 0;
				const element = scroller.current;
				if (element === null || s.hidden || s.owner.kind === "restore" || s.owner.kind === "reveal") return;
				const flicking = gestured();
				const within = (flicking ? AHEAD.flicking : AHEAD.resting) * element.clientHeight;
				const above = s.from > 1 ? element.scrollTop - startTop(element) : Number.POSITIVE_INFINITY;
				const emptied = reach.emptiedWithin() ?? Number.POSITIVE_INFINITY;
				if (Math.min(above, emptied) >= within) {
					// Nothing to draw: at rest, what the reader left behind costs nothing from now on.
					if (flicking ? reach.skipMost() : reach.tidy()) next();
					return;
				}
				if (flicking) reach.skipMost();
				if (emptied <= above) flushSync(() => reach.fillNearest());
				else {
					// Whole groups at rest: each is a layer, and few large ones cost less than many small.
					const fit = flicking ? Math.max(2, Math.floor(AHEAD_MS / s.rowMs)) : GROUP_ROWS;
					const rows = Math.min(s.from - 1, GROUP_ROWS, fit);
					flushSync(() => drawFrom(s.from - rows));
					s.rowMs = (s.rowMs + (performance.now() - from) / rows) / 2;
				}
				next();
			});
		},
		[drawFrom, gestured, reach],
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
			if (s.fallback) {
				const column = element.firstElementChild as HTMLElement;
				const views = gestured() ? AHEAD.flicking : AHEAD.resting;
				if (s.owner.kind === "end" && !gestured() && length - s.from > TRIM_PAST) {
					// Never into what hangs past the column: the column ends where the scroller stands.
					const hangs = s.grouped?.groups.find((group) => group.hangs)?.from ?? length;
					const to = Math.min(
						length - TRIM_TO,
						hangs - KEEP_ROWS,
						selected(content.current, indexRef.current) ?? length,
					);
					if (to > s.from) drawFrom(to);
				} else if (above && column.offsetHeight - hangHeight(column) < view) drawFrom(s.from - STEP_ROWS);
				else ahead();
				if (s.owner.kind === "end" ? room < view && !above : top < views * view && s.from <= AHEAD_ROWS)
					if (latest.current.earlier || !above) asks();
				return;
			}
			if (s.owner.kind === "end") {
				// Filling a tall viewport stops short of the trim's bound, so the two never take turns.
				if (!gestured() && length - s.from > TRIM_PAST)
					drawFrom(Math.min(length - KEEP_ROWS, selected(content.current, indexRef.current) ?? length));
				else if (room < view && above && length - s.from + STEP_ROWS <= TRIM_PAST) drawFrom(s.from - STEP_ROWS);
				else if (room < view && !above) asks();
				return;
			}
			if (top >= EARLIER_WITHIN * view) return;
			// No browser keeps a row at the first pixel: a step down first.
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
		[ahead, drawFrom, earlierWanted, gestured, write],
	);

	/** Draws row `at` and the rows after it, where it was let go of; whether it had to. */
	const drawn = useCallback(
		(at: number) => {
			const s = state.current;
			const group = s.grouped?.of.get(latest.current.rows[at]!.key);
			if (group !== undefined && reach?.fill(group.id) === true) return true;
			if (at === 0 ? s.edge : at >= s.start) return false;
			drawFrom(at - STEP_ROWS);
			return true;
		},
		[drawFrom, reach],
	);

	/** The drawn row at index `at` (its wrapper). */
	const rowAt = useCallback((at: number) => {
		const { edge, start, fallback } = state.current;
		if (fallback) {
			const key = latest.current.rows[at]!.key;
			return content.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`) ?? undefined;
		}
		return content.current?.children[at === 0 ? 0 : (edge ? 1 : 0) + at - start] as HTMLElement | undefined;
	}, []);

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
	 * In Safari the scroller stands on its column's end. A conversation drawn from its start that doesn't fill the view
	 * stands on its top instead (nothing can come above it, and on its end it would hang at the view's lower edge).
	 */
	const stand = useCallback(() => {
		const element = scroller.current;
		const column = content.current;
		const s = state.current;
		// The to-end glide counts on the side it started from.
		if (element === null || column === null || !s.fallback || s.owner.kind === "glide" || gestured()) return;
		const hung = column.lastElementChild!.firstElementChild as HTMLElement;
		// A browser that stops at its column's end never shows what hangs past it: there it lies in the column. WebKit
		// scrolls on into it.
		if (reversed(element) && element.scrollHeight + AT_END < column.offsetHeight + hung.offsetHeight)
			element.dataset.stops = "";
		const short = column.offsetHeight - hangHeight(column) < element.clientHeight;
		const onEnd = s.from > 1 || latest.current.earlier || !short;
		if (reversed(element) === onEnd) return;
		const fromTop = element.scrollTop - startTop(element);
		element.toggleAttribute("data-reversed", onEnd);
		write(fromTop + startTop(element));
	}, [gestured, write]);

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
			stand();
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
		},
		[check, keepRow, stand, own, pin, seek, steer],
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
				for (const row of s.fresh.splice(0, laid)) if (row.isConnected) row.dataset.seen = "";
				mark();
			});
		});
	}, []);

	/** A row's wrapper mounted: marked seen after its first layout (`markSeen`). */
	const mounted = useCallback((element: HTMLDivElement | null) => {
		// React calls a ref without a cleanup with null as its element goes.
		if (element !== null) state.current.fresh.push(element);
	}, []);

	// After a commit that changed what it reads (the rows, the rows drawn, the reveal or a step): the end followed,
	// rows drawn or let go of, the chrome answered. Not after every commit: each reads the layout, which forces one. A
	// row growing and the viewport's size come by the observer, the reader's scroll by its event.
	// biome-ignore lint/correctness/useExhaustiveDependencies: what the layout effect reads, by its change.
	useLayoutEffect(() => {
		again.current = afterLayout;
		afterLayout();
		markSeen();
	}, [afterLayout, markSeen, index, from, start, edge, props.reveal, props.growing, step]);

	/** The reader's scroll settled: the end followed again, rows drawn or let go of. */
	const atRest = useCallback(() => {
		const s = state.current;
		s.steps = 0;
		stand();
		if (s.owner.kind === "end") pin();
		else keepRow();
		check();
		ahead();
	}, [ahead, check, keepRow, pin, stand]);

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
			if (s.width !== element.clientWidth) {
				if (s.width !== 0) reach?.relaid();
				s.width = element.clientWidth;
			}
			if (s.owner.kind === "end") pin();
			else keepRow();
			sawHeights(element, s);
		});
	}, [reach, keepRow, pin]);
	useEffect(() => () => observer?.disconnect(), [observer]);
	// Unmounted, nothing of the list waits: a queued frame would keep the list's callbacks, and through `latest` the props
	// and what they close over (after an apply, the code of the generation the list was rendered by).
	useEffect(
		() => () => {
			const s = state.current;
			if (s.owner.kind === "glide") s.owner.glide.stop();
			clearTimeout(s.stay);
			cancelAnimationFrame(s.steerFrame);
			cancelAnimationFrame(s.revealFrame);
			cancelAnimationFrame(s.seenFrame);
			cancelAnimationFrame(s.aheadFrame);
			s.seenFrame = 0;
			s.aheadFrame = 0;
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

	// What hangs past the column grows without the column: observed by itself.
	const observeHung = useCallback(
		(element: HTMLDivElement) => {
			observer?.observe(element, { box: "border-box" });
			return () => observer?.unobserve(element);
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
			// A try: no bounce past the list's ends. Undecided, a matter of feel (Mario).
			if (s.fallback && localStorage.getItem("transcript-bounce") === "none") element.dataset.unbounced = "";
			const stopNear = near?.attach(element);
			const stopReach = reach?.attach(element);
			const gesture = new ScrollGesture(
				atRest,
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
			const atEnd = () => fromEnd(element) <= AT_END;
			const unlisten = listenToReader(element, gesture, {
				// The reader's own move stops a glide where it is, and where it stopped says whether the list follows the end.
				started: () => {
					if (s.owner.kind === "glide") own(atEnd() ? END : PLACE);
				},
				moved: readerTakes,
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
				stopReach?.();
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
		[observer, atRest, own, afterLayout, readerTakes, near, reach],
	);

	// A scroll: the reader's own (by any input: a wheel, a finger, a key, the scroll bar) ends a visit's reveal, and
	// leaves or reaches the end (the list's own writes, a glide's and the chrome's don't); near the top, rows let go of are
	// drawn again, or earlier entries asked for.
	const onScroll = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		s.gesture?.scrolled();
		s.steps = 0;
		const ours = s.programmatic !== undefined && Math.abs(element.scrollTop - s.programmatic) <= 1;
		s.programmatic = undefined;
		// Not as the chrome puts the list back or a message is steered to: those scrolls are no finger's.
		if (s.fallback && !ours && s.owner.kind === "place") s.gesture?.unheard();
		const up = s.lastTop - element.scrollTop;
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
		s.lastTop = element.scrollTop;
		sawHeights(element, s);
		// Within `AT_END` of the end, a move up is still the reader leaving it (read as at the end, the list followed it
		// again and pinned it under each step of the move, which jittered); only exactly at the end does it stay there.
		const atEnd = up > 0 && !bounced ? fromEnd(element) < 1 : fromEnd(element) <= AT_END;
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
		if (!ours) readKept();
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
		const glide = glideToEnd(element, write, () => {
			own(END);
			pin();
			check();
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
	const draw = (at: number) => {
		const anchor = index.anchors[at]!;
		return (
			<ListRow
				key={rows[at]!.key}
				row={rows[at]!}
				anchor={anchor}
				alias={at === aliasAt ? wantedAlias : undefined}
				visit={props.reveal?.key === anchor ? props.reveal.visit : undefined}
				renderRow={props.renderRow}
				mounted={mounted}
			/>
		);
	};
	const drawnRows: ReactNode[] = [];
	if (groups === undefined)
		for (let at = edge ? 0 : start; at < rows.length; at = at === 0 ? start : at + 1) drawnRows.push(draw(at));
	const drawGroup = (group: Group) => {
		const revealAt = props.reveal?.key === undefined ? undefined : index.of(props.reveal.key);
		const holds = (at: number | undefined) => at !== undefined && at >= group.from && at < group.to;
		return (
			<RowGroup
				key={group.id}
				group={group}
				rows={rows}
				anchors={index.anchors}
				draws={reach?.draws(group.id) !== false}
				settled={group.to <= settled}
				alias={holds(aliasAt) ? { at: aliasAt!, key: wantedAlias! } : undefined}
				visit={holds(revealAt) ? props.reveal : undefined}
				renderRow={props.renderRow}
				mounted={mounted}
				watch={reach?.watch}
			/>
		);
	};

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
				<div
					ref={observeContent}
					className={`${styles.content} ${column.column}${groups === undefined ? "" : ` ${styles.grouped}`}`}
					data-selectable=""
				>
					<NearContext value={near?.nearness}>
						<RowsAbove value={start > 1}>
							{groups === undefined ? (
								drawnRows
							) : (
								<>
									{edge && rows.length > 0 ? draw(0) : null}
									{groups.groups.filter((group) => !group.hangs).map(drawGroup)}
									<div className={styles.hang} data-hang="">
										<div ref={observeHung} className={styles.hung}>
											{groups.groups.filter((group) => group.hangs).map(drawGroup)}
										</div>
									</div>
								</>
							)}
						</RowsAbove>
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

/** What `RowGroup` takes: its group of `rows`, with what a row of it is asked by or revealed for. */
type RowGroupProps<R extends { readonly key: string }> = {
	readonly group: Group;
	readonly rows: readonly R[];
	readonly anchors: readonly string[];
	readonly draws: boolean;
	/** None of its rows changes any more. */
	readonly settled: boolean;
	readonly alias: { readonly at: number; readonly key: string } | undefined;
	readonly visit: Reveal | undefined;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
	readonly mounted: (element: HTMLDivElement | null) => void;
	readonly watch: Reach["watch"] | undefined;
};

/** A group's box with its rows, or without them (`reach.ts`). Drawn again only when one of its own rows changes. */
const RowGroup = memo(
	function RowGroup<R extends { readonly key: string }>(props: RowGroupProps<R>) {
		const { group, rows, anchors, alias, visit } = props;
		const own: ReactNode[] = [];
		if (props.draws)
			for (let at = group.from; at < group.to; at++)
				own.push(
					<ListRow
						key={rows[at]!.key}
						row={rows[at]!}
						anchor={anchors[at]!}
						alias={alias?.at === at ? alias.key : undefined}
						visit={visit?.key === anchors[at] ? visit?.visit : undefined}
						renderRow={props.renderRow}
						mounted={props.mounted}
					/>,
				);
		return (
			<div
				ref={props.watch}
				className={styles.group}
				data-group={group.id}
				data-emptied={props.draws ? undefined : ""}
				data-settled={props.settled ? "" : undefined}
			>
				{own}
			</div>
		);
	},
	(before, after) => {
		const size = after.group.to - after.group.from;
		if (size !== before.group.to - before.group.from || before.draws !== after.draws) return false;
		if (before.settled !== after.settled) return false;
		if (before.alias !== undefined || after.alias !== undefined || before.visit !== after.visit) return false;
		if (before.renderRow !== after.renderRow || before.mounted !== after.mounted) return false;
		if (before.rows === after.rows && before.group.from === after.group.from) return true;
		for (let at = 0; at < size; at++) {
			const [was, is] = [before.group.from + at, after.group.from + at];
			if (before.rows[was] !== after.rows[is] || before.anchors[was] !== after.anchors[is]) return false;
		}
		return true;
	},
) as <R extends { readonly key: string }>(props: RowGroupProps<R>) => ReactNode;

/** What `ListRow` takes. */
type ListRowProps<R extends { readonly key: string }> = {
	readonly row: R;
	readonly anchor: string;
	readonly alias: string | undefined;
	readonly visit: Visit | undefined;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
	readonly mounted: (element: HTMLDivElement | null) => void;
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

/** The groups of rows in `rowsBox`, in order: the column's, then what hangs past it. */
function groupBoxes(rowsBox: HTMLElement): HTMLElement[] {
	return [...rowsBox.querySelectorAll<HTMLElement>("[data-group]")];
}

/** How much of `column`'s height is what came after the list opened: none of it where that hangs past it. */
function hangHeight(column: HTMLElement): number {
	return (column.lastElementChild as HTMLElement).offsetHeight;
}

/** The index of the first row in `rowsBox` the reader's selection holds, if it holds one. */
function selected(rowsBox: HTMLElement | null, index: RowIndex): number | undefined {
	const selection = document.getSelection();
	if (rowsBox === null || selection === null || selection.rangeCount === 0 || selection.isCollapsed) return undefined;
	const { startContainer } = selection.getRangeAt(0);
	if (!rowsBox.contains(startContainer)) return startContainer.contains(rowsBox) ? 0 : undefined;
	const from = startContainer instanceof Element ? startContainer : startContainer.parentElement;
	const row = from?.closest<HTMLElement>("[data-scroll-anchor]");
	// On the rows box or a group itself (Select all of the region): it holds every row.
	return row === null || row === undefined ? 0 : index.of(row.dataset.scrollAnchor!);
}
