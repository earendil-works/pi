// What of the list's groups (`groups.ts`) costs anything, where it doesn't count on scroll anchoring (Safari). A group
// out of the reader's reach is skipped whole by the browser (`content-visibility: auto`: no layout, paint or touch
// regions of anything in it) at the height it remembers from laying it out, and comes back a few viewports before it
// comes into view. So a word of an answer, a scroll and a row drawn cost the same at any length, and a height is neither
// read nor guessed here. Past `MOST_ROWS`, a skipped group far off also lets go of its rows: its box stays, at that
// remembered height, and its rows are drawn again long before the reader is back.

import { keepPainted, type Painted } from "./painted.ts";

/** A group within this many viewports of the view is kept painted (`painted.ts`): about 150 ms of the hardest flick. */
const PAINTED = 5;

/** A group within this many viewports is laid out. */
const LAID_OUT = PAINTED + 1;

/**
 * Groups skipped, or emptied, a frame at rest. As a group is skipped WebKit styles everything in it anew, so under a
 * flick those left behind wait, up to `MOST_LEFT` of them: each costs something in every frame until then.
 */
const TIDIED_A_FRAME = 4;
const MOST_LEFT = 20;

/** An emptied group within this many viewports gets its rows back, one group a frame. */
const FILLED = 14;

/** With more rows than this drawn, the farthest groups past `FILLED` let go of theirs at rest, down to `FEWER`. */
const MOST_ROWS = 600;
const FEWER = 400;

/** The groups of one list, watched from its first render on: those drawn before its scroller is attached wait for it. */
export class Reach {
	/** The groups, by id, that let go of their rows. */
	readonly #emptied = new Set<number>();
	readonly #groups = new Set<HTMLElement>();
	/** The groups within `LAID_OUT`, and those within `FILLED`. */
	readonly #near = new Set<HTMLElement>();
	readonly #within = new Set<HTMLElement>();
	/** The groups within `PAINTED`, each with its picture kept once its rows are settled. */
	readonly #painted = new Map<HTMLElement, Painted | undefined>();
	/** The groups out of `LAID_OUT` still to be skipped. */
	readonly #leaving = new Set<HTMLElement>();
	#emptying = false;
	readonly #changed: () => void;
	#observers: readonly IntersectionObserver[] = [];
	#root: HTMLElement | undefined;

	/** `changed`: a group got or lost its rows, the list is to draw again. */
	constructor(changed: () => void) {
		this.#changed = changed;
	}

	/** Whether group `id` draws its rows. */
	draws(id: number): boolean {
		return !this.#emptied.has(id);
	}

	/** Watches `group` while it is in the page (a ref); the returned function stops. */
	readonly watch = (group: HTMLElement | null): (() => void) | undefined => {
		if (group === null) return undefined;
		this.#groups.add(group);
		for (const observer of this.#observers) observer.observe(group);
		return () => {
			this.#groups.delete(group);
			this.#near.delete(group);
			this.#painted.get(group)?.stop();
			this.#painted.delete(group);
			this.#within.delete(group);
			this.#leaving.delete(group);
			this.#emptied.delete(idOf(group));
			for (const observer of this.#observers) observer.unobserve(group);
		};
	};

	/** Over `root`, the list's scroller, from now on; the returned function stops. */
	attach(root: HTMLElement): () => void {
		this.#root = root;
		const over = (viewports: number, each: (group: HTMLElement, within: boolean) => void, after?: () => void) =>
			new IntersectionObserver(
				(entries) => {
					// A pane not shown has no size: every group would be far. (By the entry: reading the root lays out again.)
					if (entries[0]?.rootBounds?.height === 0) return;
					for (const { target, isIntersecting } of entries) each(target as HTMLElement, isIntersecting);
					after?.();
				},
				{ root, rootMargin: `${viewports * 100}% 0px` },
			);
		let back = false;
		this.#observers = [
			over(
				LAID_OUT,
				(group, within) => {
					if (!within) {
						this.#near.delete(group);
						if (group.dataset.far === undefined) this.#leaving.add(group);
						return;
					}
					this.#near.add(group);
					this.#leaving.delete(group);
					// The reader jumped here (the scroll bar, a key, a find in page): its rows at once. Laid out only once they
					// are in (`drawn`): without them it would have no height.
					if (this.#emptied.delete(idOf(group))) back = true;
					else group.removeAttribute("data-far");
				},
				() => {
					if (back) this.#changed();
					back = false;
				},
			),
			over(PAINTED, (group, within) => {
				if (within) {
					this.#painted.set(group, undefined);
					this.#paint(group);
				} else {
					this.#painted.get(group)?.stop();
					this.#painted.delete(group);
				}
			}),
			over(FILLED, (group, within) => {
				if (within) this.#within.add(group);
				else this.#within.delete(group);
			}),
		];
		for (const group of this.#groups) for (const observer of this.#observers) observer.observe(group);
		return () => {
			for (const observer of this.#observers) observer.disconnect();
			this.#observers = [];
			this.#near.clear();
			for (const painted of this.#painted.values()) painted?.stop();
			this.#painted.clear();
			this.#within.clear();
			this.#leaving.clear();
			this.#root = undefined;
		};
	}

	/** After a commit: a group near the view that has its rows back is laid out from now on. */
	drawn(): void {
		for (const group of this.#near) if (group.childElementCount > 0) group.removeAttribute("data-far");
		for (const group of this.#painted.keys()) this.#paint(group);
	}

	/** Keeps `group`'s picture, once it has its rows and none of them changes any more: each change paints it anew. */
	#paint(group: HTMLElement): void {
		if (
			this.#painted.get(group) !== undefined ||
			group.dataset.settled === undefined ||
			group.childElementCount === 0
		)
			return;
		this.#painted.set(group, keepPainted(group));
	}

	/** Under a flick: skips the groups out of reach past `MOST_LEFT`, two at a time; whether any. */
	skipMost(): boolean {
		const most = [...this.#leaving].slice(0, Math.max(0, Math.min(2, this.#leaving.size - MOST_LEFT)));
		for (const group of most) this.#skip(group);
		return most.length > 0;
	}

	/** At rest, a few groups at a time: skips those out of reach, then has the farthest let go; whether it did any. */
	tidy(): boolean {
		const leaving = [...this.#leaving].slice(0, TIDIED_A_FRAME);
		for (const group of leaving) this.#skip(group);
		return leaving.length > 0 || this.#letGo();
	}

	/** The distance of the nearest emptied group within `FILLED`, in pixels from the view; none: each draws its rows. */
	emptiedWithin(): number | undefined {
		return this.#nearestEmptied()?.away;
	}

	/** Gives the nearest emptied group within `FILLED` its rows back. */
	fillNearest(): void {
		const nearest = this.#nearestEmptied();
		if (nearest === undefined) return;
		this.#emptied.delete(idOf(nearest.group));
		this.#changed();
	}

	/** Gives group `id` its rows back; whether it had let go of them. */
	fill(id: number): boolean {
		if (!this.#emptied.delete(id)) return false;
		this.#changed();
		return true;
	}

	/**
	 * The list's width changed, and with it the heights of its groups: each is laid out again, then skipped anew. One
	 * without its rows keeps its height until it has them back.
	 */
	relaid(): void {
		for (const group of this.#groups) {
			if (this.#emptied.has(idOf(group))) continue;
			group.removeAttribute("data-far");
			for (const observer of this.#observers) {
				observer.unobserve(group);
				observer.observe(group);
			}
		}
	}

	#skip(group: HTMLElement): void {
		this.#leaving.delete(group);
		group.dataset.far = "";
	}

	/** With more than `MOST_ROWS` rows drawn, empties the farthest groups past `FILLED`, down to `FEWER`; whether any. */
	#letGo(): boolean {
		if (this.#root === undefined) return false;
		let rows = 0;
		for (const group of this.#groups) rows += group.childElementCount;
		this.#emptying = rows > (this.#emptying ? FEWER : MOST_ROWS);
		if (!this.#emptying) return false;
		const view = this.#root.getBoundingClientRect();
		const selection = document.getSelection();
		const selected = selection === null || selection.isCollapsed ? undefined : selection.getRangeAt(0);
		const far = [...this.#groups]
			.filter((group) => !this.#within.has(group) && group.dataset.far !== undefined && group.childElementCount > 0)
			.filter((group) => selected?.intersectsNode(group) !== true)
			.map((group) => ({ group, away: distance(group, view) }))
			.sort((a, b) => b.away - a.away)
			.slice(0, TIDIED_A_FRAME);
		for (const { group } of far) this.#emptied.add(idOf(group));
		if (far.length > 0) this.#changed();
		return far.length > 0;
	}

	#nearestEmptied(): { readonly group: HTMLElement; readonly away: number } | undefined {
		if (this.#emptied.size === 0 || this.#root === undefined) return undefined;
		const view = this.#root.getBoundingClientRect();
		let nearest: { readonly group: HTMLElement; readonly away: number } | undefined;
		for (const group of this.#within) {
			if (!this.#emptied.has(idOf(group))) continue;
			const away = distance(group, view);
			if (nearest === undefined || away < nearest.away) nearest = { group, away };
		}
		return nearest;
	}
}

/** The id of `group` (`data-group`, `plain-list.tsx`). */
function idOf(group: HTMLElement): number {
	return Number(group.dataset.group);
}

/** How many pixels lie between `group` and the view. */
function distance(group: HTMLElement, view: DOMRect): number {
	const box = group.getBoundingClientRect();
	return Math.max(0, view.top - box.bottom, box.top - view.bottom);
}
