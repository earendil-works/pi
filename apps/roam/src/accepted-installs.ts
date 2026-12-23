// Apply accepts the install (base.md "Apply and restart"): a folder plugin whose `package.json` changed asks for an
// install (Chord's install mark) until its dependencies count as installed. Pi Roam never runs npm in a person's folder
// (Chord's install omits dev dependencies, which would remove the author's), and Chord doesn't watch `node_modules`, so
// the author's own `npm install` there is invisible to both. Apply (never a targeted apply: it would publish what is
// outside its scope) takes it as done instead, through Chord's `acceptInstall`: one discovery, each install top asking
// an install judged once with all its sharers as that discovery read them, excluded ones too. An accepted top's
// plugins are dirty, so the build bundles their dependencies from `node_modules` as they are; a dependency missing
// there fails that build, naming it.
//
// A top is accepted when both hold:
// - **npm saw this package.json:** with a `package-lock.json` at the top, its entry for each package (`packages[""]`
//   for the top, the workspace's own path for one of its workspaces) lists the same `dependencies`,
//   `devDependencies`, `optionalDependencies` and `peerDependencies` as the `package.json` there; npm writes it at the
//   end of an install. So an Apply made before the install leaves the mark, and the author's Apply after it ships it.
//   Without a lockfile (another package manager, an install that writes none) there is no evidence either way: it is
//   accepted. A lockfile that can't be read or parsed (npm writing it) is no evidence: refused until the next Apply.
// - **Nothing Node loaded changed:** a `chord.external` package loads through Node's module cache, so a process keeps
//   the version it loaded first. The version of each external package installed for each package folder is kept as
//   this server first saw it (`seen`, at every discovery); a top where one is installed at another version now stays
//   marked, and its sharers are the marks' `restart` (`accept`'s answer, `ObservedPlugins.installsNeedRestart`): only a
//   restart loads it.
//   An external package unchanged (Gondolin's `@earendil-works/gondolin`, the same version) is no reason to restart.

import { readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { AcceptInstall, Plugin, Plugins } from "@earendil-works/chord/plugins";

/** Apply's acceptance of the installs folder plugins' authors ran (see the file's head). */
export class AcceptedInstalls {
	/**
	 * The version of each `chord.external` package (`undefined`: not installed) as this server first saw it, by the
	 * package folder whose import resolves it, then by package name: what Node loads of it in this server.
	 */
	readonly #loaded = new Map<string, Map<string, Promise<string | undefined>>>();

	/**
	 * A discovery found `plugins` (every candidate, chosen or not): the versions of their external packages not seen yet
	 * are read now (not awaited: a judgement awaits them), so a later install shows as another version.
	 */
	seen(plugins: readonly Plugin[]): void {
		for (const plugin of plugins) {
			const pkg = plugin.package;
			if (pkg === undefined || pkg.external.length === 0) continue;
			let versions = this.#loaded.get(pkg.dir);
			if (versions === undefined) {
				versions = new Map();
				this.#loaded.set(pkg.dir, versions);
			}
			for (const name of pkg.external) if (!versions.has(name)) versions.set(name, installedVersion(pkg.dir, name));
		}
	}

	/**
	 * Accepts through `plugins` (Chord's) the installs the evidence shows (see the file's head); answers the plugins, by
	 * Chord name, whose install only a restart loads.
	 */
	async accept(plugins: Pick<Plugins, "acceptInstall">, context: Context): Promise<ReadonlySet<string>> {
		const restart = new Set<string>();
		const judge: AcceptInstall = async (top, sharers) => {
			if (!(await lockedAsWritten(top, sharers))) return false;
			if (!(await this.#externalChanged(sharers))) return true;
			for (const { name } of sharers) restart.add(name);
			return false;
		};
		await plugins.acceptInstall(judge, context);
		return restart;
	}

	/** Whether an external package of `sharers` is installed now at another version than this server first saw. */
	async #externalChanged(sharers: readonly Plugin[]): Promise<boolean> {
		for (const { package: pkg } of sharers) {
			if (pkg === undefined) continue;
			const versions = this.#loaded.get(pkg.dir);
			for (const name of pkg.external) {
				const first = versions?.get(name);
				// One not seen yet (listed as external since the last discovery) was bundled so far: Node loads it fresh.
				if (first !== undefined && (await first) !== (await installedVersion(pkg.dir, name))) return true;
			}
		}
		return false;
	}
}

/**
 * The version of package `name` that an import from `dir` resolves (Node's lookup: `node_modules/<name>` in `dir`,
 * then in each folder above it), from its `package.json`; `undefined` when none is installed or it can't be read.
 */
async function installedVersion(dir: string, name: string): Promise<string | undefined> {
	for (let at = dir; ; at = dirname(at)) {
		const read = await jsonAt(join(at, "node_modules", name, "package.json"));
		if (read.kind === "read") {
			// A trust boundary: a file npm (or anyone) wrote.
			const version = (read.value as { readonly version?: unknown } | null)?.version;
			return typeof version === "string" ? version : undefined;
		}
		if (read.kind === "unreadable" || dirname(at) === at) return undefined;
	}
}

/** The dependency fields npm's lockfile repeats for each package, which an install of a package.json matches. */
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

/**
 * Whether npm's lockfile at `top` shows an install of the `package.json` files `sharers` install from (the top's own
 * and each sharer's package folder): every dependency field the same in its entry; no lockfile, or one npm 6 wrote
 * (no `packages`), says nothing: accepted. One that can't be read or parsed is no evidence.
 */
async function lockedAsWritten(top: string, sharers: readonly Plugin[]): Promise<boolean> {
	const lock = await jsonAt(join(top, "package-lock.json"));
	if (lock.kind === "missing") return true;
	if (lock.kind === "unreadable") return false;
	// A trust boundary: a file npm (or anyone) wrote.
	const packages = (lock.value as { readonly packages?: unknown } | null)?.packages;
	if (packages === undefined) return true;
	if (typeof packages !== "object" || packages === null) return false;
	const dirs = new Set([top, ...sharers.flatMap(({ package: pkg }) => (pkg === undefined ? [] : [pkg.dir]))]);
	for (const dir of dirs) {
		const manifest = await jsonAt(join(dir, "package.json"));
		if (manifest.kind !== "read") return false;
		const key = relative(top, dir).split(sep).join("/");
		if (!sameDependencies(manifest.value, (packages as Record<string, unknown>)[key])) return false;
	}
	return true;
}

/** Whether `manifest` and `locked` (its lockfile entry) list the same dependencies in each field, a missing one empty. */
function sameDependencies(manifest: unknown, locked: unknown): boolean {
	return DEPENDENCY_FIELDS.every((field) => sameRanges(fieldOf(manifest, field), fieldOf(locked, field)));
}

/** `value`'s `field` (a trust boundary: JSON someone wrote); a missing or non-object one empty. */
function fieldOf(value: unknown, field: string): Readonly<Record<string, unknown>> {
	if (typeof value !== "object" || value === null) return {};
	const ranges = (value as Readonly<Record<string, unknown>>)[field];
	return typeof ranges === "object" && ranges !== null ? (ranges as Readonly<Record<string, unknown>>) : {};
}

/** Whether two dependency fields name the same packages with the same ranges. */
function sameRanges(a: Readonly<Record<string, unknown>>, b: Readonly<Record<string, unknown>>): boolean {
	const names = Object.keys(a);
	return (
		names.length === Object.keys(b).length && names.every((name) => Object.hasOwn(b, name) && a[name] === b[name])
	);
}

/** A JSON file: missing, unreadable or not JSON, or its value. */
type JsonRead =
	| { readonly kind: "missing" }
	| { readonly kind: "unreadable" }
	| { readonly kind: "read"; value: unknown };

/** The JSON file at `path` (see `JsonRead`); only `ENOENT` and `ENOTDIR` count as missing. */
async function jsonAt(path: string): Promise<JsonRead> {
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		return code === "ENOENT" || code === "ENOTDIR" ? { kind: "missing" } : { kind: "unreadable" };
	}
	try {
		return { kind: "read", value: JSON.parse(text) };
	} catch {
		return { kind: "unreadable" };
	}
}
