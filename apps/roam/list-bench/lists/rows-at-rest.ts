// Bench experiment: retire far row contents at rest, leaving the measured wrapper and its searchable text.
// No estimates, layers, scroll writes or content-visibility changes. Selection and focus keep the real row.

import { flushSync } from "react-dom";

export type Spare = { readonly row: object; readonly height: number; readonly text: string };

type Slot = { readonly row: object; readonly draw: (spare: Spare | undefined) => void };

const REACH = 2;
const BATCH = 6;
const WAIT = 240;

export class RowsAtRest {
	readonly #slots = new WeakMap<HTMLElement, Slot>();
	readonly #awake = new Set<HTMLElement>();
	#asleep = 0;
	#root: HTMLElement | undefined;
	#held: (() => boolean) | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#frame = 0;

	register(element: HTMLElement, slot: Slot): () => void {
		this.#slots.set(element, slot);
		this.#awake.add(element);
		this.#later();
		return () => {
			this.#slots.delete(element);
			if (!this.#awake.delete(element)) this.#asleep--;
		};
	}

	attach(root: HTMLElement, held: () => boolean): () => void {
		this.#root = root;
		this.#held = held;
		const resize = new ResizeObserver(this.#check);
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

	readonly #rest = () => {
		this.#timer = undefined;
		const root = this.#root;
		if (root === undefined || !root.clientHeight) return;
		if (this.#held?.()) return this.#later();
		const box = root.firstElementChild!;
		const view = root.getBoundingClientRect();
		const margin = view.height * (REACH + 0.5);
		const selection = selected();
		const retire: { slot: Slot; element: HTMLElement; spare: Spare }[] = [];
		const scale = root.offsetWidth / view.width;
		for (const element of this.#awake) {
			if (!element.isConnected || element.dataset.revealEntry !== undefined) continue;
			if (!element.nextElementSibling?.nextElementSibling?.nextElementSibling) continue;
			if (element === box.firstElementChild || element.contains(document.activeElement) || selection?.intersectsNode(element)) continue;
			const rect = element.getBoundingClientRect();
			if (rect.height === 0 || (rect.bottom >= view.top - margin && rect.top <= view.bottom + margin)) continue;
			if (element.querySelector('input, textarea, video, audio, [contenteditable], [aria-expanded="true"], details[open]')) continue;
			const slot = this.#slots.get(element)!;
			retire.push({ slot, element, spare: { row: slot.row, height: rect.height * scale, text: element.innerText } });
			if (retire.length >= BATCH) break;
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
				this.#awake.delete(element);
				this.#asleep++;
				slot.draw(spare);
			}
		});
		if (retire.length === BATCH) this.#timer = setTimeout(this.#rest, 32);
	};

	readonly #check = () => {
		this.#later();
		if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
		this.#fill();
	};

	readonly #fill = () => {
		this.#frame = 0;
		const root = this.#root;
		if (this.#asleep === 0 || root === undefined || !root.clientHeight) return;
		const rows = root.firstElementChild!.children;
		const view = root.getBoundingClientRect();
		const margin = view.height * REACH;
		let lo = 0;
		let hi = rows.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (rows[mid]!.getBoundingClientRect().bottom < view.top - margin) lo = mid + 1;
			else hi = mid;
		}
		const near: { element: HTMLElement; gap: number }[] = [];
		const selection = selected();
		for (let i = lo; i < rows.length; i++) {
			const element = rows[i] as HTMLElement;
			const rect = element.getBoundingClientRect();
			if (rect.top > view.bottom + margin) break;
			if (element.dataset.spare === undefined || selection?.intersectsNode(element)) continue;
			near.push({ element, gap: Math.max(view.top - rect.bottom, rect.top - view.bottom) });
		}
		if (!near.length) return;
		near.sort((a, b) => a.gap - b.gap);
		flushSync(() => {
			for (let i = 0; i < near.length; i++) {
				const { element, gap } = near[i]!;
				if (i >= BATCH && gap > 0) {
					this.#frame = requestAnimationFrame(this.#fill);
					break;
				}
				this.#awake.add(element);
				this.#asleep--;
				this.#slots.get(element)!.draw(undefined);
			}
		});
	};
}

function selected(): Range | undefined {
	const selection = document.getSelection();
	return selection && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
}
