// Bench experiment: retire far row contents at rest, leaving the measured wrapper and its searchable text.
// No estimates or scroll writes. Keep each group on its own layer. Selection and focus keep the real row.

import { flushSync } from "react-dom";
import { PARAMS } from "../params.ts";
import type { KeptRow } from "../../plugins/transcript/list/keep-row.ts";
import styles from "../../plugins/transcript/list/plain-list.module.css";

export type Spare = { readonly row: object; readonly height: number; readonly text: string };

type Slot = { readonly row: object; readonly draw: (spare: Spare | undefined) => void };

const REACH = 4;
const AHEAD = 5.25;
const BATCH = 8;
const RETIRE = 12;
const WAIT = 240;
/** `?letgo=rest`, as the app does it at fb3a63bc62: nothing goes while the reader scrolls, and at rest this many views stay, or come back, each way. */
const STOCK = PARAMS.letgo === "rest" ? 10 : undefined;

export class RowsAtRest {
	readonly #slots = new WeakMap<HTMLElement, Slot>();
	readonly #awake = new Set<HTMLElement>();
	// Only the list owns a measured frame. Keep it through the whole swap and until
	// rest; a remounted chip may change its height even after the commit.
	readonly #woken = new Set<HTMLElement>();
	#asleep = 0;
	// A sheet is always a layer. If it gets too tall to paint in one go,
	// give its rows their own layers instead, without reparenting them.
	readonly #size = new ResizeObserver((entries) => {
		const limit = this.#touch ? 1230 : 1980;
		for (const { target, contentRect } of entries) {
			target.toggleAttribute("data-split", target.childElementCount > 1 && contentRect.height > limit);
		}
	});

	readonly sheet = (element: HTMLDivElement) => {
		this.#size.observe(element);
		return () => this.#size.unobserve(element);
	};
	#top = 0;
	#way = 0;
	#lastMove = 0;
	#travel = 0;
	readonly #touch = matchMedia("(any-pointer: coarse)").matches;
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
		let width = root.clientWidth;
		const resize = new ResizeObserver(() => {
			if (!root.clientHeight) return;
			const current = root.clientWidth;
			if (width !== current) {
				width = current;
				this.#later();
				if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
				this.#wake(true);
				for (const element of this.#woken) this.#unframe(element);
			} else this.#check();
		});
		resize.observe(root);
		root.addEventListener("scroll", this.#check, { passive: true });
		document.addEventListener("selectionchange", this.#check);
		this.#later();
		return () => {
			root.removeEventListener("scroll", this.#check);
			document.removeEventListener("selectionchange", this.#check);
			resize.disconnect();
			clearTimeout(this.#timer);
			cancelAnimationFrame(this.#frame);
			this.#frame = 0;
			this.#timer = undefined;
			this.#root = undefined;
			this.#held = undefined;
		};
	}

	#later() {
		if (this.#root === undefined || this.#timer !== undefined) return;
		this.#timer = setTimeout(this.#rest, WAIT);
	}

	#unframe(element: HTMLElement) {
		this.#woken.delete(element);
		if (!element.style.blockSize) return;
		element.style.removeProperty("block-size");
		element.style.removeProperty("box-sizing");
	}

	readonly #rest = () => {
		this.#timer = undefined;
		this.#release("rest");
		if (STOCK !== undefined && !this.#held?.()) this.#wake(false, true);
		if (!this.#held?.()) {
			for (const element of this.#woken) this.#unframe(element);
		}
	};

	#release(phase: "rest" | "throw") {
		const root = this.#root;
		if (root === undefined || !root.clientHeight) return;
		if (phase === "rest" && this.#held?.()) return this.#later();
		if (phase === "throw" && root.scrollHeight - root.clientHeight - root.scrollTop < root.clientHeight) return;
		const box = root.firstElementChild!;
		const rows = rowElements(box);
		const last = new Set([rows[rows.length - 1], rows[rows.length - 2], rows[rows.length - 3]]);
		const view = root.getBoundingClientRect();
		const margin = view.height * (phase === "throw" ? AHEAD + 0.5 : (STOCK ?? REACH) + 0.5);
		const behind = phase === "throw" ? view.height * 2.25 : margin;
		const selection = selected();
		const retire: { slot: Slot; element: HTMLElement; spare: Spare }[] = [];
		const scale = root.offsetWidth / view.width;
		for (const element of this.#awake) {
			if (!element.isConnected || element.dataset.revealEntry !== undefined) continue;
			if (last.has(element)) continue;
			if (element === rows[0] || element.contains(document.activeElement) || selection?.intersectsNode(element))
				continue;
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
			const slot = this.#slots.get(element)!;
			retire.push({
				slot,
				element,
				spare: { row: slot.row, height: rect.height * scale, text: element.textContent },
			});
			if (retire.length >= (phase === "throw" ? BATCH : RETIRE)) break;
		}
		if (retire.length === 0) return;
		// WebKit can force layout between unmounting a child and styling its parent.
		// Size the wrapper first or the list is clamped thousands of pixels up.
		for (const { element, spare } of retire) {
			element.style.boxSizing = "border-box";
			element.style.blockSize = spare.height + "px";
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
		if (phase === "rest" && retire.length === RETIRE) this.#timer = setTimeout(this.#rest, 16);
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
		this.#wake(false);
		if (STOCK === undefined && this.#awake.size > 24) this.#release("throw");
	};

	#wake(resize: boolean, rest = false) {
		if (!rest) this.#frame = 0;
		const root = this.#root;
		if (this.#asleep === 0 || root === undefined || !root.clientHeight) return;
		const rows = rowElements(root.firstElementChild!);
		const view = root.getBoundingClientRect();
		const throwing = !rest && this.#travel > 350 && performance.now() - this.#lastMove < 150;
		const margin = resize ? Number.POSITIVE_INFINITY : view.height * (rest ? STOCK! : throwing ? AHEAD : REACH);
		const behind = throwing && !resize ? view.height * 1.5 : margin;
		let lo = 0;
		let hi = rows.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (rows[mid]!.getBoundingClientRect().bottom < view.top - (this.#way > 0 ? behind : margin)) lo = mid + 1;
			else hi = mid;
		}
		const near: { element: HTMLElement; gap: number }[] = [];
		for (let i = lo; i < rows.length; i++) {
			const element = rows[i] as HTMLElement;
			const rect = element.getBoundingClientRect();
			if (rect.top > view.bottom + (this.#way < 0 ? behind : margin)) break;
			if (element.dataset.spare === undefined) continue;
			near.push({ element, gap: Math.max(view.top - rect.bottom, rect.top - view.bottom) });
		}
		if (!near.length) return;
		near.sort((a, b) => a.gap - b.gap);
		const selection = document.getSelection();
		const anchor = endpoint(selection?.anchorNode, selection?.anchorOffset);
		const focus = endpoint(selection?.focusNode, selection?.focusOffset);
		flushSync(() => {
			for (let i = 0; i < near.length; i++) {
				const { element, gap } = near[i]!;
				if (!resize && i >= BATCH && gap > view.height * 2.5) {
					if (rest) this.#timer ??= setTimeout(this.#rest, 16);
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
			const [a, i] = anchor.read();
			const [b, j] = focus.read();
			selection.setBaseAndExtent(a, i, b, j);
		}
	}
}

function endpoint(node: Node | null | undefined, offset: number | undefined) {
	if (!node || offset === undefined) return;
	const row = node.parentElement;
	return {
		changed: () => !node.isConnected && row?.isConnected && (row.dataset.rowKey ?? row.dataset.blockKey) !== undefined,
		read(): [Node, number] {
			if (node.isConnected || !row) return [node, offset];
			const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
			let left = offset;
			for (let text = walker.nextNode(); text; text = walker.nextNode()) {
				const n = text.textContent!.length;
				if (left <= n) return [text, left];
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

/** A live collection: the browser keeps it in order as groups come and go. */
export function rowElements(box: Element): HTMLCollectionOf<HTMLElement> {
	return box.getElementsByClassName(styles.row) as HTMLCollectionOf<HTMLElement>;
}

/** How many rows from the first visible one on are kept (a row can leave: a gap filled, a run's row keyed anew). */
const KEPT = 3;

/** The reader's first visible rows in `rowsBox` (`scroller`'s rows, in order), never the top edge, which stays first. */
export function visibleRows(scroller: HTMLElement, rowsBox: HTMLElement): readonly KeptRow[] {
	const rows = rowElements(rowsBox);
	const view = scroller.getBoundingClientRect().top;
	let low = 0;
	let high = rows.length;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (rows[middle]!.getBoundingClientRect().bottom <= view) low = middle + 1;
		else high = middle;
	}
	const kept: KeptRow[] = [];
	for (let at = low; at < rows.length && kept.length < KEPT; at++) {
		const element = rows[at] as HTMLElement;
		if (element.dataset.rowKey === "edge") continue;
		kept.push({ element, anchor: element.dataset.scrollAnchor!, top: element.getBoundingClientRect().top - view });
	}
	return kept;
}
