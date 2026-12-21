// The files a tool's plain output names at a line, as compilers, test runners, stack traces and `grep -n` write them
// (`src/app.ts:12`, `src/app.ts:12:5: error …`, `src/app.ts(12,5)`, `at run (/work/a.js:3:9)`): the output cut into its
// words as written and such paths, which a command's block links to their files at their lines (`FileLinks`, which
// asks the machine first: words that only look like a path never link). A path here holds a separator or a dot and a
// letter, so a time (`12:30`) or a count is none; an address (`https://host:8080/…`) is none either.

/** A part of an output: words as written, or a path at a line (`text` as written, its `path` and `line`). */
export type OutputPart =
	| { readonly kind: "words"; readonly text: string }
	| { readonly kind: "path"; readonly text: string; readonly path: string; readonly line: number };

/**
 * A path, then its line (and column) after a colon or in parentheses. It starts where no path character is before it,
 * a Windows drive letter included, and ends in a word character (not a sentence's dot).
 */
const AT_LINE = /(?<![\w.~/\\@+-])((?:[A-Za-z]:[\\/])?[\w.~/\\@+-]*\w)(?::(\d+)(?::\d+)?|\((\d+)(?:,\d+)?\))/g;

/** What a path holds: a separator or a dot, and a letter. */
const PATH_LIKE = /^(?=.*[./\\])(?=.*[A-Za-z])/;

/** `output` cut into words and paths at a line, in order; one part of words for an output naming none. */
export function outputParts(output: string): readonly OutputPart[] {
	const parts: OutputPart[] = [];
	let from = 0;
	for (const found of output.matchAll(AT_LINE)) {
		const [text, path] = found;
		const line = Number(found[2] ?? found[3]);
		// An address's host after its `//` is no path.
		if (path === undefined || path.startsWith("//") || !PATH_LIKE.test(path) || line < 1) continue;
		if (found.index > from) parts.push({ kind: "words", text: output.slice(from, found.index) });
		parts.push({ kind: "path", text, path, line });
		from = found.index + text.length;
	}
	if (from < output.length || parts.length === 0) parts.push({ kind: "words", text: output.slice(from) });
	return parts;
}
