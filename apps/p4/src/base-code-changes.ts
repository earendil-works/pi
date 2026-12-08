// What a restart would change of the base code (target §2): Chord names the base files whose bytes differ from what a
// running base read; a file whose code is the same (only comments, whitespace or types changed) changes nothing a
// restart would load, so p4 leaves it out of "restart needed" (the marks, an apply's `restartNeeded`, `changedBase`).
// A file's code is its bytes as esbuild builds them for its loader with whitespace minified and comments dropped
// (`codeOf`; module syntax kept verbatim: an `import` that turns into `import type` is a code change), through Chord's
// counted `esbuildBuild` (its stdin): the process's one esbuild service stops only while no counted build runs, so it
// is never stopped under a hash (a direct call left one pending for good when the idle stop landed on it). Each record
// a base adds (`record`) is hashed so from the bytes it read: the file is read again and its code hashed when the bytes
// are still the ones the record names; a file edited since (or gone, or a page base that never built) has no code to
// compare and stays changed until a restart. The comparison (`changed`) never waits for a record: a named file whose
// records aren't all hashed yet counts as changed (the marks compare again once they are, `onRecorded`). It reads each
// named file now; the code of the bytes last seen at a path is kept, so a list that names the same unchanged bytes
// again builds nothing. Nothing under `node_modules` is base code (Chord never names it).

import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { extname, sep } from "node:path";
import { type BaseInputs, esbuildBuild } from "@earendil-works/chord/plugins";
import type { Loader } from "esbuild";

/** A file's bytes' hash and its code's hash. */
type Hashed = { readonly bytes: string; readonly code: string };

/** The base files' code as the running bases read it, and which of the files Chord names changed their code. */
export class BaseCodeChanges {
	/**
	 * Each recorded file's code, by real path: per bytes' hash a record named, its code's hash (`undefined`: the file
	 * was other bytes when it was read for the code, no code to compare).
	 */
	readonly #recorded = new Map<string, Map<string, string | undefined>>();
	/** The bytes last compared at each named path and their code. */
	readonly #seen = new Map<string, Hashed>();
	/** The real paths of the records still being hashed (each record's own set): such a path counts as changed. */
	readonly #pending = new Set<ReadonlySet<string>>();
	/** How many records still resolve their paths: while one does, every file counts as changed. */
	#resolving = 0;
	/** Counts the records hashed: a list named again compares again once one was added. */
	#records = 0;
	/** How the code of some bytes is hashed: `codeOf` (a test's own while it holds a record open). */
	readonly #codeOf: (path: string, bytes: Buffer) => Promise<string>;

	constructor(options: { readonly codeOf?: (path: string, bytes: Buffer) => Promise<string> } = {}) {
		this.#codeOf = options.codeOf ?? codeOf;
	}

	/** How many records were hashed (a comparison made before a later one is made again). */
	get records(): number {
		return this.#records;
	}

	/**
	 * Hashes the code of base record `inputs` (each file's bytes' hash, by path) while its files are those bytes, then
	 * calls `onRecorded` (the marks compare again). Its files count as changed until it is done, which the answer tells
	 * (nothing waits for it but a test).
	 */
	async record(inputs: BaseInputs, onRecorded: () => void): Promise<void> {
		// Chord names real paths: the record is keyed so too, its paths resolved first (a file gone since the build has
		// none; Chord names it, and nothing here keeps it out), every file counting as changed meanwhile.
		this.#resolving++;
		const record = new Map<string, string>();
		try {
			for (const [file, hash] of inputs) {
				if (file.split(sep).includes("node_modules")) continue;
				const path = await realpath(file).catch(() => undefined);
				if (path !== undefined) record.set(path, hash);
			}
		} finally {
			this.#resolving--;
		}
		const paths = new Set(record.keys());
		this.#pending.add(paths);
		try {
			await this.#record(record);
		} finally {
			this.#pending.delete(paths);
			this.#records++;
			onRecorded();
		}
	}

	/**
	 * `named` (Chord's changed base files, real paths) without the files whose code is what every record read; never
	 * waits for a record: a file a record still hashes stays.
	 */
	async changed(named: readonly string[]): Promise<string[]> {
		const changed: string[] = [];
		for (const path of named) if (this.#hashing(path) || (await this.#codeChanged(path))) changed.push(path);
		return changed;
	}

	/** Whether a record still being hashed names real path `path`, or one still resolves its paths (it may). */
	#hashing(path: string): boolean {
		if (this.#resolving > 0) return true;
		for (const paths of this.#pending) if (paths.has(path)) return true;
		return false;
	}

	/** Hashes `record`'s files (by real path, each its bytes' hash) while they are those bytes. */
	async #record(record: ReadonlyMap<string, string>): Promise<void> {
		for (const [path, hash] of record) {
			const codes = this.#recorded.get(path) ?? new Map<string, string | undefined>();
			this.#recorded.set(path, codes);
			if (codes.has(hash)) continue;
			const bytes = await readFile(path).catch(() => undefined);
			codes.set(hash, bytes !== undefined && bytesHash(bytes) === hash ? await this.#code(path, bytes) : undefined);
		}
	}

	/** Whether the file at `path` is gone or its code differs from a record's (a file never recorded differs). */
	async #codeChanged(path: string): Promise<boolean> {
		const codes = this.#recorded.get(path);
		if (codes === undefined) return true;
		const bytes = await readFile(path).catch(() => undefined);
		if (bytes === undefined) return true;
		const code = await this.#code(path, bytes);
		for (const recorded of codes.values()) if (recorded !== code) return true;
		return false;
	}

	/** The code hash of `bytes` at `path`, the last bytes seen there kept with theirs. */
	async #code(path: string, bytes: Buffer): Promise<string> {
		const hash = bytesHash(bytes);
		const seen = this.#seen.get(path);
		if (seen?.bytes === hash) return seen.code;
		const code = await this.#codeOf(path, bytes);
		this.#seen.set(path, { bytes: hash, code });
		return code;
	}
}

/** The loaders of the files whose code is compared; any other file's code is its bytes. */
const LOADERS: Readonly<Record<string, Loader>> = {
	".ts": "ts",
	".mts": "ts",
	".cts": "ts",
	".tsx": "tsx",
	".js": "js",
	".mjs": "js",
	".cjs": "js",
	".jsx": "jsx",
	".css": "css",
	".json": "json",
};

/**
 * The hash of `bytes`' code at `path`: esbuild's build of it alone for its loader (Chord's counted `esbuildBuild`, its
 * stdin, no bundling, nothing written), whitespace minified and comments dropped, module syntax kept as written; a file
 * it can't build (a save mid-edit) or of no loader is its bytes.
 */
export async function codeOf(path: string, bytes: Buffer): Promise<string> {
	const loader = LOADERS[extname(path)];
	if (loader === undefined) return `bytes:${bytesHash(bytes)}`;
	try {
		const built = await esbuildBuild({
			stdin: { contents: bytes.toString("utf8"), loader, sourcefile: path },
			write: false,
			logLevel: "silent",
			minifyWhitespace: true,
			legalComments: "none",
			tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
		});
		return `code:${createHash("sha256").update(built.outputFiles[0]!.contents).digest("hex")}`;
	} catch {
		return `bytes:${bytesHash(bytes)}`;
	}
}

/** The hash Chord records of a file's bytes (SHA-256, hex). */
function bytesHash(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}
