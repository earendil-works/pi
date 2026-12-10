// Dotted names in the `@` source's answers: a name starting with `.` (a dotfile, a dot folder) is one a listing
// usually hides, so a search and a completion step answer every other match before it; a query beginning one
// (`.env`, `src/.config`) asks for them, and then they keep their rank. Not Pi's data folder (`hiddenIn`), which is
// never answered at all.

/**
 * Whether `path` (`/`-separated: relative, or a name alone) is a dotted name or lies in a dot folder; for a query or a
 * start typed: whether it asks for dotted ones.
 */
export function dotted(path: string): boolean {
	return path.startsWith(".") || path.includes("/.");
}
