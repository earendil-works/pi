// Where a plugin keeps what another plugin's registry hands out past an update of that plugin, for `pi-roam plugin
// check --published`: a variable made of `<registry>.value` (`const { check } = rules.value`) that a method uses later.
// What is kept is the function of the code that ran then, so a rule mended since goes on deciding as before (plugins.md
// §6, "Functions the running plugin hands out"). Read through the author's TypeScript, which runs; the plugin doesn't.
//
// Said only where it is sure: the variable is used in a member of an object made beside it (a contract's method, a
// handler), not in a callback that runs at once; it holds functions, not data; and the registry is another package's, as
// the plugin's own changes with it, and Pi Roam's base (`ServerRuntime`) with a restart alone.

import { relative, sep } from "node:path";
import type { Identifier, Node, VariableDeclaration } from "typescript/ast";
import type { Symbol as TypeSymbol } from "typescript/sync";
import { readTypes, type ShapeReader, type TypeScript } from "./contracts/type-shapes.ts";

/** A variable that keeps a registry's functions: its file, its name, the registry's. */
export type KeptValue = { readonly path: string; readonly name: string; readonly registry: string };

/** The kept values in what `facets` (a package's facet files at `root`, absolute) import of the package, by place. */
export function keptValues(
	typescript: TypeScript,
	root: string,
	facets: readonly string[],
	conditions: readonly string[],
): readonly KeptValue[] {
	const options = {
		extends: "@earendil-works/pi-roam/tsconfig.plugin.json",
		compilerOptions: { customConditions: conditions },
		files: facets,
	};
	return readTypes(typescript, root, options, undefined, (reader) => {
		const own = reader.project.program.getSourceFileNames().filter((file) => reader.isOurs(file));
		return own.flatMap((file) =>
			keptIn(typescript, reader, file).map((kept) => ({
				...kept,
				path: relative(root, file).split(sep).join("/"),
			})),
		);
	});
}

/** The kept values of one file. */
function keptIn({ is, sync }: TypeScript, reader: ShapeReader, file: string): readonly Omit<KeptValue, "path">[] {
	const { checker, program } = reader.project;
	/** The variables made of a registry's value, each with the registry and the function it is declared in. */
	const made: { readonly name: Identifier; readonly registry: string; readonly within: Node | undefined }[] = [];
	/** Every identifier used in a member of an object, with the function that member is. */
	const used: { readonly name: Identifier; readonly members: readonly Node[] }[] = [];
	/** The names of the variables that are a member of some object. */
	const memberNames = new Set<string>();
	const findMembers = (node: Node): void => {
		if (is.isShorthandPropertyAssignment(node) && is.isIdentifier(node.name)) memberNames.add(node.name.text);
		if (is.isPropertyAssignment(node) && is.isIdentifier(node.initializer)) memberNames.add(node.initializer.text);
		node.forEachChild(findMembers);
	};
	const visit = (node: Node, within: Node | undefined, members: readonly Node[]): void => {
		if (is.isVariableDeclaration(node)) {
			const registry = registryOf(node);
			if (registry !== undefined)
				for (const name of namesOf(node)) if (holdsFunctions(name)) made.push({ name, registry, within });
		}
		if (is.isIdentifier(node) && members.length > 0) used.push({ name: node, members });
		const isFunction = is.isArrowFunction(node) || is.isFunctionExpression(node) || is.isMethodDeclaration(node);
		const isNested = isFunction || is.isFunctionDeclaration(node);
		// A method, or a function as a property's value, in place or by its variable (`return { pass }`): what its object's
		// holder calls, whenever it does.
		const { parent } = node;
		const isMember =
			is.isMethodDeclaration(node) ||
			(isFunction &&
				(is.isPropertyAssignment(parent) ||
					(is.isVariableDeclaration(parent) &&
						is.isIdentifier(parent.name) &&
						memberNames.has(parent.name.text))));
		node.forEachChild((child) => visit(child, isNested ? node : within, isMember ? [...members, node] : members));
	};
	/** The registry another plugin serves that `declaration` takes its value of, by name; none else. */
	const registryOf = ({ initializer }: VariableDeclaration): string | undefined => {
		let from: Node | undefined = initializer;
		// `rules.value.check`, down to the `value`.
		while (from !== undefined && is.isPropertyAccessExpression(from) && from.name.text !== "value")
			from = from.expression;
		if (from === undefined || !is.isPropertyAccessExpression(from)) return undefined;
		const asked = askedFor(from.expression);
		const symbol = asked === undefined ? undefined : aliased(checker.getSymbolAtLocation(asked));
		const at = symbol?.declarations[0]?.path;
		if (symbol === undefined || at === undefined || BASE.test(at) || reader.isOurs(at)) return undefined;
		return symbol.name;
	};
	/** The registry `read` is the value holder of: `self.registry(R)`, `await ctx.registry(R)`, or a variable of one. */
	const askedFor = (read: Node): Node | undefined => {
		let from = read;
		while (is.isParenthesizedExpression(from) || is.isAwaitExpression(from)) from = from.expression;
		if (is.isIdentifier(from)) {
			const declared = checker.getSymbolAtLocation(from)?.valueDeclaration?.resolve();
			return declared !== undefined && is.isVariableDeclaration(declared) && declared.initializer !== undefined
				? askedFor(declared.initializer)
				: undefined;
		}
		if (!is.isCallExpression(from) || !is.isPropertyAccessExpression(from.expression)) return undefined;
		return from.expression.name.text === "registry" ? from.arguments[0] : undefined;
	};
	const aliased = (symbol: TypeSymbol | undefined): TypeSymbol | undefined =>
		symbol !== undefined && symbol.flags & sync.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
	const namesOf = ({ name }: VariableDeclaration): readonly Identifier[] => {
		if (is.isIdentifier(name)) return [name];
		if (!is.isObjectBindingPattern(name)) return [];
		return name.elements.flatMap((element) =>
			element.name !== undefined && is.isIdentifier(element.name) ? [element.name] : [],
		);
	};
	/** Whether the variable `name` is a function, or has one. */
	const holdsFunctions = (name: Identifier): boolean => {
		const type = checker.getTypeAtLocation(name);
		const isCalled = (each: typeof type) => checker.getSignaturesOfType(each, sync.SignatureKind.Call).length > 0;
		if (!type.isObjectType() && !type.isIntersectionType()) return false;
		return isCalled(type) || checker.getTypeOfSymbol(checker.getPropertiesOfType(type)).some(isCalled);
	};
	const source = program.getSourceFile(file)!;
	findMembers(source);
	visit(source, undefined, []);
	return made.flatMap(({ name, registry, within }) => {
		const symbol = checker.getSymbolAtLocation(name)?.id;
		const isLater = used.some(
			(use) =>
				use.name.text === name.text &&
				use.name !== name &&
				// A member around the declaration too is the same run of it.
				use.members.some((member) => member !== within && !isAround(member, name)) &&
				checker.getSymbolAtLocation(use.name)?.id === symbol,
		);
		return isLater ? [{ name: name.text, registry }] : [];
	});
}

/** Whether `node` is within `outer`. */
function isAround(outer: Node, node: Node): boolean {
	for (let at: Node | undefined = node; at !== undefined; at = at.parent) if (at === outer) return true;
	return false;
}

/** A file of Pi Roam's own base, in a checkout or as it is published: its registries change with a restart alone. */
const BASE = /\/(?:@earendil-works\/pi-roam|apps\/roam)\/(?:dist\/)?src\//;
