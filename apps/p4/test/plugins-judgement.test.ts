// The plugins' judgement on a real server (`src/observed-plugins.ts`, `src/server.ts`): a first judgement that fails
// fails the start with what failed; an apply whose discovery could not be judged stops before any host reloads (its
// code would be recorded under names read from other files), Chord keeps it changed, and the next apply judges and
// ships it, the applied record then naming what it serves. Each case its own server: each changes the plugins' state.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids, testServer } from "@earendil-works/p4/v1/testing";
import { PluginSelection } from "../src/plugin-selection.ts";
import { onlyBuiltIns } from "./support.ts";

describe("the plugins' judgement on a server", () => {
	it("fails the start when the first judgement fails, saying the plugins could not be read and why", async (t) => {
		t.mock.method(PluginSelection.prototype, "judge", async () => {
			throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
		});
		await assert.rejects(
			testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context),
			/p4: the plugins could not be read: EMFILE: too many open files/,
		);
	});

	it("stops an apply whose discovery could not be judged before it reloads; the next apply ships it under its read name", async (t) => {
		const server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		try {
			const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
			const dir = join(server.userRoot, "example");
			await mkdir(dir);
			const save = async (name: string) => {
				await writeFile(
					join(dir, "plugin.json"),
					JSON.stringify({ name, title: "X", description: "X", version: "1.0.0" }),
				);
				await writeFile(
					join(dir, "server.ts"),
					`import { defineFacet, plugin } from "@earendil-works/p4/v1";\nexport default defineFacet(() => { plugin("${name}"); });\n`,
				);
			};
			const applied = () =>
				view
					.rows()
					.applied()
					.kinds.server?.find(({ plugin }) => plugin === "example")?.name;
			await save("acme.x");
			await server.apply(context);
			assert.equal(applied(), "acme.x");
			await save("acme.y");
			t.mock.method(
				PluginSelection.prototype,
				"judge",
				async () => {
					throw new Error("EMFILE");
				},
				{ times: 1 },
			);
			const stopped = await server.apply(context);
			assert.match(
				stopped.record.stopped?.lines.join("\n") ?? "",
				/p4: the plugins could not be read: EMFILE/,
				"the rollout stopped before any host reloaded",
			);
			assert.ok(
				server.errors.some(({ kind }) => kind === "plugin_manifests"),
				"the failed read reported",
			);
			assert.equal(applied(), "acme.x", "nothing recorded under another name");
			const retry = await server.apply(context);
			assert.equal(retry.record.stopped, null);
			assert.equal(view.rows().byName(ids.plugin("acme.y"))?.plugin, "example");
			assert.equal(applied(), "acme.y", "the applied record names what the delivered code serves");
		} finally {
			await server.close(context);
		}
	});
});
