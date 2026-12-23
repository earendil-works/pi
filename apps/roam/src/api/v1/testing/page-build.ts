// The checkout's page base, shared by a test run's processes. Chord's BuildMemo still owns reuse in one process,
// including the check for edits at exit. Only its first build looks on disk. A run never edits the checkout, its
// resolution metadata or its dependencies: the hashes catch changed inputs, not changes to esbuild's resolution.

import { createHash, randomUUID } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { deserialize, serialize } from "node:v8";
import type { Context } from "@earendil-works/chord/context";
import { type BaseBundle, BuildMemo } from "@earendil-works/chord/surfaces";
import { version as esbuildVersion } from "esbuild";
import { ROOT, WEB_ENTRY } from "../../../install.ts";

type Request = Parameters<BuildMemo["base"]>[0];

/** A test process's memo, sharing the page base in the runner's private temporary folder when there is one. */
export class PageBuildMemo extends BuildMemo {
	readonly #dir: string | undefined;

	constructor(dir: string | undefined) {
		super({ under: [resolve(ROOT, "..", "..")] });
		this.#dir = dir;
	}

	override base(request: Request, build: () => Promise<BaseBundle>, context: Context): Promise<BaseBundle> {
		const dir = this.#dir;
		if (
			dir === undefined ||
			request.entry !== WEB_ENTRY ||
			request.platform !== "browser" ||
			request.resolution.tsconfig !== undefined
		)
			return super.base(request, build, context);
		return super.base(request, () => shared(dir, request, build, context), context);
	}
}

/** Concurrent first builders may each publish. A failed build never writes; cache failures never fail a build. */
async function shared(
	dir: string,
	request: Request,
	build: () => Promise<BaseBundle>,
	context: Context,
): Promise<BaseBundle> {
	const key = createHash("sha256")
		.update(
			JSON.stringify([
				process.version,
				esbuildVersion,
				process.cwd(),
				request.entry,
				request.platform,
				request.prefix,
				request.resolution.conditions,
			]),
		)
		.digest("hex");
	const path = join(dir, `page-${key}`);
	const cached = await readBundle(path, key);
	context.abortSignal?.throwIfAborted();
	if (cached !== undefined) return cached;
	const bundle = await build();
	try {
		// As in the base child's IPC: preserve the maps and byte arrays without converting the scripts to text.
		const data = serialize(bundle);
		const checksum = createHash("sha256").update(key).update(data).digest();
		const temporary = `${path}.${randomUUID()}`;
		await writeFile(temporary, Buffer.concat([checksum, data]));
		await rename(temporary, path);
	} catch {
		// Nothing kept. The runner removes incomplete writes with its folder.
	}
	return bundle;
}

/** A build of this request, intact and still current by every file it read, or a miss. */
async function readBundle(path: string, key: string): Promise<BaseBundle | undefined> {
	try {
		const bytes = await readFile(path);
		const data = bytes.subarray(32);
		if (!createHash("sha256").update(key).update(data).digest().equals(bytes.subarray(0, 32))) return undefined;
		// Only this run's jobs write here, from the same checkout and Node version.
		const bundle = deserialize(data) as BaseBundle;
		for (const [file, hash] of bundle.inputs) {
			if (realpathSync.native(file) !== file || !statSync(file).isFile()) return undefined;
			if (createHash("sha256").update(readFileSync(file)).digest("hex") !== hash) return undefined;
		}
		return bundle;
	} catch {
		return undefined;
	}
}
