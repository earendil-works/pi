// npm's lockfiles, and what of a `package-lock.json` is not installed as it lists it: for a restart's check
// (`start-check.ts`), Apply's look at a folder plugin's install (`accepted-installs.ts`) and the test runner
// (`scripts/test.ts`). It loads Node's modules alone: the runner asks it before it relies on any installed package.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * What differs between `root`'s `package-lock.json` and what npm installed, as one problem naming `npm ci`, and the
 * lockfiles it read.
 */
export async function installedProblems(
	root: string,
	signal?: AbortSignal,
): Promise<{ readonly problems: readonly string[]; readonly read: readonly string[] }> {
	const fix = `run \`npm ci --ignore-scripts\` in ${root}`;
	const locks = { wanted: join(root, "package-lock.json"), installed: installedLockPath(root) };
	const wanted = await npmLockAt(locks.wanted, signal);
	if (wanted === undefined) return { problems: [`no package-lock.json in ${root}`], read: [] };
	signal?.throwIfAborted();
	const installed = await npmLockAt(locks.installed, signal);
	if (installed === undefined) {
		const problem = `nothing installed in ${root} (no node_modules/.package-lock.json): ${fix}`;
		return { problems: [problem], read: [locks.wanted] };
	}
	const read = [locks.wanted, locks.installed];
	const differing = notInstalled(wanted.packages ?? new Map(), installed.packages ?? new Map());
	if (differing.length === 0) return { problems: [], read };
	const names = differing.map((path) => path.replace(/^.*node_modules\//, ""));
	return { problems: [`the installed packages differ from package-lock.json (${listed(names)}): ${fix}`], read };
}

/** A lockfile npm wrote: its `lockfileVersion`, and its `packages` by path (`undefined` when it has none, as npm 6's). */
export type NpmLock = {
	readonly version: unknown;
	readonly packages: ReadonlyMap<string, LockedPackage> | undefined;
};

/** A lockfile entry (a trust boundary: a file npm wrote): what an install matches, its dependency fields. */
export type LockedPackage = Readonly<Record<string, unknown>>;

/** Where npm records what it installed in `root` (every `npm ci` and `npm install` writes it): its hidden lockfile. */
export function installedLockPath(root: string): string {
	return join(root, "node_modules", ".package-lock.json");
}

/**
 * npm's lockfile at `path`; `undefined` when there is none. Rejects when it can't be read or isn't JSON, and at
 * `signal`'s abort.
 */
export async function npmLockAt(path: string, signal?: AbortSignal): Promise<NpmLock | undefined> {
	const text = await readFile(path, { encoding: "utf8", ...(signal === undefined ? {} : { signal }) }).catch(
		(error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return undefined;
			throw error;
		},
	);
	if (text === undefined) return undefined;
	// A trust boundary: a file npm wrote (or anyone); a value that is no object has neither field.
	const value = JSON.parse(text) as { readonly lockfileVersion?: unknown; readonly packages?: unknown } | null;
	const packages = value?.packages;
	return {
		version: value?.lockfileVersion,
		packages:
			typeof packages === "object" && packages !== null
				? new Map(Object.entries(packages as Readonly<Record<string, LockedPackage>>))
				: undefined,
	};
}

/** The lockfile entry's fields an install must match. */
const INSTALLED_FIELDS = ["version", "resolved", "integrity", "link"] as const;

/**
 * The paths of the packages `wanted` (a `package-lock.json`'s) lists that npm did not install as listed there
 * (`installed`, its hidden lockfile's): another version, source, integrity or link, or none but for an optional one
 * npm skips on this system; and those installed that `wanted` doesn't list.
 */
export function notInstalled(
	wanted: ReadonlyMap<string, LockedPackage>,
	installed: ReadonlyMap<string, LockedPackage>,
): string[] {
	const differing: string[] = [];
	for (const [path, entry] of wanted) {
		if (path === "") continue;
		const has = installed.get(path);
		if (has === undefined ? entry.optional !== true : INSTALLED_FIELDS.some((field) => entry[field] !== has[field]))
			differing.push(path);
	}
	for (const path of installed.keys()) if (!wanted.has(path)) differing.push(path);
	return differing;
}

/**
 * How many names a problem lists: a lockfile update or a pull may change hundreds, and the fix is the same command;
 * the count says how many more.
 */
const NAMED_AT_MOST = 3;

/** `names` for a problem: "a, b, c" or "a, b, c, 4 more". */
export function listed(names: readonly string[]): string {
	const more = names.length > NAMED_AT_MOST ? `, ${names.length - NAMED_AT_MOST} more` : "";
	return names.slice(0, NAMED_AT_MOST).join(", ") + more;
}
