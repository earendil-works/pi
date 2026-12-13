// Lazy page engines for formulas, diagrams and syntax highlighting. Each grammar loads at its first code block. One
// Shiki serves both faces of the page's code colors: Markdown's code blocks (Elanor's `shikiHighlighter`) and the code
// colors plugins read through `useCodeColors` (`CodeTokenizer`, `src/api/v1/web/code-colors.ts`).

import shikiTheme, { type CodeHighlighter, shikiHighlighter } from "@earendil-works/elanor-code-themes/shiki";
import { highlighterEngine, katexMath, peleDiagrams } from "@earendil-works/elanor-markdown/engines";
import type { MarkdownEngines } from "@earendil-works/elanor-markdown/react";
import type { BundledLanguage } from "shiki";
import type { GrammarState, HighlighterCore } from "shiki/core";
import type * as ShikiLanguages from "shiki/langs";
import type { CodeTokenizer, Tokenize } from "../api/v1/web/code-colors.ts";

/** The page's engines: Markdown's, and the code colors sharing its Shiki. */
export type PageEngines = { readonly markdown: MarkdownEngines; readonly code: CodeTokenizer };

/** Creates the engines shared by the page's texts and code. */
export function pageEngines(): PageEngines {
	const shiki = loadedShiki();
	return { markdown: markdownEngines(shiki), code: codeTokenizer(shiki) };
}

/** Shiki loaded, with its grammars by language. */
type LoadedShiki = {
	readonly core: HighlighterCore;
	readonly grammars: typeof ShikiLanguages.bundledLanguages;
	/** The languages whose grammar is loaded. */
	readonly loaded: Set<string>;
};

/** Shiki's chunks, imported at the first use and again after a failed load. */
type ShikiLoader = {
	/** Shiki once loaded, else `undefined`. */
	readonly now: () => LoadedShiki | undefined;
	readonly load: () => Promise<LoadedShiki>;
};

function loadedShiki(): ShikiLoader {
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

// The page's CSP does not allow wasm-unsafe-eval; use Shiki's JavaScript regex engine.
async function importShiki(): Promise<LoadedShiki> {
	const [{ bundledLanguages }, { createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
		import("shiki/langs"),
		import("shiki/core"),
		import("shiki/engine/javascript"),
	]);
	const core = await createHighlighterCore({ themes: [shikiTheme], langs: [], engine: createJavaScriptRegexEngine() });
	return { core, grammars: bundledLanguages, loaded: new Set() };
}

/** Whether Shiki colors `language` (its ids and aliases, lowercase). */
function colors(shiki: LoadedShiki, language: string): language is BundledLanguage {
	return Object.hasOwn(shiki.grammars, language);
}

async function loadGrammar(shiki: LoadedShiki, language: BundledLanguage): Promise<void> {
	await shiki.core.loadLanguage(shiki.grammars[language]);
	shiki.loaded.add(language);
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
			colorer ??= markdownColors(shiki).catch((error: unknown) => {
				colorer = undefined;
				throw error;
			});
			return (await colorer)(code, name);
		}),
	};
}

// Diagram source is the fallback while Pele loads or cannot draw it. Leave it plain rather than fetching Shiki too.
const DIAGRAM_SOURCES = new Set(["mermaid", "mmd"]);

/** Elanor's highlighter for Markdown's code blocks, over the page's Shiki. */
async function markdownColors(shiki: ShikiLoader): Promise<CodeHighlighter> {
	const loaded = await shiki.load();
	// SAFETY: the keys of Shiki's record of languages are its languages.
	const languages = Object.keys(loaded.grammars) as BundledLanguage[];
	return shikiHighlighter<BundledLanguage, GrammarState>(
		async () => ({
			createHighlighter: async () => ({
				loadLanguage: (language) => loadGrammar(loaded, language),
				codeToTokens: (code, options) => loaded.core.codeToTokens(code, options),
			}),
		}),
		languages,
	);
}

/** The code colors' face of the page's Shiki. */
function codeTokenizer(shiki: ShikiLoader): CodeTokenizer {
	return {
		ready: (language) => {
			const loaded = shiki.now();
			if (loaded === undefined) return undefined;
			if (!colors(loaded, language)) return null;
			return loaded.loaded.has(language) ? tokenizer(loaded, language) : undefined;
		},
		load: async (language) => {
			const loaded = await shiki.load();
			if (!colors(loaded, language)) return null;
			await loadGrammar(loaded, language);
			return tokenizer(loaded, language);
		},
	};
}

/** Lines longer than this stay plain, as Elanor's `shikiHighlighter` leaves them: a long minified line stalls Shiki. */
const MAX_LINE_LENGTH = 1000;

function tokenizer(shiki: LoadedShiki, language: BundledLanguage): Tokenize {
	return (code, state) => {
		const options = { lang: language, theme: shikiTheme.name, tokenizeMaxLineLength: MAX_LINE_LENGTH };
		// SAFETY: a state is only ever one this tokenizer answered, Shiki's `GrammarState`.
		const before = state as GrammarState | undefined;
		const { tokens, grammarState } = shiki.core.codeToTokens(
			code,
			before === undefined ? options : { ...options, grammarState: before },
		);
		return { lines: tokens, state: grammarState };
	};
}
