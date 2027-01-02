// Bench experiment: retire far row contents at rest, leaving the measured wrapper and its searchable text.
// No estimates or scroll writes. Paint a moving band of small rows ahead of a flick. Selection and focus keep the real row.

import { flushSync } from "react-dom";

export type Spare = { readonly row: object; readonly height: number; readonly text: string };

type Slot = { readonly paints: boolean; readonly row: object; readonly draw: (spare: Spare | undefined) => void };

const REACH = 4;
const AHEAD = 5.25;
const BATCH = 8;
const RETIRE = 12;
const WAIT = 240;

export class RowsAtRest {
	readonly #slots = new WeakMap<HTMLElement, Slot>();
	readonly #awake = new Set<HTMLElement>();
	// Only the list owns a measured frame. Keep it through the whole swap and until
	// rest; a remounted chip may change its height even after the commit.
	readonly #woken = new Set<HTMLElement>();
	#asleep = 0;
	readonly #layers = new Map<HTMLElement, HTMLElement>();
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
			this.#remove(element);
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
			for (const element of this.#layers.keys()) this.#undo(element);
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
		if (!this.#held?.()) {
			for (const element of this.#woken) this.#unframe(element);
			this.#coat();
		}
	};

	#release(phase: "rest" | "throw") {
		const root = this.#root;
		if (root === undefined || !root.clientHeight) return;
		if (phase === "rest" && this.#held?.()) return this.#later();
		if (phase === "throw" && root.scrollHeight - root.clientHeight - root.scrollTop < root.clientHeight) return;
		const box = root.firstElementChild!;
		const view = root.getBoundingClientRect();
		const margin = view.height * (phase === "throw" ? AHEAD + 0.5 : REACH + 0.5);
		const behind = phase === "throw" ? view.height * 2.25 : margin;
		const selection = selected();
		const retire: { slot: Slot; element: HTMLElement; spare: Spare }[] = [];
		const scale = root.offsetWidth / view.width;
		for (const element of this.#awake) {
			if (!element.isConnected || element.dataset.revealEntry !== undefined) continue;
			if (!element.nextElementSibling?.nextElementSibling?.nextElementSibling) continue;
			if (element === box.firstElementChild || element.contains(document.activeElement) || selection?.intersectsNode(element)) continue;
			const rect = element.getBoundingClientRect();
			if (rect.height === 0 || (rect.bottom >= view.top - (this.#way > 0 ? behind : margin) && rect.top <= view.bottom + (this.#way < 0 ? behind : margin))) continue;
			if (element.querySelector('input, textarea, video, audio, [contenteditable], [aria-expanded="true"], details[open]')) continue;
			const slot = this.#slots.get(element)!;
			retire.push({ slot, element, spare: { row: slot.row, height: rect.height * scale, text: element.textContent } });
			if (retire.length >= (phase === "throw" ? BATCH : RETIRE)) break;
		}
		if (retire.length === 0) return;
		// WebKit can force layout between unmounting a child and styling its parent.
		// Size the wrapper first or the list is clamped thousands of pixels up.
		for (const { element, spare } of retire) {
			this.#remove(element);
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
		if (this.#awake.size > 24) this.#release("throw");
		if (this.#travel > 350 && now - this.#lastMove < 150) this.#coat(this.#way);
	};

	#remove(row: HTMLElement) {
		for (const [element, owner] of this.#layers) if (owner === row) this.#undo(element);
	}

	#undo(element: HTMLElement) {
		this.#layers.delete(element);
		element.removeAttribute("data-row-layer");
		element.style.removeProperty("will-change");
		if (element.dataset.codePiece !== undefined) element.style.removeProperty("display");
		else if (!this.#touch) element.style.removeProperty("overflow");
	}

	// Spend the area on rows ahead, not the whole distance covered since the last rest.
	// Keep the near ones behind for the first frame of a reversal. On touch no clipping
	// at the row's edge: both focus rings and the copy and quote buttons can hang over.
	#coat(direction = 0) {
		const root = this.#root;
		if (!root?.clientHeight || selected()?.intersectsNode(root)) return;
		const view = root.getBoundingClientRect();
		const wanted: { owner: HTMLElement; element: HTMLElement; distance: number; size: number }[] = [];
		const limit = this.#touch ? 1240 : 1600;
		const max = (this.#touch ? 18 : 30) * 1024 * 1024 / Math.max(2, devicePixelRatio) ** 2;
		const consider = (owner: HTMLElement, element: HTMLElement, rect: DOMRect, width = rect.width) => {
			if (width > limit || rect.height > limit || rect.height <= 0) return;
			const up = view.top - rect.bottom;
			const down = rect.top - view.bottom;
			const gap = Math.max(up, down);
			const ahead = direction === 0 || (direction > 0 ? down >= 0 : up >= 0);
			if (gap > view.height * (direction === 0 ? REACH : ahead ? AHEAD : 0.75)) return;
			if (gap > 0 && !ahead && !this.#layers.has(element)) return;
			if (!this.#touch && owner === element && !this.#layers.has(element)) {
				const s = getComputedStyle(element);
				if ([s.paddingTop, s.paddingLeft, s.paddingBottom, s.paddingRight].some(x => parseFloat(x) < 4)) return;
			}
			const distance = gap > 0 && !ahead ? gap + view.height * AHEAD : gap;
			// A code piece is a block when painted on its own; its full line, not just
			// what fits the phone, counts. Inline bounds are a couple of pixels shorter.
			const size = Math.ceil(width) * Math.ceil(rect.height + (owner === element ? 0 : 3));
			wanted.push({ owner, element, distance, size });
		};
		for (const row of this.#awake) {
			if (!this.#slots.get(row)?.paints) continue;
			const rect = row.getBoundingClientRect();
			if (rect.height <= limit) consider(row, row, rect);
			else if (rect.top < view.bottom + AHEAD * view.height && rect.bottom > view.top - AHEAD * view.height) {
				// Code longer than a layer already has a span per 16 lines; paint those.
				for (const piece of row.querySelectorAll<HTMLElement>("[data-code-piece]")) {
					consider(row, piece, piece.getBoundingClientRect(), piece.parentElement!.getBoundingClientRect().width);
				}
			}
		}
		wanted.sort((a,b) => a.distance - b.distance);
		let used = 0;
		const keep = new Set<HTMLElement>();
		for (const { owner, element, size } of wanted) {
			if (used + size > max) continue;
			used += size;
			keep.add(element);
			if (this.#layers.has(element)) continue;
			this.#layers.set(element, owner);
			element.dataset.rowLayer = "";
			element.style.willChange = "transform";
			if (element !== owner) element.style.display = "block";
			else if (!this.#touch) element.style.overflow = "clip";
		}
		for (const element of this.#layers.keys()) if (!keep.has(element)) this.#undo(element);
	}

	#wake(resize: boolean) {
		this.#frame = 0;
		const root = this.#root;
		if (this.#asleep === 0 || root === undefined || !root.clientHeight) return;
		const rows = root.firstElementChild!.children;
		const view = root.getBoundingClientRect();
		const throwing = this.#travel > 350 && performance.now() - this.#lastMove < 150;
		const margin = resize ? Number.POSITIVE_INFINITY : view.height * (throwing ? AHEAD : REACH);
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
					this.#frame = requestAnimationFrame(this.#fill);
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
		changed: () => !node.isConnected && row?.isConnected && row.dataset.rowKey !== undefined,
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
