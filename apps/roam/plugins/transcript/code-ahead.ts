// Colors an answer's code before the reader gets to it: code that shows is always colored, also in a hard flick, and code
// far away is plain text, without an element for every word.
//
// The colors are known long before they are needed: once a code block is drawn, far above the reader, its words are found
// in the background and kept as ready HTML. Coming within `VIEWS` views of what shows, a piece takes its HTML; further
// behind it is plain again. Both change no size. What is nearest goes first, a few ms of each frame; what the next frames
// can show doesn't wait for its turn.

import { reportError } from "@earendil-works/pi-roam/v1";
import type { CodeColors, CodeTokenizer } from "@earendil-works/pi-roam/v1/web";
import styles from "./answer-code.module.css";

/** Lines colored as one: the unit of the work, and of the text React draws. */
export const PIECE_LINES = 32;

/** How many views ahead of what shows the code is colored, up and down. */
const VIEWS = 4;

/** How much of a frame coloring and uncoloring what can wait takes, in ms. */
const FRAME_MS = 4;

/** How much of a frame finding colors in the background takes, in ms. */
const TASK_MS = 6;

/** How much code stays known once no row draws it, in characters. */
const KEPT = 2_000_000;

/** How far the scroll gets before a piece that waits has its turn, in ms: it may go on that long without the page. */
const LATE_MS = 150;

/**
 * Colors the code React drew plain in `element` (Elanor's `CodeSnippet`), `pieces` in an element each, as the reader
 * comes near, until the answer is called.
 */
export function colorAhead(
	element: HTMLElement,
	pieces: readonly string[],
	language: string,
	tokenizer: CodeTokenizer,
): () => void {
	const scroller = element.closest<HTMLElement>("[data-transcript-scroller]");
	// Outside a transcript (an answer in a tab of its own): against the page.
	const root = scroller ?? document.documentElement;
	let ahead = AHEADS.get(root);
	if (ahead === undefined) {
		ahead = new CodeAhead(scroller, tokenizer);
		AHEADS.set(root, ahead);
	}
	return ahead.add(element, pieces, language);
}

/** Colors all code drawn in `element` now: it is about to show. Only for a list with `data-rows="near"`. */
export function colorNow(element: HTMLElement): void {
	const scroller = element.closest<HTMLElement>("[data-transcript-scroller]");
	if (scroller !== null) AHEADS.get(scroller)?.finish(element);
}

/** How many px of code show without the colors they have in `scroller`, for a test or a measurement. */
export function plainInView(scroller: HTMLElement): number {
	return AHEADS.get(scroller)?.plainInView() ?? 0;
}

const AHEADS = new WeakMap<Element, CodeAhead>();

/** What is known of a code's colors: the HTML of its first pieces, and where the grammar stood after them. */
type Known = {
	readonly language: string;
	readonly pieces: readonly string[];
	readonly html: string[];
	state: unknown;
	/** No more colors will come: the language has none, or it failed. */
	failed: boolean;
};

type Block = {
	readonly pieces: readonly HTMLElement[];
	readonly known: Known;
	/** The pieces that have their colors in the page. */
	readonly colored: Set<number>;
	/** Whether the observer saw it near; nothing said yet as it comes. */
	near: boolean | undefined;
};

type View = { readonly top: number; readonly height: number };

/** The code blocks in one scroller (`undefined`, the page). */
class CodeAhead {
	readonly #scroller: HTMLElement | null;
	/** The list has only rows near the reader in the page (`data-rows="near"`): their code is colored whole and stays so. */
	readonly #whole: boolean;
	readonly #tokenizer: CodeTokenizer;
	readonly #blocks = new Map<Element, Block>();
	/** The blocks that may have a piece to color or to make plain again. */
	readonly #active = new Set<Block>();
	/** The codes whose colors aren't all found yet, the newest drawn last. */
	readonly #unknown = new Set<Known>();
	/** The colors found, by language and code: a row drawn again has them at once. */
	readonly #kept = new Map<string, Known>();
	#size = 0;
	readonly #loading = new Set<string>();
	readonly #edge: IntersectionObserver;
	#top = 0;
	#at = 0;
	/** Where the list stood as the observer last had its say. */
	#seen = 0;
	/** Px per ms, of the last scroll event. */
	#speed = 0;
	/** Something moved or came since the last look. */
	#stale = false;
	#awake = false;

	constructor(scroller: HTMLElement | null, tokenizer: CodeTokenizer) {
		this.#scroller = scroller;
		this.#whole = scroller?.dataset.rows === "near";
		this.#tokenizer = tokenizer;
		this.#edge = new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries) {
					const block = this.#blocks.get(target);
					if (block === undefined) continue;
					block.near = isIntersecting;
					this.#active.add(block);
				}
				if (this.#scroller !== null) this.#seen = this.#scroller.scrollTop;
				this.#look();
			},
			{ root: scroller, rootMargin: `${(VIEWS + 1) * 100}% 0px` },
		);
	}

	add(element: HTMLElement, pieces: readonly string[], language: string): () => void {
		if (this.#whole) return this.#addWhole(element, pieces, language);
		if (this.#blocks.size === 0) {
			const target = this.#scroller ?? document;
			target.addEventListener("scroll", this.#scrolled, { capture: true, passive: true });
			document.addEventListener("selectionchange", this.#moved);
		}
		const drawn = [...element.querySelectorAll<HTMLElement>("[data-code-piece]")];
		const block: Block = {
			pieces: drawn,
			known: this.#knownOf(pieces, language),
			// React leaves the pieces whose text didn't change as they are.
			colored: new Set([...drawn.keys()].filter((index) => drawn[index]!.childElementCount > 0)),
			near: undefined,
		};
		this.#blocks.set(element, block);
		this.#active.add(block);
		this.#edge.observe(element);
		// Once all of this commit is drawn and placed, still before the frame paints.
		if (!this.#stale) queueMicrotask(() => this.#look());
		this.#stale = true;
		return () => {
			this.#edge.unobserve(element);
			this.#blocks.delete(element);
			this.#active.delete(block);
			if (this.#blocks.size > 0) return;
			const target = this.#scroller ?? document;
			target.removeEventListener("scroll", this.#scrolled, { capture: true });
			document.removeEventListener("selectionchange", this.#moved);
		};
	}

	#addWhole(element: HTMLElement, pieces: readonly string[], language: string): () => void {
		const drawn = [...element.querySelectorAll<HTMLElement>("[data-code-piece]")];
		const block: Block = {
			pieces: drawn,
			known: this.#knownOf(pieces, language),
			colored: new Set([...drawn.keys()].filter((index) => drawn[index]!.childElementCount > 0)),
			near: true,
		};
		this.#blocks.set(element, block);
		this.#active.add(block);
		this.#fill(block);
		if (this.#active.has(block)) this.#wake();
		return () => {
			this.#blocks.delete(element);
			this.#active.delete(block);
		};
	}

	/** Puts in the colors known of `block`; it is done with once it has them all. */
	#fill(block: Block): void {
		const { pieces, known, colored } = block;
		for (let index = 0; index < known.html.length; index++) {
			if (colored.has(index)) continue;
			pieces[index]!.innerHTML = known.html[index]!;
			colored.add(index);
		}
		if (known.failed || colored.size === pieces.length) this.#active.delete(block);
	}

	/** Colors the code in `row`, whatever it takes: it shows in this frame or one of the next. */
	finish(row: HTMLElement): void {
		for (const block of [...this.#active]) {
			if (!row.contains(block.pieces[0]!)) continue;
			while (this.#findNext(block.known));
			this.#fill(block);
		}
	}

	plainInView(): number {
		const view = this.#view();
		let px = 0;
		for (const { pieces, colored, known } of this.#blocks.values())
			for (const [index, piece] of pieces.entries()) {
				if (colored.has(index) || known.html[index]?.includes("<") === false) continue;
				const { top, bottom } = piece.getBoundingClientRect();
				px += Math.max(0, Math.min(bottom, view.top + view.height) - Math.max(top, view.top));
			}
		return px;
	}

	#knownOf(pieces: readonly string[], language: string): Known {
		const code = pieces.join("");
		const key = `${language}\n${code}`;
		const before = this.#kept.get(key);
		const known: Known = before ?? { language, pieces, html: [], state: undefined, failed: false };
		this.#kept.delete(key);
		this.#kept.set(key, known);
		if (before !== undefined) return known;
		this.#unknown.add(known);
		this.#size += key.length;
		for (const oldest of this.#kept.keys()) {
			if (this.#size <= KEPT || oldest === key) break;
			this.#kept.delete(oldest);
			this.#size -= oldest.length;
		}
		return known;
	}

	readonly #scrolled = (event: Event): void => {
		if (this.#scroller !== null) {
			// A code block's own, sideways.
			if (event.target !== this.#scroller) return;
			const now = performance.now();
			const top = this.#scroller.scrollTop;
			this.#speed = Math.abs(top - this.#top) / Math.max(now - this.#at, 1);
			this.#top = top;
			this.#at = now;
			// A long frame or a jump (to the end, Back) gets past all that was near before the observer says so.
			if (Math.abs(top - this.#seen) > (VIEWS - 1) * this.#scroller.clientHeight) {
				this.#seen = top;
				for (const block of this.#blocks.values()) {
					block.near = undefined;
					this.#active.add(block);
				}
			}
		}
		if (this.#active.size === 0) return;
		// This frame paints after this: what it can show is colored now, the rest once it is out.
		this.#look("soon");
		this.#stale = true;
		this.#wake();
	};

	readonly #moved = (): void => {
		if (this.#active.size === 0) return;
		this.#stale = true;
		this.#wake();
	};

	/** Works on right after the next frame: the page is laid out then, so looking costs next to nothing. */
	#wake(): void {
		if (this.#awake) return;
		this.#awake = true;
		requestAnimationFrame(() => {
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = () => {
				port1.close();
				this.#awake = false;
				if (this.#stale && !this.#whole) this.#look();
				this.#find();
				if (!this.#whole) return;
				this.#stale = false;
				for (const block of [...this.#active]) this.#fill(block);
			};
			port2.postMessage(undefined);
		});
	}

	#view(): View {
		return this.#scroller?.getBoundingClientRect() ?? { top: 0, height: innerHeight };
	}

	/**
	 * Colors what is near and makes plain what is far, the nearest first, and comes back for the rest; with `"soon"` only
	 * colors what this frame and the next few can show.
	 */
	#look(what: "all" | "soon" = "all"): void {
		const view = this.#view();
		// Hidden (another tab shows): as it was, for the moment it shows again.
		if (view.height === 0) return;
		this.#stale = false;
		const before = performance.now();
		const near: { readonly block: Block; readonly index: number; readonly far: number }[] = [];
		const behind: { readonly block: Block; readonly index: number }[] = [];
		for (const block of this.#active) {
			if (block.near === false) {
				for (const index of block.colored) behind.push({ block, index });
				if (block.colored.size === 0) this.#active.delete(block);
				continue;
			}
			const { top, height } = block.pieces[0]!.parentElement!.getBoundingClientRect();
			const lines = height / linesOf(block.known);
			for (const index of block.pieces.keys()) {
				const from = top + index * PIECE_LINES * lines;
				const to = Math.min(from + PIECE_LINES * lines, top + height);
				const far = Math.max(view.top - to, from - view.top - view.height, 0);
				if (far <= VIEWS * view.height) {
					if (!block.colored.has(index)) near.push({ block, index, far });
				} else if (far > (VIEWS + 1) * view.height && block.colored.has(index)) behind.push({ block, index });
			}
		}
		near.sort((a, b) => a.far - b.far);
		const selection = document.getSelection();
		const ends = selection === null || selection.isCollapsed ? [] : [selection.anchorNode, selection.focusNode];
		// Written anew, the text a selection ends in would go, and the selection with it.
		const held = ({ pieces }: Block, index: number) => ends.some((node) => pieces[index]!.contains(node));
		const reach = view.height + this.#speed * LATE_MS;
		const late = () => performance.now() - before > FRAME_MS;
		for (const { block, index, far } of near) {
			const soon = far <= reach;
			if (!soon && what === "soon") break;
			if (!soon && late()) {
				this.#stale = true;
				break;
			}
			const { known } = block;
			while (known.html.length <= index && (soon || !late()) && this.#findNext(known));
			const html = known.html[index];
			if (html === undefined) {
				if (!known.failed && !this.#loading.has(known.language)) this.#stale = true;
				continue;
			}
			if (held(block, index)) continue;
			block.pieces[index]!.innerHTML = html;
			block.colored.add(index);
		}
		if (what === "soon") return;
		// At least one a frame, or a long flick would leave its colors behind.
		for (const [count, { block, index }] of behind.entries()) {
			if (count > 0 && late()) {
				this.#stale = true;
				break;
			}
			if (held(block, index)) continue;
			block.pieces[index]!.textContent = block.known.pieces[index]!;
			block.colored.delete(index);
		}
		if (this.#stale || this.#unknown.size > 0) this.#wake();
	}

	/** Finds colors in the background, for a part of this frame. */
	#find(): void {
		const before = performance.now();
		for (const known of [...this.#unknown].reverse()) {
			while (known.html.length < known.pieces.length) {
				if (performance.now() - before > TASK_MS) {
					this.#wake();
					return;
				}
				if (!this.#findNext(known)) break;
			}
		}
	}

	/** Finds the colors of `known`'s next piece; not while its grammar loads, nor for a language that has none. */
	#findNext(known: Known): boolean {
		const { language, pieces, html } = known;
		const grammar = this.#tokenizer.grammar(language);
		if (known.failed || html.length === pieces.length) return false;
		if (grammar.kind !== "ready") {
			if (grammar.kind === "loading") this.#load(language);
			else this.#giveUp(known);
			return false;
		}
		const text = pieces[html.length]!;
		try {
			// Shiki splits lines at a carriage return too: without it there, and back in the text after.
			const lines = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
			const result = grammar.tokenize(lines.map(withoutReturn).join("\n"), known.state);
			if (result.kind === "replaced") {
				// By loading a language it embeds: what is colored stays until its turn comes again.
				html.length = 0;
				known.state = undefined;
				return true;
			}
			html.push(htmlOf(result.lines, lines, text.endsWith("\n")));
			known.state = result.state;
		} catch (error) {
			reportError("transcript: code could not be colored", error);
			this.#giveUp(known);
			return false;
		}
		if (html.length === pieces.length) this.#unknown.delete(known);
		return true;
	}

	/** Leaves the rest of `known` plain: a language without colors, or one that failed. */
	#giveUp(known: Known): void {
		known.failed = true;
		this.#unknown.delete(known);
	}

	#load(language: string): void {
		if (this.#loading.has(language)) return;
		this.#loading.add(language);
		this.#tokenizer.load(language).then(
			() => {
				this.#loading.delete(language);
				this.#stale = true;
				this.#wake();
			},
			(error: unknown) => {
				reportError("transcript: the code colors could not load", error);
				// The next code in it asks again.
				this.#loading.delete(language);
				for (const known of this.#unknown) if (known.language === language) this.#giveUp(known);
			},
		);
	}
}

/** How many lines a code has: all its pieces are full but the last. */
function linesOf({ pieces }: Known): number {
	return (pieces.length - 1) * PIECE_LINES + pieces.at(-1)!.split("\n").length;
}

function withoutReturn(line: string): string {
	return line.endsWith("\r") ? line.slice(0, -1) : line;
}

/** The theme's colors, as the tokens it writes them in. */
const CLASSES = new Map(
	(["comment", "punctuation", "keyword", "function", "variable", "string", "number", "type"] as const).map((kind) => [
		`var(--semantic-color-text-code-${kind})`,
		styles[kind],
	]),
);

/** The color of code that is no token: the block's own, so it needs no element. */
const OWN = "var(--semantic-color-text-code)";

/**
 * `colors` of the lines `lines` as HTML with few elements: words of one color in a row are one, blanks go with the word
 * before them. `broken`: a line break follows the last line.
 */
function htmlOf(colors: CodeColors["lines"], lines: readonly string[], broken: boolean): string {
	let html = "";
	let run = "";
	let color: string | undefined;
	const flush = () => {
		const text = run.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
		const kind = color === undefined ? undefined : CLASSES.get(color);
		if (color === undefined) html += text;
		else if (kind !== undefined) html += `<span class="${kind}">${text}</span>`;
		else html += `<span style="color:${color.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">${text}</span>`;
		run = "";
	};
	const add = (text: string, next: string | undefined) => {
		if (next !== color && text.trim() !== "") {
			flush();
			color = next;
		}
		run += text;
	};
	for (const [index, line] of colors.entries()) {
		for (const token of line) add(token.content, token.color === OWN ? undefined : token.color);
		add((lines[index]!.endsWith("\r") ? "\r" : "") + (broken || index < colors.length - 1 ? "\n" : ""), undefined);
	}
	flush();
	return html;
}
