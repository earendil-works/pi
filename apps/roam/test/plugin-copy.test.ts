// A copied built-in, judged by the manifest's rules on Pi Roam's real server (plugins.md §1, "The manifest"; the
// design's trace): a copy of `plugins/shell-env` in the owner's folder, as it is (its maker with its doc comment, no
// `version`), is refused for the reserved name; renamed in its manifest only, for its maker naming the other; its maker
// renamed too, for the missing version; with one, Check again (`ServerRuntime.plugins.recheck`) ships it alone (another
// plugin's pending edit left for Apply): chosen, and only then built and run. A Check again of a folder no longer
// listed is answered refused, nothing built; one of a folder that names a plugin now still running in another folder is
// refused moved, nothing built, until a full Apply. A refused folder is never built or run on any kind (the applied
// record holds it nowhere). A refused folder of a test's tested root (required as a whole) fails the start, naming it.
// A broken repository in the Pi's own folder shadows the shared copy of its name, which says so by the broken folder's
// path.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PluginRowV2, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { manifestOf, onlyBuiltIns, written } from "./support.ts";

/** A server facet that loads. */
const FACET = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** The built-in copied: a server-only plugin of a few files. */
const BUILT_IN = fileURLToPath(new URL("../plugins/shell-env/", import.meta.url));

describe("a copied built-in", () => {
	let t: TestServer;
	let copy: string;

	before(async () => {
		t = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		copy = join(t.userRoot, "my-env");
		await mkdir(t.userRoot, { recursive: true });
		await cp(BUILT_IN, copy, { recursive: true, filter: (source) => !source.includes("/test") });
	});

	after(() => t?.close(context));

	/** The copy's row after an apply, and whether any kind runs it. */
	async function applied(): Promise<{ readonly row: PluginRowV2 | undefined; readonly runs: boolean }> {
		await t.apply(context);
		const rows = (await t.host.registry(ServerRuntime, context)).value.plugins.rows();
		const runs = Object.values(rows.applied().kinds).some((folders) =>
			folders.some(({ plugin }) => plugin === "my-env"),
		);
		return { row: rows.byPath(ids.pluginPath("my-env")), runs };
	}

	/** Rewrites the copy's `file` through `edit`. */
	async function edit(file: string, change: (text: string) => string): Promise<void> {
		await writeFile(join(copy, file), change(await readFile(join(copy, file), "utf8")));
	}

	const reason = (row: PluginRowV2 | undefined) =>
		row?.verdict.kind === "refused" ? row.verdict.reason : row?.verdict.kind;

	it("is refused rule by rule (reserved, maker, version) and never built until chosen", async () => {
		let now = await applied();
		assert.match(reason(now.row) ?? "", /"pi\.shell-env" is reserved for Pi Roam's shipped plugins/);
		assert.equal(now.runs, false, "a refused copy runs nowhere");
		await edit("plugin.json", (text) => text.replace('"pi.shell-env"', '"ana.shell-env"'));
		now = await applied();
		assert.equal(reason(now.row), 'plugin.ts names "pi.shell-env", plugin.json "ana.shell-env": make them the same');
		assert.equal(now.runs, false);
		await edit("plugin.ts", (text) => text.replace('plugin("pi.shell-env")', 'plugin("ana.shell-env")'));
		now = await applied();
		assert.match(reason(now.row) ?? "", /^plugin\.json: version: /);
		assert.equal(now.runs, false);
		// Fixed, and another plugin of the owner's edited meanwhile: Check again ships the fixed folder alone.
		await written(join(t.userRoot, "other", "plugin.json"), manifestOf("acme.other"));
		await written(join(t.userRoot, "other", "server.ts"), "export default {};\n");
		await t.apply(context);
		await writeFile(join(t.userRoot, "other", "server.ts"), "export default {};\n// edited\n");
		await until(t.plugins, ({ dirty }) => dirty.includes(ids.pluginPath("other")), within("other edited", context));
		await edit("plugin.json", (text) =>
			text.replace('"name": "ana.shell-env",', '"name": "ana.shell-env",\n\t"version": "0.1.0",'),
		);
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const root = runtime.plugins.rows().byPath(ids.pluginPath("my-env"))!.root;
		const answer = await runtime.plugins.recheck({ plugin: ids.pluginPath("my-env"), root }, context);
		assert.equal(answer.kind, "applied", JSON.stringify(answer));
		const rows = runtime.plugins.rows();
		assert.equal(rows.byPath(ids.pluginPath("my-env"))?.verdict.kind, "chosen");
		const runs = Object.values(rows.applied().kinds).some((folders) =>
			folders.some(({ plugin }) => plugin === "my-env"),
		);
		assert.equal(runs, true, "chosen, it is built and runs");
		assert.ok(t.plugins.value.dirty.includes(ids.pluginPath("other")), "the other plugin's edit is left for Apply");
		assert.deepEqual(t.errors, []);
	});

	it("answers a refused Check again in words, nothing built: a folder no longer listed", async () => {
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const answer = await runtime.plugins.recheck({ plugin: ids.pluginPath("gone"), root: t.userRoot }, context);
		assert.deepEqual(answer, { kind: "refused", why: "gone", plugins: ["gone"] });
	});
});

describe("a tested root", () => {
	let scratch: string;

	before(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plugin-copy-")));
	});

	after(() => rm(scratch, { recursive: true, force: true }));

	it("fails the start with a refused folder, naming it", async () => {
		const anonymous = join(scratch, "anonymous");
		await mkdir(anonymous, { recursive: true });
		await writeFile(join(anonymous, "plugin.json"), "{ not json");
		await writeFile(join(anonymous, "server.ts"), "export {};\n");
		await assert.rejects(
			testServer({ plugins: [anonymous], leaveOut: onlyBuiltIns(), bases: "installed" }, context),
			/anonymous in the required plugins folder .* is refused: plugin\.json: /,
		);
	});
});

describe("the owner's two plugin folders", () => {
	let scratch: string;

	before(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plugin-copy-")));
	});

	after(() => rm(scratch, { recursive: true, force: true }));

	it("lists the shared copy shadowed by the Pi's own broken repository of its name, by that folder's path", async (t) => {
		const sharedRoot = join(scratch, "shared");
		const polls = join(sharedRoot, "polls");
		await mkdir(polls, { recursive: true });
		await writeFile(
			join(polls, "plugin.json"),
			JSON.stringify({ name: "acme.polls", version: "1.0.0", title: "Polls", description: "Polls." }),
		);
		await writeFile(join(polls, "server.ts"), "export {};\n");
		const server = await testServer(
			{ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed", sharedRoot },
			context,
		);
		t.after(() => server.close(context));
		// The Pi's own folder of that name: a repository whose package.json can't be read.
		const broken = join(server.userRoot, "polls");
		await mkdir(broken, { recursive: true });
		await writeFile(join(broken, "package.json"), "{ not json");
		await server.apply(context);
		const rows = (await server.host.registry(ServerRuntime, context)).value.plugins.rows();
		const shared = rows.all.find((row) => row.plugin === "polls" && row.root === sharedRoot);
		assert.deepEqual(shared?.verdict, {
			kind: "shadowed",
			by: { kind: "problem", path: await realpath(broken) },
		});
	});
});

describe("Check again", () => {
	// Opus and Astra, final review of ERNDL-1838: the capture was judged against nothing running, so `a` ran beside `z`.
	it("Check again on a folder that names a plugin now still running in another folder is refused moved", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
		for (const path of ["a", "z"]) await written(join(server.userRoot, path, "server.ts"), FACET);
		await writeFile(join(server.userRoot, "z", "plugin.json"), manifestOf("acme.polls"));
		await server.apply(context);
		const running = () =>
			plugins
				.rows()
				.applied()
				.kinds.server?.filter(({ name }) => name === "acme.polls")
				.map(({ plugin }) => plugin);
		assert.deepEqual(running(), ["z"]);
		const a = ids.pluginPath("a");
		const row = plugins.rows().byPath(a)!;
		assert.equal(row.manifest, null, "a claims no name yet");
		// z leaves the disk (still running), and a is fixed to name the plugin z runs.
		await rm(join(server.userRoot, "z"), { recursive: true });
		await writeFile(join(server.userRoot, "a", "plugin.json"), manifestOf("acme.polls"));
		const answer = await plugins.recheck({ plugin: a, root: row.root }, context);
		assert.equal(answer.kind === "refused" ? answer.why : answer.kind, "moved");
		assert.deepEqual(running(), ["z"], "nothing of a built");
		await server.apply(context);
		assert.deepEqual(running(), ["a"], "a full Apply delivers both");
	});
});
