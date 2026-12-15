// What a change needs tested (`scripts/test-changes.ts`): every browser file for a change of the base, Chord, Durable,
// shared test code or p4's dependencies; else a changed plugin's own browser files and their importers, found through
// the import graph; and whether Chord's suite runs.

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
	"test/hot-swap-idle.test.ts": 'import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";',
};
const BROWSER = Object.keys(SOURCES).filter((file) => file.endsWith(".test.ts"));
const source = (path: string): string | undefined => SOURCES[path];

describe("the browser files a change runs", () => {
	it("are all of them for a change of the base, Chord, Durable, shared test code or p4's dependencies", () => {
		for (const changed of [
			"apps/p4/src/api/v1/web.ts",
			"packages/chord/src/host/host.ts",
			"packages/durable/src/index.ts",
			"apps/p4/test/until.ts",
			"apps/p4/test/plugins/probe/web.tsx",
			"apps/p4/package.json",
			"package-lock.json",
		]) {
			const selection = browserSelection([changed], BROWSER, source);
			assert.deepEqual(selection, { kind: "all", why: `${changed} changed` });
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
		assert.ok(selection.kind === "some");
		assert.deepEqual(Object.fromEntries(selection.files), {
			"plugins/markdown-documents/test/view.test.ts": "its plugin markdown-documents changed",
			"plugins/things/test/list.test.ts":
				"imports plugins/markdown-documents/contract.ts (plugin markdown-documents changed)",
			"plugins/chrome/test/menu.test.ts": "imports plugins/layout/contract.web.ts (plugin layout changed)",
			"plugins/files/test/drop.test.ts": "changed",
			"test/hot-swap-idle.test.ts": "loads every built-in plugin (plugin files changed)",
		});
	});

	it("are the files loading every built-in plugin for any plugin's change, which no import shows", () => {
		const selection = browserSelection(["apps/p4/plugins/markdown-documents/server.ts"], BROWSER, source);
		assert.ok(selection.kind === "some");
		assert.equal(
			selection.files.get("test/hot-swap-idle.test.ts"),
			"loads every built-in plugin (plugin markdown-documents changed)",
		);
	});

	it("are none for a change outside p4's code", () => {
		const selection = browserSelection(["apps/p4/docs/testing.md", "apps/p2/src/x.ts"], BROWSER, source);
		assert.deepEqual(selection, { kind: "some", files: new Map() });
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
