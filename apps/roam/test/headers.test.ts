// Every source file of Pi Roam starts with a comment that says what it is for (`plugins.md`, "The shared rules"): a
// file read alone is understandable from its first line. Package manifests and stylesheets are not source in this
// sense.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** Pi Roam's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Plugins kept as their authors published them for an older release: never edited (`plugins-by-release.test.ts`). */
const AS_PUBLISHED = /^test[/\\]plugins-by-release[/\\]/;

/** Every `.ts` and `.tsx` file under Pi Roam's sources, tests and benches, outside `node_modules` and `dist`. */
async function sources(): Promise<string[]> {
	const found: string[] = [];
	for (const top of ["src", "plugins", "test", "bench", "scripts"]) {
		for (const path of await readdir(join(ROOT, top), { recursive: true })) {
			if (/(^|[/\\])(node_modules|dist)([/\\]|$)/.test(path)) continue;
			if (/\.tsx?$/.test(path) && !path.endsWith(".d.ts") && !AS_PUBLISHED.test(join(top, path)))
				found.push(join(top, path));
		}
	}
	return found;
}

describe("the source files", () => {
	it("each start with a comment saying what the file is for", async () => {
		const bare: string[] = [];
		for (const file of await sources()) {
			const text = await readFile(join(ROOT, file), "utf8");
			if (!text.startsWith("//") && !text.startsWith("/**")) bare.push(file);
		}
		assert.deepEqual(bare, []);
	});
});
