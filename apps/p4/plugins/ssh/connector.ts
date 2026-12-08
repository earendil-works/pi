// The SSH host's connector on the server (`MachineHosts`, target §7): the keeper calls it for an SSH host's first reach
// and after each drop. It prepares the host (`SshAccess`: trusted keys, its key in Pi's agent), connects over SSH and
// waits for the daemon's `hello`, so a host that can't be reached now (offline, a key not authorized, no daemon for its
// system) makes it unavailable (`machineStatus`). The host is the whole remote machine from `/`, its platform the
// system pi-env detected; nothing of Pi's is on it to hide. The keeper closes what a connect opened.

import type { Context, FolderPath, Reference } from "@earendil-works/p4/v1";
import {
	type MachineConnection,
	type MachineConnector,
	piEnvDaemons,
	RemoteExecutionEnv,
	sshConnection,
} from "@earendil-works/p4/v1/server";
import type { SshAccess } from "./access.ts";
import { SshHost, type SshHostId } from "./contract.ts";
import { connectTo, filesOf } from "./ssh-connection.ts";

/** The SSH host kind's connector, preparing hosts through `access`. */
export function sshConnector(access: Reference<typeof SshAccess>): MachineConnector {
	return {
		kind: SshHost.name,
		// The keeper calls a kind's connector only for things of its kind.
		connect: (machine, context) => connectHost(access, machine as SshHostId, context),
	};
}

/** Where an SSH host's host starts: the whole machine (Files places every path itself). */
const ROOT = "/";

/** SSH host `machine`'s connection: its host, ready to use, and its end. */
async function connectHost(
	access: Reference<typeof SshAccess>,
	machine: SshHostId,
	context: Context,
): Promise<MachineConnection> {
	const target = await access.prepare({ machine }, context);
	const { connection, remote } = connectTo(target, { sshConnection, piEnvDaemons });
	let home: FolderPath;
	try {
		home = (await connection.info(context.abortSignal)).home as FolderPath;
	} catch (error) {
		connection.close();
		throw error;
	}
	const env = new RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: ROOT });
	// The connection started, so pi-env detected the host's system.
	const platform = remote()?.platform === "windows" ? "windows" : "posix";
	return { host: { env, hidden: [], platform, home }, close: () => connection.close() };
}
