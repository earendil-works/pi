// A session's worker's SSH connections (its `MachineEnvs` entry): one pi-env connection per host, for its environments,
// its programs and the requests sent from it (`pi-env http`, `connectionFetch`). It is kept while the server's target
// for the host stays the same, and replaced (the old one closed) when it changed. Closing latches first: a lookup still
// waiting when the entry's object ends opens nothing afterwards. A request, like a program, looks up the target first:
// a trust or key change replaces the connection before it.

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
	/** pi-env's `connectionFetch`, for the requests sent from the machine. */
	readonly connectionFetch: typeof connectionFetch;
	/** pi-env's `listTerminalProfiles`, for the machine's shells. */
	readonly listTerminalProfiles: typeof listTerminalProfiles;
};

/** A host's connection on this worker, the target it was made for, and its fetch. */
type Kept = { readonly target: SshTarget; readonly connection: Connection; readonly http: ConnectionFetch };

/** The worker's SSH connections, one per host, for the entry's object's life. */
export class HostConnections {
	readonly #connecting: HostConnecting;
	readonly #kept = new Map<SshHostId, Kept>();
	#closed = false;

	constructor(connecting: HostConnecting) {
		this.#connecting = connecting;
	}

	/**
	 * The environment at `location` on SSH host `machine`, held in `workspace`, on the host's current connection, its
	 * string commands in terminal profile `profile` (`undefined`: the daemon's default shell).
	 */
	async env(
		machine: SshHostId,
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

	/** A program started at `location` on SSH host `machine`, held in `workspace`, on the host's current connection. */
	async process(
		machine: SshHostId,
		workspace: WorkspaceId,
		location: HarnessLocation,
		options: MachineProcessOptions,
		context: Context,
	): Promise<MachineProcess> {
		const { connection } = await this.#connected(machine, workspace, context);
		return this.#connecting.openProcess(connection, { ...options, cwd: location.folder });
	}

	/** An HTTP request sent from SSH host `machine`, held in `workspace`, over the host's current connection. */
	async fetch(
		machine: SshHostId,
		workspace: WorkspaceId,
		input: string | URL | Request,
		init: RequestInit | undefined,
		context: Context,
	): Promise<Response> {
		const { http } = await this.#connected(machine, workspace, context);
		return http.fetch(input, init);
	}

	/** What SSH host `machine`'s daemon, held in `workspace`, said in its `hello`, on its current connection. */
	async info(machine: SshHostId, workspace: WorkspaceId, context: Context): Promise<RemoteInfo> {
		const { connection } = await this.#connected(machine, workspace, context);
		return connection.info(context.abortSignal);
	}

	/** The shells of SSH host `machine`, held in `workspace`, as its daemon knows them now. */
	async shells(machine: SshHostId, workspace: WorkspaceId, context: Context): Promise<TerminalProfiles> {
		const { connection } = await this.#connected(machine, workspace, context);
		return this.#connecting.listTerminalProfiles(connection, { signal: context.abortSignal });
	}

	/** Every connection closed, latched first: an environment on one fails from then on, and none is made after. */
	close(): void {
		this.#closed = true;
		for (const kept of this.#kept.values()) closeKept(kept);
		this.#kept.clear();
	}

	/** Host `machine`'s connection for the target the server answers now. */
	async #connected(machine: SshHostId, workspace: WorkspaceId, context: Context): Promise<Kept> {
		const target = await this.#connecting.lookup(machine, workspace, context);
		// Closed while the lookup waited: a connection made now would outlive its owner.
		if (this.#closed) throw new Error("ssh: the worker's SSH connections closed");
		return this.#connectionFor(machine, target);
	}

	/** Host `machine`'s kept connection while made for `target`, else a new one replacing it. */
	#connectionFor(machine: SshHostId, target: SshTarget): Kept {
		const kept = this.#kept.get(machine);
		if (kept !== undefined && sameTarget(kept.target, target)) return kept;
		if (kept !== undefined) closeKept(kept);
		const { connection } = connectTo(target, this.#connecting);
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
