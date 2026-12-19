// The SSH host's connector on the server (`MachineHosts`, target §7): connects and waits for the daemon's `hello`.
// It prepares the host as the server's connection (`SshAccess.prepareServed`), which a carry-over drops once stale.
// A host that can't be reached now makes it unavailable; the problem is kept for its Settings until a connection
// works, except one from a connection prepared before the host changed, which is dropped. The host is the whole remote
// machine from `/`: nothing of Pi's is on it to hide. Its HTTP requests go through `pi-env http` on the same
// connection (`connectionFetch`). The keeper closes what a connect opened.

import type { Context, FolderPath, Reference } from "@earendil-works/p4/v1";
import {
	connectionFetch,
	piEnvDaemons,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
	sshConnection,
} from "@earendil-works/p4/v1/server";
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
	const target = await access.prepareServed({ machine }, context);
	const { revision } = target;
	let opened: ReturnType<typeof connectTo> | undefined;
	let home: FolderPath;
	let uploads: string;
	let env: RemoteExecutionEnv;
	try {
		opened = connectTo(target, { sshConnection, piEnvDaemons });
		const info = await opened.connection.info(context.abortSignal);
		uploads = remoteUploadsDir(info);
		env = new RemoteExecutionEnv({ connection: opened.connection, id: filesOf(machine), cwd: ROOT });
		// The account's home as the host spells it (`$HOME` can name it through a link), once per connect.
		const placed = await placedFolder(env, info.home, context);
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
	const http = connectionFetch(connection);
	return {
		// No `process` yet: no server code starts a program on an SSH host (`MachineHost.process` says how to add it).
		host: { env, hidden: [], platform, home, uploads, terminals, fetch: http.fetch },
		close: () => {
			http.close();
			connection.close();
		},
	};
}
