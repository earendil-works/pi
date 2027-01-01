// What a plugin package gives other plugins, as data (`packageContracts`): every contract, registry, component token,
// context, schema and function its contract files export, and the versions its server code serves. Names, versions and
// fingerprints come from running the contract files in a sandbox (`contract-files.ts`), types and what is served from
// TypeScript alone (`type-shapes.ts`, `served-versions.ts`): no facet runs.

import { relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Type } from "typescript/sync";
import { type Declared, readContractFiles } from "./contract-files.ts";
import { type PluginContract, type PluginContracts, type RegistryMappings, registryAccepts } from "./contracts.ts";
import { type ServedCall, servedVersions } from "./served-versions.ts";
import { readTypes, type Shape, type ShapeReader, type TypeScript } from "./type-shapes.ts";

/** A package on the disk: its folder (by its real path), its contract files and its server's, worker's and page's files. */
export type PackageFilesAt = {
	readonly root: string;
	readonly contracts: readonly string[];
	readonly facets: readonly string[];
};

/** Reads `files`; `conditions` as Node resolves packages with. */
export async function packageContracts(
	files: PackageFilesAt,
	typescript: TypeScript,
	conditions: readonly string[],
	context: Context,
): Promise<PluginContracts> {
	const { root, contracts, facets } = files;
	const declared = await readContractFiles(root, contracts, conditions, context);
	const options = {
		extends: "@earendil-works/pi-roam/tsconfig.plugin.json",
		compilerOptions: { customConditions: conditions },
		files: [...contracts, ...facets],
	};
	return readTypes(typescript, root, options, (reader) => {
		const own = reader.project.program.getSourceFileNames().filter((file) => reader.isOurs(file));
		const calls = servedVersions(typescript, reader, own);
		const found: Record<string, PluginContract> = {};
		for (const file of contracts) {
			const at = relative(root, file).split(sep).join("/");
			for (const { name, symbol, type } of reader.valuesOf(file)) {
				const what = declared.get(file)![name] ?? { kind: "other" };
				const served = calls.filter((call) => call.symbol === symbol.id);
				const contract = contractOf(what, type, served, reader);
				if (contract === undefined) continue;
				// Named by what plugins ask for; a schema or a function by its export.
				const key = "name" in what ? what.name : name;
				const known = found[key];
				found[key] = known === undefined ? { at: `${at} ${name}`, ...contract } : merged(known, contract);
			}
		}
		return { contracts: found, types: reader.types };
	});
}

/** `T` less where it is exported. */
type WithoutPlace<T> = T extends unknown ? Omit<T, "at"> : never;

/** What `what`, an export of type `type` served by `calls`, is to other plugins; none for the plugin's texts. */
function contractOf(
	what: Declared,
	type: Type,
	calls: readonly ServedCall[],
	reader: ShapeReader,
): WithoutPlace<PluginContract> | undefined {
	switch (what.kind) {
		case "object": {
			const current = what.versions.at(-1)!.version;
			const read = calls.filter(({ accepts }) => accepts !== "unread");
			const older = read.flatMap(({ accepts }) => Object.keys(accepts).map(Number));
			return {
				kind: "object",
				versions: Object.fromEntries(what.versions.map((each) => [each.version, each.fingerprint ?? ""])),
				served: read.length === 0 ? [] : [...new Set([...older, current])],
				made: Object.fromEntries(what.versions.map((each) => [each.version, each])),
				...(what.of === "interface" ? { implemented: true } : {}),
			};
		}
		case "registry": {
			const [entry, value] = reader.aliasShapes(type, REGISTRY) as readonly [Shape, Shape];
			const mappings = calls.map(({ accepts }) => (accepts === "unread" ? {} : accepts));
			const accepts = registryAccepts(Object.assign({}, ...mappings) as RegistryMappings, entry);
			const unseen = calls.length === 0 || calls.some(({ accepts }) => accepts === "unread");
			return { kind: "registry", version: what.version, accepts, entry, value, ...(unseen ? { unseen: true } : {}) };
		}
		case "component":
			return { kind: "component", props: reader.aliasShapes(type, COMPONENT)![0]! };
		case "context": {
			const shape = reader.shapeOf(type);
			return { kind: "context", value: typeof shape !== "string" && "named" in shape ? shape.of[0]! : shape };
		}
		case "schema":
			return { kind: "schema", fingerprint: what.fingerprint, schema: what.schema };
		case "other": {
			const shape = reader.shapeOf(type);
			// Its texts are its own, whatever it exports them for.
			const isTexts = typeof shape !== "string" && "named" in shape && shape.named === "Messages";
			return isTexts ? undefined : { kind: "value", type: shape };
		}
	}
}

const REGISTRY = new Set(["Registry"]);

const COMPONENT = new Set(["ComponentToken"]);

/** Two exports of one contract (`VoiceV1`, `Voice`): every version of either, those served by either. */
function merged(known: PluginContract, more: WithoutPlace<PluginContract>): PluginContract {
	if (known.kind === "registry" && more.kind === "registry")
		return known.version > more.version ? known : { at: known.at, ...more };
	if (known.kind !== "object" || more.kind !== "object") return known;
	return {
		...known,
		versions: { ...known.versions, ...more.versions },
		served: [...new Set([...known.served, ...more.served])],
		made: { ...known.made, ...more.made },
	};
}
