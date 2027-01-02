// Bench experiment: retire far row contents at rest, leaving the measured wrapper and its searchable text.
// No estimates, layers, scroll writes or content-visibility changes. Selection and focus keep the real row.

import { flushSync } from "react-dom";

export type Spare = { readonly row: object; readonly height: number; readonly text: string };

type Slot = { readonly row: object; readonly draw: (spare: Spare | undefined) => void };

const REACH = 4;
const BATCH = 8;
const RETIRE = 12;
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
		let width = root.clientWidth;
		const resize = new ResizeObserver(() => {
			if (!root.clientHeight) return;
			const current = root.clientWidth;
			if (width !== current) {
				width = current;
				this.#later();
				if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
				this.#wake(true);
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

	readonly #rest = () => {
		this.#timer = undefined;
		this.#release("rest");
	};

	#release(phase: "rest" | "throw") {
		const root = this.#root;
		if (root === undefined || !root.clientHeight) return;
		if (phase === "rest" && this.#held?.()) return this.#later();
		if (phase === "throw" && root.scrollHeight - root.clientHeight - root.scrollTop < root.clientHeight) return;
		const box = root.firstElementChild!;
		const view = root.getBoundingClientRect();
		const margin = view.height * (REACH + (phase === "throw" ? 1 : 0.5));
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
			retire.push({ slot, element, spare: { row: slot.row, height: rect.height * scale, text: element.textContent } });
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
		this.#wake(false);
		if (this.#awake.size > 30) this.#release("throw");
	};

	#wake(resize: boolean) {
		this.#frame = 0;
		const root = this.#root;
		if (this.#asleep === 0 || root === undefined || !root.clientHeight) return;
		const rows = root.firstElementChild!.children;
		const view = root.getBoundingClientRect();
		const margin = resize ? Number.POSITIVE_INFINITY : view.height * REACH;
		let lo = 0;
		let hi = rows.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (rows[mid]!.getBoundingClientRect().bottom < view.top - margin) lo = mid + 1;
			else hi = mid;
		}
		const near: { element: HTMLElement; gap: number }[] = [];
		for (let i = lo; i < rows.length; i++) {
			const element = rows[i] as HTMLElement;
			const rect = element.getBoundingClientRect();
			if (rect.top > view.bottom + margin) break;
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
				if (!resize && i >= BATCH && gap > view.height) {
					this.#frame = requestAnimationFrame(this.#fill);
					break;
				}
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
