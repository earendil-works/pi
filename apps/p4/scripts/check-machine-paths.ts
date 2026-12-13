// The machine-paths guard (`npm run check:machine-paths`, part of `npm run check`; a plugin's author runs it on their
// own folders: `node <pi checkout>/apps/p4/scripts/check-machine-paths.ts <folder>...`): code that takes a machine's
// path apart by the server's own rules, or mints a placed folder by hand, is how two spellings of one folder get
// stored. It reads each file's tokens (TypeScript's scanner: comments and the insides of strings are never code) and
// reports, per file and line:
// - `node:path` (`path`, `posix`, `win32`) imported, a type alone left out, in a file a plugin's page or worker facet
//   loads (its contracts, `web.tsx`, `worker.ts` and what they import by relative path): a machine path there is
//   another machine's, so only `/v1`'s `full-paths.ts` takes it apart;
// - `.split`, `.startsWith`, `.endsWith` or `.lastIndexOf` with a separator first (`"/"`, `"\\"`, a regular
//   expression of separators alone: `/[\\/]/`) on a path-named value (`path`, `folder`, `dir`, `cwd`, `home`, `root`,
//   and names ending so; through `!`, a call's parentheses and line breaks), and a template joining one with a
//   separator (`${folder}/${name}`): the rules a path's spelling picks do (`full-paths.ts`);
// - a cast to `FolderPath` (`as FolderPath`) or `str<FolderPath…>` outside `src/api/v1/`: a `FolderPath` is minted
//   only by `placedFolder`, and a column stores `FolderColumn`.
// Tests are left out: they spell the paths they check, and so is `full-paths.ts`, the rules themselves. A line that is
// none of these (a plugin's folder name, a URL's path, a worker's own data folder on the server's machine) says why in
// a comment holding `machine-paths:`, on it or right above it. With no folder named it checks p4 itself (its
// `plugins/` and `src/`); a folder named is an app (its `plugins/`, and `src/` if it has one), a plugin root or one
// plugin's folder.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { LanguageVariant, SyntaxKind } from "typescript/unstable/ast";
import { createScanner, tokenIsIdentifierOrKeyword } from "typescript/unstable/ast/scanner";

/** One finding: where, which rule, the line. */
type Finding = { readonly file: string; readonly line: number; readonly rule: string; readonly text: string };

/** A token of a file: its kind, its text as written, its value (a literal's), and where it starts. */
type Token = { readonly kind: SyntaxKind; readonly text: string; readonly value: string; readonly start: number };

/** p4's own folder: what the guard checks when no folder is named. */
const P4 = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The folders named, or p4's own. */
const FOLDERS = process.argv.length > 2 ? process.argv.slice(2).map((folder) => resolve(folder)) : [P4];

const findings: Finding[] = [];

/** Checks each folder's sources, prints what it found, and fails when it found anything. */
function main(): void {
	const facets = new Set<string>();
	for (const folder of FOLDERS) {
		const trees = existsSync(join(folder, "plugins"))
			? [join(folder, "plugins"), ...(existsSync(join(folder, "src")) ? [join(folder, "src")] : [])]
			: [folder];
		for (const tree of trees) {
			const files = filesIn(tree);
			for (const file of files) checkFile(file, relative(folder, file));
			// The base (`src/`) is no plugin: its entry files load on every side, each one's paths its own machine's.
			if (tree !== join(folder, "src"))
				for (const file of files) if (ENTRIES.has(fileName(file))) visit(file, facets);
		}
	}
	for (const file of facets) checkPathImport(file);
	for (const { file, line, rule, text } of findings) console.log(`${shown(file)}:${line}: ${rule}: ${text.trim()}`);
	if (findings.length > 0) {
		console.log(`check:machine-paths: ${findings.length} finding(s); docs/plugins.md §7, "Store only placed paths"`);
		process.exit(1);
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
function checkFile(file: string, where: string): void {
	if (where === RULES) return;
	const source = readFileSync(file, "utf8");
	const tokens = tokensOf(source, file.endsWith(".tsx"));
	const report = (token: Token, rule: string) => {
		const at = lineOf(source, token.start);
		if (!exempt(source, at)) findings.push({ file, line: at + 1, rule, text: lineText(source, at) });
	};
	tokens.forEach((token, at) => {
		const split = pathSplit(tokens, at);
		if (split !== undefined) report(token, `${split}("/") on a path`);
		if (pathJoin(tokens, at)) report(token, "a path joined in a template");
		if (!where.startsWith(V1) && minted(tokens, at)) report(token, "a FolderPath minted by hand");
	});
}

/** The methods that take a path apart at a separator. */
const SPLITS = new Set(["split", "startsWith", "endsWith", "lastIndexOf"]);

/** Names a path-holding value goes by (the last name before the call). */
const PATH_NAME = /(?:path|folder|dir|cwd|home|root)s?$/i;

/** The method `tokens[at]` names when it is a separator's split of a path-named value (`folder.split("/")`). */
function pathSplit(tokens: readonly Token[], at: number): string | undefined {
	const method = tokens[at]!;
	if (method.kind !== SyntaxKind.Identifier || !SPLITS.has(method.text)) return undefined;
	const dot = tokens[at - 1]?.kind;
	if (dot !== SyntaxKind.DotToken && dot !== SyntaxKind.QuestionDotToken) return undefined;
	if (tokens[at + 1]?.kind !== SyntaxKind.OpenParenToken || !isSeparator(tokens[at + 2])) return undefined;
	const name = receiverName(tokens, at - 2);
	return name !== undefined && PATH_NAME.test(name) ? method.text : undefined;
}

/**
 * The name of the value ending at `tokens[at]`: through `!`, a call's parentheses (`home()`: the callee's) and a
 * parenthesized value (`(folder)`: the last name inside).
 */
function receiverName(tokens: readonly Token[], at: number): string | undefined {
	let end = at;
	while (tokens[end]?.kind === SyntaxKind.ExclamationToken) end -= 1;
	if (tokens[end]?.kind === SyntaxKind.CloseParenToken) {
		const inside = end - 1;
		let depth = 0;
		for (; end >= 0; end -= 1) {
			const kind = tokens[end]!.kind;
			if (kind === SyntaxKind.CloseParenToken) depth += 1;
			else if (kind === SyntaxKind.OpenParenToken && --depth === 0) break;
		}
		end = tokens[end - 1]?.kind === SyntaxKind.Identifier ? end - 1 : inside;
	}
	const token = tokens[end];
	return token?.kind === SyntaxKind.Identifier ? token.text : undefined;
}

/** A regular expression of separators alone, each repeated or not (`/[\\/]/`, `/\/+/`), its flags left out. */
const SEPARATOR_PATTERN = /^\/(?:(?:\\\/|\\\\|\[(?:\\\/|\\\\|\/)+\])[+*]?)+\/[a-z]*$/;

/** Whether `token` is a separator: `"/"`, `"\\"`, or a regular expression of them alone. */
function isSeparator(token: Token | undefined): boolean {
	if (token === undefined) return false;
	if (token.kind === SyntaxKind.StringLiteral || token.kind === SyntaxKind.NoSubstitutionTemplateLiteral)
		return token.value === "/" || token.value === "\\";
	return token.kind === SyntaxKind.RegularExpressionLiteral && SEPARATOR_PATTERN.test(token.text);
}

/** Whether `tokens[at]` ends a template's part after a path-named value with a separator (`${folder}/`). */
function pathJoin(tokens: readonly Token[], at: number): boolean {
	const part = tokens[at]!;
	if (part.kind !== SyntaxKind.TemplateMiddle && part.kind !== SyntaxKind.TemplateTail) return false;
	if (!part.value.startsWith("/") && !part.value.startsWith("\\")) return false;
	const name = receiverName(tokens, at - 1);
	// A constant's name (`DOWNLOAD_PATH`) is an address's route, never a machine's path.
	return name !== undefined && PATH_NAME.test(name) && !CONSTANT.test(name);
}

/** A constant's name: capitals, digits and `_` alone. */
const CONSTANT = /^[A-Z0-9_]+$/;

/** Whether `tokens[at]` begins a cast to `FolderPath` or a `str<FolderPath…>` schema. */
function minted(tokens: readonly Token[], at: number): boolean {
	const token = tokens[at]!;
	if (token.kind === SyntaxKind.AsKeyword) return namesFolderPath(tokens, at + 1);
	return (
		token.kind === SyntaxKind.Identifier &&
		token.text === "str" &&
		tokens[at + 1]?.kind === SyntaxKind.LessThanToken &&
		namesFolderPath(tokens, at + 2)
	);
}

/** The tokens a type is spelled with here: names, `|`, `&`, parentheses, brackets, literals. */
const TYPE_TOKENS = new Set([
	SyntaxKind.Identifier,
	SyntaxKind.BarToken,
	SyntaxKind.AmpersandToken,
	SyntaxKind.OpenParenToken,
	SyntaxKind.CloseParenToken,
	SyntaxKind.OpenBracketToken,
	SyntaxKind.CloseBracketToken,
	SyntaxKind.StringLiteral,
	SyntaxKind.UndefinedKeyword,
	SyntaxKind.NullKeyword,
	SyntaxKind.TypeOfKeyword,
	SyntaxKind.DotToken,
]);

/** Whether the type spelled from `tokens[at]` on names `FolderPath`. */
function namesFolderPath(tokens: readonly Token[], at: number): boolean {
	for (let next = at; TYPE_TOKENS.has(tokens[next]?.kind ?? SyntaxKind.Unknown); next += 1)
		if (tokens[next]!.text === "FolderPath") return true;
	return false;
}

/** The marker of a line that says why it is no machine path (on it, or a comment line right above it). */
const EXEMPT = "machine-paths:";

/** Whether line `at` of `source` is exempted by its marker. */
function exempt(source: string, at: number): boolean {
	if (lineText(source, at).includes(EXEMPT)) return true;
	const above = at > 0 ? lineText(source, at - 1) : "";
	return /^\s*(?:\/\/|\*|\/\*\*)/.test(above) && above.includes(EXEMPT);
}

/** `node:path` and its flavours as an import's source. */
const NODE_PATH = /^(?:node:)?path(?:\/(?:posix|win32))?$/;

/** Reports `file`'s import of `node:path` (a type's alone left out). */
function checkPathImport(file: string): void {
	const source = readFileSync(file, "utf8");
	const tokens = tokensOf(source, file.endsWith(".tsx"));
	for (const { start, from } of importsOf(tokens)) {
		const at = lineOf(source, start);
		if (NODE_PATH.test(from) && !exempt(source, at))
			findings.push({ file, line: at + 1, rule: "node:path in a page or worker facet", text: lineText(source, at) });
	}
}

/** A plugin's files a page or a worker loads from: its contracts, its page entry and its worker entry. */
const ENTRIES = new Set(["contract.ts", "contract.web.ts", "contract.worker.ts", "web.tsx", "web.ts", "worker.ts"]);

/** Adds `file` and every file it imports by relative path to `reached`. */
function visit(file: string, reached: Set<string>): void {
	if (reached.has(file) || !existsSync(file)) return;
	reached.add(file);
	for (const { from } of importsOf(tokensOf(readFileSync(file, "utf8"), file.endsWith(".tsx")))) {
		if (!from.startsWith("./") && !from.startsWith("../")) continue;
		const target = resolve(dirname(file), from);
		if (/\.tsx?$/.test(target)) visit(target, reached);
	}
}

/** The values a file imports and re-exports (a type's alone left out): each one's source and where it starts. */
function importsOf(tokens: readonly Token[]): { readonly start: number; readonly from: string }[] {
	const found: { start: number; from: string }[] = [];
	tokens.forEach((token, at) => {
		const next = tokens[at + 1]?.kind;
		if (token.kind === SyntaxKind.ImportKeyword && next === SyntaxKind.StringLiteral) {
			found.push({ start: token.start, from: tokens[at + 1]!.value });
			return;
		}
		// Only `export {…} from` and `export * from` re-export; `import type` and `export type` bring a type alone.
		if (
			token.kind === SyntaxKind.ExportKeyword &&
			next !== SyntaxKind.OpenBraceToken &&
			next !== SyntaxKind.AsteriskToken
		)
			return;
		if (token.kind !== SyntaxKind.ImportKeyword && token.kind !== SyntaxKind.ExportKeyword) return;
		if (next === SyntaxKind.TypeKeyword && tokens[at + 2]?.kind !== SyntaxKind.CommaToken) return;
		let end = at + 1;
		while (inClause(tokens[end])) end += 1;
		if (tokens[end]?.kind !== SyntaxKind.FromKeyword || tokens[end + 1]?.kind !== SyntaxKind.StringLiteral) return;
		if (bringsValue(tokens, at + 1, end)) found.push({ start: token.start, from: tokens[end + 1]!.value });
	});
	return found;
}

/** Whether `token` is spelled in an import's or a re-export's clause: a name (a keyword's too: `get`), `,`, braces, `*`. */
function inClause(token: Token | undefined): boolean {
	if (token === undefined || token.kind === SyntaxKind.FromKeyword) return false;
	return (
		tokenIsIdentifierOrKeyword(token.kind) ||
		token.kind === SyntaxKind.CommaToken ||
		token.kind === SyntaxKind.OpenBraceToken ||
		token.kind === SyntaxKind.CloseBraceToken ||
		token.kind === SyntaxKind.AsteriskToken
	);
}

/**
 * Whether the clause `tokens[from..to)` brings a value: a default or namespace one, or a name in braces not marked
 * `type` (`{ join as get }` brings `join`).
 */
function bringsValue(tokens: readonly Token[], from: number, to: number): boolean {
	let braced = false;
	for (let at = from; at < to; at += 1) {
		const { kind } = tokens[at]!;
		if (kind === SyntaxKind.OpenBraceToken) braced = true;
		else if (kind === SyntaxKind.CloseBraceToken) braced = false;
		else if (kind === SyntaxKind.AsteriskToken) return true;
		else if (!braced && tokenIsIdentifierOrKeyword(kind)) return true;
		else if (braced && tokenIsIdentifierOrKeyword(kind)) {
			const before = tokens[at - 1]!.kind;
			const marked =
				kind === SyntaxKind.TypeKeyword && tokenIsIdentifierOrKeyword(tokens[at + 1]?.kind ?? SyntaxKind.Unknown);
			// A name in braces is its own right after `{` or `,`, unless it is the `type` before one.
			if ((before === SyntaxKind.OpenBraceToken || before === SyntaxKind.CommaToken) && !marked) return true;
		}
	}
	return false;
}

/**
 * `source`'s tokens, comments and white space left out (TypeScript's scanner, its `/` read as a regular expression
 * where no value ends before it, its `}` as a template's part where a `${` is open); in a TSX file an element's text
 * left out too (its `{…}` expressions read as code), so a word or an apostrophe in it is no code.
 */
function tokensOf(source: string, jsx: boolean): Token[] {
	const scanner = createScanner(true, jsx ? LanguageVariant.JSX : LanguageVariant.Standard, source);
	const tokens: Token[] = [];
	// What each open `{` or `${` is: a block, a template's part, or an element's child or attribute expression.
	const braces: ("block" | "template" | "child" | "attribute")[] = [];
	// Where the scanner reads: code, inside an element's tag, or among its children; how many elements are open.
	let mode: "code" | "tag" | "children" = "code";
	let open = 0;
	let tag = { closing: false, selfClosing: false };
	for (;;) {
		let kind: SyntaxKind = mode === "children" ? scanner.scanJsxToken() : scanner.scan();
		if (kind === SyntaxKind.EndOfFile) break;
		if (mode === "children") {
			if (kind === SyntaxKind.OpenBraceToken) {
				braces.push("child");
				mode = "code";
			} else if (kind === SyntaxKind.LessThanToken || kind === SyntaxKind.LessThanSlashToken) {
				tag = { closing: kind === SyntaxKind.LessThanSlashToken, selfClosing: false };
				mode = "tag";
			}
			continue;
		}
		if (mode === "tag") {
			if (kind === SyntaxKind.OpenBraceToken) {
				braces.push("attribute");
				mode = "code";
			} else if (kind === SyntaxKind.SlashToken) tag.selfClosing = true;
			// A `,` or `extends` after `<`: a generic's parameters (`<T,>(x: T) =>`), no element.
			else if (kind === SyntaxKind.CommaToken || kind === SyntaxKind.ExtendsKeyword) mode = "code";
			else if (kind === SyntaxKind.GreaterThanToken) {
				open += tag.closing ? -1 : tag.selfClosing ? 0 : 1;
				mode = open === 0 ? "code" : "children";
			}
			continue;
		}
		if ((kind === SyntaxKind.SlashToken || kind === SyntaxKind.SlashEqualsToken) && !endsValue(tokens.at(-1)))
			kind = scanner.reScanSlashToken();
		else if (jsx && kind === SyntaxKind.LessThanToken && !endsValue(tokens.at(-1))) {
			tag = { closing: false, selfClosing: false };
			mode = "tag";
			continue;
		} else if (kind === SyntaxKind.CloseBraceToken) {
			const brace = braces.pop();
			if (brace === "template") kind = scanner.reScanTemplateToken(false);
			else if (brace === "child" || brace === "attribute") {
				mode = brace === "child" ? "children" : "tag";
				continue;
			}
		}
		if (kind === SyntaxKind.OpenBraceToken) braces.push("block");
		else if (kind === SyntaxKind.TemplateHead || kind === SyntaxKind.TemplateMiddle) braces.push("template");
		tokens.push({
			kind,
			text: scanner.getTokenText(),
			value: scanner.getTokenValue(),
			start: scanner.getTokenStart(),
		});
	}
	return tokens;
}

/** The tokens a value ends with: a `/` after one divides, else it begins a regular expression. */
const VALUE_ENDS = new Set([
	SyntaxKind.Identifier,
	SyntaxKind.CloseParenToken,
	SyntaxKind.CloseBracketToken,
	SyntaxKind.CloseBraceToken,
	SyntaxKind.NumericLiteral,
	SyntaxKind.StringLiteral,
	SyntaxKind.NoSubstitutionTemplateLiteral,
	SyntaxKind.TemplateTail,
	SyntaxKind.RegularExpressionLiteral,
	SyntaxKind.ThisKeyword,
	SyntaxKind.SuperKeyword,
	SyntaxKind.PlusPlusToken,
	SyntaxKind.MinusMinusToken,
]);

/** Whether `token` ends a value (see `VALUE_ENDS`). */
function endsValue(token: Token | undefined): boolean {
	return token !== undefined && VALUE_ENDS.has(token.kind);
}

/** The line (from 0) `offset` of `source` is on. */
function lineOf(source: string, offset: number): number {
	let line = 0;
	for (let at = source.indexOf("\n"); at !== -1 && at < offset; at = source.indexOf("\n", at + 1)) line += 1;
	return line;
}

/** Line `at` (from 0) of `source`. */
function lineText(source: string, at: number): string {
	let start = 0;
	for (let line = 0; line < at; line += 1) start = source.indexOf("\n", start) + 1;
	const end = source.indexOf("\n", start);
	return source.slice(start, end === -1 ? undefined : end);
}

main();
