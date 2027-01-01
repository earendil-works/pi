// A package's files on the disk as `exposedFiles` reads them (`exports.ts`), for what judges its `exports`.

import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { PackageFiles } from "./exports.ts";

/** The package `dir`'s files as `exposedFiles` reads them: one stat per exact target, a listing per pattern's folder. */
export function packageFiles(dir: string, context: Context): PackageFiles {
	const below = async (folder: string): Promise<string[]> => {
		context.abortSignal?.throwIfAborted();
		const files: string[] = [];
		const entries = await readdir(join(dir, folder), { withFileTypes: true }).catch(
			(error: NodeJS.ErrnoException) => {
				if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
				throw error;
			},
		);
		for (const entry of entries) {
			// machine-paths: a path inside the package as its `exports` spell it (`/` on every system), never a machine's.
			const file = folder === "" ? entry.name : `${folder}/${entry.name}`;
			if (entry.isFile()) files.push(file);
			else if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith("."))
				files.push(...(await below(file)));
		}
		return files;
	};
	return {
		isFile: async (path) => (await stat(join(dir, path)).catch(() => undefined))?.isFile() === true,
		below,
	};
}
