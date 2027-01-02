// WebKit paints short groups whole, but a flick can run past the tiles it paints of a long layer.
// Let a group that grows too tall give its rows their own layers, keeping the same parents and order.
// Far from the reader, keep just a settled row's measured box and searchable text. Restore its contents
// before it shows. No estimates, and no scroll writes but after Find. Selection, focus and open controls keep the real row.

import { createContext, type RefObject, use, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { fromEnd } from "./edges.ts";
import { rowElements } from "./keep-row.ts";
import styles from "./plain-list.module.css";
import { holdsPluginPart } from "./plugin-parts.ts";
import { watchRowPopups } from "./row-popups.ts";
import { RowSheets } from "./row-sheets.ts";

export type Spare = { readonly row: object; readonly height: number; readonly text: string };

type Slot = { readonly row: object; readonly draw: (spare: Spare | undefined) => void };

// Distances in viewports. On a flick, a frame can move two views: wake those rows
// together, then draw the ones further ahead in batches.
const REACH = 4;
const AHEAD = 5.25;
const KEEP = 24;
const BATCH = 8;
const RETIRE = 12;
const WAIT = 240;

/** What Tab stops at in a row that may be let go of. */
const STOPS = ':is(a[href], button:enabled, summary, [tabindex]):not([tabindex="-1"])';

/** Those of the WebKit list around; none in a list without. */
export const LayeredRowsContext = createContext<LayeredRows | undefined>(undefined);

/** The class that gives an element a layer of its own in a list whose rows have some. */
export function useLayerClass(): string | undefined {
	return use(LayeredRowsContext) === undefined ? undefined : styles.layer;
}

/**
 * For a part of a row too long to be one picture: its layer, or one for each block in it, and its words alone while it is `far` from the reader and
 * may go (`what` it shows; another ends it). The element at `root` stays, with the class and the text given here.
 */
export function useFarAway(
	root: RefObject<HTMLElement | null>,
	what: object,
	{ layered, far }: { readonly layered: "whole" | "blocks" | undefined; readonly far: boolean },
): { readonly className: string; readonly text: string | undefined } {
	const layers = use(LayeredRowsContext);
	const [spare, draw] = useState<Spare>();
	const mayGo = far && layers !== undefined;
	const kept = mayGo && spare?.row === what ? spare : undefined;
	if (spare !== undefined && kept === undefined) draw(undefined);
	useLayoutEffect(
		() => (mayGo ? layers.register(root.current!, { row: what, draw }) : undefined),
		[layers, mayGo, root, what],
	);
	if (kept !== undefined) return { className: styles.spare!, text: kept.text };
	if (layered === undefined || layers === undefined) return { className: "", text: undefined };
	return { className: layered === "whole" ? styles.layer! : styles.layers!, text: undefined };
}

/** A WebKit list's measured rows and their paint groups. */
export class LayeredRows {
	readonly #slots = new WeakMap<HTMLElement, Slot>();
	readonly #awake = new Set<HTMLElement>();
	// Only the list owns a measured frame. Keep it through the whole swap and until
	// rest; a remounted chip may change its height even after the commit.
	readonly #woken = new Set<HTMLElement>();
	#asleep = 0;
	/** Those with something Tab stops at, as they were let go of. */
	readonly #controls = new WeakSet<HTMLElement>();
	#selecting = false;
	readonly sheets = new RowSheets();
	#top = 0;
	#way = 0;
	#lastMove = 0;
	#travel = 0;
	#root: HTMLElement | undefined;
	#held: (() => boolean) | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#frame = 0;

	register(element: HTMLElement, slot: Slot): () => void {
		this.#slots.set(element, slot);
		this.#awake.add(element);
		this.#later();
		return () => {
			this.#unframe(element);
			this.#slots.delete(element);
			if (!this.#awake.delete(element)) this.#asleep--;
		};
	}

	attach(root: HTMLElement, held: () => boolean): () => void {
		this.#root = root;
		this.#top = root.scrollTop;
		this.#held = held;
		const stopPopups = watchRowPopups(root);
		const page = document.documentElement;
		const sizes = () => `${root.clientWidth} ${getComputedStyle(page).fontSize}`;
		let measured = sizes();
		// Whether no height measured before holds any more. Hidden, it waits for the size it shows at.
		const anew = () => {
			if (!root.clientHeight || measured === sizes()) return false;
			measured = sizes();
			this.#later();
			if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
			this.#wake("resize");
			for (const element of this.#woken) this.#unframe(element);
			return true;
		};
		const resize = new ResizeObserver(() => {
			if (!anew() && root.clientHeight) this.#check();
		});
		resize.observe(root);
		// The text size (`plugins/chrome/text-size.tsx`) need not change the list's width.
		const sized = new MutationObserver(anew);
		sized.observe(page, { attributes: true, attributeFilter: ["style"] });
		root.addEventListener("scroll", this.#check, { passive: true });
		window.addEventListener("keydown", this.#key);
		document.addEventListener("selectionchange", this.#selection);
		this.#later();
		return () => {
			root.removeEventListener("scroll", this.#check);
			window.removeEventListener("keydown", this.#key);
			document.removeEventListener("selectionchange", this.#selection);
			stopPopups();
			resize.disconnect();
			sized.disconnect();
			clearTimeout(this.#timer);
			cancelAnimationFrame(this.#frame);
			this.#frame = 0;
			this.#timer = undefined;
			this.#root = undefined;
			this.#held = undefined;
		};
	}

	// Native Tab can enter the list from outside, or jump over screens of prose to a button in a code block. It needs the
	// next control its way in the page: one row's or part's contents, as all of them together cost a stall with each press.
	readonly #key = (event: KeyboardEvent) => {
		// After the composer or terminal has had a chance to take Tab for itself.
		if (event.defaultPrevented || event.key !== "Tab" || !this.#asleep || !this.#root) return;
		const from = document.activeElement;
		// Nothing has the focus: the browser goes on from the last press, which the page can't tell.
		if (from === null || from === document.body) {
			this.#later();
			cancelAnimationFrame(this.#frame);
			this.#wake("tab");
			return;
		}
		const way = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
		const ahead = ([...this.#root.getElementsByClassName(styles.spare!)] as HTMLElement[]).filter(
			(element) => this.#controls.has(element) && from.compareDocumentPosition(element) & way,
		);
		const next = ahead.at(event.shiftKey ? -1 : 0);
		if (next === undefined) return;
		this.#later();
		this.#wake("tab", next);
	};

	readonly #selection = () => {
		const selection = selected();
		this.sheets.selection(selection);
		// Select all must copy the real rows (including full paths and line
		// breaks), not the plain words left in their place for Find.
		const here = selection && this.#root && selection.intersectsNode(this.#root);
		if (here || this.#selecting) this.#later();
		this.#selecting = !!here;
		if (here && this.#asleep) this.#wake("selection");
	};

	#later(wait = WAIT) {
		if (this.#root === undefined || this.#timer !== undefined) return;
		this.#timer = setTimeout(this.#rest, wait);
	}

	#unframe(element: HTMLElement) {
		this.#woken.delete(element);
		if (!element.style.blockSize) return;
		element.style.removeProperty("block-size");
	}

	readonly #rest = () => {
		this.#timer = undefined;
		if (!this.#root?.clientHeight) return;
		if (this.#held?.()) return this.#later();
		this.#release("rest");
		this.#wake("rest");
		for (const element of this.#woken) this.#unframe(element);
	};

	#release(phase: "rest" | "throw") {
		const root = this.#root;
		if (root === undefined || !root.clientHeight) return;
		if (phase === "throw" && fromEnd(root) < root.clientHeight) return;
		const box = root.firstElementChild!;
		const rows = rowElements(box);
		const first = rows[0];
		const last = rows[rows.length - 1];
		const previous = rows[rows.length - 2];
		const third = rows[rows.length - 3];
		const view = root.getBoundingClientRect();
		// Don't measure through a transform while a pane animates in. In
		// particular don't "correct" a fractional width to the integer offsetWidth.
		if (!view.width || Math.round(view.width) !== root.offsetWidth) return;
		// Leave a little more than we wake in either direction, so a row doesn't
		// have to be drawn again as soon as it is let go.
		const margin = view.height * (phase === "throw" ? AHEAD + 0.5 : REACH + 0.5);
		const behind = phase === "throw" ? view.height * 2.25 : margin;
		const selection = selected();
		const retire: { slot: Slot; element: HTMLElement; spare: Spare }[] = [];
		for (const element of this.#awake) {
			if (!element.isConnected) continue;
			if (element === first || element === last || element === previous || element === third) continue;
			if (element.contains(document.activeElement) || selection?.intersectsNode(element)) continue;
			const rect = element.getBoundingClientRect();
			if (
				rect.height === 0 ||
				(rect.bottom >= view.top - (this.#way > 0 ? behind : margin) &&
					rect.top <= view.bottom + (this.#way < 0 ? behind : margin))
			)
				continue;
			if (
				element.querySelector(
					'input, textarea, video, audio, [contenteditable], [aria-expanded="true"], details[open]',
				)
			)
				continue;
			// A code block or table scrolled sideways must keep that position.
			if ([...element.querySelectorAll("[data-fade]")].some((box) => box.scrollLeft !== 0)) continue;
			if (holdsPluginPart(element)) continue;
			const slot = this.#slots.get(element)!;
			if (element.querySelector(STOPS) === null) this.#controls.delete(element);
			else this.#controls.add(element);
			retire.push({
				slot,
				element,
				spare: { row: slot.row, height: rect.height, text: element.textContent },
			});
			if (retire.length >= (phase === "throw" ? BATCH : RETIRE)) break;
		}
		if (retire.length === 0) return;
		// WebKit can force layout between unmounting a child and styling its parent.
		// Size the wrapper first or the list is clamped thousands of pixels up.
		for (const { element, spare } of retire) {
			element.style.blockSize = `${spare.height}px`;
		}
		void root.scrollHeight;
		flushSync(() => {
			for (const { slot, element, spare } of retire) {
				this.#woken.delete(element);
				this.#awake.delete(element);
				this.#asleep++;
				slot.draw(spare);
			}
		});
		if (retire.length === RETIRE) this.#later(16);
	}

	readonly #check = () => {
		this.#later();
		if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
		this.#fill();
	};

	readonly #fill = () => {
		const root = this.#root;
		if (root === undefined) return;
		const by = root.scrollTop - this.#top;
		this.#top = root.scrollTop;
		const now = performance.now();
		if (by !== 0) {
			this.#travel = this.#travel * Math.max(0, 1 - (now - this.#lastMove) / 120) + Math.abs(by);
			this.#way = Math.sign(by);
			this.#lastMove = now;
		}
		const throwing = this.#travel > 350 && now - this.#lastMove < 150;
		this.#wake(throwing ? "throw" : "scroll");
		if (throwing && this.#awake.size > KEEP) this.#release("throw");
	};

	/** `only`: that one alone, wherever it is. */
	#wake(reason: "resize" | "scroll" | "throw" | "rest" | "selection" | "tab", only?: HTMLElement) {
		const all = reason !== "scroll" && reason !== "throw" && reason !== "rest";
		if (reason !== "selection" && reason !== "rest" && !only) this.#frame = 0;
		const root = this.#root;
		if (this.#asleep === 0 || root === undefined || !root.clientHeight) return;
		// Those let go of: rows, and parts of long ones. A live collection, in the page's order.
		const spares = only ? [only] : ([...root.getElementsByClassName(styles.spare!)] as HTMLElement[]);
		const view = root.getBoundingClientRect();
		const margin = view.height * (reason === "throw" ? AHEAD : REACH);
		const behind = reason === "throw" ? view.height * 1.5 : margin;
		let lo = 0;
		let hi = spares.length;
		while (!all && lo < hi) {
			const mid = (lo + hi) >> 1;
			if (spares[mid]!.getBoundingClientRect().bottom < view.top - (this.#way > 0 ? behind : margin)) lo = mid + 1;
			else hi = mid;
		}
		const range = reason === "selection" ? selected() : undefined;
		const near: { element: HTMLElement; gap: number }[] = [];
		for (let i = lo; i < spares.length; i++) {
			const element = spares[i]!;
			if (all) {
				if (!range || range.intersectsNode(element)) near.push({ element, gap: 0 });
				continue;
			}
			const rect = element.getBoundingClientRect();
			if (rect.top > view.bottom + (this.#way < 0 ? behind : margin)) break;
			near.push({ element, gap: Math.max(view.top - rect.bottom, rect.top - view.bottom) });
		}
		if (!near.length) return;
		if (!all) near.sort((a, b) => a.gap - b.gap);
		const selection = document.getSelection();
		const registered = (element: HTMLElement) => this.#slots.has(element);
		const anchor = endpoint(selection?.anchorNode, selection?.anchorOffset, registered);
		const focus = endpoint(selection?.focusNode, selection?.focusOffset, registered);
		const backward = selection?.direction === "backward";
		// Plain words alone in a row are a hit that Find brought into view: a drag comes in from another row.
		const found =
			anchor !== undefined && anchor.row === focus?.row && registered(anchor.row!) ? anchor.row : undefined;
		const shown = found && selection!.getRangeAt(0).getBoundingClientRect();
		flushSync(() => {
			for (let i = 0; i < near.length; i++) {
				const { element, gap } = near[i]!;
				if (!all && i >= BATCH && gap > view.height * 2.5) {
					if (reason === "rest") this.#later(16);
					else this.#frame = requestAnimationFrame(this.#fill);
					break;
				}
				this.#woken.add(element);
				this.#awake.add(element);
				this.#asleep--;
				this.#slots.get(element)!.draw(undefined);
			}
		});
		// If Find or a drag reached an unloaded row, put the end back by character.
		if (selection && anchor && focus && (anchor.changed() || focus.changed())) {
			const [a, i] = anchor.read(!backward);
			const [b, j] = focus.read(backward);
			selection.setBaseAndExtent(a, i, b, j);
			// The words of a row let go of stand closer together than in the row itself. Find scrolled to where the hit stood.
			if (shown && shown.bottom > view.top && shown.top < view.bottom)
				root.scrollTop += Math.round(selection.getRangeAt(0).getBoundingClientRect().top - shown.top);
		}
	}
}

function endpoint(
	node: Node | null | undefined,
	offset: number | undefined,
	registered: (element: HTMLElement) => boolean,
) {
	if (!node || offset === undefined) return;
	const row = node.parentElement;
	return {
		row,
		changed: () => !node.isConnected && row?.isConnected && registered(row),
		/** Between two texts, a selection starts with the next one and ends with the one before. */
		read(starts: boolean): [Node, number] {
			if (node.isConnected || !row) return [node, offset];
			const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
			let left = offset;
			for (let text = walker.nextNode(); text; text = walker.nextNode()) {
				const n = text.textContent!.length;
				if (starts ? left < n : left <= n) return [text, left];
				left -= n;
			}
			return [row, row.childNodes.length];
		},
	};
}

function selected(): Range | undefined {
	const selection = document.getSelection();
	return selection && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
}
