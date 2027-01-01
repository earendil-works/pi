// The TypeScript a plugin's author type-checks with (`installedTypeScript`), for the checks that ask it: Pi Roam brings
// none, and the author's own judges the plugin as their `tsc` does.

import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { TypeScript } from "./contracts/type-shapes.ts";

/** TypeScript's API as installed for the package at `top`; none without one that has it. */
export async function installedTypeScript(top: string): Promise<TypeScript | undefined> {
	const { resolve } = createRequire(join(top, "package.json"));
	// The author's own TypeScript, which its type check runs: found, not known.
	const load = async (module: string) => (await import(pathToFileURL(resolve(module)).href)) as never;
	try {
		return {
			sync: await load("typescript/sync"),
			files: await load("typescript/fs"),
			is: await load("typescript/ast/is"),
		};
	} catch {
		return undefined;
	}
}
