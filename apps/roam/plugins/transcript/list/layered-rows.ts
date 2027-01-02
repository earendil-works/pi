// WebKit paints short groups whole, but a flick can run past the tiles it paints of a long layer.
// Let a group that grows too tall give its rows their own layers, keeping the same parents and order.
// Far from the reader, keep just a settled row's measured box and searchable text. Restore its contents
// before it shows. No estimates or scroll writes. Selection, focus and open controls keep the real row.

import { flushSync } from "react-dom";
import { rowElements } from "./keep-row.ts";
import { watchRowPopups } from "./row-popups.ts";

export type Spare = { readonly row: object; readonly height: number; readonly text: string };

type Slot = { readonly row: object; readonly draw: (spare: Spare | undefined) => void };

// Distances in viewports. On a flick, a frame can move two views: wake those rows
// together, then draw the ones further ahead in batches.
const STOCK = 10;
const REACH = 4;
const AHEAD = 5.25;
const BATCH = 8;
const RETIRE = 12;
const WAIT = 240;

/** A WebKit list's measured rows and their paint groups. */
export class LayeredRows {
	readonly #slots = new WeakMap<HTMLElement, Slot>();
	readonly #awake = new Set<HTMLElement>();
	// Only the list owns a measured frame. Keep it through the whole swap and until
	// rest; a remounted chip may change its height even after the commit.
	readonly #woken = new Set<HTMLElement>();
	#asleep = 0;
	#selecting = false;
	// A sheet is always a layer. If it gets too tall to paint in one go,
	// give its rows their own layers instead, without reparenting them.
	readonly #pending = new Map<Element, boolean>();
	readonly #size = new ResizeObserver((entries) => {
		const selection = selected();
		// 2048 on the Mac; 1280 on iPhone, 1024 when short of memory.
		const limit = this.#touch ? 980 : 1980;
		for (const { target, contentRect } of entries) {
			const split = target.childElementCount > 1 && contentRect.height > limit;
			if (selection?.intersectsNode(target)) this.#pending.set(target, split);
			else {
				this.#pending.delete(target);
				target.toggleAttribute("data-split", split);
			}
		}
	});

	readonly sheet = (element: HTMLDivElement) => {
		this.#size.observe(element);
		return () => {
			this.#pending.delete(element);
			this.#size.unobserve(element);
		};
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
		const stopPopups = watchRowPopups(root);
		let width = root.clientWidth;
		const resize = new ResizeObserver(() => {
			if (!root.clientHeight) return;
			const current = root.clientWidth;
			if (width !== current) {
				width = current;
				this.#later();
				if (this.#frame !== 0) cancelAnimationFrame(this.#frame);
				this.#wake("resize");
				for (const element of this.#woken) this.#unframe(element);
			} else this.#check();
		});
		resize.observe(root);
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
			clearTimeout(this.#timer);
			cancelAnimationFrame(this.#frame);
			this.#frame = 0;
			this.#timer = undefined;
			this.#root = undefined;
			this.#held = undefined;
		};
	}

	// Native Tab can enter the list from outside, or jump over screens of prose
	// to a button in a code block. It needs the controls in document order.
	readonly #key = (event: KeyboardEvent) => {
		// After the composer or terminal has had a chance to take Tab for itself.
		if (!event.defaultPrevented && event.key === "Tab" && this.#asleep) {
			this.#later();
			cancelAnimationFrame(this.#frame);
			this.#wake("tab");
		}
	};

	readonly #selection = () => {
		const selection = selected();
		for (const [sheet, split] of this.#pending) {
			if (selection?.intersectsNode(sheet)) continue;
			this.#pending.delete(sheet);
			sheet.toggleAttribute("data-split", split);
		}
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
		// Rebuilding a row costs its style and layout again. Keep the whole
		// throw until it ends, then leave ten views ready in both directions.
		this.#release();
		this.#wake("rest");
		for (const element of this.#woken) this.#unframe(element);
	};

	#release() {
		const root = this.#root;
		if (root === undefined || !root.clientHeight) return;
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
		const margin = view.height * (STOCK + 0.5);
		const selection = selected();
		const retire: { slot: Slot; element: HTMLElement; spare: Spare }[] = [];
		for (const element of this.#awake) {
			if (!element.isConnected) continue;
			if (element === first || element === last || element === previous || element === third) continue;
			if (element.contains(document.activeElement) || selection?.intersectsNode(element)) continue;
			const rect = element.getBoundingClientRect();
			if (rect.height === 0 || (rect.bottom >= view.top - margin && rect.top <= view.bottom + margin)) continue;
			if (
				element.querySelector(
					'input, textarea, video, audio, [contenteditable], [aria-expanded="true"], details[open]',
				)
			)
				continue;
			// A code block or table scrolled sideways must keep that position.
			if ([...element.querySelectorAll("[data-fade]")].some((box) => box.scrollLeft !== 0)) continue;
			const slot = this.#slots.get(element)!;
			retire.push({
				slot,
				element,
				spare: { row: slot.row, height: rect.height, text: element.textContent },
			});
			if (retire.length >= RETIRE) break;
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
		this.#wake("scroll");
	};

	#wake(reason: "resize" | "scroll" | "rest" | "selection" | "tab") {
		const all = reason !== "scroll" && reason !== "rest";
		if (reason !== "selection" && reason !== "rest") this.#frame = 0;
		const root = this.#root;
		if (this.#asleep === 0 || root === undefined || !root.clientHeight) return;
		const rows = rowElements(root.firstElementChild!);
		const view = root.getBoundingClientRect();
		const throwing = reason === "scroll" && this.#travel > 350 && performance.now() - this.#lastMove < 150;
		const margin = view.height * (reason === "rest" ? STOCK : throwing ? AHEAD : REACH);
		const behind = throwing ? view.height * 1.5 : margin;
		let lo = 0;
		let hi = rows.length;
		while (!all && lo < hi) {
			const mid = (lo + hi) >> 1;
			if (rows[mid]!.getBoundingClientRect().bottom < view.top - (this.#way > 0 ? behind : margin)) lo = mid + 1;
			else hi = mid;
		}
		const range = reason === "selection" ? selected() : undefined;
		const near: { element: HTMLElement; gap: number }[] = [];
		for (let i = lo; i < rows.length; i++) {
			const element = rows[i]!;
			if (all) {
				if (element.hasAttribute("data-spare") && (!range || range.intersectsNode(element)))
					near.push({ element, gap: 0 });
				continue;
			}
			const rect = element.getBoundingClientRect();
			if (rect.top > view.bottom + (this.#way < 0 ? behind : margin)) break;
			if (element.hasAttribute("data-spare"))
				near.push({ element, gap: Math.max(view.top - rect.bottom, rect.top - view.bottom) });
		}
		if (!near.length) return;
		if (!all) near.sort((a, b) => a.gap - b.gap);
		const selection = document.getSelection();
		const anchor = endpoint(selection?.anchorNode, selection?.anchorOffset);
		const focus = endpoint(selection?.focusNode, selection?.focusOffset);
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
