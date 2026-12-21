// The machine-paths guard (`npm run check:machine-paths`, part of `npm run check`; a plugin's author runs it on their
// own folders: `node <pi checkout>/apps/roam/scripts/check-machine-paths.ts <folder>...`): code that takes a machine's
// path apart by the server's own rules, or mints a placed folder by hand, is how two spellings of one folder get
// stored. It parses each file (TypeScript's own parser, `typescript/sync`: one project of the files, nothing
// resolved) and matches syntax nodes, reporting per file and line:
// - `node:path` (`path`, `posix`, `win32`) imported or re-exported, a type alone left out, in a file a plugin's page or
//   worker facet loads (its contracts, `web.tsx`, `worker.ts` and what they import by relative path): a machine path
//   there is another machine's, so only `/v1`'s `full-paths.ts` takes it apart;
// - a call of `.split`, `.startsWith`, `.endsWith` or `.lastIndexOf` with a separator first (`"/"`, `"\\"`, a regular
//   expression of separators alone: `/[\\/]+/`) on a path-named value (`path`, `folder`, `dir`, `cwd`, `home`, `root`,
//   and names ending so; through `!`, parentheses and a call: `home()`), and a template joining one with a separator
//   (`${folder}/${name}`; a constant's name, `DOWNLOAD_PATH`, is an address's route): the rules a path's spelling picks
//   do (`full-paths.ts`);
// - a cast to `FolderPath` (`as FolderPath`, `<FolderPath>x`) or `str<FolderPath…>` outside `src/api/v1/`: a
//   `FolderPath` is minted only by `placedFolder`, and a column stores `FolderColumn`.
// Tests are left out: they spell the paths they check, and so is `full-paths.ts`, the rules themselves. A line that is
// none of these (a plugin's folder name, a URL's path, a worker's own data folder on the server's machine) says why in
// a comment holding `machine-paths:`, on it or right above it. With no folder named it checks Pi Roam itself (its
// `plugins/` and `src/`); a folder named is an app (its `plugins/`, and `src/` if it has one), a plugin root or one
// plugin's folder, whose facets' relative imports outside it (a repository's shared code) are read for the facets'
// rule too.

import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type EntityName,
	type Expression,
	type Node,
	type SourceFile,
	SyntaxKind,
	type TypeNode,
} from "typescript/ast";
import {
	isAsExpression,
	isCallExpression,
	isExportDeclaration,
	isIdentifier,
	isImportDeclaration,
	isNamedExports,
	isNamedImports,
	isNonNullExpression,
	isNoSubstitutionTemplateLiteral,
	isParenthesizedExpression,
	isPropertyAccessExpression,
	isQualifiedName,
	isRegularExpressionLiteral,
	isStringLiteral,
	isTemplateExpression,
	isTypeAssertion,
	isTypeReferenceNode,
} from "typescript/ast/is";
import { serverFS } from "typescript/fs";
import { API } from "typescript/sync";

// The API takes every file system callback or a sentinel for it; the ones not served from memory read the disk.
const OS_FILE_SYSTEM = {
	directoryExists: serverFS.useOS,
	getAccessibleEntries: serverFS.useOS,
	realpath: serverFS.useOS,
	stat: serverFS.useOS,
	writeFile: serverFS.useOS,
	removeFile: serverFS.useOS,
} as const;

/** One finding: where, which rule, the line. */
type Finding = { readonly file: string; readonly line: number; readonly rule: string; readonly text: string };

/** Pi Roam's own folder: what the guard checks when no folder is named. */
const ROAM = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The folders named, or Pi Roam's own. */
const FOLDERS = process.argv.length > 2 ? process.argv.slice(2).map((folder) => resolve(folder)) : [ROAM];

const findings: Finding[] = [];

/** Parses each folder's sources, checks them, prints what it found, and fails when it found anything. */
function main(): void {
	// Each source with the folder it is checked from, and the plugins' entries a page or worker loads from.
	const sources: { readonly file: string; readonly where: string }[] = [];
	const entries: string[] = [];
	for (const folder of FOLDERS) {
		const trees = existsSync(join(folder, "plugins"))
			? [join(folder, "plugins"), ...(existsSync(join(folder, "src")) ? [join(folder, "src")] : [])]
			: [folder];
		for (const tree of trees) {
			const files = filesIn(tree);
			for (const file of files) sources.push({ file, where: relative(folder, file) });
			// The base (`src/`) is no plugin: its entry files load on every side, each one's paths its own machine's.
			if (tree !== join(folder, "src")) entries.push(...files.filter((file) => ENTRIES.has(fileName(file))));
		}
	}
	// A facet's relative import outside the folders checked (a repository's shared code beside a plugin named alone) is
	// parsed too, in a next pass, so the facets' reach is whole; it is held to the facets' rule, not the folders'.
	// Each pass parses more files or ends: one the parser was given and still couldn't read (a directory, no read
	// permission) is said once, never asked for again.
	const given = new Set(sources.map(({ file }) => file));
	for (;;) {
		const missing = parsed([...given], (sourceOf) => {
			const reach = reached(entries, sourceOf);
			if (reach.missing.length > 0) return reach.missing;
			for (const { file, where } of sources) checkFile(sourceOf(file)!, file, where);
			for (const file of reach.facets) checkPathImport(sourceOf(file)!, file);
			return [];
		});
		const unreadable = missing.filter((file) => given.has(file));
		if (unreadable.length > 0) {
			for (const file of unreadable)
				console.log(`check:machine-paths: ${shown(file)}: can't be read, yet a page or worker facet imports it`);
			process.exitCode = 1;
			return;
		}
		if (missing.length === 0) break;
		for (const file of missing) given.add(file);
	}
	for (const { file, line, rule, text } of findings) console.log(`${shown(file)}:${line}: ${rule}: ${text.trim()}`);
	if (findings.length > 0) {
		console.log(`check:machine-paths: ${findings.length} finding(s); docs/plugins.md §7, "Store only placed paths"`);
		// Let stdout drain: process.exit can cut off the last findings when the report goes to a pipe.
		process.exitCode = 1;
	}
}

/**
 * What `check` answers with the parsed source of each of `files` (one project of exactly them: nothing resolved, no
 * library); the parser closed after it.
 */
function parsed<T>(files: readonly string[], check: (sourceOf: (file: string) => SourceFile | undefined) => T): T {
	// A project file of the guard's own, read from memory: it names the files, so the parser reads only those.
	const config = join(FOLDERS[0]!, "tsconfig.check-machine-paths.json");
	const text = JSON.stringify({
		compilerOptions: { noResolve: true, noLib: true, types: [], jsx: "preserve" },
		files,
	});
	const api = new API({
		cwd: FOLDERS[0]!,
		fs: {
			...OS_FILE_SYSTEM,
			fileExists: (name) => (resolve(name) === config ? true : serverFS.useOS),
			readFile: (name) => (resolve(name) === config ? text : serverFS.useOS),
		},
	});
	try {
		const program = api.createSnapshot({ openProjects: [config] }).getConfiguredProject(config)!.program;
		return check((file) => program.getSourceFile(file));
	} finally {
		api.close();
	}
}

/** `file` relative to the first folder checked, its names joined by `/` on every system (the report reads alike). */
function shown(file: string): string {
	return relative(FOLDERS[0]!, file).replaceAll(sep, "/");
}

/** `file`'s own name. */
function fileName(file: string): string {
	return file.slice(file.lastIndexOf(sep) + 1);
}

/** The folders no source of a facet is in: tests, dependencies, vendored and built code. */
const SKIPPED = new Set(["test", "node_modules", "vendor", "dist"]);

/** The TypeScript files below `dir`, tests and fixtures left out. */
function filesIn(dir: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (!SKIPPED.has(entry.name)) found.push(...filesIn(path));
		} else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) found.push(path);
	}
	return found;
}

/** The rules themselves: they take paths apart by each system's spelling. */
const RULES = join("src", "api", "v1", "shared", "full-paths.ts");

/** Where `FolderPath` is minted: `/v1`'s own code. */
const V1 = join("src", "api", "v1");

/** The rules every source file is held to: path splits and joins, and minting outside `/v1`. */
function checkFile(source: SourceFile, file: string, where: string): void {
	if (where === RULES) return;
	const mints = !where.startsWith(V1);
	const walk = (node: Node): void => {
		const split = pathSplit(node);
		if (split !== undefined) report(source, file, split.at, `${split.method}("/") on a path`);
		const join = pathJoin(node);
		if (join !== undefined) report(source, file, join, "a path joined in a template");
		if (mints && minted(node)) report(source, file, node, "a FolderPath minted by hand");
		node.forEachChild(walk);
	};
	walk(source);
}

/** Records a finding of `rule` at `node` of `source`, unless its line says why it is none. */
function report(source: SourceFile, file: string, node: Node, rule: string): void {
	const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
	if (!exempt(source.text, line)) findings.push({ file, line: line + 1, rule, text: lineText(source.text, line) });
}

/** The methods that take a path apart at a separator. */
const SPLITS = new Set(["split", "startsWith", "endsWith", "lastIndexOf"]);

/** Names a path-holding value goes by (the last name before the call). */
const PATH_NAME = /(?:path|folder|dir|cwd|home|root)s?$/i;

/** The method and its name's node when `node` is a separator's split of a path-named value (`folder.split("/")`). */
function pathSplit(node: Node): { readonly method: string; readonly at: Node } | undefined {
	if (!isCallExpression(node) || !isPropertyAccessExpression(node.expression)) return undefined;
	const { name, expression: receiver } = node.expression;
	if (!isIdentifier(name) || !SPLITS.has(name.text) || !isSeparator(node.arguments[0])) return undefined;
	const named = nameOf(receiver);
	return named !== undefined && PATH_NAME.test(named) ? { method: name.text, at: name } : undefined;
}

/** The name `expression` goes by: through `!`, parentheses and a call (`folder!`, `(folder)`, `home()`). */
function nameOf(expression: Expression): string | undefined {
	if (isNonNullExpression(expression) || isParenthesizedExpression(expression)) return nameOf(expression.expression);
	if (isCallExpression(expression)) return nameOf(expression.expression);
	if (isIdentifier(expression)) return expression.text;
	// A private field's name (`this.#folder`) keeps its `#`, which a path name may end after.
	if (isPropertyAccessExpression(expression)) return expression.name.text;
	return undefined;
}

/** A regular expression of separators alone, each repeated or not (`/[\\/]/`, `/\/+/`), its flags left out. */
const SEPARATOR_PATTERN = /^\/(?:(?:\\\/|\\\\|\[(?:\\\/|\\\\|\/)+\])[+*]?)+\/[a-z]*$/;

/** Whether `node` is a separator: `"/"`, `"\\"`, or a regular expression of them alone. */
function isSeparator(node: Expression | undefined): boolean {
	if (node === undefined) return false;
	if (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node)) return node.text === "/" || node.text === "\\";
	return isRegularExpressionLiteral(node) && SEPARATOR_PATTERN.test(node.text);
}

/** A constant's name: capitals, digits and `_` alone. */
const CONSTANT = /^[A-Z0-9_]+$/;

/** The literal after a path-named value that starts with a separator when `node` is such a template (`${folder}/`). */
function pathJoin(node: Node): Node | undefined {
	if (!isTemplateExpression(node)) return undefined;
	for (const span of node.templateSpans) {
		if (!span.literal.text.startsWith("/") && !span.literal.text.startsWith("\\")) continue;
		const named = nameOf(span.expression);
		// A constant's name (`DOWNLOAD_PATH`) is an address's route, never a machine's path.
		if (named !== undefined && PATH_NAME.test(named) && !CONSTANT.test(named)) return span.literal;
	}
	return undefined;
}

/** Whether `node` is a cast to `FolderPath` (`as`, `<…>`) or a `str<FolderPath…>` schema. */
function minted(node: Node): boolean {
	if (isAsExpression(node) || isTypeAssertion(node)) return namesFolderPath(node.type);
	return (
		isCallExpression(node) && nameOf(node.expression) === "str" && (node.typeArguments ?? []).some(namesFolderPath)
	);
}

/** The last name of type name `name`: `FolderPath`, also qualified (`v1.FolderPath`). */
function lastNameOf(name: EntityName): string {
	return isQualifiedName(name) ? name.right.text : name.text;
}

/** Whether type `type` names `FolderPath` (alone or in a union, an array, qualified: `v1.FolderPath`, ...). */
function namesFolderPath(type: TypeNode): boolean {
	let named = false;
	const walk = (node: Node): void => {
		if (isTypeReferenceNode(node) && lastNameOf(node.typeName) === "FolderPath") named = true;
		else node.forEachChild(walk);
	};
	walk(type);
	return named;
}

/** The marker of a line that says why it is no machine path (on it, or a comment line right above it). */
const EXEMPT = "machine-paths:";

/** Whether line `at` of `text` is exempted by its marker. */
function exempt(text: string, at: number): boolean {
	if (lineText(text, at).includes(EXEMPT)) return true;
	const above = at > 0 ? lineText(text, at - 1) : "";
	return /^\s*(?:\/\/|\*|\/\*\*)/.test(above) && above.includes(EXEMPT);
}

/** `node:path` and its flavours as an import's source. */
const NODE_PATH = /^(?:node:)?path(?:\/(?:posix|win32))?$/;

/** Reports `source`'s import or re-export of `node:path` (a type's alone left out). */
function checkPathImport(source: SourceFile, file: string): void {
	for (const { node, from } of valueImports(source))
		if (NODE_PATH.test(from)) report(source, file, node, "node:path in a page or worker facet");
}

/** A plugin's files a page or a worker loads from: its contracts, its page entry and its worker entry. */
const ENTRIES = new Set(["contract.ts", "contract.web.ts", "contract.worker.ts", "web.tsx", "web.ts", "worker.ts"]);

/**
 * The files the facet entries `entries` load (each entry and every file it imports by relative path, a value's import
 * only), and those of them not parsed yet (`missing`: outside the folders checked); a source that isn't there is none.
 */
function reached(
	entries: readonly string[],
	sourceOf: (file: string) => SourceFile | undefined,
): { readonly facets: ReadonlySet<string>; readonly missing: readonly string[] } {
	const facets = new Set<string>();
	const missing: string[] = [];
	const visit = (file: string): void => {
		if (facets.has(file) || missing.includes(file)) return;
		const source = sourceOf(file);
		if (source === undefined) {
			if (existsSync(file)) missing.push(file);
			return;
		}
		facets.add(file);
		for (const { from } of valueImports(source)) {
			if (!from.startsWith("./") && !from.startsWith("../")) continue;
			const target = resolve(dirname(file), from);
			if (/\.tsx?$/.test(target)) visit(target);
		}
	};
	for (const entry of entries) visit(entry);
	return { facets, missing };
}

/**
 * The top-level imports and re-exports of `source` that bring a value (not `import type`, nor names all marked
 * `type`; a module's own import, `import "x"`, too): each one's node and source.
 */
function valueImports(source: SourceFile): { readonly node: Node; readonly from: string }[] {
	const found: { node: Node; from: string }[] = [];
	for (const statement of source.statements) {
		if (isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)) {
			const clause = statement.importClause;
			const bindings = clause?.namedBindings;
			const typeOnly =
				clause !== undefined &&
				(clause.phaseModifier === SyntaxKind.TypeKeyword ||
					(clause.name === undefined &&
						bindings !== undefined &&
						isNamedImports(bindings) &&
						bindings.elements.length > 0 &&
						bindings.elements.every((element) => element.isTypeOnly)));
			if (!typeOnly) found.push({ node: statement, from: statement.moduleSpecifier.text });
		} else if (
			isExportDeclaration(statement) &&
			statement.moduleSpecifier !== undefined &&
			isStringLiteral(statement.moduleSpecifier)
		) {
			const clause = statement.exportClause;
			const typeOnly =
				statement.isTypeOnly ||
				(clause !== undefined &&
					isNamedExports(clause) &&
					clause.elements.length > 0 &&
					clause.elements.every((element) => element.isTypeOnly));
			if (!typeOnly) found.push({ node: statement, from: statement.moduleSpecifier.text });
		}
	}
	return found;
}

/** Line `at` (from 0) of `text`. */
function lineText(text: string, at: number): string {
	let start = 0;
	for (let line = 0; line < at; line += 1) start = text.indexOf("\n", start) + 1;
	const end = text.indexOf("\n", start);
	return text.slice(start, end === -1 ? undefined : end);
}

main();
