// Colors the code an agent is writing, as it writes it (Mario: code that shows is always colored). Each finished line is
// colored once, going on from where the grammar stood after the line before; the line being written again with each word. So a
// word costs its line, however long the code is, and what was colored stays as it is: nothing flashes, no height changes.
// React draws the pieces of such a code empty (`answer-code.tsx`), all that is in them is written here.

import { reportError } from "@earendil-works/pi-roam/v1";
import {
	aheadOf,
	type CodeAhead,
	type CodeTokenizer,
	coloredText,
	colorOthers,
	escaped,
	type Known,
	PIECE_LINES,
} from "./code-ahead.ts";

/** A line longer than this gets its colors once it is finished: it would be read again with each word. */
const LONG_LINE = 400;

/** The code being written in one element. */
export class GrowingCode {
	readonly #element: HTMLElement;
	readonly #tokenizer: CodeTokenizer;
	readonly #ahead: CodeAhead;
	readonly #language: string;
	#code = "";
	/** The finished lines in the page, each with its break, and where the grammar stands after them. */
	#done = "";
	#lines = 0;
	#state: unknown;
	/** The piece the next line goes into: the finished ones there as text and HTML, and how many nodes they are. */
	#text = "";
	#html = "";
	#nodes = 0;
	/** The full pieces, and what is known of them: once all of the code is there, its coloring goes on from it. */
	#full: HTMLElement[] = [];
	#texts: string[] = [];
	#known!: Known;
	#followed: ReturnType<CodeAhead["follow"]> | undefined;
	/** What stands there in no colors: its grammar was still to come. */
	#plain = false;
	#loading = false;
	#ended = true;

	constructor(element: HTMLElement, language: string, tokenizer: CodeTokenizer) {
		this.#element = element;
		this.#language = language;
		this.#tokenizer = tokenizer;
		this.#ahead = aheadOf(element, tokenizer);
	}

	/** Writes `code`, all there is of it, into the pieces React drew for it. */
	write(code: string): void {
		this.#code = code;
		const grammar = this.#tokenizer.grammar(this.#language);
		if (grammar.kind === "loading") this.#load();
		else this.#ahead.shows(this.#element);
		// Another code than what stands there goes on to (a fence cut off at its end, its language written on).
		if (this.#ended || !code.startsWith(this.#done) || (this.#plain && grammar.kind === "ready")) this.#restart();
		this.#plain = grammar.kind === "loading";
		const pieces = this.#element.querySelector("[data-code-piece]")!.parentElement!.children;
		const last = pieces[Math.floor(this.#lines / PIECE_LINES)]!;
		while (last.childNodes.length > this.#nodes) last.lastChild!.remove();
		const lines = code.slice(this.#done.length).split("\n");
		const open = lines.pop()!;
		this.#known.lines = this.#lines + lines.length + 1;
		while (lines.length > 0) {
			const text = `${lines.splice(0, PIECE_LINES - (this.#lines % PIECE_LINES)).join("\n")}\n`;
			const piece = pieces[Math.floor(this.#lines / PIECE_LINES)] as HTMLElement;
			const { html, state } = this.#colored(text);
			append(piece, html);
			this.#state = state;
			this.#done += text;
			this.#lines += text.split("\n").length - 1;
			this.#text += text;
			this.#html += html;
			this.#nodes = piece.childNodes.length;
			if (this.#lines % PIECE_LINES === 0) this.#filled(piece);
		}
		if (open === "") return;
		const html = open.length > LONG_LINE ? escaped(open) : this.#colored(open).html;
		append(pieces[Math.floor(this.#lines / PIECE_LINES)] as HTMLElement, html);
	}

	/** All of the code is there, or its element goes: what is known of it. */
	end(): Known {
		this.#ended = true;
		this.#followed?.stop();
		this.#followed = undefined;
		this.#ahead.shows(this.#element);
		return this.#known;
	}

	#restart(): void {
		this.#followed?.stop();
		this.#followed = undefined;
		for (const piece of this.#element.querySelectorAll("[data-code-piece]")) piece.textContent = "";
		this.#done = "";
		this.#lines = 0;
		this.#state = undefined;
		this.#text = "";
		this.#html = "";
		this.#nodes = 0;
		this.#full = [];
		this.#texts = [];
		this.#known = {
			language: this.#language,
			pieces: this.#texts,
			lines: 1,
			html: [],
			state: undefined,
			failed: false,
		};
		this.#ended = false;
	}

	/** The piece has all its lines: as long as the code grows it is colored and plain again like any other. */
	#filled(piece: HTMLElement): void {
		this.#full.push(piece);
		this.#texts.push(this.#text);
		// None for a code without colors: it has none to get back.
		if (this.#state !== undefined) this.#known.html.push(this.#html);
		this.#known.state = this.#state;
		this.#text = "";
		this.#html = "";
		this.#nodes = 0;
		this.#followed ??= this.#ahead.follow(this.#element, this.#full, this.#known);
		this.#followed.grew();
	}

	/** `text` as HTML and where the grammar stands after it; the plain words without one. */
	#colored(text: string): { readonly html: string; readonly state: unknown } {
		const grammar = this.#tokenizer.grammar(this.#language);
		if (grammar.kind === "ready" && !this.#known.failed)
			try {
				// A grammar replaced meanwhile (by loading a language it embeds) begins anew here: what is colored stays.
				const colored =
					coloredText(text, this.#state, grammar.tokenize) ?? coloredText(text, undefined, grammar.tokenize);
				if (colored !== undefined) return colored;
			} catch (error) {
				reportError("transcript: code could not be colored", error);
				this.#known.failed = true;
			}
		return { html: escaped(text), state: undefined };
	}

	#load(): void {
		if (this.#loading) return;
		this.#loading = true;
		this.#ahead.awaits(this.#element, this.#language);
		this.#tokenizer.load(this.#language).then(
			({ kind }) => {
				this.#loading = false;
				if (this.#ended) return;
				if (kind === "ready" && this.#plain) this.write(this.#code);
				else this.#ahead.shows(this.#element);
			},
			(error: unknown) => {
				// The error itself, as Elanor reports its engines' failures.
				window.reportError(error);
				this.#loading = false;
				this.#ahead.shows(this.#element);
			},
		);
	}
}

function append(piece: HTMLElement, html: string): void {
	piece.insertAdjacentHTML("beforeend", html);
	colorOthers(piece, html);
}
