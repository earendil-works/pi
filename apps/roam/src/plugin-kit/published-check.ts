// `pi-roam plugin check --published`: what a plugin repository's contract files break for the plugins built with its last
// published version (plugins.md §6, "When other plugins use yours"): a version changed in place or served no more, a
// registry's entry, a component's props, a schema, a function. Of the published version only the contract files run, in a
// sandbox that reaches nothing (`contracts/contract-files.ts`): its name on npm may be somebody else's.
//
// Why not a list of fingerprints that the author's tool puts into each release instead: the releases made before it have
// none, an author can forget it, and it would speak of the schemas of the Pi Roam it was made with. Here both sides are
// read alike, with the Pi Roam the author has installed.

import { readFile, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { processConditions } from "@earendil-works/chord/surfaces";
import { KINDS } from "../app.ts";
import { discoverOneRepository } from "../repository-discovery.ts";
import type { CheckFinding } from "./check.ts";
import { type ContractBreak, contractBreaks } from "./contracts/contract-breaks.ts";
import { type PackageFilesAt, packageContracts } from "./contracts/package-contracts.ts";
import { exposedFiles } from "./exports.ts";
import { installedTypeScript } from "./installed-typescript.ts";
import { packageFiles } from "./package-files.ts";
import { type PackageAt, type Published, publishedVersion } from "./published-version.ts";

/** What the comparison found, and a line for each package it compared, or had nothing to compare with. */
export type PublishedCheck = { readonly findings: readonly CheckFinding[]; readonly compared: readonly string[] };

/** Compares each package of the repository at `folder` (a real path) that exports contracts; `find` finds what with. */
export async function checkPublished(
	folder: string,
	context: Context,
	find: (at: PackageAt, context: Context) => Promise<Published> = publishedVersion,
): Promise<PublishedCheck> {
	const findings: CheckFinding[] = [];
	const compared: string[] = [];
	for (const own of await packagesIn(folder, context)) {
		if (own.contracts.length === 0) continue;
		const file = (path: string) => relative(folder, join(own.root, path)).split(sep).join("/");
		const add = (level: CheckFinding["level"], path: string, text: string) =>
			findings.push({ level, path: file(path), text });
		const typescript = await installedTypeScript(own.top);
		if (typescript === undefined) {
			add(
				"error",
				"package.json",
				"not compared with its last published version: TypeScript 7.1 isn't installed here, run npm install",
			);
			continue;
		}
		const published = await find({ ...own, dir: own.root }, context);
		if (published.kind === "none") {
			compared.push(`${file("package.json")}: no published version yet, nothing to compare with`);
			continue;
		}
		if (published.kind === "unread") {
			add("warning", "package.json", `not compared with its last published version: ${published.why}`);
			continue;
		}
		const root = await realpath(published.dir);
		const then = (await packagesIn(root, context)).find((each) => each.root === root);
		if (then === undefined || !then.plugins.some((name) => own.plugins.includes(name))) {
			const holds = then === undefined || then.plugins.length === 0 ? "no plugin" : then.plugins.join(", ");
			add(
				"error",
				"package.json",
				`${own.name} (${published.from}) is somebody else's package, it holds ${holds}: give yours a name of its own`,
			);
			continue;
		}
		const conditions = processConditions(process.execArgv, process.env.NODE_OPTIONS);
		const was = await packageContracts(then, typescript, conditions, context);
		const is = await packageContracts(own, typescript, conditions, context);
		const decided = await saidToBreak(own);
		for (const each of contractBreaks(was, is)) {
			const isSaid = decided.has(each.name);
			const isError = (each.hits === "installed" || each.hits === "stored") && !isSaid;
			add(isError ? "error" : "warning", each.at.split(" ")[0]!, told(each, published.version, isSaid));
		}
		compared.push(`${file("package.json")}: compared with ${published.from}`);
	}
	return { findings, compared };
}

/** A package of a repository: its contract and facet files, its plugins' names, and what finds its published version. */
type Packaged = PackageFilesAt & Omit<PackageAt, "dir"> & { readonly plugins: readonly string[] };

/** The packages of the plugins in the repository at `folder`, as a Pi finds them there. */
async function packagesIn(folder: string, context: Context): Promise<readonly Packaged[]> {
	const { plugins } = await discoverOneRepository(folder, Object.keys(KINDS), context, "repository");
	const packages = new Map<string, typeof plugins>();
	for (const plugin of plugins)
		if (plugin.package !== undefined)
			packages.set(plugin.package.dir, [...(packages.get(plugin.package.dir) ?? []), plugin]);
	return Promise.all(
		[...packages].map(async ([root, held]): Promise<Packaged> => {
			const pkg = await jsonOf(join(root, "package.json"));
			const { files } = await exposedFiles(pkg.exports, packageFiles(root, context));
			const names = await Promise.all(held.map(async ({ dir }) => (await jsonOf(join(dir, "plugin.json"))).name));
			return {
				root,
				top: held[0]!.package!.top,
				name: pkg.private === true || typeof pkg.name !== "string" ? undefined : pkg.name,
				version: typeof pkg.version === "string" ? pkg.version : "",
				plugins: names.filter((name) => typeof name === "string"),
				contracts: [...files].filter((file) => /\.(?:[cm]?[jt]s|tsx)$/.test(file)).map((file) => join(root, file)),
				facets: held.flatMap(({ facets }) => Object.values(facets)),
			};
		}),
	);
}

/** The JSON object at `path`, a trust boundary; an empty one where there is none (`pi-roam plugin check` says so). */
async function jsonOf(path: string): Promise<Readonly<Record<string, unknown>>> {
	try {
		const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
		return typeof parsed === "object" && parsed !== null ? (parsed as Readonly<Record<string, unknown>>) : {};
	} catch {
		return {};
	}
}

/** The words the package's changelog has under "Breaking Changes" of its version: a break of a name there is decided. */
async function saidToBreak({ root, version }: Packaged): Promise<ReadonlySet<string>> {
	const changelog = await readFile(join(root, "CHANGELOG.md"), "utf8").catch(() => "");
	const release = changelog.split(/^## /m).find((entry) => entry.startsWith(`[${version}]`)) ?? "";
	const breaking = release.split(/^### /m).find((part) => part.startsWith("Breaking Changes")) ?? "";
	return new Set(breaking.match(/[\w-]+(?:\.[\w-]+)*/g));
}

/** `broken`, since release `version`, as its author reads it: what changed, who breaks, what to do. */
function told({ key, changes = [], hits, instead }: ContractBreak, version: string, isSaid: boolean): string {
	const what = [key, ...changes].join("; ");
	if (isSaid) return `${what}, as CHANGELOG.md says under "Breaking Changes". ${HITS[hits](version)}`;
	return `${what}. ${HITS[hits](version)} Instead: ${instead}`;
}

/** Whom each break hits. */
const HITS: Readonly<Record<ContractBreak["hits"], (version: string) => string>> = {
	installed: (version) => `Plugins built with ${version} break by it as soon as this version is installed.`,
	stored: (version) =>
		`A plugin built with ${version} that keeps it in a table can't open that table once it is built with this version.`,
	raised: (version) =>
		`Plugins built with ${version} keep their copy; whoever builds with this version has to change their code.`,
	unsure: (version) =>
		`Plugins built with ${version} break by it, unless it is served where this check didn't find it.`,
};
