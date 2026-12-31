// A source's target fetched into an owned copy and checked without running anything of it: the preview before trust
// (target §21, "Plugin sources"). The fetch ends before anything reads the copy; the walk accepts it (regular files and
// folders only, bounded); only then does discovery read it, and Pi Roam its manifests, makers and package files.
// Nothing of the package runs and no dependency is installed: that happens once the owner confirmed (`submit`).

import { lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { FetchRefused, fetchPlugin, type Plugin } from "@earendil-works/chord/plugins";
import {
	type Artifact,
	type PluginManifest,
	type PluginName,
	type PluginOrigin,
	type PluginSourceKey,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { hostDependencyIn } from "../host-packages.ts";
import { readPluginFile } from "../plugin-files.ts";
import { pluginTsName, readManifest, reservedName } from "../plugin-manifest.ts";
import { discoverOneRepository } from "../repository-discovery.ts";
import { CommandFailed, METADATA_MS, runCommand } from "./commands.ts";
import { COPY_MARK, COPY_PACKAGE, writeCopyRecord } from "./disk.ts";
import { pinnedSpec } from "./effective.ts";
import { lsRemote, npmView } from "./registry.ts";
import {
	folderKind,
	type GitWant,
	gitAddress,
	parseSource,
	requestOf,
	type SourceSpec,
	sourceKey,
	sourceLabel,
	symlinkName,
} from "./source.ts";
import { npmCandidates, npmViewWant, offerNeeds, PI_ROAM_PACKAGE, peerRangeFits, piRoamPeerRange } from "./versions.ts";

/** A plugin of a staged source as the preview shows it, by its final Chord name. */
export type StagedPlugin = {
	/** Its folder's path inside the repository ("" for a repository that is one plugin). */
	readonly path: string;
	/** Its Chord name once published: `<link>` or `<link>/<path>`. */
	readonly chordName: string;
	/** Its real folder in the copy (or the folder source). */
	readonly dir: string;
	/** Its facet kinds as discovery found them, sorted. */
	readonly facets: readonly string[];
	readonly manifest: PluginManifest;
	readonly requires: readonly PluginName[];
	/**
	 * Chord's record of it as discovered under its final name (its root a scratch one: the base's check puts its own).
	 */
	readonly plugin: Plugin;
};

/** A source fetched and checked (or a folder source read and checked), waiting for a submission. */
export type Staged = {
	readonly kind: "staged";
	readonly source: PluginSourceKey;
	/** The lossless request it was staged for. */
	readonly request: string;
	readonly label: string;
	readonly artifact: Artifact;
	/** The name its symlink has in the sources root. */
	readonly link: string;
	/** Its copy's id in the copies folder; none for a folder source. */
	readonly copy: string | undefined;
	readonly plugins: readonly StagedPlugin[];
	/** Each package's Pi Roam peer range as declared (none: undefined), checked again when it is published. */
	readonly peers: readonly { readonly package: string; readonly range: string | undefined }[];
	/** The plugins its plugins require that are off now: what its install may turn on. */
	readonly offered: readonly PluginName[];
	/** The `pi.json` generation and the record's revision it was staged against. */
	readonly against: { readonly generation: number | undefined; readonly revision: number };
	readonly warnings: readonly string[];
	/** Whether a package declares `chord.external` modules (a native module: an update needs a restart). */
	readonly external: boolean;
	/** Whether it is pinned: an npm version, a git tag or commit (a ref written alone as it resolved). */
	readonly pinned: boolean;
};

/** A staging's outcome: staged, refused (a check), or failed (npm, git, tar, a deadline). */
export type StageResult =
	| Staged
	| { readonly kind: "refused"; readonly why: string }
	| { readonly kind: "failed"; readonly why: string };

/** What a staging reads of the running Pi. */
export type StagingContext = {
	/** The running Pi Roam's version, which a package's Pi Roam peer range must admit. */
	readonly version: string;
	/** The app's facet kinds. */
	readonly kinds: readonly string[];
	/** The packages a plugin's dependencies must not name: `@earendil-works/pi-roam` and the hosts' packages. */
	readonly hostPackages: ReadonlySet<string>;
	/** The copies folder (`<data>/plugin-copies`). */
	readonly copies: string;
	/** How npm runs (`[node, npm-cli.js]`); undefined where this Pi Roam has no npm. */
	readonly npm: readonly string[] | undefined;
	/** The real paths of every plugin root, and of every plugin discovered now. */
	readonly roots: readonly string[];
	readonly pluginDirs: readonly string[];
	/** The server user's home, for labels. */
	readonly home: string;
	/** Whether the device policy admits a source. */
	admits(source: PluginSourceKey): boolean;
	/** The `pi.json` generation and the record's revision the source is staged against: the list as the staging began. */
	readonly against: { readonly generation: number | undefined; readonly revision: number };
	/** Whether a plugin is on, off, or not there now. */
	stateOf(name: PluginName): "on" | "off" | "missing";
	/** Writes a line to the server's log (a command's output; never an answer). */
	log(line: string): void;
	/** Whether each tool a staging runs (`git`, `tar`) is installed, as told once per server. */
	readonly tools: Map<string, boolean>;
	/** A copy folder is made (before anything is fetched into it), and one a failed staging removed. */
	copyMade(id: string): void;
	copyGone(id: string): void;
};

/** How long a fetch may take (`npm pack` and its extraction, or a git fetch at one ref): a large repository. */
const FETCH_MS = 10 * 60_000;

/** The most entries and bytes a fetched tree may hold, walked before anything reads it: a hostile archive refused. */
const MAX_ENTRIES = 100_000;
const MAX_BYTES = 256 * 1024 * 1024;

/** The most bytes a local git step (init, checkout, rev-parse) may print. */
const GIT_MAX = 1024 * 1024;

/** The most bytes of a package's `package.json` read: one past it is refused. */
const PACKAGE_JSON_MAX = 1024 * 1024;

/**
 * Resolves and fetches `request` (lossless text; exactly `target` when given: a recorded artifact), then checks it,
 * against the running Pi: nothing of it runs and no dependency is installed. A folder source is read in place. A
 * refusal or failure leaves no copy.
 */
export async function stage(
	request: string,
	target: Artifact | undefined,
	pi: StagingContext,
	context: Context,
): Promise<StageResult> {
	const spec = parseSource(request, undefined);
	if (spec.kind === "refused") return spec;
	const source = sourceKey(spec);
	const label = sourceLabel(spec, pi.home);
	if (!pi.admits(source)) return { kind: "refused", why: `${label}: not allowed by device policy` };
	// The lossless request (what is stored and compared), whatever spelling the caller gave.
	const at: Staging = { spec, source, label, request: requestOf(spec), pi, context, copy: undefined };
	try {
		return await stageSpec(at, target);
	} catch (error) {
		if (at.copy !== undefined) {
			await discardCopy(pi.copies, at.copy, pi.log);
			pi.copyGone(at.copy);
		}
		if (error instanceof Refusal) return { kind: "refused", why: `${label}: ${error.message}` };
		if (error instanceof CommandFailed) {
			pi.log(`plugin sources: ${label}: ${error.message}\n${error.output}`);
			return { kind: "failed", why: `${label}: ${error.message}` };
		}
		throw error;
	}
}

/**
 * The plugins of `request`'s repository at `dir` (a copy on disk, or a folder) as they will be published under its link:
 * what the candidate check judges of a change that links what is there without a staging (a pending update's copy, an
 * approved copy back, a folder come back); why not, when the selection would refuse one of them.
 */
export async function linkedPlugins(
	request: string,
	label: string,
	dir: string,
	origin: PluginOrigin,
	pi: StagingContext,
	context: Context,
): Promise<
	| { readonly kind: "plugins"; readonly plugins: readonly StagedPlugin[] }
	| { readonly kind: "refused"; readonly why: string }
> {
	const spec = parseSource(request, undefined);
	if (spec.kind === "refused") return spec;
	const source = sourceKey(spec);
	const at: Staging = { spec, source, label, request, pi, context, copy: undefined };
	const link = symlinkName(source);
	try {
		const { plugins: found, problems } = await discoverOneRepository(dir, pi.kinds, context, link);
		const [problem] = problems;
		if (problem !== undefined) throw new Refusal(`${relative(dir, problem.path) || "."}: ${problem.error}`);
		const plugins: StagedPlugin[] = [];
		for (const plugin of found) plugins.push(await readPlugin(plugin, link, origin, [], at));
		return { kind: "plugins", plugins };
	} catch (error) {
		if (error instanceof Refusal) return { kind: "refused", why: `${label}: ${error.message}` };
		throw error;
	}
}

/**
 * Deletes copy `id`, which nobody runs. Never rejects: one that can't be deleted (its files busy) is told to `log` and
 * left to the next start's sweep, and holds back neither the copies after it nor why it goes.
 */
export async function discardCopy(copies: string, id: string, log: (line: string) => void): Promise<void> {
	try {
		await rm(join(copies, id), { recursive: true, force: true });
	} catch (error) {
		log(
			`plugin sources: copy ${id} left for the next start: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

/** A refusal of a check: the source stays out, nothing kept. */
class Refusal extends Error {}

/** One staging's inputs, and the copy it made (deleted if it ends otherwise than staged). */
type Staging = {
	readonly spec: SourceSpec;
	readonly source: PluginSourceKey;
	readonly label: string;
	readonly request: string;
	readonly pi: StagingContext;
	readonly context: Context;
	copy: string | undefined;
};

/** Stages `at`'s source by its kind. */
async function stageSpec(at: Staging, target: Artifact | undefined): Promise<Staged> {
	const { spec } = at;
	switch (spec.kind) {
		case "npm":
			return stageNpm(at, spec, target?.kind === "npm" ? target.version : undefined);
		case "git":
			return stageGit(at, spec, target?.kind === "git" ? target : undefined);
		case "dir":
			return stageFolder(at, spec.path);
	}
}

/** An npm source: its version resolved (or the recorded one), packed and extracted, walked, read. */
async function stageNpm(
	at: Staging,
	spec: Extract<SourceSpec, { kind: "npm" }>,
	recorded: string | undefined,
): Promise<Staged> {
	const { pi, context } = at;
	const npm = pi.npm;
	if (npm === undefined) throw new Refusal("npm isn't available to this Pi");
	await requireTool("tar", pi, context);
	const version = recorded ?? (spec.want.kind === "version" ? spec.want.version : await resolveNpm(at, spec, npm));
	const dir = await newCopy(at);
	try {
		await fetchPlugin({ kind: "npm", npm: spec.name, version }, dir, withDeadline(FETCH_MS, context), {
			npmCommand: npm,
			maxUnpackedBytes: MAX_BYTES,
		});
	} catch (error) {
		throw fetchFailure(error, `fetching ${spec.name}@${version}`, context);
	}
	await walk(dir, context);
	const top = await packageJson(dir);
	if (top.name !== spec.name || top.version !== version) {
		throw new Refusal(`the registry gave ${String(top.name)}@${String(top.version)}, not ${spec.name}@${version}`);
	}
	return finish(at, dir, { kind: "npm", name: spec.name, version }, "installed");
}

/** The newest version `npm view` offers within the source's want whose Pi Roam peer range admits this Pi Roam. */
async function resolveNpm(
	at: Staging,
	spec: Extract<SourceSpec, { kind: "npm" }>,
	npm: readonly string[],
): Promise<string> {
	const offers = await npmView(npm, spec.name, spec.want, at.pi.copies, at.context);
	if (offers.kind === "failed") throw new Refusal(`no version matches ${npmViewWant(spec.want)}`);
	const candidates = npmCandidates(offers.offers, spec.want);
	const fitting = candidates.find((offer) => offerNeeds(offer, at.pi.version) === undefined);
	if (fitting !== undefined) return fitting.version;
	const [newest] = candidates;
	if (newest === undefined) throw new Refusal(`no version matches ${npmViewWant(spec.want)}`);
	throw new Refusal(`${newest.version} needs Pi Roam ${offerNeeds(newest, at.pi.version)}; this is ${at.pi.version}`);
}

/** A git source: its ref resolved exactly (or the recorded commit), fetched at it and checked out, walked, read. */
async function stageGit(
	at: Staging,
	spec: Extract<SourceSpec, { kind: "git" }>,
	recorded: Extract<Artifact, { kind: "git" }> | undefined,
): Promise<Staged> {
	const { context } = at;
	await requireTool("git", at.pi, context);
	const url = gitAddress(spec);
	let resolved = recorded ?? (await resolveGit(url, spec.want, at));
	// A recorded artifact is fetched by its commit; a resolved ref by its full name (a commit is fetched as itself).
	const ref = recorded !== undefined || resolved.ref.kind === "commit" ? resolved.commit : fullRef(resolved);
	const dir = await newCopy(at);
	try {
		await fetchPlugin({ kind: "git", git: url, ref }, dir, withDeadline(FETCH_MS, context));
	} catch (error) {
		throw fetchFailure(error, `fetching ${url} at ${ref}`, context);
	}
	const head = (await git(["rev-parse", "HEAD"], dir, at)).trim();
	if (head !== resolved.commit) {
		// A branch (or HEAD) that moved between its resolution and the fetch: resolved once more, else refused.
		const again = recorded === undefined ? await resolveGit(url, spec.want, at) : undefined;
		if (again?.commit !== head) throw new Refusal(`${ref} moved while it was fetched: try again`);
		resolved = again;
	}
	await rm(join(dir, ".git"), { recursive: true, force: true });
	await walk(dir, context);
	return finish(at, dir, resolved, "installed");
}

/** A git artifact: the commit a ref resolved to, with the ref's kind and name. */
type GitArtifact = Extract<Artifact, { kind: "git" }>;

/** The full name a resolved ref is fetched by. */
function fullRef(artifact: GitArtifact): string {
	switch (artifact.ref.kind) {
		case "branch":
			return `refs/heads/${artifact.ref.name}`;
		case "tag":
			return `refs/tags/${artifact.ref.name}`;
		case "head":
			return "HEAD";
		case "commit":
			return artifact.commit;
	}
}

/**
 * The commit `want` names at `url`, resolved exactly (`git ls-remote` with full ref names, only lines whose ref equals
 * one read: its patterns match tails): a branch, a tag (an annotated one peeled), the remote's `HEAD`, or a commit as
 * written. A name that is both a branch and a tag, or neither, is refused.
 */
async function resolveGit(url: string, want: GitWant, at: Staging): Promise<GitArtifact> {
	if (want.kind === "commit") return { kind: "git", url, ref: { kind: "commit" }, commit: want.commit };
	const names =
		want.kind === "head"
			? ["HEAD"]
			: want.kind === "branch"
				? [`refs/heads/${want.branch}`]
				: want.kind === "tag"
					? [`refs/tags/${want.tag}`, `refs/tags/${want.tag}^{}`]
					: [`refs/heads/${want.ref}`, `refs/tags/${want.ref}`, `refs/tags/${want.ref}^{}`];
	const refs = await lsRemote(url, names, at.pi.copies, at.context);
	const artifact = (ref: GitArtifact["ref"], commit: string): GitArtifact => ({ kind: "git", url, ref, commit });
	const tag = (name: string) => refs.get(`refs/tags/${name}^{}`) ?? refs.get(`refs/tags/${name}`);
	switch (want.kind) {
		case "head": {
			const commit = refs.get("HEAD");
			if (commit === undefined) throw new Refusal("the repository has no HEAD");
			return artifact({ kind: "head" }, commit);
		}
		case "branch": {
			const commit = refs.get(`refs/heads/${want.branch}`);
			if (commit === undefined) throw new Refusal(`no branch ${want.branch}`);
			return artifact({ kind: "branch", name: want.branch }, commit);
		}
		case "tag": {
			const commit = tag(want.tag);
			if (commit === undefined) throw new Refusal(`no tag ${want.tag}`);
			return artifact({ kind: "tag", name: want.tag }, commit);
		}
		case "ref": {
			const branch = refs.get(`refs/heads/${want.ref}`);
			const tagged = tag(want.ref);
			if (branch !== undefined && tagged !== undefined) {
				throw new Refusal(`${want.ref} is both a branch and a tag: write heads/${want.ref} or tags/${want.ref}`);
			}
			if (branch !== undefined) return artifact({ kind: "branch", name: want.ref }, branch);
			if (tagged !== undefined) return artifact({ kind: "tag", name: want.ref }, tagged);
			if (/^[0-9a-f]{4,39}$/i.test(want.ref))
				throw new Refusal(`no branch or tag ${want.ref}: give the full commit`);
			throw new Refusal(`no branch or tag ${want.ref}`);
		}
	}
}

/** Runs git in `cwd` under the metadata deadline; answers what it printed. */
function git(args: readonly string[], cwd: string, at: Staging): Promise<string> {
	return runCommand("git", args, `git ${args[0]}`, { cwd, timeoutMs: METADATA_MS, maxBytes: GIT_MAX }, at.context);
}

/** A folder source: its real path, which must be one repository outside every root and plugin, read in place. */
async function stageFolder(at: Staging, path: string): Promise<Staged> {
	let real: string;
	try {
		real = await realpath(path);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		throw new Refusal(code === "ENOENT" ? "the folder isn't there" : `the folder can't be looked at (${code})`);
	}
	if (!(await stat(real)).isDirectory()) throw new Refusal("is no folder");
	let kind: Awaited<ReturnType<typeof folderKind>>;
	try {
		kind = await folderKind(real, at.context);
	} catch (error) {
		throw new Refusal(`the folder can't be read (${(error as NodeJS.ErrnoException).code})`);
	}
	if (kind === "repositories")
		throw new Refusal("holds several repositories: add each, or put them in your plugin folder");
	if (kind === "none") throw new Refusal("holds no plugin (no package.json or facet file at its top or in src/)");
	for (const root of at.pi.roots) {
		if (within(root, real))
			throw new Refusal(`is in a plugin folder (${root}), loaded from there already: no source needed`);
		if (within(real, root)) throw new Refusal(`holds a plugin folder (${root})`);
	}
	for (const dir of at.pi.pluginDirs) {
		if (within(dir, real) || within(real, dir)) throw new Refusal(`lies in or around the plugin in ${dir}`);
	}
	// Keyed, requested and labelled by its real path, whatever path it was written with.
	const placed = { kind: "dir", path: real } as const;
	const source = sourceKey(placed);
	const request = requestOf(placed);
	return finish(
		{ ...at, spec: placed, source, request, label: sourceLabel(placed, at.pi.home) },
		real,
		placed,
		"yours",
	);
}

/** Whether `path` is `dir` or lies inside it (real paths). */
function within(dir: string, path: string): boolean {
	return path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep);
}

/**
 * Makes a new copy folder for `at`, marked as Pi Roam's before anything is fetched; answers its repository's folder.
 */
async function newCopy(at: Staging): Promise<string> {
	const id = uuidv7();
	const folder = join(at.pi.copies, id);
	// Kept from the sweep from the moment it exists: the start's sweep may run while this fetch does.
	at.pi.copyMade(id);
	at.copy = id;
	await mkdir(folder);
	await writeFile(join(folder, COPY_MARK), JSON.stringify({ source: at.source, createdAt: Date.now() }));
	return join(folder, COPY_PACKAGE);
}

/** `context` with a deadline of `ms` of its own. */
function withDeadline(ms: number, context: Context): Context {
	return withAbortSignal(AbortSignal.timeout(ms), context);
}

/**
 * A fetch's failure as Pi Roam tells it: an npm package over the bound refused; else a failed command, its text for the
 * log.
 */
function fetchFailure(error: unknown, what: string, context: Context): Error {
	context.abortSignal?.throwIfAborted();
	// The bound it was refused against, as Chord says it.
	if (error instanceof FetchRefused) return new Refusal(`unpacks to more than ${error.max / 1024 / 1024} MiB`);
	const message = error instanceof Error ? error.message : String(error);
	if (error instanceof Error && error.name === "AbortError")
		return new CommandFailed(`${what} took longer than ${FETCH_MS / 60_000} minutes`, "");
	return new CommandFailed(`${what} failed`, message);
}

/**
 * Walks every entry of `dir` (a bundled `node_modules` included) before anything reads it: regular files and folders
 * only, at most `MAX_ENTRIES` entries and `MAX_BYTES` bytes.
 */
async function walk(dir: string, context: Context): Promise<void> {
	const folders = [dir];
	let entries = 0;
	let bytes = 0;
	for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
		context.abortSignal?.throwIfAborted();
		const listed = await readdir(folder, { withFileTypes: true });
		for (const entry of listed) {
			entries += 1;
			if (entries > MAX_ENTRIES) throw new Refusal(`holds more than ${MAX_ENTRIES} files and folders`);
			const path = join(folder, entry.name);
			if (entry.isDirectory()) folders.push(path);
			else if (entry.isFile()) {
				bytes += (await lstat(path)).size;
				if (bytes > MAX_BYTES) throw new Refusal(`holds more than ${MAX_BYTES / 1024 / 1024} MiB`);
			} else throw new Refusal(`${relative(dir, path)} is a link or a special file`);
		}
	}
}

/** The parsed `package.json` in `dir` (bounded; a trust boundary): its fields, or a refusal when it can't be read. */
async function packageJson(dir: string): Promise<Readonly<Record<string, unknown>>> {
	const file = join(dir, "package.json");
	const info = await stat(file).catch(() => undefined);
	if (info === undefined || !info.isFile()) throw new Refusal(`${file} is missing`);
	if (info.size > PACKAGE_JSON_MAX) throw new Refusal(`${file} is larger than ${PACKAGE_JSON_MAX} bytes`);
	try {
		const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
		return parsed as Readonly<Record<string, unknown>>;
	} catch (error) {
		throw new Refusal(`${file} can't be read: ${(error as Error).message}`);
	}
}

/**
 * Reads the repository in `dir` as it will be published (discovery under its final link name), checks its plugins'
 * manifests, makers and packages, writes the copy's record (`copy.json`, last), and answers the staged source.
 */
async function finish(at: Staging, dir: string, artifact: Artifact, origin: PluginOrigin): Promise<Staged> {
	const { pi, context, source } = at;
	const link = symlinkName(source);
	const { plugins: found, problems } = await discoverOneRepository(dir, pi.kinds, context, link);
	const [problem] = problems;
	if (problem !== undefined) throw new Refusal(`${relative(dir, problem.path) || "."}: ${problem.error}`);
	if (found.length === 0) throw new Refusal("holds no plugin");
	const warnings: string[] = [];
	const plugins: StagedPlugin[] = [];
	for (const plugin of found) plugins.push(await readPlugin(plugin, link, origin, warnings, at));
	const names = new Set<string>();
	for (const { manifest } of plugins) {
		if (names.has(manifest.name)) throw new Refusal(`two of its plugins are named ${manifest.name}`);
		names.add(manifest.name);
	}
	const { peers, external, tops } = await readPackages(found, warnings, at);
	// npm reads an `.npmrc` at an install top when it installs a copy's dependencies (never a folder source's).
	if (at.copy !== undefined) await refuseNpmrc(tops);
	const offered = offeredOf(plugins, pi.stateOf);
	if (at.copy !== undefined) {
		const record = {
			source,
			request: at.request,
			artifact,
			deps: "none",
			provisional: false,
			loadFailed: false,
		} as const;
		await writeCopyRecord(pi.copies, at.copy, record);
	}
	return {
		kind: "staged",
		source,
		request: at.request,
		label: at.label,
		artifact,
		link,
		copy: at.copy,
		plugins,
		peers,
		offered,
		against: pi.against,
		// Built from the package's own names: shown, so no control character survives.
		warnings: warnings.map(plainText),
		external,
		pinned: pinnedSpec(at.spec, artifact),
	};
}

/** One discovered plugin of a staged repository read: its manifest (refused as the selection refuses it) and maker. */
async function readPlugin(
	plugin: Plugin,
	link: string,
	origin: PluginOrigin,
	warnings: string[],
	at: Staging,
): Promise<StagedPlugin> {
	const where = plugin.name === link ? "" : plugin.name.slice(link.length + 1);
	const shown = where === "" ? "its plugin" : where;
	if (plugin.layout !== "directory") throw new Refusal(`${shown}: a plugin is a folder with a plugin.json`);
	const [facet] = Object.values(plugin.facets);
	const location = {
		dir: plugin.dir,
		makerDir: facet === undefined ? plugin.dir : dirname(facet),
		layout: plugin.layout,
	};
	const text = await readPluginFile(location, { kind: "manifest" }, at.context);
	if (text.kind === "none") throw new Refusal(`${shown}: plugin.json is missing`);
	if (text.kind === "unshown") throw new Refusal(`${shown}: plugin.json can't be read (${text.why})`);
	const read = readManifest(text.text, origin, at.pi.version);
	if (read.kind === "refused") throw new Refusal(`${shown}: plugin.json: ${read.error}`);
	const { manifest } = read;
	warnings.push(...read.warnings.map((warning) => `${shown}: plugin.json: ${warning}`));
	if (reservedName(manifest.name))
		throw new Refusal(`${shown}: ${manifest.name} is a name reserved for Pi Roam's shipped plugins`);
	const maker = await readPluginFile(location, { kind: "maker" }, at.context);
	if (maker.kind === "text") {
		const declared = pluginTsName(maker.text);
		if (declared.kind === "name" && declared.name !== manifest.name) {
			throw new Refusal(`${shown}: plugin.ts declares ${declared.name}, plugin.json ${manifest.name}`);
		}
	}
	return {
		path: where,
		chordName: plugin.name,
		dir: plugin.dir,
		facets: Object.keys(plugin.facets).sort(),
		// Text from the package as the preview shows it: no control character survives.
		manifest: {
			...manifest,
			title: plainText(manifest.title),
			description: plainText(manifest.description),
			version: plainText(manifest.version),
		},
		requires: manifest.requires,
		plugin,
	};
}

/** `text` (from a package) without control characters: what a preview may show of it. */
function plainText(text: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: the controls are what is stripped.
	return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
}

/**
 * The packages of `plugins` read (once each): no host package in `dependencies` or `optionalDependencies`, a Pi Roam
 * peer range that admits this Pi Roam (none: a warning), at every install top too; answers the peers, whether a package
 * declares external modules, and the install tops.
 */
async function readPackages(
	plugins: readonly Plugin[],
	warnings: string[],
	at: Staging,
): Promise<{ readonly peers: Staged["peers"]; readonly external: boolean; readonly tops: ReadonlySet<string> }> {
	const peers: { package: string; range: string | undefined }[] = [];
	let external = false;
	const tops = new Set<string>();
	const read = new Set<string>();
	for (const plugin of plugins) {
		const pkg = plugin.package;
		if (pkg === undefined || read.has(pkg.dir)) continue;
		read.add(pkg.dir);
		tops.add(pkg.top);
		if (pkg.external.length > 0) external = true;
		const fields = await packageJson(pkg.dir);
		const name = typeof fields.name === "string" ? fields.name : relative(dirname(plugin.dir), pkg.dir) || ".";
		hostDependency(fields, name, at);
		const range = piRoamPeerRange(fields);
		if (typeof range === "object") throw new Refusal(`${name}: ${range.why}`);
		if (range === undefined) warnings.push(`${name} declares no ${PI_ROAM_PACKAGE} peer range`);
		else if (!peerRangeFits(range, at.pi.version)) {
			throw new Refusal(`${name} needs Pi Roam ${range}; this is ${at.pi.version}`);
		}
		peers.push({ package: name, range });
	}
	// An install top (a workspace's root) installs its own dependencies too: no host package there either.
	for (const top of tops) {
		if (read.has(top)) continue;
		const fields = await packageJson(top);
		hostDependency(fields, typeof fields.name === "string" ? fields.name : "the workspace", at);
	}
	return { peers, external, tops };
}

/** Refuses an `.npmrc` at any of `tops`, a copy's install tops: a source may not configure the npm that installs it. */
async function refuseNpmrc(tops: ReadonlySet<string>): Promise<void> {
	for (const top of tops) {
		if ((await stat(join(top, ".npmrc")).catch(() => undefined)) !== undefined) {
			throw new Refusal(`${relative(dirname(top), top)}/.npmrc: a source may not configure npm`);
		}
	}
}

/**
 * Refuses a package (`fields`, its `package.json`: a trust boundary) naming `@earendil-works/pi-roam` or a host package
 * as a dependency.
 */
function hostDependency(fields: Record<string, unknown>, name: string, at: Staging): void {
	const host = hostDependencyIn(fields, at.pi.hostPackages);
	if (host !== undefined) throw new Refusal(`${name} lists ${host.name} in its ${host.field}: the host gives it`);
}

/**
 * Refuses when `tool` isn't installed on this computer (`<tool> --version`, under the metadata deadline): told once per
 * server in `pi.tools`; a check the caller stopped tells nothing and is not kept.
 */
async function requireTool(tool: string, pi: StagingContext, context: Context): Promise<void> {
	let present = pi.tools.get(tool);
	if (present === undefined) {
		try {
			const bounds = { cwd: dirname(process.execPath), timeoutMs: METADATA_MS, maxBytes: 64 * 1024 };
			await runCommand(tool, ["--version"], `${tool} --version`, bounds, context);
			present = true;
		} catch (error) {
			if (!(error instanceof CommandFailed)) throw error;
			present = false;
		}
		pi.tools.set(tool, present);
	}
	if (!present) throw new Refusal(`${tool} isn't installed on this computer`);
}

/**
 * What an install of `plugins` may turn on: the plugins they require (none of their own) that are off now, by
 * `stateOf`, in their order.
 */
export function offeredOf(
	plugins: readonly StagedPlugin[],
	stateOf: (name: PluginName) => "on" | "off" | "missing",
): PluginName[] {
	const names = new Set<string>(plugins.map(({ manifest }) => manifest.name));
	return [...new Set(plugins.flatMap((plugin) => plugin.requires))].filter(
		(name) => !names.has(name) && stateOf(name) === "off",
	);
}
