// What a package's `exports` (a `package.json` field: a trust boundary, anyone's file) exposes, as `p4 plugin check`
// judges it: each subpath with its targets (conditions and fallbacks flattened), literal targets checked against the
// files present, patterns (`"./*": "./src/*.ts"`) resolved against them, `null` exclusions honoured. What it can't
// resolve is said, never guessed.

/** What a package exposes: its files by path relative to it, the targets naming no file, and what can't be resolved. */
export type Exposed = {
	readonly files: ReadonlySet<string>;
	readonly missing: readonly string[];
	readonly unresolved: readonly string[];
};

/**
 * What `exports` (parsed `package.json`'s field, unchecked) exposes, given the package's files (`files`: relative
 * paths with `/`, `node_modules` left out).
 */
export function exposedFiles(exports: unknown, files: ReadonlySet<string>): Exposed {
	const entries = subpathEntries(exports);
	const excluded = entries.filter((entry) => entry.target === null).map((entry) => entry.subpath);
	const exposed = new Set<string>();
	const missing: string[] = [];
	const unresolved: string[] = [];
	for (const { subpath, target } of entries) {
		if (target === null) continue;
		if (typeof target !== "string" || !target.startsWith("./") || target.endsWith("/")) {
			unresolved.push(`${subpath}: ${JSON.stringify(target)}`);
			continue;
		}
		const path = target.slice(2);
		if (!path.includes("*")) {
			if (files.has(path)) exposed.add(path);
			else missing.push(`${subpath}: ${target}`);
			continue;
		}
		const pattern = wildcard(path);
		for (const file of files) {
			const star = pattern.exec(file)?.[1];
			if (star === undefined) continue;
			const named = subpath.replace("*", star);
			if (!excluded.some((exclusion) => wildcard(exclusion).test(named))) exposed.add(file);
		}
	}
	return { files: exposed, missing, unresolved };
}

/** One subpath's target: a path, `null` (excluded), or a value no resolution reads (kept to be reported). */
type SubpathEntry = { readonly subpath: string; readonly target: unknown };

/**
 * `exports` as subpaths and their targets: a string or an array or a conditions object is the package's `"."`; an
 * object of `./` keys maps subpaths; conditions (nested objects) and fallbacks (arrays) are flattened to every target.
 */
function subpathEntries(exports: unknown): SubpathEntry[] {
	if (exports === undefined) return [];
	const subpaths =
		typeof exports === "object" &&
		exports !== null &&
		!Array.isArray(exports) &&
		Object.keys(exports).some((key) => key.startsWith("."))
			? Object.entries(exports)
			: [[".", exports] as const];
	return subpaths.flatMap(([subpath, value]) => targetsOf(value).map((target) => ({ subpath, target })));
}

/** Every target of an export's value: itself, each fallback's, each condition's. */
function targetsOf(value: unknown): unknown[] {
	if (Array.isArray(value)) return value.flatMap(targetsOf);
	if (typeof value === "object" && value !== null) return Object.values(value).flatMap(targetsOf);
	return [value];
}

/** `text` with its one `*` matching any characters (captured), everything else literal, whole. */
function wildcard(text: string): RegExp {
	const [before, after] = text.split("*") as [string, string | undefined];
	const literal = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(after === undefined ? `^${literal(before)}$` : `^${literal(before)}(.+)${literal(after)}$`);
}
