// The published schemas of `pi.json`, `keybindings.json` and `plugin.json` (`scripts/generate-schemas.ts`): the
// committed files are what the script renders; an editor checking against them flags what the config reader refuses in
// device policy (the port, the Pi's own plugins keys, a Radius pin), takes its plugins section, while a Pi's own file with `$schema` passes, flags a keys
// entry the commands plugin skips, and flags in a manifest what the manifest's reader refuses or warns on but for what
// depends on where the file sits (`PluginManifestFile`), while every shipped plugin's, recipe's and the example's
// manifest passes.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { compile, type JsonSchema } from "@earendil-works/pi-schema";
import { renderSchemas } from "../scripts/generate-schemas.ts";
import { readManifest } from "../src/plugin-manifest.ts";

const FOLDER = new URL("../schemas/", import.meta.url);

/** A published schema, read from its committed file. */
async function published(file: string): Promise<JsonSchema> {
	return JSON.parse(await readFile(new URL(file, FOLDER), "utf8")) as JsonSchema;
}

/** The `plugin.json` files of the folders in `folder` (relative to this file), each relative to this file. */
async function manifestsIn(folder: string): Promise<string[]> {
	const entries = await readdir(new URL(folder, import.meta.url), { withFileTypes: true });
	const files = entries.filter((entry) => entry.isDirectory()).map(({ name }) => `${folder}${name}/plugin.json`);
	return files.filter((file) => existsSync(new URL(file, import.meta.url)));
}

describe("the published schemas", () => {
	it("are the files the script renders (npm run generate:schemas)", async () => {
		for (const [file, text] of renderSchemas()) {
			assert.equal(await readFile(new URL(file, FOLDER), "utf8"), text, `${file} is up to date`);
		}
	});

	it("take a Pi's own pi.json with $schema, and refuse in device policy what the reader refuses there", async () => {
		const own = compile(await published("pi-roam.schema.json"));
		assert.ok(
			own.check({ $schema: "https://pi.dev/schemas/pi-roam.schema.json", port: 9000, plugins: { off: ["pi.ssh"] } }),
		);
		const admin = compile(await published("pi-roam-admin.schema.json"));
		assert.ok(admin.check({ $schema: "x", kinds: { "pi.mcp.server": { allow: [{ url: "https://mcp.acme/" }] } } }));
		const plugins = {
			ownFolder: false,
			allowSources: [{ npm: "@acme/*" }],
			required: ["acme.tools"],
			deny: ["pi.ssh"],
		};
		assert.ok(admin.check({ plugins }), "device policy's plugins section");
		for (const refused of [
			{ port: 1 },
			{ plugins: { on: ["x"] } },
			{ plugins: { allowSources: ["@acme/*"] } },
			{ radius: { org: "x" } },
		]) {
			assert.equal(admin.check(refused), false, `device policy refuses ${JSON.stringify(refused)}`);
		}
	});

	it("flag in a plugin.json what the manifest's reader refuses or warns on, where the file sits aside", async () => {
		const plugin = compile(await published("pi-roam-plugin.schema.json"));
		const base = { name: "acme.polls", version: "1.2.0", title: "Polls", description: "Polls and votes." };
		const samples: readonly Record<string, unknown>[] = [
			{ ...base, $schema: "https://pi.dev/schemas/pi-roam-plugin.schema.json" },
			{ ...base, icon: "how_to_vote", requires: ["pi.notes", "acme.votes"], default: "off" },
			...["Acme", "pi", "mcp", "mcp.tools", "acme..polls", "acme.-polls", "a".repeat(129)].map((name) => ({
				...base,
				name,
			})),
			{ ...base, name: "pi.notes" },
			{ ...base, name: "mcp-tools.x" },
			{ ...base, name: "a".repeat(128) },
			{ ...base, title: "" },
			{ ...base, title: " \t" },
			{ ...base, title: "t".repeat(200) },
			{ ...base, title: "t".repeat(201) },
			{ ...base, title: 7 },
			{ ...base, description: "d".repeat(601) },
			{ ...base, version: "v".repeat(257) },
			{ ...base, version: " " },
			{ ...base, icon: "no_such_icon" },
			{ ...base, requires: ["acme.votes", "acme.votes"] },
			{ ...base, requires: ["Acme"] },
			{ ...base, requires: "acme.votes" },
			...[
				{ source: "npm:@acme/votes" },
				{ source: "git:github.com/acme/votes@v2", atLeast: "2.0.0-beta.1" },
				{ source: "https://github.com/acme/votes" },
				{ source: "git@github.com:acme/votes" },
				{ source: "npm:@acme/votes", atLeast: "^2" },
				{ source: "npm:@acme/votes", atLeast: "2.0" },
				{ source: "~/code/votes" },
				{ source: "@acme/votes" },
				{ source: "npm:@acme/votes", optional: true },
				{ atLeast: "2.0.0" },
				"npm:@acme/votes",
			].map((entry) => ({ ...base, requires: ["acme.votes"], requiresFrom: { "acme.votes": entry } })),
			{ ...base, requires: ["acme.votes"], requiresFrom: { Votes: { source: "npm:@acme/votes" } } },
			{ ...base, requiresFrom: "npm:@acme/votes" },
			{ ...base, default: "maybe" },
			{ ...base, extra: true },
			{ ...base, $schema: 3 },
			{ ...base, title: "\u{10000}".repeat(101) },
			{ ...base, title: "\u{10000}".repeat(201) },
		];
		for (const sample of samples) {
			const read = readManifest(JSON.stringify(sample), "yours", "9.9.9");
			const clean = read.kind === "read" && read.warnings.length === 0;
			assert.equal(plugin.check(sample), clean, `the schema and the reader agree on ${JSON.stringify(sample)}`);
		}
		const manifests = [
			...(await manifestsIn("../plugins/")),
			...(await manifestsIn("../docs/recipes/")),
			"../examples/hello/plugin.json",
		];
		assert.ok(manifests.length > 40, `${manifests.length} manifests`);
		for (const file of manifests) {
			const manifest: unknown = JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
			assert.ok(plugin.check(manifest), `${file} passes`);
		}
	});

	it("take a keybindings.json with $schema, and flag an entry the commands plugin skips", async () => {
		const keys = compile(await published("pi-roam-keys.schema.json"));
		const entry = { add: ["mod+k", { key: "mod+j", args: { session: "s1" } }], remove: ["mod+t"] };
		assert.ok(keys.check({ $schema: "https://pi.dev/schemas/pi-roam-keys.schema.json", "pi.commands.open": entry }));
		for (const skipped of [
			{ "a.b": ["mod+k"] },
			{ "a.b": { add: "mod+k" } },
			{ "a.b": { keys: ["mod+k"] } },
			{ "a.b": { add: [{ key: "mod+k", inKeptViews: true }] } },
		]) {
			assert.equal(keys.check(skipped), false, `flags ${JSON.stringify(skipped)}`);
		}
	});
});
