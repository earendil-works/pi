// Code colored for the page (target §18): `useCodeColors` colors the lines of code on screen by its language with the
// page's Shiki in Elanor's code theme, the one Markdown's code blocks use (`src/web/engines.ts`). Shiki and each grammar
// load at their first use, or before it once a view showing code mounted (`useWarmCodeColors`); code shows plain until
// then, in a language Shiki doesn't color, after a failed load (reported; the next use loads again) and outside the
// page's provider (every page and the page stand-ins provide it).
//
// Only the lines on screen are colored: a megabyte of code colored whole is a quarter of a million spans (measured in
// Chromium: 480 MB of the page's DOM, every later layout of the text 0.2 s on a desktop and over a second on a phone),
// so `CodeLines` (`code-lines.ts`) tells which of its blocks show and keeps the colors' spans to them. Getting there
// still tokenizes every line above (a grammar reads code from its start), with where the grammar stood kept every
// `BLOCK_LINES` lines, so a later window starts from the nearest one above it, also in code that grew since above that
// line. The work runs about `TASK_MS` of each page task, shared by every code on the page, then the page gets its turn;
// only the first block of code new to it whose grammar is loaded colors at once, before the page paints, so a step
// opened or mounted again shows no plain frame.

import type { HighlightedLines } from "@earendil-works/elanor-react";
import { createContext, use, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BACKGROUND_CONTEXT, reportError } from "../index.ts";

/** Lines `from` to `to` (not included) of some code: the ones on screen. */
export type ShownLines = { readonly from: number; readonly to: number };

/** The colors of the code's lines `from` to `from + lines.length` (not included). */
export type CodeColors = { readonly from: number; readonly lines: HighlightedLines };

/**
 * Colors `code` in one language, going on from `state` (where the grammar stood after the code before it, as an
 * earlier call answered it; `undefined` at the start): its lines' colors and the state after them, or `replaced` when
 * the grammar `state` came from was replaced since (loading a language it embeds rebuilds it): color from the start.
 */
export type Tokenize = (
	code: string,
	state: unknown,
) =>
	| { readonly kind: "tokens"; readonly lines: HighlightedLines; readonly state: unknown }
	| { readonly kind: "replaced" };

/** A language's grammar as the page has it: loaded, still to load, or none (Shiki doesn't color the language). */
export type Grammar = { readonly kind: "ready"; readonly tokenize: Tokenize } | { readonly kind: "loading" | "plain" };

/** The page's Shiki as the code colors use it (`pageEngines`' `code`). */
export type CodeTokenizer = {
	/** `language`'s grammar as it is now. */
	readonly grammar: (language: string) => Grammar;
	/** Loads Shiki and `language`'s grammar: `ready`, or `plain` for a language Shiki doesn't color. */
	readonly load: (language: string) => Promise<Grammar>;
	/** Loads Shiki and the grammars a page showing code likely colors first, once. */
	readonly warm: () => Promise<void>;
};

/** The page's tokenizer, provided by the page's entry (and the page stand-ins) beside Markdown's engines. */
export const CodeTokenizerContext = createContext<CodeTokenizer | undefined>(undefined);

/** Lines in a block of `CodeLines`, and between the grammar's kept states. */
export const BLOCK_LINES = 64;

/**
 * The colors of `code`'s lines `shown` (the first block while `undefined`: nothing reported yet) in `language` (a
 * Shiki id or alias, any case), as far as they came: none while Shiki or the grammar loads, without a language, in one
 * Shiki doesn't color, after a failure and outside the page's provider. Colors of lines shown before stay until the new
 * ones come; draw the lines they don't cover plain. One object while nothing changed.
 */
export function useCodeColors(code: string, language: string | undefined, shown?: ShownLines): CodeColors {
	const lines = useMemo(() => code.split("\n"), [code]);
	return useLineColors(code, lines, language, shown);
}

/** `useCodeColors` over `code` split into `lines` already (`CodeText` shares its split). */
export function useLineColors(
	code: string,
	lines: readonly string[],
	language: string | undefined,
	shown: ShownLines | undefined,
): CodeColors {
	const tokenizer = use(CodeTokenizerContext);
	const [colored, setColored] = useState<Colored>();
	const kept = useRef<Kept>(undefined);
	const from = shown?.from ?? 0;
	const to = shown?.to ?? BLOCK_LINES;
	// A layout effect: code whose grammar is loaded colors its first block before the page paints.
	useLayoutEffect(() => {
		if (language === undefined || tokenizer === undefined) return;
		const name = language.toLowerCase();
		const run: Run = { code, lines, language: name, from, to, stopped: false };
		const show = (colors: CodeColors) => setColored({ code, language, colors });
		const start = (tokenize: Tokenize, free: number) =>
			void colorCode(run, tokenize, free, kept, show).catch((error: unknown) =>
				reportError("p4 web: code could not be colored", error, BACKGROUND_CONTEXT),
			);
		// The first block at once only for code not colored before: other lines shown of the same code (a scroll, a jump
		// to a hunk) take the page tasks' shared time, the lines above them unpainted work.
		const fresh = kept.current?.code !== code || kept.current.language !== name;
		const grammar = tokenizer.grammar(name);
		if (grammar.kind === "ready") start(grammar.tokenize, fresh ? BLOCK_LINES : 0);
		else if (grammar.kind === "loading")
			tokenizer.load(name).then(
				(loaded) => {
					// Late already: no first block at once, only the page tasks' shared time.
					if (loaded.kind === "ready" && !run.stopped) start(loaded.tokenize, 0);
				},
				(error: unknown) => {
					if (!run.stopped) reportError("p4 web: the code colors could not load", error, BACKGROUND_CONTEXT);
				},
			);
		return () => {
			run.stopped = true;
		};
	}, [tokenizer, code, lines, language, from, to]);
	return colored !== undefined && colored.code === code && colored.language === language ? colored.colors : NO_COLORS;
}

const NO_COLORS: CodeColors = { from: 0, lines: [] };

/** The colors shown, and the code they are of. */
type Colored = { readonly code: string; readonly language: string | undefined; readonly colors: CodeColors };

/** One coloring of code's lines `from` to `to`, stopped once its component unmounts or what it colors changes. */
type Run = {
	readonly code: string;
	readonly lines: readonly string[];
	readonly language: string;
	readonly from: number;
	readonly to: number;
	stopped: boolean;
};

/**
 * Where the grammar stood after each `BLOCK_LINES` lines of `code`: `states[k]` after `k` blocks, `ends[k - 1]` where
 * the line break after those lines is (or would be: a last line may still grow).
 */
type Kept = {
	readonly language: string;
	readonly code: string;
	readonly states: unknown[];
	readonly ends: number[];
};

/** About how long the code colors run in one page task, all codes together, before the page gets its turn. */
const TASK_MS = 10;

/** Lines tokenized in one call, between checks of the time: a kept state's distance divides by it. */
const SLICE = 8;

/**
 * Colors `run`'s lines from the nearest kept state at or before them, keeping a state every `BLOCK_LINES` lines, in
 * the page tasks' shared time but for its first `free` lines, and shows the colors before each wait and at the end. A
 * grammar replaced meanwhile starts it over from the start, the colors shown before staying until the new ones come.
 */
async function colorCode(
	run: Run,
	tokenize: Tokenize,
	free: number,
	kept: { current: Kept | undefined },
	show: (colors: CodeColors) => void,
): Promise<void> {
	const { lines } = run;
	const to = Math.min(run.to, lines.length);
	const from = Math.min(run.from, to);
	let marks = keptFor(kept.current, run);
	kept.current = marks;
	const block = Math.min(Math.floor(from / BLOCK_LINES), marks.states.length - 1);
	let state = marks.states[block];
	let at = block * BLOCK_LINES;
	let length = block === 0 ? 0 : (marks.ends[block - 1] ?? 0) + 1;
	let colors: HighlightedLines = [];
	let unshown = false;
	let left = free;
	while (at < to) {
		// Asked every slice, so lines colored at once count in the page task's time too.
		const within = inPageTask();
		if (left <= 0 && !within) {
			if (unshown) show({ from, lines: colors });
			unshown = false;
			await nextTask();
			if (run.stopped) return;
			continue;
		}
		const next = Math.min(at + SLICE, to, Math.floor(at / BLOCK_LINES) * BLOCK_LINES + BLOCK_LINES);
		const slice = lines.slice(at, next);
		const result = tokenize(slice.map(withoutReturn).join("\n"), state);
		if (result.kind === "replaced") {
			marks = { language: run.language, code: run.code, states: [undefined], ends: [] };
			kept.current = marks;
			state = undefined;
			at = 0;
			length = 0;
			colors = [];
			unshown = false;
			continue;
		}
		if (next > from) {
			const sliced = at >= from ? result.lines : result.lines.slice(from - at);
			colors = colors.concat(withReturns(sliced, slice, sliced.length - slice.length));
			unshown = true;
		}
		state = result.state;
		for (const line of slice) length += line.length + 1;
		left -= next - at;
		at = next;
		if (at % BLOCK_LINES === 0 && marks.states.length === at / BLOCK_LINES) {
			marks.states.push(state);
			marks.ends.push(length - 1);
		}
	}
	if (unshown) show({ from, lines: colors });
}

/** `line` without the carriage return a Windows line ends with: Shiki splits lines at `\r?\n`. */
function withoutReturn(line: string): string {
	return line.endsWith("\r") ? line.slice(0, -1) : line;
}

/** A carriage return, kept in the colored text as the code has it. */
const RETURN = { content: "\r" } as const;

/**
 * `colored` (the colors of `slice`'s lines from its line `-offset`, `offset` zero or negative) with a carriage return
 * after each line whose code ends with one, so colored text reads as the code: the same array when none does.
 */
function withReturns(colored: HighlightedLines, slice: readonly string[], offset: number): HighlightedLines {
	if (!slice.some((line) => line.endsWith("\r"))) return colored;
	return colored.map((tokens, index) => (slice[index - offset]?.endsWith("\r") ? [...tokens, RETURN] : tokens));
}

/** The time the code colors have left in this page task: the first to ask in a task starts its `TASK_MS`. */
let taskEnds: number | undefined;

function inPageTask(): boolean {
	const now = performance.now();
	if (taskEnds === undefined) {
		taskEnds = now + TASK_MS;
		// Posted before any coloring waits for its next task: the next task's colorings start a budget of their own.
		void nextTask().then(() => {
			taskEnds = undefined;
		});
	}
	return now < taskEnds;
}

/**
 * The states kept for `run`'s code: those of the code before it whose lines `run`'s code starts with, whole (a line
 * that grew since, the last one written, changed the grammar's state after it), else none yet.
 */
function keptFor(before: Kept | undefined, run: Run): Kept {
	if (before === undefined || before.language !== run.language)
		return { language: run.language, code: run.code, states: [undefined], ends: [] };
	if (before.code === run.code) return before;
	const same = sharedLength(before.code, run.code);
	let count = before.ends.length;
	for (; count > 0; count--) {
		const end = before.ends[count - 1] ?? 0;
		// Its line break unchanged, or at the old code's end and written now.
		if (end < same || (end === same && run.code[end] === "\n")) break;
	}
	return {
		language: run.language,
		code: run.code,
		states: before.states.slice(0, count + 1),
		ends: before.ends.slice(0, count),
	};
}

/** How many characters `a` and `b` start with alike. */
function sharedLength(a: string, b: string): number {
	const most = Math.min(a.length, b.length);
	let at = 0;
	while (at < most && a.charCodeAt(at) === b.charCodeAt(at)) at++;
	return at;
}

/** Resolves in a task of its own: the page's input and painting come first (a timer would wait 4 ms when nested). */
function nextTask(): Promise<void> {
	return new Promise((resolve) => {
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			channel.port1.close();
			resolve();
		};
		channel.port2.postMessage(undefined);
	});
}

/**
 * Loads Shiki and the grammars steps and files use most, once per page, when the page next has a moment: a view
 * showing code calls it as it mounts, so its first blocks color before they paint (a view opened before that still
 * shows its first blocks plain until they load).
 */
export function useWarmCodeColors(): void {
	const tokenizer = use(CodeTokenizerContext);
	useEffect(() => {
		if (tokenizer === undefined) return;
		// A failed warm-up says nothing (a page started offline): the first code needing a grammar loads it again and
		// reports its own failure.
		const warm = () => void tokenizer.warm().catch(() => {});
		// Feature detection: Safari has no idle callbacks.
		if ("requestIdleCallback" in window) {
			const idle = requestIdleCallback(warm, { timeout: WARM_WITHIN_MS });
			return () => cancelIdleCallback(idle);
		}
		const timer = setTimeout(warm, 0);
		return () => clearTimeout(timer);
	}, [tokenizer]);
}

/** How long the warm-up waits for an idle moment at most: a busy page still has the grammars loaded soon. */
const WARM_WITHIN_MS = 2000;
