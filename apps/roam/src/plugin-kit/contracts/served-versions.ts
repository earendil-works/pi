// Which versions of its contracts and registries a plugin's server code serves (`servedVersions`), read of its source
// through TypeScript's checker, nothing run: what the calls that serve one (`host.serve(Voice, …, { accepts })`,
// `thingServer(host, Kind, { …, accepts })`) are given. An `accepts` that isn't written out (one computed, or typed wider
// than its versions) can't be read, which is said.

import type { Node } from "typescript/ast";
import type { Type, Symbol as TypeSymbol } from "typescript/sync";
import type { RegistryMappings } from "./contracts.ts";
import type { ShapeReader, TypeScript } from "./type-shapes.ts";

/** What one call serves: what declares it, and the older versions beside it. */
export type ServedCall = {
	/** The id of what declares the contract served (`ShapeReader.valuesOf`'s `symbol`). */
	readonly symbol: number;
	/** Its name, as its type says it: a contract's or a kind's; none for a registry, whose type has none. */
	readonly name: string | undefined;
	/** The older versions it names in `accepts`, but those it refuses; `unread`: what it gives there can't be read. */
	readonly accepts: RegistryMappings | "unread";
};

/** The calls that serve something, in the files of `reader`'s project that aren't installed packages'. */
export function servedVersions({ is, sync }: TypeScript, reader: ShapeReader, files: readonly string[]): ServedCall[] {
	const { checker, program } = reader.project;
	const served: ServedCall[] = [];
	const visit = (node: Node): void => {
		if (is.isCallExpression(node)) {
			const { expression } = node;
			const callee = is.isPropertyAccessExpression(expression) ? expression.name : expression;
			const name = is.isIdentifier(callee) ? callee.text : "";
			// A kind's server is given the host first; a contract's is a method of it.
			const at = name === "serve" ? 0 : SERVES_A_KIND.test(name) ? 1 : -1;
			const what = node.arguments[at];
			const symbol = what === undefined ? undefined : checker.getSymbolAtLocation(what);
			if (symbol !== undefined) {
				const from = symbol.flags & sync.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
				const named = checker.getTypeOfPropertyOfType(checker.getTypeAtLocation(what!), "name");
				const name = named?.isStringLiteralType() ? named.value : undefined;
				served.push({ symbol: from.id, name, accepts: acceptsIn(node.arguments.slice(at + 1)) });
			}
		}
		node.forEachChild(visit);
	};
	const acceptsIn = (given: readonly Node[]): ServedCall["accepts"] => {
		for (const argument of given) {
			const optional = checker.getTypeOfPropertyOfType(checker.getTypeAtLocation(argument), "accepts");
			if (optional === undefined) continue;
			const accepts = checker.getNonNullableType(optional);
			const versions = checker.getPropertiesOfType(accepts);
			if (versions.length === 0 && checker.getIndexInfosOfType(accepts).length > 0) return "unread";
			return Object.fromEntries(versions.flatMap((version) => mappingOf(version) ?? []));
		}
		return {};
	};
	/** A version's entry, none where it is refused, whole or in one member: that cuts off everybody built with it. */
	const mappingOf = (version: TypeSymbol): (readonly [string, RegistryMappings[number]])[] | undefined => {
		const mapping = checker.getTypeOfSymbol(version);
		if (isRefusal(mapping) || partsOf(mapping).flatMap(partsOf).some(isRefusal)) return undefined;
		const has = (name: string) => checker.getPropertyOfType(mapping, name);
		return [[version.name, { contribution: has("contribution"), value: has("value") }]];
	};
	/** The types of an object's members: of a version's entry its sections, of a section its members' mappings. */
	const partsOf = (type: Type): readonly Type[] =>
		type.isObjectType() ? checker.getTypeOfSymbol(checker.getPropertiesOfType(type)) : [];
	const isRefusal = (type: Type) => type.isStringLiteralType() && type.value === "refuse";
	for (const file of files) visit(program.getSourceFile(file)!);
	return served;
}

/** `/v1/server`'s and the built-in plugins' functions that serve a kind: `thingServer`, `serveToolSwitches`, … */
const SERVES_A_KIND = /^(?:thing|serve)[A-Z]/;
