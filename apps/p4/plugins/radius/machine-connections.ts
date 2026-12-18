// A session's worker's Radius machine connections (its `MachineEnvs` entry): one pi-env connection per machine, through
// the server's relay, for its environments, its programs and the requests sent from it (`pi-env http`,
// `connectionFetch`), kept while the target the server answers stays the same and replaced when it changes (a new
// server life, a ticket issued anew). The relay checks the worker's Work at each start, so a kept connection whose Work
// went fails its next start. Closing latches first: a lookup still waiting when the entry's object ends opens nothing.
// A request, like a program, looks up the target first: a new server life or ticket replaces the connection before it.

import type { Context, WorkspaceId } from "@earendil-works/p4/v1";
import type {
	Connection,
	ConnectionFetch,
	connectionFetch,
	ExecutionEnv,
	listTerminalProfiles,
	openProcess,
	RemoteExecutionEnv,
	RemoteInfo,
	TerminalProfiles,
} from "@earendil-works/p4/v1/worker";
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
	/** pi-env's `connectionFetch`, for the requests sent from the machine. */
	readonly connectionFetch: typeof connectionFetch;
	/** pi-env's `listTerminalProfiles`, for the machine's shells. */
	readonly listTerminalProfiles: typeof listTerminalProfiles;
};

/** A machine's connection on this worker, the target it was made for, and its fetch. */
type Kept = { readonly target: RadiusTarget; readonly connection: Connection; readonly http: ConnectionFetch };

/** The worker's Radius machine connections, one per machine, for the entry's object's life. */
export class MachineConnections {
	readonly #connecting: MachineConnecting;
	readonly #kept = new Map<RadiusMachineId, Kept>();
	#closed = false;

	constructor(connecting: MachineConnecting) {
		this.#connecting = connecting;
	}

	/**
	 * The environment at `location` on machine `machine`, held in `workspace`, on the machine's current connection, its
	 * string commands in terminal profile `profile` (`undefined`: the daemon's default shell).
	 */
	async env(
		machine: RadiusMachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		profile: string | undefined,
		context: Context,
	): Promise<ExecutionEnv> {
		const { connection } = await this.#connected(machine, workspace, context);
		const cwd = location.folder;
		return new this.#connecting.RemoteExecutionEnv({
			connection,
			id: filesOf(machine),
			cwd,
			...(profile === undefined ? {} : { profile }),
		});
	}

	/** A program started at `location` on machine `machine`, held in `workspace`, on the machine's current connection. */
	async process(
		machine: RadiusMachineId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess> {
		const { connection } = await this.#connected(machine, workspace, context);
		return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
	}

	/** An HTTP request sent from machine `machine`, held in `workspace`, over the machine's current connection. */
	async fetch(
		machine: RadiusMachineId,
		workspace: WorkspaceId,
		input: string | URL | Request,
		init: RequestInit | undefined,
		context: Context,
	): Promise<Response> {
		const { http } = await this.#connected(machine, workspace, context);
		return http.fetch(input, init);
	}

	/** What machine `machine`'s daemon, held in `workspace`, said in its `hello`, on its current connection. */
	async info(machine: RadiusMachineId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo> {
		const { connection } = await this.#connected(machine, workspace, context);
		return connection.info(context.abortSignal);
	}

	/** The shells of machine `machine`, held in `workspace`, as its daemon knows them now. */
	async shells(machine: RadiusMachineId, workspace: WorkspaceId, context: Context): Promise<TerminalProfiles> {
		const { connection } = await this.#connected(machine, workspace, context);
		return this.#connecting.listTerminalProfiles(connection, { signal: context.abortSignal });
	}

	/** Every connection closed, latched first: an environment on one fails from then on, and none is made after. */
	close(): void {
		this.#closed = true;
		for (const kept of this.#kept.values()) closeKept(kept);
		this.#kept.clear();
	}

	/** Machine `machine`'s connection for the target the server answers now. */
	async #connected(machine: RadiusMachineId, workspace: WorkspaceId, context: Context): Promise<Kept> {
		const target = await this.#connecting.lookup(machine, workspace, context);
		// Closed while the lookup waited: a connection made now would outlive its owner.
		if (this.#closed) throw new Error("radius: the worker's Radius machine connections closed");
		return this.#connectionFor(machine, target);
	}

	/** Machine `machine`'s kept connection while made for `target`, else a new one replacing it. */
	#connectionFor(machine: RadiusMachineId, target: RadiusTarget): Kept {
		const kept = this.#kept.get(machine);
		if (kept !== undefined && kept.target.socket === target.socket && kept.target.ticket === target.ticket)
			return kept;
		if (kept !== undefined) closeKept(kept);
		const connection = new this.#connecting.Connection({
			transport: (token, events) => relayed(target, token, events),
		});
		const next = { target, connection, http: this.#connecting.connectionFetch(connection) };
		this.#kept.set(machine, next);
		return next;
	}
}

/** Closes a kept connection, its fetch's program first. */
function closeKept({ connection, http }: Kept): void {
	http.close();
	connection.close();
}
