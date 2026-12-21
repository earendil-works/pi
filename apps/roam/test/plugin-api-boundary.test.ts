// The test entry points are no facet's (`PLUGIN_API` in `src/install.ts`): their registers install process-wide hooks
// (`/v1/testing/register` a type-stripping load hook, `/v1/testing/page` jsdom's window and a `.tsx` hook), so a facet
// importing one is refused at its build, as Chord refuses an API module no kind hosts, never bundled into a server,
// worker or page.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { buildFacet, discoverPlugins } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { KINDS } from "../src/app.ts";
import { PLUGIN_API } from "../src/install.ts";

/** The facets that import a test entry point, by kind, with the file each is written to. */
const FACETS = [
	{ kind: "server", file: "server.ts", platform: "node" },
	{ kind: "worker", file: "worker.ts", platform: "node" },
	{ kind: "web", file: "web.tsx", platform: "browser" },
] as const;

describe("the test entry points in a plugin's facet", () => {
	for (const entry of ["testing/register", "testing/page"]) {
		it(`a facet importing @earendil-works/pi-roam/v1/${entry} is refused at its build, on every host`, async (t) => {
			const root = await mkdtemp(join(tmpdir(), "pi-roam-boundary-"));
			t.after(() => rm(root, { recursive: true, force: true }));
			await mkdir(join(root, "test-reader"));
			const reads = `import "@earendil-works/pi-roam/v1/${entry}";\nexport default {};\n`;
			for (const { file } of FACETS) await writeFile(join(root, "test-reader", file), reads);
			const { plugins } = await discoverPlugins(
				[{ path: root, required: true }],
				{ kinds: Object.keys(KINDS) },
				context,
			);
			const reader = plugins.find((plugin) => plugin.name === "test-reader")!;
			for (const { kind, platform } of FACETS) {
				const built = await buildFacet(
					reader,
					kind,
					{ hostPackages: KINDS[kind].hostPackages, platform, api: PLUGIN_API },
					context,
				);
				assert.equal(built.kind, "failed", kind);
				if (built.kind === "failed")
					assert.match(built.errors.join("\n"), new RegExp(`v1/${entry}": not available to ${kind} facets`), kind);
			}
		});
	}
});
