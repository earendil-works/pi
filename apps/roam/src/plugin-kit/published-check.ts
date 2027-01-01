// `pi-roam plugin check --published`: what a plugin repository's contract files break for the plugins built with its last
// published version (plugins.md §6, "When other plugins use yours"): a version changed in place or served no more, a
// registry's entry, a component's props, a schema, a function. Of the published version only the contract files run, in a
// sandbox that reaches nothing (`contracts/contract-files.ts`): its name on npm may be somebody else's.
//
// It also says where the plugin keeps another plugin's functions past an update of that one (`kept-values.ts`): both read
// types, so both run the TypeScript the author has installed in the repository. The plain `pi-roam plugin check` runs
// nothing of the folder it is given, which may be a plugin its person doesn't trust.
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
import { packageReach, type Reach } from "./contracts/package-reach.ts";
import type { TypeScript } from "./contracts/type-shapes.ts";
import { exposedFiles } from "./exports.ts";
import { installedTypeScript } from "./installed-typescript.ts";
import { keptValues } from "./kept-values.ts";
import { packageFiles } from "./package-files.ts";
import { type PackageAt, type Published, publishedVersion } from "./published-version.ts";

/** What the comparison found, and a line for each package: what it was compared with, or why with nothing. */
export type PublishedCheck = { readonly findings: readonly CheckFinding[]; readonly compared: readonly string[] };

/** How the last published version is found: `publishedVersion`, unless a test has one. */
type Find = (at: PackageAt, context: Context) => Promise<Published>;

/**
 * Compares each package of the repository at `folder` (a real path) with its last published version, and says what it
 * keeps of other plugins'. Runs the TypeScript installed there.
 */
export async function checkPublished(
	folder: string,
	context: Context,
	find: Find = publishedVersion,
): Promise<PublishedCheck> {
	const findings: CheckFinding[] = [];
	const compared: string[] = [];
	for (const own of await packagesIn(folder, context)) {
		const file = (path: string) => relative(folder, join(own.root, path)).split(sep).join("/");
		const typescript = await installedTypeScript(own.top);
		if (typescript === undefined) {
			const text = `${UNCOMPARED}: TypeScript 7.1 isn't installed here, run npm install`;
			findings.push({ level: "error", path: file("package.json"), text });
			continue;
		}
		const conditions = processConditions(process.execArgv, process.env.NODE_OPTIONS);
		for (const { path, name, registry } of keptValues(typescript, own.root, own.facets, conditions))
			findings.push({ level: "warning", path: file(path), text: `${name} keeps what ${registry} ${KEPT}` });
		const answer = await comparePackage(own, typescript, conditions, find, context);
		if (answer.kind === "compared") {
			findings.push(
				...answer.findings.map(({ level, path, text }) => ({ level, path: file(path), text: shown(text) })),
			);
			compared.push(`${file("package.json")}: compared with ${answer.with}`);
		} else if (answer.kind === "nothing")
			compared.push(`${file("package.json")}: ${shown(answer.why)}, nothing to compare with`);
		else {
			const text = `${UNCOMPARED}: ${answer.why}`;
			findings.push({ level: "warning", path: file("package.json"), text: shown(text) });
		}
	}
	return { findings, compared };
}

const UNCOMPARED = "not compared with its last published version";

/** What a kept value does, and what to write instead. */
const KEPT =
	"handed out when this ran, and a method uses it later: once its plugin is updated, that is the old one. Keep the " +
	"registry, and read its value at each use (`rules.value.check(…)`)";

/**
 * `text` as a terminal may print it: what a published package calls a thing, and the error it throws, are anybody's words.
 * On one line, without the characters that steer a terminal, and no longer than a person reads.
 */
function shown(text: string): string {
	return cut(text.replace(/\p{Cc}+/gu, " "), SHOWN_MAX);
}

const SHOWN_MAX = 4_000;

const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max)}…`);

/** One package compared, its findings' paths from its folder; or nothing to compare with, or why it couldn't be. */
type Compared =
	| { readonly kind: "compared"; readonly with: string; readonly findings: readonly CheckFinding[] }
	| { readonly kind: "nothing"; readonly why: string }
	| { readonly kind: "failed"; readonly why: string };

async function comparePackage(
	own: Packaged,
	typescript: TypeScript,
	conditions: readonly string[],
	find: Find,
	context: Context,
): Promise<Compared> {
	const published = await find({ ...own, dir: own.root }, context);
	if (published.kind === "none") return { kind: "nothing", why: "no published version yet" };
	if (published.kind === "unread") return { kind: "failed", why: published.why };
	const root = await realpath(published.dir);
	const then = (await packagesIn(root, context)).find((each) => each.root === root);
	if (then === undefined || then.plugins.length === 0)
		return { kind: "nothing", why: `${published.from} holds no plugin` };
	if (!then.plugins.some((name) => own.plugins.includes(name))) {
		const why = `${published.from} holds ${then.plugins.join(", ")}, another plugin. Is ${own.name} your package's name?`;
		return { kind: "failed", why };
	}
	// What an author's own files do wrong, the type check says; the published one's may need a package that is gone.
	const read = async (files: Packaged, reach: Reach | undefined, whose: string) => {
		try {
			return await packageContracts(files, reach, typescript, conditions, context);
		} catch (error) {
			context.abortSignal?.throwIfAborted();
			return `${whose} contract files can't be read: ${(error as Error).message}`;
		}
	};
	const was = await read(then, packageReach(root), `${published.from}: its`);
	if (typeof was === "string") return { kind: "failed", why: was };
	const is = await read(own, undefined, "this version's");
	if (typeof is === "string") return { kind: "failed", why: is };
	const decided = await saidToBreak(own);
	const findings = contractBreaks(was, is).map((each): CheckFinding => {
		const isSaid = decided.has(each.name);
		// An error only where a plugin that somebody has installed stops working, and nobody decided it.
		const level = each.hits === "installed" && !isSaid ? "error" : "warning";
		return { level, path: each.at.split(" ")[0]!, text: told(each, published.version, isSaid) };
	});
	const gone = then.subpaths.filter((subpath) => !own.subpaths.includes(subpath));
	for (const subpath of gone) {
		const what = `exports has no ${JSON.stringify(subpath)} any more`;
		findings.push({ level: "warning", path: "package.json", text: `${what}. ${HITS.raised(published.version)}` });
	}
	return { kind: "compared", with: published.from, findings };
}

/** A package of a repository: its contract and facet files, its plugins' names, and what finds its published version. */
type Packaged = PackageFilesAt &
	Omit<PackageAt, "dir"> & {
		readonly plugins: readonly string[];
		/** What its `exports` offers, as an importer writes it after the package's name. */
		readonly subpaths: readonly string[];
	};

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
				subpaths: Object.keys(pkg.exports ?? {}).filter((key) => key.startsWith(".")),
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
	// Cut here, so that whom it hits and what to do stay after a large schema.
	const what = cut([key, ...changes].join("; "), SHOWN_MAX - 1_000);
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
