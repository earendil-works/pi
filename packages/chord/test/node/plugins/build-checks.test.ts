// Tests of when a build checks its imports (build.ts `Checks`): a facet whose imports pass is one esbuild build, its
// imports checked from the metafile after it; one breaking a rule, or with a link on an import's way, is built again,
// its imports checked as esbuild resolves them, and that build's result is the facet's. A sibling of build.test.ts
// (it mocks Chord's esbuild seam to count the builds, which makes its file isolated).

import { realpath, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import type * as Esbuild from "../../../src/node/esbuild.ts";
import { type BuildOptions, type BuiltFacet, buildFacet, discoverPlugins } from "../../../src/node/plugins/index.ts";
import { KINDS, tempRoot, writeFiles, writePackage, writePlugin } from "./support.ts";

/** The facet builds esbuild made, by when they checked their imports (with a metafile: after it). */
const builds = vi.hoisted(() => ({ after: 0, during: 0 }));

vi.mock("../../../src/node/esbuild.ts", async (importOriginal) => {
	const original = await importOriginal<typeof Esbuild>();
	return {
		...original,
		esbuildBuild: (options: Parameters<typeof original.esbuildBuild>[0]) => {
			if (options.plugins?.some(({ name }) => name === "chord-plugin-imports") === true) {
				if (options.metafile === true) builds.after++;
				else builds.during++;
			}
			return original.esbuildBuild(options);
		},
	};
});

const NODE: BuildOptions = { hostPackages: ["@earendil-works/chord"], platform: "node" };

/** Builds `name`'s worker facet under `root`: the result and the esbuild builds it made. */
async function built(root: string, name: string): Promise<{ facet: BuiltFacet; after: number; during: number }> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	const before = { ...builds };
	const facet = await buildFacet(plugins.find((each) => each.name === name)!, "worker", NODE, context);
	return { facet, after: builds.after - before.after, during: builds.during - before.during };
}

describe("when a build checks its imports", () => {
	it("checks a facet whose imports pass after its one build: own, copied and package files", async () => {
		const root = await tempRoot(["contracts", "notes"]);
		const dir = await writePlugin(
			root,
			"deps",
			{ "worker.ts": 'import { pad } from "pad-dep";\nexport default { setup: () => pad };' },
			{ dependencies: { "pad-dep": "1.0.0" } },
		);
		await writePackage(dir, "pad-dep", { "index.js": 'exports.pad = (s) => "pad:" + s;' });
		const notes = await built(root, "notes");
		expect(notes).toMatchObject({ facet: { kind: "script" }, after: 1, during: 0 });
		const real = await realpath(root);
		expect(notes.facet.kind === "script" && notes.facet.copied).toEqual([join(real, "contracts", "contract.ts")]);
		const deps = await built(root, "deps");
		expect(deps).toMatchObject({ facet: { kind: "script" }, after: 1, during: 0 });
		expect(deps.facet.kind === "script" && deps.facet.tops).toEqual([join(real, "deps")]);
	});

	it("builds a facet breaking a rule again, checked during, and gives that build's errors with their places", async () => {
		const root = await tempRoot();
		const away = await tempRoot();
		await writeFiles(away, { "far.ts": "export const far = 1;" });
		await writePlugin(root, "out", {
			"worker.ts": `import { far } from ${JSON.stringify(join(away, "far.ts"))};\nexport default { setup: () => far };`,
		});
		const out = await built(root, "out");
		expect(out).toMatchObject({ after: 1, during: 1 });
		expect(out.facet.kind === "failed" && out.facet.errors).toEqual([
			expect.stringMatching(/^worker\.ts:1:21: ".*far\.ts": outside the plugin's root/),
		]);
	});

	it("builds a facet with a link on an import's way again, checked during, which records the link", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(root, "linked", {
			"worker.ts": 'export { default } from "./chosen";',
			"first.ts": "export default { setup: () => 1 };",
		});
		await symlink("first.ts", join(dir, "chosen.ts"));
		const linked = await built(root, "linked");
		expect(linked).toMatchObject({ facet: { kind: "script" }, after: 1, during: 1 });
		expect(linked.facet.kind === "script" && linked.facet.links).toEqual([join(await realpath(dir), "chosen.ts")]);
	});
});
