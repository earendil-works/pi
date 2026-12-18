// The ssh plugin on a session's worker: the SSH host kind and its `MachineEnvs` entry, for the agent's tools on a host.
// Each environment, program and request asks the server for the host's target first (`SshTargets`, admitted while the
// session's agent has Work there; the server prepares the host's trusted keys and its key in Pi's agent), then runs on
// the worker's own connection to the host, which the entry's object owns and closes at its end.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import {
	chord,
	connectionFetch,
	listTerminalProfiles,
	openProcess,
	piEnvDaemons,
	RemoteExecutionEnv,
	remoteUploadsDir,
	sshConnection,
} from "@earendil-works/p4/v1/worker";
import { MachineEnvs } from "@earendil-works/p4/v1/worker/environments";
import { thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { SshHost, type SshHostId } from "./contract.ts";
import { HostConnections } from "./host-connections.ts";
import { SshTargets } from "./own.ts";
import { sshPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	thingHarness(self, SshHost);
	contribute(host, sshPlugin.id("envs"), (part) => {
		const connections = part.open(
			async () =>
				new HostConnections({
					lookup: (machine, workspace, context) =>
						chord(async (ctx) => (await ctx.get(SshTargets, { workspace, machine })).target(ctx), context),
					sshConnection,
					piEnvDaemons,
					RemoteExecutionEnv,
					openProcess,
					connectionFetch,
					listTerminalProfiles,
				}),
			(opened) => opened.close(),
		);
		part.contribute(MachineEnvs, [
			{
				kind: SshHost.name,
				// The machine part asks a kind's entry only for machines of its kind.
				env: (machine, workspace, location, profile, context) =>
					connections.value.env(machine as SshHostId, workspace, location, profile, context),
				process: (machine, workspace, location, options, context) =>
					connections.value.process(machine as SshHostId, workspace, location, options, context),
				fetch: (machine, workspace, input, init, context) =>
					connections.value.fetch(machine as SshHostId, workspace, input, init, context),
				shells: (machine, workspace, context) => connections.value.shells(machine as SshHostId, workspace, context),
				uploads: async (machine, workspace, context) =>
					remoteUploadsDir(await connections.value.info(machine as SshHostId, workspace, context)),
			},
		]);
	});
});
