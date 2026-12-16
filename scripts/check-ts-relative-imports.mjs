import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { SyntaxKind } from "typescript/ast";
import {
	isCallExpression,
	isExportDeclaration,
	isImportDeclaration,
	isImportTypeNode,
	isLiteralTypeNode,
	isNoSubstitutionTemplateLiteral,
	isStringLiteral,
} from "typescript/ast/is";
import { API } from "typescript/sync";

// Candidates: tracked and untracked .ts files (.gitignore respected, declaration files left out) whose text has a
// relative specifier ending in .js anywhere. Only those are parsed: parsing every file took seconds; the parse then
// tells an import from the same text in a string or a comment.
const CANDIDATE = /(["'\x60])\.\.?\/[^"'\x60\n]*?\.js(?:[?#][^"'\x60\n]*)?\1/;
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.ts"], {
	encoding: "utf8",
})
	.split("\0")
	.filter(
		(file) => file !== "" && !file.endsWith(".d.ts") && existsSync(file) && CANDIDATE.test(readFileSync(file, "utf8")),
	);

function isStringLiteralLike(node) {
	return node !== undefined && (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node));
}

function isRelativeJavaScriptSpecifier(specifier) {
	return /^\.\.?\//.test(specifier) && /\.js(?:[?#].*)?$/.test(specifier);
}

function getImportTypeSpecifier(node) {
	if (!isLiteralTypeNode(node.argument)) return undefined;
	if (!isStringLiteralLike(node.argument.literal)) return undefined;
	return node.argument.literal;
}

if (files.length === 0) process.exit(0);

const failures = [];

// Each candidate parsed on its own: only its syntax is walked, so no project or program is needed.
const api = new API({ cwd: process.cwd() });

try {
	for (const file of files.sort()) {
		// Released with the API at the end (api.close()); a handful of files.
		const { sourceFile } = api.createSourceFile(resolve(file), readFileSync(file, "utf8"));

		function checkSpecifier(node) {
			if (!isRelativeJavaScriptSpecifier(node.text)) return;
			const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
			failures.push(`${relative(".", file)}:${line + 1}:${character + 1}: ${node.text}`);
		}

		function visit(node) {
			if (isImportDeclaration(node) && isStringLiteralLike(node.moduleSpecifier)) {
				checkSpecifier(node.moduleSpecifier);
			} else if (isExportDeclaration(node) && isStringLiteralLike(node.moduleSpecifier)) {
				checkSpecifier(node.moduleSpecifier);
			} else if (
				isCallExpression(node) &&
				node.expression.kind === SyntaxKind.ImportKeyword &&
				isStringLiteralLike(node.arguments[0])
			) {
				checkSpecifier(node.arguments[0]);
			} else if (isImportTypeNode(node)) {
				const specifier = getImportTypeSpecifier(node);
				if (specifier) checkSpecifier(specifier);
			}

			node.forEachChild(visit);
		}

		visit(sourceFile);
	}
} finally {
	api.close();
}

if (failures.length > 0) {
	console.error("Relative .js imports are not allowed in non-declaration .ts files:");
	for (const failure of failures) console.error(`  ${failure}`);
	process.exit(1);
}
