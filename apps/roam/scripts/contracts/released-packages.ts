// What the contract files of a released Pi Roam declare on today's base (`releasedDeclarations`): a plugin written for
// it is built with its package's files (`src/plugin-sources/contract-package.ts`), whose imports of the base's modules
// are today's. Private ones are there too, those no contract file exports but an exported function may reach: an old
// plugin's copy of that function asks for them for good. It loads them in this process, each package's files importing
// each other; so it runs in a process of its own.

import { readdirSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Contract } from "@earendil-works/chord";
import { contractData } from "../../../../packages/chord/src/contracts/internal.ts";
import { KINDS } from "../../src/app.ts";

/** A contract or registry a package's files declare: where, and what it asks the running Pi for. */
export type ReleasedDeclaration = {
	readonly at: string;
	readonly kind: "contract" | "interface" | "registry";
	readonly name: string;
	readonly version: number;
	/** A registry has none. */
	readonly fingerprint: string | undefined;
};

/** The modules every host gives a plugin: the running Pi's, whatever file imports them. */
const HOST_MODULES: ReadonlySet<string> = new Set(Object.values(KINDS).flatMap(({ hostPackages }) => hostPackages));

/** See the file's head; `dir` is the folder of the release's whole package. */
export async function releasedDeclarations(dir: string): Promise<readonly ReleasedDeclaration[]> {
	const loaded = loadsFrom(dir);
	const plugins = join(dir, "dist", "plugins");
	for (const plugin of readdirSync(plugins))
		for (const file of readdirSync(join(plugins, plugin)))
			if (/^contract(\.\w+)?\.js$/.test(file)) await import(pathToFileURL(join(plugins, plugin, file)).href);
	const found = new Map<string, ReleasedDeclaration>();
	for (const url of [...loaded].sort()) {
		// The modules are found, not known: each imported by its path.
		for (const [name, value] of Object.entries(await import(url))) {
			const declared = declarationOf(value);
			if (declared === undefined) continue;
			const key = `${declared.name} ${declared.version} ${declared.fingerprint}`;
			if (!found.has(key))
				found.set(key, { ...declared, at: `${url.slice(pathToFileURL(plugins).href.length + 1)} ${name}` });
		}
	}
	return [...found.values()];
}

/**
 * The modules `paths` (`plugins/harness/contract`) of a release's package in `dir`, on today's base, by path: what an old
 * plugin carries of them. The page's need `loadPageModules` first.
 */
export async function releasedModules<Path extends string>(
	dir: string,
	...paths: readonly Path[]
): Promise<Readonly<Record<Path, Readonly<Record<string, unknown>>>>> {
	loadsFrom(dir);
	const load = async (path: Path) =>
		[path, await import(pathToFileURL(join(dir, "dist", `${path}.js`)).href)] as const;
	return Object.fromEntries(await Promise.all(paths.map(load))) as Record<Path, Readonly<Record<string, unknown>>>;
}

/** What `value` declares; `undefined` for everything that is no contract or registry. */
function declarationOf(value: unknown): Omit<ReleasedDeclaration, "at"> | undefined {
	// An export of any type: looked at, as at a trust boundary.
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	if ("kind" in value && value.kind === "registry" && "name" in value && "version" in value)
		return { kind: "registry", name: String(value.name), version: Number(value.version), fingerprint: undefined };
	try {
		const { name, versions } = contractData(("contract" in value ? value.contract : value) as Contract);
		const { version, fingerprint } = versions.at(-1)!;
		const kind = "kind" in value && value.kind === "interface" ? "interface" : "contract";
		return { kind, name, version, fingerprint };
	} catch {
		// Chord knows its own, and throws for anything else.
		return undefined;
	}
}

/**
 * From now on a file of the package in `dir` imports the package's own, by Node's rule for a package importing itself,
 * and the host modules of this checkout, as in a build. Answers the files loaded from it, their addresses, as they load.
 */
function loadsFrom(dir: string): ReadonlySet<string> {
	const within = pathToFileURL(`${dir}/`).href;
	const loaded = new Set<string>();
	registerHooks({
		resolve: (specifier, context, next) => {
			if (context.parentURL?.startsWith(within) === true && HOST_MODULES.has(specifier))
				return next(specifier, { ...context, parentURL: import.meta.url });
			// The compiled files, as a plugin's build takes them: `source` is this checkout's own.
			const own = context.parentURL?.startsWith(within) === true;
			const conditions = context.conditions.filter((each) => !own || each !== "source");
			const found = next(specifier, { ...context, conditions });
			if (found.url.startsWith(within)) loaded.add(found.url);
			return found;
		},
	});
	return loaded;
}
