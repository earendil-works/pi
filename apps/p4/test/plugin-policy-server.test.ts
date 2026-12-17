// The device policy over plugins on a running server (`src/server.ts`, `ServerRuntime.plugins.policy`): the policy the
// start compiled holds; the owner's roots load without a device policy, and nothing waits for a restart; an edit of the
// device policy the next start would refuse shows as `invalid`, with its file, until it is fixed. The owner's roots are
// discovered as the Pi names them: a link changed to another folder is followed at the next apply.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginsPolicy } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { testServer } from "@earendil-works/p4/v1/testing";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../src/config/places.ts";
import { inOneDirectory } from "../src/files.ts";
import { PLUGINS, WORKER } from "../src/install.ts";
import { NO_PLUGIN_POLICY, type PluginPolicy } from "../src/plugin-policy.ts";
import { BASE_REQUIRED } from "../src/required-plugins.ts";
import { startServer } from "../src/server.ts";
import { recording } from "./observer.ts";
import { onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";

describe("the device policy over plugins on a running server", () => {
	it("loads the owner's roots without a device policy, and says what the device policy's edits would change", async (t) => {
		const admin = await realpath(await mkdtemp(join(tmpdir(), "p4-admin-")));
		t.after(() => rm(admin, { recursive: true, force: true }));
		const server = await testServer(
			{ admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
			context,
		);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		// The base's value followed as an object follows it; no watchable shows it here, so the waits poll what came.
		const policy = recording<PluginsPolicy>();
		const attached = await runtime.plugins.policy(policy, context);
		t.after(() => attached?.detach());
		assert.deepEqual(attached?.value, { ownFolder: { on: true, origin: null }, change: { kind: "same" } });
		// A deny added: it applies at the next start, the file that set it named.
		await writeFile(join(admin, "pi.json"), '{ "plugins": { "deny": ["pi.ssh"] } }');
		const changed = await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "changed",
		);
		assert.deepEqual(changed, { kind: "changed", fields: ["deny"], origins: [join(admin, "pi.json")] });
		// A name both required and denied: the next start would refuse it.
		await writeFile(join(admin, "pi.json"), '{ "plugins": { "deny": ["pi.ssh"], "required": ["pi.ssh"] } }');
		const invalid = await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "invalid",
		);
		assert.equal(invalid?.kind === "invalid" && invalid.problems.every((text) => text.includes(admin)), true);
		// Astra, W1 review: a problem's place reached the page past the file's display. It is cut back as `pi-roam
		// config` shows it: an unknown key's name is no part of it.
		await writeFile(join(admin, "pi.json"), '{ "not-for-display": 1 }');
		const shown = `${join(admin, "pi.json")} /: unknown key`;
		await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "invalid" && change.problems.includes(shown),
		);
		assert.doesNotMatch(JSON.stringify(policy.values.at(-1)), /not-for-display/);
		const file = (await runtime.config.reports(context)).find(({ name }) => name === "pi.json");
		assert.equal(file?.problems[0]?.at, "/", "where `pi-roam config` says it too");
		// Opus, W1 review: a restart into a start that would refuse is refused, with the same problems.
		const check = await runtime.startCheck(context);
		assert.equal(check.kind === "policy" && check.problems.includes(shown), true, JSON.stringify(check));
		await writeFile(join(admin, "pi.json"), "{}");
		await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "same",
		);
	});
});

describe("the owner's plugin roots on a running server", () => {
	/** A server over `own` (one directory) with no built-in plugins and `policy`, closed after the case. */
	async function started(t: TestContext, own: string, policy: PluginPolicy) {
		const config = await openConfig(await configPlaces(own, NO_ADMIN), context);
		const server = await startServer(
			{
				dirs: inOneDirectory(own),
				config,
				home: own,
				policy,
				shipped: [{ path: PLUGINS, only: [] }],
				// None of the built-ins: none of them is required.
				omitted: new Set(BASE_REQUIRED.keys()),
				bases: { kind: "installed" },
				port: 0,
				version: "test",
				worker: WORKER,
				onStop: () => {},
				supervised: false,
				failedStarts: [],
				modelCatalogOrigin: null,
				onError: () => {},
			},
			context,
		);
		t.after(() => server.close(context));
		return server;
	}

	// Astra, W1 review: a plugin root the device policy leaves out was still checked, and refused the start.
	it("neither checks nor makes an owner's root the device policy leaves out", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "p4-no-roots-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		const root = join(own, "plugins");
		await mkdir(root);
		await chmod(root, 0o777);
		const origin = { kind: "file", path: "/etc/pi/pi.json" } as const;
		const server = await started(t, own, { ...NO_PLUGIN_POLICY, ownFolder: { on: false, origin } });
		assert.deepEqual(server.runtime.plugins.rows().all, []);
	});

	// Astra, W1 review: discovery was given the root's target at the start, while Apply checked the root by its name: a
	// root whose link was changed kept loading the old target.
	it("discovers an owner's root at its link's target now, at each apply", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "p4-owner-link-")));
		t.after(() => rm(own, { recursive: true, force: true }));
		for (const name of ["old", "new"]) {
			const dir = join(own, name, name);
			await mkdir(dir, { recursive: true });
			await writeFile(
				join(dir, "server.ts"),
				'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n',
			);
			await writeFile(
				join(dir, "plugin.json"),
				JSON.stringify({ name: `acme.${name}`, version: "1.0.0", title: name, description: name }),
			);
		}
		const root = join(own, "plugins");
		await symlink(join(own, "old"), root);
		const server = await started(t, own, NO_PLUGIN_POLICY);
		const listed = () => server.runtime.plugins.rows().all.map(({ plugin, origin }) => [plugin, origin]);
		assert.deepEqual(listed(), [["old", "yours"]]);
		await unlink(root);
		await symlink(join(own, "new"), root);
		await server.runtime.apply(context);
		assert.deepEqual(listed(), [["new", "yours"]], "the link's target now, an owner's folder");
	});
});
