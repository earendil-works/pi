// What plugins are built against and what serves it, in this checkout (`contractsNow`): every contract, registry and
// component token the contract files of the built-in plugins and the base's entry points export, a contract's versions
// with their fingerprints, a registry's entries and a token's props as shapes, and the versions the facets serve, read
// by running each facet's setup, which only declares. What a release had of it is `test/released-contracts.json`
// (`write-released-contracts.ts`); the two compared: `src/plugin-kit/contracts/contract-breaks.ts`.
//
// It imports every facet of the server, a worker and the page in this process: the page's through hooks for what only
// its build loads (`.tsx`, styles, assets). So it runs in a process of its own.

import { existsSync, readdirSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Contract, Registry } from "@earendil-works/chord";
import type { Facet as ChordFacet, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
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

type Facet = ChordFacet<PiRoamPrincipal>;

/**
 * What today's facets serve, whether a contract file exports it or not (an older release's contract kept beside the
 * newest under a name of its own): per object each version served with its fingerprint (two objects of one name on two
 * hosts: both's), per registry the versions.
 */
export type ServedNow = {
	readonly objects: Readonly<Record<string, readonly ServedVersion[]>>;
	readonly registries: Readonly<Record<string, readonly number[]>>;
};

/** A version of an object, with its fingerprint. */
type ServedVersion = { readonly version: number; readonly fingerprint: string };

/** This checkout's `apps/roam`, by its real path, as TypeScript names its files. */
const ROAM = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));

const CONTRACT_FILES = ["contract.ts", "contract.server.ts", "contract.worker.ts", "contract.web.ts"];
const ENTRY_POINTS = ["index.ts", "server.ts", "worker.ts", "web.ts", "web-kit.ts"];
const FACETS = ["server.ts", "worker.ts", "web.ts", "web.tsx"];

/** The base's own facets: the module, and the facet it exports, made with the process values no setup reads. */
const BASE_FACETS: readonly { readonly file: string; readonly facet: (module: never) => Facet }[] = [
	{ file: "src/server.ts", facet: (m: Makes<"serverCoreFacet">) => m.serverCoreFacet({ config: {} }) },
	{ file: "src/page-plugins-server.ts", facet: (m: Makes<"pagePluginsFacet">) => m.pagePluginsFacet() },
	{ file: "src/page-errors-server.ts", facet: (m: Makes<"pageErrorsFacet">) => m.pageErrorsFacet() },
	{ file: "src/things/server.ts", facet: (m: { readonly default: Facet }) => m.default },
	{ file: "src/worker.ts", facet: (m: Makes<"workerCoreFacet">) => m.workerCoreFacet() },
	{ file: "src/web/page-facet.ts", facet: (m: Makes<"pageFacet">) => m.pageFacet() },
	{ file: "src/things/page-registries.ts", facet: (m: { readonly thingsPageFacet: Facet }) => m.thingsPageFacet },
];

/** A module exporting a function that makes a facet of values only its objects read. */
type Makes<Name extends string> = { readonly [N in Name]: (values?: unknown) => Facet };

/** What the facets serve, by name: a contract's versions their providers bind, a registry's provider. */
type Served = {
	readonly objects: ReadonlyMap<string, readonly ServedVersion[]>;
	readonly registries: ReadonlyMap<string, { readonly version: number; readonly mappings: RegistryMappings }>;
};

/** See the file's head. */
export async function contractsNow(): Promise<PluginContracts & { readonly serves: ServedNow }> {
	loadPageModules();
	const served = await servedVersions();
	const files = [...pluginFiles(CONTRACT_FILES), ...ENTRY_POINTS.map((name) => join(ROAM, "src/api/v1", name))];
	const { exports, types } = typedExports(
		{ sync: typescript, files: typescriptFiles },
		ROAM,
		files,
		new Set(["Registry", "ComponentToken"]),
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
	const registries = Object.fromEntries(
		[...served.registries].map(([name, { version, mappings }]) => {
			const contract = contracts[name];
			const entry = contract?.kind === "registry" ? contract.entry : "never";
			return [name, [...registryAccepts(mappings, entry), version]];
		}),
	);
	return {
		contracts: Object.fromEntries(Object.entries(contracts).sort(([a], [b]) => (a < b ? -1 : 1))),
		types,
		serves: { objects: Object.fromEntries(served.objects), registries },
	};
}

/** What plugins are built against in the exported `value`, whose type has the arguments `typed`: a name and contract. */
function contractOf(
	value: unknown,
	typed: readonly Shape[] | undefined,
	served: Served,
): { readonly name: string; readonly contract: WithoutPlace } | undefined {
	// An export of any type: looked at, as at a trust boundary.
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	const { name } = value as { readonly name?: unknown };
	if (typeof name !== "string") return undefined;
	if (typed !== undefined) {
		const [first, second] = typed as readonly [Shape, Shape | undefined];
		if (second === undefined) return { name, contract: { kind: "component", props: first } };
		const { version } = value as Registry<unknown, unknown>;
		const accepts = registryAccepts(served.registries.get(name)?.mappings ?? {}, first);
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
			served: (served.objects.get(contract.name) ?? [])
				.filter(({ version, fingerprint }) => versions.some(([v, f]) => v === version && f === fingerprint))
				.map(({ version }) => version),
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

/** What the built-in plugins' facets and the base's serve, each setup run with a host that only notes it. */
async function servedVersions(): Promise<Served> {
	const objects = new Map<string, readonly ServedVersion[]>();
	const registries: Map<string, { readonly version: number; readonly mappings: RegistryMappings }> = new Map();
	const note = (facet: Facet) =>
		facet.setup(
			{
				serve: (type: Contract | Registry<unknown, unknown>, implementation: unknown, options?: Accepting) => {
					if (type.kind === "registry") {
						const { accepts = {} } = implementation as { readonly accepts?: RegistryMappings };
						registries.set(type.name, { version: type.version, mappings: accepts });
						return;
					}
					const older = Object.entries(options?.accepts ?? {}).filter(([, mappings]) => !refuses(mappings));
					const versions = new Set([...older.map(([version]) => Number(version)), type.version]);
					const all = contractData(type).versions.filter(({ version }) => versions.has(version));
					objects.set(type.name, [...(objects.get(type.name) ?? []), ...all]);
				},
				references: () => unread("references"),
				principalKey: () => unread("principalKey"),
			} as never,
			{ contribute: () => {} },
		);
	for (const file of pluginFiles(FACETS)) note((await import(pathToFileURL(file).href)).default);
	for (const { file, facet } of BASE_FACETS)
		note(facet((await import(pathToFileURL(join(ROAM, file)).href)) as never));
	return { objects, registries };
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

/** `file` as an author reads it: from `apps/roam`, with slashes. */
function shown(file: string): string {
	return relative(ROAM, file).replaceAll("\\", "/");
}
