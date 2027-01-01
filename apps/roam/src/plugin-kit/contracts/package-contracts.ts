// What a plugin package gives other plugins, as data (`packageContracts`): every contract, registry, component token,
// context, schema and function its contract files export, and the versions its server code serves. Names, versions and
// fingerprints come from running the contract files in a sandbox (`contract-files.ts`), types and what is served from
// TypeScript alone (`type-shapes.ts`, `served-versions.ts`): no facet runs.

import { relative, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { Type } from "typescript/sync";
import { type Declared, readContractFiles } from "./contract-files.ts";
import type { PluginContract, PluginContracts, RegistryMappings } from "./contracts.ts";
import type { Reach } from "./package-reach.ts";
import { type ServedCall, servedVersions } from "./served-versions.ts";
import { readTypes, type Shape, type ShapeReader, type TypeScript } from "./type-shapes.ts";

/** A package on the disk: its folder (by its real path), its contract files and its server's, worker's and page's files. */
export type PackageFilesAt = {
	readonly root: string;
	readonly contracts: readonly string[];
	readonly facets: readonly string[];
};

/**
 * Reads `files`, with no file out of `reach`, which an import of theirs leading there fails; none: the package is its
 * author's who checks it. `conditions` as Node resolves packages with.
 */
export async function packageContracts(
	files: PackageFilesAt,
	reach: Reach | undefined,
	typescript: TypeScript,
	conditions: readonly string[],
	context: Context,
): Promise<PluginContracts> {
	const { root, contracts, facets } = files;
	const declared = await readContractFiles(root, reach, contracts, conditions, context);
	const options = {
		extends: "@earendil-works/pi-roam/tsconfig.plugin.json",
		compilerOptions: { customConditions: conditions },
		files: [...contracts, ...facets],
	};
	return readTypes(typescript, root, options, reach, (reader) => {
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
			// A server may name it by a constant that no contract file exports (`VoiceV3`, exported as `Voice`).
			const named = what.kind === "object" ? what.name : undefined;
			const served = calls.filter(
				(call) => call.symbol === symbol.id || (named !== undefined && call.name === named),
			);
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
			objects: Object.fromEntries(
				apart.flatMap(({ name, version, accepts }) => {
					if (name === undefined) return [];
					const isRead = version !== undefined && accepts !== "unread";
					return [[name, isRead ? [...Object.keys(accepts).map(Number), version] : ("unread" as const)]];
				}),
			),
			registries: apart.some(({ kind, name }) => kind === "served" && name === undefined),
			components: apart.some(({ kind }) => kind === "component"),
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
			const served = read.flatMap(({ version, accepts }) => [
				...Object.keys(accepts).map(Number),
				version ?? current,
			]);
			return {
				kind: "object",
				versions: Object.fromEntries(what.versions.map((each) => [each.version, each.fingerprint ?? ""])),
				served: [...new Set(served)],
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
			// Who reads an older version needs its `value`, who adds to it its `contribution`.
			const versionsWith = (part: "value" | "contribution") =>
				Object.entries(mappings).flatMap(([version, mapping]) =>
					mapping[part] === undefined ? [] : [Number(version)],
				);
			return {
				kind: "registry",
				version: what.version,
				accepts: versionsWith("value"),
				adds: versionsWith("contribution"),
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
