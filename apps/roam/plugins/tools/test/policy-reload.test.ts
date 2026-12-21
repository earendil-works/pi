// Coding tools locked from the Pi's own `pi.json` across reloads of the tools plugin while a session's agent works
// (a copy of the plugin edited and applied, `kindE2E`, with a faux model): the agent is offered no bash before, after its
// worker facet is reloaded (a real edit, the harness given the new facet) and after its server facet is reloaded (the
// kind registered anew: gated, then in force again), and nothing is reported.
// roam-test: heavy (applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness } from "@earendil-works/pi-roam/v1/testing";
import { harnessBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { lockedAnewOn, lockedOn, lockRegistration } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { CodingToolsKind } from "../contract.ts";

/**
 * The guard of a case whose work is builds: two reloads build and apply the tools plugin (about a minute each under
 * the gates' load, as backup's reload case measures). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

describe("coding tools locked from the files, across reloads of the tools plugin", () => {
	it("offer the agent no bash after its worker facet and its server facet are reloaded", BUILDS, async () => {
		const e = await kindE2E(["tools"], context, [TEST_MODEL_PROVIDER], {
			leaveOut: harnessBuiltIns(),
			bases: "installed",
		});
		const { t } = e;
		const h = await testHarness(t, { plugins: [join(e.root, "tools")] }, context);
		try {
			/** The direct coding tools the agent is offered now, sorted. */
			const offered = async () => {
				const harness = await h.harness(context);
				const agent = await (await harness.durable.root(context)).agent(context);
				return agent.tools
					.map(({ name }) => name)
					.filter((name) => ["read", "write", "edit", "bash"].includes(name))
					.sort()
					.join();
			};
			const kinds = { [CodingToolsKind.name]: { value: { disabled: ["bash"] }, lock: true } };
			await writeFile(join(t.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(t.host, CodingToolsKind.name, "in force");
			await eventually(offered, (tools) => tools === "edit,read,write");
			await e.reload("tools", "worker.ts");
			await h.reload(context);
			await eventually(offered, (tools) => tools === "edit,read,write");
			const before = await lockRegistration(t.host, CodingToolsKind.name);
			await e.reload("tools");
			await lockedAnewOn(t.host, CodingToolsKind.name, before, "in force again for the new registration");
			await eventually(offered, (tools) => tools === "edit,read,write");
			assert.deepEqual(t.errors, []);
		} finally {
			try {
				await h.close(context);
			} finally {
				await e.close();
			}
		}
	});
});
