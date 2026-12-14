// One stdio server of an `mcp.json` file running at one location (`FileServerRun`), on a session's worker: its
// attempts, one after another from `start` until `stop`. An attempt asks the harness for the environment at the
// location just before (`OpenHarness.env`: none while the machine doesn't let the agents work there), in the server's
// `cwd` when it has one (relative to the location's folder, `~` that machine's home), and starts the program there
// through the machine part's starter (`MachineProcesses`, which refuses it once the machine no longer lets the agents
// work there), never around it; then speaks MCP over the program's pipes (`PipeTransport`), lists its tools and lists
// them again at each change it announces (`mcp-session.ts`). A program that ends, a lost connection to its machine
// (its end rejects), a failed check or a failed start ends the attempt; the next one starts after a pause (1 s,
// doubling to 60 s; from 1 s again after a minute connected), its tools kept meanwhile. An attempt that ends closes its
// client, which closes the program's input, lets it end for 2 s, then kills it with its process group, and waits for a
// start still under way, so no program outlives its attempt; `stop` waits for the last attempt's end. The status says
// what the person sees (connecting, connected, failed with the problem in plain words and the end of the program's
// error output); the tools and the status are told to the run's owner (`FileServerEvents`), the tools also when its
// first attempt fails: it is `starting` no longer, its tools are not coming. Calls go to the program while it is
// connected; one during a connect waits for its end.

import {
	awaitWithContext,
	type Context,
	type FolderPath,
	invalid,
	type Problem,
	withCancel,
} from "@earendil-works/p4/v1";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	type ExecutionEnv,
	McpClient,
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpSessionExpiredError,
	McpTimeoutError,
	PipeTransport,
	STATELESS_PROTOCOL_VERSION,
} from "@earendil-works/p4/v1/worker";
import type { MachineProcessStarter } from "@earendil-works/p4/v1/worker/environments";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import type { McpStatus } from "./contract.ts";
import type { FileServer } from "./file-config.ts";
import { FIRST_PAUSE_MS, followTools, type Listing, owned, pauseAfter } from "./mcp-session.ts";
import { messages } from "./messages.ts";
import { firstConnect, statusProblem } from "./own.ts";
import { closedProblem, type McpErrors, problemOf } from "./problems.ts";

/** Where a run gets what it needs at each attempt, read then: the open harness and the machine part's starter. */
export type FileServerSources = {
	readonly harness: () => OpenHarness | undefined;
	readonly starter: () => MachineProcessStarter;
};

/** What a run tells its owner: its tools changed (a listing, none any more, or none coming), its status changed. */
export type FileServerEvents = { readonly tools: () => void; readonly status: () => void };

/** The status before the first connect. */
const FIRST_CONNECT: McpStatus = { kind: "connecting", problem: null };

/** The status while connected. */
const CONNECTED: McpStatus = { kind: "connected" };

/** One file server's attempts at one location: see the file's head. */
export class FileServerRun {
	/** The server as its file gives it: another one is another run. */
	readonly server: FileServer;
	readonly #location: Location;
	readonly #sources: FileServerSources;
	readonly #events: FileServerEvents;
	#status: McpStatus = FIRST_CONNECT;
	/** The last listing: kept while it reconnects, so the tools don't come and go with a crash. */
	#listing: Listing | undefined;
	/** The client while connected (its first listing in): calls go to it. */
	#live: McpClient | undefined;
	/** Waiters for the next status. */
	readonly #waiters = new Set<() => void>();
	/** Settles once the first attempt connected or failed (or the run stopped). */
	readonly #firstSettled = Promise.withResolvers<void>();
	/** The loop while it runs: its end, and how to end it. */
	#running: { readonly cancel: (reason: unknown) => void; readonly done: Promise<void> } | undefined;
	/** Set by `stop`: a call waiting out a connect is refused. */
	#stopped = false;

	constructor(server: FileServer, location: Location, sources: FileServerSources, events: FileServerEvents) {
		this.server = server;
		this.#location = location;
		this.#sources = sources;
		this.#events = events;
	}

	/** The status now. */
	get status(): McpStatus {
		return this.#status;
	}

	/** The last listing (`undefined`: none yet). */
	get listing(): Listing | undefined {
		return this.#listing;
	}

	/** Whether its tools are still coming: no listing yet, on its first connect. */
	get starting(): boolean {
		return this.#listing === undefined && firstConnect(this.#status);
	}

	/** Starts the attempts under `own` (the owner's context: its end ends them too). Once. */
	start(own: Context): void {
		const { context, cancel } = withCancel(own);
		this.#running = { cancel, done: this.#run(context) };
	}

	/** Ends the attempts and resolves once the last one ended: its program gone. Safe to repeat. */
	async stop(): Promise<void> {
		const running = this.#running;
		if (running === undefined) return;
		this.#stopped = true;
		running.cancel(new Error("mcp: the file server stopped"));
		for (const waiter of [...this.#waiters]) waiter();
		await running.done;
		this.#firstSettled.resolve();
		if (this.#listing !== undefined) {
			this.#listing = undefined;
			this.#events.tools();
		}
	}

	/** Resolves once the first attempt connected or failed (or the run stopped); rejects only when `context` ends. */
	settled(context: Context): Promise<void> {
		return awaitWithContext(this.#firstSettled.promise, context);
	}

	/**
	 * Calls `tool` with `args` (waiting out a connect under way); refused while not connected (failed, or stopped), with
	 * the problem's details for the agents.
	 */
	async call(tool: string, args: Record<string, unknown>, context: Context): Promise<unknown> {
		while (!this.#stopped && this.#status.kind === "connecting") await this.#nextStatus(context);
		const client = this.#live;
		if (client === undefined) {
			const details = this.#stopped ? "" : (statusProblem(this.#status)?.details ?? "");
			throw invalid(
				"args",
				`mcp: the MCP server "${this.server.name}" is not connected${details === "" ? "" : `: ${details}`}`,
				{ message: messages.message("notConnected") },
			);
		}
		const signal = context.abortSignal;
		try {
			return await client.callTool(tool, args, signal === undefined ? {} : { signal });
		} catch (error) {
			// A JSON-RPC error is the call's own; anything else may be the connection's.
			if (!(error instanceof McpError)) this.#listing?.check();
			throw error;
		}
	}

	/** Resolves at the next status, or rejects when `context` ends. */
	#nextStatus(context: Context): Promise<void> {
		const next = Promise.withResolvers<void>();
		this.#waiters.add(next.resolve);
		return awaitWithContext(next.promise, context).finally(() => this.#waiters.delete(next.resolve));
	}

	/** Sets the status and tells it. */
	#setStatus(status: McpStatus): void {
		const starting = this.starting;
		this.#status = status;
		if (status.kind !== "connecting") this.#firstSettled.resolve();
		for (const waiter of [...this.#waiters]) waiter();
		this.#events.status();
		// The first attempt failed: no tools are coming, which the tools' readers say.
		if (starting && !this.starting) this.#events.tools();
	}

	/** One attempt after another until `context` ends. */
	async #run(context: Context): Promise<void> {
		let pause = FIRST_PAUSE_MS;
		while (context.abortSignal?.aborted !== true) pause = await this.#attempt(pause, context);
	}

	/** One attempt, then the pause after it unless `context` ended: answers the pause after the next failure. */
	async #attempt(pause: number, context: Context): Promise<number> {
		this.#setStatus({ kind: "connecting", problem: statusProblem(this.#status) });
		let transport: PipeTransport | undefined;
		let client: McpClient | undefined;
		let connecting: Promise<unknown> = Promise.resolve();
		let lasted = 0;
		let failure: { readonly error: unknown } | undefined;
		try {
			const env = await this.#env(context);
			transport = new PipeTransport({
				open: (handlers) => this.#sources.starter().start(env, this.#program(handlers), context),
				maxStderrBytes: STDERR_BYTES,
			});
			const live = new McpClient(this.#clientOptions());
			client = live;
			connecting = owned(live.connect(transport));
			await awaitWithContext(connecting, context);
			const since = performance.now();
			try {
				await followTools(live, STATELESS_PROTOCOL_VERSION, (listing) => this.#listed(live, listing), context);
			} finally {
				lasted = performance.now() - since;
			}
		} catch (error) {
			failure = { error };
		} finally {
			this.#live = undefined;
			// A connect the attempt's end left behind goes on: closed here and waited for, so its program is gone first.
			await client?.close();
			await connecting.catch(() => undefined);
		}
		if (context.abortSignal?.aborted === true) return FIRST_PAUSE_MS;
		const stderr = transport?.stderr ?? "";
		this.#setStatus({
			kind: "failed",
			problem: failure === undefined ? closedProblem(stderr) : fileProblemOf(failure.error, stderr),
		});
		return pauseAfter(lasted, pause, context);
	}

	/** Takes a listing of `client`, connected: its tools, and calls may go to it. */
	#listed(client: McpClient, listing: Listing): void {
		this.#listing = listing;
		this.#live = client;
		this.#events.tools();
		if (this.#status.kind !== "connected") this.#setStatus(CONNECTED);
	}

	/**
	 * The environment the program starts in: the harness's at the location now, or at the server's `cwd` resolved there;
	 * throws `NoMachine` where the machine gives none.
	 */
	async #env(context: Context): Promise<ExecutionEnv> {
		const harness = this.#sources.harness();
		const at = await harness?.env(this.#location, context);
		if (harness === undefined || at === undefined) throw new NoMachine();
		const cwd = this.server.cwd;
		if (cwd === undefined) return at;
		const folder = await at.absolutePath(cwd, context);
		if (!folder.ok) throw folder.error;
		// A full path on the machine, as its environment resolved it (POSIX: a location's folder starts with `/`).
		const there = await harness.env({ machine: this.#location.machine, folder: folder.value as FolderPath }, context);
		if (there === undefined) throw new NoMachine();
		return there;
	}

	/** The program as the starter takes it, its output to `handlers`. */
	#program(handlers: { onStdout(bytes: Uint8Array): void; onStderr(bytes: Uint8Array): void }) {
		const { command, args, env } = this.server;
		return { argv: [command, ...args], env, onStdout: handlers.onStdout, onStderr: handlers.onStderr };
	}

	/** The client's options: Pi's name, and the file's timeout and protocol. */
	#clientOptions() {
		const { timeoutMs, protocol } = this.server;
		return { ...CLIENT, protocol, ...(timeoutMs === undefined ? {} : { requestTimeoutMs: timeoutMs }) };
	}
}

/** How Pi names itself to MCP servers (`initialize`'s `clientInfo`), as on Pi's server. */
const CLIENT = { name: "pi", title: "Pi", version: "1" };

/** How much of a program's error output the details keep (its end). */
const STDERR_BYTES = 4_096;

/** The machine gives no environment at the location (Work withdrawn, the machine gone): nothing starts there. */
class NoMachine extends Error {
	constructor() {
		super("mcp: the agents can't work on this machine here");
		this.name = "NoMachine";
	}
}

/** pi-mcp's error classes, from the worker's API, for the problems (`problems.ts`). */
const WORKER_ERRORS: McpErrors = {
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpSessionExpiredError,
	McpTimeoutError,
};

/** The problem `error` is, for a program that wrote `stderr`. */
function fileProblemOf(error: unknown, stderr: string): Problem {
	if (error instanceof NoMachine) return { message: messages.message("noMachine"), details: "" };
	return problemOf(error, "stdio", stderr, WORKER_ERRORS);
}
