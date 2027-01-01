// The last published version of a plugin's package (`publishedVersion`), its files on this disk: npm's newest that isn't
// newer than the package, else the repository's newest version tag before this commit. Fetched once per version, its scripts never run, into
// the cache of the package's own `node_modules`, where its imports find what the author has installed.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { fetchPlugin } from "@earendil-works/chord/plugins";
import semver from "semver";
import { CommandFailed, METADATA_MS, nodeNpm, npmReason, runCommand } from "../plugin-sources/commands.ts";

/**
 * The package asked about: its folder, its name on npm (none: private, or nameless), its version, and the folder npm
 * installs in.
 */
export type PackageAt = {
	readonly dir: string;
	readonly name: string | undefined;
	readonly version: string;
	readonly top: string;
};

/** What was published last: its version, as its author knows it (`from`), and its files; or nothing, or why not read. */
export type Published =
	| { readonly kind: "found"; readonly version: string; readonly from: string; readonly dir: string }
	| { readonly kind: "none" }
	| { readonly kind: "unread"; readonly why: string };

/** Finds and fetches it; `npm` as `[command, …arguments]`, this Node's own unless a test gives another. */
export async function publishedVersion(
	at: PackageAt,
	context: Context,
	npm: readonly string[] = nodeNpm() ?? ["npm"],
): Promise<Published> {
	try {
		const version = at.name === undefined ? undefined : await npmVersion(at.name, at, npm, context);
		if (version === undefined) return await taggedVersion(at, context);
		const dir = join(cacheOf(at), `npm-${version}`);
		await kept(dir, (aside) =>
			fetchPlugin({ kind: "npm", npm: at.name!, version }, aside, context, {
				npmCommand: npm,
				maxUnpackedBytes: MAX_BYTES,
			}),
		);
		return { kind: "found", version, from: `${version} on npm`, dir };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const said = error instanceof CommandFailed ? npmReason(error.output) : undefined;
		return { kind: "unread", why: said ?? (error as Error).message };
	}
}

/** The most bytes a published version may hold unpacked. */
const MAX_BYTES = 512 * 1024 * 1024;

/** The cache of the package at `at`, by version. */
function cacheOf({ dir, name, top }: PackageAt): string {
	const label = (name ?? dir.slice(top.length)).replace(/[^\w.-]+/g, "-");
	return join(top, "node_modules", ".cache", "pi-roam-published", label === "" ? "package" : label);
}

/** Has `dir`, filled by `fill` once: aside, then renamed, so a folder there is whole. */
async function kept(dir: string, fill: (aside: string) => Promise<void>): Promise<void> {
	if (existsSync(dir)) return;
	await mkdir(dirname(dir), { recursive: true });
	const aside = await mkdtemp(`${dir}.new-`);
	try {
		await fill(join(aside, "package"));
		await rename(join(aside, "package"), dir).catch((error: unknown) => {
			// Another check of this package was first.
			if (!existsSync(dir)) throw error;
		});
	} finally {
		await rm(aside, { recursive: true, force: true });
	}
}

/** The newest of `versions` that isn't newer than `than`, the release a fix of an older line follows; else the newest. */
function lastBefore(versions: readonly string[], than: string): string | undefined {
	const newestFirst = versions.filter((version) => semver.valid(version) !== null).sort(semver.rcompare);
	const known = semver.valid(than) === null ? undefined : newestFirst.find((version) => semver.lte(version, than));
	return known ?? newestFirst[0];
}

/** npm's version of package `name` to compare with, asked from its folder (`.npmrc` may name a registry); none: none. */
async function npmVersion(
	name: string,
	{ dir, version }: PackageAt,
	[command = "npm", ...prefix]: readonly string[],
	context: Context,
): Promise<string | undefined> {
	const args = [...prefix, "view", "--json", "--", name, "versions"];
	const bounds = { cwd: dir, timeoutMs: METADATA_MS, maxBytes: 4 * 1024 * 1024 };
	try {
		const printed: unknown = JSON.parse(await runCommand(command, args, `npm view ${name}`, bounds, context));
		// npm's answer, a trust boundary: a list, or the one there is.
		const versions = (Array.isArray(printed) ? printed : [printed]).filter((each) => typeof each === "string");
		const last = lastBefore(versions, version);
		if (last === undefined) throw new Error(`npm answered no version of ${name}`);
		return last;
	} catch (error) {
		if (error instanceof CommandFailed && /\bE404\b/.test(error.output)) return undefined;
		throw error;
	}
}

/**
 * The newest version tag before this commit (`v1.2.0`, `1.2.0`, or after the package's name in a repository of several:
 * `voice@1.2.0`), its files at the package's folder; none without git, a repository or such a tag.
 */
async function taggedVersion(at: PackageAt, context: Context): Promise<Published> {
	const { dir, name, version: current } = at;
	const bounds = { cwd: dir, timeoutMs: METADATA_MS, maxBytes: 4 * 1024 * 1024 };
	const git = (...args: readonly string[]) => runCommand("git", args, `git ${args[0]}`, bounds, context);
	// A tag of this commit is this release's own.
	const printed = await git("tag", "--merged", "HEAD", "--no-contains", "HEAD").catch((error: unknown) => {
		context.abortSignal?.throwIfAborted();
		if (error instanceof CommandFailed) return "";
		throw error;
	});
	const short = name?.split("/").at(-1);
	const tags = printed.split("\n").flatMap((tag) => {
		const [, prefix = "", version] = /^(?:(.+)[@/_-])?v?(\d+\.\d+\.\d+(?:-[\w.-]+)?)$/.exec(tag.trim()) ?? [];
		const own = prefix === "" || prefix === name || prefix === short;
		return version !== undefined && own ? [{ tag: tag.trim(), version }] : [];
	});
	const last = lastBefore(
		tags.map(({ version }) => version),
		current,
	);
	const newest = tags.find(({ version }) => version === last);
	if (newest === undefined) return { kind: "none" };
	const commit = (await git("rev-parse", `${newest.tag}^{commit}`)).trim();
	const files = join(cacheOf(at), `git-${commit}`);
	await kept(files, async (aside) => {
		await mkdir(aside);
		const archive = `${aside}.tar`;
		// From the package's folder: of it alone.
		await git("archive", "--format=tar", `--output=${archive}`, commit);
		await runCommand("tar", ["-xf", archive, "-C", aside], "tar", bounds, context);
	});
	return { kind: "found", version: newest.version, from: `the tag ${newest.tag}`, dir: files };
}
