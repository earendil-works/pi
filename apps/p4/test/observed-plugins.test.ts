// The one plugins component the base calls (`src/observed-plugins.ts`), over Chord's real one and single-file plugins
// of the test's own: after a call that discovered, a changed discovery reaches its followers as rows, an unchanged one
// publishes nothing; the page's first web set tells its failed builds once; the marks are followed through a watch.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { createPlugins } from "@earendil-works/chord/plugins";
import type { PluginMarks } from "@earendil-works/p4/v1";
import type { DiscoveryRows } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ObservedPlugins } from "../src/observed-plugins.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { recording } from "./observer.ts";
import { eventually } from "./until.ts";

let root: string;
let failures: PluginFailures;
let plugins: ObservedPlugins;

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "p4-observed-")));
	await writeFile(join(root, "alpha.server.ts"), "export const alpha = 1;\n");
	await writeFile(join(root, "beta.web.tsx"), "export const beta = 1;\n");
	// Keep the fixture writes before the watcher starts, including on sub-millisecond file systems.
	await new Promise((resolve) => setTimeout(resolve, 20));
	failures = new PluginFailures();
	plugins = new ObservedPlugins(
		createPlugins(
			{
				roots: [{ path: root, required: false }],
				kinds: {
					server: { platform: "node", hostPackages: [] },
					web: { platform: "browser", hostPackages: [] },
				},
				onError: () => {},
			},
			context,
		),
		failures,
	);
});

afterEach(async () => {
	plugins.close();
	await rm(root, { recursive: true, force: true });
});

describe("the observed plugins component", () => {
	it("publishes the first discovery's rows, a web-only plugin included, after the first use", async () => {
		const observer = recording<DiscoveryRows>();
		const attached = await plugins.discoveryRows.attach(observer, context);
		assert.deepEqual(attached?.value, { plugins: [], problems: [] });
		await plugins.scripts("server", context);
		assert.deepEqual(observer.values, [
			{
				plugins: [
					{ plugin: "alpha", root, facets: ["server"] },
					{ plugin: "beta", root, facets: ["web"] },
				],
				problems: [],
			},
		]);
	});

	it("publishes a plugin added since at the next build, and nothing for a build that found the same plugins", async () => {
		await plugins.scripts("server", context);
		const observer = recording<DiscoveryRows>();
		await plugins.discoveryRows.attach(observer, context);
		await plugins.build([], context);
		assert.equal(observer.values.length, 0);
		await writeFile(join(root, "gamma.server.ts"), "export const gamma = 1;\n");
		await plugins.build([], context);
		assert.deepEqual(
			observer.values.map(({ plugins: rows }) => rows.map(({ plugin }) => plugin)),
			[["alpha", "beta", "gamma"]],
		);
	});

	it("tells the page's first web set's failed builds once, with the build's errors", async () => {
		await writeFile(join(root, "broken.web.tsx"), "export const broken = ;\n");
		await plugins.scripts("web", context);
		const shown = failures.followed.value.map(({ host, failed }) => ({
			host,
			plugins: failed.map(({ plugin }) => plugin),
		}));
		assert.deepEqual(shown, [{ host: { kind: "web" }, plugins: ["broken"] }]);
		assert.match(failures.followed.value[0]?.failed[0]?.lines[0] ?? "", /^broken\.web\.tsx:1:\d+: /);
		const before = failures.followed.value;
		await plugins.scripts("web", context);
		assert.equal(failures.followed.value, before);
	});

	it("follows the marks through a watch: a saved plugin file turns dirty", async () => {
		await plugins.scripts("server", context);
		const observer = recording<PluginMarks>();
		const attached = await plugins.marks(observer, context);
		assert.deepEqual(attached?.value.dirty, []);
		await writeFile(join(root, "alpha.server.ts"), "export const alpha = 2;\n");
		await eventually(
			() => observer.values.at(-1)?.dirty ?? [],
			(dirty) => dirty.includes(ids.pluginPath("alpha")),
		);
		attached?.detach();
	});
});
