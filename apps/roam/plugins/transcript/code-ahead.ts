// Colors an answer's code before the reader gets to it: code that shows is always colored, also in a hard flick, and code
// far away is plain text, without an element for every word.
//
// The colors are known long before they are needed: once a code block is drawn, far above the reader, its words are found
// in the background and kept as ready HTML. Coming within `VIEWS` views of what shows, a piece takes its HTML; further
// behind it is plain again. Both change no size. What is nearest goes first, a few hundred words in a frame; what the next
// frames can show doesn't wait for its turn. Code still being written is `code-growing.ts`'s, until all of it is there.

import { reportError } from "@earendil-works/pi-roam/v1";
import { type CodeColors, namedContext } from "@earendil-works/pi-roam/v1/web";
import styles from "./answer-code.module.css";

/**
 * The page's Shiki (`src/api/v1/web/code-colors.ts`, which says what each does). Ours only: no plugin is promised it, and
 * it changes with the base, in both places.
 */
export const CodeTokenizerContext = namedContext<CodeTokenizer | undefined>("pi-roam.code-tokenizer", undefined);

export type CodeTokenizer = {
	readonly grammar: (language: string) => Grammar;
	readonly load: (language: string) => Promise<Grammar>;
};

type Grammar = { readonly kind: "ready"; readonly tokenize: Tokenize } | { readonly kind: "loading" | "plain" };

export type Tokenize = (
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

/** How much of a frame finding colors in the background takes, in ms. */
const TASK_MS = 6;

/** How much code stays known once no row draws it, in characters. */
const KEPT = 2_000_000;

/**
 * How long code whose grammar is still on its way shows no words, in ms: then it shows them plain. Only the first code of
 * a language on a page waits at all.
 */
const COMING_MS = 1500;

/** How far the scroll gets before a piece that waits has its turn, in ms: it may go on that long without the page. */
const LATE_MS = 200;

/**
 * Colors the code drawn in `element` (Elanor's `CodeSnippet`), `pieces` in an element each, as the reader comes near,
 * until the answer is called. `grown`: what is known of it from when it was written.
 */
export function colorAhead(
	element: HTMLElement,
	pieces: readonly string[],
	language: string,
	tokenizer: CodeTokenizer,
	grown?: Known,
): () => void {
	return aheadOf(element, tokenizer).add(element, pieces, language, grown);
}

/** The colored code blocks around `element`. */
export function aheadOf(element: HTMLElement, tokenizer: CodeTokenizer): CodeAhead {
	const scroller = element.closest<HTMLElement>("[data-transcript-scroller]");
	// Outside a transcript (an answer in a tab of its own): against the page.
	const root = scroller ?? document.documentElement;
	let ahead = AHEADS.get(root);
	if (ahead === undefined) {
		ahead = new CodeAhead(scroller, tokenizer);
		AHEADS.set(root, ahead);
	}
	return ahead;
}

const rowOf = (element: Element): Element => element.closest("[data-row-key]") ?? element;

/** How many px of code show without the colors they have in `scroller`, for a test or a measurement. */
export function plainInView(scroller: HTMLElement): number {
	return AHEADS.get(scroller)?.plainInView() ?? 0;
}

const AHEADS = new WeakMap<Element, CodeAhead>();

/** What is known of a code's colors: the HTML of its first pieces, and where the grammar stood after them. */
export type Known = {
	readonly language: string;
	readonly pieces: readonly string[];
	/** How many lines its element shows. */
	lines: number;
	readonly html: string[];
	state: unknown;
	/** No more colors will come: the language has none, or it failed. */
	failed: boolean;
};

type Block = {
	/** The list's row it stands in; itself outside one. */
	readonly row: Element;
	readonly pieces: readonly HTMLElement[];
	readonly known: Known;
	/** The pieces that have their colors in the page. */
	readonly colored: Set<number>;
	/** Whether the observer saw it near; nothing said yet as it comes. */
	near: boolean | undefined;
};

type View = { readonly top: number; readonly height: number };

/** The code blocks in one scroller (`undefined`, the page). */
export class CodeAhead {
	readonly #scroller: HTMLElement | null;
	readonly #tokenizer: CodeTokenizer;
	readonly #blocks = new Map<Element, Block>();
	/**
	 * The same by their rows, which the observer watches: it calls nothing in a row the browser skips near
	 * (`content-visibility`), and the first frame that shows such a row is too late.
	 */
	readonly #rows = new Map<Element, Set<Block>>();
	/** The blocks that may have a piece to color or to make plain again. */
	readonly #active = new Set<Block>();
	/** The codes whose colors aren't all found yet, the newest drawn last. */
	readonly #unknown = new Set<Known>();
	/** The colors found, by language and code: a row drawn again has them at once. */
	readonly #kept = new Map<string, Known>();
	#size = 0;
	readonly #loading = new Set<string>();
	/** The blocks whose words wait for their grammar, until when at most. */
	readonly #coming = new Map<
		HTMLElement,
		{ readonly language: string; readonly timer: ReturnType<typeof setTimeout> }
	>();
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
		this.#tokenizer = tokenizer;
		this.#edge = new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries)
					for (const block of this.#rows.get(target) ?? []) {
						block.near = isIntersecting;
						this.#active.add(block);
					}
				if (this.#scroller !== null) this.#seen = this.#scroller.scrollTop;
				this.#look();
			},
			{ root: scroller, rootMargin: `${GONE_VIEWS * 100}% 0px` },
		);
	}

	add(element: HTMLElement, pieces: readonly string[], language: string, grown?: Known): () => void {
		const drawn = [...element.querySelectorAll<HTMLElement>("[data-code-piece]")];
		const block: Block = {
			row: rowOf(element),
			pieces: drawn,
			known: this.#knownOf(pieces, language, grown),
			// React leaves the pieces whose text didn't change as they are, and those of a code it saw written.
			colored: new Set([...drawn.keys()].filter((index) => drawn[index]!.childElementCount > 0)),
			near: undefined,
		};
		this.#keep(element, block);
		this.awaits(element, language);
		// Once all of this commit is drawn and placed, still before the frame paints.
		if (!this.#came)
			queueMicrotask(() => {
				this.#came = false;
				this.#look();
			});
		this.#came = true;
		return () => this.#drop(element, block);
	}

	/**
	 * Takes the finished pieces of the code being written in `element`: `pieces`, in their colors, and `known`, both of
	 * which go on growing (`grew` says so). Far from the reader they are plain, as any other.
	 */
	follow(element: HTMLElement, pieces: readonly HTMLElement[], known: Known): { grew(): void; stop(): void } {
		const block: Block = { row: rowOf(element), pieces, known, colored: new Set(), near: undefined };
		this.#keep(element, block);
		return {
			grew: () => {
				block.colored.add(pieces.length - 1);
				this.#active.add(block);
			},
			stop: () => this.#drop(element, block),
		};
	}

	#keep(element: HTMLElement, block: Block): void {
		if (this.#blocks.size === 0) {
			const target = this.#scroller ?? document;
			target.addEventListener("scroll", this.#scrolled, { capture: true, passive: true });
			document.addEventListener("selectionchange", this.#moved);
		}
		this.#blocks.set(element, block);
		this.#active.add(block);
		const others = this.#rows.get(block.row);
		if (others !== undefined) {
			others.add(block);
			return;
		}
		this.#rows.set(block.row, new Set([block]));
		this.#edge.observe(block.row);
	}

	/** Has the words of `element` wait, unseen, for the grammar of its `language` where that is on its way. */
	awaits(element: HTMLElement, language: string): void {
		if (this.#coming.has(element) || this.#tokenizer.grammar(language).kind !== "loading") return;
		element.dataset.colors = "coming";
		this.#coming.set(element, { language, timer: setTimeout(() => this.shows(element), COMING_MS) });
	}

	/** Shows the words of `element`, in the colors they have by now. */
	shows(element: HTMLElement): void {
		clearTimeout(this.#coming.get(element)?.timer);
		this.#coming.delete(element);
		delete element.dataset.colors;
	}

	#drop(element: HTMLElement, block: Block): void {
		this.shows(element);
		this.#blocks.delete(element);
		const others = this.#rows.get(block.row)!;
		others.delete(block);
		if (others.size === 0) {
			this.#rows.delete(block.row);
			this.#edge.unobserve(block.row);
		}
		this.#active.delete(block);
		if (this.#blocks.size > 0) return;
		const target = this.#scroller ?? document;
		target.removeEventListener("scroll", this.#scrolled, { capture: true });
		document.removeEventListener("selectionchange", this.#moved);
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

	#knownOf(pieces: readonly string[], language: string, grown: Known | undefined): Known {
		const code = pieces.join("");
		const key = `${language}\n${code}`;
		const before = this.#kept.get(key);
		const goesOn = grown?.pieces.every((text, index) => text === pieces[index]) === true;
		const known: Known = before ?? {
			language,
			pieces,
			lines: (pieces.length - 1) * PIECE_LINES + pieces.at(-1)!.split("\n").length,
			html: goesOn ? [...grown.html] : [],
			state: goesOn ? grown.state : undefined,
			failed: false,
		};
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
				if (this.#stale) this.#look();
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
			const lines = height / block.known.lines;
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
		const ends = selectionEnds();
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
			if (html === undefined) continue;
			const piece = block.pieces[index]!;
			// A hit of Find in code that was far away shows now: no waiting until the selection moves on.
			if (held(block, index)) keepingSelection(piece, html);
			else piece.innerHTML = html;
			colorOthers(piece, html);
			words += piece.childElementCount;
			block.colored.add(index);
		}
		// All that shows got its colors above, where there are any.
		for (const [element, { language }] of this.#coming)
			if (this.#blocks.has(element) && this.#tokenizer.grammar(language).kind !== "loading") this.shows(element);
		if (what === "soon") return;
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
		try {
			const colored = coloredText(pieces[html.length]!, known.state, grammar.tokenize);
			if (colored === undefined) {
				// By loading a language it embeds: what is colored stays until its turn comes again.
				html.length = 0;
				known.state = undefined;
				return true;
			}
			html.push(colored.html);
			known.state = colored.state;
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
				for (const [element, { language: its }] of this.#coming) if (its === language) this.shows(element);
			},
		);
	}
}

/**
 * The nodes the page's selection starts and ends in, the innermost: one said as "the code's children from 0 to 4" ends
 * in its last words, and in Safari goes with them.
 */
function selectionEnds(): readonly Node[] {
	const selection = document.getSelection();
	if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return [];
	const { startContainer, startOffset, endContainer, endOffset } = selection.getRangeAt(0);
	let first = startContainer.childNodes[startOffset] ?? startContainer;
	while (first.firstChild !== null) first = first.firstChild;
	let last = endContainer.childNodes[endOffset - 1] ?? endContainer;
	while (last.lastChild !== null) last = last.lastChild;
	return [first, last];
}

/** Writes `html`, the same words, into `piece`, where the selection starts or ends: it does so at the same letters after. */
function keepingSelection(piece: HTMLElement, html: string): void {
	const selection = document.getSelection()!;
	const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
	const backward = selection.direction === "backward";
	// In letters from the piece's start; none for an end outside it.
	const lettersTo = (node: Node, offset: number): number | undefined => {
		if (!piece.contains(node)) return undefined;
		const before = document.createRange();
		before.setStart(piece, 0);
		before.setEnd(node, offset);
		return before.toString().length;
	};
	const [from, to] = [lettersTo(anchorNode!, anchorOffset), lettersTo(focusNode!, focusOffset)];
	piece.innerHTML = html;
	// Between two words a selection starts with the next one and ends with the one before.
	const at = (letters: number, starts: boolean): [Node, number] => {
		const texts = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT);
		let left = letters;
		for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
			const { length } = text.textContent!;
			if (starts ? left < length : left <= length) return [text, left];
			left -= length;
		}
		return [piece, piece.childNodes.length];
	};
	selection.setBaseAndExtent(
		...(from === undefined ? ([anchorNode!, anchorOffset] as const) : at(from, !backward)),
		...(to === undefined ? ([focusNode!, focusOffset] as const) : at(to, backward)),
	);
}

/**
 * `text` in colors, as HTML, and where the grammar stands after it, going on from `state`; none when the grammar was
 * replaced since.
 */
export function coloredText(
	text: string,
	state: unknown,
	tokenize: Tokenize,
): { readonly html: string; readonly state: unknown } | undefined {
	const broken = text.endsWith("\n");
	// Shiki splits lines at a carriage return too: without it there, and back in the text after.
	const lines = (broken ? text.slice(0, -1) : text).split("\n");
	const result = tokenize(lines.map(withoutReturn).join("\n"), state);
	return result.kind === "replaced" ? undefined : { html: htmlOf(result.lines, lines, broken), state: result.state };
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

/** `text` as HTML that reads as exactly it. */
export const escaped = (text: string): string =>
	text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll("\r", "&#13;");

/** The color of code that is no token: the block's own, so it needs no element. */
const OWN = "var(--semantic-color-text-code)";

/** Names a color that is none of the theme's: the page's policy refuses a style written in HTML. */
const OTHER = "data-code-color";

/** Gives the words in `piece`, whose HTML is `html`, the colors that are none of the theme's. */
export function colorOthers(piece: HTMLElement, html: string): void {
	if (!html.includes(OTHER)) return;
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
		const text = escaped(run);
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
