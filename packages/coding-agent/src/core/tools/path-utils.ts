import { accessSync, constants } from "node:fs";
import { access } from "node:fs/promises";
import { normalizePath, resolvePath } from "../../utils/paths.ts";

const NARROW_NO_BREAK_SPACE = "\u202F";

/**
 * `filePath` and the spellings macOS gives names a model types otherwise: a narrow no-break space before AM/PM in
 * screenshot names, decomposed (NFD) accents, and a curly apostrophe (`Capture d’écran`). NFD is only looked up,
 * never written.
 */
function variants(filePath: string): string[] {
	const decomposed = filePath.normalize("NFD");
	return [
		filePath,
		filePath.replace(/ (AM|PM)\./gi, `${NARROW_NO_BREAK_SPACE}$1.`),
		decomposed,
		filePath.replace(/'/g, "\u2019"),
		decomposed.replace(/'/g, "\u2019"),
	];
}

function fileExists(filePath: string): boolean {
	try {
		accessSync(filePath, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

export async function pathExists(filePath: string): Promise<boolean> {
	try {
		await access(filePath, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

/** `filePath` with `~` expanded, otherwise as written. */
export function expandPath(filePath: string): string {
	return normalizePath(filePath);
}

/**
 * Resolve a path relative to the given cwd, as written: what `write` creates.
 * Handles ~ expansion and absolute paths.
 */
export function resolveToCwd(filePath: string, cwd: string): string {
	return resolvePath(filePath, cwd);
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * Where an existing file may be, in the order tried: the path as written, then its variants, then the path with its
 * Unicode spaces as plain ones and that path's variants. A name that really holds U+3000 or U+00A0 is found as
 * written; a model that typed a plain space where the name has U+202F, or the reverse, still finds the file.
 */
function readCandidates(filePath: string, cwd: string): string[] {
	const candidates = variants(resolveToCwd(filePath, cwd));
	const spaced = filePath.replace(UNICODE_SPACES, " ");
	if (spaced !== filePath) candidates.push(...variants(resolveToCwd(spaced, cwd)));
	return [...new Set(candidates)];
}

/** The first of `readCandidates` that exists on the local file system, else the path as written. */
export function resolveReadPath(filePath: string, cwd: string): string {
	const candidates = readCandidates(filePath, cwd);
	return candidates.find(fileExists) ?? candidates[0];
}

/**
 * The first of `readCandidates` that `exists` (default: on the local file system), else the path as written. Tools
 * with custom operations pass their own check, so a remote file system is asked, not the local one.
 */
export async function resolveReadPathAsync(
	filePath: string,
	cwd: string,
	exists: (absolutePath: string) => Promise<boolean> | boolean = pathExists,
): Promise<string> {
	const candidates = readCandidates(filePath, cwd);
	for (const candidate of candidates) {
		if (await exists(candidate)) return candidate;
	}
	return candidates[0];
}
