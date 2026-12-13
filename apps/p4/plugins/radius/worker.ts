// The Radius plugin on a session's worker: the Radius machine kind's registration and its `MachineEnvs` entry, so the
// agent's tools and the programs started for it run on a Radius machine the session works on (each environment and
// program asks the server for the machine's target first, `RadiusTargets`, admitted while the session's agent has Work
// there, then runs on the worker's own connection through the server's relay, `machine-connections.ts`, which the
// entry's object owns and closes at its end: the worker never holds the Radius bearer).

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Connection, chord, openProcess, RemoteExecutionEnv } from "@earendil-works/p4/v1/worker";
import { MachineEnvs } from "@earendil-works/p4/v1/worker/environments";
import { thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { RadiusMachine, type RadiusMachineId } from "./contract.ts";
import { MachineConnections } from "./machine-connections.ts";
import { RadiusTargets } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	thingHarness(self, RadiusMachine);
	contribute(host, radiusPlugin.id("envs"), (part) => {
		const connections = part.open(
			async () =>
				new MachineConnections({
					lookup: (machine, workspace, context) =>
						chord(async (ctx) => (await ctx.get(RadiusTargets, { workspace, machine })).target(ctx), context),
					Connection,
					RemoteExecutionEnv,
					openProcess,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: RadiusMachine.name,
				// The machine part asks a kind's entry only for machines of its kind.
				env: (machine, workspace, location, context) =>
					connections.value.env(machine as RadiusMachineId, workspace, location, context),
				process: (machine, workspace, location, options, context) =>
					connections.value.process(machine as RadiusMachineId, workspace, location, options, context),
			},
		]);
	});
});
