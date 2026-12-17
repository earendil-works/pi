// What a change needs tested (`scripts/test-changes.ts`): every browser file for a change of the base, Chord, Durable,
// shared test code or p4's dependencies; else a changed plugin's own browser files and their importers, found through
// the import graph; the three hot-swap lanes only for changes to hot swap itself; and whether Chord's suite runs.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { browserSelection, chordSuite, importsOf } from "../scripts/test-changes.ts";

/** A small p4: the files' sources by path. */
const SOURCES: Readonly<Record<string, string>> = {
	"plugins/markdown-documents/test/view.test.ts": 'import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";',
	"plugins/things/test/list.test.ts":
		'import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";\nimport { at } from "../../../test/page-tools.ts";',
	"plugins/chrome/test/menu.test.ts": 'import { helper } from "./helper.ts";',
	"plugins/chrome/test/helper.ts": 'import { Frame } from "@earendil-works/p4/v1/web/layout";',
	"plugins/files/test/drop.test.ts": 'import { until } from "../../../test/until.ts";',
	"test/page-tools.ts":
		'import { thing } from "../plugins/things/contract.ts";\nimport { x } from "../src/api/v1/index.ts";',
	"test/until.ts": "export const until = 1;",
};
const CONTROLS = "test/hot-swap-controls.test.ts";
const ORDINARY = [...Object.keys(SOURCES).filter((file) => file.endsWith(".test.ts")), CONTROLS];
const LANES = ["test/hot-swap-together.test.ts", "test/hot-swap-idle.test.ts", "test/hot-swap-alone.test.ts"];
const BROWSER = [...ORDINARY, ...LANES];
const source = (path: string): string | undefined => SOURCES[path];

describe("the browser files a change runs", () => {
	it("include every ordinary file, controls too, for base, Chord, Durable, shared test code or dependency changes", () => {
		for (const changed of [
			"apps/p4/src/api/v1/web.ts",
			"packages/chord/src/host/list.ts",
			"packages/durable/src/index.ts",
			"apps/p4/test/until.ts",
			"apps/p4/test/plugins/probe/web.tsx",
			"apps/p4/package.json",
			"package-lock.json",
		]) {
			const selection = browserSelection([changed], BROWSER, source);
			assert.equal(selection.allExceptLanes, `${changed} changed`);
			assert.deepEqual([...selection.files.keys()], ORDINARY, changed);
		}
	});

	it("are a changed plugin's own, those importing its code (also through a package name or a helper), and a changed one", () => {
		const selection = browserSelection(
			[
				"apps/p4/plugins/markdown-documents/server.ts",
				"apps/p4/plugins/layout/web.tsx",
				"apps/p4/plugins/files/test/drop.test.ts",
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
			"apps/p4/src/server.ts",
			"apps/p4/src/plugin-selection.ts",
			"apps/p4/src/applying.ts",
			"apps/p4/src/web/page.tsx",
			"apps/p4/src/api/v1/web/remount.ts",
			"apps/p4/src/api/v1/testing/plugin-facet.ts",
			"packages/chord/src/node/plugins/build.ts",
			"packages/chord/src/host/facet.ts",
			"packages/chord/src/node/surfaces/published.ts",
			"packages/chord/src/surfaces/loaded.ts",
			"packages/chord/src/web/scripts.ts",
			"packages/chord/src/node/workers/runs.ts",
			"apps/p4/plugins/runner/worker-process.ts",
			"apps/p4/src/api/v1/testing/hot-swap/generations.ts",
			"apps/p4/test/plugins/hot-swap-sample/web.tsx",
			"apps/p4/test/hot-swap-built-ins.ts",
			...LANES.map((lane) => `apps/p4/${lane}`),
		]) {
			const { files } = browserSelection([changed], BROWSER, source);
			for (const lane of LANES) assert.equal(files.get(lane), `hot swap: ${changed} changed`, lane);
		}
	});

	it("explain the lanes separately when another change already selected every ordinary file", () => {
		const other = "apps/p4/src/things/world.ts";
		const probe = "apps/p4/src/api/v1/testing/hot-swap/probe.ts";
		assert.deepEqual([...browserSelection([probe], BROWSER, source).files.keys()], BROWSER);
		const { files } = browserSelection([other, probe], BROWSER, source);
		for (const file of ORDINARY) assert.equal(files.get(file), `${other} changed`, file);
		for (const lane of LANES) assert.equal(files.get(lane), `hot swap: ${probe} changed`, lane);
	});

	it("leave out the lanes for an unrelated plugin, even one whose name starts with runner", () => {
		const { files } = browserSelection(["apps/p4/plugins/runner-ui/web.tsx"], BROWSER, source);
		assert.equal(files.size, 0);
	});

	it("take the controls alone for their own edit", () => {
		const { files } = browserSelection([`apps/p4/${CONTROLS}`], BROWSER, source);
		assert.deepEqual([...files], [[CONTROLS, "changed"]]);
	});

	it("are none for a change outside p4's code", () => {
		const selection = browserSelection(["apps/p4/docs/testing.md", "apps/p2/src/x.ts"], BROWSER, source);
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
		const skipped = chordSuite(["apps/p4/src/server.ts", "packages/ai/src/x.ts", "packages/durable/src/x.ts"]);
		assert.equal(skipped.run, false);
		assert.match(
			skipped.why,
			/^nothing under packages\/chord\/, .*packages\/schema\/.* or package-lock\.json changed$/,
		);
	});
});
