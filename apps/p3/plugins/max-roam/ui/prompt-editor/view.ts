// A prompt's value as the content of its editable element, and back. The DOM is only a projection of the value: it is
// patched to match after each edit, and read back after the browser's own typing.
//
// The shape is what the browsers need to place a caret around a chip: text nodes, and for each chip a host
// `span[contenteditable=false]` with a zero-width space on both sides (without them a caret cannot stand between two
// chips, or after a last one), and a `<br>` at the end when the text is empty or ends in a line break or a chip (else
// the last line has no height). Offsets skip the zero-width spaces; a host is one offset.
import { isChip, type PromptChip, type PromptSegment, type PromptValue, type TextRange } from "./model.ts";

const ANCHOR = "\u200b";
const HOST = "data-chip-id";
const SENTINEL = "data-sentinel";

/** A rectangle, as a caret's or an element's. */
export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

type Layout<T extends PromptChip> = (string | T | typeof END)[];
const END = Symbol("end");

/** What the value renders as, child by child. */
function layout<T extends PromptChip>(value: PromptValue<T>): Layout<T> {
	const nodes: Layout<T> = [];
	const appendText = (text: string) => {
		const last = nodes.at(-1);
		if (typeof last === "string") nodes[nodes.length - 1] = last + text;
		else nodes.push(text);
	};
	for (const segment of value) {
		if (isChip(segment)) {
			appendText(ANCHOR);
			nodes.push(segment, ANCHOR);
		} else appendText(segment);
	}
	const last = value.at(-1);
	if (last === undefined || isChip(last) || last.endsWith("\n")) nodes.push(END);
	return nodes;
}

const realLength = (text: string): number => text.replaceAll(ANCHOR, "").length;

/** A chip's host: the element the chip is drawn in (`content`), and the words a screen reader hears after it. */
type Host<T extends PromptChip> = { readonly host: HTMLElement; readonly content: HTMLElement; chip: T };

export class PromptView<T extends PromptChip> {
	readonly #element: HTMLElement;
	readonly #describe: (chip: T) => string;
	readonly #onHosts: () => void;
	readonly #hosts = new Map<string, Host<T>>();

	/** `describe`: what a chip is, read after its label. `onHosts`: hosts came or went (the chips are drawn into them). */
	constructor(element: HTMLElement, describe: (chip: T) => string, onHosts: () => void) {
		this.#element = element;
		this.#describe = describe;
		this.#onHosts = onHosts;
	}

	/** The hosts of the chips shown now, each with its chip. */
	hosts(): readonly Host<T>[] {
		return [...this.#hosts.values()];
	}

	#hostFor(chip: T): HTMLElement {
		let entry = this.#hosts.get(chip.id);
		if (!entry) {
			const host = document.createElement("span");
			host.setAttribute(HOST, chip.id);
			host.contentEditable = "false";
			host.spellcheck = false;
			const content = document.createElement("span");
			const description = document.createElement("span");
			description.dataset.description = "";
			host.append(content, description);
			entry = { host, content, chip };
			this.#hosts.set(chip.id, entry);
		}
		entry.chip = chip;
		const description = entry.host.lastElementChild;
		const words = ` ${this.#describe(chip)}`;
		if (description && description.textContent !== words) description.textContent = words;
		return entry.host;
	}

	/** Patches the element to show `value`, keeping the text nodes and hosts it can: the caret and spelling marks stay. */
	render(value: PromptValue<T>): void {
		const element = this.#element;
		const used = new Set<string>();
		let cursor = element.firstChild;
		for (const item of layout(value)) {
			if (item === END) {
				// The break a browser left at the end when it deleted text is taken as it is: WebKit stops taking line
				// breaks in an element whose break was replaced.
				if (cursor instanceof HTMLElement && (cursor.hasAttribute(SENTINEL) || this.#heightOnly(cursor))) {
					cursor.setAttribute(SENTINEL, "");
					cursor = cursor.nextSibling;
				} else element.insertBefore(document.createElement("br"), cursor).setAttribute(SENTINEL, "");
			} else if (typeof item === "string") {
				if (cursor instanceof Text) {
					if (cursor.data !== item) cursor.data = item;
					cursor = cursor.nextSibling;
				} else element.insertBefore(document.createTextNode(item), cursor);
			} else {
				const host = this.#hostFor(item);
				used.add(item.id);
				if (cursor === host) cursor = cursor.nextSibling;
				else element.insertBefore(host, cursor);
			}
		}
		while (cursor) {
			const next: ChildNode | null = cursor.nextSibling;
			cursor.remove();
			cursor = next;
		}
		let changed = false;
		for (const [id, entry] of this.#hosts) {
			if (used.has(id)) continue;
			entry.host.remove();
			this.#hosts.delete(id);
			changed = true;
		}
		if (changed || used.size !== this.#shown) {
			this.#shown = used.size;
			this.#onHosts();
		}
	}

	#shown = 0;

	/**
	 * The value the element holds now: its text without the anchors, and a chip for each host still in it. Anything
	 * else the browser made (a `<div>` or `<p>` around a line, a `<br>`) is read as its text, a new line before it;
	 * a `<br>` at the very end only gives the last line its height.
	 */
	read(): PromptSegment<T>[] {
		const value: PromptSegment<T>[] = [];
		const walk = (parent: Node, nested: boolean) => {
			parent.childNodes.forEach((node, index) => {
				if (node instanceof Text) value.push(node.data.replaceAll(ANCHOR, ""));
				else if (node instanceof HTMLElement) {
					const id = node.getAttribute(HOST);
					if (id !== null) {
						const entry = this.#hosts.get(id);
						if (entry && entry.host === node) value.push(entry.chip);
					} else if (this.#heightOnly(node)) {
						// Only there to give the last line its height: the sentinel, or the break a browser leaves at the end
						// when it deleted text (a line break in the text is a "\n" in a text node).
					} else if (node.localName === "br") value.push("\n");
					else {
						const block = node.localName === "div" || node.localName === "p";
						if (block && (index > 0 || nested)) value.push("\n");
						walk(node, nested || block);
					}
				}
			});
		};
		walk(this.#element, false);
		return value;
	}

	/** The host `node` is in, if any. */
	#hostOf(node: Node | null): HTMLElement | null {
		const element = node instanceof Element ? node : (node?.parentElement ?? null);
		const host = element?.closest<HTMLElement>(`[${HOST}]`) ?? null;
		return host && this.#element.contains(host) ? host : null;
	}

	/** Whether `node` is inside a chip's host. */
	inHost(node: Node | null): boolean {
		return this.#hostOf(node) !== null;
	}

	/** Whether `node` only gives the last line its height: the sentinel, or a `<br>` the browser left at the end. */
	#heightOnly(node: HTMLElement): boolean {
		return (
			node.hasAttribute(SENTINEL) ||
			(node.localName === "br" && node.parentNode === this.#element && node.nextSibling === null)
		);
	}

	#lengthOf(node: Node): number {
		if (node instanceof Text) return realLength(node.data);
		if (!(node instanceof HTMLElement)) return 0;
		if (node.hasAttribute(HOST)) return 1;
		if (this.#heightOnly(node)) return 0;
		if (node.localName === "br") return 1;
		let total = 0;
		for (const child of node.childNodes) total += this.#lengthOf(child);
		return total;
	}

	/** Where `node` starts: the length of everything before it. */
	#startOf(node: Node): number {
		let total = 0;
		for (let current: Node | null = node; current && current !== this.#element; current = current.parentNode)
			for (let sibling = current.previousSibling; sibling; sibling = sibling.previousSibling)
				total += this.#lengthOf(sibling);
		return total;
	}

	/** A point of the DOM as an offset. Inside a host: the chip's start, or its end with `after`. */
	offsetAt(node: Node, offset: number, after = false): number {
		const host = this.#hostOf(node);
		if (host) return this.#startOf(host) + (after || (host === node && offset > 0) ? 1 : 0);
		if (node instanceof Text) return this.#startOf(node) + realLength(node.data.slice(0, offset));
		let total = node === this.#element ? 0 : this.#startOf(node);
		for (let index = 0; index < offset && index < node.childNodes.length; index += 1) {
			const child = node.childNodes[index];
			if (child) total += this.#lengthOf(child);
		}
		return total;
	}

	/** An offset as a point of the DOM: in a text node, after the anchor that follows a host. */
	#pointAt(offset: number): [Node, number] {
		let remaining = offset;
		for (const child of this.#element.childNodes) {
			if (child instanceof Text) {
				const length = realLength(child.data);
				if (remaining <= length) {
					let index = child.data.startsWith(ANCHOR) && child.data.length > 1 ? 1 : 0;
					for (let counted = 0; counted < remaining; index += 1) if (child.data[index] !== ANCHOR) counted += 1;
					return [child, index];
				}
				remaining -= length;
			} else remaining -= this.#lengthOf(child);
		}
		const last = this.#element.lastChild;
		const sentinel = last instanceof HTMLElement && last.hasAttribute(SENTINEL);
		return [this.#element, this.#element.childNodes.length - (sentinel ? 1 : 0)];
	}

	/** The selection in offsets, if it is in the element. */
	selection(): TextRange | null {
		const selection = document.getSelection();
		if (!selection?.rangeCount || !this.#element.contains(selection.anchorNode)) return null;
		const range = selection.getRangeAt(0);
		const start = this.offsetAt(range.startContainer, range.startOffset);
		const end = this.offsetAt(range.endContainer, range.endOffset, !range.collapsed);
		return { start: Math.min(start, end), end: Math.max(start, end) };
	}

	/** Selects `range` (a caret where it is empty), unless it is selected already. */
	select({ start, end }: TextRange): void {
		const selection = document.getSelection();
		if (!selection) return;
		const [startNode, startOffset] = this.#pointAt(start);
		const [endNode, endOffset] = start === end ? [startNode, startOffset] : this.#pointAt(end);
		const current = selection.rangeCount ? selection.getRangeAt(0) : null;
		if (
			current?.startContainer === startNode &&
			current.startOffset === startOffset &&
			current.endContainer === endNode &&
			current.endOffset === endOffset
		)
			return;
		selection.setBaseAndExtent(startNode, startOffset, endNode, endOffset);
	}

	/**
	 * The caret's rectangle at `offset`. A collapsed range measures in a text node with text; on an empty line or next
	 * to a host it measures nothing, and the character or host before it stands in, else the element's first line.
	 */
	rectAt(offset: number): Rect | null {
		if (!this.#element.isConnected) return null;
		const [node, index] = this.#pointAt(offset);
		const range = document.createRange();
		range.setStart(node, index);
		range.collapse(true);
		const rect = range.getBoundingClientRect();
		if (rect.height) return { x: rect.x, y: rect.y, width: 0, height: rect.height };
		if (node instanceof Text && index > 0) {
			range.setStart(node, index - 1);
			range.setEnd(node, index);
			const before = range.getBoundingClientRect();
			if (before.height) return { x: before.right, y: before.y, width: 0, height: before.height };
		}
		const previous = node instanceof Text ? node.previousSibling : node.childNodes[index - 1];
		if (previous instanceof HTMLElement && previous.hasAttribute(HOST)) {
			const box = previous.getBoundingClientRect();
			return { x: box.right, y: box.y, width: 0, height: box.height };
		}
		const box = this.#element.getBoundingClientRect();
		const style = getComputedStyle(this.#element);
		return {
			x: box.x + Number.parseFloat(style.paddingInlineStart),
			y: box.y + Number.parseFloat(style.paddingBlockStart),
			width: 0,
			height: Number.parseFloat(style.lineHeight) || box.height,
		};
	}

	/** Marks the hosts of the chips `ids` as selected (`data-selected`), and no others. */
	markSelected(ids: ReadonlySet<string>): void {
		for (const [id, { host }] of this.#hosts) host.toggleAttribute("data-selected", ids.has(id));
	}
}
