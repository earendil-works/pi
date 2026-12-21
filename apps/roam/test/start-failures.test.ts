// Which failures stop a start (`src/required-plugins.ts`, `src/server.ts`), on Pi Roam's real server with only the
// plugins Pi can't run without: a plugin in the owner's folder that throws, at evaluation (also a value that can't be
// shown) or at its setup, or whose page facet fails to build, is reported once (on its host, by its manifest's name),
// the status names it, and the server listens; a test's own plugin (required) that throws stops the start, named by its
// manifest; a copy of the built-ins without the runner's server facet is refused before anything is evaluated. The
// device policy's required plugins and sources: a targeted apply never ships half a promotion (also once a page's first
// set installed a discovery without a rollout), an admin source moved away is refused by name though an owner's folder
// takes its old link's name, an admin's required plugin refused in its folder refuses the start by name. A test server
// leaves out only the built-ins a copy lacks. Each case starts a server of its own: each starts on other plugins.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";
import { omittedNames } from "../src/api/v1/testing/test-server.ts";
import { PLUGINS } from "../src/install.ts";
import { askServer } from "../src/local-socket.ts";
import { RequiredFailed, RequiredRefused } from "../src/required-plugins.ts";
import { onlyBuiltIns, pageHtml, REQUIRED_BUILT_INS, scriptPlugin } from "./support.ts";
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
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("broken at setup"); });\n',
		],
	] as const) {
		it(`is reported and the server listens: ${at}`, async (t) => {
			const data = await folder(t, "pi-roam-start-");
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
		const data = await folder(t, "pi-roam-start-");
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
		const dir = join(await folder(t, "pi-roam-tested-"), "probe");
		await plugin(
			dir,
			"test.required-probe",
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("broken at setup"); });\n',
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
		const copy = await folder(t, "pi-roam-builtin-");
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

describe("the device policy's required plugins and sources", () => {
	/** A plugin folder `dir` named `name` requiring `requires`, whose server facet contributes a page script `marker`. */
	async function scripted(dir: string, name: string, marker: string, requires: readonly string[] = []) {
		await mkdir(dir, { recursive: true });
		await writeFile(
			join(dir, "plugin.json"),
			JSON.stringify({ name, version: "1.0.0", title: name, description: "A test's plugin.", requires }),
		);
		await writeFile(join(dir, "server.ts"), scriptPlugin(name, `// ${marker}`));
	}

	for (const order of ["checked again at once", "after the page's first request"])
		it(`a targeted apply never ships half a promotion: refused, needs Apply, then Apply ships both (${order})`, async (t) => {
			const root = await folder(t, "pi-roam-policy-");
			const admin = join(root, "admin");
			const dataDir = join(root, "data");
			const collection = join(root, "collection");
			await mkdir(admin);
			await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { sources: [collection] } }));
			await scripted(join(collection, "a"), "test.a", "original-a");
			await scripted(join(dataDir, "plugins", "b"), "test.b", "promoted-b");
			await writeFile(join(dataDir, "pi.json"), JSON.stringify({ plugins: { off: ["test.b"] } }));
			const server = await testServer(
				{ admin: { folder: admin }, dataDir, leaveOut: onlyBuiltIns(), bases: "installed" },
				context,
			);
			t.after(() => server.close(context));
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			const row = runtime.plugins.rows().byName(ids.plugin("test.a"))!;
			await scripted(join(collection, "a"), "test.a", "new-a", ["test.b"]);
			// The page's first set is a discovery installed without a rollout: the server still runs the start's set.
			if (order === "after the page's first request") await pageHtml(server.port);
			// Its answer or its refusal: either way the words say what Apply must deliver.
			const answer = await runtime.plugins.recheck({ plugin: row.plugin, root: row.root }, context).then(
				(answered) => JSON.stringify(answered),
				(error: unknown) => String(error),
			);
			const page = await pageHtml(server.port);
			assert.ok(
				answer.includes("needs Apply: test.b is now required by test.a"),
				`the targeted apply refused: ${answer}`,
			);
			assert.deepEqual(
				[page.includes("new-a"), page.includes("promoted-b")],
				[false, false],
				"a targeted apply ships nothing of half a promotion",
			);
			await server.apply(context);
			const applied = await pageHtml(server.port);
			assert.deepEqual(
				[applied.includes("new-a"), applied.includes("promoted-b")],
				[true, true],
				"Apply ships both",
			);
		});

	it("an admin source moved away is refused by name, though an owner's folder takes its old link's name", async (t) => {
		const root = await folder(t, "pi-roam-policy-");
		const admin = join(root, "admin");
		const dataDir = join(root, "data");
		const original = join(root, "original");
		await mkdir(admin);
		await scripted(original, "test.original", "original");
		await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { sources: [original] } }));
		const server = await testServer(
			{ admin: { folder: admin }, dataDir, leaveOut: onlyBuiltIns(), bases: "installed" },
			context,
		);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const held = runtime.plugins.rows().byName(ids.plugin("test.original"))!;
		assert.equal(held.switch?.kind, "required");
		await rename(original, join(root, "away"));
		await scripted(join(server.userRoot, held.plugin), "test.other", "other");
		const refusal = await server.apply(context).then(
			() => undefined,
			(error: unknown) => error,
		);
		assert.ok(refusal instanceof RequiredRefused, `an admin source gone never vanishes silently: ${String(refusal)}`);
		assert.match(refusal.problems.join("\n"), /supplied no plugin \(its link leads nowhere\)/);
		assert.equal(runtime.plugins.rows().byName(ids.plugin("test.original"))?.switch?.kind, "required", "the old set");
	});

	it("an admin's required plugin refused in its folder refuses the start by name with its reason", async (t) => {
		const root = await folder(t, "pi-roam-policy-");
		const admin = join(root, "admin");
		const tools = join(root, "collection", "tools");
		await mkdir(admin);
		await mkdir(tools, { recursive: true });
		await writeFile(
			join(admin, "pi.json"),
			JSON.stringify({ plugins: { sources: [join(root, "collection")], required: ["acme.tools"] } }),
		);
		await writeFile(
			join(tools, "plugin.json"),
			JSON.stringify({ name: "acme.tools", version: "1.0.0", title: "Tools" }),
		);
		await writeFile(join(tools, "server.ts"), 'throw new Error("never evaluated");\nexport default {};\n');
		const error = await rejection(
			testServer({ admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" }, context),
			"a refused required plugin stops the start",
		);
		assert.ok(error instanceof RequiredRefused, String(error));
		assert.ok(
			error.problems.some((text) => text.includes("acme.tools") && text.includes("description")),
			error.problems.join("\n"),
		);
	});
});

describe("a test server's left-out built-ins", () => {
	it("leave out a folder a copy lacks, never one whose plugin.json is broken", async (t) => {
		const copy = await folder(t, "pi-roam-builtin-");
		for (const name of REQUIRED_BUILT_INS) await cp(join(PLUGINS, name), join(copy, name), { recursive: true });
		await writeFile(join(copy, "runner", "plugin.json"), "{ not json");
		const omitted = await omittedNames(copy, ["chrome"]);
		assert.ok(!omitted.has(ids.plugin("pi.runner")), "the copy holds the runner's folder: judged");
		assert.ok(omitted.has(ids.plugin("pi.chrome")), "left out");
		assert.ok(omitted.has(ids.plugin("pi.ssh")), "not in the copy");
	});
});
