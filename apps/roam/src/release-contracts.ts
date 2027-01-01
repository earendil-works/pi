// What a plugin written for an earlier release imports. A plugin is built on the Pi it runs on, with the running Pi's
// files, so a name that has come to stand for something newer since would give code written for version 1 version 2.
// `moved.json` lists those names, by the release after which each moved, with the export that is what the name was then
// (`ControlPlugins`: `ControlPluginsV1`): the build gives the plugin that one under the old name, and the provider's
// `accepts` maps. Every other name, all code among them, is the running Pi's, names added since too. What the list must
// hold: `test/released-contracts.test.ts`.
//
// A release is a minor one (`1.12`): no name moves in a patch. Which one, by what a plugin's packages say, the nearest
// first: the exact version one was developed with (its dev dependency), else the version a lockfile beside one
// installed, else the lowest version a dev range admits, else the lowest of a peer range; then the newest release listed
// at or below it, the oldest for one older still. A plugin that names no version, one developed with Pi Roam's files
// (`file:`, `link:`, `workspace:`), and one written for a version newer than every release listed (this Pi, in
// development) get every name as the running Pi has it.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ApiRelease, PackageManifest } from "@earendil-works/chord/plugins";
import semver from "semver";

/** Which release's names a plugin gets, and by what (see the file's head). */
export type WrittenFor = {
	/** The version its packages name; `undefined`: none, they name Pi Roam's files. */
	readonly version: string | undefined;
	readonly from: "dev" | "lock" | "dev-range" | "peer-range" | "files";
	/** The release whose names it gets; `undefined`: the running Pi's. */
	readonly release: string | undefined;
};

/**
 * `moved.json`: by release, the names that stood for something else in it and in no later one, by subpath of Pi Roam's
 * package, each with the name that is what it was, or `null` for one given up (Mario's decision, a breaking change in
 * the changelog). Every release since the first is there, one nothing moved after too.
 */
export type Moved = Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, string | null>>>>>>;

/** Pi Roam's package name. */
const PI_ROAM = "@earendil-works/pi-roam";

/**
 * Chord's `releaseOf` over `file` (`moved.json`), read at every build: a pull of a checkout brings it with the contract
 * files an Apply builds from.
 */
export function releaseContracts(
	file: string,
): (packages: readonly PackageManifest[]) => Promise<ApiRelease | undefined> {
	return async (packages) => {
		const moved = JSON.parse(await readFile(file, "utf8")) as Moved;
		const name = (await writtenFor(packages, releasesOf(moved)))?.release;
		if (name === undefined) return undefined;
		const since = Object.entries(movedSince(moved, name)).map(([subpath, names]) => [
			subpath,
			// One given up is in no module: an import of it fails the build, naming it.
			Object.fromEntries(Object.entries(names).filter((each): each is [string, string] => each[1] !== null)),
		]);
		return { name, moved: Object.fromEntries(since) };
	};
}

/** The releases `moved` lists, oldest first. */
export function releasesOf(moved: Moved): readonly string[] {
	return Object.keys(moved).sort((a, b) => semver.compare(`${a}.0`, `${b}.0`));
}

/** What moved since `release`: its own names, and those of the later releases it doesn't list itself. */
export function movedSince(moved: Moved, release: string): Moved[string] {
	const since: Record<string, Record<string, string | null>> = {};
	const releases = releasesOf(moved);
	for (const each of releases.slice(releases.indexOf(release)).reverse())
		for (const [subpath, names] of Object.entries(moved[each]!)) since[subpath] = { ...since[subpath], ...names };
	return since;
}

/** The release of version `version`: `1.12` for `1.12.3`. */
export function releaseOf(version: string): string {
	return `${semver.major(version)}.${semver.minor(version)}`;
}

/**
 * Which of `releases` (oldest first) the files of `packages` (the nearest first) were written for; `undefined` when none
 * names Pi Roam.
 */
export async function writtenFor(
	packages: readonly PackageManifest[],
	releases: readonly string[],
): Promise<WrittenFor | undefined> {
	const named = await namedVersion(packages);
	if (named?.version === undefined) return named === undefined ? undefined : { ...named, release: undefined };
	const own = `${releaseOf(named.version)}.0`;
	const newest = releases.at(-1);
	if (newest === undefined || semver.gt(own, `${newest}.0`)) return { ...named, release: undefined };
	return { ...named, release: releases.findLast((each) => semver.lte(`${each}.0`, own)) ?? releases[0] };
}

/** The version of Pi Roam `packages` name (see the file's head). */
async function namedVersion(
	packages: readonly PackageManifest[],
): Promise<Pick<WrittenFor, "version" | "from"> | undefined> {
	const dev = packages.flatMap(({ manifest }) => requestIn(manifest, "devDependencies") ?? []);
	const exact = dev.find((request) => semver.valid(request) !== null);
	if (exact !== undefined) return { version: exact, from: "dev" };
	if (dev.some((request) => FILES.test(request))) return { version: undefined, from: "files" };
	const ranges = (requests: readonly string[]) => requests.filter((request) => semver.validRange(request) !== null);
	const [devRange] = ranges(dev);
	const [peerRange] = ranges(packages.flatMap(({ manifest }) => requestIn(manifest, "peerDependencies") ?? []));
	if (dev.length === 0 && peerRange === undefined) return undefined;
	for (const { dir } of packages) {
		const version = await lockedVersion(dir);
		if (version !== undefined) return { version, from: "lock" };
	}
	if (devRange !== undefined) return { version: lowest(devRange), from: "dev-range" };
	return peerRange === undefined ? undefined : { version: lowest(peerRange), from: "peer-range" };
}

/** A dependency on files rather than a published version: a checkout's, or the packed one of a local release. */
const FILES = /^(?:file|link|portal|workspace):/;

/** What parsed `package.json` `manifest` asks for of Pi Roam in `field`; `undefined` for nothing. */
function requestIn(manifest: unknown, field: string): string | undefined {
	if (typeof manifest !== "object" || manifest === null) return undefined;
	const listed = (manifest as Readonly<Record<string, unknown>>)[field];
	if (typeof listed !== "object" || listed === null) return undefined;
	const request = (listed as Readonly<Record<string, unknown>>)[PI_ROAM];
	return typeof request === "string" ? request : undefined;
}

/** The lowest version valid range `range` admits. */
function lowest(range: string): string {
	return semver.minVersion(range)?.version ?? "0.0.0";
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
