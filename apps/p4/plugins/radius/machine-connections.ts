// A session's worker's Radius machine connections (its `MachineEnvs` entry, `worker.ts`): one pi-env connection per
// machine, its byte stream a connection through the server's relay (`relayed.ts`) for the target the server answers
// (`RadiusTargets`: the relay's socket and the worker's ticket), for the machine's environments and the programs started
// there (pi-env's `openProcess`, killed with the connection), kept while that target stays the same and replaced
// when it changed (a new server life, a ticket issued anew), the old one closed. The relay checks the worker's Work at
// each start, so a kept connection whose Work went fails its next start. Closing latches first: a lookup still waiting
// when the entry's object ends opens nothing afterwards.

import type { Context, WorkspaceId } from "@earendil-works/p4/v1";
import type { Connection, ExecutionEnv, openProcess, RemoteExecutionEnv } from "@earendil-works/p4/v1/worker";
import type { MachineProcess, MachineProcessOptions } from "@earendil-works/p4/v1/worker/environments";
import type { HarnessLocation } from "@earendil-works/p4/v1/worker/harness";
import type { RadiusMachineId } from "./contract.ts";
import { filesOf, type RadiusTarget } from "./own.ts";
import { relayed } from "./relayed.ts";

/**
 * How a machine's target is found (the server's `RadiusTargets`), and what connections, environments and programs are
 * made with.
 */
export type MachineConnecting = {
	readonly lookup: (machine: RadiusMachineId, workspace: WorkspaceId, context: Context) => Promise<RadiusTarget>;
	readonly Connection: typeof Connection;
	readonly RemoteExecutionEnv: typeof RemoteExecutionEnv;
	readonly openProcess: typeof openProcess;
};

/** A machine's connection on this worker, and the target it was made for. */
type Kept = { readonly target: RadiusTarget; readonly connection: Connection };

/** The worker's Radius machine connections, one per machine, for the entry's object's life. */
export class MachineConnections {
	readonly #connecting: MachineConnecting;
	readonly #kept = new Map<RadiusMachineId, Kept>();
	#closed = false;

	constructor(connecting: MachineConnecting) {
		this.#connecting = connecting;
	}

	/** The environment at `location` on machine `machine`, held in `workspace`, on the machine's current connection. */
	async env(
		machine: RadiusMachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		context: Context,
	): Promise<ExecutionEnv> {
		const connection = await this.#connected(machine, workspace, context);
		return new this.#connecting.RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: location.folder });
	}

	/** A program started at `location` on machine `machine`, held in `workspace`, on the machine's current connection. */
	async process(
		machine: RadiusMachineId,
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

	/** Machine `machine`'s connection for the target the server answers now. */
	async #connected(machine: RadiusMachineId, workspace: WorkspaceId, context: Context): Promise<Connection> {
		const target = await this.#connecting.lookup(machine, workspace, context);
		// Closed while the lookup waited: a connection made now would outlive its owner.
		if (this.#closed) throw new Error("radius: the worker's Radius machine connections closed");
		return this.#connectionFor(machine, target);
	}

	/** Machine `machine`'s kept connection while made for `target`, else a new one replacing it. */
	#connectionFor(machine: RadiusMachineId, target: RadiusTarget): Connection {
		const kept = this.#kept.get(machine);
		if (kept !== undefined && kept.target.socket === target.socket && kept.target.ticket === target.ticket)
			return kept.connection;
		kept?.connection.close();
		const connection = new this.#connecting.Connection({
			transport: (token, events) => relayed(target, token, events),
		});
		this.#kept.set(machine, { target, connection });
		return connection;
	}
}
