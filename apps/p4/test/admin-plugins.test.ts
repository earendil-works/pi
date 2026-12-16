// The device policy's plugins section on p4's real server (`src/plugin-policy.ts`, `src/root-set.ts`,
// `src/required-plugins.ts`, target §28): `ownFolder: false` leaves the owner's plugin folder unlisted; a denied plugin
// is listed, locked off with the file that denies it, whatever the Pi's own pi.json says; an admin's folder of
// repositories loads, every plugin of it required; a required name no shipped or admin plugin holds refuses the start,
// also when only an owner's copy has it; a required plugin's requirement is turned on (its row says by whom), and denied
// it refuses the start with the chain; a denied name no plugin has is reported, and reported again once a plugin has it.
// None of the built-ins is loaded: each case starts a server of its own, on its own files. (An admin's source whose
// folder went, refused by name at the next apply, comes with ERNDL-1737's staging of the device policy's sources.)

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginName, type PluginsPolicy } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { RequiredRefused } from "../src/required-plugins.ts";
import { onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";

/** A folder of the case's own (real path, private), removed after it. */
async function folder(t: TestContext, prefix: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** A plugin folder `dir` named `name`, requiring `requires`, whose server facet does nothing. */
async function plugin(dir: string, name: string, requires: readonly string[] = []): Promise<void> {
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: "A test's plugin.", requires }),
	);
	await writeFile(
		join(dir, "server.ts"),
		'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n',
	);
}

/** A case's Pi: its data folder (its config too: `pi.json` and the owner's `plugins/`) and its device policy's folder. */
async function pi(t: TestContext): Promise<{ readonly dataDir: string; readonly admin: string }> {
	const dataDir = join(await folder(t, "p4-admin-pi-"), "data");
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
	return { dataDir, admin: await folder(t, "p4-etc-pi-") };
}

/** A server over `at` with none of the built-ins, closed after the case. */
async function started(t: TestContext, at: { readonly dataDir: string; readonly admin: string }): Promise<TestServer> {
	const server = await testServer(
		{ dataDir: at.dataDir, admin: { folder: at.admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
		context,
	);
	t.after(() => server.close(context));
	return server;
}

/** The start's refusal by the required set (it must refuse): its problems. */
async function refusedStart(t: TestContext, at: { readonly dataDir: string; readonly admin: string }) {
	const error = await started(t, at).then(
		() => assert.fail("the start was refused"),
		(error: unknown) => error,
	);
	assert.ok(error instanceof RequiredRefused, String(error));
	return error.problems;
}

/** The server's runtime. */
async function runtimeOf(server: TestServer): Promise<ServerRuntime> {
	return (await server.host.registry(ServerRuntime, context)).value;
}

/** The row of the plugin named `name` now. */
async function rowOf(server: TestServer, name: string) {
	return (await runtimeOf(server)).plugins.rows().byName(name as PluginName);
}

/** Writes the device policy's `pi.json`: `plugins` its plugins section. */
async function policy(admin: string, plugins: Record<string, unknown>): Promise<void> {
	await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins }));
}

describe("the owner's plugin folders", () => {
	it("aren't listed under ownFolder: false, and the policy says so with its file", async (t) => {
		const at = await pi(t);
		await plugin(join(at.dataDir, "plugins", "mine"), "acme.mine");
		await policy(at.admin, { ownFolder: false });
		const server = await started(t, at);
		const runtime = await runtimeOf(server);
		assert.deepEqual(runtime.plugins.rows().all, [], "nothing of the owner's folder");
		const attached = await runtime.plugins.policy({ advance: () => {}, end: () => {} }, context);
		attached?.detach();
		assert.deepEqual((attached?.value as PluginsPolicy).ownFolder, { on: false, origin: join(at.admin, "pi.json") });
	});
});

describe("deny", () => {
	it("lists a denied plugin locked off with its file, whatever the Pi's own pi.json says", async (t) => {
		const at = await pi(t);
		await plugin(join(at.dataDir, "plugins", "ssh"), "acme.ssh");
		await writeFile(join(at.dataDir, "pi.json"), JSON.stringify({ plugins: { on: ["acme.ssh"] } }));
		await policy(at.admin, { deny: ["acme.ssh"] });
		const server = await started(t, at);
		assert.deepEqual((await rowOf(server, "acme.ssh"))?.switch, {
			kind: "locked",
			on: false,
			by: { kind: "denied", origin: { kind: "file", path: join(at.admin, "pi.json") } },
		});
	});

	// Opus, W1 review: nothing showed the report made again after an installed discovery.
	it("reports a denied name no plugin has, and again once a plugin has it", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { deny: ["acme.later"] });
		const server = await started(t, at);
		const runtime = await runtimeOf(server);
		const entries = async () =>
			(await runtime.config.reports(context))
				.find(({ name }) => name === "pi.json")
				?.entries.filter(({ reporter }) => reporter === "pi.plugin-policy")
				.map(({ at: pointer, status, text }) => [pointer, status, text]);
		await eventually(entries, (now) => now?.some(([pointer]) => pointer === "/plugins/deny/0") === true);
		await plugin(join(at.dataDir, "plugins", "later"), "acme.later");
		await server.apply(context);
		await eventually(entries, (now) => now?.some(([pointer]) => pointer === "/plugins/deny/0") === false);
		assert.deepEqual(await entries(), [["/plugins/deny", "applied", "in force"]]);
	});
});

describe("the admin's sources and required names", () => {
	it("loads an admin's folder of repositories, every plugin of it required by its source", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "p4-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools");
		await policy(at.admin, { sources: [acme], required: ["acme.tools"] });
		const server = await started(t, at);
		const row = await rowOf(server, "acme.tools");
		assert.equal(row?.origin, "installed");
		assert.deepEqual(row?.switch, {
			kind: "required",
			why: { kind: "admin", origin: { kind: "file", path: join(at.admin, "pi.json") } },
		});
	});

	it("refuses the start for a required name nobody holds, and one only an owner's copy has", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { required: ["acme.tools"] });
		assert.deepEqual(await refusedStart(t, at), [
			`acme.tools (required by ${join(at.admin, "pi.json")}), which isn't installed`,
		]);
		await plugin(join(at.dataDir, "plugins", "tools"), "acme.tools");
		assert.deepEqual(
			await refusedStart(t, at),
			[`acme.tools (required by ${join(at.admin, "pi.json")}), which isn't installed`],
			"an owner's copy doesn't count",
		);
	});

	it("turns a required plugin's requirement on, by its name; denied, it refuses the start with the chain", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "p4-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools", ["acme.helper"]);
		await plugin(join(at.dataDir, "plugins", "helper"), "acme.helper");
		await writeFile(join(at.dataDir, "pi.json"), JSON.stringify({ plugins: { off: ["acme.helper"] } }));
		await policy(at.admin, { sources: [acme] });
		const server = await started(t, at);
		assert.deepEqual((await rowOf(server, "acme.helper"))?.switch, {
			kind: "required",
			why: { kind: "required_by", parent: "acme.tools", seed: "acme.tools" },
		});
		await server.close(context);
		await policy(at.admin, { sources: [acme], deny: ["acme.helper"] });
		const [problem] = await refusedStart(t, at);
		assert.match(problem!, /^acme\.tools \(from .*\) requires acme\.helper, which .*pi\.json denies$/);
	});
});
