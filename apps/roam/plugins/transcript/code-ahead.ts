// Colors an answer's code before the reader gets to it: code that shows is always colored, also in a hard flick, and code
// far away is plain text, without an element for every word.
//
// The colors are known long before they are needed: once a code block is drawn, far above the reader, its words are found
// in the background and kept as ready HTML. Coming within `VIEWS` views of what shows, a piece takes its HTML; further
// behind it is plain again. Both change no size. What is nearest goes first, a few hundred words in a frame; what the next
// frames can show doesn't wait for its turn.

import { reportError } from "@earendil-works/pi-roam/v1";
import { type CodeColors, namedContext } from "@earendil-works/pi-roam/v1/web";
import styles from "./answer-code.module.css";

/**
 * The page's Shiki (`src/api/v1/web/code-colors.ts`, which says what each does). Ours only: no plugin is promised it, and
 * it changes with the base, in both places.
 */
export const CodeTokenizerContext = namedContext<CodeTokenizer | undefined>("pi-roam.code-tokenizer", undefined);

type CodeTokenizer = {
	readonly grammar: (language: string) => Grammar;
	readonly load: (language: string) => Promise<Grammar>;
};

type Grammar = { readonly kind: "ready"; readonly tokenize: Tokenize } | { readonly kind: "loading" | "plain" };

type Tokenize = (
	code: string,
	state: unknown,
) =>
	| { readonly kind: "tokens"; readonly lines: CodeColors["lines"]; readonly state: unknown }
	| { readonly kind: "replaced" };

/**
 * Lines colored as one: the unit of the work, and of the text React draws. A piece of a longer code is a block, of which
 * a list may make a layer of its own where the code is too tall for one (Safari paints up to 1,280 px whole on a phone).
 */
export const PIECE_LINES = 32;

/**
 * How many views ahead of what shows the code is colored, up and down. Safari scrolls on without the page: a throw of
 * 30,000 px a second gets seven views further in a frame of 200 ms, over what was painted before it.
 */
const VIEWS = 10;

/** How many views away colored code is plain again: turning back in the middle of a throw finds it colored. */
const GONE_VIEWS = 13;

/**
 * How many words one frame colors or makes plain while they can wait. The browser styles and lays out each after this
 * (about 20 us in Safari), so the time it takes here says nothing.
 */
const FRAME_WORDS = 300;

/** With only near rows in the page: what is this close to the view, or the scroll gets to in this time, is colored at once. */
const NEXT_VIEWS = 0.25;
const NEXT_MS = 50;

/** How much of a frame finding colors in the background takes, in ms. */
const TASK_MS = 6;

/** How much code stays known once no row draws it, in characters. */
const KEPT = 2_000_000;

/** How far the scroll gets before a piece that waits has its turn, in ms: it may go on that long without the page. */
const LATE_MS = 200;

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

/**
 * Gives the code in `row`, drawn outside the page and about to come into it, the colors it doesn't have yet. A list that
 * keeps rows ready there calls it; most have theirs by then (`#find`).
 */
export function colorNow(row: Element): void {
	AHEADS.get(document.documentElement)?.finish(row);
}

/**
 * For a list with only the rows near the reader in the page (`data-rows="near"`), which calls it in each of its frames,
 * once the rows are where the frame shows them: colors the code that shows in this frame or the next ones, and `words`
 * words of what is further on.
 */
export function colorFrame(scroller: HTMLElement, speed: number, words: number): void {
	AHEADS.get(scroller)?.frame(speed, words);
}

/** Such a list took the row `element` out of the page: its code is plain again, so that it is cheap to bring back. */
export function plainAgain(scroller: HTMLElement, element: HTMLElement): void {
	AHEADS.get(scroller)?.plain(element);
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
	/** The list has only rows near the reader in the page (`data-rows="near"`), and says itself when to color (`colorFrame`). */
	readonly #nearOnly: boolean;
	readonly #tokenizer: CodeTokenizer;
	readonly #blocks = new Map<Element, Block>();
	/** The blocks that may have a piece to color or to make plain again. */
	readonly #active = new Set<Block>();
	/** Code drawn outside the page, where an element costs no style: colored whole, and for good. */
	readonly #apart = new Map<Element, Block>();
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
	/** Something moved since the last look, or is left to do. */
	#stale = false;
	/** Code came in this task. */
	#came = false;
	#awake = false;

	constructor(scroller: HTMLElement | null, tokenizer: CodeTokenizer) {
		this.#scroller = scroller;
		this.#nearOnly = scroller?.dataset.rows === "near";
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
			{ root: scroller, rootMargin: `${GONE_VIEWS * 100}% 0px` },
		);
	}

	add(element: HTMLElement, pieces: readonly string[], language: string): () => void {
		if (!element.isConnected) {
			const drawn = [...element.querySelectorAll<HTMLElement>("[data-code-piece]")];
			const colored = new Set([...drawn.keys()].filter((index) => drawn[index]!.childElementCount > 0));
			this.#apart.set(element, { pieces: drawn, known: this.#knownOf(pieces, language), colored, near: undefined });
			this.#wake();
			return () => this.#apart.delete(element);
		}
		if (this.#nearOnly) return this.#addNear(element, pieces, language);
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
		if (!this.#came)
			queueMicrotask(() => {
				this.#came = false;
				this.#look();
			});
		this.#came = true;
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

	/** Colors what is left of the code in `row`. */
	finish(row: Element): void {
		for (const [element, block] of this.#apart) {
			if (!row.contains(element)) continue;
			while (this.#findNext(block.known));
			this.#dress(element, block);
		}
	}

	/** Gives an apart `block` the colors found so far; done with all of them, it is forgotten. */
	#dress(element: Element, block: Block): void {
		const { pieces, colored, known } = block;
		for (const [index, html] of known.html.entries()) {
			if (colored.has(index)) continue;
			const piece = pieces[index]!;
			piece.innerHTML = html;
			if (html.includes(OTHER)) colorOthers(piece);
			colored.add(index);
		}
		if (known.failed || known.html.length === pieces.length) this.#apart.delete(element);
	}

	#addNear(element: HTMLElement, pieces: readonly string[], language: string): () => void {
		const drawn = [...element.querySelectorAll<HTMLElement>("[data-code-piece]")];
		const block: Block = {
			pieces: drawn,
			known: this.#knownOf(pieces, language),
			colored: new Set([...drawn.keys()].filter((index) => drawn[index]!.childElementCount > 0)),
			near: true,
		};
		this.#blocks.set(element, block);
		// A block being written that settles, in its place already: it may show in this frame.
		if (element.closest("[inert]") === null) this.frame(0, 0);
		this.#wake();
		return () => this.#blocks.delete(element);
	}

	/** See `colorFrame`. */
	frame(speed: number, words: number): void {
		const view = this.#view();
		if (view.height === 0) return;
		const reach = NEXT_VIEWS * view.height + Math.abs(speed) * NEXT_MS;
		const near: { readonly block: Block; readonly index: number; readonly far: number }[] = [];
		for (const [element, block] of this.#blocks) {
			if (block.colored.size === block.pieces.length || block.known.failed || !element.isConnected) continue;
			if (element.closest("[inert]") !== null) continue;
			const { top, height } = block.pieces[0]!.parentElement!.getBoundingClientRect();
			const lines = height / linesOf(block.known);
			for (const index of block.pieces.keys()) {
				if (block.colored.has(index)) continue;
				const from = top + index * PIECE_LINES * lines;
				const to = Math.min(from + PIECE_LINES * lines, top + height);
				near.push({ block, index, far: Math.max(view.top - to, from - view.top - view.height, 0) });
			}
		}
		near.sort((a, b) => a.far - b.far);
		for (const { block, index, far } of near) {
			const soon = far <= reach;
			if (!soon && words <= 0) break;
			while (soon && block.known.html.length <= index && this.#findNext(block.known));
			if (block.known.html.length > index) words -= this.#color(block, index);
		}
	}

	/** See `plainAgain`. */
	plain(row: HTMLElement): void {
		for (const [element, block] of this.#blocks) {
			if (!row.contains(element)) continue;
			for (const index of block.colored) block.pieces[index]!.textContent = block.known.pieces[index]!;
			block.colored.clear();
		}
	}

	/** Puts the colors found of piece `index` into it; answers how many elements they are. */
	#color({ known, pieces, colored }: Block, index: number): number {
		const piece = pieces[index]!;
		const html = known.html[index]!;
		piece.innerHTML = html;
		if (html.includes(OTHER)) colorOthers(piece);
		colored.add(index);
		return piece.childElementCount;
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
				if (this.#stale && !this.#nearOnly) this.#look();
				this.#find();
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
				} else if (far > GONE_VIEWS * view.height && block.colored.has(index)) behind.push({ block, index });
			}
		}
		near.sort((a, b) => a.far - b.far);
		const selection = document.getSelection();
		const ends = selection === null || selection.isCollapsed ? [] : [selection.anchorNode, selection.focusNode];
		// Written anew, the text a selection ends in would go, and the selection with it.
		const held = ({ pieces }: Block, index: number) => ends.some((node) => pieces[index]!.contains(node));
		const reach = view.height + this.#speed * LATE_MS;
		let words = 0;
		for (const { block, index, far } of near) {
			const soon = far <= reach;
			if (!soon && what === "soon") break;
			if (!soon && words > FRAME_WORDS) {
				this.#stale = true;
				break;
			}
			const { known } = block;
			// What can wait waits for the background to find its colors.
			while (soon && known.html.length <= index && this.#findNext(known));
			const html = known.html[index];
			if (html === undefined || held(block, index)) continue;
			words += this.#color(block, index);
		}
		// A list with few rows in the page keeps the colors of all of them.
		if (what === "soon" || this.#scroller?.dataset.codeKept !== undefined) return;
		for (const { block, index } of behind) {
			if (words > FRAME_WORDS) {
				this.#stale = true;
				break;
			}
			if (held(block, index)) continue;
			const piece = block.pieces[index]!;
			// Gone is cheaper than come: no style, no colors to find.
			words += piece.childElementCount / 4;
			piece.textContent = block.known.pieces[index]!;
			block.colored.delete(index);
		}
		// A grammar on its way wakes it itself.
		if (this.#stale || [...this.#unknown].some(({ language }) => !this.#loading.has(language))) this.#wake();
	}

	/** Finds colors in the background, for a part of this frame. */
	#find(): void {
		const before = performance.now();
		for (const [element, block] of this.#apart) {
			while (performance.now() - before < TASK_MS && this.#findNext(block.known));
			this.#dress(element, block);
			if (performance.now() - before < TASK_MS) continue;
			this.#wake();
			return;
		}
		for (const known of [...this.#unknown].reverse())
			while (known.html.length < known.pieces.length && this.#findNext(known)) {
				// What was near may have waited for it.
				this.#stale = true;
				if (performance.now() - before < TASK_MS) continue;
				this.#wake();
				return;
			}
		if (this.#stale) this.#wake();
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
				// The error itself, as Elanor reports its engines' failures; the next code in it asks again.
				window.reportError(error);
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

/** Names a color that is none of the theme's: the page's policy refuses a style written in HTML. */
const OTHER = "data-code-color";

function colorOthers(piece: HTMLElement): void {
	for (const word of piece.querySelectorAll<HTMLElement>(`[${OTHER}]`)) word.style.color = word.getAttribute(OTHER)!;
}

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
		else html += `<span ${OTHER}="${color.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">${text}</span>`;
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
