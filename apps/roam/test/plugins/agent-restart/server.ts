// The agents' apply and restart end to end's plugin (`plugins/control/test/agent-e2e.test.ts`), in a launched Pi's
// user root beside the test model provider: the command `agent-restart.setup` makes a test model provider in Pi by
// server code, its script the one the test left in the data directory's `agent-restart-script.json` (its answers, in
// turn), and answers Pi's id, so the test's owner opens the coding app there and starts a session on its model.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { contribute, defineFacet, type KindName, type PluginName, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";

/** The test model provider's kind (`/v1/testing`'s `TEST_MODEL_PROVIDER`), by its name. */
const FAUX = "pi.test-model-provider.faux" as KindName;

export default defineFacet((host) => {
	contribute(host, plugin("roam-test-agent-restart").id("setup"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const things = self.get(Things, {});
		self.contribute(ServerCommands, {
			name: "agent-restart.setup",
			run: async (ctx) => {
				// The test's own file: its answers, as `callAnswer` and plain texts.
				const script = JSON.parse(
					await readFile(join(runtime.value.dataDir, "agent-restart-script.json"), "utf8"),
				) as string[];
				const pi = await things.pi({}, ctx);
				await things.make(
					{
						kind: FAUX,
						workspace: pi,
						name: "Faux",
						input: { script },
						// Its own plugin name: the name the server loads it by.
						by: { kind: "plugin", plugin: "roam-test-agent-restart" as PluginName },
					},
					ctx,
				);
				// Take the workers' first set before the test writes its edit. Otherwise the first worker starts
				// with the new plugin already loaded and its apply has nothing to reload.
				await runtime.value.workerScripts(ctx);
				return { pi };
			},
		});
	});
});
