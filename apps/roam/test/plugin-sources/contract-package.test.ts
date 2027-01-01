// A plugin that Pi installs gets the contracts of the Pi Roam it was written against in its own `node_modules`
// (`src/plugin-sources/contract-package.ts`), and its contracts bind at that version. Git through `file://`; npm never
// asked.

import assert from "node:assert/strict";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Needs } from "../plugins-by-release/1.12.0/needs/contract.ts";
import { folders, gitRepository, sourcesOf } from "./sources-server.ts";

const NEEDS = fileURLToPath(new URL("../plugins-by-release/1.12.0/needs", import.meta.url));

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** The files of the plugin in folder `dir`, by name, its pin of Pi Roam `version`. */
async function pinned(dir: string, version: string): Promise<Record<string, string>> {
	const files: Record<string, string> = {};
	for (const name of await readdir(dir)) files[name] = await readFile(join(dir, name), "utf8");
	files["package.json"] = files["package.json"]!.replace(
		'"devDependencies": { "@earendil-works/pi-roam": "1.12.0" }',
		`"devDependencies": { "@earendil-works/pi-roam": "${version}" }`,
	);
	return files;
}

it("installs a plugin with the contracts of its pin, and places them again at a start that finds none", async () => {
	const { source } = await gitRepository("needs", await pinned(NEEDS, "1.12.0"), temp);
	t = await testServer({}, context);
	const sources = await sourcesOf(t);
	const install = await sources.stageInstall(source, context);
	assert.ok(install.kind === "install", JSON.stringify(install));
	await sources.install(install, [], context);
	const asked = async () => {
		const client = await t!.client(await owner(t!, context), context);
		const needs = await client.get(Needs, {}, context);
		const { plugins } = (await t!.host.registry(ServerRuntime, context)).value;
		const { plugin, root } = plugins.rows().all.find(({ manifest }) => manifest?.name === "acme.needs")!;
		return [
			await needs.asked({}, context),
			await needs.details({ plugin, root }, context),
			await needs.update({}, context),
		];
	};
	const answers = ["1 286afcd283f877f9, 1", "acme.nowhere", "0 updated"];
	assert.deepEqual(await asked(), answers);
	const copies = join(t.dataDir, "plugin-copies");
	const [copy] = (await readdir(copies)).filter((name) => !name.startsWith("."));
	const placed = join(copies, copy!, "package", "node_modules", "@earendil-works", "pi-roam");
	assert.equal(JSON.parse(await readFile(join(placed, "package.json"), "utf8")).version, "1.12.0");
	// As a Pi updated from one that placed none: gone, and the store with it.
	await rm(join(copies, copy!, "package", "node_modules"), { recursive: true });
	await rm(join(t.dataDir, "pi-roam-packages"), { recursive: true });
	t = await t.restart(context);
	assert.deepEqual(await asked(), answers);
});
