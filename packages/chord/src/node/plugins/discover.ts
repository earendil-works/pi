// Discovery (slice 7c §1, slice 12 §2, §4): the plugins under the app's roots, found by listing each root and reading
// only `package.json` files. Each directory at a root's top is a package: the plugins its `chord.plugins` manifest
// lists (decision "`chord.plugins` is a package's manifest of plugins"), else by convention itself when its top has
// facet files, else its subfolders with a `package.json` (a checkout of several), else itself (contracts only). Files
// named `<name>.<kind>.<ext>` at a root's top are single-file plugins grouped by name. Facet files are the ones named
// after the app's facet kinds. Plugins never overlap (a root inside another root's plugin): the earlier root's plugin
// is kept. Nothing parses or runs plugin code.

import type { Dirent } from "node:fs";
import { readdir, readFile, readlink, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Context } from "../../context/index.ts";
import { isPluginName } from "../../host/staging.ts";
import { contentHash } from "./base-inputs.ts";

/** A root plugins are listed in: a path, or a path marked `required` (a plugin of it failing at `load` is fatal). */
export type PluginRoot = string | { readonly path: string; readonly required?: boolean };

/** A plugin on disk: its name, its real directory, its root, its facet files and npm packages. Plain data. */
export type Plugin = {
	readonly name: string;
	/** Its directory's real path (symlinks followed); a single-file plugin's is its root's. */
	readonly dir: string;
	/** The real path of the root it was found in: relative imports between plugins stay within it. */
	readonly root: string;
	/** Whether its root is required: its build, evaluation or setup failing at `load` rejects the load. */
	readonly required: boolean;
	/** A directory with a `package.json`, or files at a root's top (`hello.server.ts`): host packages only, no files. */
	readonly layout: "directory" | "file";
	/** Its facet files by kind, absolute paths; none for a contracts-only plugin. */
	readonly facets: Readonly<Record<string, string>>;
	/** The packages in its `dependencies`: bundled into the facets that import them. */
	readonly dependencies: readonly string[];
	/** The packages in its `chord.external`: kept external in Node builds, loaded from its `node_modules`. */
	readonly external: readonly string[];
};

/**
 * A root, directory or file that is not a plugin, a plugin left out, or a required root missing, and why; with the
 * root it is in (a required root's problems make `plugins.load` reject).
 */
export type DiscoveryProblem = {
	readonly path: string;
	readonly error: string;
	readonly root: string;
	readonly required: boolean;
};

/**
 * What discovery found: the plugins by name, the paths it reported, and every `package.json` it read by path
 * (`ManifestRead`: plugins' own, packages' listing `chord.plugins`, invalid ones, and the ones it looked for in vain
 * where a root's link leads outside the root): what decided the plugins, which the watcher compares a later read with
 * (a change asks for discovery again).
 */
export type Discovery = {
	readonly plugins: readonly Plugin[];
	readonly problems: readonly DiscoveryProblem[];
	readonly manifests: ReadonlyMap<string, ManifestRead>;
};

/**
 * A `package.json` discovery read: the hash of the bytes it read, or missing (looked for in a directory a root's link
 * leads to outside the root, or where such a link leads to nothing: nothing else would see it come), and the root it was
 * read in (a real path).
 */
export type ManifestRead =
	| { readonly kind: "read"; readonly hash: string; readonly root: string }
	| { readonly kind: "missing"; readonly root: string };

/** What discovery takes besides the roots: the app's facet kinds (`["server", "worker", "web", "tui"]`). */
export type DiscoveryOptions = { readonly kinds: readonly string[] };

/**
 * Lists every root: its packages' plugins (by their manifests or by convention) and its single-file plugins. Reported,
 * not plugins: a directory without any `package.json`, an invalid one, name or manifest, two files of one facet kind,
 * a name an earlier root (or an earlier entry of the same root) has already, a plugin inside or around an earlier
 * one's directory (or files); a single-file plugin named like a directory plugin of its root loses to it; a required
 * root that does not exist. A missing root that is not required is empty. Plugins sorted by name.
 */
export async function discoverPlugins(
	roots: readonly PluginRoot[],
	options: DiscoveryOptions,
	context: Context,
): Promise<Discovery> {
	const plugins = new Map<string, Plugin>();
	const problems: DiscoveryProblem[] = [];
	const manifests = new Map<string, ManifestRead>();
	const owners = new PathOwners();
	for (const each of roots) {
		const { path, required } = typeof each === "string" ? { path: each, required: false } : each;
		const listed = await listRoot(path, required === true, options.kinds, context);
		problems.push(...listed.problems);
		// A path two roots reach is the earlier root's, as a plugin two roots name is.
		for (const [manifest, read] of listed.manifests) if (!manifests.has(manifest)) manifests.set(manifest, read);
		for (const plugin of listed.plugins) {
			const error = duplicate(plugin, plugins, owners);
			if (error !== undefined) {
				problems.push({ path: pathOf(plugin), error, root: plugin.root, required: plugin.required });
				continue;
			}
			plugins.set(plugin.name, plugin);
			owners.add(plugin);
		}
	}
	const sorted = [...plugins.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	return { plugins: sorted, problems, manifests };
}

/**
 * The plugins of the package in `dir` (its manifest's folders, or by convention) and its problems, recorded as of
 * `at.root`: what `installPlugin` checks a package with before it moves it into a root.
 */
export async function discoverPackage(dir: string, at: RootContext, context: Context): Promise<Discovery> {
	context.abortSignal?.throwIfAborted();
	const plugins: Plugin[] = [];
	const problems: DiscoveryProblem[] = [];
	const manifests = new Map<string, ManifestRead>();
	for (const each of await packageAt(await realpath(dir), at, manifests)) {
		if (each.kind === "plugin") plugins.push(each.plugin);
		else problems.push({ path: each.path, error: each.error, root: at.root, required: at.required });
	}
	return { plugins, problems, manifests };
}

/** Where a root's plugins are listed from, and what each records: its root's real path, requiredness, the kinds. */
export type RootContext = { readonly root: string; readonly required: boolean; readonly kinds: readonly string[] };

/** The key of `plugin`'s facet of `kind`, `plugin\u0000kind`: how builds and their records of a facet are keyed. */
export function facetKey(plugin: string, kind: string): string {
	return `${plugin}\u0000${kind}`;
}

/** The facets `discovery` found, each by its `facetKey`. */
export function facetKeys(discovery: Discovery): Set<string> {
	const keys = new Set<string>();
	for (const plugin of discovery.plugins) {
		for (const kind of Object.keys(plugin.facets)) keys.add(facetKey(plugin.name, kind));
	}
	return keys;
}

/** Whether two records of one plugin name the same directory, layout and facet files (else its code moved). */
export function sameFiles(before: Plugin, after: Plugin): boolean {
	const files = (plugin: Plugin) => JSON.stringify(Object.entries(plugin.facets).sort());
	return before.dir === after.dir && before.layout === after.layout && files(before) === files(after);
}

/** The facet files' extensions, in no order of preference: two files of one kind are reported. */
export const FACET_EXTENSIONS: readonly string[] = [".ts", ".tsx", ".js", ".mjs"];

/** The plugins of one root, directory plugins first, and its problems. */
async function listRoot(
	path: string,
	required: boolean,
	kinds: readonly string[],
	context: Context,
): Promise<Discovery> {
	const entries = await entriesOf(path);
	if (entries === undefined) {
		const manifests = new Map<string, ManifestRead>();
		if (!required) return { plugins: [], problems: [], manifests };
		const problems = [{ path, error: "the required root does not exist", root: path, required }];
		return { plugins: [], problems, manifests };
	}
	const root = await realpath(path);
	const at = { root, required, kinds };
	const plugins: Plugin[] = [];
	const problems: DiscoveryProblem[] = [];
	const manifests = new Map<string, ManifestRead>();
	for (const dir of entries.dirs) {
		const found = await discoverPackage(dir, at, context);
		plugins.push(...found.plugins);
		problems.push(...found.problems);
		for (const [manifest, read] of found.manifests) manifests.set(manifest, read);
	}
	// A link that leads nowhere (its directory gone): its `package.json` is looked for when it comes back.
	for (const target of entries.dangling) {
		if (!insideDir(root, target)) manifests.set(join(target, "package.json"), { kind: "missing", root });
	}
	const files = singleFilePlugins(entries.files, at);
	problems.push(...files.problems);
	for (const plugin of files.plugins) {
		const directory = plugins.find((each) => each.name === plugin.name);
		if (directory === undefined) plugins.push(plugin);
		else {
			const error = `plugin "${plugin.name}" is in ${directory.dir} already`;
			problems.push({ path: pathOf(plugin), error, root, required });
		}
	}
	return { plugins, problems, manifests };
}

/** A plugin found, or why a directory is none. */
type Found =
	| { readonly kind: "plugin"; readonly plugin: Plugin }
	| { readonly kind: "problem"; readonly path: string; readonly error: string };

/**
 * Why `plugin` loses to one kept already (`plugins` by name, `owners` by path), or `undefined`: its name is taken, or
 * its directory (a single-file plugin: its files) lies inside or around a kept plugin's (overlapping roots). Plugins
 * never overlap, so every path has one owner, for builds and the watcher alike.
 */
function duplicate(plugin: Plugin, plugins: ReadonlyMap<string, Plugin>, owners: PathOwners): string | undefined {
	const other = plugins.get(plugin.name);
	if (other !== undefined) return `plugin "${plugin.name}" is in ${other.dir} already`;
	const overlapped = owners.overlapping(plugin);
	if (overlapped === undefined) return undefined;
	return `plugin "${plugin.name}" overlaps plugin "${overlapped.name}" (${pathOf(overlapped)}): plugins never lie inside one another`;
}

/**
 * The paths of the plugins kept so far: a directory plugin's directory, a single-file plugin's files (single-file
 * plugins share their root, never a file). A check walks the new plugin's paths' ancestors, never the plugins.
 */
class PathOwners {
	/** The kept directory plugins by directory. */
	readonly #directories = new Map<string, Plugin>();
	/** Every proper ancestor of a kept path, with a plugin below it. */
	readonly #above = new Map<string, Plugin>();

	/** A kept plugin one of whose paths lies inside or around one of `plugin`'s (or is it), if any. */
	overlapping(plugin: Plugin): Plugin | undefined {
		for (const path of pathsOf(plugin)) {
			const below = plugin.layout === "directory" ? this.#above.get(path) : undefined;
			if (below !== undefined) return below;
			for (let at = path; ; at = dirname(at)) {
				const owner = this.#directories.get(at);
				if (owner !== undefined) return owner;
				if (at === dirname(at)) break;
			}
		}
		return undefined;
	}

	/** Keeps `plugin`'s paths. */
	add(plugin: Plugin): void {
		if (plugin.layout === "directory") this.#directories.set(plugin.dir, plugin);
		for (const path of pathsOf(plugin)) {
			// An ancestor known already has its own ancestors known too.
			for (let at = dirname(path); !this.#above.has(at); at = dirname(at)) {
				this.#above.set(at, plugin);
				if (at === dirname(at)) break;
			}
		}
	}
}

/** The paths `plugin` owns: its directory, or a single-file plugin's files. */
function pathsOf(plugin: Plugin): readonly string[] {
	return plugin.layout === "directory" ? [plugin.dir] : Object.values(plugin.facets);
}

/** The plugin's path to report: its directory, or a single-file plugin's first facet file. */
function pathOf(plugin: Plugin): string {
	return plugin.layout === "directory" ? plugin.dir : Object.values(plugin.facets)[0]!;
}

/**
 * The directories (by real path) and plain files directly under `path`, in name order; `undefined` when it does not
 * exist. Hidden entries and `node_modules` are not plugins.
 */
async function entriesOf(path: string): Promise<{ dirs: string[]; files: string[]; dangling: string[] } | undefined> {
	let names: string[];
	try {
		names = (await readdir(path)).sort();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
	const dirs: string[] = [];
	const files: string[] = [];
	const dangling: string[] = [];
	for (const name of names) {
		if (name.startsWith(".") || name === "node_modules") continue;
		const entry = join(path, name);
		// `stat` follows a symlink: a linked plugin directory is listed by its real path.
		const info = await stat(entry).catch(() => undefined);
		if (info?.isDirectory() === true) dirs.push(await realpath(entry));
		else if (info?.isFile() === true) files.push(name);
		else if (info === undefined) {
			// A link whose target is gone (a `readlink` of anything else fails).
			const target = await readlink(entry).catch(() => undefined);
			if (target !== undefined) dangling.push(resolve(dirname(entry), target));
		}
	}
	return { dirs, files, dangling };
}

/** A package's `package.json`: missing, unreadable (why), or its value (a trust boundary, checked where it is read). */
type Manifest =
	| { readonly kind: "missing" }
	| { readonly kind: "invalid"; readonly error: string }
	| { readonly kind: "read"; readonly value: unknown };

/**
 * The `package.json` of `dir` (a package of `at`'s root); the hash of the bytes read goes into `read` by its path, also
 * when they do not parse, and a missing one outside the root goes in as missing.
 */
async function manifestOf(dir: string, at: RootContext, read: Map<string, ManifestRead>): Promise<Manifest> {
	const path = join(dir, "package.json");
	let bytes: Buffer;
	try {
		bytes = await readFile(path);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code !== "ENOENT" && code !== "ENOTDIR")
			return { kind: "invalid", error: `package.json: ${(error as Error).message}` };
		// Outside the root (a root's link leads here), nothing but this would see it come: held as missing.
		if (!insideDir(at.root, dir)) read.set(path, { kind: "missing", root: at.root });
		return { kind: "missing" };
	}
	read.set(path, { kind: "read", hash: contentHash(bytes), root: at.root });
	try {
		return { kind: "read", value: JSON.parse(bytes.toString("utf8")) };
	} catch (error) {
		return { kind: "invalid", error: `package.json: ${(error as Error).message}` };
	}
}

/**
 * The plugins of the package in `dir` (a real path): its manifest's folders; without a manifest itself when its top
 * has facet files, else its subfolders with a `package.json`, else itself; without a `package.json` its subfolders
 * with one (a checkout of several), else a problem.
 */
async function packageAt(dir: string, at: RootContext, read: Map<string, ManifestRead>): Promise<Found[]> {
	const manifest = await manifestOf(dir, at, read);
	if (manifest.kind === "invalid") return [{ kind: "problem", path: dir, error: manifest.error }];
	const value = manifest.kind === "read" ? (manifest.value as { chord?: { plugins?: unknown } } | null) : null;
	const listed = value?.chord?.plugins;
	if (listed !== undefined) return manifestPlugins(dir, listed, at, read);
	if (manifest.kind === "read" && (await hasFacetFile(dir, at.kinds))) return [await pluginAt(dir, manifest, at)];
	const inner: Found[] = [];
	for (const sub of (await entriesOf(dir))?.dirs ?? []) {
		const found = await manifestOf(sub, at, read);
		if (found.kind !== "missing") inner.push(await pluginAt(sub, found, at));
	}
	if (inner.length > 0) return inner;
	if (manifest.kind === "read") return [await pluginAt(dir, manifest, at)];
	return [{ kind: "problem", path: dir, error: "no package.json" }];
}

/** Whether `dir`'s top has a facet file of one of `kinds`. */
async function hasFacetFile(dir: string, kinds: readonly string[]): Promise<boolean> {
	const files = new Set(await readdir(dir));
	return kinds.some((kind) => FACET_EXTENSIONS.some((extension) => files.has(`${kind}${extension}`)));
}

/**
 * The plugins `chord.plugins` (`listed`: folders of the package, as paths, globs and `!` exclusions, as pi's
 * `pi.extensions`) of the package in `dir` names: each a folder with a `package.json` (the package itself when listed
 * as `.`). A manifest that is no list of strings, an entry or a link leaving the package, a listed path that is no
 * directory, and a listing of nothing are problems.
 */
async function manifestPlugins(
	dir: string,
	listed: unknown,
	at: RootContext,
	read: Map<string, ManifestRead>,
): Promise<Found[]> {
	const problem = (error: string): Found[] => [
		{ kind: "problem", path: dir, error: `package.json: chord.plugins ${error}` },
	];
	if (!Array.isArray(listed) || !listed.every((each) => typeof each === "string")) {
		return problem("is not a list of plugin folders");
	}
	const entries = listed as readonly string[];
	const excludes = entries.filter((each) => each.startsWith("!")).map((each) => posix(each.slice(1)));
	const folders = new Set<string>();
	for (const entry of entries.filter((each) => !each.startsWith("!"))) {
		const matched = /[*?]/.test(entry) ? await globFolders(dir, posix(entry)) : [resolve(dir, entry)];
		for (const folder of matched) {
			const rest = relative(dir, folder);
			if (rest.startsWith("..") || isAbsolute(rest)) return problem(`"${entry}" leaves the package`);
			if (!excludes.some((exclude) => matchesGlob(posix(rest) || ".", exclude))) folders.add(folder);
		}
	}
	// One plugin inside another's directory would make the outer one's imports of it its own files, not copies.
	const sorted = [...folders].sort();
	for (const inner of sorted) {
		const outer = sorted.find((folder) => insideDir(folder, inner));
		if (outer !== undefined) {
			const listed = (folder: string) => posix(relative(dir, folder)) || ".";
			return problem(`lists "${listed(inner)}" inside the listed "${listed(outer)}"`);
		}
	}
	if (folders.size === 0) return problem("lists no plugin folder");
	const found: Found[] = [];
	for (const folder of sorted) {
		const info = await stat(folder).catch(() => undefined);
		if (info?.isDirectory() !== true) {
			found.push({ kind: "problem", path: folder, error: "listed in chord.plugins, not a directory" });
			continue;
		}
		const real = await realpath(folder);
		const rest = relative(dir, real);
		if (rest.startsWith("..") || isAbsolute(rest)) {
			found.push({ kind: "problem", path: folder, error: "listed in chord.plugins, links out of the package" });
			continue;
		}
		found.push(await pluginAt(real, await manifestOf(real, at, read), at));
	}
	return found;
}

/** `path` with `/` separators and no leading `./` (as manifests and globs write paths). */
function posix(path: string): string {
	return path.split(sep).join("/").replace(/^\.\//, "");
}

/** Whether `path` lies inside directory `dir` (both absolute). */
function insideDir(dir: string, path: string): boolean {
	const rest = relative(dir, path);
	return rest !== "" && !rest.startsWith("..") && !isAbsolute(rest);
}

/**
 * Whether the `/`-separated `path` matches the glob `pattern`: `*` and `?` within one segment, `**` across segments
 * (`node:path`'s `matchesGlob` is experimental in Node 22, Chord's floor); anything else literal.
 */
function matchesGlob(path: string, pattern: string): boolean {
	let source = "";
	for (let at = 0; at < pattern.length; at++) {
		const char = pattern[at]!;
		if (pattern.startsWith("**/", at)) {
			source += "(?:.*/)?";
			at += 2;
		} else if (pattern.startsWith("**", at)) {
			source += ".*";
			at += 1;
		} else if (char === "*") source += "[^/]*";
		else if (char === "?") source += "[^/]";
		else source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`^${source}$`).test(path);
}

/** How deep a glob of `chord.plugins` looks for folders. */
const GLOB_DEPTH = 6;

/** The folders under `dir` (hidden ones and `node_modules` skipped, `GLOB_DEPTH` deep) whose path matches `pattern`. */
async function globFolders(dir: string, pattern: string): Promise<string[]> {
	const found: string[] = [];
	const walk = async (at: string, depth: number): Promise<void> => {
		if (depth > GLOB_DEPTH) return;
		let entries: Dirent[];
		try {
			entries = await readdir(at, { withFileTypes: true });
		} catch {
			return;
		}
		for (const entry of entries) {
			if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") continue;
			const path = join(at, entry.name);
			if (matchesGlob(posix(relative(dir, path)), pattern)) found.push(path);
			await walk(path, depth + 1);
		}
	};
	await walk(dir, 1);
	return found;
}

/** The plugin in `dir` (its real path) with its `package.json` read as `manifest`, or why it is none. */
async function pluginAt(dir: string, manifest: Manifest, at: RootContext): Promise<Found> {
	const problem = (error: string): Found => ({ kind: "problem", path: dir, error });
	if (manifest.kind === "missing") return problem("no package.json");
	if (manifest.kind === "invalid") return problem(manifest.error);
	// A trust boundary: a plugin's own `package.json`.
	const { name, dependencies, chord } = (manifest.value ?? {}) as {
		readonly name?: unknown;
		readonly dependencies?: unknown;
		readonly chord?: { readonly external?: unknown };
	};
	if (typeof name !== "string" || !isPluginName(name)) {
		return problem(`package.json: ${JSON.stringify(name)} is not a valid plugin name`);
	}
	const external = chord?.external ?? [];
	if (!Array.isArray(external) || !external.every((each) => typeof each === "string")) {
		return problem("package.json: chord.external is not a list of package names");
	}
	const files = new Set(await readdir(dir));
	const facets: Record<string, string> = {};
	for (const kind of at.kinds) {
		const named = FACET_EXTENSIONS.map((extension) => `${kind}${extension}`).filter((file) => files.has(file));
		if (named.length > 1) return problem(`two ${kind} facets: ${named.join(", ")}`);
		if (named.length === 1) facets[kind] = join(dir, named[0]!);
	}
	const packages = typeof dependencies === "object" && dependencies !== null ? Object.keys(dependencies) : [];
	const plugin: Plugin = {
		name,
		dir,
		root: at.root,
		required: at.required,
		layout: "directory",
		facets,
		dependencies: packages,
		external,
	};
	return { kind: "plugin", plugin };
}

/**
 * The single-file plugins among a root's top files: `<name>.<kind>.<ext>` with `<kind>` one of the app's kinds and
 * `<ext>` a facet extension, grouped by `<name>` (an unscoped plugin name, else reported; two files of one kind
 * reported). Other files are not plugins.
 */
function singleFilePlugins(
	files: readonly string[],
	at: RootContext,
): { readonly plugins: readonly Plugin[]; readonly problems: readonly DiscoveryProblem[] } {
	const groups = new Map<string, Map<string, string[]>>();
	for (const file of files) {
		const parsed = singleFileName(file, at.kinds);
		if (parsed === undefined) continue;
		const kinds = groups.get(parsed.name) ?? new Map<string, string[]>();
		groups.set(parsed.name, kinds);
		kinds.set(parsed.kind, [...(kinds.get(parsed.kind) ?? []), file]);
	}
	const plugins: Plugin[] = [];
	const problems: DiscoveryProblem[] = [];
	for (const [name, kinds] of groups) {
		const first = join(at.root, [...kinds.values()][0]![0]!);
		if (!isPluginName(name) || name.startsWith("@")) {
			problems.push({ path: first, error: `"${name}" is not a valid unscoped plugin name`, ...rootOf(at) });
			continue;
		}
		const twice = [...kinds].find(([, named]) => named.length > 1);
		if (twice !== undefined) {
			problems.push({ path: first, error: `two ${twice[0]} facets: ${twice[1].join(", ")}`, ...rootOf(at) });
			continue;
		}
		const facets = Object.fromEntries([...kinds].map(([kind, [file]]) => [kind, join(at.root, file!)]));
		const record = { root: at.root, required: at.required, dependencies: [], external: [] };
		plugins.push({ name, dir: at.root, layout: "file", facets, ...record });
	}
	return { plugins, problems };
}

/** The plugin name and kind of a single-file plugin's file name (`hello.server.ts`), or `undefined` for another file. */
function singleFileName(
	file: string,
	kinds: readonly string[],
): { readonly name: string; readonly kind: string } | undefined {
	const extension = FACET_EXTENSIONS.find((each) => file.endsWith(each));
	if (extension === undefined) return undefined;
	const stem = file.slice(0, -extension.length);
	const dot = stem.lastIndexOf(".");
	if (dot <= 0) return undefined;
	const kind = stem.slice(dot + 1);
	return kinds.includes(kind) ? { name: stem.slice(0, dot), kind } : undefined;
}

/** A problem's root fields for a root's context. */
function rootOf(at: RootContext): { readonly root: string; readonly required: boolean } {
	return { root: at.root, required: at.required };
}
