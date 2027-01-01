// What a plugin package gives other plugins, as data (`packageContracts`): every contract, registry, component token,
// context, schema and function its contract files export, and the versions its server code serves. Names, versions and
// fingerprints come from running the contract files in a sandbox (`contract-files.ts`), types and what is served from
// TypeScript alone (`type-shapes.ts`, `served-versions.ts`): no facet runs.

import { relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Type } from "typescript/sync";
import { type Declared, readContractFiles } from "./contract-files.ts";
import type { PluginContract, PluginContracts, RegistryMappings } from "./contracts.ts";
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
		const exported = contracts.flatMap((file) => {
			const at = relative(root, file).split(sep).join("/");
			return reader
				.valuesOf(file)
				.map((value) => ({ ...value, at, what: declared.get(file)![value.name] ?? OTHER }));
		});
		const found: Record<string, PluginContract> = {};
		for (const { name, symbol, type, at, what } of exported) {
			const served = calls.filter((call) => call.symbol === symbol.id);
			const contract = contractOf(what, type, served, reader);
			if (contract === undefined) continue;
			if (contract === "unread") throw new Error(`the type of ${name} in ${at} can't be read`);
			// Named by what plugins ask for; a schema or a function by its export, with its file where two have the name.
			const isShared = exported.some((each) => each.name === name && each.at !== at && each.symbol.id !== symbol.id);
			const key = "name" in what ? what.name : isShared ? `${name} in ${at}` : name;
			const known = found[key];
			found[key] = known === undefined ? { at: `${at} ${name}`, ...contract } : merged(known, contract);
		}
		const apart = calls.filter((call) => !exported.some(({ symbol }) => symbol.id === call.symbol));
		const unexported = {
			names: apart.flatMap(({ name }) => name ?? []),
			registries: apart.some(({ name }) => name === undefined),
		};
		return { contracts: found, types: reader.types, unexported };
	});
}

const OTHER: Declared = { kind: "other" };

/** `T` less where it is exported. */
type WithoutPlace<T> = T extends unknown ? Omit<T, "at"> : never;

/**
 * What `what`, an export of type `type` served by `calls`, is to other plugins; none for the plugin's texts, `unread`
 * where its type doesn't say.
 */
function contractOf(
	what: Declared,
	type: Type,
	calls: readonly ServedCall[],
	reader: ShapeReader,
): WithoutPlace<PluginContract> | "unread" | undefined {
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
			const held = reader.heldTypes(type, "~types");
			if (held === undefined) return "unread";
			const mappings: RegistryMappings = Object.assign(
				{},
				...calls.map(({ accepts }) => (accepts === "unread" ? {} : accepts)),
			);
			// Who reads an older version needs its `value`, who adds to it its `contribution` too.
			const read = Object.entries(mappings).filter(([, { value: mapped }]) => mapped !== undefined);
			const readersOnly = read.filter(([, { contribution }]) => contribution === undefined);
			return {
				kind: "registry",
				version: what.version,
				accepts: read.map(([version]) => Number(version)),
				readersOnly: readersOnly.map(([version]) => Number(version)),
				entry: held.takes,
				value: held.gives,
				...(calls.length === 0 || calls.some(({ accepts }) => accepts === "unread") ? { unseen: true } : {}),
			};
		}
		case "component": {
			const held = reader.heldTypes(type, "~props");
			return held === undefined ? "unread" : { kind: "component", props: held.takes };
		}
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
			return isTexts ? undefined : { kind: "value", type: withoutValues(shape) };
		}
	}
}

/**
 * `shape`, a constant's, less the values TypeScript read off it: another number, another text for people or one name more
 * in a list gives who imports it no work. An id stays as it is: what an address or a store holds.
 */
function withoutValues(shape: Shape): Shape {
	if (typeof shape === "string") {
		if (/^-?\d/.test(shape)) return "number";
		if (shape === "true" || shape === "false") return "boolean";
		return /^["`].*\s/s.test(shape) ? "string" : shape;
	}
	if ("members" in shape)
		return {
			members: Object.fromEntries(Object.entries(shape.members).map(([name, of]) => [name, withoutValues(of)])),
		};
	if ("items" in shape) return { items: withoutValues(shape.items) };
	if (!("tuple" in shape)) return shape;
	const texts = shape.tuple.every((part) => typeof part === "string" && /^["`]/.test(part));
	return texts ? { items: "string" } : shape;
}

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
