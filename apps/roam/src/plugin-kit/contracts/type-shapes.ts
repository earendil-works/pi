// What a TypeScript type looks like as data (`Shape`), read through TypeScript's own checker: what the contracts
// snapshot keeps of a registry's entries and a component token's props, and compares a later version with
// (`shape-breaks.ts`). Types declared in Pi Roam are followed to their members; one declared elsewhere (Chord, Durable,
// React, the standard library) is its name and its arguments.

import { basename, dirname, join, relative, resolve } from "node:path";
import type { StringLiteral } from "typescript/ast";
import type * as Is from "typescript/ast/is";
import type * as Files from "typescript/fs";
import type * as Sync from "typescript/sync";
import type { Checker, Project, Type, Symbol as TypeSymbol } from "typescript/sync";
import { isIn, isPackageName, type Reach } from "./package-reach.ts";

/** TypeScript's API (`typescript/sync`, `/fs`, `/ast/is`), handed in: no process of Pi Roam's own loads it. */
export type TypeScript = { readonly sync: typeof Sync; readonly files: typeof Files; readonly is: typeof Is };

/**
 * A type as data: one of Pi Roam's named types, by its key in `Shapes` (`ref`); an object's members, `name?` an
 * optional one's; a function's parameters and result; a union's or a tuple's parts; an array's items; a type declared
 * elsewhere with its arguments (`named`); any other type as TypeScript writes it.
 */
export type Shape =
	| string
	| { readonly ref: string }
	| { readonly members: Readonly<Record<string, Shape>> }
	| { readonly takes: readonly Shape[]; readonly gives: Shape }
	| { readonly oneOf: readonly Shape[] }
	| { readonly items: Shape }
	| { readonly tuple: readonly Shape[] }
	| { readonly named: string; readonly of: readonly Shape[] };

/** Pi Roam's named types the shapes reach, by key. */
export type Shapes = Readonly<Record<string, Shape>>;

/** A module's exported values of a wanted type: each by its name, with the shapes of its type's arguments. */
export type TypedExports = ReadonlyMap<string, readonly Shape[]>;

/** TypeScript's own types that say how another's members are changed: read as the members they make. */
const MAPPED: ReadonlySet<string> = new Set(["Record", "Pick", "Omit", "Partial", "Required", "Readonly"]);

/** Where the types are declared that make a schema's values of it (`Static`), as an install has them. */
const SCHEMAS = /\/node_modules\/@earendil-works\/(?:chord|pi-schema)\//;

/** A React context a module declares by name: the name's last part (`plugin.id("session-side")`), its value's type. */
export type NamedContext = { readonly file: string; readonly name: string; readonly value: Shape };

/**
 * For each of `files` (modules of the app at `root`, absolute), its exports whose type is the alias `aliases` names
 * (`Registry`), with the shapes of that alias's arguments; the contexts `files` and `reached`, modules they import,
 * declare by name, exported or not; and the named types all those reach.
 */
export function typedExports(
	typescript: TypeScript,
	root: string,
	files: readonly string[],
	aliases: ReadonlySet<string>,
	reached: readonly string[] = [],
): {
	readonly exports: ReadonlyMap<string, TypedExports>;
	readonly contexts: readonly NamedContext[];
	readonly types: Shapes;
} {
	const ambient = join(root, "src/api/v1/web/css.d.ts");
	const options = { extends: "./tsconfig.json", files: [...files, ...reached, ambient] };
	return readTypes(typescript, root, options, undefined, (reader) => {
		const exports = new Map(files.map((file) => [file, reader.exportsOf(file, aliases)] as const));
		const contexts = [...new Set([...files, ...reached])].flatMap((file) => reader.contextsOf(file));
		return { exports, contexts, types: reader.types };
	});
}

/** A `tsconfig.json`'s options, its files absolute. */
export type ProjectOptions = { readonly extends: string; readonly files: readonly string[] } & Readonly<
	Record<string, unknown>
>;

/**
 * What `read` answers of a project of exactly the files of `options`, in the package at `root` (by its real path), in
 * memory: nothing is checked, only what is asked for. With a `reach` TypeScript gets no file out of it, and a package
 * with an import that leads to one isn't read: it throws, naming the file.
 */
export function readTypes<T>(
	typescript: TypeScript,
	root: string,
	options: ProjectOptions,
	reach: Reach | undefined,
	read: (reader: ShapeReader) => T,
): T {
	const config = join(root, "tsconfig.contracts.json");
	const text = JSON.stringify({ include: [], ...options });
	// Every other request the parser answers from the disk itself.
	const { serverFS } = typescript.files;
	let outside: string | undefined;
	const isOutside = (file: string) => {
		if (reach === undefined || reach(file)) return false;
		// Of the folders above a package it looks for a `package.json`, whatever the package imports.
		if (basename(file) !== "package.json") outside ??= file;
		return true;
	};
	const api = new typescript.sync.API({
		cwd: root,
		fs: {
			directoryExists: serverFS.useOS,
			getAccessibleEntries: serverFS.useOS,
			realpath: serverFS.useOS,
			stat: serverFS.useOS,
			writeFile: serverFS.useOS,
			removeFile: serverFS.useOS,
			fileExists: (name) => {
				const file = resolve(name);
				return file === config || (isOutside(file) ? false : serverFS.useOS);
			},
			readFile: (name) => {
				const file = resolve(name);
				if (file === config) return text;
				return isOutside(file) ? undefined : serverFS.useOS;
			},
		},
	});
	try {
		const project = api.createSnapshot({ openProjects: [config] }).getConfiguredProject(config)!;
		if (reach !== undefined) outside ??= pathOut(project, root);
		if (outside !== undefined) throw new Error(`an import leads out of the package, to ${relative(root, outside)}`);
		return read(new ShapeReader(typescript, project, root));
	} finally {
		api.close();
	}
}

/** Where a file of the package at `root` leads out of it by a path, to an installed package's file past its `exports`. */
function pathOut({ program }: Project, root: string): string | undefined {
	for (const name of program.getSourceFileNames()) {
		const file = resolve(name);
		if (!isIn(root, file)) continue;
		const { imports, moduleAugmentations, referencedFiles, typeReferenceDirectives } = program.getSourceFile(name)!;
		const said = [
			...[...imports, ...moduleAugmentations].map((node) => (node as StringLiteral).text),
			...[...referencedFiles, ...typeReferenceDirectives].map(({ fileName }) => fileName),
		];
		for (const specifier of said) {
			const at = resolve(dirname(file), specifier);
			// A name with `..` in it starts in some `node_modules`, wherever that is.
			if (!isPackageName(specifier) && !(/^\.{1,2}(?:[/\\]|$)/.test(specifier) && isIn(root, at))) return at;
		}
	}
	return undefined;
}

/** Reads types of `project` as shapes, each named type of the app at `root` once. */
export class ShapeReader {
	readonly types: Record<string, Shape> = {};
	readonly project: Project;
	readonly #typescript: typeof Sync;
	readonly #is: typeof Is;
	readonly #checker: Checker;
	readonly #root: string;
	/** The shape of each type read, by the checker's id for it. */
	readonly #read = new Map<number, Shape>();

	constructor({ sync, is }: TypeScript, project: Project, root: string) {
		this.#typescript = sync;
		this.#is = is;
		this.project = project;
		this.#checker = project.checker;
		// As TypeScript writes paths, on Windows too.
		this.#root = root.replaceAll("\\", "/");
	}

	/** See `typedExports`. */
	exportsOf(file: string, aliases: ReadonlySet<string>): TypedExports {
		const found = new Map<string, readonly Shape[]>();
		for (const { name, type } of this.valuesOf(file)) {
			const shapes = this.aliasShapes(type, aliases);
			if (shapes !== undefined) found.set(name, shapes);
		}
		return found;
	}

	/** What `file` exports that isn't a type alone: its name there, what declares it, its type. */
	valuesOf(file: string): readonly { readonly name: string; readonly symbol: TypeSymbol; readonly type: Type }[] {
		const module = this.#checker.getSymbolAtLocation(this.project.program.getSourceFile(file)!);
		const exported = module === undefined ? [] : this.#checker.getExportsOfModule(module);
		const { Alias, Value } = this.#typescript.SymbolFlags;
		const values = exported.flatMap((each) => {
			const symbol = each.flags & Alias ? this.#checker.getAliasedSymbol(each) : each;
			return symbol.flags & Value ? [{ name: each.name, symbol }] : [];
		});
		const types = this.#checker.getTypeOfSymbol(values.map(({ symbol }) => symbol));
		return values.map((value, at) => ({ ...value, type: types[at]! }));
	}

	/**
	 * What function the optional type-only member `member` of `type` is, as its parameter's and its result's shapes: how a
	 * registry (`~types`: what it takes and gives) and a component token (`~props`) keep theirs, by whatever name `type`
	 * is written; none without it.
	 */
	heldTypes(type: Type, member: string): { readonly takes: Shape; readonly gives: Shape } | undefined {
		const held = this.#checker.getTypeOfPropertyOfType(type, member);
		const [signature] =
			held === undefined
				? []
				: this.#checker.getSignaturesOfType(
						this.#checker.getNonNullableType(held),
						this.#typescript.SignatureKind.Call,
					);
		const parameter = signature?.getParameters()[0];
		if (signature === undefined || parameter === undefined) return undefined;
		const takes = this.shapeOf(this.#checker.getTypeOfSymbol(parameter));
		return { takes, gives: this.shapeOf(signature.getReturnType()) };
	}

	/** The arguments' shapes of the alias in `aliases` that `type` is written as (`Registry<Entry, Value>`), if it is. */
	aliasShapes(type: Type, aliases: ReadonlySet<string>): readonly Shape[] | undefined {
		// A component token is a component too: an intersection, the token its first part.
		const parts = type.isIntersectionType() ? type.getTypes() : [type];
		const part = parts.find((each) => aliases.has(each.getAliasSymbol()?.name ?? ""));
		return part?.getAliasTypeArguments().map((argument) => this.shapeOf(argument));
	}

	/** The contexts `file` declares at its top: `const Side = namedContext<Side>(plugin.id("side"), undefined)`. */
	contextsOf(file: string): readonly NamedContext[] {
		const is = this.#is;
		const found: NamedContext[] = [];
		for (const statement of this.project.program.getSourceFile(file)!.statements) {
			if (!is.isVariableStatement(statement)) continue;
			for (const { initializer } of statement.declarationList.declarations) {
				if (initializer === undefined || !is.isCallExpression(initializer)) continue;
				const { expression, typeArguments, arguments: given } = initializer;
				if (!is.isIdentifier(expression) || expression.text !== "namedContext") continue;
				const [name] = given;
				const last = name !== undefined && is.isCallExpression(name) ? name.arguments[0] : undefined;
				const [value] = typeArguments ?? [];
				if (last === undefined || !is.isStringLiteral(last) || value === undefined)
					throw new Error(`${file}: write namedContext<Value>(plugin.id("name"), fallback), which is read here`);
				found.push({ file, name: last.text, value: this.shapeOf(this.#checker.getTypeFromTypeNode(value)!) });
			}
		}
		return found;
	}

	/** `type` as a shape; a named type of the app's is read into `types` the first time. */
	shapeOf(type: Type): Shape {
		const read = this.#read.get(type.id);
		if (read !== undefined) return read;
		const shape = this.#newShape(type);
		this.#read.set(type.id, shape);
		return shape;
	}

	#newShape(type: Type): Shape {
		const alias = type.getAliasSymbol();
		const symbol = alias ?? (type.isUnionType() || type.isIntersectionType() ? undefined : type.getSymbol());
		if (type.isObjectType()) {
			if (this.#checker.isArrayType(type)) return { items: this.shapeOf(this.#argumentsOf(type)[0]!) };
			if (this.#checker.isTupleType(type))
				return { tuple: this.#argumentsOf(type).map((part) => this.shapeOf(part)) };
		}
		// A brand (`string & { … }`), a template, a type parameter, a primitive, a literal: as it is written.
		const structured =
			type.isObjectType() ||
			type.isUnionType() ||
			(type.isIntersectionType() && type.getTypes().every((part) => part.isObjectType()));
		if (!structured || type.flags & this.#typescript.TypeFlags.Boolean) return this.#checker.typeToString(type);
		const path = symbol?.declarations[0]?.path;
		if (symbol === undefined || symbol.name.startsWith("__") || symbol.flags & this.#typescript.SymbolFlags.Method) {
			// Written in place, or made by a schema's type (its values), which a plugin's author has installed: followed. A
			// part of another installed package's types (React's): as it is written.
			if (path !== undefined && this.#isInstalled(path) && !SCHEMAS.test(path))
				return this.#checker.typeToString(type);
			return this.#partsOf(type);
		}
		if (MAPPED.has(symbol.name) && path?.includes("/lib.")) {
			const parts = this.#partsOf(type);
			// Of a type parameter there are no members yet.
			const empty = typeof parts !== "string" && "members" in parts && Object.keys(parts.members).length === 0;
			return empty ? this.#checker.typeToString(type) : parts;
		}
		if (path === undefined || !this.isOurs(path)) {
			// A contract's members are its fingerprint's to compare.
			if (symbol.name === "Contract" || symbol.name === "GrantedName") return { named: symbol.name, of: [] };
			const args = alias === undefined ? this.#argumentsOf(type) : type.getAliasTypeArguments();
			return { named: symbol.name, of: args.map((argument) => this.shapeOf(argument)) };
		}
		// Read once under its name, which a type that reaches itself ends at.
		const key = this.#keyOf(`${path.slice(this.#root.length + 1)} ${symbol.name}`);
		this.#read.set(type.id, { ref: key });
		// Its place in the table is taken before its parts are read.
		this.types[key] = "";
		this.types[key] = this.#partsOf(type);
		return { ref: key };
	}

	/** `name` as a new key of `types`: a generic type's other arguments make another type of its name. */
	#keyOf(name: string): string {
		if (!(name in this.types)) return name;
		for (let n = 2; ; n++) if (!(`${name} ${n}` in this.types)) return `${name} ${n}`;
	}

	#partsOf(type: Type): Shape {
		return type.isUnionType() ? { oneOf: type.getTypes().map((part) => this.shapeOf(part)) } : this.#membersOf(type);
	}

	#membersOf(type: Type): Shape {
		const signatures = this.#checker.getSignaturesOfType(type, this.#typescript.SignatureKind.Call);
		const properties = this.#checker.getPropertiesOfType(type);
		if (signatures.length > 0 && properties.length === 0) {
			// Overloads: the last is the widest, as TypeScript reads one.
			const signature = signatures.at(-1)!;
			const takes = this.#checker.getTypeOfSymbol(signature.getParameters()).map((each) => this.shapeOf(each));
			return { takes, gives: this.shapeOf(signature.getReturnType()) };
		}
		const members: Record<string, Shape> = {};
		const types = this.#checker.getTypeOfSymbol(properties);
		for (const [index, property] of properties.entries()) {
			// A symbol's key has the checker's number in its name (`__@SHOWN@97221`).
			const name = property.name.replace(/^__@(.*)@\d+$/, "[$1]");
			members[property.flags & this.#typescript.SymbolFlags.Optional ? `${name}?` : name] = this.shapeOf(
				types[index]!,
			);
		}
		for (const { keyType, valueType } of this.#checker.getIndexInfosOfType(type))
			members[`[${this.#checker.typeToString(keyType)}]`] = this.shapeOf(valueType);
		return { members };
	}

	#argumentsOf(type: Type): readonly Type[] {
		return this.#typescript.isTypeReference(type) ? this.#checker.getTypeArguments(type) : [];
	}

	/** Whether `path` is a file of the package itself, not one installed for it. */
	isOurs(path: string): boolean {
		return path.toLowerCase().startsWith(`${this.#root.toLowerCase()}/`) && !this.#isInstalled(path);
	}

	/** Whether `path` is an installed package's: a published version kept in a `node_modules` is itself none. */
	#isInstalled(path: string): boolean {
		const below = path.toLowerCase().startsWith(`${this.#root.toLowerCase()}/`)
			? path.slice(this.#root.length)
			: path;
		return below.includes("/node_modules/");
	}
}
