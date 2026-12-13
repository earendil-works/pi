import { constants, lstatSync } from "node:fs";
import { access, lstat } from "node:fs/promises";
import { normalizePath, resolvePath } from "../../utils/paths.ts";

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

/** One spelling of a path a tool was given, and where it places. */
export interface PathCandidate {
	/** The spelling, relative or absolute as given (the path as written, or one varied from it). */
	readonly spelling: string;
	readonly absolutePath: string;
}

/**
 * Where a path given to a tool that needs an existing entry may name one, in the order tried: the path as written,
 * then its variants, then the path with its Unicode spaces as plain ones and that path's variants. Only the given
 * spelling is varied, never the cwd or home folder it is placed in. Deduplicated by place; the first is the path as
 * written. A name that really holds U+3000 or U+00A0 is found as written; a model that typed a plain space where the
 * name has U+202F, or the reverse, still finds the file.
 */
export function readCandidates(filePath: string, cwd: string): PathCandidate[] {
	const spaced = filePath.replace(UNICODE_SPACES, " ");
	const spellings = spaced === filePath ? variants(filePath) : [...variants(filePath), ...variants(spaced)];
	const candidates = new Map<string, PathCandidate>();
	for (const spelling of spellings) {
		const absolutePath = resolveToCwd(spelling, cwd);
		if (!candidates.has(absolutePath)) candidates.set(absolutePath, { spelling, absolutePath });
	}
	return [...candidates.values()];
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;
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

/**
 * Asks whether a place names an entry: its answer if so (any value but `undefined`), `undefined` or a rejection with
 * code `ENOENT` or `ENOTDIR` if it names nothing. Any other rejection (denied, offline) ends the lookup.
 */
export type PathProbe<T> = (absolutePath: string) => Promise<T | undefined> | T | undefined;

/**
 * What `findExisting` found: `unchecked` for a path with one spelling, which nothing was asked about (the tool's own
 * check answers); `found` with the probe's answer; `missing` when no spelling names an entry, with the path as written
 * and the first absence the probe reported, if it rejected.
 */
export type PathLookup<T> =
	| { readonly kind: "unchecked"; readonly candidate: PathCandidate }
	| { readonly kind: "found"; readonly candidate: PathCandidate; readonly answer: T }
	| { readonly kind: "missing"; readonly candidate: PathCandidate; readonly absence?: unknown };

/**
 * The first of `candidates` (from `readCandidates`) that `probe` says names an entry, asked one at a time in order.
 * Stops with "Operation aborted" once `signal` aborts, before and after every probe.
 */
export async function findExisting<T>(
	candidates: readonly PathCandidate[],
	probe: PathProbe<T>,
	signal?: AbortSignal,
): Promise<PathLookup<T>> {
	const [written] = candidates;
	if (candidates.length === 1) return { kind: "unchecked", candidate: written };
	let absence: unknown;
	for (const candidate of candidates) {
		throwIfAborted(signal);
		let answer: T | undefined;
		try {
			answer = await probe(candidate.absolutePath);
		} catch (error) {
			if (!isAbsence(error)) throw error;
			absence ??= error;
		}
		throwIfAborted(signal);
		if (answer !== undefined) return { kind: "found", candidate, answer };
	}
	return { kind: "missing", candidate: written, ...(absence === undefined ? {} : { absence }) };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
	if (signal?.aborted) throw new Error("Operation aborted");
}

/** A rejection saying the path names nothing (Node's codes; custom operations reject with the same `code`). */
function isAbsence(error: unknown): boolean {
	// A rejection is unknown: custom operations may reject with anything.
	const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
	return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * A probe of the local file system: whether an entry is there by `lstat`, so a folder or a dangling link named as
 * written wins over another spelling and the tool then reports why it can't open it.
 */
export async function localEntry(absolutePath: string): Promise<"entry"> {
	await lstat(absolutePath);
	return "entry";
}

/**
 * A probe through a tool's `access` check, for custom operations: absence is its `ENOENT` or `ENOTDIR` rejection.
 * Its answer says the check passed, so the tool need not ask again.
 */
export function accessible(check: (absolutePath: string) => Promise<void>): PathProbe<"accessible"> {
	return async (absolutePath) => {
		await check(absolutePath);
		return "accessible" as const;
	};
}

/**
 * The first place of `filePath` in `cwd` that names a local entry (see `readCandidates`), else the path as written.
 * For the CLI's `@file` arguments, which then check it themselves.
 */
export function resolveReadPath(filePath: string, cwd: string): string {
	const candidates = readCandidates(filePath, cwd);
	const found = candidates.find((candidate) => {
		try {
			lstatSync(candidate.absolutePath);
			return true;
		} catch (error) {
			// Denied or failing: not absent, so the caller's own check reports it.
			return !isAbsence(error);
		}
	});
	return (found ?? candidates[0]).absolutePath;
}
