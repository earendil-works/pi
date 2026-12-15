// Installing (slice 7c §5, decision "Slice 7c's points" (3); slice 12 §5, decision "A plugin is a folder of a
// repository"): a plugin's npm dependencies as coding-agent installs a package's (`npm install` at its package's
// install top, once for every plugin sharing it, without dev dependencies, host peers or lifecycle scripts; the
// command overridable), and new repositories of plugins from git (a shallow clone of a ref) or npm (a packed tarball
// extracted), each staged in a hidden directory of the root, checked as discovery sees it (its problems, overlaps and
// names), then renamed into place. The fetch alone (`fetchPlugin`) writes a repository into a folder of the caller's
// and nothing else, for an app that checks it before anything reads it. Nothing a source supplies reaches git or npm as
// an option: refs, URLs and names starting with `-` are refused, and positional arguments follow `--`. Every command
// runs in a process group of its own, killed with everything it started and awaited when the context aborts.

import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { Context } from "../../context/index.ts";
import { isPluginName } from "../../host/staging.ts";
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
	 * The most bytes an npm package's entries may hold extracted (its `unpackedSize`, as `npm pack` reports it): a larger
	 * one is refused before it is extracted. None: no bound.
	 */
	readonly maxUnpackedBytes?: number;
};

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
	await run(command, [...prefix, ...INSTALL_ARGS], plugin.package.top, context, what);
}

/**
 * Installs a new repository of plugins into `root` from `source`, then its dependencies (once per install top): from
 * git, a shallow clone of the ref into `<root>/<repository name>`; from npm, the packed package extracted into
 * `<root>/<name>` (`<root>/@scope/name` for a scoped one). Its plugins are its `chord.plugins` folders, else itself
 * (discovery's rules). Returns their names. Refused: a source option (`-…`), an invalid name, an existing directory (no
 * updating in place: install another ref, or delete and install), a repository discovery reports a problem in or finds
 * no plugin in, a plugin name another plugin of `options.roots` has. `kinds` are the app's facet kinds: the facet
 * files discovery finds, so a repository's plugins are found as the app's discovery finds them. Only what this install
 * created is removed on failure.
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
 * Fetches `source`'s repository into `dir` (made here: its parent must exist, it must not) and does nothing else: no
 * discovery, no naming, no dependencies, nothing of the repository read or run. From git a shallow fetch of the ref,
 * checked out; from npm the packed package (`npm pack --ignore-scripts`), refused when its `unpackedSize` exceeds
 * `options.maxUnpackedBytes`, then extracted (the tarball in a hidden folder beside `dir`, removed after). Refused: a
 * source option (`-…`), an invalid package name. On failure or abort `dir` is removed, every command's process group
 * killed and awaited first.
 */
export async function fetchPlugin(
	source: PluginSource,
	dir: string,
	context: Context,
	options: FetchOptions = {},
): Promise<void> {
	refuseOptions(source, "fetchPlugin");
	try {
		if (source.kind === "git") await clone(source.git, source.ref, dir, context);
		else await unpack(source.npm, source.version, dir, context, options);
	} catch (error) {
		await rm(dir, { recursive: true, force: true });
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
	refuseOptions(source, "installPlugin");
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
function refuseOptions(source: PluginSource, caller: string): void {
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
 * in it, finds a plugin, and none of its plugins' names is taken in the app's roots.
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
	for (const plugin of plugins) {
		const other = installed.plugins.find((each) => each.name === plugin.name);
		if (other !== undefined) throw new Error(`installPlugin: plugin "${plugin.name}" is in ${other.dir} already`);
	}
}

/** The npm command of `options`. */
function npmCommandOf(options: InstallOptions): readonly [string, ...string[]] {
	const [command, ...prefix] = options.npmCommand ?? ["npm"];
	if (command === undefined) throw new Error("npmCommand is empty");
	return [command, ...prefix];
}

/**
 * Runs `command` in `cwd`, in a process group of its own; answers its standard output. Rejects naming `what` with the
 * end of its output (at most `OUTPUT_TAIL` characters) when it fails, and when `context` aborts: then the group (the
 * command and everything it started that stayed in it) is killed and its end awaited first.
 */
async function run(
	command: string,
	args: readonly string[],
	cwd: string,
	context: Context,
	what: string,
): Promise<string> {
	const signal = context.abortSignal;
	signal?.throwIfAborted();
	const child = spawn(command, args, {
		cwd,
		stdio: ["ignore", "pipe", "pipe"],
		// A group of its own (POSIX), so an abort reaches what the command started (npm's git, node-gyp, tar).
		detached: process.platform !== "win32",
		// Never a prompt for credentials: an install runs unattended. GIT_TERMINAL_PROMPT stops only git's own prompt; ssh,
		// which git runs for ssh URLs, asks for a passphrase on the terminal itself unless in batch mode. A GIT_SSH_COMMAND
		// of the user's is kept: it may be needed to reach the host at all.
		env: {
			...process.env,
			GIT_TERMINAL_PROMPT: "0",
			GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? "ssh -o BatchMode=yes",
		},
	});
	let output = "";
	let stdout = "";
	const keep = (chunk: Buffer) => {
		output = (output + chunk.toString()).slice(-OUTPUT_TAIL);
	};
	child.stdout.on("data", (chunk: Buffer) => {
		keep(chunk);
		stdout += chunk.toString();
	});
	child.stderr.on("data", keep);
	const kill = () => killGroup(child);
	signal?.addEventListener("abort", kill, { once: true });
	try {
		const code = await new Promise<number | null>((resolve, reject) => {
			child.on("error", reject);
			child.on("close", resolve);
		});
		if (signal?.aborted === true) {
			throw Object.assign(new Error("The operation was aborted", { cause: signal.reason }), { name: "AbortError" });
		}
		if (code !== 0) throw new Error(`${what} failed (exit ${code}): ${output.trim()}`);
		return stdout;
	} finally {
		signal?.removeEventListener("abort", kill);
	}
}

/** The most characters of a command's output a failure names (its end: where a tool says what went wrong). */
const OUTPUT_TAIL = 64 * 1024;

/**
 * Kills `child`'s process group (its process tree on Windows, through `taskkill`); its `close` follows once every
 * process holding its output is gone.
 */
function killGroup(child: ChildProcess): void {
	if (child.pid === undefined) return;
	if (process.platform === "win32") {
		spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" }).on("error", () => child.kill());
		return;
	}
	try {
		// A negative pid names the group.
		process.kill(-child.pid, "SIGKILL");
	} catch {
		// The group is gone already.
	}
}

/** A shallow clone of `ref` (a branch, tag or commit) of `url` into `dir` (made), detached at it. */
async function clone(url: string, ref: string, dir: string, context: Context): Promise<void> {
	await mkdir(dir);
	const what = `git clone of ${url} at ${ref}`;
	await run("git", ["init", "--quiet"], dir, context, what);
	await run("git", ["fetch", "--quiet", "--depth", "1", "--", url, ref], dir, context, what);
	await run("git", ["-c", "advice.detachedHead=false", "checkout", "--quiet", "FETCH_HEAD", "--"], dir, context, what);
}

/** One packed tarball as `npm pack --json` describes it: its file and the bytes its entries hold extracted. */
type Packed = { readonly filename: string; readonly unpackedSize?: number };

/** What `npm pack --json` prints: a list of the packed tarballs (npm 11 and earlier), or them by package name. */
type PackOutput = Packed[] | Readonly<Record<string, Packed | undefined>>;

/**
 * npm package `name` at `version` packed (`npm pack`, its scripts not run) into a folder beside `dir`, refused when it
 * unpacks to more than `options.maxUnpackedBytes`, and extracted into `dir` (made); the packed folder removed.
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
		const args = [
			...prefix,
			"pack",
			"--json",
			"--ignore-scripts",
			"--pack-destination",
			packed,
			"--",
			`${name}@${version}`,
		];
		// npm's own output (a trust boundary: its shape is npm's): the packed tarballs, a list up to npm 11, an object keyed
		// by package name from npm 12.
		const output = JSON.parse(await run(command, args, packed, context, what)) as PackOutput;
		const tarball = Array.isArray(output) ? output[0] : output[name];
		if (tarball === undefined) throw new Error(`${what}: packed nothing`);
		const max = options.maxUnpackedBytes;
		if (max !== undefined) {
			const size = tarball.unpackedSize;
			if (typeof size !== "number") throw new Error(`${what}: npm gave no unpacked size`);
			if (size > max) throw new Error(`${what}: unpacks to ${size} bytes, more than ${max}`);
		}
		await mkdir(dir);
		const file = join(packed, basename(tarball.filename));
		await run("tar", ["-xzf", file, "--strip-components=1", "-C", dir], packed, context, `extracting ${name}`);
	} finally {
		await rm(packed, { recursive: true, force: true });
	}
}
