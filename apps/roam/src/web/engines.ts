// Lazy page engines for formulas, diagrams and syntax highlighting; a grammar not fetched as the page opens loads at its
// first code. One Shiki serves both faces of the page's code colors: Markdown's code blocks and the code colors of `useCodeColors`.
//
// Loading a language rebuilds every loaded grammar that embeds it (Markdown's fences embed TypeScript), and a grammar
// state of the old grammar names rules the new one numbers otherwise ("Not supported!"). So a state is kept with the
// grammar it came from: the code face starts over when its grammar was replaced, and the Markdown face takes a fresh
// Elanor highlighter, whose kept states are of the old grammar.

import shikiTheme, { type CodeHighlighter, shikiHighlighter } from "@earendil-works/elanor-code-themes/shiki";
import { highlighterEngine, katexMath, peleDiagrams } from "@earendil-works/elanor-markdown/engines";
import type { MarkdownEngines } from "@earendil-works/elanor-markdown/react";
import type { BundledLanguage } from "shiki";
import type { GrammarState, HighlighterCore } from "shiki/core";
import type * as ShikiLanguages from "shiki/langs";
import type { CodeTokenizer, Grammar, Tokenize } from "../api/v1/web/code-colors.ts";

/** The page's engines: Markdown's, and the code colors sharing its Shiki. */
export type PageEngines = {
	readonly markdown: MarkdownEngines;
	readonly code: CodeTokenizer;
	/** Brings Shiki and the grammars most code is in to the page for their first use: no work but the download. */
	readonly fetchGrammars: () => void;
};

/** Creates the engines shared by the page's texts and code. */
export function pageEngines(): PageEngines {
	const shiki = shikiLoader();
	return {
		markdown: markdownEngines(shiki),
		code: codeTokenizer(shiki),
		fetchGrammars: () => {
			// A failure says nothing here: the first code that needs one loads it again and reports its own.
			void shiki
				.load()
				.then(({ grammars }) => Promise.all(COMMON.map((language) => grammars[language]())))
				.catch(() => {});
		},
	};
}

/** Shiki loaded, with its grammars by language. */
type LoadedShiki = {
	readonly core: HighlighterCore;
	readonly grammars: typeof ShikiLanguages.bundledLanguages;
};

/** Shiki's chunks, imported at the first use and again after a failed load. */
type ShikiLoader = {
	/** Shiki once loaded, else `undefined`. */
	readonly now: () => LoadedShiki | undefined;
	readonly load: () => Promise<LoadedShiki>;
};

function shikiLoader(): ShikiLoader {
	let loaded: LoadedShiki | undefined;
	let loading: Promise<LoadedShiki> | undefined;
	return {
		now: () => loaded,
		load: () => {
			// A failed load is tried again by the next code, as Elanor's engines do for KaTeX and Pele.
			loading ??= importShiki().then(
				(shiki) => {
					loaded = shiki;
					return shiki;
				},
				(error: unknown) => {
					loading = undefined;
					throw error;
				},
			);
			return loading;
		},
	};
}

/**
 * The compiled patterns the regex engine keeps, the least recently used dropped first. Its default cache keeps every
 * pattern for the page's life, and some are made of the code (a heredoc's end label, a raw string's delimiter): 8,000
 * such in a page kept 26 MB (about 3 KB each). A grammar keeps the scanners of the rules it compiled itself, so a
 * pattern dropped costs only when a scanner is made again (a rule of a code's own, a grammar rebuilt); measured over
 * TypeScript, JSON, Markdown, JavaScript and shell or C++ code making 400 patterns, coloring took as long with 256, 512
 * or 1,024 kept as with all, and twice as long on a first pass with none.
 */
export class PatternCache extends Map<string, RegExp | Error> {
	readonly #most: number;

	constructor(most: number) {
		super();
		this.#most = most;
	}

	override get(pattern: string): RegExp | Error | undefined {
		const compiled = super.get(pattern);
		if (compiled !== undefined) {
			super.delete(pattern);
			super.set(pattern, compiled);
		}
		return compiled;
	}

	override set(pattern: string, compiled: RegExp | Error): this {
		super.delete(pattern);
		super.set(pattern, compiled);
		for (const oldest of this.keys()) {
			if (this.size <= this.#most) break;
			super.delete(oldest);
		}
		return this;
	}
}

/**
 * How many compiled patterns the page keeps: above what the grammars a page colors compile of their own (TypeScript's
 * 284, Markdown's 57, JSON's 10), so code's own patterns go first; at about 3 KB each, at most about 3 MB.
 */
const PATTERNS_KEPT = 1024;

// The page's CSP does not allow wasm-unsafe-eval; use Shiki's JavaScript regex engine.
async function importShiki(): Promise<LoadedShiki> {
	const [{ bundledLanguages }, { createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
		import("shiki/langs"),
		import("shiki/core"),
		import("shiki/engine/javascript"),
	]);
	const engine = createJavaScriptRegexEngine({ cache: new PatternCache(PATTERNS_KEPT) });
	const core = await createHighlighterCore({ themes: [shikiTheme], langs: [], engine });
	return { core, grammars: bundledLanguages };
}

/** Whether Shiki colors `language` (its ids and aliases, lowercase). */
function colors(shiki: LoadedShiki, language: string): language is BundledLanguage {
	return Object.hasOwn(shiki.grammars, language);
}

async function loadGrammar(shiki: LoadedShiki, language: BundledLanguage): Promise<void> {
	await shiki.core.loadLanguage(shiki.grammars[language]);
}

function markdownEngines(shiki: ShikiLoader): MarkdownEngines {
	let colorer: Promise<CodeHighlighter> | undefined;
	return {
		math: katexMath(async () => (await import("katex")).default),
		diagram: peleDiagrams(() => import("pele/lazy")),
		highlighter: highlighterEngine(async (code, language) => {
			// Shiki's IDs and aliases are lowercase; a fence may write `TypeScript`.
			const name = language.toLowerCase();
			if (DIAGRAM_SOURCES.has(name)) return null;
			for (;;) {
				colorer ??= markdownColors(shiki).catch((error: unknown) => {
					colorer = undefined;
					throw error;
				});
				const current = colorer;
				try {
					return await (await current)(code, name);
				} catch (error) {
					// Its kept states are of a grammar replaced since: a fresh highlighter colors from the start.
					if (!(error instanceof GrammarReplaced)) throw error;
					if (colorer === current) colorer = undefined;
				}
			}
		}),
	};
}

// Diagram source is the fallback while Pele loads or cannot draw it. Leave it plain rather than fetching Shiki too.
const DIAGRAM_SOURCES = new Set(["mermaid", "mmd"]);

/** Thrown by the Markdown face's tokenizer for a language whose grammar was replaced since it first colored it. */
class GrammarReplaced extends Error {}

/**
 * Elanor's highlighter for Markdown's code blocks, over the page's Shiki: a language's grammar replaced after it first
 * colored with it throws `GrammarReplaced`, as the states it keeps for code still being written are of the old one.
 */
async function markdownColors(shiki: ShikiLoader): Promise<CodeHighlighter> {
	const loaded = await shiki.load();
	const used = new Map<string, unknown>();
	// SAFETY: the keys of Shiki's record of languages are its languages.
	const languages = Object.keys(loaded.grammars) as BundledLanguage[];
	return shikiHighlighter<BundledLanguage, GrammarState>(
		async () => ({
			// The shared core already has what Elanor's options ask for: its theme, and languages as code needs them.
			createHighlighter: async () => ({
				loadLanguage: (language) => loadGrammar(loaded, language),
				codeToTokens: (code, options) => {
					const grammar = loaded.core.getLanguage(options.lang);
					if ((used.get(options.lang) ?? grammar) !== grammar) throw new GrammarReplaced();
					used.set(options.lang, grammar);
					return loaded.core.codeToTokens(code, options);
				},
			}),
		}),
		languages,
	);
}

/** The code colors' face of the page's Shiki. */
function codeTokenizer(shiki: ShikiLoader): CodeTokenizer {
	let warming: Promise<void> | undefined;
	return {
		grammar: (language) => {
			const loaded = shiki.now();
			if (loaded === undefined) return LOADING;
			if (!colors(loaded, language)) return PLAIN;
			// Its ids and aliases alike (`ts` once TypeScript loaded as `typescript`).
			const ready = loaded.core.getLoadedLanguages().includes(language);
			return ready ? { kind: "ready", tokenize: tokenizer(loaded, language) } : LOADING;
		},
		load: async (language) => {
			const loaded = await shiki.load();
			if (!colors(loaded, language)) return PLAIN;
			await loadGrammar(loaded, language);
			return { kind: "ready", tokenize: tokenizer(loaded, language) };
		},
		warm: () => {
			warming ??= warmUp(shiki).catch((error: unknown) => {
				warming = undefined;
				throw error;
			});
			return warming;
		},
	};
}

const LOADING: Grammar = { kind: "loading" };
const PLAIN: Grammar = { kind: "plain" };

/** The languages of most code an agent writes: 110 KB compressed together, kept by the browser after the first visit. */
const COMMON: readonly BundledLanguage[] = [
	"typescript",
	"javascript",
	"tsx",
	"json",
	"shellscript",
	"python",
	"css",
	"html",
	"markdown",
	"diff",
	"yaml",
];

/**
 * The grammars a page showing code warms, with a line of each that compiles its common rules (Shiki compiles a rule's
 * patterns at its first match: a 50 KB read colors in 0.6 s cold against 0.1 s warm). A code mode script is
 * JavaScript, tools' arguments JSON, most files read and written here TypeScript; the rest load at their first use.
 */
const WARM: readonly (readonly [BundledLanguage, string])[] = [
	["javascript", 'const a = await tools.read({ path: "b" }); // c\nfor (const d of a.split("\\n")) e(d + 1, /f/g);'],
	["typescript", "export function a(b: string): { c: number } {\n\treturn { c: b.length }; // d\n}"],
	["json", '{ "a": [1, true, null, "b"] }'],
];

async function warmUp(shiki: ShikiLoader): Promise<void> {
	const loaded = await shiki.load();
	for (const [language, sample] of WARM) {
		await loadGrammar(loaded, language);
		tokenizer(loaded, language)(sample, undefined);
	}
}

/** Lines longer than this stay plain, as Elanor's `shikiHighlighter` leaves them: a long minified line stalls Shiki. */
const MAX_LINE_LENGTH = 1000;

/** A grammar state with the grammar it came from. */
type Saved = { readonly grammar: unknown; readonly state: GrammarState | undefined };

function tokenizer(shiki: LoadedShiki, language: BundledLanguage): Tokenize {
	return (code, state) => {
		const grammar = shiki.core.getLanguage(language);
		// SAFETY: the code colors hand back only states this tokenizer answered, or `undefined` at the start.
		const before = state as Saved | undefined;
		if (before !== undefined && before.grammar !== grammar) return REPLACED;
		const options = { lang: language, theme: shikiTheme.name, tokenizeMaxLineLength: MAX_LINE_LENGTH };
		const { tokens, grammarState } = shiki.core.codeToTokens(
			code,
			before?.state === undefined ? options : { ...options, grammarState: before.state },
		);
		return { kind: "tokens", lines: tokens, state: { grammar, state: grammarState } satisfies Saved };
	};
}

const REPLACED = { kind: "replaced" } as const;
