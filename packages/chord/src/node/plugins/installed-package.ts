// The package a file imports by its name, by Node's rule: the one in the nearest `node_modules` at or above the file's
// folder (`installedPackage`).

import { readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";

/** An installed package: its real directory and its `package.json`'s version. */
export type InstalledPackage = { readonly dir: string; readonly version: string };

/**
 * Package `name` as the files of folder `from` find it, looked for up to folder `top`; `undefined` for none there. One
 * whose `package.json` can't be read (an install that stopped halfway) is none.
 */
export async function installedPackage(from: string, top: string, name: string): Promise<InstalledPackage | undefined> {
	for (let at = from; ; at = dirname(at)) {
		const found = await packageAt(join(at, "node_modules", name));
		if (found !== undefined) return found;
		if (at === top || at === dirname(at)) return undefined;
	}
}

async function packageAt(path: string): Promise<InstalledPackage | undefined> {
	try {
		const dir = await realpath(path);
		// A trust boundary: whoever installed it; one without a version is of none.
		const { version } = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as {
			readonly version?: unknown;
		};
		return { dir, version: String(version ?? "") };
	} catch {
		return undefined;
	}
}
