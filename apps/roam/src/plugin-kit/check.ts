// `pi-roam plugin check`: a plugin repository's files against the rules a Pi and other plugins hold it to
// (writing-plugins.md, steps 1 and 8), offline, reading files only. What they break for plugins built with its last
// published version is asked apart (`published-check.ts`). The repository is discovered as a Pi's root
// discovers it (`discoverOneRepository`), then every effective package (each `package.json` a plugin's dependencies
// come from) and every plugin is judged. An error is a definite violation, with its fix; what the check can't decide
// is a warning.

import { readdir, readFile, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Plugin } from "@earendil-works/chord/plugins";
import { processConditions } from "@earendil-works/chord/surfaces";
import { changelogSince, dashedNameWarning, type PluginName } from "@earendil-works/pi-roam/v1";
import { KINDS } from "../app.ts";
import { HOST_PACKAGES, hostDependencyIn } from "../host-packages.ts";
import { type PluginLocation, pluginLocation, readPluginFile } from "../plugin-files.ts";
import { pluginTsName, quoted, readManifest, reservedName } from "../plugin-manifest.ts";
import {
	exactVersion,
	olderAdmitted,
	PI_ROAM_PACKAGE,
	peerRangeFits,
	piRoamPeerRange,
} from "../plugin-sources/versions.ts";
import { discoverOneRepository } from "../repository-discovery.ts";
import { exposedFiles } from "./exports.ts";
import { installedTypeScript } from "./installed-typescript.ts";
import { keptValues } from "./kept-values.ts";
import { packageFiles } from "./package-files.ts";
import { addressReads } from "./page-address.ts";
import { PI_ROAM_KEYWORD } from "./templates.ts";

/** One finding: how bad, where (relative to the repository, `/`-separated), what and the fix. */
export type CheckFinding = { readonly level: "error" | "warning"; readonly path: string; readonly text: string };

/** Checks the plugin repository in `folder` (a real path) against Pi Roam `version`, reading files only. */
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
	const manifests = new Map<Plugin, CheckedManifest>();
	const locations = new Map<Plugin, PluginLocation>();
	for (const plugin of discovery.plugins) {
		// Read as a folder's whatever its layout: its folder's top, or `src/` for the maker.
		const location: PluginLocation = { ...(await pluginLocation(plugin)), layout: "directory" };
		locations.set(plugin, location);
		const manifest = await checkPlugin(plugin, location, version, findings, context);
		if (manifest !== undefined) {
			manifests.set(plugin, manifest);
			names.set(manifest.name, [...(names.get(manifest.name) ?? []), plugin.dir]);
		}
		if (plugin.package === undefined)
			findings.error(
				plugin.dir,
				`no package.json at or above the plugin: add one ("type": "module", ${PI_ROAM_PACKAGE} as a peer)`,
			);
		else packages.set(plugin.package.dir, [...(packages.get(plugin.package.dir) ?? []), plugin]);
	}
	for (const [name, dirs] of names)
		if (dirs.length > 1)
			for (const dir of dirs)
				findings.error(join(dir, "plugin.json"), `${name} is named by ${dirs.length} plugins: one each`);
	for (const [plugin, { requires, sourced }] of manifests)
		for (const name of requires)
			if (!reservedName(name) && !names.has(name) && !sourced.has(name))
				findings.warning(
					join(plugin.dir, "plugin.json"),
					`requires ${name} without saying where it comes from: an install of yours leaves it to the person; add ` +
						`"requiresFrom": { "${name}": { "source": "npm:<package>" } } (or "git:<host>/<path>")`,
				);
	for (const [dir, plugins] of packages) {
		const only = plugins.length === 1 ? manifests.get(plugins[0]!) : undefined;
		await checkPackage(dir, plugins, locations, only, version, findings, context);
		await checkKeptValues(dir, plugins, findings);
	}
	return findings.sorted();
}

/** A warning where the package's plugins keep another plugin's functions past its update; none before `npm install`. */
async function checkKeptValues(dir: string, plugins: readonly Plugin[], findings: Findings): Promise<void> {
	const typescript = await installedTypeScript(dir);
	if (typescript === undefined) return;
	const conditions = processConditions(process.execArgv, process.env.NODE_OPTIONS);
	const facets = plugins.flatMap((plugin) => Object.values(plugin.facets));
	for (const { path, name, registry } of keptValues(typescript, await realpath(dir), facets, conditions))
		findings.warning(
			join(dir, path),
			`${name} keeps what ${registry} handed out when this ran, and a method uses it later: once its plugin is updated, ` +
				"that is the old one. Keep the registry, and read its value at each use (`rules.value.check(…)`)",
		);
}

/** What a package's `package.json` repeats of its one plugin's manifest: the version and the description. */
type PackagedManifest = { readonly version: string; readonly description: string };

/** A plugin's manifest as the repository is judged by it: what its package repeats, what it requires and has a source for. */
type CheckedManifest = PackagedManifest & {
	readonly name: string;
	readonly requires: readonly PluginName[];
	readonly sourced: ReadonlySet<string>;
};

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
 * One plugin's own files at `location`: its manifest (A's reader, not shipped), its maker's name, its name's dashes, its
 * README and CHANGELOG, its page code's reads of the address. Answers what the repository is judged by of the manifest when it reads.
 */
async function checkPlugin(
	plugin: Plugin,
	location: PluginLocation,
	version: string,
	findings: Findings,
	context: Context,
): Promise<CheckedManifest | undefined> {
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
			`${name}: pi and earendil names are reserved for Pi Roam's shipped plugins: name it yours (acme.polls)`,
		);
	await checkMaker(location, name, findings, context);
	const dashed = dashedNameWarning(name);
	if (dashed !== undefined) findings.warning(manifestPath, `${dashed}; one-word parts read alike everywhere`);
	await checkReadme(location, title, findings, context);
	await checkPageAddress(plugin, findings, context);
	const changelog = await readPluginFile(location, { kind: "changelog" }, context);
	if (changelog.kind === "text" && changelogSince(changelog.text, read.manifest.version) === null)
		findings.warning(
			join(plugin.dir, "CHANGELOG.md"),
			`no "## [${read.manifest.version}]" heading for plugin.json's version: add the release's entry`,
		);
	const { description, requires, requiresFrom = [] } = read.manifest;
	const sourced = new Set<string>(requiresFrom.map(({ plugin: each }) => each));
	return { name, version: read.manifest.version, description, requires, sourced };
}

/** `plugin.ts` beside the facets declares the manifest's name, by A's one reader. */
async function checkMaker(location: PluginLocation, name: string, findings: Findings, context: Context): Promise<void> {
	const path = join(location.makerDir, "plugin.ts");
	const maker = await readPluginFile(location, { kind: "maker" }, context);
	if (maker.kind === "none") {
		findings.warning(path, `missing: export const <name>Plugin = plugin("${name}") makes the plugin's names`);
		return;
	}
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

/** The page code asks Pi's page for its address, never the browser: a warning per file that does. */
async function checkPageAddress(plugin: Plugin, findings: Findings, context: Context): Promise<void> {
	const facet = plugin.facets.web;
	if (facet === undefined) return;
	for (const { path, reads } of await addressReads(facet, context))
		findings.warning(
			path,
			`reads ${reads.join(" and ")}: ask Pi's page where it is, useRoute() in a component, currentAddress() ` +
				"elsewhere (both /v1/web); the browser's address can be spelled differently",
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
	if (!first.startsWith("# ") || paragraph === undefined || HEADING.test(paragraph)) {
		findings.error(path, `start it with "# ${title}" and a paragraph saying what the plugin does`);
		return;
	}
	if (first.slice(2).trim() !== title)
		findings.warning(path, `its heading "${first.slice(2).trim()}" is not plugin.json's title "${title}"`);
}

/** A Markdown ATX heading line: up to three spaces, one to six `#`, then a space or the line's end. */
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;

/** Why a plugin file isn't text: missing, too large, not UTF-8, outside the plugin, unreadable. */
function unread(
	file: string,
	text: { readonly kind: "none" } | { readonly kind: "unshown"; readonly why: string },
): string {
	if (text.kind === "none") return `${file} is missing`;
	return text.why === "too_large" ? `${file} is larger than 16 KiB` : `${file} can't be read (${text.why})`;
}

/**
 * One effective package (`dir`, holding `plugins`): `package.json` (a trust boundary) parses and is `type: module`;
 * `@earendil-works/pi-roam` a fitting peer and a dev dependency at one exact version, no host package installed (there and at a workspace's
 * install top); its `exports` name files, expose no `own*.ts` and each plugin's contracts; a one-plugin package's
 * version is its manifest's (`only`); the metadata npm finds it by (`checkMetadata`); its tsconfig extends Pi Roam's
 * tsconfig base.
 */
async function checkPackage(
	dir: string,
	plugins: readonly Plugin[],
	locations: ReadonlyMap<Plugin, PluginLocation>,
	only: PackagedManifest | undefined,
	version: string,
	findings: Findings,
	context: Context,
): Promise<void> {
	const path = join(dir, "package.json");
	const pkg = await packageJson(path, findings);
	if (pkg === undefined) return;
	if (pkg.type !== "module") findings.error(path, '"type": "module" is missing: plugins ship as ES modules');
	const range = piRoamPeerRange(pkg);
	if (range === undefined) findings.error(path, `peerDependencies needs "${PI_ROAM_PACKAGE}": "^${version}"`);
	else if (typeof range !== "string") findings.error(path, range.why);
	else if (!peerRangeFits(range, version))
		findings.error(
			path,
			`the ${PI_ROAM_PACKAGE} peer range ${range} doesn't admit Pi Roam ${version}: "^${version}"`,
		);
	hostDependencies(path, pkg, findings);
	// A workspace's install top installs its own dependencies too: no host package there either.
	const top = plugins[0]!.package!.top;
	const topPkg = top === dir ? undefined : await packageJson(join(top, "package.json"), findings);
	if (topPkg !== undefined) hostDependencies(join(top, "package.json"), topPkg, findings);
	checkWrittenFor(path, pkg, topPkg, typeof range === "string" ? range : undefined, version, findings);
	if (only !== undefined && pkg.version !== only.version)
		findings.error(
			path,
			`version ${JSON.stringify(pkg.version)} is not plugin.json's ${only.version}: make them one`,
		);
	checkMetadata(path, pkg, only, findings);
	await checkExports(dir, pkg.exports, plugins, locations, findings, context);
	await checkTsconfig(dir, findings);
}

/**
 * A warning unless `pkg`, or the workspace's `topPkg`, develops with one exact version of Pi Roam: a Pi gives the plugin
 * the contract files of that version (`plugin-sources/contract-package.ts`), and a range says only the lowest. Files (`file:`)
 * stay for a plugin under development against a checkout. And one where the peer range `range` admits an older Pi Roam than
 * that: it builds the plugin with its own contract files, which lack what came later.
 */
function checkWrittenFor(
	path: string,
	pkg: Record<string, unknown>,
	topPkg: Record<string, unknown> | undefined,
	range: string | undefined,
	version: string,
	findings: Findings,
): void {
	const dev = [pkg, topPkg]
		.map((each) => record(each?.devDependencies)[PI_ROAM_PACKAGE])
		.find((each) => each !== undefined);
	if (typeof dev === "string" && exactVersion(dev)) {
		const older = range === undefined ? undefined : olderAdmitted(range, dev);
		if (older !== undefined)
			findings.warning(
				path,
				`the ${PI_ROAM_PACKAGE} peer range ${range} admits Pi Roam ${older}, older than the ${dev} you develop with, and without what came since: write "^${dev}", or test the plugin with ${older} too`,
			);
		return;
	}
	if (typeof dev === "string" && /^(?:file|link|portal|workspace):/.test(dev)) return;
	findings.warning(
		path,
		`devDependencies ${dev === undefined ? "has no" : `has ${JSON.stringify(dev)} for`} ${PI_ROAM_PACKAGE}: write the exact version you develop and test with ("${version}"). A newer Pi Roam gives the plugin that version's contracts; without it, those of the lowest version the plugin's range admits`,
	);
}

/**
 * Warnings on the metadata npm shows and searches (writing-plugins.md, step 8): the keyword `PI_ROAM_KEYWORD`, a
 * license, and a one-plugin package's description the manifest's (`only`). Warnings: a plugin never published needs
 * none. No `repository` rule: a new repository has no remote, and an invented one would be worse than none.
 */
function checkMetadata(
	path: string,
	pkg: Record<string, unknown>,
	only: PackagedManifest | undefined,
	findings: Findings,
): void {
	const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : [];
	if (!keywords.includes(PI_ROAM_KEYWORD))
		findings.warning(path, `keywords has no "${PI_ROAM_KEYWORD}": npm's search finds Pi Roam plugins by it`);
	if (pkg.license === undefined)
		findings.warning(path, 'no "license": npm shows it, and nobody may reuse the code without one ("MIT")');
	if (only !== undefined && pkg.description !== only.description)
		findings.warning(path, "description is not plugin.json's: make them one (npm shows package.json's)");
}

/** `path`'s `package.json` (a trust boundary) as an object; an error found and none when it isn't one. */
async function packageJson(path: string, findings: Findings): Promise<Record<string, unknown> | undefined> {
	try {
		const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("no object");
		return parsed as Record<string, unknown>;
	} catch (error) {
		findings.error(path, `can't be read: ${(error as Error).message}`);
		return undefined;
	}
}

/**
 * An error when `pkg` (at `path`) installs `@earendil-works/pi-roam` or a host package, as the sources' install refuses
 * it.
 */
function hostDependencies(path: string, pkg: Record<string, unknown>, findings: Findings): void {
	const host = hostDependencyIn(pkg, HOST_PACKAGES);
	if (host !== undefined)
		findings.error(
			path,
			`${host.name} in ${host.field} is the Pi's, never installed by a plugin: make it a peer (${PI_ROAM_PACKAGE}) or drop it (a host package)`,
		);
}

/** A parsed field as a record: an object's entries, else none. */
function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

/** The package's `exports`: each exact target a file, no `own*.ts` exposed, each plugin's contract files exposed. */
async function checkExports(
	dir: string,
	exports: unknown,
	plugins: readonly Plugin[],
	locations: ReadonlyMap<Plugin, PluginLocation>,
	findings: Findings,
	context: Context,
): Promise<void> {
	const path = join(dir, "package.json");
	const exposed = await exposedFiles(exports, packageFiles(dir, context)).catch((error: NodeJS.ErrnoException) => {
		findings.warning(path, `exports can't be judged: ${error.code ?? error.message} reading the package's files`);
		return undefined;
	});
	if (exposed === undefined) return;
	for (const target of exposed.missing) findings.error(path, `exports ${target} names no file`);
	for (const target of exposed.unresolved) findings.warning(path, `exports ${target} can't be resolved by the check`);
	for (const file of exposed.files)
		if (/(^|\/)own(\.[a-z]+)?\.ts$/.test(file))
			findings.error(path, `exports expose ${file}: own files are the plugin's alone, export its contracts only`);
	// The facet files' real folders, the locations' (a `src/` linking elsewhere in the package is its target), each
	// listed once.
	const facetDirs = new Set(plugins.map((plugin) => locations.get(plugin)!.makerDir));
	for (const facetDir of facetDirs) {
		const shown = relative(dir, facetDir);
		if (shown.startsWith("..")) continue;
		for (const entry of await readdir(facetDir, { withFileTypes: true })) {
			if (!entry.isFile() || !/^contract(\.[a-z]+)?\.ts$/.test(entry.name)) continue;
			const file = [...shown.split(sep).filter((part) => part !== ""), entry.name].join("/");
			if (!exposed.files.has(file))
				findings.warning(
					join(facetDir, entry.name),
					`not in package.json's exports: other plugins can't import it ("./${file}")`,
				);
		}
	}
}

/** Pi Roam's tsconfig base, as a repository's `tsconfig.json` extends it. */
const TSCONFIG_BASE = `${PI_ROAM_PACKAGE}/tsconfig.plugin.json`;

/** The package's `tsconfig.json` extends Pi Roam's tsconfig base (JSON with comments: one it can't read is said). */
async function checkTsconfig(dir: string, findings: Findings): Promise<void> {
	const path = join(dir, "tsconfig.json");
	const text = await readFile(path, "utf8").catch(() => undefined);
	const advice = `extend "${TSCONFIG_BASE}": Pi Roam's compiler options, which other plugins' contracts are checked with`;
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
