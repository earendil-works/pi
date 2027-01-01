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
	/** A contract, a kind or a registry (`host.serve`, `thingServer`), or a component token (`componentOf`). */
	readonly kind: "served" | "component";
	/** The id of what declares the contract served (`ShapeReader.valuesOf`'s `symbol`). */
	readonly symbol: number;
	/** Its name and version, as its type says them: a contract's or a kind's; a registry's and a token's type has none. */
	readonly name: string | undefined;
	readonly version: number | undefined;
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
			const at = name === "serve" || name === "componentOf" ? 0 : SERVES_A_KIND.test(name) ? 1 : -1;
			const what = node.arguments[at];
			const symbol = what === undefined ? undefined : checker.getSymbolAtLocation(what);
			if (symbol !== undefined) {
				const from = symbol.flags & sync.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
				const type = checker.getTypeAtLocation(what!);
				served.push({
					kind: name === "componentOf" ? "component" : "served",
					symbol: from.id,
					name: literal(member(type, "name")),
					version: versionOf(type),
					accepts: acceptsIn(node.arguments.slice(at + 1)),
				});
			}
		}
		node.forEachChild(visit);
	};
	const member = (type: Type | undefined, name: string) =>
		type === undefined ? undefined : checker.getTypeOfPropertyOfType(type, name);
	const literal = (type: Type | undefined) => (type?.isStringLiteralType() ? type.value : undefined);
	/** A contract's version, its history's last (`Contract`'s `~shape`); a kind's is its contract's. */
	const versionOf = (type: Type): number | undefined => {
		const shape = member(member(type, "contract") ?? type, "~shape");
		const history = shape === undefined ? undefined : member(checker.getNonNullableType(shape), "history");
		if (history === undefined || !sync.isTypeReference(history) || !checker.isTupleType(history)) return undefined;
		const version = literal(member(checker.getTypeArguments(history).at(-1), "version"));
		return version === undefined ? undefined : Number(version);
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
