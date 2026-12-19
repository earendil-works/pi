// A code cache for facet scripts (decision "A facet's compiled code kept on disk"): V8's compiled code of each facet
// script, kept in a directory of the app's by the plugin, the facet's kind and the script's digest, so the next
// evaluation of the same script (the next start, another worker) compiles from it instead of from the source. A kept
// file is bytes handed to one `vm.Script`: nothing of it stays in the process (V8's own compilation cache, which would
// keep every evaluated script, stays off). V8 checks a kept file against its version, its flags and the source and
// compiles from the source when it doesn't fit; the file is then written again. Kept after the facet's first run, so
// the functions its evaluation compiled are in it. Each write removes the facet's other digests' files (an older build
// of it); its own file system failures are misses, never errors: a lookup answers what a compile answers.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Script } from "node:vm";

/** A facet script compiled for one evaluation, and whether its code came from the cache. */
export type CachedScript = { readonly script: Script; readonly cached: boolean };

/** The code cache of an app's facet scripts in `dir` (see the file's head). */
export class CodeCache {
	readonly #dir: string;

	constructor(dir: string) {
		this.#dir = dir;
	}

	/**
	 * Compiles `source` (plugin `plugin`'s facet of `facet`, its digest `digest`) under `filename`: from its kept code
	 * when V8 takes it.
	 */
	compile(source: string, filename: string, plugin: string, facet: string, digest: string): CachedScript {
		const kept = readKept(join(this.#folder(plugin, facet), digest));
		const script = new Script(source, { filename, ...(kept === undefined ? {} : { cachedData: kept }) });
		return { script, cached: kept !== undefined && script.cachedDataRejected !== true };
	}

	/**
	 * Keeps `compiled`'s code (`plugin`'s facet of `facet`, digest `digest`) once its script ran, unless it came from the
	 * cache: written in the background, the facet's other digests removed. Holds nothing of the script after this call.
	 */
	keep(compiled: CachedScript, plugin: string, facet: string, digest: string): void {
		if (compiled.cached) return;
		const data = compiled.script.createCachedData();
		void this.#write(this.#folder(plugin, facet), digest, data);
	}

	/** The folder of `plugin`'s facet of `facet`: a hash of both (a plugin's name may hold a scope's `/`). */
	#folder(plugin: string, facet: string): string {
		return join(this.#dir, createHash("sha256").update(`${plugin}\0${facet}`).digest("hex").slice(0, 16));
	}

	/** Writes `data` as `digest` in `folder` (a temporary file renamed: a reader never sees half of it). */
	async #write(folder: string, digest: string, data: Buffer): Promise<void> {
		try {
			await mkdir(folder, { recursive: true });
			const temporary = join(folder, `.${digest}.${process.pid}.${Math.random().toString(36).slice(2)}`);
			await writeFile(temporary, data);
			await rename(temporary, join(folder, digest));
			// Another digest is an older or newer build of the facet: a process still running it compiles from the source
			// at its next evaluation.
			for (const name of await readdir(folder)) {
				if (name !== digest && !name.startsWith(".")) await rm(join(folder, name), { force: true });
			}
		} catch {
			// A cache: a write that failed keeps nothing.
		}
	}
}

/** The kept code at `path`, or `undefined` when there is none or it can't be read. */
function readKept(path: string): Buffer | undefined {
	try {
		// Synchronous: evaluation is (a facet declares synchronously), and the file is one script's compiled code.
		return readFileSync(path);
	} catch {
		return undefined;
	}
}
