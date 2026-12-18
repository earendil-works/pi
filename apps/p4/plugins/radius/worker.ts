// The Radius plugin on a session's worker: the Radius machine kind with its `MachineEnvs` entry, and Radius's models.
// The worker never holds the Radius bearer: each environment, program and request asks the server for the machine's
// target (`RadiusTargets`) and runs through the server's relay; each model request's auth comes from the server
// (`authorize`). pi-ai's Radius provider loads at the first request.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import {
	Connection,
	chord,
	connectionFetch,
	listTerminalProfiles,
	loadProvider,
	openProcess,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/p4/v1/worker";
import { MachineEnvs } from "@earendil-works/p4/v1/worker/environments";
import { thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/p4/v1/worker/providers";
import { RadiusMachine, type RadiusMachineId, RadiusModels } from "./contract.ts";
import { MachineConnections } from "./machine-connections.ts";
import { RADIUS_PROVIDER, RadiusTargets } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	thingHarness(self, RadiusMachine);
	thingHarness(self, RadiusModels);
	// pi-ai has a Radius provider: the plugin is built on it.
	self.contribute(ModelProviderCode, [
		{ kind: RadiusModels.name, load: async () => (await loadProvider(RADIUS_PROVIDER))! },
	]);
	contribute(host, radiusPlugin.id("envs"), (part) => {
		const connections = part.open(
			async () =>
				new MachineConnections({
					lookup: (machine, workspace, context) =>
						chord(async (ctx) => (await ctx.get(RadiusTargets, { workspace, machine })).target(ctx), context),
					Connection,
					RemoteExecutionEnv,
					openProcess,
					connectionFetch,
					listTerminalProfiles,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: RadiusMachine.name,
				// The machine part asks a kind's entry only for machines of its kind.
				env: (machine, workspace, location, profile, context) =>
					connections.value.env(machine as RadiusMachineId, workspace, location, profile, context),
				process: (machine, workspace, location, options, context) =>
					connections.value.process(machine as RadiusMachineId, workspace, location, options, context),
				fetch: (machine, workspace, input, init, context) =>
					connections.value.fetch(machine as RadiusMachineId, workspace, input, init, context),
				shells: (machine, workspace, context) =>
					connections.value.shells(machine as RadiusMachineId, workspace, context),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(await connections.value.info(machine as RadiusMachineId, workspace, context)),
			},
		]);
	});
});
