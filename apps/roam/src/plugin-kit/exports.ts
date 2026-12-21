// What a package's `exports` (a `package.json` field: a trust boundary, anyone's file) exposes, as `pi-roam plugin
// check` judges it, by Node's resolution: an exact subpath wins over a pattern, the pattern with the longest prefix
// before its `*` (then the longest key) over the others, the capture put in at every `*` of the target, conditions
// taken in their order (a `null` excludes only where it is reached), fallback arrays tried in order. A file counts as
// exposed when some consumer's conditions (Node's for `import` and `require`, a browser build's) reach it. What can't
// be resolved is said, never guessed.

/** What a package exposes: its files by path relative to it, the exact targets naming no file, what can't be resolved. */
export type Exposed = {
	readonly files: ReadonlySet<string>;
	readonly missing: readonly string[];
	readonly unresolved: readonly string[];
};

/** How the check reads the package's files: whether a relative path is a file, and the files below a folder. */
export type PackageFiles = {
	isFile(path: string): Promise<boolean>;
	/** The files below `dir` (relative to the package, `""` its top), relative with `/`; `node_modules` and dot folders never entered. */
	below(dir: string): Promise<readonly string[]>;
};

/**
 * The condition sets a consumer resolves with, each importing and requiring: Node at run time (its defaults, with
 * `module-sync` since Node 22.10, and without), and esbuild's builds of the facets (Chord's: the server's and the
 * workers' on platform `node`, the page's on `browser`, both with esbuild's default `module`).
 */
const CONSUMERS: readonly ReadonlySet<string>[] = ["import", "require"].flatMap((kind) => [
	new Set(["node", kind, "module-sync"]),
	new Set(["node", kind]),
	new Set(["node", kind, "module"]),
	new Set(["browser", kind, "module"]),
]);

/** What `exports` (parsed `package.json`'s field, unchecked) exposes, its files read through `files`. */
export async function exposedFiles(exports: unknown, files: PackageFiles): Promise<Exposed> {
	const missing: string[] = [];
	const unresolved: string[] = [];
	const map = subpathMap(exports, unresolved);
	const requests = new Set<string>();
	const exposed = new Set<string>();
	for (const [key, value] of map) {
		const stars = key.split("*").length - 1;
		if (stars > 1) {
			unresolved.push(`${key}: more than one * in a subpath`);
			continue;
		}
		for (const target of leaves(value, key, unresolved)) {
			if (stars === 0) {
				requests.add(key);
				if (!target.includes("*") && !(await files.isFile(target.slice(2)))) missing.push(`${key}: ${target}`);
				continue;
			}
			// A pattern key's fixed target (`"./alias/*": "./own.ts"`): every subpath the key takes reaches it, and no
			// narrower key can take them all (one with a longer prefix or suffix takes only some), so the key's value is
			// judged as it stands. Resolved with `*` as the capture, so a wildcard target selected before it stays one
			// (a capture is never empty: none makes a wildcard spell the fixed target) and only the fixed one equals it.
			if (!target.includes("*")) {
				for (const conditions of CONSUMERS) {
					const path = resolvedTarget(value, "*", conditions)?.path;
					if (path === target.slice(2) && (await files.isFile(path))) exposed.add(path);
				}
				continue;
			}
			for (const capture of await captures(target, files)) requests.add(key.replace("*", capture));
		}
	}
	for (const request of requests)
		for (const conditions of CONSUMERS) {
			const path = resolved(map, request, conditions);
			if (path !== undefined && (await files.isFile(path))) exposed.add(path);
		}
	return { files: exposed, missing, unresolved };
}

/**
 * `exports` as subpaths and their values: a string, an array or a conditions object is the package's `"."`; an object
 * of `.` keys maps subpaths; one mixing both is invalid (Node refuses the package).
 */
function subpathMap(exports: unknown, unresolved: string[]): ReadonlyMap<string, unknown> {
	if (exports === undefined) return new Map();
	if (typeof exports !== "object" || exports === null || Array.isArray(exports)) return new Map([[".", exports]]);
	const keys = Object.keys(exports);
	const dotted = keys.filter((key) => key.startsWith("."));
	if (dotted.length === 0) return new Map([[".", exports]]);
	if (dotted.length !== keys.length) {
		unresolved.push("exports mixes subpaths and conditions: Node refuses it");
		return new Map();
	}
	return new Map(Object.entries(exports));
}

/** Every string target below `value` (conditions and fallbacks walked), each checked to be a relative path. */
function leaves(value: unknown, key: string, unresolved: string[]): string[] {
	if (value === null) return [];
	if (typeof value === "string") {
		if (value.startsWith("./") && !value.endsWith("/") && !value.split("/").includes("..")) return [value];
		unresolved.push(`${key}: ${JSON.stringify(value)}`);
		return [];
	}
	if (Array.isArray(value)) return value.flatMap((each) => leaves(each, key, unresolved));
	if (typeof value === "object") return Object.values(value).flatMap((each) => leaves(each, key, unresolved));
	unresolved.push(`${key}: ${JSON.stringify(value)}`);
	return [];
}

/**
 * The captures pattern target `target` (`./src/*.ts`, `./*\/own.*.ts`) takes from the package's files: one capture put
 * in at every `*`. Only the folder before the first `*` is listed.
 */
async function captures(target: string, files: PackageFiles): Promise<string[]> {
	const path = target.slice(2);
	const before = path.slice(0, path.indexOf("*"));
	const root = before.includes("/") ? before.slice(0, before.lastIndexOf("/")) : "";
	const parts = path.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const pattern = new RegExp(`^${parts[0]}(.+?)${parts.slice(1).join("\\1")}$`);
	const found: string[] = [];
	for (const file of await files.below(root)) {
		const capture = pattern.exec(file)?.[1];
		if (capture !== undefined) found.push(capture);
	}
	return found;
}

/** The file `request` resolves to under `conditions`, relative to the package; none when it isn't exported. */
function resolved(
	map: ReadonlyMap<string, unknown>,
	request: string,
	conditions: ReadonlySet<string>,
): string | undefined {
	if (map.has(request) && !request.includes("*")) return resolvedTarget(map.get(request), "", conditions)?.path;
	let best: { readonly key: string; readonly capture: string } | undefined;
	for (const key of map.keys()) {
		const star = key.indexOf("*");
		if (star === -1 || key.indexOf("*", star + 1) !== -1) continue;
		const [prefix, suffix] = [key.slice(0, star), key.slice(star + 1)];
		if (request.length < key.length || !request.startsWith(prefix) || !request.endsWith(suffix)) continue;
		if (best === undefined || compareKeys(key, best.key) < 0)
			best = { key, capture: request.slice(prefix.length, request.length - suffix.length) };
	}
	return best === undefined ? undefined : resolvedTarget(map.get(best.key), best.capture, conditions)?.path;
}

/** Node's order of pattern keys: the longer prefix before `*` first, then the longer key. */
function compareKeys(a: string, b: string): number {
	const [aBase, bBase] = [a.indexOf("*"), b.indexOf("*")];
	if (aBase !== bBase) return bBase - aBase;
	return b.length - a.length;
}

/**
 * `value`'s resolution with `capture` put in at every `*` under `conditions`, as Node's target resolution: a string a
 * path (relative to the package), `null` excluded (`{ path: undefined }`: the search stops), an array's first item that
 * resolves, a conditions object's first matching key (`default` always) that resolves; `undefined`: no match (the
 * search goes on).
 */
function resolvedTarget(
	value: unknown,
	capture: string,
	conditions: ReadonlySet<string>,
): { readonly path: string | undefined } | undefined {
	if (value === null) return { path: undefined };
	if (typeof value === "string") {
		if (!value.startsWith("./") || value.endsWith("/") || value.split("/").includes("..")) return undefined;
		return { path: value.slice(2).replaceAll("*", capture) };
	}
	if (Array.isArray(value)) {
		for (const each of value) {
			const found = resolvedTarget(each, capture, conditions);
			if (found !== undefined) return found;
		}
		return value.length === 0 ? { path: undefined } : undefined;
	}
	if (typeof value === "object") {
		for (const [condition, each] of Object.entries(value)) {
			if (condition !== "default" && !conditions.has(condition)) continue;
			const found = resolvedTarget(each, capture, conditions);
			if (found !== undefined) return found;
		}
	}
	return undefined;
}
