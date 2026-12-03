import {
	memo,
	type ReactNode,
	type Ref,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useReducer,
	useRef,
} from "react";
import { flushSync } from "react-dom";
import { classes } from "../utils/class-names.ts";
import { easingFunction, tokenTime, transitionToken } from "../utils/motion.ts";
import { Layout } from "./layout.ts";
import styles from "./virtual-list.module.css";

/** The scroll area is at rest this long (ms) after its last scroll event. */
const IDLE = 150;
/** Scrolling this long (ms) after a turn of the wheel or a key is the reader's: the browser may animate it. */
const WHEEL_INTENT = 250;
const KEY_INTENT = 500;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
/** Within this distance (px) of the end, the list is at its end. */
const END_SLACK = 2;
/** `onStartReached` is asked again this long (ms) after an ask that brought nothing. */
const ASK_AGAIN = 2000;
/**
 * The empty space (px) kept before the first row while there are rows to load before it: where they go when they
 * arrive. A few screens of hard scrolling, which is as far as one flick carries; it is topped up whenever the
 * scrolling pauses.
 */
const RUNWAY = 30_000;
/**
 * Following the end, the list goes after it as a critically damped spring, timed by Elanor's scroll token
 * (`movement.scroll`, 300ms): its angular frequency (per ms) is this much over the token's duration, which takes it
 * about 92% of the way in that time. From rest it starts gently, and it settles softly without going past the end; an
 * end that moves on meanwhile (an answer streaming in) it follows without stopping. What arrives at the end comes up
 * from under the scroll area's lower edge instead of being there at once.
 */
const FOLLOW = 4.2;
/**
 * A row added at the end (a message sent) comes in more smoothly: the spring goes after a point that itself goes after
 * the end, at this many times the spring's frequency, and the spring's own frequency is `ADDED_FOLLOW` times the
 * plain one; so it starts more gently still and is halfway in half the token's duration, most of the way in about
 * all of it.
 */
const ADDED = 9 / 7;
const ADDED_FOLLOW = 8 / 7;
/** Elanor's tokens for what VirtualList moves (see `FOLLOW`, `SLIDE`, `RELEASE`). */
const SCROLL = "--semantic-transition-movement-scroll";
const FADE_IN = "--semantic-transition-fade-content";
const FOLD = "--semantic-transition-movement-disclosure";
/**
 * A list goes to its end at once, without that glide, until its first rows have been there this long (ms): while a
 * conversation opens, its rows are measured and its end moves, which is not something arriving.
 */
const SETTLE = 400;
/** A row added at the end glides in for this long (ms) after it came: its own measuring and drawing. */
const APPENDED = 1000;
/**
 * What the reader did not see arrive (the rows taken whole again: a conversation opened from what the device kept, a
 * connection back) comes in by one slide, in the scroll token's time and on its curve (`SCROLL`): what was shown goes
 * up and what is new comes up after it, as one, and fades in (`FADE_IN`, `fade.content`). However much came, the
 * slide goes a screen's way at most.
 */
const SLIDE = SCROLL;
/** The room a held end kept (see `holdEnd`) closes as a disclosure does (`FOLD`) once the end is no longer held. */
const RELEASE = FOLD;
/** The list's children before its first drawn row: the two spaces. */
const FIRST_ROW = 2;

interface Range {
	/** The first row drawn, and the one after the last. */
	start: number;
	end: number;
}

/** What the list keeps between renders: where its rows are, and where the reader is among them. */
interface Engine {
	readonly layout: Layout;
	range: Range;
	/** The keys the range was computed for. */
	rangeKeys: readonly string[];
	/**
	 * The row at the top of the scroll area, as last seen: its key and index, where it started then (`offset`), and
	 * how far below its start the scroll area's top edge was (`rel`). What must not move when rows above it change.
	 */
	anchor: { key: string | undefined; index: number; offset: number; rel: number };
	/** The scroll area's height. */
	height: number;
	/** At the end and staying there as the list grows. */
	following: boolean;
	/** The empty space before the first row (see `RUNWAY`). */
	runway: number;
	/** How far the rows are shifted by a margin instead of by the scroll position (see `compensate`). */
	deviation: number;
	/** When the reader last scrolled, and whether a finger is on the screen. */
	scrolledAt: number;
	touching: boolean;
	/**
	 * Until when scrolling is the reader's doing (after the wheel or a key, which the browser may animate), and
	 * whether it is what a finger's flick carries on to. Other scrolling is not: the list's own, and the browser
	 * moving the scroll position because the content or the scroll area changed size.
	 */
	readerUntil: number;
	coasting: boolean;
	/** The scroll position the list set itself: the scroll event it causes is not the reader's. */
	expected: number | undefined;
	/** When the first rows were shown: `SETTLE` later the list goes to its end by gliding, not at once. */
	started: number | undefined;
	/** The last row's key, and when a new one came at the end (a row added: the one thing that glides in). */
	lastKey: string | undefined;
	appendedAt: number;
	/**
	 * The glide to the end (see `FOLLOW`): its frame, where it is (finer than the scroll position) and how fast it goes
	 * (px per ms), its time, and
	 * whether the reader asked for it (`scrollToEnd({ glide: true })`), which it then is to its end.
	 */
	glide:
		| {
				frame: number;
				at: number;
				speed: number;
				time: number;
				asked: boolean;
				/** For a row added (`ADDED`): where the spring is drawn to, going after the end. */
				aim: number | undefined;
				/** The spring's angular frequency (per ms), from the scroll token (see `FOLLOW`). */
				rate: number;
		  }
		| undefined;
	/** The `resyncedAt` the list last drew. */
	resynced: number | undefined;
	/**
	 * The scroll area as the reader saw it before rows taken whole again were drawn (a copy of it, its scroll
	 * position, and where the list ended in it: below is only the scroll area's own space): what the slide (`SLIDE`)
	 * starts from.
	 */
	picture: { readonly copy: HTMLElement; readonly top: number; readonly end: number } | undefined;
	/** The slide running: its animations, and the copy of what was shown, laid over the scroll area meanwhile. */
	slide: { readonly animations: readonly Animation[]; readonly copy: HTMLElement } | undefined;
	/** What `onEndChange` was last told. */
	atEnd: boolean | undefined;
	idleTimer: ReturnType<typeof setTimeout> | undefined;
	/** The rows `onStartReached` was last asked for, and when. */
	askedFor: readonly string[] | undefined;
	askedAt: number;
	/** The room kept below the rows as last set (see `holdEnd`), and the scroll position as last known. */
	room: number;
	top: number;
	/**
	 * The end held (see `holdEnd`): the row that was last when the hold began (`key`), the height from its start to
	 * the list's end not to go below (`floor`), and, once the hold is over, the room it kept closing: from what
	 * `floor` was then (`from`, above the rows' height `base` then), since when, and the frame that goes on.
	 */
	hold:
		| {
				key: string;
				floor: number;
				release:
					| {
							from: number;
							base: number;
							at: number;
							frame: number;
							duration: number;
							ease: (progress: number) => number;
					  }
					| undefined;
		  }
		| undefined;
}

/** Whether the reader asked for less motion. */
const reducedMotion = (): boolean =>
	typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The colour behind `element`: its own background's, or the nearest ancestor's that has one. */
function backgroundOf(element: HTMLElement): string {
	for (let at: HTMLElement | null = element; at; at = at.parentElement) {
		const color = getComputedStyle(at).backgroundColor;
		if (color && color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
	}
	return "Canvas";
}

/** Whether `target` is in an element inside `viewport` that scrolls vertically and has something to scroll. */
function innerScroller(target: EventTarget | null, viewport: HTMLElement): boolean {
	for (let at = target instanceof Element ? target : null; at && at !== viewport; at = at.parentElement) {
		if (at.scrollHeight <= at.clientHeight) continue;
		const overflow = getComputedStyle(at).overflowY;
		if (overflow === "auto" || overflow === "scroll") return true;
	}
	return false;
}

/** The nearest ancestor that scrolls vertically; the page's own scroller when none does. */
function scrollParent(element: HTMLElement): HTMLElement {
	for (let parent = element.parentElement; parent; parent = parent.parentElement) {
		const overflow = getComputedStyle(parent).overflowY;
		if (overflow === "auto" || overflow === "scroll") return parent;
	}
	return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/** What the reader can do with the list from outside it. */
export interface VirtualListHandle {
	/**
	 * Scrolls to the end and, with `followEnd`, follows it again: at once, or with `glide` by the glide that following
	 * has (the last screen's way is glided, what is further is skipped), for when the reader asks to be taken there.
	 */
	scrollToEnd(options?: { readonly glide?: boolean | undefined }): void;
}

export interface VirtualListProps<Item> {
	readonly ref?: Ref<VirtualListHandle> | undefined;
	/** The rows, in order. Rows may be added at either end, change, merge or go; a row is known by its key. */
	readonly items: readonly Item[];
	/** A row's key: unique, and the same for as long as the row is the same thing. */
	readonly itemKey: (item: Item) => string;
	/**
	 * Draws a row; `last` is true for the list's last row. Give the same function at every render: a row is drawn again
	 * only when its item is another object or its `last` changes.
	 */
	readonly children: (item: Item, last: boolean) => ReactNode;
	/**
	 * Starts at the end, and stays there while the list grows, as long as the reader is there: a conversation. The
	 * reader leaves the end by scrolling away and comes back by scrolling to it.
	 */
	readonly followEnd?: boolean | undefined;
	/**
	 * Called when the reader comes near the start (some screens away, so more rows can arrive before the reader does):
	 * load the rows before the first one. Called again when rows arrived and the start is still near.
	 */
	readonly onStartReached?: (() => void) | undefined;
	/**
	 * What stands before the first row while `onStartReached` is given, such as a line saying that earlier rows are
	 * loading. It stays in view while the reader waits in the space kept for those rows.
	 */
	readonly startPlaceholder?: ReactNode;
	/** What comes after the last row, such as rows that are not part of the list yet. */
	readonly footer?: ReactNode;
	/**
	 * Row heights by key that outlive the list: what is in it when the list starts is taken as measured (rows are
	 * laid out at once as they were, before they are drawn), and the list writes what it measures into it. For a
	 * list that is shown again later, such as a conversation opened again. The map the list starts with is used.
	 */
	readonly heights?: Map<string, number> | undefined;
	/**
	 * Called when the list comes to its end or leaves it, and once at the start: whether the reader sees the end
	 * (or the list is on its way there, following it). For a "to the end" button.
	 */
	readonly onEndChange?: ((atEnd: boolean) => void) | undefined;
	/**
	 * The last row grows by itself (an answer streaming in): its growth glides into view as a new row does. Else
	 * only rows added at the end glide; anything else that moves the end (a row measured anew, a font arriving, the
	 * rows taken whole again) keeps the end where it is at once, with nothing seen moving.
	 */
	readonly growing?: boolean | undefined;
	/**
	 * The rows at the end are being written (an agent's turn): while this is true, what they take never gets shorter.
	 * Where they do (a row replaced by a shorter one), the room stays below them, empty, and what comes next fills it
	 * first, so nothing the reader sees at the end moves down and back up. Once it is false, the room closes, softly.
	 */
	readonly holdEnd?: boolean | undefined;
	/**
	 * When the rows were last taken whole from where they come from (`performance.now()`: a conversation opened, a
	 * connection back): what changes with that was not seen arriving. Where the reader is at the end, what it added
	 * there comes in by one slide (see `SLIDE`); what changes after it for a moment comes into view at once.
	 */
	readonly resyncedAt?: number | undefined;
	readonly className?: string | undefined;
}

interface RowProps<Item> {
	readonly item: Item;
	readonly id: string;
	readonly last: boolean;
	readonly draw: (item: Item, last: boolean) => ReactNode;
	readonly observe: (element: HTMLDivElement) => () => void;
}

/** One row, its height watched: drawn again only when its item is another object or `last` changes. */
const Row = memo(function Row<Item>({ item, id, last, draw, observe }: RowProps<Item>) {
	return (
		<div className={styles.row} data-key={id} ref={observe}>
			{draw(item, last)}
		</div>
	);
}) as <Item>(props: RowProps<Item>) => ReactNode;

/**
 * A long list that draws only the rows near the scroll area's visible part, in the nearest ancestor that scrolls. Rows
 * are as tall as their content: each is measured when drawn, and the ones not drawn yet take the mean height.
 *
 * What the reader looks at never moves by itself. While there are rows to load before the first one
 * (`onStartReached`), empty space is kept before it: rows that arrive there, and rows above the visible ones that
 * turn out taller or shorter than estimated, take from that space or give to it, so nothing below them moves and the
 * reader scrolls on into them. Where that space does not suffice, the row at the top of the scroll area is held in
 * place: by the scroll position while the scroll area is at rest, and by a margin while the reader scrolls (setting
 * the scroll position then would stop a phone's momentum), which becomes scroll position once the scrolling pauses.
 * Nothing depends on the browser's own scroll anchoring, which is switched off for the scroll area.
 *
 * With `followEnd`, what arrives at the end while the reader is there comes into view by a short glide of the scroll
 * position, up from under the scroll area's lower edge, not at once (at once for people who prefer reduced motion,
 * and when the scroll area itself changes size).
 *
 * Whatever is above the list in the same scroll area must keep its height: what says that earlier rows are loading
 * is the list's `startPlaceholder`.
 */
export function VirtualList<Item>({
	ref,
	items,
	itemKey,
	children,
	followEnd = false,
	onStartReached,
	startPlaceholder,
	footer,
	heights,
	onEndChange,
	growing = false,
	holdEnd = false,
	resyncedAt,
	className,
}: VirtualListProps<Item>) {
	const root = useRef<HTMLDivElement>(null);
	const runway = useRef<HTMLDivElement>(null);
	const before = useRef<HTMLDivElement>(null);
	const after = useRef<HTMLDivElement>(null);
	const held = useRef<HTMLDivElement>(null);
	const [, redraw] = useReducer((count: number) => count + 1, 0);
	const engineRef = useRef<Engine>(null);
	engineRef.current ??= {
		layout: new Layout(heights),
		range: { start: 0, end: 0 },
		rangeKeys: [],
		anchor: { key: undefined, index: 0, offset: 0, rel: 0 },
		height: 0,
		following: followEnd,
		runway: onStartReached ? RUNWAY : 0,
		deviation: 0,
		scrolledAt: 0,
		touching: false,
		readerUntil: 0,
		coasting: false,
		expected: undefined,
		started: undefined,
		lastKey: undefined,
		appendedAt: Number.NEGATIVE_INFINITY,
		glide: undefined,
		resynced: resyncedAt,
		picture: undefined,
		slide: undefined,
		atEnd: undefined,
		idleTimer: undefined,
		askedFor: undefined,
		askedAt: 0,
		room: 0,
		top: 0,
		hold: undefined,
	};
	const engine = engineRef.current;
	const { layout } = engine;
	const keys = useMemo(() => items.map(itemKey), [items, itemKey]);
	layout.setKeys(keys);
	const last = keys.at(-1);
	if (last !== engine.lastKey) {
		if (engine.lastKey !== undefined && last !== undefined) engine.appendedAt = performance.now();
		engine.lastKey = last;
	}
	const motion = useRef({ growing, resyncedAt, holdEnd });
	motion.current = { growing, resyncedAt, holdEnd };
	// The rows are taken whole again while the reader is at the end: what the scroll area shows is copied now, before it
	// changes, for the slide from it to what is new (see `SLIDE`).
	if (resyncedAt !== engine.resynced) {
		engine.resynced = resyncedAt;
		const list = root.current;
		if (list && engine.started !== undefined && engine.following && !engine.touching && !engine.slide) {
			const viewport = scrollParent(list);
			const top = viewport.getBoundingClientRect().top;
			engine.picture = {
				copy: viewport.cloneNode(true) as HTMLElement,
				top: viewport.scrollTop,
				end: Math.min(Math.max(list.getBoundingClientRect().bottom - top, 0), viewport.clientHeight),
			};
		}
	}
	const startReached = useRef(onStartReached);
	startReached.current = onStartReached;
	const endChange = useRef(onEndChange);
	endChange.current = onEndChange;

	/** Where the anchor row is now: by its key, or where it was when it is gone. */
	const anchorIndex = (): number => {
		const { key, index } = engine.anchor;
		const found = key === undefined ? undefined : layout.indexOf(key);
		return found ?? Math.min(index, Math.max(keys.length - 1, 0));
	};
	/** The scroll area's top edge, from the list's start, as the rows are now. */
	const viewTop = (): number => {
		const height = engine.height || window.innerHeight;
		if (engine.following) return Math.max(0, layout.total - height);
		return layout.offset(anchorIndex()) + engine.anchor.rel;
	};
	/** The rows to draw: those in view and a good way beyond, kept until the view comes near their edge. */
	const wanted = (): Range => {
		const count = keys.length;
		const height = engine.height || window.innerHeight;
		const top = viewTop();
		const beyond = Math.max(height, 400) * 1.5;
		const { range } = engine;
		if (
			engine.rangeKeys === keys &&
			range.end <= count &&
			(range.start === 0 || layout.offset(range.start) <= top - beyond / 2) &&
			(range.end === count || layout.offset(range.end) >= top + height + beyond / 2)
		)
			return range;
		return {
			start: layout.at(Math.max(0, top - beyond)),
			end: count ? Math.min(count, layout.at(top + height + beyond) + 1) : 0,
		};
	};
	engine.range = wanted();
	engine.rangeKeys = keys;
	const { range } = engine;

	// The functions below work on the DOM as it is: called from effects and events, never while rendering.
	const work = useRef({
		/** Sets the scroll position; the scroll event this causes is the list's own. */
		write(viewport: HTMLElement, top: number): void {
			viewport.scrollTop = top;
			engine.expected = viewport.scrollTop;
			engine.top = viewport.scrollTop;
		},
		active: (): boolean => engine.touching || performance.now() - engine.scrolledAt < IDLE,
		/** Turns the margin that stood in for scroll position into scroll position. Only at rest. */
		fold(viewport: HTMLElement): void {
			const list = root.current;
			if (!list || !engine.deviation) return;
			const shift = engine.deviation;
			// Read before the margin goes: without it the content may end above the scroll position, which the
			// browser then moves.
			const top = viewport.scrollTop;
			engine.deviation = 0;
			list.style.marginBlockStart = "";
			this.write(viewport, top + shift);
		},
		/**
		 * The rows above the anchor grew by `delta`: keeps the anchor where the reader sees it. At rest by scrolling
		 * that far from `top`, the scroll position before the rows changed; while the reader scrolls, by pulling the
		 * list up with a margin, which leaves the scrolling alone.
		 */
		compensate(viewport: HTMLElement, top: number, delta: number): void {
			const list = root.current;
			if (!list) return;
			if (this.active()) {
				engine.deviation += delta;
				list.style.marginBlockStart = `${-engine.deviation}px`;
			} else this.write(viewport, top + delta);
		},
		/**
		 * Reads where the reader is: the row at the scroll area's top edge. From the rows as they are drawn, which is
		 * what the reader sees; the heights the list knows may be a moment behind (a row that just changed).
		 */
		look(viewport: HTMLElement): void {
			const list = root.current;
			if (!list) return;
			engine.height = viewport.clientHeight;
			const edge = viewport.getBoundingClientRect().top;
			const { layout, range } = engine;
			// The drawn rows are the list's children after the first two (the spaces before them), in order.
			const rows = list.children;
			let low = 0;
			let high = Math.min(range.end, layout.keys.length) - range.start;
			const count = high;
			while (low < high) {
				const middle = (low + high) >> 1;
				if ((rows[middle + FIRST_ROW]?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY) > edge)
					high = middle;
				else low = middle + 1;
			}
			const row = low < count ? (rows[low + FIRST_ROW] as HTMLElement | undefined) : undefined;
			const key = row?.dataset.key;
			const index = key === undefined ? undefined : layout.indexOf(key);
			if (row && index !== undefined && (low > 0 || row.getBoundingClientRect().top <= edge)) {
				engine.anchor = { key, index, offset: layout.offset(index), rel: edge - row.getBoundingClientRect().top };
				return;
			}
			// No drawn row is there (the space before the first row, or rows not drawn yet): by the known heights.
			// From the first row's start: negative in the empty space before it.
			const top = edge - list.getBoundingClientRect().top - engine.runway;
			const at = layout.at(Math.min(Math.max(top, 0), layout.total));
			const offset = layout.offset(at);
			engine.anchor = { key: layout.keys[at], index: at, offset, rel: top - offset };
		},
		atEnd: (viewport: HTMLElement): boolean =>
			viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= END_SLACK,
		/** Tells `onEndChange` whether the reader sees the end, or the list is gliding there, when that changed. */
		report(viewport: HTMLElement): void {
			const atEnd = engine.glide !== undefined || this.atEnd(viewport);
			if (atEnd === engine.atEnd) return;
			engine.atEnd = atEnd;
			endChange.current?.(atEnd);
		},
		/** Ends the slide where it goes: the reader takes over, or another begins. */
		endSlide(): void {
			const slide = engine.slide;
			if (!slide) return;
			engine.slide = undefined;
			for (const animation of slide.animations) animation.cancel();
			slide.copy.remove();
		},
		/**
		 * Brings in what the rows taken whole again added at the end, from `picture`, the scroll area as the reader saw
		 * it (see `SLIDE`): a copy of it is laid over the scroll area and goes up, while the scroll area itself, at its
		 * end now, comes up after it from as far below. What was not there before fades in as it comes. `from`: where the
		 * reader was, in the rows as they are now (the picture's scroll position, moved by what changed above it).
		 * Not the scroll position itself: the browser may have pulled it up while the content was shorter for a
		 * moment, which is not something arriving.
		 */
		slideIn(viewport: HTMLElement, picture: NonNullable<Engine["picture"]>, from: number): void {
			const list = root.current;
			this.stopGlide();
			this.endSlide();
			const end = viewport.scrollHeight - viewport.clientHeight;
			// The copy shows the list as far as it went, and the end comes up right below that: by how much came, at
			// most by as far as the list went (what is between is skipped).
			const way = Math.min(end - from, picture.end);
			const shown = document.visibilityState === "visible";
			if (!list || way < 1 || !shown || reducedMotion() || typeof list.animate !== "function") {
				this.follow(viewport, true);
				return;
			}
			const { copy } = picture;
			copy.setAttribute("aria-hidden", "true");
			copy.inert = true;
			copy.removeAttribute("role");
			copy.removeAttribute("id");
			// Below where the list ended in it, the copy shows nothing: there the scroll area comes up.
			const below = viewport.offsetHeight - picture.end;
			Object.assign(copy.style, {
				position: "absolute",
				insetBlockStart: `${viewport.offsetTop}px`,
				insetInlineStart: `${viewport.offsetLeft}px`,
				inlineSize: `${viewport.offsetWidth}px`,
				blockSize: `${viewport.offsetHeight}px`,
				margin: "0",
				overflow: "hidden",
				pointerEvents: "none",
				background: backgroundOf(viewport),
				clipPath: `inset(0 0 ${below}px 0)`,
			});
			viewport.after(copy);
			copy.scrollTop = picture.top;
			this.write(viewport, end);
			// What is below where the reader saw the list end is new: it fades in.
			const edge = viewport.getBoundingClientRect().top + from + picture.end - end - 1;
			const arriving = [...list.children].filter(
				(row) => (row as HTMLElement).dataset.key !== undefined && row.getBoundingClientRect().top >= edge,
			);
			const timing = transitionToken(SLIDE, list);
			// The two move as wholes, each cut to the place the scroll area has (no ancestor need clip them). The scroll
			// area itself moves, not what is in it: moved inside it, the rows would add to what it can scroll over, and
			// its end, which the list goes to whenever a row is measured, would be somewhere else for as long.
			const animations = [
				copy.animate(
					[
						{ transform: "none", clipPath: `inset(0 0 ${below}px 0)` },
						{ transform: `translateY(${-way}px)`, clipPath: `inset(${way}px 0 ${below}px 0)` },
					],
					timing,
				),
				viewport.animate(
					[
						{ transform: `translateY(${way}px)`, clipPath: `inset(0 0 ${way}px 0)` },
						{ transform: "none", clipPath: "inset(0 0 0 0)" },
					],
					timing,
				),
				...arriving.map((row) => row.animate([{ opacity: 0 }, { opacity: 1 }], transitionToken(FADE_IN, list))),
			];
			const slide = { animations, copy };
			engine.slide = slide;
			animations[0]?.finished.then(
				() => {
					if (engine.slide === slide) this.endSlide();
				},
				() => {},
			);
			this.report(viewport);
		},
		/**
		 * The empty room kept below the rows (see `holdEnd`): what the rows written since the hold began took at most,
		 * less what they take now. Once the hold is over the most they may take comes down to what they take, softly
		 * (`RELEASE`), frame by frame.
		 */
		room(): number {
			const { layout } = engine;
			const holding = motion.current.holdEnd;
			let hold = engine.hold;
			if (!hold) {
				const key = layout.keys.at(-1);
				if (!holding || key === undefined) return 0;
				hold = { key, floor: 0, release: undefined };
				engine.hold = hold;
			}
			const index = layout.indexOf(hold.key);
			if (index === undefined) {
				this.endHold();
				return 0;
			}
			const height = layout.total - layout.offset(index);
			if (holding) {
				// Held again before the room closed (the next turn): the floor stands as it is now.
				if (hold.release) {
					cancelAnimationFrame(hold.release.frame);
					hold.floor = this.floorNow(hold.release, height);
					hold.release = undefined;
				}
				hold.floor = Math.max(hold.floor, height);
				return hold.floor - height;
			}
			if (!hold.release) {
				const fold = transitionToken(RELEASE, root.current ?? undefined);
				hold.release = {
					from: hold.floor,
					base: height,
					at: performance.now(),
					frame: 0,
					duration: fold.duration,
					ease: easingFunction(fold.easing),
				};
				if (reducedMotion() || fold.duration <= 0 || hold.floor <= height) {
					this.endHold();
					return 0;
				}
				const release = hold.release;
				const tick = (): void => {
					if (engine.hold?.release !== release) return;
					syncRef.current(false);
					if (engine.hold?.release === release) release.frame = requestAnimationFrame(tick);
				};
				release.frame = requestAnimationFrame(tick);
			}
			const floor = this.floorNow(hold.release, height);
			if (floor <= height) {
				this.endHold();
				return 0;
			}
			return floor - height;
		},
		/** Where the floor is while the room closes: from where it was down to the rows' height then, eased. */
		floorNow(
			release: { from: number; base: number; at: number; duration: number; ease: (progress: number) => number },
			height: number,
		): number {
			const eased = release.ease(Math.min(1, (performance.now() - release.at) / release.duration));
			return Math.max(height, release.from - (release.from - release.base) * eased);
		},
		endHold(): void {
			const release = engine.hold?.release;
			if (release) cancelAnimationFrame(release.frame);
			engine.hold = undefined;
		},
		stopGlide(): void {
			if (!engine.glide) return;
			cancelAnimationFrame(engine.glide.frame);
			engine.glide = undefined;
		},
		/**
		 * Goes to the end, unless the scroll area is there (or beyond: a phone's bounce is left alone): `now` at once,
		 * else by a glide, frame by frame, that goes after the end wherever it moves to meanwhile.
		 */
		follow(viewport: HTMLElement, now: boolean, asked = false): void {
			const at = performance.now();
			const { growing: grows, resyncedAt: resynced } = motion.current;
			// Only what is new glides in: a row added at the end, or the last one growing by itself; and not what
			// comes as the list is shown, or as its rows are taken whole again. And the way to the end the reader asked
			// for, all of it.
			const glides =
				!now &&
				!engine.slide &&
				document.visibilityState === "visible" &&
				(asked ||
					engine.glide?.asked === true ||
					(engine.started !== undefined &&
						at - engine.started > SETTLE &&
						(resynced === undefined || at - resynced > SETTLE) &&
						(grows || at - engine.appendedAt < APPENDED)));
			if (glides && (engine.glide || this.atEnd(viewport))) return;
			const scroll = tokenTime(`${SCROLL}-duration`, viewport);
			if (!glides || reducedMotion() || scroll <= 0) {
				this.stopGlide();
				if (!this.atEnd(viewport)) this.write(viewport, viewport.scrollHeight);
				this.report(viewport);
				return;
			}
			const tick = (time: number): void => {
				const glide = engine.glide;
				if (!glide) return;
				// The reader took over (the wheel, a key, a finger, the scrollbar: each ends the following): the glide
				// is over.
				if (!engine.following || engine.touching) {
					engine.glide = undefined;
					this.report(viewport);
					return;
				}
				const top = viewport.scrollTop;
				const end = viewport.scrollHeight - viewport.clientHeight;
				// From where the glide is: the scroll position is in whole pixels in some browsers, and short steps
				// would be lost in it. From the scroll position where that is elsewhere: the list set it anew (rows
				// above changed), or the browser did (the content got shorter than it for a moment).
				const from = Math.abs(top - glide.at) < 1 ? glide.at : top;
				// At most a screen's way is glided: what is further is skipped.
				let at = Math.max(from, end - viewport.clientHeight);
				let speed = glide.speed;
				let aim = glide.aim === undefined ? undefined : Math.max(glide.aim, end - viewport.clientHeight);
				const rate = aim === undefined ? glide.rate : glide.rate * ADDED_FOLLOW;
				// The spring, in short steps (a long frame would make it overshoot).
				for (let left = Math.min(Math.max(time - glide.time, 0), 100); left > 0; left -= 4) {
					const step = Math.min(4, left);
					if (aim !== undefined) aim += (end - aim) * (1 - Math.exp(-glide.rate * ADDED * step));
					speed += (rate * rate * ((aim ?? end) - at) - 2 * rate * speed) * step;
					at += speed * step;
				}
				glide.aim = aim;
				if (end - at < 0.5 || at > end) {
					engine.glide = undefined;
					this.write(viewport, end);
					this.report(viewport);
					return;
				}
				glide.at = at;
				glide.speed = speed;
				glide.time = time;
				this.write(viewport, glide.at);
				glide.frame = requestAnimationFrame(tick);
			};
			// The first step is taken now, a frame's worth: what arrived is on its way in when it is first seen.
			const time = performance.now();
			// A row added (and not the last one growing, nor the way the reader asked for): the smoother glide.
			const added = !asked && !grows && at - engine.appendedAt < APPENDED;
			engine.glide = {
				frame: 0,
				at: viewport.scrollTop,
				speed: 0,
				time: time - 16,
				asked,
				aim: added ? viewport.scrollTop : undefined,
				rate: FOLLOW / scroll,
			};
			tick(time);
			this.report(viewport);
		},
	}).current;

	/**
	 * Brings the DOM in line with the rows as they are now, without the reader seeing anything move. `measure`: the
	 * rows drawn may be new or changed (after a render), so their heights are read first; everything that follows
	 * from them happens here, before the browser paints.
	 */
	const sync = (measure: boolean): void => {
		const list = root.current;
		if (!list || !runway.current || !before.current || !after.current || !held.current) return;
		const viewport = scrollParent(list);
		if (measure && viewport.clientHeight > 0) {
			let changed = false;
			for (const row of list.children) {
				const key = (row as HTMLElement).dataset.key;
				if (key !== undefined && layout.measure(key, row.getBoundingClientRect().height)) changed = true;
			}
			if (changed) layout.rebuild();
		}
		// What changed above the reader: the rows above the anchor grew by `delta`. The space before the first row
		// takes that up as far as it can (it is no less than nothing, and no more than twice its normal size).
		const index = anchorIndex();
		const offset = layout.offset(index);
		let delta = offset - engine.anchor.offset;
		engine.anchor = { ...engine.anchor, key: layout.keys[index], index, offset };
		const more = startReached.current !== undefined;
		const active = work.active();
		const space = !more
			? // Nothing more to load: the space goes, at once (the rows are held in place below).
				0
			: !active && engine.runway < RUNWAY
				? // At rest: topped up.
					RUNWAY
				: Math.min(Math.max(engine.runway - delta, 0), 2 * RUNWAY);
		delta += space - engine.runway;
		engine.runway = space;
		// Read before the spaces change: where the content gets shorter than the scroll position, the browser moves
		// that position.
		const scrollTop = viewport.scrollTop;
		runway.current.style.blockSize = `${space}px`;
		before.current.style.blockSize = `${layout.offset(engine.range.start)}px`;
		after.current.style.blockSize = `${layout.total - layout.offset(engine.range.end)}px`;
		// A held end (see `holdEnd`): the rows got shorter, and the room below them makes up for it. Where the content
		// got shorter than the scroll position for a moment (rows laid out before the room was there: the measuring
		// above), the browser has already moved that position up: it goes back to where it was. So does the end the list
		// follows, which only the reader leaves.
		const room = work.room();
		held.current.style.blockSize = `${room}px`;
		const follows = engine.following && !engine.touching;
		if ((room > engine.room || follows) && viewport.scrollTop < engine.top - 0.5)
			work.write(viewport, Math.min(engine.top, viewport.scrollHeight - viewport.clientHeight));
		engine.room = room;
		// What the reader sees stays where it is, also at the end; what is new below it then comes into view.
		if (Math.abs(delta) >= 0.5 && !(follows && engine.started === undefined))
			work.compensate(viewport, scrollTop, delta);
		const picture = engine.picture;
		engine.picture = undefined;
		if (follows && picture) work.slideIn(viewport, picture, picture.top + delta);
		else if (follows) work.follow(viewport, false);
		if (engine.started === undefined && keys.length > 0 && viewport.clientHeight > 0)
			engine.started = performance.now();
		engine.top = viewport.scrollTop;
		// Near the start: more rows are wanted, once per set of rows, and again after a while if none came.
		const ask = startReached.current;
		if (!ask) return;
		const top = viewTop();
		const now = performance.now();
		if (
			top < Math.max(5 * engine.height, 4000) &&
			(engine.askedFor !== layout.keys || now - engine.askedAt > ASK_AGAIN)
		) {
			engine.askedFor = layout.keys;
			engine.askedAt = now;
			ask();
		}
	};
	const syncRef = useRef(sync);
	syncRef.current = sync;
	const wantedRef = useRef(wanted);
	wantedRef.current = wanted;

	// Rows report their heights: measured as they are drawn and whenever they change (text streaming in, an image).
	const observer = useRef<ResizeObserver>(null);
	if (!observer.current && typeof ResizeObserver !== "undefined")
		observer.current = new ResizeObserver((entries) => {
			let changed = false;
			for (const entry of entries) {
				const element = entry.target as HTMLElement;
				const key = element.dataset.key;
				// A row of a list that is not shown has no height to learn from.
				if (key === undefined || !element.isConnected || !element.offsetParent) continue;
				const height = entry.borderBoxSize?.[0]?.blockSize ?? element.getBoundingClientRect().height;
				if (engine.layout.measure(key, height)) changed = true;
			}
			if (!changed) return;
			engine.layout.rebuild();
			syncRef.current(false);
			if (wantedRef.current() !== engine.range) redraw();
		});
	const observe = useRef((element: HTMLDivElement) => {
		observer.current?.observe(element);
		return () => observer.current?.unobserve(element);
	}).current;
	useEffect(() => () => observer.current?.disconnect(), []);

	// After every render: the rows drawn changed, or the rows themselves. Their heights may ask for other rows.
	useLayoutEffect(() => {
		syncRef.current(true);
		if (wantedRef.current() !== engine.range) redraw();
	});

	// The scroll area: where the reader is, whether they are scrolling, and its size.
	useLayoutEffect(() => {
		const list = root.current;
		if (!list) return;
		const viewport = scrollParent(list);
		// The list keeps the reader's place itself; the browser doing the same would move it twice.
		viewport.style.overflowAnchor = "none";
		// The scrolling paused: what a margin held becomes scroll position, and the space before the first row is
		// topped up.
		const rest = (): void => {
			if (engine.touching) return;
			work.fold(viewport);
			syncRef.current(false);
		};
		const scrolled = (): void => {
			const own = engine.expected !== undefined && Math.abs(viewport.scrollTop - engine.expected) < 1;
			engine.expected = undefined;
			engine.top = viewport.scrollTop;
			if (!own) {
				engine.scrolledAt = performance.now();
				clearTimeout(engine.idleTimer);
				engine.idleTimer = setTimeout(rest, IDLE);
			}
			// The reader's scrolling says whether they are at the end. Not the list's own, and not the browser's:
			// it moves the scroll position when the content or the scroll area gets shorter, and what follows (the
			// content growing again, the composer growing) may leave that position away from the end before this
			// event comes. Nor during a glide to the end, which the reader ends by the wheel, a key, a finger or the
			// scrollbar, each seen for itself.
			const now = performance.now();
			const readers = !own && (engine.touching || now < engine.readerUntil);
			if (readers && engine.coasting) engine.readerUntil = now + IDLE;
			if (followEnd && readers && !engine.glide) engine.following = work.atEnd(viewport);
			work.report(viewport);
			// Near the start of the scroll area while a margin stands in for scroll position: there the two differ in
			// what the reader can reach (rows pulled above the start, or empty space before the first row), so the
			// margin becomes scroll position now, a screen before the reader would see it.
			if (
				engine.deviation > 0
					? viewport.scrollTop < engine.height
					: engine.deviation < 0 &&
						viewport.getBoundingClientRect().top - list.getBoundingClientRect().top < engine.height
			)
				work.fold(viewport);
			work.look(viewport);
			// Other rows come into reach: drawn now, in the frame that shows the scroll position.
			if (wantedRef.current() !== engine.range) flushSync(redraw);
			else syncRef.current(false);
		};
		// Scrolling away from the end stops the following at once, before the scroll event says where the reader is:
		// a row arriving in between would pull the reader back.
		const wheel = (event: WheelEvent): void => {
			// The wheel turns something inside the list (a control that takes it, a scroll area in a row): not the
			// reader leaving the end.
			if (event.defaultPrevented || innerScroller(event.target, viewport)) return;
			work.endSlide();
			engine.readerUntil = performance.now() + WHEEL_INTENT;
			if (event.deltaY < 0) engine.following = false;
		};
		const key = (event: KeyboardEvent): void => {
			if (!SCROLL_KEYS.has(event.key)) return;
			work.endSlide();
			engine.readerUntil = performance.now() + KEY_INTENT;
			if (["ArrowUp", "PageUp", "Home"].includes(event.key) || (event.key === " " && event.shiftKey))
				engine.following = false;
		};
		// A finger lands: whatever was scrolling has stopped under it, and the drag has not begun. The moment between
		// two flicks at which the scroll position can be set without the reader noticing: as at rest.
		const touchStart = (): void => {
			work.endSlide();
			engine.scrolledAt = 0;
			engine.coasting = false;
			work.fold(viewport);
			syncRef.current(false);
			engine.touching = true;
		};
		const released = (): void => {
			engine.touching = false;
			// What the flick carries on to is the reader's scrolling still, until it pauses.
			engine.coasting = true;
			engine.readerUntil = performance.now() + IDLE;
			if (followEnd) engine.following = work.atEnd(viewport);
			work.report(viewport);
			clearTimeout(engine.idleTimer);
			engine.idleTimer = setTimeout(rest, IDLE);
		};
		const touchEnd = (event: TouchEvent): void => {
			if (!event.touches.length) released();
		};
		// The pointer holds the scrollbar (the browser's own, or one drawn beside the scroll area): as a finger on the
		// rows, the reader has the scroll position until they let go.
		const holder = viewport.parentElement ?? viewport;
		const hold = (event: PointerEvent): void => {
			const target = event.target as Node;
			const own = target === viewport && event.offsetX >= viewport.clientWidth;
			if (event.pointerType === "touch" || (viewport.contains(target) && !own)) return;
			touchStart();
			const up = (): void => {
				window.removeEventListener("pointerup", up);
				window.removeEventListener("pointercancel", up);
				released();
			};
			window.addEventListener("pointerup", up);
			window.addEventListener("pointercancel", up);
		};
		// The scroll area's size (a phone's keyboard, the composer growing) and the list's (its footer).
		const resized = new ResizeObserver(() => {
			const height = viewport.clientHeight;
			const changed = height !== engine.height;
			engine.height = height;
			// The scroll area's own size changed (the composer grew): the end stays at its edge, without a glide.
			if (engine.following && !engine.touching) work.follow(viewport, changed);
			work.report(viewport);
			if (changed && wantedRef.current() !== engine.range) redraw();
		});
		viewport.addEventListener("scroll", scrolled, { passive: true });
		const scrollEnded = (): void => {
			engine.coasting = false;
			rest();
		};
		viewport.addEventListener("scrollend", scrollEnded, { passive: true });
		viewport.addEventListener("wheel", wheel, { passive: true });
		viewport.addEventListener("keydown", key);
		viewport.addEventListener("touchstart", touchStart, { passive: true });
		viewport.addEventListener("touchend", touchEnd, { passive: true });
		viewport.addEventListener("touchcancel", touchEnd, { passive: true });
		holder.addEventListener("pointerdown", hold);
		resized.observe(viewport);
		resized.observe(list);
		engine.height = viewport.clientHeight;
		if (engine.following) work.follow(viewport, true);
		work.look(viewport);
		work.report(viewport);
		if (wantedRef.current() !== engine.range) redraw();
		return () => {
			work.stopGlide();
			work.endSlide();
			work.endHold();
			viewport.removeEventListener("scroll", scrolled);
			viewport.removeEventListener("scrollend", scrollEnded);
			viewport.removeEventListener("wheel", wheel);
			viewport.removeEventListener("keydown", key);
			viewport.removeEventListener("touchstart", touchStart);
			viewport.removeEventListener("touchend", touchEnd);
			viewport.removeEventListener("touchcancel", touchEnd);
			holder.removeEventListener("pointerdown", hold);
			resized.disconnect();
			clearTimeout(engine.idleTimer);
		};
	}, [engine, work, followEnd]);

	useImperativeHandle(
		ref,
		() => ({
			scrollToEnd(options) {
				const list = root.current;
				if (!list) return;
				const viewport = scrollParent(list);
				engine.following = followEnd;
				work.endSlide();
				work.fold(viewport);
				work.follow(viewport, !options?.glide, options?.glide === true);
				work.look(viewport);
				redraw();
			},
		}),
		[engine, work, followEnd],
	);

	const drawn: ReactNode[] = [];
	for (let index = range.start; index < range.end; index++) {
		const item = items[index];
		const id = keys[index];
		if (item === undefined || id === undefined) continue;
		drawn.push(
			<Row key={id} id={id} item={item} last={index === items.length - 1} draw={children} observe={observe} />,
		);
	}
	return (
		<div ref={root} className={classes(styles.root, className)}>
			{/* The space for the rows to load before the first one; what stands for them stays at its end, or in view. */}
			<div ref={runway} className={classes(styles.space, styles.runway)}>
				{onStartReached && startPlaceholder !== undefined && (
					<div className={styles.placeholder}>{startPlaceholder}</div>
				)}
			</div>
			{/* The rows before and after the drawn ones, as empty space of their height; set by `sync`. */}
			<div ref={before} className={styles.space} />
			{drawn}
			<div ref={after} className={styles.space} />
			{/* The room a held end keeps (see `holdEnd`); set by `sync`. Right below the rows, above the footer: what
			    stands after the rows (queued messages) stays where it is while they get shorter. */}
			<div ref={held} className={styles.space} />
			{footer}
		</div>
	);
}
