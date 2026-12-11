// The page's Markdown engines (`MarkdownEnginesProvider` around the page, `page.tsx`): KaTeX draws formulas, Pele
// Mermaid diagrams, Shiki colors code in Elanor's code theme. Each library is a lazy chunk of the base bundle (a
// literal `import()`), fetched the first time a text needs it; Shiki fetches its list of languages with its core, and
// each language's grammar the first time code in it comes. A page whose texts have no formula, diagram or code fetches
// none of them. Shiki runs on its JavaScript regex engine: the page's CSP has no `'wasm-unsafe-eval'` for its
// WebAssembly one.

import { type CodeHighlighter, type Shiki, shikiHighlighter } from "@earendil-works/elanor-code-themes/shiki";
import { highlighterEngine, katexMath, peleDiagrams } from "@earendil-works/elanor-markdown/engines";
import type { MarkdownEngines } from "@earendil-works/elanor-markdown/react";
import type { BundledLanguage } from "shiki";
import type { GrammarState } from "shiki/core";
import type * as ShikiLanguages from "shiki/langs";

/** The page's engines: made once, every text shares what they loaded and drew. */
export function markdownEngines(): MarkdownEngines {
	let colors: Promise<CodeHighlighter> | undefined;
	return {
		math: katexMath(async () => (await import("katex")).default),
		diagram: peleDiagrams(() => import("pele/lazy")),
		highlighter: highlighterEngine(async (code, language) => {
			// Shiki's IDs and aliases are lowercase; a fence may write `TypeScript`.
			const name = language.toLowerCase();
			if (DIAGRAM_SOURCES.has(name)) return null;
			// A failed load is tried again by the next code, as Elanor's engines do for KaTeX and Pele.
			colors ??= shikiColors().catch((error: unknown) => {
				colors = undefined;
				throw error;
			});
			return (await colors)(code, name);
		}),
	};
}

/**
 * The languages of a diagram's source, which stays plain: Elanor's `Diagram` shows its source as code until Pele drew
 * it (and when Pele can't), and coloring it would fetch Shiki for every diagram.
 */
const DIAGRAM_SOURCES = new Set(["mermaid", "mmd"]);

/** Shiki's highlighter in Elanor's theme for every language Shiki knows, by its ID or an alias (`ts`, `sh`). */
async function shikiColors(): Promise<CodeHighlighter> {
	const { bundledLanguages } = await import("shiki/langs");
	// SAFETY: the keys of Shiki's record of languages are its languages.
	const languages = Object.keys(bundledLanguages) as BundledLanguage[];
	return shikiHighlighter(() => shiki(bundledLanguages), languages);
}

/** What `shikiHighlighter` uses of Shiki: its core on the JavaScript regex engine, each grammar from `grammars`. */
async function shiki(grammars: typeof ShikiLanguages.bundledLanguages): Promise<Shiki<BundledLanguage, GrammarState>> {
	const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
		import("shiki/core"),
		import("shiki/engine/javascript"),
	]);
	return {
		createHighlighter: async (options) => {
			const core = await createHighlighterCore({ ...options, engine: createJavaScriptRegexEngine() });
			return {
				loadLanguage: (language) => core.loadLanguage(grammars[language]),
				codeToTokens: (code, options) => core.codeToTokens(code, options),
			};
		},
	};
}
