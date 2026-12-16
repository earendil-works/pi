// Installing (slice 7c §5, decision "Slice 7c's points" (3); slice 12 §5, decision "A plugin is a folder of a
// repository"): a plugin's npm dependencies as coding-agent installs a package's (`npm install` at its package's
// install top, once for every plugin sharing it, without dev dependencies, host peers or lifecycle scripts; the
// command overridable), and new repositories of plugins from git (a shallow clone of a ref) or npm (a packed tarball
// extracted), each staged in a hidden directory of the root, checked as discovery sees it (its problems, overlaps and
// names), then renamed into place. The fetch alone (`fetchPlugin`) writes a repository into a folder of the caller's
// and nothing else, for an app that checks it before anything reads it. Nothing a source supplies reaches git or npm as
// an option: refs, URLs and names starting with `-` are refused, and positional arguments follow `--`. Every command
// runs in a process group of its own, killed with everything it started and awaited when the context aborts
// (`command.ts`).

import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import type { Context } from "../../context/index.ts";
import { isPluginName } from "../../host/staging.ts";
import { runCommand } from "./command.ts";
import {
	discoverPlugins,
	discoverRepository,
	type Plugin,
	type PluginRoot,
	pluginListing,
	type RootContext,
} from "./discover.ts";

/** What installs take: the npm command (`["npm"]` by default, e.g. `["pnpm"]`); git and tar are run as `git`, `tar`. */
export type InstallOptions = { readonly npmCommand?: readonly string[] };

/** What `installPlugin` takes besides the source, the root and the kinds. */
export type InstallPluginOptions = InstallOptions & {
	/** Every root of the app: a new plugin named like one in any of them is refused (`[root]` by default). */
	readonly roots?: readonly PluginRoot[];
};

/** What `fetchPlugin` takes besides the source: the npm command, and the most bytes an npm package may unpack to. */
export type FetchOptions = InstallOptions & {
	/**
	 * The most bytes an npm package's archive may hold decompressed (its entries with their tar headers: the most
	 * extracting it can write, a little more than npm's `unpackedSize`): a larger one is refused before it is extracted.
	 * None: no bound.
	 */
	readonly maxUnpackedBytes?: number;
};

/**
 * What `fetchPlugin` rejects with when it refuses a source by what it holds, before anything of it is written:
 * `unpacked_too_large`, an npm package whose archive holds more than `max` bytes decompressed. Its `reason` is the
 * caller's to tell people in its own words; its message names the package for a log.
 */
export class FetchRefused extends Error {
	readonly reason: "unpacked_too_large";
	readonly max: number;

	constructor(reason: "unpacked_too_large", max: number, message: string) {
		super(message);
		this.name = "FetchRefused";
		this.reason = reason;
		this.max = max;
	}
}

/** Where `installPlugin` installs from: a git repository at a ref (a branch, tag or commit), or an npm package. */
export type PluginSource =
	| { readonly kind: "git"; readonly git: string; readonly ref: string }
	| { readonly kind: "npm"; readonly npm: string; readonly version: string };

/** The install's arguments: production dependencies only, no host peers, no scripts, no audit or funding notes. */
const INSTALL_ARGS = ["install", "--omit=dev", "--legacy-peer-deps", "--ignore-scripts", "--no-audit", "--no-fund"];

/**
 * Installs the dependencies of `plugin`'s package (`npm install --omit=dev --legacy-peer-deps --ignore-scripts
 * --no-audit --no-fund` at its install top: the package's directory, or the workspace top listing it; git dependencies
 * with a ref are npm's), which every plugin sharing that top gets. Rejects with the command's output when it fails,
 * and when `context` aborts (the command is killed). A plugin without a `package.json` (a single-file plugin too) has
 * nothing to install.
 */
export async function installDependencies(
	plugin: Plugin,
	context: Context,
	options: InstallOptions = {},
): Promise<void> {
	if (plugin.package === undefined) throw new Error(`plugin "${plugin.name}" has no package.json`);
	const [command, ...prefix] = npmCommandOf(options);
	const what = `plugin "${plugin.name}": ${command} install`;
	await runCommand(command, [...prefix, ...INSTALL_ARGS], plugin.package.top, what, context);
}

/**
 * Installs a new repository of plugins into `root` from `source`, then its dependencies (once per install top): from
 * git, a shallow clone of the ref into `<root>/<repository name>`; from npm, the packed package extracted into
 * `<root>/<name>` (`<root>/@scope/name` for a scoped one). Its plugins are its `chord.plugins` folders, else itself
 * (discovery's rules). Returns their names. Refused: a source option (`-…`), an invalid name, an existing directory (no
 * updating in place: install another ref, or delete and install), a repository discovery reports a problem in or finds
 * no plugin in, a plugin name another plugin of `options.roots` has (kept or shadowed). `kinds` are the app's facet
 * kinds: the facet files discovery finds, so a repository's plugins are found as the app's discovery finds them. Only
 * what this install created is removed on failure. A caller serializes an install into a root with that root's
 * applies: an apply during it sees the claimed, still empty directory as a broken folder (in a stacked root, a claim of
 * the name).
 */
export async function installPlugin(
	source: PluginSource,
	root: string,
	kinds: readonly string[],
	context: Context,
	options: InstallPluginOptions = {},
): Promise<readonly string[]> {
	const name = targetName(source);
	// The root a repository is discovered as part of.
	const at: RootContext = { root, required: false, kinds };
	await refuseRepositoryRoot(root);
	await removeStaleStaging(root);
	const made = await claim(root, name);
	let staging: string | undefined;
	try {
		// Hidden: discovery skips it while it is staged; in the root: the rename stays on one file system.
		staging = await mkdtemp(join(root, STAGING));
		const staged = join(staging, "package");
		await fetchPlugin(source, staged, context, options);
		await checkRepository(staged, name, made.target, at, options.roots ?? [root], context);
		// The claimed directory is empty: renaming onto it moves the package into place in one step. Windows renames onto
		// no existing directory: there the claim is released first (a concurrent install of the name may then win).
		if (process.platform === "win32") await rmdir(made.target);
		await rename(staged, made.target);
		const { plugins } = await discoverRepository(made.target, name, at, context);
		const tops = new Map<string, Plugin>();
		for (const plugin of plugins) if (plugin.package !== undefined) tops.set(plugin.package.top, plugin);
		for (const plugin of tops.values()) await installDependencies(plugin, context, options);
		return plugins.map((plugin) => plugin.name);
	} catch (error) {
		await rm(made.target, { recursive: true, force: true });
		if (made.scope !== undefined) await rmdir(made.scope).catch(() => {});
		throw error;
	} finally {
		if (staging !== undefined) await rm(staging, { recursive: true, force: true });
	}
}

/**
 * Fetches `source`'s repository into `dir` (made here: its parent must exist, it must not; a relative one from the
 * working directory) and does nothing else: no discovery, no naming, no dependencies, nothing of the repository read or
 * run. From git a shallow fetch of the ref, checked out; from npm the packed package (`npm pack --ignore-scripts`, in a
 * hidden folder beside `dir`, removed after), refused when its archive holds more than `options.maxUnpackedBytes`
 * decompressed (`FetchRefused`, reason `unpacked_too_large`), then extracted. Refused: a source option (`-…`), an invalid package name, an existing `dir` (left as it
 * is). On a failure or an abort (rejecting with the context's reason) the folder it made is removed, every command's
 * process group killed and awaited first.
 */
export async function fetchPlugin(
	source: PluginSource,
	dir: string,
	context: Context,
	options: FetchOptions = {},
): Promise<void> {
	refuseSource(source, "fetchPlugin");
	context.abortSignal?.throwIfAborted();
	const target = resolve(dir);
	// Claimed first: an existing folder refuses the fetch (and of two fetches into one folder one wins) before anything
	// could remove it.
	await mkdir(target);
	try {
		if (source.kind === "git") await clone(source.git, source.ref, target, context);
		else await unpack(source.npm, source.version, target, context, options);
		context.abortSignal?.throwIfAborted();
	} catch (error) {
		await rm(target, { recursive: true, force: true });
		throw error;
	}
}

/**
 * Throws when `root` is one repository (its own `package.json` lists its plugins: a folder put in it is no plugin), or
 * when that `package.json` can't be read (discovery reports such a root, and lists nothing in it).
 */
async function refuseRepositoryRoot(root: string): Promise<void> {
	const own = await pluginListing(root);
	if (own.kind === "invalid") throw new Error(`installPlugin: ${root}: ${own.error}`);
	if (own.kind === "listed") {
		throw new Error(`installPlugin: ${root} is one repository (its package.json lists its plugins)`);
	}
}

/** The prefix of an install's staging directory in a root (hidden: discovery skips it). */
const STAGING = ".chord-install-";

/** How old a staging directory must be to count as left over by a crashed install. */
const STALE_MS = 60 * 60 * 1000;

/** Removes staging directories in `root` an install crashed out of (older than an hour). */
async function removeStaleStaging(root: string): Promise<void> {
	const names = await readdir(root).catch(() => [] as string[]);
	for (const name of names.filter((each) => each.startsWith(STAGING))) {
		const path = join(root, name);
		const info = await stat(path).catch(() => undefined);
		if (info !== undefined && Date.now() - info.mtimeMs > STALE_MS) await rm(path, { recursive: true, force: true });
	}
}

/**
 * The name a source installs as, its folder's path in the root: the repository's name, or the package's (validated)
 * name.
 */
function targetName(source: PluginSource): string {
	refuseSource(source, "installPlugin");
	if (source.kind === "git") {
		const name = basename(source.git.replace(/\/+$/, "")).replace(/\.git$/, "");
		if (name === "" || name.startsWith(".") || name.startsWith("-") || !isPluginName(name)) {
			throw new Error(`installPlugin: "${source.git}" names no repository directory a plugin may be named by`);
		}
		return name;
	}
	if (!isPluginName(source.npm)) throw new Error(`installPlugin: "${source.npm}" can't name a plugin's folder`);
	return source.npm;
}

/**
 * Throws (its message starting `<caller>: `) when a value of `source` could reach git or npm as an option (empty, or
 * starting with `-`), or its npm package name is none.
 */
function refuseSource(source: PluginSource, caller: string): void {
	const option = (value: string, what: string) => {
		if (value === "" || value.startsWith("-")) throw new Error(`${caller}: ${what} "${value}" is refused`);
	};
	if (source.kind === "git") {
		option(source.git, "repository");
		option(source.ref, "ref");
		return;
	}
	option(source.npm, "package");
	option(source.version, "version");
	if (!NPM_NAME.test(source.npm)) throw new Error(`${caller}: "${source.npm}" is not an npm package name`);
}

/** An npm package name, scoped or not. */
const NPM_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

/**
 * Creates `<root>/<name>` (and a scope directory `<root>/@scope` it needs) without `recursive`, so an existing one
 * refuses the install and a concurrent install of the same name loses here; returns what it created.
 */
async function claim(root: string, name: string): Promise<{ readonly target: string; readonly scope?: string }> {
	const target = join(root, name);
	let scope: string | undefined;
	if (name.startsWith("@")) {
		const dir = dirname(target);
		try {
			await mkdir(dir);
			scope = dir;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	try {
		await mkdir(target);
	} catch (error) {
		if (scope !== undefined) await rmdir(scope).catch(() => {});
		if ((error as NodeJS.ErrnoException).code === "EEXIST") {
			throw new Error(`installPlugin: ${target} exists already`);
		}
		throw error;
	}
	return scope === undefined ? { target } : { target, scope };
}

/**
 * Checks the repository staged at `staged` (going to `target`, named `name` in the root): discovery reports no problem
 * in it, finds a plugin, and none of its plugins' names is taken in the app's roots (by a plugin kept or shadowed).
 */
async function checkRepository(
	staged: string,
	name: string,
	target: string,
	at: RootContext,
	roots: readonly PluginRoot[],
	context: Context,
): Promise<void> {
	const { plugins, problems } = await discoverRepository(staged, name, at, context);
	const [problem] = problems;
	if (problem !== undefined)
		throw new Error(`installPlugin: ${problem.path.replace(staged, target)}: ${problem.error}`);
	if (plugins.length === 0) throw new Error(`installPlugin: ${target} holds no plugin`);
	const installed = await discoverPlugins(roots, { kinds: at.kinds }, context);
	// Shadowed plugins too: the install's own empty claim of its directory may shadow a plugin of a later root of its
	// stack, which it would displace.
	const taken = [...installed.plugins, ...installed.shadowed.map(({ plugin }) => plugin)];
	for (const plugin of plugins) {
		const other = taken.find((each) => each.name === plugin.name);
		if (other !== undefined) throw new Error(`installPlugin: plugin "${plugin.name}" is in ${other.dir} already`);
	}
}

/** The npm command of `options`. */
function npmCommandOf(options: InstallOptions): readonly [string, ...string[]] {
	const [command, ...prefix] = options.npmCommand ?? ["npm"];
	if (command === undefined) throw new Error("npmCommand is empty");
	return [command, ...prefix];
}

/** A shallow clone of `ref` (a branch, tag or commit) of `url` into `dir` (empty), detached at it. */
async function clone(url: string, ref: string, dir: string, context: Context): Promise<void> {
	const what = `git clone of ${url} at ${ref}`;
	await runCommand("git", ["init", "--quiet"], dir, what, context);
	await runCommand("git", ["fetch", "--quiet", "--depth", "1", "--", url, ref], dir, what, context);
	await runCommand(
		"git",
		["-c", "advice.detachedHead=false", "checkout", "--quiet", "FETCH_HEAD", "--"],
		dir,
		what,
		context,
	);
}

/**
 * npm package `name` at `version` packed (`npm pack`, its scripts not run) into a hidden folder beside `dir`, refused
 * when its archive holds more than `options.maxUnpackedBytes` decompressed, and extracted into `dir` (empty); the
 * packed folder removed. npm's output is not read: the folder holds the one tarball it packed.
 */
async function unpack(
	name: string,
	version: string,
	dir: string,
	context: Context,
	options: FetchOptions,
): Promise<void> {
	const [command, ...prefix] = npmCommandOf(options);
	const packed = await mkdtemp(join(dirname(dir), ".chord-pack-"));
	try {
		const what = `${command} pack ${name}@${version}`;
		const args = [...prefix, "pack", "--ignore-scripts", "--pack-destination", packed, "--", `${name}@${version}`];
		await runCommand(command, args, packed, what, context);
		const tarballs = (await readdir(packed)).filter((each) => each.endsWith(".tgz"));
		const [tarball] = tarballs;
		if (tarball === undefined || tarballs.length > 1) {
			throw new Error(`${what}: packed ${tarballs.length} tarballs, not one`);
		}
		const file = join(packed, tarball);
		const max = options.maxUnpackedBytes;
		if (max !== undefined && (await archiveSize(file, max, what, context)) > max) {
			throw new FetchRefused("unpacked_too_large", max, `${what}: unpacks to more than ${max} bytes`);
		}
		await runCommand("tar", ["-xzf", file, "--strip-components=1", "-C", dir], packed, `extracting ${name}`, context);
	} finally {
		await rm(packed, { recursive: true, force: true });
	}
}

/** What stops `archiveSize`'s read once past its bound: an intended end, not a failure. */
const PAST_BOUND = new Error("past the bound");

/**
 * The bytes the gzipped archive `file` holds decompressed, read until past `max` (then the count so far): the most
 * extracting it can write, whatever its tar headers say. Rejects naming `what` when it can't be read or isn't gzip, and
 * with the context's reason when that aborts; the file is closed before it settles.
 */
async function archiveSize(file: string, max: number, what: string, context: Context): Promise<number> {
	let total = 0;
	// Told by this flag, not by the rejection: Node 22's pipeline rejects with an AbortError, not with what the stage
	// threw, once that stage ends the read early (Node 26 rejects with what it threw).
	let pastBound = false;
	try {
		// Settles only once every stage finished, the file closed.
		await pipeline(
			createReadStream(file),
			createGunzip(),
			async (archive: AsyncIterable<Buffer>) => {
				for await (const chunk of archive) {
					total += chunk.length;
					if (total > max) {
						pastBound = true;
						throw PAST_BOUND;
					}
				}
			},
			{ signal: context.abortSignal },
		);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		if (!pastBound) {
			const why = error instanceof Error ? error.message : String(error);
			throw new Error(`${what}: the packed archive can't be read: ${why}`, { cause: error });
		}
	}
	return total;
}
