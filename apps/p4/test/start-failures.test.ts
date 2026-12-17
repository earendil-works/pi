// Which failures stop a start (`src/required-plugins.ts`, `src/server.ts`), on p4's real server with only the plugins
// Pi can't run without: a plugin in the owner's folder that throws, at evaluation (also a value that can't be shown) or
// at its setup, or whose page facet fails to build, is reported once (on its host, by its manifest's name), the status
// names it, and the server listens; a test's own plugin (required) that throws stops the start, named by
// its manifest; a copy of the built-ins without the runner's server facet is refused before anything is evaluated.
// Each case starts a server of its own: each starts on other plugins.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { testServer } from "@earendil-works/p4/v1/testing";
import { PLUGINS } from "../src/install.ts";
import { askServer } from "../src/local-socket.ts";
import { RequiredFailed, RequiredRefused } from "../src/required-plugins.ts";
import { onlyBuiltIns, REQUIRED_BUILT_INS } from "./support.ts";
import { eventually } from "./until.ts";

/** The built-ins Pi can't run without, and none of the others. */
const LEAVE_OUT = onlyBuiltIns(...REQUIRED_BUILT_INS);

/** A temporary folder of the case's own, removed after it. */
async function folder(t: TestContext, prefix: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** A plugin folder `dir` named `name` whose server facet is `source`. */
async function plugin(dir: string, name: string, source: string): Promise<void> {
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "plugin.json"), manifest(name));
	await writeFile(join(dir, "server.ts"), source);
}

/** A plugin's manifest named `name`. */
function manifest(name: string): string {
	return JSON.stringify({ name, version: "1.0.0", title: name, description: "A test's plugin." });
}

/** The rejection of `start`, which must reject (`why`: the rule's message when it doesn't). */
async function rejection(start: Promise<unknown>, why: string): Promise<unknown> {
	return start.then(
		() => assert.fail(why),
		(error: unknown) => error,
	);
}

describe("an optional plugin that fails", () => {
	for (const [at, source] of [
		["at its evaluation", 'throw new Error("broken at evaluation");\nexport default {};\n'],
		["at its evaluation, throwing a value that can't be shown", "throw Object.create(null);\nexport default {};\n"],
		[
			"at its setup",
			'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => { throw new Error("broken at setup"); });\n',
		],
	] as const) {
		it(`is reported and the server listens: ${at}`, async (t) => {
			const data = await folder(t, "p4-start-");
			await plugin(join(data, "plugins", "broken"), "test.broken", source);
			const server = await testServer({ dataDir: data, leaveOut: LEAVE_OUT, bases: "installed" }, context);
			t.after(() => server.close(context));
			const failed = server.errors.flatMap((error) =>
				error.kind === "plugin_failed" ? [[error.host, error.plugin, error.path]] : [],
			);
			assert.deepEqual(failed, [["server", "test.broken", "broken"]], "the optional plugin's failure reported");
			// The status names it, by its manifest, while it fails.
			const status = await askServer(server.dataDir, { kind: "status" }, 10_000);
			assert.ok(status.kind === "answered" && status.answer.kind === "running", JSON.stringify(status));
			assert.deepEqual(status.answer.failing, ["test.broken"]);
		});
	}
});

describe("an optional page facet that fails to build", () => {
	it("is reported once, on the page, at the page's first build, and the status names it", async (t) => {
		const data = await folder(t, "p4-start-");
		const dir = join(data, "plugins", "unbuilt");
		await mkdir(dir, { recursive: true });
		await writeFile(join(dir, "plugin.json"), manifest("test.unbuilt"));
		await writeFile(join(dir, "web.tsx"), 'import "./nowhere.ts";\nexport default {};\n');
		const server = await testServer({ dataDir: data, leaveOut: LEAVE_OUT, bases: "installed" }, context);
		t.after(() => server.close(context));
		// The page's first request builds its set.
		await (await fetch(`http://127.0.0.1:${server.port}/`)).text();
		const failed = () =>
			server.errors.flatMap((error) =>
				error.kind === "plugin_failed" ? [[error.host, error.plugin, error.path]] : [],
			);
		await eventually(failed, (found) => found.length > 0);
		assert.deepEqual(failed(), [["web", "test.unbuilt", "unbuilt"]], "the page's build failure reported once");
		const status = await askServer(server.dataDir, { kind: "status" }, 10_000);
		assert.ok(status.kind === "answered" && status.answer.kind === "running", JSON.stringify(status));
		assert.deepEqual(status.answer.failing, ["test.unbuilt"]);
	});
});

describe("what stops a start", () => {
	it("a required plugin that fails to start, named by its manifest", async (t) => {
		const dir = join(await folder(t, "p4-tested-"), "probe");
		await plugin(
			dir,
			"test.required-probe",
			'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => { throw new Error("broken at setup"); });\n',
		);
		const error = await rejection(
			testServer({ plugins: [dir], leaveOut: LEAVE_OUT, bases: "installed" }, context),
			"a required plugin that fails stops the start",
		);
		assert.ok(error instanceof RequiredFailed, String(error));
		assert.deepEqual(error.problems, ["test.required-probe failed to start, and Pi can't run without it"]);
		assert.match(error.message, /broken at setup/, "what it threw is the log's line");
	});

	it("a required facet gone: the built-ins without the runner's server facet", async (t) => {
		const copy = await folder(t, "p4-builtin-");
		for (const name of REQUIRED_BUILT_INS) await cp(join(PLUGINS, name), join(copy, name), { recursive: true });
		await rm(join(copy, "runner", "server.ts"));
		const error = await rejection(
			testServer({ builtIn: copy, bases: "installed" }, context),
			"a required facet gone refuses the start",
		);
		assert.ok(error instanceof RequiredRefused, `a required facet gone refuses the start: ${String(error)}`);
		assert.deepEqual(
			error.problems,
			["pi.runner has no server facet: Pi can't run without it (it starts every session's worker)"],
			"a required facet gone refuses the start",
		);
	});
});
