// A session's worker's SSH connections (its `MachineEnvs` entry, `worker.ts`): one pi-env connection per host, made by
// the worker itself for the target the server answers (`SshTargets`), for the host's environments and the programs
// started there (pi-env's `openProcess`, killed with the connection), kept while that target stays the same and
// replaced when it changed (a new address, route, master, or revision: a change of the host's trust or sign-in), the old one
// closed. Closing latches first: a lookup still waiting when the entry's object ends opens nothing afterwards.

import type { Context, WorkspaceId } from "@earendil-works/p4/v1";
import type { Connection, ExecutionEnv, openProcess, RemoteExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "@earendil-works/p4/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/p4/v1/worker/harness";
import type { SshHostId } from "./contract.ts";
import type { SshTarget } from "./own.ts";
import { connectTo, filesOf, type SshConnecting } from "./ssh-connection.ts";

/**
 * How a host's target is found (the server's `SshTargets`), and what connections, environments and programs are made
 * with.
 */
export type HostConnecting = SshConnecting & {
	readonly lookup: (machine: SshHostId, workspace: WorkspaceId, context: Context) => Promise<SshTarget>;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
};

/** A host's connection on this worker, and the target it was made for. */
type Kept = { readonly target: SshTarget; readonly connection: Connection };

/** The worker's SSH connections, one per host, for the entry's object's life. */
export class HostConnections {
	readonly #connecting: HostConnecting;
	readonly #kept = new Map<SshHostId, Kept>();
	#closed = false;

	constructor(connecting: HostConnecting) {
		this.#connecting = connecting;
	}

	/** The environment at `location` on SSH host `machine`, held in `workspace`, on the host's current connection. */
	async env(
		machine: SshHostId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		context: Context,
	): Promise<ExecutionEnv> {
		const connection = await this.#connected(machine, workspace, context);
		return new this.#connecting.RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: location.folder });
	}

	/** A program started at `location` on SSH host `machine`, held in `workspace`, on the host's current connection. */
	async process(
		machine: SshHostId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess> {
		const connection = await this.#connected(machine, workspace, context);
		return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
	}

	/** Every connection closed, latched first: an environment on one fails from then on, and none is made after. */
	close(): void {
		this.#closed = true;
		for (const { connection } of this.#kept.values()) connection.close();
		this.#kept.clear();
	}

	/** Host `machine`'s connection for the target the server answers now. */
	async #connected(machine: SshHostId, workspace: WorkspaceId, context: Context): Promise<Connection> {
		const target = await this.#connecting.lookup(machine, workspace, context);
		// Closed while the lookup waited: a connection made now would outlive its owner.
		if (this.#closed) throw new Error("ssh: the worker's SSH connections closed");
		return this.#connectionFor(machine, target);
	}

	/** Host `machine`'s kept connection while made for `target`, else a new one replacing it. */
	#connectionFor(machine: SshHostId, target: SshTarget): Connection {
		const kept = this.#kept.get(machine);
		if (kept !== undefined && sameTarget(kept.target, target)) return kept.connection;
		kept?.connection.close();
		const { connection } = connectTo(target, this.#connecting);
		this.#kept.set(machine, { target, connection });
		return connection;
	}
}

/** Whether two targets are the same, field by field. */
function sameTarget(a: SshTarget, b: SshTarget): boolean {
	return (
		a.host === b.host &&
		a.user === b.user &&
		a.port === b.port &&
		a.identityFile === b.identityFile &&
		a.identityAgent === b.identityAgent &&
		a.configFile === b.configFile &&
		a.controlPath === b.controlPath &&
		a.knownHostsFile === b.knownHostsFile &&
		a.hostKeyAlias === b.hostKeyAlias &&
		a.revision === b.revision
	);
}
