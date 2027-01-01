// What a whole Pi Roam package holds of its built-in plugins' contracts (`contractFiles`): the compiled contract files
// and every file they import, with a `package.json` of the same name, version and `exports`. Everything else those
// files import is a host package or Node's own. The release script packs a release's with it; an install, those of a
// version it had to fetch.

import { statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

/** The compiled contract files of a built-in plugin, by the facet in their import (`/v1/server/<plugin>`). */
const CONTRACTS: Readonly<Record<string, string>> = {
	"": "contract.js",
	server: "contract.server.js",
	worker: "contract.worker.js",
	web: "contract.web.js",
};

/** The modules of a compiled file: `import … from "x"`, `export … from "x"`, `import "x"`, as TypeScript writes them. */
const IMPORTS = /(?:^|;|\n)\s*(?:import|export)\b[^"';]*?["']([^"']+)["']/g;

/** An import of a built-in's contract: its facet, its plugin. */
const CONTRACT = /^@earendil-works\/pi-roam\/v1\/(?:(server|worker|web)\/)?([a-z0-9-]+)$/;

/** The files of the package in `dir` a plugin's build reads, by their path in it, `package.json` among them. */
export async function contractFiles(dir: string): Promise<Readonly<Record<string, string>>> {
	const files: Record<string, string> = {};
	const plugins = join(dir, "dist", "plugins");
	const pending: string[] = [];
	for (const plugin of await readdir(plugins))
		for (const name of Object.values(CONTRACTS)) pending.push(join(plugins, plugin, name));
	while (pending.length > 0) {
		const file = pending.pop()!;
		const path = relative(dir, file).split(sep).join("/");
		// No file where the text only looks like an import, or a plugin has no contract for the facet.
		if (path in files || statSync(file, { throwIfNoEntry: false })?.isFile() !== true) continue;
		const text = await readFile(file, "utf8");
		files[path] = text.replace(/\n\/\/# sourceMappingURL=.*\s*$/, "\n");
		if (!file.endsWith(".js")) continue;
		for (const [, specifier] of text.matchAll(IMPORTS)) {
			if (specifier!.startsWith(".")) pending.push(join(dirname(file), specifier!.replace(/\?url$/, "")));
			const [, facet = "", plugin] = CONTRACT.exec(specifier!) ?? [];
			// A host module's name reads like a plugin's (`/v1/server`): no folder of it is there.
			if (plugin !== undefined) pending.push(join(plugins, plugin, CONTRACTS[facet]!));
		}
	}
	// A trust boundary: a fetched package's own file, of which only these fields are kept.
	const { name, version, type, exports } = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
	files["package.json"] = `${JSON.stringify({ name, version, type, exports }, undefined, "\t")}\n`;
	return files;
}
