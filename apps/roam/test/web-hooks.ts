// The page hooks Pi Roam exports, by name: every `use…` function `/v1/web` and `/v1/web/kit` export (their own, the
// things layer's, Chord's React bindings `/v1/web` re-exports) and every built-in plugin's page contract
// (`/v1/web/<plugin>`, `plugins/<plugin>/contract.web.ts`) exports, read from their source (`export function`, `export
// const`, `export { … }` with or without `from`, and `export * from` followed into the module it names). What the
// identity test checks every hook against: a fixture or a named exemption each.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** Every hook name the page entries export, each once, sorted. */
export function exportedHooks(): readonly string[] {
	const entries = [
		join(APP, "src/api/v1/web.ts"),
		join(APP, "src/api/v1/web-kit.ts"),
		...readdirSync(join(APP, "plugins"))
			.map((plugin) => join(APP, "plugins", plugin, "contract.web.ts"))
			.filter((path) => existsSync(path)),
	];
	const names = new Set<string>();
	for (const entry of entries) for (const name of exportedNames(entry)) if (/^use[A-Z]/.test(name)) names.add(name);
	return [...names].sort();
}

/** The value names module `path` exports, `export *` followed. */
function exportedNames(path: string): string[] {
	const ast = parseAst(readFileSync(path, "utf8"), { lang: path.endsWith(".tsx") ? "tsx" : "ts" }, path);
	const names: string[] = [];
	for (const node of ast.body) {
		if (node.type === "ExportAllDeclaration" && node.exported === null) {
			names.push(...exportedNames(moduleOf(node.source.value, path)));
		} else if (node.type === "ExportNamedDeclaration" && node.exportKind !== "type") {
			const declaration = node.declaration;
			if (declaration?.type === "FunctionDeclaration" && declaration.id !== null) names.push(declaration.id.name);
			if (declaration?.type === "VariableDeclaration") {
				for (const each of declaration.declarations) if (each.id.type === "Identifier") names.push(each.id.name);
			}
			for (const specifier of node.specifiers) {
				if (specifier.exportKind === "type" || specifier.exported.type !== "Identifier") continue;
				names.push(specifier.exported.name);
			}
		}
	}
	return names;
}

/**
 * The source file module `specifier` names from `from`: a relative path, or a package's (resolved as the test process
 * resolves it: its source under `--conditions=source`).
 */
function moduleOf(specifier: string, from: string): string {
	if (!specifier.startsWith(".")) return fileURLToPath(import.meta.resolve(specifier));
	const path = resolve(dirname(from), specifier);
	if (!existsSync(path)) throw new Error(`web-hooks: ${from} re-exports ${specifier}, which it can't follow`);
	return path;
}
