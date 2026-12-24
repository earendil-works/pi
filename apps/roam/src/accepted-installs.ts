// Apply accepts the install (base.md "Apply and restart", which holds the whole rule): a folder plugin whose
// `package.json` changed asks for an install (Chord's install mark) until its dependencies count as installed. Pi Roam
// never runs npm in a person's folder (Chord's install omits dev dependencies, which would remove the author's), and
// Chord doesn't watch `node_modules`, so the author's own `npm install` there is invisible to both. Apply (never a
// targeted apply: it would publish what is outside its scope) takes it as done instead, through Chord's
// `acceptInstall`: one discovery, each install top asking an install judged once with all its sharers as that discovery
// read them, excluded ones too. An accepted top's plugins are dirty, so the build bundles their dependencies from
// `node_modules` as they are; a dependency missing there fails that build, naming it.
//
// A top is judged so:
// - **Never one Node loads from:** a top any sharer lists `chord.external` packages at is never accepted. Those load
//   through Node's module cache, which lives in the server process: only a restart of the whole server loads them anew,
//   so the top stays marked and its sharers need a restart (`restartOnly`, which the marks show from the current
//   discovery).
// - **Else npm installed it:** the bytes the discovery read are still on disk (each `package.json`'s hash as
//   `PluginPackage.hash` has it; else no evidence of what was installed), each one's dependency fields are what
//   `package-lock.json` lists for it (`packages[""]` for the top, the workspace's own path for one of its workspaces; a
//   name in both `dependencies` and `optionalDependencies` counts as optional alone, as npm locks it), and
//   `package-lock.json` is what npm installed (`npm-lock.ts`'s comparison with `node_modules/.package-lock.json`, which
//   npm writes at the end of an install; none while the lockfile lists packages: not installed). So an Apply before
//   `npm install`, also after a pull that brought `package.json` and `package-lock.json` together, keeps the mark, and
//   the author's Apply after it ships it. No `package-lock.json` (another package manager): accepted, there is no
//   evidence either way. A lockfile without packages counts only as npm 6's (`lockfileVersion` 1); one that can't be
//   read or parsed (npm writing it) is no evidence: refused until the next Apply.

import { readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import {
	type AcceptInstall,
	type Plugin,
	type Plugins,
	type PluginsDiscovery,
	packageHashOf,
} from "@earendil-works/chord/plugins";
import type { ApplyRecord, PluginPath } from "@earendil-works/pi-roam/v1";
import { installedLockPath, type LockedPackage, notInstalled, npmLockAt } from "./npm-lock.ts";

/** The installs an Apply left marked, by Chord name: those `npm install` has not shown yet, those only a restart loads. */
export type InstallsLeft = NonNullable<ApplyRecord["installs"]>;

/** Accepts through `plugins` (Chord's) the installs the evidence shows (see the file's head); answers what it left. */
export async function acceptInstalls(plugins: Pick<Plugins, "acceptInstall">, context: Context): Promise<InstallsLeft> {
	const waiting: PluginPath[] = [];
	const restart: PluginPath[] = [];
	// Chord's sharers are the discovery's plugins: a plugin's name enters Pi Roam here.
	const names = (sharers: readonly Plugin[]) => sharers.map(({ name }) => name as PluginPath);
	const judge: AcceptInstall = async (top, sharers, ctx) => {
		if (sharers.some(listsExternal)) {
			restart.push(...names(sharers));
			return false;
		}
		if (await installedAsRead(top, sharers, ctx)) return true;
		waiting.push(...names(sharers));
		return false;
	};
	await plugins.acceptInstall(judge, context);
	return { waiting: waiting.sort(), restart: restart.sort() };
}

/**
 * The chosen plugins of `discovery` whose install only a restart loads, by Chord name: those installing at a top where
 * a plugin sharing it (an excluded one too) lists `chord.external` packages.
 */
export function restartOnly(discovery: Pick<PluginsDiscovery, "plugins" | "excluded">): ReadonlySet<string> {
	const external = new Set<string>();
	for (const plugin of [...discovery.plugins, ...discovery.excluded.map((each) => each.plugin)])
		if (plugin.package !== undefined && listsExternal(plugin)) external.add(plugin.package.top);
	const names = new Set<string>();
	for (const { name, package: pkg } of discovery.plugins)
		if (pkg !== undefined && external.has(pkg.top)) names.add(name);
	return names;
}

/** Whether `plugin`'s package lists `chord.external` packages. */
function listsExternal(plugin: Plugin): boolean {
	return (plugin.package?.external.length ?? 0) > 0;
}

/** The dependency fields npm's lockfile repeats for each package, which an install of a package.json matches. */
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

/**
 * Whether npm installed at `top` the `package.json` files `sharers` were discovered with (see the file's head): read
 * once each, as the bytes their hashes name; a read or parse that fails is no evidence.
 */
async function installedAsRead(top: string, sharers: readonly Plugin[], context: Context): Promise<boolean> {
	try {
		const manifests = await manifestsAsRead(top, sharers);
		if (manifests === undefined) return false;
		const lock = await npmLockAt(join(top, "package-lock.json"), context.abortSignal);
		if (lock === undefined) return true;
		if (lock.packages === undefined) return lock.version === 1;
		const { packages } = lock;
		const installed = await npmLockAt(installedLockPath(top), context.abortSignal);
		const listed = [...packages.keys()].some((path) => path !== "");
		if (installed === undefined ? listed : notInstalled(packages, installed.packages ?? new Map()).length > 0)
			return false;
		for (const [dir, manifest] of manifests) {
			const key = relative(top, dir).split(sep).join("/");
			if (!sameDependencies(manifest, packages.get(key))) return false;
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * The `package.json` of `top` and of each sharer's package folder, parsed from bytes read once per file, by folder;
 * `undefined` when a package's bytes are not those its discovery read (its hash): the judgement is of those.
 */
async function manifestsAsRead(top: string, sharers: readonly Plugin[]): Promise<Map<string, unknown> | undefined> {
	const bytes = new Map<string, Promise<Buffer>>();
	const read = (dir: string): Promise<Buffer> => {
		let reading = bytes.get(dir);
		if (reading === undefined) {
			reading = readFile(join(dir, "package.json"));
			bytes.set(dir, reading);
		}
		return reading;
	};
	const packages = new Map<string, NonNullable<Plugin["package"]>>();
	for (const { package: pkg } of sharers) if (pkg !== undefined) packages.set(pkg.dir, pkg);
	for (const pkg of packages.values()) {
		const own = await read(pkg.dir);
		const above = pkg.top === pkg.dir ? undefined : await read(pkg.top);
		if (packageHashOf(own, above) !== pkg.hash) return undefined;
	}
	const manifests = new Map<string, unknown>();
	for (const dir of new Set([top, ...packages.keys()]))
		manifests.set(dir, JSON.parse((await read(dir)).toString("utf8")));
	return manifests;
}

/**
 * Whether `manifest` and `locked` (its lockfile entry) list the same dependencies in each field, a missing one empty;
 * a name `manifest` lists in both `dependencies` and `optionalDependencies` only in the latter, as npm locks it.
 */
function sameDependencies(manifest: unknown, locked: LockedPackage | undefined): boolean {
	const optional = fieldOf(manifest, "optionalDependencies");
	return DEPENDENCY_FIELDS.every((field) => {
		const ranges = fieldOf(manifest, field);
		const normalized =
			field === "dependencies"
				? Object.fromEntries(Object.entries(ranges).filter(([name]) => !Object.hasOwn(optional, name)))
				: ranges;
		return sameRanges(normalized, fieldOf(locked, field));
	});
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
