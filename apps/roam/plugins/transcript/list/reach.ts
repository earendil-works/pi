// What of the list's groups (`groups.ts`) has its rows, where it doesn't count on scroll anchoring (Safari): those around
// the reader. Past `MOST_ROWS`, the groups farthest off let go of theirs at rest, a few at a time. Such a group keeps its
// box at the height it had, read once as it lets go, so nothing around it moves, and gets its rows back a group a frame
// before the reader is there. Nothing is skipped by `content-visibility`: WebKit styles everything in a group anew as it
// is skipped and as it comes back, which held the page for seconds where many changed at once, and left some of them
// blank in view (filmed on a Mac; WebKit bug 321501).

/** Viewports of rows kept ready on each side of the view: about what the first second of a hard flick passes. */
export const READY = 24;

/**
 * With more rows than this drawn, the farthest groups past `READY` let go of theirs, at rest down to `FEWER`. Also under a
 * flick: every frame costs something for each row drawn, and a long way without a rest would pile them up.
 */
const MOST_ROWS = 300;
const FEWER = 240;

/** Groups emptied a frame. */
const EMPTIED_A_FRAME = 2;

/**
 * The highest group that is a layer of its own, in pixels; of a higher one each row is (`data-tall`). WebKit paints a layer
 * whole, ahead of the view, up to 2,048 px at the page's zoom (so 1,300 holds up to 150 %), on a phone or tablet up to
 * 1,280, or 1,024 when it is short of memory. A higher one is painted in tiles as they come into view, too late for a
 * hard flick.
 */
const highest = () => (navigator.maxTouchPoints > 1 ? 1000 : 1300);

/** The groups of one list, watched from its first render on: those drawn before its scroller is attached wait for it. */
export class Reach {
	/** The groups, by id, that let go of their rows: the height each keeps, and how many rows it had. */
	readonly #emptied = new Map<number, { readonly height: number; readonly rows: number }>();
	readonly #groups = new Set<HTMLElement>();
	/** The groups within `READY`. */
	readonly #within = new Set<HTMLElement>();
	#emptying = false;
	readonly #changed: () => void;
	#observer: IntersectionObserver | undefined;
	#root: HTMLElement | undefined;

	/** `changed`: a group got or lost its rows, the list is to draw again. */
	constructor(changed: () => void) {
		this.#changed = changed;
	}

	/** The height group `id` keeps without its rows; none: it draws them. */
	kept(id: number): number | undefined {
		return this.#emptied.get(id)?.height;
	}

	/** Watches `group` while it is in the page (a ref); the returned function stops. */
	readonly watch = (group: HTMLElement | null): (() => void) | undefined => {
		if (group === null) return undefined;
		this.#groups.add(group);
		this.#observer?.observe(group);
		return () => {
			this.#groups.delete(group);
			this.#within.delete(group);
			this.#emptied.delete(idOf(group));
			this.#observer?.unobserve(group);
		};
	};

	/** Over `root`, the list's scroller, from now on; the returned function stops. */
	attach(root: HTMLElement): () => void {
		this.#root = root;
		const observer = new IntersectionObserver(
			(entries) => {
				// A pane not shown has no size: every group would be far. (By the entry: reading the root lays out again.)
				if (entries[0]?.rootBounds?.height === 0) return;
				for (const { target, isIntersecting, boundingClientRect } of entries) {
					const group = target as HTMLElement;
					group.toggleAttribute("data-tall", boundingClientRect.height > highest());
					if (isIntersecting) this.#within.add(group);
					else this.#within.delete(group);
				}
			},
			{ root, rootMargin: `${READY * 100}% 0px` },
		);
		this.#observer = observer;
		for (const group of this.#groups) observer.observe(group);
		return () => {
			observer.disconnect();
			this.#observer = undefined;
			this.#within.clear();
			this.#root = undefined;
		};
	}

	/** The distance of the nearest emptied group within `READY`, in pixels from the view; none: each draws its rows. */
	emptiedWithin(): number | undefined {
		return this.#nearestFirst()[0]?.away;
	}

	/** Gives the nearest emptied groups within `READY` their rows back: about `rows` of them, one group at least. */
	fillNearest(rows: number): void {
		let drawn = 0;
		for (const { group } of this.#nearestFirst()) {
			const own = this.#emptied.get(idOf(group))!.rows;
			if (drawn > 0 && drawn + own > rows) break;
			drawn += own;
			this.#emptied.delete(idOf(group));
		}
		this.#changed();
	}

	/** Gives group `id` its rows back; whether it had let go of them. */
	fill(id: number): boolean {
		if (!this.#emptied.delete(id)) return false;
		this.#changed();
		return true;
	}

	/** With more than `MOST_ROWS` rows drawn: has the farthest few groups let go of theirs; whether any did. */
	tidy(): boolean {
		if (this.#root === undefined) return false;
		let rows = 0;
		for (const group of this.#groups) rows += group.childElementCount;
		this.#emptying = rows > (this.#emptying ? FEWER : MOST_ROWS);
		if (!this.#emptying) return false;
		const view = this.#root.getBoundingClientRect();
		const selection = document.getSelection();
		const selected = selection === null || selection.isCollapsed ? undefined : selection.getRangeAt(0);
		// By where they are now: one just drawn is in no observer's report yet.
		const far = [...this.#groups]
			.filter((group) => group.childElementCount > 0 && selected?.intersectsNode(group) !== true)
			.map((group) => ({ group, box: group.getBoundingClientRect() }))
			.filter(({ box }) => distance(box, view) > READY * view.height)
			.sort((a, b) => distance(b.box, view) - distance(a.box, view))
			.slice(0, EMPTIED_A_FRAME);
		for (const { group, box } of far)
			this.#emptied.set(idOf(group), { height: box.height, rows: group.childElementCount });
		if (far.length > 0) this.#changed();
		return far.length > 0;
	}

	/** The emptied groups within `READY`, the nearest first, each with its distance from the view in pixels. */
	#nearestFirst(): readonly { readonly group: HTMLElement; readonly away: number }[] {
		if (this.#emptied.size === 0 || this.#root === undefined) return [];
		const view = this.#root.getBoundingClientRect();
		return [...this.#within]
			.filter((group) => this.#emptied.has(idOf(group)))
			.map((group) => ({ group, away: distance(group.getBoundingClientRect(), view) }))
			.sort((a, b) => a.away - b.away);
	}
}

/** The id of `group` (`data-group`, `plain-list.tsx`). */
function idOf(group: HTMLElement): number {
	return Number(group.dataset.group);
}

/** How many pixels lie between `box` and the view. */
function distance(box: DOMRect, view: DOMRect): number {
	return Math.max(0, view.top - box.bottom, box.top - view.bottom);
}
