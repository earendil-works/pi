// The SSH host's connector on the server (`MachineHosts`, target §7): the keeper calls it for an SSH host's first reach
// and after each drop. It prepares the host (`SshAccess`: trusted keys, its key in Pi's agent or its master
// connection), connects over SSH and waits for the daemon's `hello`, so a host that can't be reached now (offline, a
// sign-in refused, no daemon for its system) makes it unavailable (`machineStatus`); what went wrong is kept as the
// host's last problem for its Settings (one from a connection prepared before the host changed is dropped), and
// cleared by the next connection that works. The host is the whole remote
// machine from `/`, its platform the system pi-env detected, its kept terminals through the same connection; nothing
// of Pi's is on it to hide. The keeper closes what a connect opened.

import type { Context, FolderPath, Reference } from "@earendil-works/p4/v1";
import { piEnvDaemons, placedFolder, RemoteExecutionEnv, sshConnection } from "@earendil-works/p4/v1/server";
import {
	keptTerminals,
	type MachineConnection,
	type MachineConnector,
} from "@earendil-works/p4/v1/server/environments";
import type { SshAccess } from "./access.ts";
import { SshHost, type SshHostId } from "./contract.ts";
import { problemOf } from "./problems.ts";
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
	// A preparation that fails records its problem itself; what follows reports at the revision it was prepared for, so
	// a host changed since keeps the newer connection's word.
	const target = await access.prepare({ machine }, context);
	const { revision } = target;
	let opened: ReturnType<typeof connectTo> | undefined;
	let home: FolderPath;
	let env: RemoteExecutionEnv;
	try {
		opened = connectTo(target, { sshConnection, piEnvDaemons });
		const said = (await opened.connection.info(context.abortSignal)).home;
		env = new RemoteExecutionEnv({ connection: opened.connection, id: filesOf(machine), cwd: ROOT });
		// The account's home as the host spells it (`$HOME` can name it through a link), once per connect.
		const placed = await placedFolder(env, said, context);
		if (!placed.ok) throw placed.error;
		home = placed.value;
	} catch (error) {
		opened?.connection.close();
		await access.report({ machine, revision, problem: problemOf(error) }, context);
		throw error;
	}
	await access.report({ machine, revision, problem: null }, context);
	const { connection, remote } = opened;
	// The connection started, so pi-env detected the host's system.
	const platform = remote()?.platform === "windows" ? "windows" : "posix";
	const terminals = keptTerminals(connection);
	return { host: { env, hidden: [], platform, home, terminals }, close: () => connection.close() };
}
