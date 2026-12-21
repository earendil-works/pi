// The harness plugin as a whole (`worker.ts` and the core it loads; target §6): the core names no kind. It knows
// extensions, parts and their fields only: none of its sources says a kind's name (every kind the plugins on this
// checkout define) or imports another plugin's code but through its contract (the agents' things tools and their cards
// read the sessions plugin's agent kind and the transcript's cards), so a kind comes and goes without a change here. It
// knows one convention: an MCP server's namespace (`mcp__<server>`, names.md), the one a tool in a namespace of its own
// takes.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** The plugins' folder, and the harness plugin's. */
const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));
const HARNESS = join(PLUGINS, "harness");

/**
 * What the core may import: the API and other plugins' contracts (`/v1*`), Durable's types (its environment's too),
 * Elanor and React (its cards and Settings parts), and its own files.
 */
const ALLOWED =
	/^(@earendil-works\/pi-roam\/v1(\/[a-z-]+){0,2}|@earendil-works\/pi-durable(\/env)?|@earendil-works\/elanor-react|react|\.\/[a-z-]+(\.worker|\.module)?\.(ts|tsx|css))$/;

/** The source files of `dir` (its `test/` folder left out), with their text. */
async function sources(dir: string): Promise<{ path: string; text: string }[]> {
	const files: { path: string; text: string }[] = [];
	for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
		const path = join(entry.parentPath, entry.name);
		if (!entry.isFile() || !/\.tsx?$/.test(entry.name) || path.includes("/test/")) continue;
		files.push({ path, text: await readFile(path, "utf8") });
	}
	return files;
}

describe("the harness core", () => {
	it("names no kind and imports no other plugin", async () => {
		// A kind is `<plugin>.<short>`: its plugin's maker (`plugin("<name>")` in its plugin.ts) and the short name
		// its `thing`, `interface` or `workspace` call gives.
		const files = await sources(PLUGINS);
		const packages = new Map<string, string>();
		for (const { path, text } of files) {
			const made = path.endsWith("/plugin.ts") ? /\bplugin\("([^"]+)"\)/.exec(text) : null;
			if (made !== null) packages.set(folderOf(path), made[1]!);
		}
		const kinds = new Set<string>();
		for (const { path, text } of files) {
			const pkg = packages.get(folderOf(path));
			if (pkg === undefined) continue;
			for (const [, short] of text.matchAll(/\b\w+Plugin\.(?:thing|interface|workspace)(?:<[^>]*>)?\(\s*"([^"]+)"/g))
				kinds.add(`${pkg}.${short}`);
		}
		assert.ok(kinds.has("pi.markdown-documents.document"), "the scan finds the plugins' kinds");
		for (const { path, text } of await sources(HARNESS)) {
			for (const kind of kinds) assert.ok(!text.includes(`"${kind}"`), `${path} names the kind ${kind}`);
			for (const [, from] of text.matchAll(/^import[^;]*?from "([^"]+)";/gms)) {
				assert.match(from!, ALLOWED, `${path} imports ${from}`);
			}
		}
	});
});

/** The plugin folder `path` is in (its first segment under the plugins' folder). */
function folderOf(path: string): string {
	return relative(PLUGINS, path).split("/")[0]!;
}
