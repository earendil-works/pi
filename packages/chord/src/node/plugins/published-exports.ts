// Where an import of a file an app's API publishes resolves (`ApiFiles`): the API package's `package.json` `exports`
// entry of the subpath as Node picks it (an exact key, else the most specific matching pattern, Node's
// PATTERN_KEY_COMPARE order: the longest part up to its `*`, then the longest key), every `*` of its target replaced by
// what the pattern's `*` matched, and the target picked under the files' conditions, then `import` and `default`: the
// first key of a conditions object that is active. Only these imports take the files' conditions; every other
// resolution of the build is esbuild's own.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** A published subpath's file (`./v1/notes` of the API package), or `undefined` when its `exports` has none. */
export type PublishedExports = (subpath: string) => string | undefined;

/** The `exports` of the API package in `dir`, resolved under `conditions` (see the file's head). */
export async function publishedExports(dir: string, conditions: readonly string[]): Promise<PublishedExports> {
	// A trust boundary: the API package's own package.json, read once per build.
	const manifest = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as { exports?: unknown };
	const entries = isRecord(manifest.exports) ? manifest.exports : {};
	const active = new Set([...conditions, "import", "default"]);
	return (subpath) => {
		const matched = matchExport(entries, subpath);
		if (matched === undefined) return undefined;
		const target = pick(matched.target, active);
		return target === undefined
			? undefined
			: join(
					dir,
					target.replaceAll("*", () => matched.star),
				);
	};
}

/**
 * The `exports` entry of `subpath` and what its `*` stands for: the exact key, else the most specific pattern with one
 * `*` that matches it with at least one character there (`patternKeyCompare`).
 */
function matchExport(
	entries: Record<string, unknown>,
	subpath: string,
): { readonly target: unknown; readonly star: string } | undefined {
	if (subpath in entries) return { target: entries[subpath], star: "" };
	let best: { readonly key: string; readonly target: unknown; readonly star: string } | undefined;
	for (const [key, target] of Object.entries(entries)) {
		const star = key.indexOf("*");
		if (star === -1 || star !== key.lastIndexOf("*")) continue;
		const prefix = key.slice(0, star);
		const suffix = key.slice(star + 1);
		if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix) || subpath.length < key.length) continue;
		if (best !== undefined && patternKeyCompare(best.key, key) !== 1) continue;
		best = { key, target, star: subpath.slice(prefix.length, subpath.length - suffix.length) };
	}
	return best;
}

/**
 * Node's order of two `exports` keys (PATTERN_KEY_COMPARE): the longer part up to and with the `*` first, a key with a
 * `*` before one without, then the longer key; positive when `b` is the more specific.
 */
function patternKeyCompare(a: string, b: string): number {
	const aStar = a.indexOf("*");
	const bStar = b.indexOf("*");
	const aBase = aStar === -1 ? a.length : aStar + 1;
	const bBase = bStar === -1 ? b.length : bStar + 1;
	if (aBase !== bBase) return aBase > bBase ? -1 : 1;
	if (aStar === -1) return 1;
	if (bStar === -1) return -1;
	if (a.length !== b.length) return a.length > b.length ? -1 : 1;
	return 0;
}

/** A target's file under the active conditions: a path, or a conditions object's first active key, followed. */
function pick(target: unknown, active: ReadonlySet<string>): string | undefined {
	if (typeof target === "string") return target;
	if (!isRecord(target)) return undefined;
	for (const [condition, value] of Object.entries(target)) {
		if (!active.has(condition)) continue;
		const found = pick(value, active);
		if (found !== undefined) return found;
	}
	return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
