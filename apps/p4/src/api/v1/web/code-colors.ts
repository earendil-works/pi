// Code colored for the page (target §18): `useCodeColors` colors the lines of code on screen by its language with the
// page's Shiki in Elanor's code theme, the one Markdown's code blocks use (`src/web/engines.ts`); `codeLanguage` reads
// a file's language from its name. Shiki and each grammar load at their first use; code shows plain until then, in a
// language Shiki doesn't color and after a failed load (reported; the next use loads again).
//
// Only the lines on screen are colored: a megabyte of code colored whole is a quarter of a million spans (measured in
// Chromium: 480 MB of the page's DOM, every later layout of the text 0.2 s on a desktop and over a second on a phone),
// so `CodeLines` (`code-lines.ts`) tells which of its blocks show and keeps the colors' spans to them. Getting there
// still tokenizes every line above (a grammar reads code from its start): a task at most about `TASK_MS` long, then the
// page gets its turn, with where the grammar stood kept every `BLOCK_LINES` lines, so a later window starts from the
// nearest one above it, also in code that grew since (output streaming in) above that line.

import type { HighlightedLines } from "@earendil-works/elanor-react";
import { createContext, use, useLayoutEffect, useRef, useState } from "react";
import type { GrammarState } from "shiki/core";
import { BACKGROUND_CONTEXT, reportError } from "../index.ts";

/** Lines `from` to `to` (not included) of some code: the ones on screen. */
export type ShownLines = { readonly from: number; readonly to: number };

/** The colors of the code's lines `from` to `from + lines.length` (not included). */
export type CodeColors = { readonly from: number; readonly lines: HighlightedLines };

/** Colors `code` in one language, going on from `state` (where the grammar stood after the code before it). */
export type Tokenize = (
	code: string,
	state: GrammarState | undefined,
) => { readonly lines: HighlightedLines; readonly state: GrammarState | undefined };

/** The page's Shiki as the code colors use it (`pageEngines`' `code`). */
export type CodeTokenizer = {
	/** `language`'s tokenizer once Shiki and its grammar are loaded, `null` for a language Shiki doesn't color. */
	readonly ready: (language: string) => Tokenize | null | undefined;
	/** Loads Shiki and `language`'s grammar: its tokenizer, `null` for a language Shiki doesn't color. */
	readonly load: (language: string) => Promise<Tokenize | null>;
};

/** The page's tokenizer, provided by the page's entry (and the page stand-ins) beside Markdown's engines. */
export const CodeTokenizerContext = createContext<CodeTokenizer | undefined>(undefined);

/** Lines in a block of `CodeLines`, and between the grammar's kept states. */
export const BLOCK_LINES = 64;

/**
 * The colors of `code`'s lines `shown` (the first block while `undefined`: nothing reported yet) in `language` (a
 * Shiki id or alias, any case), as far as they came: none while Shiki or the grammar loads, without a language, in one
 * Shiki doesn't color and after a failure. Colors of lines shown before stay until the new ones come; draw the lines
 * they don't cover plain. One object while nothing changed.
 */
export function useCodeColors(code: string, language: string | undefined, shown?: ShownLines): CodeColors {
	const tokenizer = use(CodeTokenizerContext);
	const [colored, setColored] = useState<Colored>();
	const kept = useRef<Kept>(undefined);
	const from = shown?.from ?? 0;
	const to = shown?.to ?? BLOCK_LINES;
	// A layout effect: code whose grammar is loaded colors its first task before the page paints, so a block mounted
	// again (a row scrolled back into a list) shows no plain frame.
	useLayoutEffect(() => {
		if (language === undefined || tokenizer === undefined) return;
		const name = language.toLowerCase();
		const run: Run = { code, language: name, from, to, stopped: false };
		const show = (colors: CodeColors) => setColored({ code, language, colors });
		const start = (tokenize: Tokenize) =>
			colorCode(run, tokenize, kept, show).catch((error: unknown) =>
				reportError("p4 web: code could not be colored", error, BACKGROUND_CONTEXT),
			);
		const ready = tokenizer.ready(name);
		if (ready === null) return;
		if (ready !== undefined) void start(ready);
		else
			tokenizer.load(name).then(
				(tokenize) => {
					if (tokenize !== null && !run.stopped) void start(tokenize);
				},
				(error: unknown) => {
					if (!run.stopped) reportError("p4 web: the code colors could not load", error, BACKGROUND_CONTEXT);
				},
			);
		return () => {
			run.stopped = true;
		};
	}, [tokenizer, code, language, from, to]);
	return colored !== undefined && colored.code === code && colored.language === language ? colored.colors : NO_COLORS;
}

const NO_COLORS: CodeColors = { from: 0, lines: [] };

/** The colors shown, and the code they are of. */
type Colored = { readonly code: string; readonly language: string | undefined; readonly colors: CodeColors };

/** One coloring of code's lines `from` to `to`, stopped once its component unmounts or what it colors changes. */
type Run = {
	readonly code: string;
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
	readonly states: (GrammarState | undefined)[];
	readonly ends: number[];
};

/** About how long one task of coloring runs before the page gets its turn. */
const TASK_MS = 10;

/** Lines tokenized in one call, between checks of the time: a kept state's distance divides by it. */
const SLICE = 8;

/**
 * Colors `run`'s lines from the nearest kept state at or before them, a task at a time, keeping a state every
 * `BLOCK_LINES` lines and showing its lines' colors after each task.
 */
async function colorCode(
	run: Run,
	tokenize: Tokenize,
	kept: { current: Kept | undefined },
	show: (colors: CodeColors) => void,
): Promise<void> {
	const all = run.code.split("\n");
	const to = Math.min(run.to, all.length);
	const from = Math.min(run.from, to);
	const marks = keptFor(kept.current, run);
	kept.current = marks;
	const block = Math.min(Math.floor(from / BLOCK_LINES), marks.states.length - 1);
	let state = marks.states[block];
	let at = block * BLOCK_LINES;
	let length = block === 0 ? 0 : (marks.ends[block - 1] ?? 0) + 1;
	let colors: HighlightedLines = [];
	while (at < to) {
		const started = performance.now();
		const task: HighlightedLines[] = [];
		do {
			const next = Math.min(at + SLICE, to, Math.floor(at / BLOCK_LINES) * BLOCK_LINES + BLOCK_LINES);
			const slice = all.slice(at, next);
			const result = tokenize(slice.join("\n"), state);
			if (next > from) task.push(at >= from ? result.lines : result.lines.slice(from - at));
			state = result.state;
			for (const line of slice) length += line.length + 1;
			at = next;
			const reached = at / BLOCK_LINES;
			if (at % BLOCK_LINES === 0 && marks.states.length === reached) {
				marks.states.push(state);
				marks.ends.push(length - 1);
			}
		} while (at < to && performance.now() - started < TASK_MS);
		if (task.length > 0) {
			colors = colors.concat(...task);
			show({ from, lines: colors });
		}
		if (at < to) {
			await nextTask();
			if (run.stopped) return;
		}
	}
}

/**
 * The states kept for `run`'s code: those of the code before it whose lines `run`'s code starts with, whole (a line
 * that grew since, the last one written, changed the grammar's state after it), else none yet.
 */
function keptFor(before: Kept | undefined, run: Run): Kept {
	if (before !== undefined && before.language === run.language) {
		if (before.code === run.code) return before;
		// The states up to the last block whose lines `run`'s code starts with, whole.
		for (let count = before.ends.length; count > 0; count--) {
			const end = before.ends[count - 1] ?? 0;
			if (run.code[end] === "\n" && run.code.startsWith(before.code.slice(0, end)))
				return {
					language: run.language,
					code: run.code,
					states: before.states.slice(0, count + 1),
					ends: before.ends.slice(0, count),
				};
		}
	}
	return { language: run.language, code: run.code, states: [undefined], ends: [] };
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
 * The language file `name` is written in, as `useCodeColors` takes it: Shiki's id or alias for its extension (most
 * are one: `ts`, `py`, `rs`, `yml`) or its whole name (`Dockerfile`, `Makefile`); `undefined` for a name without an
 * extension that names none. A language Shiki doesn't know stays plain.
 */
export function codeLanguage(name: string): string | undefined {
	const base = (name.split("/").at(-1) ?? "").toLowerCase();
	const named = NAMES.get(base);
	if (named !== undefined) return named;
	const dot = base.lastIndexOf(".");
	// A name starting with its only dot (`.env`) is a hidden file without an extension.
	if (dot <= 0) return undefined;
	const extension = base.slice(dot + 1);
	return EXTENSIONS.get(extension) ?? extension;
}

/** Files known by their whole name (lowercase). */
const NAMES: ReadonlyMap<string, string> = new Map([
	["dockerfile", "docker"],
	["containerfile", "docker"],
	["makefile", "make"],
	["gnumakefile", "make"],
	["cmakelists.txt", "cmake"],
	["justfile", "just"],
	["gemfile", "ruby"],
	["rakefile", "ruby"],
	[".bashrc", "bash"],
	[".bash_profile", "bash"],
	[".zshrc", "zsh"],
	[".profile", "sh"],
	[".env", "dotenv"],
]);

/** Extensions Shiki knows by another name. */
const EXTENSIONS: ReadonlyMap<string, string> = new Map([
	["htm", "html"],
	["svg", "xml"],
	["pyi", "python"],
	["h", "c"],
	["cc", "cpp"],
	["cxx", "cpp"],
	["hpp", "cpp"],
	["hh", "cpp"],
	["hxx", "cpp"],
	["ex", "elixir"],
	["exs", "elixir"],
	["ml", "ocaml"],
	["mli", "ocaml"],
	["pl", "perl"],
	["pm", "perl"],
	["patch", "diff"],
	["gradle", "groovy"],
	["mk", "make"],
	["m", "objective-c"],
	["mm", "objective-cpp"],
	["sol", "solidity"],
	["s", "asm"],
]);
