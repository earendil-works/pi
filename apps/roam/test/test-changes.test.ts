// What a change needs tested (`scripts/test-changes.ts`): ordinary browser files by plugin, helper and test plugin
// through the import graph, all of them for the base, browser harness, runner or dependencies, the three hot-swap
// lanes only for changes to hot swap itself; and whether Chord's suite runs.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { browserSelection, chordSuite, importsOf } from "../scripts/test-changes.ts";

const CONTROLS = "test/hot-swap-controls.test.ts";

/** A small Pi Roam: the files' sources by path. */
const SOURCES: Readonly<Record<string, string>> = {
	"plugins/markdown-documents/test/view.test.ts": 'import { openPage } from "@earendil-works/pi-roam/v1/testing";',
	"plugins/things/test/list.test.ts":
		'import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";\nimport { at } from "../../../test/page-tools.ts";',
	"plugins/chrome/test/menu.test.ts": 'import { helper } from "./helper.ts";',
	"plugins/chrome/test/helper.ts":
		'import { Frame } from "@earendil-works/pi-roam/v1/web/layout";\nimport "../../../test/menu.ts";',
	"test/menu.ts": 'export const page = "test/plugins/menu-probe";',
	"test/plugins/menu-probe/web.tsx": 'import "../shared.ts";\nimport "@earendil-works/pi-roam/v1/transcript";',
	"plugins/coding/test/rail.test.tsx": 'import "../../../test/coding-stand-ins.tsx";',
	"test/coding-stand-ins.tsx": 'import "@earendil-works/pi-roam/v1/testing/page";',
	"src/api/v1/testing-page.ts": 'export { pageStandIns } from "./testing/page/page-stand-ins.ts";',
	"plugins/files/test/drop.test.ts": 'import { until } from "../../../test/until.ts";',
	"test/page-tools.ts":
		'import { thing } from "../plugins/things/contract.ts";\nimport { x } from "../src/api/v1/index.ts";',
	"test/until.ts": "export const until = 1;",
	[CONTROLS]: 'const sample = testPlugin("hot-swap-sample");',
};
const ORDINARY = Object.keys(SOURCES).filter((file) => file.endsWith(".test.ts"));
const LANES = ["test/hot-swap-together.test.ts", "test/hot-swap-idle.test.ts", "test/hot-swap-alone.test.ts"];
const BROWSER = [...ORDINARY, ...LANES];
const source = (path: string): string | undefined => SOURCES[path];

describe("the browser files a change runs", () => {
	it("include every ordinary file, controls too, for base, browser harness, runner or dependency changes", () => {
		for (const changed of [
			"apps/roam/src/api/v1/web.ts",
			"packages/chord/src/host/list.ts",
			"packages/durable/src/index.ts",
			"apps/roam/src/api/v1/testing/browser.ts",
			"apps/roam/src/api/v1/testing/open-page.ts",
			"apps/roam/test/browser.test.ts",
			"apps/roam/scripts/test.ts",
			"apps/roam/scripts/test-changes.ts",
			"apps/roam/scripts/test-plan.ts",
			"apps/roam/scripts/test-temp.ts",
			"apps/roam/package.json",
			"package-lock.json",
		]) {
			const selection = browserSelection([changed], BROWSER, source);
			assert.equal(selection.allExceptLanes, `${changed} changed`);
			assert.deepEqual([...selection.files.keys()], ORDINARY, changed);
		}
	});

	it("are none for a helper or a jsdom module only page stand-ins import", () => {
		for (const path of ["test/coding-stand-ins.tsx", "src/api/v1/testing/page/page-stand-ins.ts"]) {
			assert.equal(browserSelection([`apps/roam/${path}`], BROWSER, source).files.size, 0, path);
		}
	});

	it("include only the browser files importing a changed helper, directly or through another helper", () => {
		for (const [helper, browser] of [
			["test/until.ts", "plugins/files/test/drop.test.ts"],
			["test/menu.ts", "plugins/chrome/test/menu.test.ts"],
			["test/plugins/shared.ts", "plugins/chrome/test/menu.test.ts"],
		]) {
			const { files } = browserSelection([`apps/roam/${helper}`], BROWSER, source);
			assert.deepEqual([...files], [[browser, `imports ${helper} (changed)`]]);
		}
	});

	it("follow imports into jsdom helpers by file or through the page entry point", () => {
		const helper = "src/api/v1/testing/page/page-stand-ins.ts";
		for (const path of [`../${helper}`, "@earendil-works/pi-roam/v1/testing/page"]) {
			const { files } = browserSelection([`apps/roam/${helper}`], BROWSER, (file) =>
				file === "test/menu.ts" ? `import "${path}";` : source(file),
			);
			assert.deepEqual([...files.keys()], ["plugins/chrome/test/menu.test.ts"], path);
		}
	});

	it("take a test plugin's users by literal folder or URL, not a similarly named plugin's", () => {
		const changed = "test/plugins/menu-probe/plugin.json";
		const { files } = browserSelection([`apps/roam/${changed}`], BROWSER, (file) => {
			if (file === "test/until.ts") return 'new URL("./plugins/menu-probe/", import.meta.url);';
			if (file === "test/page-tools.ts") return 'const other = "test/plugins/menu-probe-second";';
			return source(file);
		});
		const reason = `loads test/plugins/menu-probe/ (${changed} changed)`;
		assert.deepEqual(Object.fromEntries(files), {
			"plugins/chrome/test/menu.test.ts": reason,
			"plugins/files/test/drop.test.ts": reason,
		});
	});

	it("do not count every built-in used by a helper's optional test plugins as a browser file's import", () => {
		const { files } = browserSelection(["apps/roam/plugins/transcript/web.tsx"], BROWSER, source);
		assert.equal(files.size, 0);
	});

	it("take the hot-swap controls with the three lanes for a test plugin the controls load by name", () => {
		const { files } = browserSelection(["apps/roam/test/plugins/hot-swap-sample/web.tsx"], BROWSER, source);
		assert.deepEqual([...files.keys()], [CONTROLS, ...LANES]);
	});

	it("are a changed plugin's own, those importing its code (also through a package name or a helper), and a changed one", () => {
		const selection = browserSelection(
			[
				"apps/roam/plugins/markdown-documents/server.ts",
				"apps/roam/plugins/layout/web.tsx",
				"apps/roam/plugins/files/test/drop.test.ts",
			],
			BROWSER,
			source,
		);
		assert.deepEqual(Object.fromEntries(selection.files), {
			"plugins/markdown-documents/test/view.test.ts": "its plugin markdown-documents changed",
			"plugins/things/test/list.test.ts":
				"imports plugins/markdown-documents/contract.ts (plugin markdown-documents changed)",
			"plugins/chrome/test/menu.test.ts": "imports plugins/layout/contract.web.ts (plugin layout changed)",
			"plugins/files/test/drop.test.ts": "changed",
		});
	});

	it("include all three lanes for a change to the plugin loader, facet build or apply, the runner or the probe", () => {
		for (const changed of [
			"apps/roam/src/server.ts",
			"apps/roam/src/plugin-selection.ts",
			"apps/roam/src/applying.ts",
			"apps/roam/src/web/page.tsx",
			"apps/roam/src/api/v1/web/remount.ts",
			"apps/roam/src/api/v1/testing/plugin-facet.ts",
			"packages/chord/src/node/plugins/build.ts",
			"packages/chord/src/host/facet.ts",
			"packages/chord/src/node/surfaces/published.ts",
			"packages/chord/src/surfaces/loaded.ts",
			"packages/chord/src/web/scripts.ts",
			"packages/chord/src/node/workers/runs.ts",
			"apps/roam/plugins/runner/worker-process.ts",
			"apps/roam/src/api/v1/testing/hot-swap/generations.ts",
			"apps/roam/test/plugins/hot-swap-sample/web.tsx",
			"apps/roam/test/hot-swap-built-ins.ts",
			...LANES.map((lane) => `apps/roam/${lane}`),
		]) {
			const { files } = browserSelection([changed], BROWSER, source);
			for (const lane of LANES) assert.equal(files.get(lane), `hot swap: ${changed} changed`, lane);
		}
	});

	it("explain the lanes separately when another change already selected every ordinary file", () => {
		const other = "apps/roam/src/things/world.ts";
		const probe = "apps/roam/src/api/v1/testing/hot-swap/probe.ts";
		assert.deepEqual([...browserSelection([probe], BROWSER, source).files.keys()], BROWSER);
		const { files } = browserSelection([other, probe], BROWSER, source);
		for (const file of ORDINARY) assert.equal(files.get(file), `${other} changed`, file);
		for (const lane of LANES) assert.equal(files.get(lane), `hot swap: ${probe} changed`, lane);
	});

	it("leave out the lanes for an unrelated plugin, even one whose name starts with runner", () => {
		const { files } = browserSelection(["apps/roam/plugins/runner-ui/web.tsx"], BROWSER, source);
		assert.equal(files.size, 0);
	});

	it("take the controls alone for their own edit", () => {
		const { files } = browserSelection([`apps/roam/${CONTROLS}`], BROWSER, source);
		assert.deepEqual([...files], [[CONTROLS, "changed"]]);
	});

	it("are none for a change outside Pi Roam's code", () => {
		const selection = browserSelection(["apps/roam/docs/testing.md", "apps/p2/src/x.ts"], BROWSER, source);
		assert.equal(selection.files.size, 0);
	});
});

describe("a file's imports", () => {
	it("follows relative imports and plugin contracts through helpers, never into the base", () => {
		assert.deepEqual(importsOf("plugins/things/test/list.test.ts", source).sort(), [
			"plugins/markdown-documents/contract.ts",
			"plugins/things/contract.ts",
			"test/page-tools.ts",
		]);
	});
});

describe("Chord's suite", () => {
	it("runs for a change of Chord, a workspace package it depends on, or the lockfile", () => {
		assert.deepEqual(chordSuite(["packages/chord/src/x.ts"]), { run: true, why: "packages/chord/src/x.ts changed" });
		assert.equal(chordSuite(["packages/schema/src/x.ts"]).run, true);
		assert.equal(chordSuite(["packages/telemetry/src/x.ts"]).run, true);
		assert.equal(chordSuite(["package-lock.json"]).run, true);
	});

	it("is skipped for anything else, saying what it watches", () => {
		const skipped = chordSuite(["apps/roam/src/server.ts", "packages/ai/src/x.ts", "packages/durable/src/x.ts"]);
		assert.equal(skipped.run, false);
		assert.match(
			skipped.why,
			/^nothing under packages\/chord\/, .*packages\/schema\/.* or package-lock\.json changed$/,
		);
	});
});
