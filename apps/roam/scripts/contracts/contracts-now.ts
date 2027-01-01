// What plugins are built against and what serves it, in this checkout (`contractsNow`): every contract, registry and
// component token the contract files of the built-in plugins and the base's entry points export, a contract's versions
// with their fingerprints, a registry's entries and a token's props as shapes, and the versions the facets serve, read
// by running each facet's setup, which only declares. What a release had of it is `test/released-contracts.json`
// (`write-released-contracts.ts`); the two compared: `src/plugin-kit/contracts/contract-breaks.ts`.
//
// It imports every facet of the server, a worker and the page in this process: the page's through hooks for what only
// its build loads (`.tsx`, styles, assets). So it runs in a process of its own.

import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Contract, Registry } from "@earendil-works/chord";
import type { Facet as ChordFacet, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import * as is from "typescript/ast/is";
import * as typescriptFiles from "typescript/fs";
import * as typescript from "typescript/sync";
import { contractData } from "../../../../packages/chord/src/contracts/internal.ts";
import {
	type ComponentContract,
	type ObjectContract,
	type PluginContract,
	type PluginContracts,
	type RegistryContract,
	type RegistryMappings,
	registryAccepts,
} from "../../src/plugin-kit/contracts/contracts.ts";
import { type Shape, typedExports } from "../../src/plugin-kit/contracts/type-shapes.ts";
import { loadPageModules } from "./page-modules.ts";
import type { FacetHostKind, ServedNow, ServedOn } from "./served.ts";

type Facet = ChordFacet<PiRoamPrincipal>;

/** This checkout's `apps/roam`, by its real path, as TypeScript names its files. */
const ROAM = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));

const CONTRACT_FILES = ["contract.ts", "contract.server.ts", "contract.worker.ts", "contract.web.ts"];
const ENTRY_POINTS = ["index.ts", "server.ts", "worker.ts", "web.ts", "web-kit.ts"];
const FACETS = { server: ["server.ts"], worker: ["worker.ts"], web: ["web.ts", "web.tsx"] } as const;

/** The base's own facets: the module, its host, and the facet it exports, made with the process values no setup reads. */
const BASE_FACETS: readonly {
	readonly file: string;
	readonly on: FacetHostKind;
	readonly facet: (module: never) => Facet;
}[] = [
	{ file: "src/server.ts", on: "server", facet: (m: Makes<"serverCoreFacet">) => m.serverCoreFacet({ config: {} }) },
	{ file: "src/page-plugins-server.ts", on: "server", facet: (m: Makes<"pagePluginsFacet">) => m.pagePluginsFacet() },
	{ file: "src/page-errors-server.ts", on: "server", facet: (m: Makes<"pageErrorsFacet">) => m.pageErrorsFacet() },
	{ file: "src/things/server.ts", on: "server", facet: (m: { readonly default: Facet }) => m.default },
	{ file: "src/worker.ts", on: "worker", facet: (m: Makes<"workerCoreFacet">) => m.workerCoreFacet() },
	{ file: "src/web/page-facet.ts", on: "web", facet: (m: Makes<"pageFacet">) => m.pageFacet() },
	{
		file: "src/things/page-registries.ts",
		on: "web",
		facet: (m: { readonly thingsPageFacet: Facet }) => m.thingsPageFacet,
	},
];

/** A module exporting a function that makes a facet of values only its objects read. */
type Makes<Name extends string> = { readonly [N in Name]: (values?: unknown) => Facet };

/** What one host's facets serve, by name: an object's versions with their fingerprints, a registry's provider. */
type Served = {
	readonly objects: Map<string, Record<number, string>>;
	readonly registries: Map<string, { readonly version: number; readonly mappings: RegistryMappings }>;
};

/** See the file's head. */
export async function contractsNow(): Promise<PluginContracts & { readonly serves: ServedNow }> {
	loadPageModules();
	const served = await servedByHost();
	const files = [...pluginFiles(CONTRACT_FILES), ...ENTRY_POINTS.map((name) => join(ROAM, "src/api/v1", name))];
	const { exports, contexts, types } = typedExports(
		{ sync: typescript, files: typescriptFiles, is },
		ROAM,
		files,
		new Set(["Registry", "ComponentToken"]),
		reachedBy(pluginFiles(CONTRACT_FILES)),
	);
	const contracts: Record<string, PluginContract> = {};
	for (const file of files) {
		const typed = exports.get(file)!;
		// The modules are found, not known: each imported by its path.
		for (const [name, value] of Object.entries(await import(pathToFileURL(file).href))) {
			const found = contractOf(value, typed.get(name), served);
			// One exported twice is one (the base's entry points export its contract files' names).
			if (found !== undefined) contracts[found.name] ??= { at: `${shown(file)} ${name}`, ...found.contract };
		}
	}
	for (const { file, name, value } of contexts)
		contracts[`${pluginOf(file)}.${name}`] = { at: shown(file), kind: "context", value };
	const on = ({ objects, registries }: Served): ServedOn => ({
		objects: Object.fromEntries([...objects].sort(byName)),
		registries: Object.fromEntries(
			[...registries].sort(byName).map(([name, { version, mappings }]) => {
				const contract = contracts[name];
				const readable = contract?.kind === "registry" && contract.entry === "never";
				return [name, registryVersions(version, mappings, readable)];
			}),
		),
	});
	return {
		contracts: Object.fromEntries(Object.entries(contracts).sort(byName)),
		types,
		serves: { server: on(served.server), worker: on(served.worker), web: on(served.web) },
	};
}

/**
 * The versions of a registry its provider of `version` serves with `mappings`, and whom: its own, and each older one
 * whose readers it maps a value for, its contributors too where it maps their entries. `readable`: nobody contributes.
 */
function registryVersions(
	version: number,
	mappings: RegistryMappings,
	readable: boolean,
): Readonly<Record<number, "entries" | "readers">> {
	const older = Object.entries(mappings).flatMap(([each, { contribution, value }]) =>
		value === undefined ? [] : [[each, contribution === undefined ? "readers" : "entries"] as const],
	);
	return Object.fromEntries([...older, [version, readable ? "readers" : "entries"]]);
}

function byName([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** What plugins are built against in the exported `value`, whose type has the arguments `typed`: a name and contract. */
function contractOf(
	value: unknown,
	typed: readonly Shape[] | undefined,
	served: Readonly<Record<FacetHostKind, Served>>,
): { readonly name: string; readonly contract: WithoutPlace } | undefined {
	// An export of any type: looked at, as at a trust boundary.
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	const { name } = value as { readonly name?: unknown };
	if (typeof name !== "string") return undefined;
	if (typed !== undefined) {
		const [first, second] = typed as readonly [Shape, Shape | undefined];
		if (second === undefined) return { name, contract: { kind: "component", props: first } };
		const { version } = value as Registry<unknown, unknown>;
		// Taken everywhere it is served: a plugin may contribute on any of its hosts.
		const each = Object.values(served).flatMap(({ registries }) => registries.get(name) ?? []);
		const [some = [], ...rest] = each.map(({ mappings }) => registryAccepts(mappings, first));
		const accepts = some.filter((older) => rest.every((others) => others.includes(older)));
		return { name, contract: { kind: "registry", version, accepts, entry: first, value: second } };
	}
	// A kind and an interface have theirs as `contract`.
	const contract = "contract" in value ? value.contract : value;
	if (!isContract(contract)) return undefined;
	const versions = contractData(contract).versions.map(({ version, fingerprint }) => [version, fingerprint] as const);
	return {
		name: contract.name,
		contract: {
			kind: "object",
			versions: Object.fromEntries(versions),
			served: versions.flatMap(([version, fingerprint]) =>
				Object.values(served).some(({ objects }) => objects.get(contract.name)?.[version] === fingerprint)
					? [version]
					: [],
			),
		},
	};
}

type WithoutPlace = ObjectContract | RegistryContract | ComponentContract;

/** Whether `value` is a declared contract: Chord knows its own, and throws for anything else. */
function isContract(value: unknown): value is Contract {
	try {
		contractData(value as Contract);
		return true;
	} catch {
		return false;
	}
}

/** What the built-in plugins' facets and the base's serve on each host, each setup run with a host that only notes it. */
async function servedByHost(): Promise<Readonly<Record<FacetHostKind, Served>>> {
	const nothing = (): Served => ({ objects: new Map(), registries: new Map() });
	const served = { server: nothing(), worker: nothing(), web: nothing() };
	const note = (kind: FacetHostKind, facet: Facet) =>
		facet.setup(
			{
				serve: (type: Contract | Registry<unknown, unknown>, implementation: unknown, options?: Accepting) => {
					const { objects, registries } = served[kind];
					if (type.kind === "registry") {
						const { accepts = {} } = implementation as { readonly accepts?: RegistryMappings };
						registries.set(type.name, { version: type.version, mappings: accepts });
						return;
					}
					const older = Object.entries(options?.accepts ?? {}).filter(([, mappings]) => !refuses(mappings));
					const versions = new Set([...older.map(([version]) => Number(version)), type.version]);
					const all = contractData(type).versions.filter(({ version }) => versions.has(version));
					objects.set(
						type.name,
						Object.fromEntries(all.map(({ version, fingerprint }) => [version, fingerprint])),
					);
				},
				references: () => unread("references"),
				principalKey: () => unread("principalKey"),
			} as never,
			{ contribute: () => {} },
		);
	for (const kind of Object.keys(FACETS) as FacetHostKind[])
		for (const file of pluginFiles(FACETS[kind])) note(kind, (await import(pathToFileURL(file).href)).default);
	for (const { file, on, facet } of BASE_FACETS)
		note(on, facet((await import(pathToFileURL(join(ROAM, file)).href)) as never));
	return served;
}

/** What `host.serve` takes of an object's older versions. */
type Accepting = { readonly accepts?: Readonly<Record<number, unknown>> };

/** Whether an older version's `mappings` refuse it: a member refused cuts off everybody built against it. */
function refuses(mappings: unknown): boolean {
	return (
		mappings === "refuse" ||
		(typeof mappings === "object" && mappings !== null && Object.values(mappings).some(refuses))
	);
}

function unread(what: string): never {
	throw new Error(`contracts: a facet's setup reads host.${what}: give it one here`);
}

/** The built-in plugins' files of the names `names`, absolute. */
function pluginFiles(names: readonly string[]): readonly string[] {
	const plugins = readdirSync(join(ROAM, "plugins")).filter((name) =>
		existsSync(join(ROAM, "plugins", name, "plugin.json")),
	);
	return plugins
		.flatMap((plugin) => names.map((name) => join(ROAM, "plugins", plugin, name)))
		.filter((file) => existsSync(file));
}

/** The modules `files` import by relative path, and those theirs: what a plugin that imports one carries. */
function reachedBy(files: readonly string[]): readonly string[] {
	const reached = new Set(files);
	for (const file of reached)
		for (const [, specifier] of readFileSync(file, "utf8").matchAll(/(?:\bfrom|\bimport)\s*"(\.[^"]+\.tsx?)"/g))
			reached.add(join(dirname(file), specifier!));
	return [...reached];
}

/** The name of the built-in plugin `file` is of, as its manifest declares it. */
function pluginOf(file: string): string {
	const folder = join(ROAM, "plugins", relative(join(ROAM, "plugins"), file).split(sep)[0]!);
	return (JSON.parse(readFileSync(join(folder, "plugin.json"), "utf8")) as { readonly name: string }).name;
}

/** `file` as an author reads it: from `apps/roam`, with slashes. */
function shown(file: string): string {
	return relative(ROAM, file).replaceAll("\\", "/");
}
