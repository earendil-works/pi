// The harness plugin as a whole (`worker.ts` and the core it loads; target §6): the core names no kind. It knows
// extensions, parts and their fields only: none of its sources says a kind's name (every kind the plugins on this
// checkout define) or imports another plugin's code, so a kind comes and goes without a change here.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** The plugins' folder, and the harness plugin's. */
const PLUGINS = fileURLToPath(new URL("../../", import.meta.url));
const HARNESS = join(PLUGINS, "harness");

/** What the core may import: the API, Durable's types, and its own files. */
const ALLOWED = /^(@earendil-works\/p4\/v1(\/worker)?|@earendil-works\/pi-durable|\.\/[a-z-]+(\.worker)?\.ts)$/;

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
		const kinds = new Set<string>();
		for (const { text } of await sources(PLUGINS)) {
			for (const [, name] of text.matchAll(/define(?:Thing|Interface|Workspace)(?:<[^>]*>)?\(\s*"([^"]+)"/g))
				kinds.add(name!);
		}
		assert.ok(kinds.has("@earendil-works/p4-notes.notes"), "the scan finds the plugins' kinds");
		for (const { path, text } of await sources(HARNESS)) {
			for (const kind of kinds) assert.ok(!text.includes(`"${kind}"`), `${path} names the kind ${kind}`);
			for (const [, from] of text.matchAll(/^import[^;]*?from "([^"]+)";/gms)) {
				assert.match(from!, ALLOWED, `${path} imports ${from}`);
			}
		}
	});
});
