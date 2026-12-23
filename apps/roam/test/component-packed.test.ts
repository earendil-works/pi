// A component test as a plugin's author runs it: from a plugin's folder outside the checkout, Pi Roam a package under its
// `node_modules` as `npm pack` makes it, with the one command the docs name. The counter plugin's own test passes there,
// and fails with its place once its view is broken. Skipped without `PI_ROAM_BROWSER_TESTS=1`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { REPOSITORY } from "../scripts/build-release.ts";
import { packed } from "./packed.ts";

const COUNTER = join(import.meta.dirname, "in-page-prototype", "counter");

/** Builds a release and runs a process with a server: a minute alone, more under a suite's load. */
describe("a component test in an author's plugin", { skip: BROWSER_SKIP, timeout: 900_000 }, () => {
	let plugin = "";
	before(async () => {
		plugin = await mkdtemp(join(tmpdir(), "author-"));
		await cp(COUNTER, plugin, { recursive: true });
		await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "counter", type: "module" }));
		// What `npm install` gives the author: Pi Roam, and what it depends on beside it.
		const modules = join(plugin, "node_modules");
		await mkdir(join(modules, "@earendil-works"), { recursive: true });
		await symlink(await packed(), join(modules, "@earendil-works", "pi-roam"), "junction");
		for (const name of await readdir(join(REPOSITORY, "node_modules")))
			if (name !== "@earendil-works" && !name.startsWith("."))
				await symlink(join(REPOSITORY, "node_modules", name), join(modules, name), "junction");
	});
	after(() => rm(plugin, { recursive: true, force: true }));

	/** Runs the plugin's test with the author's command; what it prints. */
	const run = (signal: AbortSignal) =>
		new Promise<string>((resolve) =>
			execFile(
				process.execPath,
				[
					"--import",
					"@earendil-works/pi-roam/v1/testing/register",
					"--test-reporter=spec",
					"--test",
					"test/counter-view.tsx",
				],
				{
					cwd: plugin,
					env: { ...process.env, NODE_TEST_CONTEXT: undefined, NODE_OPTIONS: undefined, PI_ROAM_CASE_MS: "15000" },
					signal,
				},
				(_error, stdout, stderr) => resolve(stripVTControlCharacters(stdout + stderr)),
			),
		);

	it("passes on the installed package", async (t) => {
		const output = await run(t.signal);
		assert.match(output, /ℹ pass 2\nℹ fail 0/, output);
	});

	it("fails, with its place, once the view is broken", async (t) => {
		const view = join(plugin, "web.tsx");
		const source = await readFile(view, "utf8");
		const shown = "write !== undefined && (";
		assert.ok(source.includes(shown), "the button shown to those who may count");
		await writeFile(view, source.replace(shown, "write === undefined && ("));
		const output = await run(t.signal);
		assert.match(output, /ℹ pass 0\nℹ fail 2/, output);
		assert.match(output, /test\/counter-view\.tsx:\d+:\d+/, output);
	});
});
