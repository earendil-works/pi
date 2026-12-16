// `p4 plugin check`: a plugin repository's files against the rules a Pi and other plugins hold it to
// (writing-plugins.md, steps 1 and 8), offline, reading files only. The repository is discovered as a Pi's root
// discovers it (`discoverOneRepository`), then every effective package (each `package.json` a plugin's dependencies
// come from) and every plugin is judged. An error is a definite violation, with its fix; what the check can't decide
// is a warning.

import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Plugin } from "@earendil-works/chord/plugins";
import { changelogSince } from "@earendil-works/p4/v1";
import { KINDS } from "../app.ts";
import { type PluginLocation, pluginLocation, readPluginFile } from "../plugin-files.ts";
import { pluginTsName, quoted, readManifest, reservedName } from "../plugin-manifest.ts";
import { P4_PACKAGE, p4PeerRange, peerRangeFits } from "../plugin-sources/versions.ts";
import { discoverOneRepository } from "../repository-discovery.ts";
import { exposedFiles } from "./exports.ts";
import { dashedNameWarning } from "./input.ts";

/** One finding: how bad, where (relative to the repository, `/`-separated), what and the fix. */
export type CheckFinding = { readonly level: "error" | "warning"; readonly path: string; readonly text: string };

/** Checks the plugin repository in `folder` (a real path) against p4 `version`, reading files only. */
export async function checkPluginRepository(
	folder: string,
	version: string,
	context: Context,
): Promise<CheckFinding[]> {
	const findings = new Findings(folder);
	// The link's name is no folder's: a valid Chord name whatever the repository's folder is called.
	const discovery = await discoverOneRepository(folder, Object.keys(KINDS), context, "repository");
	for (const problem of discovery.problems) findings.error(problem.path, problem.error);
	if (discovery.plugins.length === 0 && discovery.problems.length === 0)
		findings.error(
			folder,
			"no plugin found: a plugin is a folder with plugin.json and a facet file (server.ts, web.tsx)",
		);
	const names = new Map<string, string[]>();
	const packages = new Map<string, Plugin[]>();
	const manifests = new Map<Plugin, { readonly version: string }>();
	const locations = new Map<Plugin, PluginLocation>();
	for (const plugin of discovery.plugins) {
		const location = await locationOf(plugin);
		locations.set(plugin, location);
		const manifest = await checkPlugin(plugin, location, version, findings, context);
		if (manifest !== undefined) {
			manifests.set(plugin, manifest);
			names.set(manifest.name, [...(names.get(manifest.name) ?? []), plugin.dir]);
		}
		if (plugin.package === undefined)
			findings.error(plugin.dir, 'no package.json at or above the plugin: add one ("type": "module", p4 as a peer)');
		else packages.set(plugin.package.dir, [...(packages.get(plugin.package.dir) ?? []), plugin]);
	}
	for (const [name, dirs] of names)
		if (dirs.length > 1)
			for (const dir of dirs)
				findings.error(join(dir, "plugin.json"), `${name} is named by ${dirs.length} plugins: one each`);
	for (const [dir, plugins] of packages) {
		const versions = plugins.map((plugin) => manifests.get(plugin)?.version);
		await checkPackage(dir, plugins, locations, versions.length === 1 ? versions[0] : undefined, version, findings);
	}
	return findings.sorted();
}

/** The findings so far, their paths relative to the repository. */
class Findings {
	readonly #folder: string;
	readonly #list: CheckFinding[] = [];

	constructor(folder: string) {
		this.#folder = folder;
	}

	/** A definite violation at `path` (absolute). */
	error(path: string, text: string): void {
		this.#list.push({ level: "error", path: this.#shown(path), text });
	}

	/** What may be wrong at `path` (absolute). */
	warning(path: string, text: string): void {
		this.#list.push({ level: "warning", path: this.#shown(path), text });
	}

	/** The findings by path, errors first at each. */
	sorted(): CheckFinding[] {
		return this.#list.sort((a, b) =>
			a.path === b.path ? (a.level === b.level ? 0 : a.level === "error" ? -1 : 1) : a.path < b.path ? -1 : 1,
		);
	}

	/** `path` relative to the repository, `/`-separated; `.` for the repository itself. */
	#shown(path: string): string {
		return relative(this.#folder, path).split(sep).join("/") || ".";
	}
}

/**
 * One plugin's own files at `location`: its manifest (A's reader, not shipped), its maker's name, its name's dashes, its README and
 * CHANGELOG. Answers the manifest's name and version when it reads.
 */
async function checkPlugin(
	plugin: Plugin,
	location: PluginLocation,
	version: string,
	findings: Findings,
	context: Context,
): Promise<{ readonly name: string; readonly version: string } | undefined> {
	const manifestPath = join(plugin.dir, "plugin.json");
	const text = await readPluginFile(location, { kind: "manifest" }, context);
	if (text.kind !== "text") {
		findings.error(manifestPath, unread("plugin.json", text));
		return undefined;
	}
	const read = readManifest(text.text, "yours", version);
	if (read.kind === "refused") {
		findings.error(manifestPath, read.error);
		return undefined;
	}
	for (const warning of read.warnings) findings.warning(manifestPath, warning);
	const { name, title } = read.manifest;
	if (reservedName(name))
		findings.error(
			manifestPath,
			`${name}: pi and earendil names are Pi's shipped plugins' own: name it yours (acme.polls)`,
		);
	await checkMaker(location, name, findings, context);
	const dashed = dashedNameWarning(name);
	if (dashed !== undefined) findings.warning(manifestPath, `${dashed}; one-word parts read alike everywhere`);
	await checkReadme(location, title, findings, context);
	const changelog = await readPluginFile(location, { kind: "changelog" }, context);
	if (changelog.kind === "text" && changelogSince(changelog.text, read.manifest.version) === null)
		findings.warning(
			join(plugin.dir, "CHANGELOG.md"),
			`no "## [${read.manifest.version}]" heading for plugin.json's version: add the release's entry`,
		);
	return { name, version: read.manifest.version };
}

/** Where `plugin`'s files are (its folder's top or `src/` for the maker), read as a folder's whatever its layout. */
async function locationOf(plugin: Plugin): Promise<PluginLocation> {
	return { ...(await pluginLocation(plugin)), layout: "directory" };
}

/** `plugin.ts` beside the facets declares the manifest's name, by A's one reader. */
async function checkMaker(location: PluginLocation, name: string, findings: Findings, context: Context): Promise<void> {
	const path = join(location.makerDir, "plugin.ts");
	const maker = await readPluginFile(location, { kind: "maker" }, context);
	if (maker.kind === "none") return;
	if (maker.kind === "unshown") {
		findings.error(path, unread("plugin.ts", maker));
		return;
	}
	const declared = pluginTsName(maker.text);
	if (declared.kind === "declined") findings.warning(path, `the plugin's name can't be read here: ${declared.why}`);
	else if (declared.name !== name)
		findings.error(
			path,
			`plugin(${quoted(declared.name)}) names another plugin than plugin.json's ${name}: make them one`,
		);
}

/** The README: present, its first line `# <title>`, then a paragraph. */
async function checkReadme(
	location: PluginLocation,
	title: string,
	findings: Findings,
	context: Context,
): Promise<void> {
	const path = join(location.dir, "README.md");
	const readme = await readPluginFile(location, { kind: "readme" }, context);
	if (readme.kind !== "text") {
		findings.error(path, unread("README.md", readme));
		return;
	}
	const [first = "", ...rest] = readme.text.split(/\r?\n/);
	const paragraph = rest.find((line) => line.trim() !== "");
	if (!first.startsWith("# ") || paragraph === undefined || paragraph.startsWith("#")) {
		findings.error(path, `start it with "# ${title}" and a paragraph saying what the plugin does`);
		return;
	}
	if (first.slice(2).trim() !== title)
		findings.warning(path, `its heading "${first.slice(2).trim()}" is not plugin.json's title "${title}"`);
}

/** Why a plugin file isn't text: missing, too large, not UTF-8, outside the plugin, unreadable. */
function unread(
	file: string,
	text: { readonly kind: "none" } | { readonly kind: "unshown"; readonly why: string },
): string {
	if (text.kind === "none") return `${file} is missing`;
	return text.why === "too_large" ? `${file} is larger than 16 KiB` : `${file} can't be read (${text.why})`;
}

/** The host packages by package name (`@base-ui/react/button` is `@base-ui/react`): the Pi's, never a dependency. */
const HOST_PACKAGES: ReadonlySet<string> = new Set(
	Object.values(KINDS).flatMap((kind) => kind.hostPackages.map(packageName)),
);

/** The package `specifier` names: its scope and name, without a subpath. */
function packageName(specifier: string): string {
	const parts = specifier.split("/");
	return parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
}

/**
 * One effective package (`dir`, holding `plugins`): `package.json` (a trust boundary) parses and is `type: module`;
 * p4 a fitting peer and a dev dependency, no host package a dependency; its `exports` name files, expose no `own*.ts`
 * and each plugin's contracts; a one-plugin package's version is its manifest's; its tsconfig extends p4's base.
 */
async function checkPackage(
	dir: string,
	plugins: readonly Plugin[],
	locations: ReadonlyMap<Plugin, PluginLocation>,
	manifestVersion: string | undefined,
	version: string,
	findings: Findings,
): Promise<void> {
	const path = join(dir, "package.json");
	let pkg: Record<string, unknown>;
	try {
		const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("no object");
		pkg = parsed as Record<string, unknown>;
	} catch (error) {
		findings.error(path, `can't be read: ${(error as Error).message}`);
		return;
	}
	if (pkg.type !== "module") findings.error(path, '"type": "module" is missing: plugins ship as ES modules');
	const range = p4PeerRange(pkg);
	if (range === undefined) findings.error(path, `peerDependencies needs "${P4_PACKAGE}": "^${version}"`);
	else if (typeof range !== "string") findings.error(path, range.why);
	else if (!peerRangeFits(range, version))
		findings.error(path, `the ${P4_PACKAGE} peer range ${range} doesn't admit p4 ${version}: "^${version}"`);
	const dependencies = Object.keys(record(pkg.dependencies));
	for (const name of dependencies)
		if (name === P4_PACKAGE || HOST_PACKAGES.has(name))
			findings.error(
				path,
				`${name} is the Pi's, never a dependency: make it a peer (p4) or drop it (a host package)`,
			);
	if (!(P4_PACKAGE in record(pkg.devDependencies)))
		findings.warning(path, `devDependencies has no ${P4_PACKAGE}: its types and tests come from it`);
	if (plugins.length === 1 && manifestVersion !== undefined && pkg.version !== manifestVersion)
		findings.error(
			path,
			`version ${JSON.stringify(pkg.version)} is not plugin.json's ${manifestVersion}: make them one`,
		);
	await checkExports(dir, pkg.exports, plugins, locations, findings);
	await checkTsconfig(dir, findings);
}

/** A parsed field as a record: an object's entries, else none. */
function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

/** The package's `exports`: each literal target a file, no `own*.ts` exposed, each plugin's contract files exposed. */
async function checkExports(
	dir: string,
	exports: unknown,
	plugins: readonly Plugin[],
	locations: ReadonlyMap<Plugin, PluginLocation>,
	findings: Findings,
): Promise<void> {
	const path = join(dir, "package.json");
	const files = await packageFiles(dir);
	const exposed = exposedFiles(exports, files);
	for (const target of exposed.missing) findings.error(path, `exports ${target} names no file`);
	for (const target of exposed.unresolved) findings.warning(path, `exports ${target} can't be resolved by the check`);
	for (const file of exposed.files)
		if (/(^|\/)own(\.[a-z]+)?\.ts$/.test(file))
			findings.error(path, `exports expose ${file}: own files are the plugin's alone, export its contracts only`);
	for (const plugin of plugins) {
		// The facet files' folder as Chord found it and its real path, the location's: the package's files are listed
		// without following links, so a `src/` linking to another folder of the package lists them under that folder,
		// and a package rooted at `src/` under the folder as found.
		const facet = Object.values(plugin.facets)[0];
		const facetDirs = new Set([facet === undefined ? plugin.dir : dirname(facet), locations.get(plugin)!.makerDir]);
		for (const file of files) {
			const absolute = join(dir, file);
			if (!facetDirs.has(dirname(absolute)) || !/^contract(\.[a-z]+)?\.ts$/.test(file.split("/").at(-1)!)) continue;
			if (!exposed.files.has(file))
				findings.warning(absolute, `not in package.json's exports: other plugins can't import it ("./${file}")`);
		}
	}
}

/** The package's files, relative with `/`; `node_modules` and dot folders are never entered. */
async function packageFiles(dir: string, below = ""): Promise<Set<string>> {
	const files = new Set<string>();
	for (const entry of await readdir(join(dir, below), { withFileTypes: true })) {
		const file = below === "" ? entry.name : `${below}/${entry.name}`;
		if (entry.isFile()) files.add(file);
		else if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith("."))
			for (const inner of await packageFiles(dir, file)) files.add(inner);
	}
	return files;
}

/** p4's tsconfig base, as a repository's `tsconfig.json` extends it. */
const TSCONFIG_BASE = `${P4_PACKAGE}/tsconfig.plugin.json`;

/** The package's `tsconfig.json` extends p4's base (JSON with comments: one it can't read is said). */
async function checkTsconfig(dir: string, findings: Findings): Promise<void> {
	const path = join(dir, "tsconfig.json");
	const text = await readFile(path, "utf8").catch(() => undefined);
	const advice = `extend "${TSCONFIG_BASE}": p4's compiler options, which other plugins' contracts are checked with`;
	if (text === undefined) {
		findings.warning(path, `missing: ${advice}`);
		return;
	}
	let extended: unknown;
	try {
		extended = record(JSON.parse(text)).extends;
	} catch {
		findings.warning(path, `can't be read as JSON by the check: ${advice}`);
		return;
	}
	const bases = Array.isArray(extended) ? extended : [extended];
	if (!bases.includes(TSCONFIG_BASE)) findings.warning(path, advice);
}
