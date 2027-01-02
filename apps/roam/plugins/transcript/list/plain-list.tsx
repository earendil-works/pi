// The transcript's list: every row drawn is plain DOM, laid out by the browser, and no row is placed by hand. A row is
// laid out whole once as it is drawn (its own height, no estimate), then skipped while off screen at that height
// (`content-visibility: auto`, `data-seen`), and the browser's scroll anchoring keeps the reader's row where rows come
// above it. A selection (also one dragged past the list's edge), find in page and copy see every row drawn.
//
// The list writes the scroll position only to follow its end, for the to-end glide, a revealed message and the
// chrome's Back (page.md, "A list keeps its reader's row"). Absolute writes wait out a finger or the mouse down,
// a fling or a wheel still moving (`gesture.ts`). A wheel still asking for earlier rows at the loaded top can get
// one step there by a relative scroll (`wheelAtTop`). One owner moves the list at a time (`Owner`).
//
// What is drawn: a conversation opens with its newest `KEEP_ROWS` rows, however many its model holds. Within a few
// viewports of the top, the list draws `STEP_ROWS` more rows above, from the model, and once every row the model holds
// is drawn asks for an earlier page; a page that arrives is drawn `STEP_ROWS` at a time as well. Back at the end and at
// rest, a conversation drawn past `TRIM_PAST` rows goes back to its newest `KEEP_ROWS` (never cutting a row a
// selection holds; the rows' data stays in the model). In Safari during a run, the list draws further ahead at rest
// and keeps more rows at its end (`STOCK_VIEWS`, `STOCK_ROWS`), so fewer flicks have to wait for rows above.
//
// The top edge is never the row the browser keeps (`overflow-anchor: none` on it, and on the row after it or a gap,
// which is drawn anew as a page arrives there): it stays first as a page arrives below it, and a reader kept by it
// would be carried page by page to the conversation's start. Chromium keeps no row at the scroller's first pixel at
// all, so there no earlier page is asked for: the list steps a pixel down first (once no finger is down).
//
// In Safari the list doesn't count on scroll anchoring (`anchors`): before 27 it has none, and from 27 on a finger undoes
// it. So nothing keeps the reader's row on its own there, and Safari drops a write while its scroll moves (iOS stops the
// fling, macOS draws it for a frame and goes on from where it was). So the scroller stands on the side that doesn't change (`edges.ts`): on its end while nothing grows there
// (`flex-direction: column-reverse`: rows coming or changing above the reader, an earlier page, rows drawn again, a
// message folding, move nothing, with no write, also during a flick). When a reader leaves a growing answer, keep that
// end fixed and let new lines overflow the column below it: the reader can reach both sides by hand. Where the browser
// can't scroll below it, turn to stand on the top instead while a run goes on (rows above wait for rest or a wheel
// stopped at the edge). What still moves the reader is put back at rest by a small fallback (`keep-row.ts`), with one
// write. There only, groups of rows
// paint on their own layers (`row-groups.ts`); far from the reader a settled row keeps its height and text
// but lets its contents go (`layered-rows.ts`).

import { IconButton } from "@earendil-works/elanor-react";
import { ArrowDownwardIcon } from "@earendil-works/pi-roam/v1/web";
import {
	memo,
	type ReactNode,
	useCallback,
	useEffect,
	useInsertionEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import column from "../column.module.css";
import { watchRowEffects } from "../row-effects.ts";
import { endTop, fromEnd, reversed, scrollsPastZero, startTop } from "./edges.ts";
import { listenToReader, ScrollGesture, SETTLE_MS } from "./gesture.ts";
import { type Glide, glideToEnd, tokenMs } from "./glide.ts";
import { firstKept, type KeptRow, keptAt, rowElements, visibleRows } from "./keep-row.ts";
import { LayeredRows, LayeredRowsContext, type Spare } from "./layered-rows.ts";
import { listNearness, NearContext } from "./near.ts";
import styles from "./plain-list.module.css";
import { type Batches, groupRows } from "./row-groups.ts";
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
function anchors(): boolean {
	return CSS.supports("overflow-anchor", "auto") && !CSS.supports("font", "-apple-system-body");
}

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
 * where they wait for the list's rest while an answer is written, and a flick already going as one starts should seldom
 * reach the top of the drawn rows.
 */
const EARLIER_WITHIN = 3;
const EARLIER_WITHIN_FALLBACK = 10;
/** A wheel can keep the list from drawing above for seconds during a run. At rest, stock up to this
 * many viewports above the reader in small steps, at most this many rows while following the end. */
const STOCK_VIEWS = 30;
const STOCK_ROWS = 150;
const STOCK_STEP = 2;
/** Let the first paint, the start of a run and a reader who just scrolled go first. */
const STOCK_QUIET_MS = 250;
/** A wheel asking again at the same top for this long: give it the next step. */
const EDGE_WAIT_MS = 700;
/** Within this many pixels of the end, the reader is at the end. */
const AT_END = 4;
/** A wheel's last step came a 134 ms frame late on Safari. Keep up to eight growths, not an entire wheel gesture. */
const WHEEL_ENDS = 8;
/** The keys a browser scrolls the focused list by. */
const SCROLLS = new Set(["ArrowUp", "ArrowDown", " ", "Home", "End", "PageUp", "PageDown"]);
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
	/** Whether this row can share a layer with others (never the live answer). */
	readonly settled?: (row: R) => boolean;
	/** A settled row that can give up its contents far from the reader (not a gap, a card or a plugin's entry). */
	readonly mayRest?: (row: R) => boolean;
	/** A large block that should start on its own layer, even once settled. */
	readonly ownLayer?: (row: R) => boolean;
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
	 * Whether rows at the end may grow (a run is going on: an answer streaming, a call's output). In Safari
	 * new lines overflow the end the reader left, without moving that end (`edges.ts`).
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
type SeenHeights = {
	fallback: boolean;
	both: boolean;
	lastStart: number;
	lastEnd: number;
	gesture: ScrollGesture | undefined;
	spring: { leaveAbove: number; held?: number; kind: "past" | "caught" | "turned" | "left" } | undefined;
	lastTop: number;
	lastHeight: number;
	lastClient: number;
	changedAt: number;
	changedBy: number;
	reachedTop: number | undefined;
	wheelEnds: number[];
};

/** Only after leaving the spring can the same gesture run past the end again. */
function pastEnd(seen: SeenHeights, top: number, edge: number): void {
	if (top <= edge || top <= seen.lastTop) return;
	if (!seen.spring || seen.spring.kind === "left") seen.spring = { leaveAbove: edge - 2, kind: "past" };
}

/** A turn away, heard by its input or seen as the reader moves above the old edge. */
function turned(seen: SeenHeights): boolean {
	return seen.spring?.kind === "turned" || seen.spring?.kind === "left";
}

/** Notes `element`'s content and viewport heights as the list's last seen ones, and their change as a recent one. */
function sawHeights(element: HTMLElement, seen: SeenHeights): void {
	const height = element.scrollHeight;
	const client = element.clientHeight;
	const by = Math.abs(height - seen.lastHeight) + Math.abs(client - seen.lastClient);
	// A downward flick can reach the end just before the answer grows. Either the resize
	// observer or the scroll event sees the growth first. Remember an exact landing for
	// that event, and a flick past the end until its spring comes to rest.
	// A prepend in the reversed column adds to the height, not to the end.
	const end = seen.lastEnd;
	seen.lastEnd = endTop(element);
	seen.lastStart = startTop(element);
	if (seen.lastEnd > end && client === seen.lastClient && (seen.both || !reversed(element))) {
		const top = element.scrollTop;
		if (top > seen.lastTop && Math.abs(end - top) < 1) seen.reachedTop = top;
		if (seen.fallback && seen.gesture?.active) pastEnd(seen, top, end);
		// In Safari even the position may arrive after several resizes. Remember
		// only actual ends, not the range between them, for the wheel step in flight.
		if (seen.fallback && seen.gesture?.wheelingDown && end > seen.lastTop) {
			if (seen.wheelEnds.length === WHEEL_ENDS) seen.wheelEnds.shift();
			seen.wheelEnds.push(end);
		}
	} else if (client !== seen.lastClient || seen.lastEnd < end) seen.wheelEnds.length = 0;
	seen.lastHeight = height;
	seen.lastClient = client;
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
	const [layers] = useState(() => (CSS.supports("font", "-apple-system-body") ? new LayeredRows() : undefined));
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
		/**
		 * The first row drawn after the edge, by its anchor: rows before it are not drawn (let go of, or arrived above it
		 * with an earlier page). Pinned to the first row drawn after each commit, so a page arriving above is drawn a step
		 * at a time; none: every row (a cut whose row went).
		 */
		cut: opening,
		/** The index of the first row drawn, as the last render drew it (0: the edge). */
		from: 0,
		/** Whether the edge is drawn, and the first row drawn after it. */
		edge: true,
		start: 1,
		first: undefined as string | undefined,
		/** Whether the list doesn't count on the browser to keep a row (`anchors`): its fallback (`keep-row.ts`) does. */
		fallback: false,
		/** WebKit can scroll both up and down from zero: history above, new lines below. */
		both: false,
		lastStart: 0,
		lastEnd: 0,
		/** The reader's first visible rows: what the fallback puts back, and every browser's list as its pane is moved. */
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
		/** A flick past the end springs back to the old end. A finger can catch it,
		 * turn up (one late step down can still come), then leave it above that edge. */
		spring: undefined as SeenHeights["spring"],
		springFrame: 0,
		/** A pending scroll to the end as it was before the rows grew. */
		reachedTop: undefined as number | undefined,
		wheelEnds: [] as number[],
		/** Where the list's last pin moved from: a scroll back there undoes the pin (Safari's rubber band settling). */
		pinnedFrom: undefined as number | undefined,
		/** A position seen as inline code was replaced, for the scroll that follows. */
		swappedTop: undefined as number | undefined,
		/** The reader scrolled since the list last asked for an earlier page (an addressed visit pages only then). */
		readerScrolled: false,
		/** The steps drawn above since the last scroll or rest (`EVEN_STEPS`). */
		steps: 0,
		/** A small step above while the reader is at rest during a run. */
		stockFrame: 0,
		stockAfter: 0,
		edgeAt: 0,
		stockTimer: 0 as ReturnType<typeof setTimeout> | 0,
		/** Rows mounted since the last `markSeen`, to mark seen once laid out. */
		fresh: [] as HTMLElement[],
		hidden: false,
		/** The width its rows were last laid out for. */
		width: 0,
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
	useLayoutEffect(() => {
		latest.current = props;
		indexRef.current = index;
		s.from = from;
		s.start = start;
		s.edge = edge;
		s.first = index.anchors[start];
		// Pinned to the first row drawn: an earlier page arriving above it waits for the reader's steps up.
		s.cut = s.first;
	});

	/** Whether the row whose anchor is `anchor` is known by `earlier` too (a streaming answer's key, once committed). */
	const names = useCallback((anchor: string, earlier: string) => {
		const at = indexRef.current.of(earlier);
		return at !== undefined && at === indexRef.current.of(anchor);
	}, []);

	/** Whether the reader moves the list (absolute writes wait). */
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

	/** Reads the reader's first visible rows (what a correction puts back). */
	const readKept = useCallback(() => {
		const s = state.current;
		if (s.hidden || scroller.current === null || content.current === null) return;
		s.kept = s.owner.kind === "place" ? visibleRows(scroller.current, content.current) : [];
	}, []);

	/**
	 * At rest, the fallback puts the reader's row back once. If this layout draws another step above, decide
	 * from the position the reader will have but keep measuring from the same row until the last step. Writing
	 * every step rounds the position every time, and the reader drifts.
	 */
	const keepRow = useCallback(
		(draw?: (top?: number) => boolean | undefined) => {
			const element = scroller.current;
			const s = state.current;
			const keeping =
				s.fallback &&
				element !== null &&
				s.owner.kind === "place" &&
				!gestured() &&
				element.dataset.capped === undefined;
			const top = keeping ? keptAt(element, s.kept, names) : undefined;
			const drawing = draw?.(top);
			// With no correction yet (the reader just took the list), remember their row before drawing above.
			if (!keeping || (drawing && top !== undefined)) return;
			// WebKit can truncate each write. Keep measuring from the same row while stocking
			// across frames, or those fractions add up to a visible drift.
			if ((s.stockFrame !== 0 || s.stockTimer !== 0) && s.kept.length !== 0) {
				if (top !== undefined) write(Math.round(top));
				return;
			}
			if (top !== undefined) write(top);
			readKept();
		},
		[gestured, names, readKept, write],
	);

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
		// A Find match can wake its row before WebKit delivers the scroll event.
		if (
			state.current.fallback &&
			state.current.lastTop - element.scrollTop > element.clientHeight / 2 &&
			foundHere(element)
		)
			return;
		state.current.pinnedFrom = element.scrollTop;
		write(end);
	}, [gestured, write]);

	/** `owner` moves the scroll position from now on. */
	const own = useCallback(
		(owner: Owner) => {
			const s = state.current;
			if (s.owner === owner) return;
			if (s.owner.kind === "glide") s.owner.glide.stop();
			s.owner = owner;
			// The rows read for another owner, or before the list moved by one, are no longer where the reader is. Read them
			// now: a finger may be down already, and what comes before its first scroll must not carry the reader.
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

	// A step only at rest during a run. Check again in the frame that commits it:
	// a new flick may already have started since the last layout.
	const stock = useCallback(
		function schedule() {
			const s = state.current;
			if (s.stockFrame !== 0 || s.stockTimer !== 0) return;
			const wait = s.stockAfter - performance.now();
			if (wait > 0) {
				s.stockTimer = setTimeout(() => {
					s.stockTimer = 0;
					schedule();
				}, wait);
				return;
			}
			s.stockFrame = requestAnimationFrame(() => {
				s.stockFrame = 0;
				const element = scroller.current;
				if (
					element === null ||
					s.hidden ||
					!latest.current.growing ||
					(!s.both && reversed(element)) ||
					gestured() ||
					(s.owner.kind !== "end" && s.owner.kind !== "place") ||
					element.scrollTop !== s.lastTop ||
					element.scrollTop < startTop(element) ||
					element.scrollTop - startTop(element) >= STOCK_VIEWS * element.clientHeight ||
					(s.owner.kind === "end" && indexRef.current.anchors.length - s.from >= STOCK_ROWS) ||
					!earlierWanted(false)
				)
					return;
				if (s.stockAfter > performance.now()) schedule();
				else if (s.from > 1) {
					// A wheel step can take the list from its end without moving a pixel.
					// No scroll event has read the reader's row then.
					if (s.owner.kind === "place" && s.kept.length === 0) readKept();
					const first = s.owner.kind === "end" ? indexRef.current.anchors.length - STOCK_ROWS : 1;
					flushSync(() => drawFrom(Math.max(first, s.from - STOCK_STEP)));
				} else if (latest.current.earlier) latest.current.onEarlier();
			});
		},
		[drawFrom, earlierWanted, gestured, readKept],
	);

	/**
	 * Near the top, draws `STEP_ROWS` more rows above, or asks for earlier entries once every row is drawn (at the first
	 * pixel, where the browser keeps no row, it steps a pixel down at rest first); at the end and at rest, goes back to the
	 * newest `KEEP_ROWS` past `TRIM_PAST`. Returns true for another step above the reader (`at`: where the
	 * fallback will put them).
	 */
	const check = useCallback(
		(at?: number) => {
			const element = scroller.current;
			const s = state.current;
			if (element === null || s.hidden || s.owner.kind === "restore" || s.owner.kind === "reveal") return;
			const view = element.clientHeight;
			// From the top, whichever edge the scroller stands on.
			const top = (at ?? element.scrollTop) - startTop(element);
			const room = element.scrollHeight - view;
			const length = indexRef.current.anchors.length;
			// Rows above not drawn yet (let go of, or arrived with an earlier page).
			const above = s.from > 1;
			const asks = () => {
				if (!earlierWanted(s.readerScrolled)) return;
				s.readerScrolled = false;
				latest.current.onEarlier();
			};
			const stocking = s.fallback && latest.current.growing && !latest.current.deferEarlier;
			if (
				stocking &&
				!gestured() &&
				top < STOCK_VIEWS * view &&
				(above || latest.current.earlier) &&
				(s.owner.kind === "place" || (s.owner.kind === "end" && length - s.from < STOCK_ROWS))
			)
				stock();
			if (s.owner.kind === "end") {
				// Leave room between filling and trimming, even as the run adds rows.
				const keep = stocking ? STOCK_ROWS : KEEP_ROWS;
				if (!gestured() && length - s.from > TRIM_PAST + keep - KEEP_ROWS)
					drawFrom(Math.min(length - keep, selected(content.current, s) ?? length));
				else if (room < view && above && length - s.from + STEP_ROWS <= TRIM_PAST) drawFrom(s.from - STEP_ROWS);
				else if (room < view && !above) asks();
				return;
			}
			if (top >= (s.fallback ? EARLIER_WITHIN_FALLBACK : EARLIER_WITHIN) * view) return;
			// Standing on its top, rows drawn above would move the reader while they scroll: they wait for rest (under a
			// finger its next move would undo the write that puts the reader's row back).
			if (s.fallback && !reversed(element) && (gestured() || element.scrollTop < 0)) return;
			// Nor may they come under a key's smooth scroll, but where it has run into the top.
			if (s.fallback && s.gesture?.keyed && top >= 1) return;
			// No browser keeps a row at the first pixel: a step down first. A scroller standing on its end needs none.
			if (top < 1 && !s.fallback) {
				// At the first pixel a flick has ended (it ran into the top): only a finger still down holds the step back.
				if (room >= 1 && s.gesture?.pressed !== true && (above || latest.current.earlier)) write(1);
			} else if (above) {
				// Under a held key they come only here, where it has run into the top: enough for some presses more.
				const rows =
					s.fallback && s.gesture?.keyed ? AHEAD_ROWS : STEP_ROWS * 2 ** Math.max(0, s.steps - EVEN_STEPS);
				s.steps += 1;
				drawFrom(s.from - rows);
				if (s.from - rows <= AHEAD_ROWS && latest.current.earlier) asks();
				return true;
			} else asks();
		},
		[drawFrom, earlierWanted, gestured, stock, write],
	);

	/** Draws row `at` and the rows after it, where it was let go of; whether it had to. */
	const drawn = useCallback(
		(at: number) => {
			const s = state.current;
			if (at === 0 ? s.edge : at >= s.start) return false;
			drawFrom(at - STEP_ROWS);
			return true;
		},
		[drawFrom],
	);

	/** The drawn row at index `at` (its wrapper). */
	const rowAt = useCallback((at: number) => {
		const { edge, start } = state.current;
		const box = content.current;
		return box === null ? undefined : rowElements(box)[at === 0 ? 0 : (edge ? 1 : 0) + at - start];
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
	 * Near the chat's start, the browser moves the position down where what is below gets shorter, if only for one layout
	 * (a line goes before its answer is there, a block is written anew). Put it back once there is room again; whether it
	 * did. Not a reader's move, nor a match that Find brought up.
	 */
	const uncut = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		if (element === null || !s.both || s.owner.kind !== "place" || gestured()) return false;
		if (element.dataset.capped === undefined || element.dataset.restoring !== undefined) return false;
		if (s.lastTop - s.lastStart > element.clientHeight || element.scrollTop <= s.lastTop) return false;
		if (startTop(element) > s.lastTop || foundHere(element)) return false;
		write(s.lastTop);
		return true;
	}, [gestured, write]);

	/**
	 * Hold the end a reader left. Let the new lines overflow and keep them reachable at positive
	 * positions. Only at rest at the end or after the run let the column go back to ending at zero.
	 */
	const turn = useCallback(() => {
		const element = scroller.current;
		const s = state.current;
		const box = content.current;
		// The to-end glide counts on the side it started from.
		if (element === null || box === null || !s.fallback || s.hidden || s.owner.kind === "glide") return;
		// The end the reader left stays held while the chrome puts them back beside it.
		if (s.owner.kind === "restore" && element.dataset.capped !== undefined) return;
		const growing = latest.current.growing;
		const onEnd = s.both || !growing;
		const capped = element.dataset.capped !== undefined;
		if (gestured() || (s.both && growing && s.owner.kind === "place")) {
			// Even a browser that can't reach positive positions must wait out a flick before turning.
			if (!reversed(element) || (!growing && !capped) || s.owner.kind !== "place") return;
			const row = firstKept(s.kept, names);
			if (row === undefined) return;
			const rect = element.getBoundingClientRect();
			if (rect.width === 0) return;
			uncut();
			const scale = element.offsetWidth / rect.width;
			// At the chat's start the browser itself moves the position down where what is below got shorter, and the
			// rows stay where they are: none of it is the reader's way.
			const start = startTop(element);
			const cut = element.scrollTop < start - 0.5 ? 0 : Math.max(0, start - Math.max(s.lastTop, s.lastStart));
			s.lastTop += cut;
			s.lastStart = start;
			const moved =
				(row.element.getBoundingClientRect().top - rect.top - row.top) * scale + element.scrollTop - s.lastTop;
			if (!capped || Math.abs(moved) >= 0.5) {
				if (s.both) {
					// Keep the column at its natural height: a just-drawn card above can
					// fold again before the next observer. Its change then cancels on its
					// own. Move only the lower edge by what moved the reader's row.
					const below = Number(element.dataset.scrollEnd ?? 0) - moved;
					box.style.marginBlockEnd = `${-below}px`;
					element.dataset.scrollEnd = String(below);
				} else box.style.blockSize = `${box.getBoundingClientRect().height * scale + moved}px`;
			}
			if (!capped) element.dataset.capped = "";
			return;
		}
		if (reversed(element) === onEnd && !capped) return;
		const fromTop = element.scrollTop - startTop(element);
		if (capped) {
			box.style.blockSize = "";
			box.style.marginBlockEnd = "";
			delete element.dataset.capped;
			delete element.dataset.scrollEnd;
		}
		if (reversed(element) !== onEnd) {
			if (onEnd) element.dataset.reversed = "";
			else {
				delete element.dataset.reversed;
				s.stockAfter = performance.now() + STOCK_QUIET_MS;
			}
			write(fromTop + startTop(element));
		}
		// What already moved the reader in the layout it turns after (a row arriving as the run starts, an answer growing
		// while a glide held the turn back) is put back too.
		keepRow();
	}, [gestured, keepRow, names, uncut, write]);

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
			// The chrome has put the reader back: theirs again before the column may let go of the end it holds, which moves
			// what hangs below it. Their row is read where they stand now, and kept through that.
			if (s.owner.kind === "restore" && !puttingBack(element)) own(fromEnd(element) <= AT_END ? END : PLACE);
			turn();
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
			}
			keepRow(check);
			seek();
			s.effects?.settled();
		},
		[check, keepRow, turn, own, pin, seek, steer],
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
	const settled = useCallback(() => {
		const s = state.current;
		s.steps = 0;
		s.edgeAt = 0;
		// A turn up that came back to the very end follows it again, as a list at rest there always does.
		const back = turned(s) && scroller.current !== null && fromEnd(scroller.current) < 1;
		if ((s.spring?.kind === "past" || back) && s.owner.kind === "place") own(END);
		s.spring = undefined;
		s.wheelEnds.length = 0;
		turn();
		if (s.owner.kind === "end") pin();
		// Commit a prepend and its correction together. Otherwise the next wheel can start between asking React
		// for the rows and drawing them, when it is too late to write their height back.
		if (s.fallback && scroller.current !== null && !reversed(scroller.current)) flushSync(() => check());
		else check();
		s.effects?.settled();
	}, [check, own, pin, turn]);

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
			// A pane opened or closed beside it: the page moves the list's element, which takes its position to 0, and the
			// rows are as wide as the pane now. No scroll of the reader's: their row goes back before anything counts from it.
			const width = element.clientWidth;
			const lost = s.width !== 0 && width !== s.width && Math.abs(element.scrollTop - s.lastTop) >= 1;
			if (lost && s.owner.kind === "place" && !gestured()) {
				const back = keptAt(element, s.kept, names);
				if (back !== undefined) write(back);
			}
			s.width = width;
			// A row can change size outside a render of the list (a picture arrives).
			// A place the chrome or a message put the reader at: its end is held from the first line that comes.
			if (s.both && s.owner.kind === "place" && (latest.current.growing || element.dataset.capped !== undefined))
				turn();
			if (s.owner.kind === "end") pin();
			else keepRow();
			sawHeights(element, s);
		});
	}, [gestured, keepRow, names, pin, turn, write]);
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
			s.seenFrame = 0;
			cancelAnimationFrame(s.springFrame);
			cancelAnimationFrame(s.stockFrame);
			s.stockFrame = 0;
			clearTimeout(s.stockTimer);
			s.stockTimer = 0;
		},
		[],
	);

	const observeContent = useCallback(
		(element: HTMLDivElement) => {
			content.current = element;
			const stopSheets = layers?.sheets.attach(element);
			observer?.observe(element, { box: "border-box" });
			return () => {
				stopSheets?.();
				observer?.unobserve(element);
				content.current = null;
			};
		},
		[observer, layers],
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
			s.fallback = !anchors();
			s.both = layers !== undefined && scrollsPastZero();
			// One of the two keeps the reader's row, never both.
			if (s.fallback) {
				element.style.overflowAnchor = "none";
				// It turns from one end to the other, a flex container on both (`plain-list.module.css`).
				element.dataset.turns = "";
				s.stockAfter = performance.now() + STOCK_QUIET_MS;
			}
			if (s.fallback && (s.both || !latest.current.growing)) element.dataset.reversed = "";
			const stopNear = near?.attach(element);
			const moving = () => s.gesture?.active === true || s.owner.kind === "glide";
			s.effects = watchRowEffects(
				element,
				() => {
					// Opening mid-answer, the paths in many old answers turn into chips together. WebKit
					// clamps to the shorter list in between and can lose more than half a view. Count only
					// the position seen at that swap: the same move later can be Find bringing up a hit.
					if (s.owner.kind === "end" && latest.current.growing && !s.hidden) {
						const top = element.scrollTop;
						if (top < s.lastTop) s.swappedTop = top;
					}
				},
				moving,
				uncut,
			);
			const stopLayers = layers?.attach(
				element,
				() => moving() || s.owner.kind === "restore" || s.owner.kind === "reveal",
			);
			const gesture = new ScrollGesture(
				settled,
				// WebKit can stand still past the top while the rubber band holds it there.
				() => element.scrollTop !== s.lastTop || (s.fallback && element.scrollTop < startTop(element)),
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
			s.lastEnd = endTop(element);
			s.lastStart = startTop(element);
			// Never while hidden: every position reads 0 then, and the press that opened another tab is let go of here too.
			const atEnd = () => element.clientHeight > 0 && fromEnd(element) <= AT_END;
			// A trackpad can send wheel steps against the loaded edge for seconds without
			// moving another pixel. Once the rubber band is over, give it one step above.
			const wheelAtTop = () => {
				if (
					!s.fallback ||
					reversed(element) ||
					s.owner.kind !== "place" ||
					element.scrollTop > 0 ||
					!earlierWanted(false)
				)
					return;
				if (s.edgeAt === 0) {
					s.edgeAt = performance.now() + EDGE_WAIT_MS;
					if (s.from <= AHEAD_ROWS && latest.current.earlier) latest.current.onEarlier();
					return;
				}
				if (performance.now() < s.edgeAt || s.from <= 1 || element.scrollTop < 0 || s.lastTop !== 0) return;
				s.edgeAt = 0;
				readKept();
				flushSync(() => drawFrom(s.from - AHEAD_ROWS));
				const top = keptAt(element, s.kept, names);
				if (top !== undefined) {
					// WebKit sends the difference to the scrolling thread, not a position
					// that may already be out of date by the next step of the wheel.
					element.scrollBy(0, Math.round(top - element.scrollTop));
					s.programmatic = element.scrollTop;
					s.lastTop = element.scrollTop;
					sawHeights(element, s);
				}
				readKept();
			};
			const overlay = element.parentElement!.querySelector<HTMLElement>(`:scope > .${styles.actions}`)!;
			const unlisten = listenToReader(element, overlay, gesture, {
				// The reader's own move stops a glide where it is, and where it stopped says whether the list follows the end.
				started: (source) => {
					s.wheelEnds.length = 0;
					// The browser glides to the end it saw at the key press. It may be
					// many lines higher by arrival. Count only that exact landing, never
					// a PageDown that stopped short or a key that didn't scroll.
					if (source === "key" && s.owner.kind === "place") s.wheelEnds.push(endTop(element));
					// Home can turn away from the last fraction of a spring. If End
					// comes before Home settles, that earlier turn isn't this key's.
					if (gesture.wheelingDown || (source === "key" && turned(s) && !gesture.pressed)) s.spring = undefined;
					// Before we hear the turn, remember if this press caught the spring.
					else if (s.spring && s.spring.kind !== "left") s.spring.kind = "caught";
					if (s.fallback) s.stockAfter = performance.now() + STOCK_QUIET_MS;
					if (gesture.pressed) s.edgeAt = 0;
					if (s.owner.kind === "glide") own(atEnd() ? END : PLACE);
				},
				moved: readerTakes,
				overlayWheel: (by) => element.scrollBy(0, by),
				// Away from the end at once, before a layout could pin the end back under their move.
				up: (source) => {
					if (s.spring && s.spring.kind !== "left") s.spring.kind = "turned";
					if (s.owner.kind === "end" && element.scrollHeight - element.clientHeight > AT_END) {
						own(PLACE);
						if (reversed(element)) {
							readKept();
							if (s.both && latest.current.growing) turn();
						}
					}
					if (source === "wheel" && !gesture.pressed) wheelAtTop();
				},
				lifted: () => {
					if (s.owner.kind === "place" && !turned(s) && atEnd()) own(END);
				},
			});
			// A press beside the text gives the list the focus, but in Safari leaves the caret in the composer, where a
			// conversation opens with it: the arrows, Space, Home and End go there and scroll nothing. They are the list's as
			// it has the focus; letters still go where the caret is.
			const keyed = (event: KeyboardEvent) => {
				if (event.target !== element || event.defaultPrevented || !SCROLLS.has(event.key)) return;
				if (event.ctrlKey || event.altKey || event.metaKey) return;
				const selection = document.getSelection();
				const at = selection?.anchorNode;
				const held = at instanceof Element ? at : at?.parentElement;
				if (held instanceof HTMLElement && held.isContentEditable && !element.contains(held))
					selection!.removeAllRanges();
			};
			if (s.fallback) element.addEventListener("keydown", keyed);
			// The chrome starting to put the list back, or asking for a row: heard at once, and the row it asks for drawn
			// before the frame paints (the chrome puts it back as soon as it is drawn).
			const marks = new MutationObserver(() => flushSync(() => afterLayout(true)));
			marks.observe(element, { attributes: true, attributeFilter: ["data-restoring", "data-scroll-wanted"] });
			return () => {
				marks.disconnect();
				element.removeEventListener("keydown", keyed);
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
		[
			observer,
			settled,
			own,
			afterLayout,
			readerTakes,
			near,
			layers,
			earlierWanted,
			drawFrom,
			readKept,
			turn,
			names,
			uncut,
		],
	);

	// A scroll: the reader's own (by any input: a wheel, a finger, a key, the scroll bar) ends a visit's reveal, and
	// leaves or reaches the end (the list's own writes, a glide's and the chrome's don't); near the top, rows let go of are
	// drawn again, or earlier entries asked for.
	const onScroll = () => {
		const element = scroller.current;
		const s = state.current;
		if (element === null) return;
		if (uncut()) return;
		// During the two frames after a finger's scrollend, a block swap can still slip
		// the list up. It is not a new flick: neither wait for another end nor leave this one.
		const afterEnd = s.owner.kind === "end" && s.gesture?.confirmingEnd;
		if (!afterEnd) s.gesture?.scrolled();
		s.effects?.scrolled();
		s.steps = 0;
		if (element.scrollTop > 0) s.edgeAt = 0;
		const ours = s.programmatic !== undefined && Math.abs(element.scrollTop - s.programmatic) <= 1;
		s.programmatic = undefined;
		// Not as the chrome puts the list back or a message is steered to: those scrolls are no finger's.
		if (s.fallback && !ours && s.owner.kind === "place") s.gesture?.unheard();
		const up = s.lastTop - element.scrollTop;
		const reader = gestured() && !ours;
		const end = endTop(element);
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
			element.scrollTop === s.swappedTop ||
			(s.fallback && latest.current.growing && up < element.clientHeight / 2) ||
			(performance.now() - s.changedAt < SETTLE_MS && up <= Math.min(s.changedBy, element.clientHeight));
		s.swappedTop = undefined;
		const shorter = s.fallback && element.scrollHeight < s.lastHeight && element.scrollTop - startTop(element) < 1;
		sawHeights(element, s);
		// Keep the first edge the flick ran past, not the one the answer grew to.
		// Where nothing beyond zero is reachable that first edge was zero.
		if (s.fallback && reader && !afterEnd) {
			pastEnd(s, element.scrollTop, !s.both && reversed(element) ? 0 : end);
			// As the answer grows the spring can come to rest *below* that first
			// edge. A finger catching it there sends no touch event on iOS.
			// If it held still and the answer grew beyond it, count from there.
			const spring = s.spring;
			const top = element.scrollTop;
			if (spring?.kind === "past" && (s.both || !reversed(element))) {
				// A slow spring can pause with a few pixels still to go. Allow six
				// there, not the two for rounding at the actual edge.
				if (up > 0 && spring.held === s.lastTop && end >= s.lastTop)
					spring.leaveAbove = Math.max(spring.leaveAbove, s.lastTop - 6);
				// A finger can catch the spring coming up or creeping back down.
				// Count frames, not time: one long frame is no pause in a spring.
				if (up !== 0 && top > spring.leaveAbove) {
					cancelAnimationFrame(s.springFrame);
					let frames = 0;
					s.springFrame = requestAnimationFrame(function still() {
						if (s.spring !== spring || element.scrollTop !== top) return;
						if (++frames < 3) s.springFrame = requestAnimationFrame(still);
						else spring.held = top;
					});
				}
			}
			// Only the finger goes farther up the list.
			// Then the spring is over: that same finger may fling past the end again.
			if (spring && top < spring.leaveAbove) {
				spring.kind = "left";
				if (s.owner.kind === "end") own(PLACE);
			}
		}
		const bounced = s.spring?.kind === "past" || s.lastTop > end;
		s.lastTop = element.scrollTop;
		const reached =
			up < 0 && (s.lastTop === s.reachedTop || s.wheelEnds.some((old) => Math.abs(s.lastTop - old) < 1));
		s.reachedTop = undefined;
		// A wheel step can take several frames to reach its old end. Keep those
		// exact pixels until the first crossing, a turn, or another input.
		if (up > 0 || (s.wheelEnds.length > 0 && s.lastTop >= s.wheelEnds[0]!)) s.wheelEnds.length = 0;
		// Within `AT_END` of the end, a move up is still the reader leaving it (read as at the end, the list followed it
		// again and pinned it under each step of the move, which jittered); only exactly at the end does it stay there.
		const atEnd = up > 0 && !bounced ? fromEnd(element) < 1 : fromEnd(element) <= AT_END;
		if (reader) readerTakes();
		// A scroll back to where the list's last pin moved from undoes the pin (Safari's rubber band settling at the end
		// it started from, after a pin moved the end): pinned back, once nothing holds the position.
		const unpinned =
			!ours && !reader && s.pinnedFrom !== undefined && Math.abs(element.scrollTop - s.pinnedFrom) <= 1;
		// Only a move up leaves the end: a scroll down short of an end that grows meanwhile still follows.
		// Without the reader's input too (find in page, a focused row brought into view), past the browser's clamp of a
		// pixel or so as the end comes up, but not a layout's move: the end is pinned back.
		// In WebKit a block swap can move the position up before the last downward wheel settles.
		// Its tail holds the pin back, but it didn't ask to leave the end. Pin once it settles.
		const moved =
			!ours &&
			laidOut &&
			(!reader || afterEnd || (s.fallback && latest.current.growing && s.gesture?.wheelingDown)) &&
			!(s.fallback && up > element.clientHeight / 2 && foundHere(element));
		const leaves = !ours && !bounced && !unpinned && (reader ? up > 0 : up >= 2);
		if (s.owner.kind === "end" && !atEnd && (unpinned || moved)) pin();
		else if (leaves && s.owner.kind === "end" && !atEnd) own(PLACE);
		else if (reader && s.owner.kind === "place" && !turned(s) && (atEnd || reached)) own(END);
		// Not on our own write's scroll: the fallback read the reader's rows as it wrote, and a row above changing height
		// before this event came (a long message folding under Show more) is what it still has to put back.
		if (!ours) {
			if (s.fallback) s.stockAfter = performance.now() + STOCK_QUIET_MS;
			// Something below got shorter than the reader is from the top: the browser cut the position off, and WebKit tells
			// so before the observer hears of the new height. Their row goes back, not the one they were left at.
			const cut = shorter && !reader && s.owner.kind === "place" && firstKept(s.kept, names) !== undefined;
			if (!cut) readKept();
			if (
				s.both &&
				s.owner.kind === "place" &&
				latest.current.growing &&
				(cut || element.dataset.capped === undefined)
			)
				turn();
			if (cut) keepRow();
		}
		if (reader && element.dataset.restoring === undefined && s.owner.kind !== "glide") s.readerScrolled = true;
		check();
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
			turn();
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
	const before = useRef<Batches | undefined>(undefined);
	// React has put the rows in the column. Assign their slots before any row's layout effect
	// reads them. On the first commit the column's ref picks this order up as it attaches.
	useInsertionEffect(() => {
		if (!layers) return;
		const groups = groupRows(
			rows,
			start,
			(row) => props.settled?.(row) === false || props.ownLayer?.(row) === true,
			before.current,
		);
		before.current = groups;
		layers.sheets.order(groups, edge && rows.length > 0);
	}, [layers, rows, start, edge, props.settled, props.ownLayer]);
	const drawRow = (at: number) => {
		const row = rows[at]!;
		const anchor = index.anchors[at]!;
		const reveal = props.reveal?.key === anchor ? props.reveal : undefined;
		return (
			<ListRow
				key={row.key}
				row={row}
				anchor={anchor}
				alias={at === aliasAt ? wantedAlias : undefined}
				visit={reveal?.visit}
				renderRow={props.renderRow}
				mounted={mounted}
				layers={
					layers && at > 0 && at !== aliasAt && !reveal && props.settled?.(row) && props.mayRest?.(row)
						? layers
						: undefined
				}
			/>
		);
	};
	const drawnRows: ReactNode[] = [];
	if (edge && rows.length) drawnRows.push(drawRow(0));
	for (let at = start; at < rows.length; at++) drawnRows.push(drawRow(at));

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
					className={`${styles.content} ${column.column}`}
					data-selectable=""
					data-layered={layers ? "" : undefined}
				>
					<NearContext value={near?.nearness}>
						<LayeredRowsContext value={layers}>
							<RowsAbove value={start > 1}>{drawnRows}</RowsAbove>
						</LayeredRowsContext>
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
	readonly mounted: (element: HTMLDivElement | null) => void;
	readonly layers: LayeredRows | undefined;
};

/** One row's wrapper: its keys for the page and the chrome. Drawn again only when what it shows changes. */
const ListRow = memo(
	function ListRow<R extends { readonly key: string }>(props: ListRowProps<R>) {
		const { row, anchor, alias, visit, layers, mounted } = props;
		const [spare, draw] = useState<Spare>();
		// A row can change while away, or be asked for by a reveal or a saved anchor.
		const kept = spare?.row === row && layers ? spare : undefined;
		if (spare && !kept) draw(undefined);
		const register = useCallback(
			(element: HTMLDivElement) => {
				mounted(element);
				return layers?.register(element, { row, draw });
			},
			[layers, mounted, row],
		);
		return (
			<div
				data-row-key={row.key}
				data-reveal-entry={visit?.entry}
				// Not the upper edge: it is there whatever is drawn, so a page loaded anew would put the reader back at it, screens from
				// where they were.
				data-scroll-anchor={row.key === "edge" ? undefined : anchor}
				data-spare={kept ? "" : undefined}
				ref={layers ? register : mounted}
				className={`${styles.row}${alias === undefined ? "" : ` ${styles.rowWithAlias}`}${kept ? ` ${styles.spare}` : ""}`}
			>
				{alias === undefined ? null : (
					<span aria-hidden="true" className={styles.anchorAlias} data-scroll-anchor={alias} />
				)}
				{kept ? kept.text : props.renderRow(row, visit)}
			</div>
		);
	},
	(before, after) =>
		before.row === after.row &&
		before.anchor === after.anchor &&
		before.alias === after.alias &&
		before.visit === after.visit &&
		before.renderRow === after.renderRow &&
		before.layers === after.layers &&
		before.mounted === after.mounted,
) as <R extends { readonly key: string }>(props: ListRowProps<R>) => ReactNode;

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
		if (node instanceof Element && node.classList.contains(styles.row)) {
			const child = Array.prototype.indexOf.call(rowElements(rowsBox), node);
			if (child < 0) return undefined;
			if (drawn.edge && child === 0) return 0;
			return drawn.start + child - (drawn.edge ? 1 : 0);
		}
		// A selection starting above the rows (Select all of the region): it holds every row.
		if (node === rowsBox) return drawn.edge ? 0 : drawn.start;
	}
	return selection.getRangeAt(0).intersectsNode(rowsBox) ? (drawn.edge ? 0 : drawn.start) : undefined;
}

/** Find just brought the selected words into view, not a selection left behind by a reader at the end. */
function foundHere(element: HTMLElement): boolean {
	const selection = document.getSelection();
	if (!selection || selection.isCollapsed || !element.contains(selection.anchorNode)) return false;
	const match = selection.getRangeAt(0).getBoundingClientRect();
	const view = element.getBoundingClientRect();
	return match.top < view.bottom && match.bottom > view.top;
}
