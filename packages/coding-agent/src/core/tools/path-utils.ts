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
 * spelling is varied, never the cwd or home folder it is placed in; a `file://` URL's decoded path is varied, each
 * spelling written back as a URL. Deduplicated by place; the first is the path as written. A name that really holds
 * U+3000 or U+00A0 is found as written; a model that typed a plain space where the name has U+202F, or the reverse,
 * still finds the file.
 */
export function readCandidates(filePath: string, cwd: string): PathCandidate[] {
	const candidates = new Map<string, PathCandidate>();
	for (const spelling of spellings(filePath)) {
		const absolutePath = resolveToCwd(spelling, cwd);
		if (!candidates.has(absolutePath)) candidates.set(absolutePath, { spelling, absolutePath });
	}
	return [...candidates.values()];
}

/** `filePath`'s spellings in the order tried, the path as written first; a file URL as given, then its forms. */
function spellings(filePath: string): string[] {
	return filePath.startsWith("file://") ? [filePath, ...urlForms(filePath)] : forms(filePath);
}

/** How many spellings `forms` gives every path. */
const FORMS = 10;

/**
 * The changed spellings of file URL `href`: the forms of its decoded path, name by name, each name written back
 * percent-encoded, so its `%`, `\`, `?`, `#`, tab or an encoded `/` stays part of it, and the host and a drive (`C:`)
 * stay as they are. None for a malformed URL, which placing reports as before.
 */
function urlForms(href: string): string[] {
	let url: URL;
	let names: string[][];
	try {
		url = new URL(href);
		names = url.pathname.split("/").map((name) => forms(decodeURIComponent(name)));
	} catch {
		return [];
	}
	const changed = new Set<string>();
	for (let form = 1; form < FORMS; form++) {
		if (names.every((name) => name[form] === name[0])) continue;
		const varied = new URL(url);
		varied.pathname = names.map((name) => encodeURIComponent(name[form]).replace(/%3A/gi, ":")).join("/");
		changed.add(varied.href);
	}
	return [...changed];
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * `path`'s variants, then those of `path` with its Unicode spaces as plain ones: always `FORMS` of them, in that
 * order (repeats included), so a file URL's names are varied alike, form by form. Callers drop the repeats.
 */
function forms(path: string): string[] {
	return [...variants(path), ...variants(path.replace(UNICODE_SPACES, " "))];
}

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
 * Asks whether a place names an entry: its answer if so (any value but `undefined`); `undefined` or a rejection with
 * code `ENOENT` if it names nothing. Any other rejection (`ENOTDIR`, denied, offline) ends the lookup.
 */
export type PathProbe<T> = (absolutePath: string) => Promise<T | undefined> | T | undefined;

/**
 * What `findExisting` found: `unchecked` for a path with one spelling, which nothing was asked about (the tool's own
 * check answers); `found` with the probe's answer; `missing` when no spelling names an entry, with the path as written
 * and the first absence the probe rejected with, if it did; `failed` with the spelling whose probe failed otherwise.
 */
export type PathLookup<T> =
	| { readonly kind: "unchecked"; readonly candidate: PathCandidate }
	| { readonly kind: "found"; readonly candidate: PathCandidate; readonly answer: T }
	| { readonly kind: "missing"; readonly candidate: PathCandidate; readonly absence?: unknown }
	| { readonly kind: "failed"; readonly candidate: PathCandidate; readonly error: unknown };

/**
 * The first of `candidates` (from `readCandidates`) that `probe` says names an entry, asked one at a time in order.
 * Rejects with "Operation aborted" once `signal` aborts, before and after every probe.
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
			throwIfAborted(signal);
			if (!isAbsence(error)) return { kind: "failed", candidate, error };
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

/**
 * A rejection saying a path names nothing: code `ENOENT` (Node's; custom operations reject with the same `code`).
 * `ENOTDIR` is not: a file where a folder was expected is an entry, and the lookup stops there.
 */
export function isAbsence(error: unknown): boolean {
	// A rejection is unknown: custom operations may reject with anything.
	return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

/**
 * A probe of the local file system: whether an entry is there by `lstat`, so a folder or a dangling link named as
 * written wins over another spelling and the tool then reports why it can't use it.
 */
export async function localEntry(absolutePath: string): Promise<"entry"> {
	await lstat(absolutePath);
	return "entry";
}

/**
 * A probe through a custom operations' `access` check (pass it as `(p) => ops.access(p)`): absence is its `ENOENT`
 * rejection. Its answer says the check passed, so the tool need not ask again.
 */
export function accessible(check: (absolutePath: string) => Promise<void>): PathProbe<"accessible"> {
	return async (absolutePath) => {
		await check(absolutePath);
		return "accessible" as const;
	};
}

/**
 * A probe through a custom operations' `exists` check (pass it as `(p) => ops.exists(p)`): absence is its `false`.
 * Its answer says the check passed, so the tool need not ask again.
 */
export function existing(check: (absolutePath: string) => Promise<boolean> | boolean): PathProbe<"exists"> {
	return async (absolutePath) => ((await check(absolutePath)) ? "exists" : undefined);
}

/** The file a tool that opens one works on, or what failed, and on which spelling (see `findFile`). */
export type FileLookup =
	| { readonly kind: "ok"; readonly candidate: PathCandidate }
	| { readonly kind: "failed"; readonly candidate: PathCandidate; readonly error: unknown };

/**
 * The file `read`, `edit` and edit's preview work on: the first of `candidates` that names an entry, asked of the
 * local file system by `lstat` (`where: "local"`) or of custom operations through `access`, then checked with `access`
 * unless that was the probe. On a failure, the error and the spelling it happened on: the path as written when no
 * spelling names an entry.
 */
export async function findFile(
	candidates: readonly PathCandidate[],
	access: (absolutePath: string) => Promise<void>,
	where: "local" | "custom",
	signal?: AbortSignal,
): Promise<FileLookup> {
	const lookup = await findExisting(candidates, where === "local" ? localEntry : accessible(access), signal);
	throwIfAborted(signal);
	if (lookup.kind === "failed") return lookup;
	if (lookup.kind === "missing") return { kind: "failed", candidate: lookup.candidate, error: lookup.absence };
	if (lookup.kind === "found" && lookup.answer === "accessible") return { kind: "ok", candidate: lookup.candidate };
	try {
		await access(lookup.candidate.absolutePath);
		return { kind: "ok", candidate: lookup.candidate };
	} catch (error) {
		return { kind: "failed", candidate: lookup.candidate, error };
	}
}

/** The error a tool reports when asking about `candidate` failed for another reason than its absence. */
export function lookupFailure(candidate: PathCandidate, error: unknown): Error {
	const reason = error instanceof Error ? error.message : String(error);
	return new Error(`Could not check ${candidate.absolutePath}: ${reason}`, { cause: error });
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
