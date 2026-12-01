// Tests of what a worker runs compared with a rollout's set (`runs.ts`, ERNDL-1309): a start set keeps digests and
// failed builds only and equals the set it was made of, also with a failed build kept by identity; another digest, a
// plugin more or less, or a new failed build is another set; what a worker says it runs is a set only when every plugin
// runs at its digest, never one with a failed build.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { createPlugins, type PluginScript } from "../../../src/node/plugins/index.ts";
import { runsAll, sameStart, startSetOf } from "../../../src/node/workers/runs.ts";
import { tempRoot, writePlugin } from "../plugins/support.ts";

const KINDS = { worker: { platform: "node", hostPackages: ["@earendil-works/chord"] } } as const;

/** Worker plugins by directory, each its worker facet's source. */
type Fixture = Readonly<Record<string, string>>;

/** The worker scripts of one root holding `fixtures`, as the server ships them. */
async function scriptsOf(fixtures: Fixture): Promise<readonly PluginScript[]> {
	const root = await tempRoot();
	for (const [dir, source] of Object.entries(fixtures)) {
		await writePlugin(root, dir, `@test/${dir}`, { "worker.ts": source });
	}
	const plugins = createPlugins({ roots: [root], kinds: KINDS, onError: () => {} }, context);
	const scripts = await plugins.scripts("worker", context);
	plugins.close();
	return scripts;
}

/** Each built script's digest by plugin name: what a worker running all of `scripts` says it runs. */
function runsOf(scripts: readonly PluginScript[]): Map<string, string> {
	return new Map(
		scripts.flatMap(({ plugin, built }) => (built.kind === "script" ? [[plugin.name, built.digest] as const] : [])),
	);
}

const P1 = "export default () => 1;\n";
const P2 = "export default () => 2;\n";
const Q = "export default () => 3;\n";
/** A build that fails: the import resolves nowhere. */
const BROKEN = 'import "./missing.ts";\nexport default () => 0;\n';

describe("a start set", () => {
	it("keeps the digests and failed builds only, and equals the set it was made of", async () => {
		const scripts = await scriptsOf({ p: P1, q: Q, broken: BROKEN });
		const start = startSetOf(scripts);
		expect([...start.digests.keys()].sort()).toEqual(["@test/p", "@test/q"]);
		expect([...start.failed].map((build) => build.plugin)).toEqual(["@test/broken"]);
		expect(sameStart(start, scripts)).toBe(true);
	});

	it("differs from a set with another digest, a plugin more or less, or a failed build built again", async () => {
		const scripts = await scriptsOf({ p: P1, q: Q });
		const start = startSetOf(scripts);
		expect(sameStart(start, await scriptsOf({ p: P1, q: Q }))).toBe(true);
		expect(sameStart(start, await scriptsOf({ p: P2, q: Q }))).toBe(false);
		expect(sameStart(start, await scriptsOf({ p: P1, q: Q, r: Q }))).toBe(false);
		expect(sameStart(start, await scriptsOf({ p: P1 }))).toBe(false);
		// The same failure built again is another build, so a change: a failed build is compared by identity.
		const failing = await scriptsOf({ p: P1, broken: BROKEN });
		expect(sameStart(startSetOf(failing), await scriptsOf({ p: P1, broken: BROKEN }))).toBe(false);
	});
});

describe("what a worker says it runs", () => {
	it("is the set when every plugin runs at its script's digest", async () => {
		const scripts = await scriptsOf({ p: P1, q: Q });
		expect(runsAll(runsOf(scripts), scripts)).toBe(true);
		const changed = await scriptsOf({ p: P2, q: Q });
		expect(runsAll(runsOf(scripts), changed)).toBe(false);
		expect(runsAll(runsOf(scripts), scripts.slice(1))).toBe(false);
	});

	it("is never a set with a failed build: that set ships every time", async () => {
		const scripts = await scriptsOf({ p: P1, broken: BROKEN });
		expect(runsAll(runsOf(scripts), scripts)).toBe(false);
	});
});
