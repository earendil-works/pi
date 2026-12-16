// The device policy over plugins on a running server (`src/server.ts`, `ServerRuntime.plugins.policy`): the policy the
// start compiled holds; the owner's roots load without a device policy, and nothing waits for a restart; an edit of the
// device policy the next start would refuse shows as `invalid`, with its file, until it is fixed.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginsPolicy } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { testServer } from "@earendil-works/p4/v1/testing";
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
		// The device policy refuses a plugins section until its deny and required are enforced: the next start would refuse.
		await writeFile(join(admin, "pi.json"), '{ "plugins": { "deny": ["pi.ssh"] } }');
		const invalid = await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "invalid",
		);
		assert.equal(invalid?.kind === "invalid" && invalid.problems.every((text) => text.includes(admin)), true);
		// Astra, W1 review: a problem's place reached the page past the file's display. It is cut back as `p4 config`
		// shows it: an unknown key's name is no part of it.
		await writeFile(join(admin, "pi.json"), '{ "not-for-display": 1 }');
		const shown = `${join(admin, "pi.json")} /: unknown key`;
		await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "invalid" && change.problems.includes(shown),
		);
		assert.doesNotMatch(JSON.stringify(policy.values.at(-1)), /not-for-display/);
		const file = (await runtime.config.reports(context)).find(({ name }) => name === "pi.json");
		assert.equal(file?.problems[0]?.at, "/", "where `p4 config` says it too");
		await writeFile(join(admin, "pi.json"), "{}");
		await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "same",
		);
	});
});
