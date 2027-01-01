// The built-in plugins' contract files, and every file they pull in, only declare: a build leaves out each one whose
// names a facet doesn't use (Chord's `ApiFiles`), so what one of them did by being loaded would silently not happen. No
// statement of its own, no import for its effects alone but a stylesheet's (which the build keeps with what uses it).

import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Node, SyntaxKind } from "typescript/ast";
import { isExportDeclaration, isImportDeclaration, isStringLiteral } from "typescript/ast/is";
import { serverFS } from "typescript/fs";
import { API } from "typescript/sync";

const ROAM = fileURLToPath(new URL("..", import.meta.url));
const PLUGINS = join(ROAM, "plugins");

/** What a contract file's top level may hold. */
const DECLARES: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.ImportDeclaration,
	SyntaxKind.ExportDeclaration,
	SyntaxKind.VariableStatement,
	SyntaxKind.FunctionDeclaration,
	SyntaxKind.ClassDeclaration,
	SyntaxKind.InterfaceDeclaration,
	SyntaxKind.TypeAliasDeclaration,
]);

/** The statements of `files`, and of what they import by relative path, that do more than declare: each with its place. */
function undeclared(files: readonly string[]): readonly string[] {
	const config = join(ROAM, "tsconfig.contract-files.json");
	const found: string[] = [];
	const seen = new Set<string>();
	// Parsed in passes: a pass finds the files the next one needs.
	for (let pending = [...files]; pending.length > 0; ) {
		for (const file of pending) seen.add(file);
		const compilerOptions = { noResolve: true, noLib: true, types: [], jsx: "preserve" };
		const text = JSON.stringify({ compilerOptions, files: pending });
		const api = new API({
			cwd: ROAM,
			fs: {
				directoryExists: serverFS.useOS,
				getAccessibleEntries: serverFS.useOS,
				realpath: serverFS.useOS,
				stat: serverFS.useOS,
				writeFile: serverFS.useOS,
				removeFile: serverFS.useOS,
				fileExists: (name) => (resolve(name) === config ? true : serverFS.useOS),
				readFile: (name) => (resolve(name) === config ? text : serverFS.useOS),
			},
		});
		const next = new Set<string>();
		try {
			const project = api.createSnapshot({ openProjects: [config] }).getConfiguredProject(config)!;
			for (const file of pending) {
				const source = project.program.getSourceFile(file)!;
				const say = (node: Node) =>
					found.push(`${relative(ROAM, file)}: ${node.getText(source).split("\n")[0]!.slice(0, 120)}`);
				for (const statement of source.statements) {
					if (!DECLARES.has(statement.kind)) say(statement);
					if (!isImportDeclaration(statement) && !isExportDeclaration(statement)) continue;
					const specifier = statement.moduleSpecifier;
					if (specifier === undefined || !isStringLiteral(specifier)) continue;
					const style = specifier.text.endsWith(".css");
					if (isImportDeclaration(statement) && statement.importClause === undefined && !style) say(statement);
					const at = resolve(dirname(file), specifier.text);
					if (specifier.text.startsWith(".") && /\.tsx?$/.test(at) && !seen.has(at)) next.add(at);
				}
			}
		} finally {
			api.close();
		}
		pending = [...next];
	}
	return found;
}

it("declare and do nothing else", () => {
	const files = readdirSync(PLUGINS).flatMap((plugin) =>
		["contract.ts", "contract.server.ts", "contract.worker.ts", "contract.web.ts"]
			.map((name) => join(PLUGINS, plugin, name))
			.filter((file) => existsSync(file)),
	);
	assert.ok(files.length > 80, `${files.length} contract files`);
	assert.deepEqual(undeclared(files), []);
});
