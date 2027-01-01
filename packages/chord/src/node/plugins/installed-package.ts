// The package a file imports by its name, by Node's rule: the one in the nearest `node_modules` at or above the file's
// folder (`installedPackage`).

import { readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";

/** An installed package: its real directory and its `package.json`'s version. */
export type InstalledPackage = { readonly dir: string; readonly version: string };

/** Package `name` as the files of folder `from` find it, looked for up to folder `top`; `undefined` for none there. */
export async function installedPackage(from: string, top: string, name: string): Promise<InstalledPackage | undefined> {
	for (let at = from; ; at = dirname(at)) {
		const dir = await realpath(join(at, "node_modules", name)).catch(() => undefined);
		const manifest =
			dir === undefined ? undefined : await readFile(join(dir, "package.json"), "utf8").catch(() => undefined);
		// A trust boundary: a package with no version is one of none.
		if (dir !== undefined && manifest !== undefined)
			return { dir, version: String((JSON.parse(manifest) as { readonly version?: unknown }).version ?? "") };
		if (at === top || at === dirname(at)) return undefined;
	}
}
