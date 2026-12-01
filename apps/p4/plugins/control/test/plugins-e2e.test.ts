// `control.plugins` end to end (p4's real server, its built-in plugins a copy a case may edit, the probe, the owner's
// client over `/chord`): what the owner sees from a cold boot (every plugin with its root, a web-only one included,
// discovery's problems, no apply yet, the running hosts), a plugin file saved turning it changed, a failing build
// recorded with Chord's located lines and kept failing and changed until a good apply, the command's answer being the
// same record, a plugin failing at the server's start shown until an apply repairs it with no restart, the record read
// again after a restart with the next number after it, a running worker's failures shown until it exits, and an apply
// that reloads the control plugin itself recorded and followed again by the owner's page.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	ControlPlugins,
	BACKGROUND_CONTEXT as context,
	failingPlugins,
	type P4Principal,
	pluginState,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { type ApplyAnswer, ServerCommands } from "@earendil-works/p4/v1/server";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { Probe } from "../../../test/plugins/probe/contract.ts";
import { letIn, PROBE } from "../../../test/support.ts";
import { within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";

/** The checkout's built-in plugins, which a case copies (no tests). */
const BUILT_IN = fileURLToPath(new URL("../../", import.meta.url));

let running: TestServer | undefined;

afterEach(async () => {
	await running?.close(context);
	running = undefined;
});

/** A server on a new data directory whose user root holds `files` from its start, its built-in plugins a copy. */
async function serverWith(files: Readonly<Record<string, string>>) {
	const dataDir = await mkdtemp(join(tmpdir(), "p4-control-e2e-"));
	const builtIn = join(dataDir, "builtin");
	await cp(BUILT_IN, builtIn, { recursive: true, filter: (path) => basename(path) !== "test" });
	const userRoot = join(dataDir, "plugins");
	for (const [path, text] of Object.entries(files)) {
		await mkdir(join(userRoot, path, ".."), { recursive: true });
		await writeFile(join(userRoot, path), text);
	}
	running = await testServer({ dataDir, builtIn, plugins: [PROBE] }, context);
	return { t: running, builtIn, userRoot: await realpath(userRoot) };
}

/** The machine owner's principal on `t`. */
async function ownerOf(t: TestServer): Promise<P4Principal> {
	const { person, name } = await (await t.host.get(ThingsStore, {}, context)).machineOwner({}, context);
	return { kind: "person", id: person, name };
}

/** The owner's `control.plugins` on `t`, its lists followed as the Plugins tab follows them. */
async function ownersView(t: TestServer): Promise<Reference<typeof ControlPlugins>> {
	const client = await t.client(await ownerOf(t), context);
	const view = await client.get(ControlPlugins, {}, context);
	(await view.plugins.watch(context)).start(async () => {});
	(await view.problems.watch(context)).start(async () => {});
	return view;
}

/** A single-file plugin's facet that builds and sets up nothing. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

/** A server facet whose setup throws. */
const SETUP_THROWS =
	'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => { throw new Error("setup threw"); });\n';

/** The plugins failing now, as the chip and the tab read them. */
const failingNow = (view: Reference<typeof ControlPlugins>) =>
	failingPlugins({ failedAtStart: view.failedAtStart.value, lastApply: view.lastApply.value });

describe("control.plugins end to end", () => {
	it("shows a cold boot, a saved plugin as changed, a failing build with its lines until a good apply, and the command's same record", async () => {
		const { t, userRoot } = await serverWith({
			"webonly.web.tsx": WEB_OK,
			"broken.web.tsx": WEB_OK,
			"junk/readme.txt": "not a plugin\n",
		});
		const view = await ownersView(t);
		await until(
			view.plugins,
			(rows) => rows.some(({ plugin }) => plugin === "webonly"),
			within("the plugins", context),
		);
		assert.deepEqual(
			view.plugins.value.find(({ plugin }) => plugin === "webonly"),
			{ plugin: "webonly", root: userRoot, facets: ["web"] },
		);
		assert.ok(view.plugins.value.some(({ plugin }) => plugin === "@earendil-works/p4-control"));
		assert.ok(view.problems.value.some(({ path }) => path === join(userRoot, "junk")));
		const before = view.lastApply.value;
		assert.equal(before, null, "no apply yet");
		assert.ok(view.failedAtStart.value.some(({ host, failed }) => host === "server" && failed.length === 0));

		await writeFile(join(userRoot, "broken.web.tsx"), "export const broken = ;\n");
		await until(view.marks, ({ dirty }) => dirty.includes("broken"), within("broken changed", context, 10_000));
		const { seq } = await view.apply({}, context);
		await until(view.lastApply, (last) => last?.seq === seq, within("the record", context, 10_000));
		const web = view.lastApply.value?.steps.find(({ name }) => name === "web")?.hosts[0];
		assert.equal(web?.kind, "reloaded");
		const lines = web?.kind === "reloaded" ? web.failed.find(({ plugin }) => plugin === "broken")?.lines : [];
		assert.match(lines?.[0] ?? "", /^broken\.web\.tsx:1:\d+: /);
		// A failed build stays dirty: failed, changed since.
		await until(view.marks, ({ dirty }) => dirty.includes("broken"), within("still dirty", context));
		assert.deepEqual(pluginState("broken", view.marks.value, failingNow(view)), {
			kind: "failed",
			changedSince: true,
		});

		// The command `p4 apply` runs: the same path, its answer the record with its lines.
		const command = (await t.host.registry(ServerCommands, context)).value.get("apply")!;
		const { lines: printed, ...record } = (await command.run(context)) as ApplyAnswer;
		assert.equal(record.seq, seq + 1);
		assert.ok(printed.some((line) => /^ {4}broken\.web\.tsx:1:\d+: /.test(line)));
		await until(view.lastApply, (last) => last?.seq === record.seq, within("the command's record", context));
		assert.deepEqual(view.lastApply.value, record);

		await writeFile(join(userRoot, "broken.web.tsx"), WEB_OK);
		await until(view.marks, ({ dirty }) => dirty.includes("broken"), within("fixed changed", context, 10_000));
		const fixed = await view.apply({}, context);
		await until(view.lastApply, (last) => last?.seq === fixed.seq, within("the good record", context, 10_000));
		await until(view.marks, ({ dirty }) => !dirty.includes("broken"), within("broken clean", context));
		assert.equal(failingNow(view).has("broken"), false);
		assert.deepEqual(pluginState("broken", view.marks.value, failingNow(view)), { kind: "loaded" });
	});

	it("shows a plugin failing at the server's start until an apply repairs it, and the record across a restart", async () => {
		const { t, userRoot } = await serverWith({ "failing.server.ts": SETUP_THROWS });
		const view = await ownersView(t);
		const server = view.failedAtStart.value.find(({ host }) => host === "server");
		assert.deepEqual(
			server?.failed.map(({ plugin }) => plugin),
			["failing"],
		);
		assert.ok(server?.failed[0]?.lines.some((line) => line.includes("setup threw")));
		const first = await view.apply({}, context);

		const next = await t.restart(context);
		running = next;
		const again = await ownersView(next);
		assert.equal(again.lastApply.value?.seq, first.seq);
		assert.ok(failingNow(again).has("failing"));
		await writeFile(join(userRoot, "failing.server.ts"), WEB_OK);
		await until(again.marks, ({ dirty }) => dirty.includes("failing"), within("failing changed", context, 10_000));
		const repaired = await again.apply({}, context);
		assert.equal(repaired.seq, first.seq + 1);
		await until(again.lastApply, (last) => last?.seq === repaired.seq, within("the repair", context, 10_000));
		await until(
			again.failedAtStart,
			(hosts) => hosts.find(({ host }) => host === "server")?.failed.length === 0,
			within("no start failure", context),
		);
		assert.equal(failingNow(again).has("failing"), false);
	});

	it("shows a running worker with its failing plugin, and nothing of it once it exited", async () => {
		const { t } = await serverWith({ "wfail.worker.ts": SETUP_THROWS });
		const owner = await ownerOf(t);
		const view = await ownersView(t);
		await letIn(t.host, "s1", owner, context);
		const probe = await (await t.client(owner, context)).get(Probe, { session: "s1" }, context);
		await until(
			view.failedAtStart,
			(hosts) => hosts.some(({ host, failed }) => host === "s1" && failed.some(({ plugin }) => plugin === "wfail")),
			within("the worker's failure", context, 10_000),
		);
		await probe.crash(context).catch(() => {});
		await until(
			view.failedAtStart,
			(hosts) => !hosts.some(({ host }) => host === "s1"),
			within("the worker gone", context, 10_000),
		);
	});

	it("records an apply that reloads the control plugin itself, and the owner's page follows the new object", async () => {
		const { t, builtIn } = await serverWith({});
		const view = await ownersView(t);
		const file = join(builtIn, "control", "server.ts");
		await writeFile(file, `${await readFile(file, "utf8")}\nexport const EDITED = 1;\n`);
		await until(
			view.marks,
			({ dirty }) => dirty.includes("@earendil-works/p4-control"),
			within("control changed", context, 10_000),
		);
		// The call runs on the object the apply restarts: its answer may be lost; the record is the base's.
		await view.apply({}, context).catch(() => undefined);
		await until(
			view.lastApply,
			(last) => last?.steps.find(({ name }) => name === "server")?.hosts[0]?.kind === "reloaded",
			within("the record after the restart", context, 10_000),
		);
		await until(view.state, (state) => state.kind === "live", within("live again", context, 10_000));
		assert.deepEqual(t.errors, []);
	});
});
