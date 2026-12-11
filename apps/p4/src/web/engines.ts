// Lazy page engines for formulas, diagrams and syntax highlighting. Each grammar loads at its first code block.

import { type CodeHighlighter, type Shiki, shikiHighlighter } from "@earendil-works/elanor-code-themes/shiki";
import { highlighterEngine, katexMath, peleDiagrams } from "@earendil-works/elanor-markdown/engines";
import type { MarkdownEngines } from "@earendil-works/elanor-markdown/react";
import type { BundledLanguage } from "shiki";
import type { GrammarState } from "shiki/core";
import type * as ShikiLanguages from "shiki/langs";

/** Creates the engines shared by texts under the page's Markdown provider. */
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

// Diagram source is the fallback while Pele loads or cannot draw it. Leave it plain rather than fetching Shiki too.
const DIAGRAM_SOURCES = new Set(["mermaid", "mmd"]);

async function shikiColors(): Promise<CodeHighlighter> {
	const { bundledLanguages } = await import("shiki/langs");
	// SAFETY: the keys of Shiki's record of languages are its languages.
	const languages = Object.keys(bundledLanguages) as BundledLanguage[];
	return shikiHighlighter(() => shiki(bundledLanguages), languages);
}

// The page's CSP does not allow wasm-unsafe-eval; use Shiki's JavaScript regex engine.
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
