// The built-in plugins (`plugins/`): each directory is named after its package, `@earendil-works/p4-<directory>`
// (`names.md`, "Names inside a plugin"), so a plugin is found by its package's name and the reverse.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { PLUGINS } from "../src/install.ts";

describe("the built-in plugins", () => {
	it("are each a directory named after its package's suffix", async () => {
		const entries = await readdir(PLUGINS, { withFileTypes: true });
		const named = await Promise.all(
			entries
				.filter((entry) => entry.isDirectory())
				.map(async ({ name }) => {
					// A trust boundary in name only: the checkout's own manifests.
					const manifest = JSON.parse(await readFile(join(PLUGINS, name, "package.json"), "utf8")) as {
						readonly name: string;
					};
					return [name, manifest.name] as const;
				}),
		);
		assert.ok(named.length > 0);
		for (const [directory, name] of named) assert.equal(name, `@earendil-works/p4-${directory}`, directory);
	});
});
