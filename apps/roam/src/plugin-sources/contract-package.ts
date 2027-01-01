// Pi Roam's package as a plugin that Pi installed needs it in its `node_modules`: what its contract files hold and
// import, at the version the plugin was written against (`placeContracts`). An install leaves out a plugin's
// development dependencies, and the whole package is 40 MB, with its own dependencies hundreds. What a build reads of it
// is about 1 MB: a build can't tell the two apart, and takes one npm installed just the same.
//
// The version: the exact one the plugin develops with, else the one a lockfile beside it installed, else the lowest
// published its development range admits, else its peer range. One never published gives the next that was.
//
// Each version's files are kept once (`<data>/pi-roam-packages/<version>`) and hard-linked into every plugin of it
// (copied where the disk has no links), which needs no right a file copy doesn't, on Windows too. They come from there,
// else from this Pi Roam (`released/`, earlier releases', and its own), else from npm.

import { existsSync, readdirSync } from "node:fs";
import { copyFile, link, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { fetchPlugin } from "@earendil-works/chord/plugins";
import { type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import semver from "semver";
import { contractFiles } from "./contract-files.ts";
import { PI_ROAM_PACKAGE } from "./versions.ts";

/** Where contract packages come from and are kept, for a Pi whose data is in `dataDir`. */
export function contractPackages(
	dataDir: string,
	released: string,
	npm: readonly string[] | undefined,
	log: (line: string) => void,
): ContractPackages {
	const published = readdirSync(released).flatMap((file) => /^(\d.*)\.json\.gz$/.exec(file)?.[1] ?? []);
	return { store: join(dataDir, "pi-roam-packages"), released, published: published.sort(semver.compare), npm, log };
}

/** Where contract packages come from and are kept. */
export type ContractPackages = {
	/** The folder each version's files are kept in. */
	readonly store: string;
	/** The folder of the releases' files this Pi Roam brings (`<version>.json.gz`: each file's text by its path). */
	readonly released: string;
	/** Every version published, oldest first, as far as this Pi Roam knows: those of `released`. */
	readonly published: readonly string[];
	/** How npm runs (`[node, npm-cli.js]`), for a version this Pi Roam doesn't bring; undefined where it has none. */
	readonly npm: readonly string[] | undefined;
	log(line: string): void;
};

/** What was placed: each package that names Pi Roam, by its folder, with the version it got. */
export type Placed = { readonly dir: string; readonly version: string };

/**
 * Puts Pi Roam's contract files into the `node_modules` of every package in `root` (a plugin's own copy, its installed
 * dependencies among them) that names a version of Pi Roam, unless a build finds that version there already. One whose
 * files can't be had is logged and left without: its plugins get the running Pi's contracts.
 */
export async function placeContracts(root: string, packages: ContractPackages, context: Context): Promise<Placed[]> {
	const placed: Placed[] = [];
	// The top's first: a package below it that wants the same finds the top's, by Node's rule.
	for (const dir of (await packagesIn(root)).sort((a, b) => a.length - b.length)) {
		const versions = await writtenAgainst(chainOf(dir, root), packages.published);
		const there = await foundFrom(dir, root);
		if (versions.length === 0 || (there !== undefined && versions.includes(there))) continue;
		const target = join(dir, "node_modules", PI_ROAM_PACKAGE);
		// Another version npm put there is the package's own choice.
		if (existsSync(join(target, "package.json"))) continue;
		for (const version of versions) {
			try {
				await linkTree(await kept(version, packages, context), target);
				placed.push({ dir, version });
				break;
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				const why = error instanceof Error ? error.message : String(error);
				packages.log(`plugin sources: ${dir}: the contracts of Pi Roam ${version} can't be had: ${why}`);
			}
		}
	}
	return placed;
}

/** The version of Pi Roam's package a file in `dir` imports, by Node's rule up to `root`; `undefined` for none. */
async function foundFrom(dir: string, root: string): Promise<string | undefined> {
	for (let at = dir; ; at = dirname(at)) {
		const manifest = await manifestIn(join(at, "node_modules", PI_ROAM_PACKAGE));
		if (manifest !== undefined) return (manifest as { readonly version?: string }).version;
		if (at === root || at === dirname(at)) return undefined;
	}
}

/** The folders whose `package.json` and lockfile say what `dir`'s package was written against, `dir` first. */
function chainOf(dir: string, root: string): readonly string[] {
	// An installed package's own says it alone; one of the repository's is developed with its top's too.
	if (dir.slice(root.length).split(sep).includes("node_modules")) return [dir];
	const chain = [dir];
	while (chain.at(-1) !== root) chain.push(dirname(chain.at(-1)!));
	return chain;
}

/** The folder of version `version`'s files, made first where it isn't there. */
async function kept(version: string, packages: ContractPackages, context: Context): Promise<string> {
	const dir = join(packages.store, version);
	if (existsSync(join(dir, "package.json"))) return dir;
	await mkdir(packages.store, { recursive: true });
	// Written aside and renamed: a folder there is whole.
	const aside = await mkdtemp(join(packages.store, ".new-"));
	try {
		const shipped = join(packages.released, `${version}.json.gz`);
		if (existsSync(shipped)) await unpack(shipped, aside);
		else if (packages.npm !== undefined) await fetched(version, aside, packages.npm, context);
		else throw new Error("this Pi has no npm to fetch it with");
		await rename(aside, dir).catch((error: NodeJS.ErrnoException) => {
			// Another install of the same version was first.
			if (error.code !== "ENOTEMPTY" && error.code !== "EEXIST" && error.code !== "EPERM") throw error;
		});
	} finally {
		await rm(aside, { recursive: true, force: true });
	}
	return dir;
}

/** Version `version`'s contract files from npm into `dir`: its whole package fetched beside it, and dropped. */
async function fetched(version: string, dir: string, npm: readonly string[], context: Context): Promise<void> {
	const whole = await mkdtemp(`${dir}-whole-`);
	try {
		const at = join(whole, "package");
		await fetchPlugin(
			{ kind: "npm", npm: PI_ROAM_PACKAGE, version },
			at,
			withAbortSignal(AbortSignal.timeout(FETCH_MS), context),
			{ npmCommand: npm },
		);
		await written(await contractFiles(at), dir);
	} finally {
		await rm(whole, { recursive: true, force: true });
	}
}

/** How long fetching a whole Pi Roam package may take. */
const FETCH_MS = 5 * 60_000;

/** Writes the files of `archive` into `dir`. */
async function unpack(archive: string, dir: string): Promise<void> {
	// Our own file, written by the release script.
	await written(JSON.parse(gunzipSync(await readFile(archive)).toString("utf8")), dir);
}

async function written(files: Readonly<Record<string, string>>, dir: string): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), text);
	}
}

/** Every file of `from` at the same place in `to`: a hard link, or a copy where the disk can't. */
async function linkTree(from: string, to: string): Promise<void> {
	for (const entry of await readdir(from, { recursive: true, withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const file = join(entry.parentPath, entry.name);
		const target = join(to, file.slice(from.length));
		await mkdir(dirname(target), { recursive: true });
		await link(file, target).catch(() => copyFile(file, target));
	}
}

/** The folders in `root` of a `package.json` naming Pi Roam: its own packages, and those installed for them. */
async function packagesIn(root: string): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
		if (entry.name !== "package.json" || !entry.isFile()) continue;
		if (entry.parentPath.endsWith(join("node_modules", PI_ROAM_PACKAGE))) continue;
		if (namesPiRoam(await manifestIn(entry.parentPath))) found.push(entry.parentPath);
	}
	return found;
}

/**
 * The version the packages in `chain` were written against (the file's head), none when they name none; a second one to
 * take where the first was never published, or can't be fetched: the next this Pi Roam knows.
 */
async function writtenAgainst(chain: readonly string[], published: readonly string[]): Promise<readonly string[]> {
	const manifests = await Promise.all(chain.map(manifestIn));
	const asked = (field: string) => manifests.flatMap((manifest) => requestIn(manifest, field) ?? []);
	const dev = asked("devDependencies");
	let named = dev.find((request) => semver.valid(request) !== null);
	for (const dir of chain) named ??= await lockedVersion(dir);
	if (named !== undefined) {
		const next = published.find((each) => semver.gte(each, named));
		return next === undefined || next === named ? [named] : [named, next];
	}
	const range = [...dev, ...asked("peerDependencies")].find((request) => semver.validRange(request) !== null);
	if (range === undefined) return [];
	const lowest = published.find((each) => semver.satisfies(each, range)) ?? semver.minVersion(range)?.version;
	return lowest === undefined ? [] : [lowest];
}

function namesPiRoam(manifest: unknown): boolean {
	return requestIn(manifest, "devDependencies") !== undefined || requestIn(manifest, "peerDependencies") !== undefined;
}

/** `dir`'s parsed `package.json` (a trust boundary); `undefined` when it is no JSON. */
async function manifestIn(dir: string): Promise<unknown> {
	try {
		return JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
	} catch {
		return undefined;
	}
}

/** What parsed `package.json` `manifest` asks for of Pi Roam in `field`. */
function requestIn(manifest: unknown, field: string): string | undefined {
	if (typeof manifest !== "object" || manifest === null) return undefined;
	const listed = (manifest as Readonly<Record<string, unknown>>)[field];
	if (typeof listed !== "object" || listed === null) return undefined;
	const request = (listed as Readonly<Record<string, unknown>>)[PI_ROAM_PACKAGE];
	return typeof request === "string" ? request : undefined;
}

/**
 * How each lockfile writes the version it installed of Pi Roam, by its name. Read as text: a lockfile is a stranger's,
 * in five formats, and one that says it otherwise only leaves the version to the ranges.
 */
const LOCKFILES: readonly { readonly file: string; readonly version: RegExp }[] = [
	{ file: "package-lock.json", version: /"node_modules\/@earendil-works\/pi-roam":\s*\{\s*"version":\s*"([^"]+)"/ },
	{ file: "npm-shrinkwrap.json", version: /"node_modules\/@earendil-works\/pi-roam":\s*\{\s*"version":\s*"([^"]+)"/ },
	{ file: "bun.lock", version: /"@earendil-works\/pi-roam":\s*\[\s*"@earendil-works\/pi-roam@([^"]+)"/ },
	{ file: "pnpm-lock.yaml", version: /^ {2}'?\/?@earendil-works\/pi-roam@(\d[^'(:]*)/m },
	{ file: "yarn.lock", version: /^"?@earendil-works\/pi-roam@[^\n]*:\n\s+version:?\s+"?([^"\s]+)/m },
];

/** The version of Pi Roam a lockfile in `dir` installed; `undefined` without one that says so. */
async function lockedVersion(dir: string): Promise<string | undefined> {
	for (const { file, version } of LOCKFILES) {
		const text = await readFile(join(dir, file), "utf8").catch(() => undefined);
		const found = text === undefined ? undefined : version.exec(text)?.[1];
		if (found !== undefined && semver.valid(found) !== null) return found;
	}
	return undefined;
}
