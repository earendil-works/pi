// Where an import of a file an app's API publishes resolves (`ApiFiles`): the API package's `package.json` `exports`
// entry of the subpath (an exact key, else the pattern with the longest prefix before its `*`), its target picked under
// the files' conditions, then `import` and `default`, as Node picks: the first key of a conditions object that is
// active. Only these imports take the files' conditions; every other resolution of the build is esbuild's own.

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
		return target === undefined ? undefined : join(dir, target.replace("*", matched.star));
	};
}

/** The `exports` entry of `subpath` and what its `*` stands for: the exact key, else the longest matching pattern. */
function matchExport(
	entries: Record<string, unknown>,
	subpath: string,
): { readonly target: unknown; readonly star: string } | undefined {
	if (subpath in entries) return { target: entries[subpath], star: "" };
	let best: { readonly target: unknown; readonly star: string; readonly prefix: number } | undefined;
	for (const [key, target] of Object.entries(entries)) {
		const star = key.indexOf("*");
		if (star === -1) continue;
		const prefix = key.slice(0, star);
		const suffix = key.slice(star + 1);
		if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix) || subpath.length < key.length - 1) continue;
		if (best !== undefined && best.prefix >= prefix.length) continue;
		best = { target, star: subpath.slice(prefix.length, subpath.length - suffix.length), prefix: prefix.length };
	}
	return best;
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
