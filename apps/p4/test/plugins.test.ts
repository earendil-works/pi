// The built-in plugins (`plugins/`): one repository (its `package.json` lists every folder), each folder a plugin that
// Chord names by its folder, and whose maker names it `pi.<folder>` (`names.md`, "Names inside a plugin"), so a plugin
// is found by its name and the reverse. A plugin that declares no names (translations-de: catalogs only) has no maker.
// A test's `onlyBuiltIns` leaves out exactly the other plugins of this repository.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { discoverPlugins } from "@earendil-works/chord/plugins";
import { KINDS } from "../src/app.ts";
import { PLUGINS } from "../src/install.ts";
import { onlyBuiltIns } from "./support.ts";

describe("the built-in plugins", () => {
	it("are one repository whose every folder is a plugin, named by its folder, with no package.json of its own", async () => {
		const { plugins, problems } = await discoverPlugins(
			[{ path: PLUGINS, required: true }],
			{ kinds: Object.keys(KINDS) },
			context,
		);
		assert.deepEqual(problems, []);
		assert.ok(plugins.length > 0);
		for (const plugin of plugins) {
			assert.equal(plugin.name, basename(plugin.dir));
			assert.equal(plugin.package?.dir, plugin.root, `${plugin.name} takes the repository's package.json`);
		}
	});

	it("onlyBuiltIns leaves out all but the folders named, refusing a typo", async () => {
		const { plugins } = await discoverPlugins(
			[{ path: PLUGINS, required: true }],
			{ kinds: Object.keys(KINDS) },
			context,
		);
		const all = plugins.map(({ name }) => name).sort();
		assert.deepEqual(onlyBuiltIns().sort(), all);
		assert.deepEqual(
			onlyBuiltIns("runner", "markdown-documents").sort(),
			all.filter((name) => name !== "runner" && name !== "markdown-documents"),
		);
		assert.throws(() => onlyBuiltIns("runer"), /no built-in plugin runer/);
	});

	it("each name themselves `pi.<folder>` in their plugin.ts, or make no names without one", async () => {
		const { plugins } = await discoverPlugins(
			[{ path: PLUGINS, required: true }],
			{ kinds: Object.keys(KINDS) },
			context,
		);
		for (const { name, dir } of plugins) {
			const files = await readdir(dir, { recursive: true });
			if (files.includes("plugin.ts")) {
				const maker = await readFile(join(dir, "plugin.ts"), "utf8");
				assert.match(maker, new RegExp(`= plugin\\("pi\\.${name}"\\);`), name);
				continue;
			}
			for (const file of files.filter((f) => /\.tsx?$/.test(f) && !f.startsWith("test/"))) {
				const source = await readFile(join(dir, file), "utf8");
				assert.doesNotMatch(source, /\bplugin\(/, `${name}/${file} makes names without a plugin.ts`);
			}
		}
	});
});
