// An SSH host's pi-env connection, on the server and on a session's worker alike: pi-env's `sshConnection` over what
// the server prepared (`SshTarget`), deploying the daemon of the system it detects on the host, as p4 finds it
// (`piEnvDaemons().for`). Both facets import it, so it imports neither API's values, only types (which load nothing):
// each passes its own `sshConnection` and `piEnvDaemons`.

import type { PiEnvDaemons, RemotePlatform, SshConnectOptions, sshConnection } from "@earendil-works/p4/v1/worker";
import type { SshHostId } from "./contract.ts";
import type { SshTarget } from "./own.ts";

/** What the connection is made with: the facet's own pi-env `sshConnection` and `piEnvDaemons`. */
export type SshConnecting = {
	readonly sshConnection: typeof sshConnection;
	readonly piEnvDaemons: () => PiEnvDaemons;
};

/** A new connection to the host `target` describes; it starts at its first request. */
export function connectTo(target: SshTarget, connecting: SshConnecting): ReturnType<typeof sshConnection> {
	// The revision tells connections apart; ssh doesn't take it.
	const { revision: _revision, ...address } = target;
	const options: SshConnectOptions = { ...address, binary: (remote) => daemonOf(remote, connecting.piEnvDaemons()) };
	return connecting.sshConnection(options);
}

/** The file namespace of SSH host `machine`'s environments (`FileSystem.id`): the same on the server and workers. */
export function filesOf(machine: SshHostId): string {
	return `pi.ssh:${machine}`;
}

/** The daemon for `remote` among `daemons`; none fails the connection's start, saying which system lacks one. */
function daemonOf(remote: RemotePlatform, daemons: PiEnvDaemons): string {
	const daemon = daemons.for(remote);
	if (daemon === undefined) throw new Error(`ssh: no pi-env daemon for ${remote.platform}-${remote.arch} here`);
	return daemon;
}
