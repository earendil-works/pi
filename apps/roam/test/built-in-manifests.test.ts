// Every built-in plugin and every recipe carries a manifest the reader takes without a warning: a built-in named
// `pi.<folder>` with no version of its own (Pi Roam's applies), a recipe under `acme.` with one; its maker declares the
// same name; each `requires` names a built-in and holds the hard edges the code shows; and a README with a `# Title`
// line and a paragraph.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { PluginName, PluginOrigin } from "@earendil-works/pi-roam/v1";
import { pluginTsName, readManifest } from "../src/plugin-manifest.ts";

const APP = join(import.meta.dirname, "..");

/** The folders of `root` (its plugins). */
function folders(root: string): string[] {
	return readdirSync(root).filter((name) => statSync(join(root, name)).isDirectory());
}

const BUILT_INS = folders(join(APP, "plugins"));
const BUILT_IN_NAMES = new Set(BUILT_INS.map((folder) => `pi.${folder}`));
// A recipe is a plugin when it has a maker (`rc-ops` is server code for a recipe, no plugin).
const RECIPES = folders(join(APP, "docs/recipes")).filter((folder) =>
	existsSync(join(APP, "docs/recipes", folder, "plugin.ts")),
);

/** `dir`'s manifest as read from `origin`'s root, failing on a refusal or a warning. */
function manifestOf(dir: string, origin: PluginOrigin) {
	const text = readFileSync(join(dir, "plugin.json"), "utf8");
	const read = readManifest(text, origin, "0.0.0");
	assert.equal(read.kind, "read", `${dir}: ${read.kind === "refused" ? read.error : ""}`);
	if (read.kind !== "read") throw new Error("unreachable");
	assert.deepEqual(read.warnings, [], dir);
	return { manifest: read.manifest, raw: JSON.parse(text) as Record<string, unknown> };
}

/** Checks `dir`'s README: a `# ` title line, a blank line, then a paragraph. */
function checkReadme(dir: string): void {
	const [title, blank, paragraph] = readFileSync(join(dir, "README.md"), "utf8").split("\n");
	assert.match(title ?? "", /^# \S/, `${dir}: README.md starts with a # title`);
	assert.equal(blank, "", `${dir}: a blank line after the title`);
	assert.match(paragraph ?? "", /\S/, `${dir}: a paragraph after the title`);
}

/** Checks that `dir`'s maker, where it has one, declares `name`. */
function checkMaker(dir: string, name: string): void {
	const maker = join(dir, "plugin.ts");
	if (!existsSync(maker)) return;
	assert.deepEqual(pluginTsName(readFileSync(maker, "utf8")), { kind: "name", name }, maker);
}

describe("the built-ins' manifests", () => {
	it("are read without a warning, named pi.<folder>, with no version of their own", () => {
		assert.ok(BUILT_INS.length >= 35, `${BUILT_INS.length} built-ins`);
		for (const folder of BUILT_INS) {
			const dir = join(APP, "plugins", folder);
			const { manifest, raw } = manifestOf(dir, "earendil");
			assert.equal(manifest.name, `pi.${folder}`, dir);
			assert.equal(raw.version, undefined, `${dir}: a shipped plugin's version is Pi Roam's`);
			checkMaker(dir, manifest.name);
			for (const name of manifest.requires) assert.ok(BUILT_IN_NAMES.has(name), `${dir} requires ${name}`);
			checkReadme(dir);
		}
	});
});

/**
 * Uses whose provider a plugin can't work without (plugins.md, the manifest's `requires`): each `[plugin, required, why]`
 * must be in the plugin's own `requires`.
 */
const HARD_EDGES: readonly (readonly [string, string, string])[] = [
	[
		"coding",
		"pi.layout",
		"the desktop session is drawn inside `PaneLayout`: a missing component draws nothing, its children with it",
	],
	["coding", "pi.transcript", "the conversation is drawn inside the transcript's `AttachDrop`"],
	["sessions", "pi.harness", "`AgentConversation` waits for the harness's `SessionHarness`"],
];

describe("the built-ins' requires", () => {
	it("holds the uses each plugin can't work without", () => {
		for (const [folder, required, why] of HARD_EDGES) {
			const { manifest } = manifestOf(join(APP, "plugins", folder), "earendil");
			assert.ok(manifest.requires.includes(required as PluginName), `pi.${folder} requires ${required}: ${why}`);
		}
	});
});

describe("the recipes' manifests", () => {
	it("are read without a warning, named acme.*, with a version, their maker saying the same", () => {
		assert.ok(RECIPES.length >= 4, `${RECIPES.length} recipes`);
		for (const folder of RECIPES) {
			const dir = join(APP, "docs/recipes", folder);
			const { manifest } = manifestOf(dir, "yours");
			assert.match(manifest.name, /^acme\./, dir);
			checkMaker(dir, manifest.name);
			for (const name of manifest.requires) assert.ok(BUILT_IN_NAMES.has(name), `${dir} requires ${name}`);
			checkReadme(dir);
		}
	});
});
