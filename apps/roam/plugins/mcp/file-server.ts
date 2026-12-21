// One server of an `mcp.json` file running at one location on a session's worker (`FileServerRun`). A program starts
// through the machine part's starter (`MachineProcesses`, which refuses it once the machine no longer lets the agents
// work there), never around it; a server by URL speaks Streamable HTTP through the machine part's fetch
// (`MachineFetches`, refused the same way), so its requests leave from the location's machine. Its token is asked of
// the server before each request; after a 401 the server refreshes it or says a person must sign in, and the attempt
// waits for `restart` (a sign-in kept or dropped for its key): the refresh token never reaches the worker. Every
// request leaves from the location's machine (pi-env's `http` mode on a remote one), so TLS ends there: that machine
// handles the access token in transit. An attempt that ends is followed by the next after a pause (1 s, doubling to 60
// s; from 1 s again after a minute connected), its tools kept meanwhile. An attempt that ends closes the program's
// input, lets it end for 2 s, then kills its process group, and waits for a start still under way, so no program
// outlives its attempt. The tools are told also when the first attempt fails: they are not coming.

import {
	awaitWithContext,
	type Context,
	invalid,
	type Problem,
	untilAborted,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	type ExecutionEnv,
	type McpAuthProvider,
	McpAuthRequiredError,
	McpClient,
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpOAuthAuthorizationRequiredError,
	McpSessionExpiredError,
	McpTimeoutError,
	PipeTransport,
	STATELESS_PROTOCOL_VERSION,
	StreamableHttpTransport,
} from "@earendil-works/pi-roam/v1/worker";
import type { MachineFetcher, MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { McpStatus } from "./contract.ts";
import type { FileToken } from "./file-auth.ts";
import type { FileServer, FileTransport } from "./file-config.ts";
import { FIRST_PAUSE_MS, followTools, type Listing, owned, pauseAfter } from "./mcp-session.ts";
import { messages } from "./messages.ts";
import { firstConnect, statusProblem } from "./own.ts";
import { closedProblem, type McpErrors, problemOf } from "./problems.ts";

/**
 * How a server by URL gets its tokens: before each request (`token`), and after a 401 with `token` (`""`: none sent)
 * and the server's `challenge` (`unauthorized`); and whether a sign-in is kept for it (what its status then says).
 */
export type FileAuth = {
	token(context: Context): Promise<FileToken>;
	unauthorized(token: string, challenge: string, context: Context): Promise<FileToken>;
	signedIn(): boolean;
};

/**
 * Where a run gets what it needs at each attempt, read then: the open harness, the machine part's starter and fetcher,
 * and, for a server by URL, its tokens.
 */
export type FileServerSources = {
	readonly harness: () => OpenHarness | undefined;
	readonly starter: () => MachineProcessStarter;
	readonly fetcher: () => MachineFetcher;
	readonly auth: FileAuth;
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
	/** Ends the attempt under way: the loop starts the next at once. */
	#attemptEnd: (() => void) | undefined;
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
		// Before any await: no call goes to the client from here on, though the attempt ends only after it.
		this.#live = undefined;
		running.cancel(new Error("mcp: the file server stopped"));
		for (const waiter of [...this.#waiters]) waiter();
		await running.done;
		this.#firstSettled.resolve();
		if (this.#listing !== undefined) {
			this.#listing = undefined;
			this.#events.tools();
		}
	}

	/** Ends the attempt under way and starts the next at once (a sign-in kept or dropped for the server). */
	restart(): void {
		this.#attemptEnd?.();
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
		const client = this.#stopped ? undefined : this.#live;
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

	/** One attempt after another until `context` ends, each ended early by `restart`. */
	async #run(context: Context): Promise<void> {
		let pause = FIRST_PAUSE_MS;
		while (context.abortSignal?.aborted !== true) {
			const attempt = withCancel(context);
			this.#attemptEnd = () => attempt.cancel(new Error("mcp: the file server starts over"));
			try {
				pause = await this.#attempt(pause, attempt.context);
			} finally {
				attempt.cancel();
			}
		}
	}

	/** One attempt, then the pause after it unless `context` ended: answers the pause after the next failure. */
	async #attempt(pause: number, context: Context): Promise<number> {
		this.#setStatus({ kind: "connecting", problem: statusProblem(this.#status) });
		let transport: Opened | undefined;
		let client: McpClient | undefined;
		let connecting: Promise<unknown> = Promise.resolve();
		let lasted = 0;
		let failure: { readonly error: unknown } | undefined;
		try {
			const env = await this.#env(context);
			// Stopped or started over while the environment was found: no program starts for an attempt that ended.
			context.abortSignal?.throwIfAborted();
			transport = this.#open(this.server.transport, env, context);
			const live = new McpClient(this.#clientOptions());
			client = live;
			connecting = owned(live.connect(transport.transport));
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
		if (failure !== undefined && asksSignIn(failure.error)) {
			const key = this.#sources.auth.signedIn() ? "signInAgainNeeded" : "signInNeeded";
			this.#setStatus({
				kind: "signIn",
				problem: { message: messages.message(key), details: wordsOf(failure.error) },
			});
			// A sign-in kept or dropped for the server starts it over (`restart`); nothing else would help.
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		const stderr = transport?.stderr() ?? "";
		this.#setStatus({
			kind: "failed",
			problem:
				failure === undefined
					? closedProblem(stderr)
					: fileProblemOf(failure.error, this.server.transport.kind, stderr),
		});
		return pauseAfter(lasted, pause, context);
	}

	/** The client's transport to `transport` from `env`'s machine, with what a program wrote to its error output. */
	#open(transport: FileTransport, env: ExecutionEnv, context: Context): Opened {
		switch (transport.kind) {
			case "stdio": {
				const pipe = new PipeTransport({
					open: (handlers) => this.#sources.starter().start(env, program(transport, handlers), context),
					maxStderrBytes: STDERR_BYTES,
				});
				return { transport: pipe, stderr: () => pipe.stderr };
			}
			case "http": {
				const http = new StreamableHttpTransport({
					url: transport.url,
					fetch: this.#sources.fetcher().fetch(env, context),
					authProvider: authProviderOf(this.#sources.auth, context),
				});
				return { transport: http, stderr: NO_OUTPUT };
			}
		}
	}

	/** Takes a listing of `client`, connected: its tools, and calls may go to it. */
	#listed(client: McpClient, listing: Listing): void {
		// A listing answered after the stop: the run is out, its tools stay gone.
		if (this.#stopped) return;
		this.#listing = listing;
		this.#live = client;
		this.#events.tools();
		if (this.#status.kind !== "connected") this.#setStatus(CONNECTED);
	}

	/**
	 * The environment the server is reached from: the harness's at the location now, or a program's at its `cwd` resolved
	 * there; throws `NoMachine` where the machine gives none.
	 */
	async #env(context: Context): Promise<ExecutionEnv> {
		const harness = this.#sources.harness();
		const at = await harness?.env(this.#location, context);
		if (harness === undefined || at === undefined) throw new NoMachine();
		const { transport } = this.server;
		const cwd = transport.kind === "stdio" ? transport.cwd : undefined;
		if (cwd === undefined) return at;
		const folder = await at.absolutePath(cwd, context);
		if (!folder.ok) throw folder.error;
		// A full path on the machine, as its environment resolved it, in its system's spelling (`FolderPath`).
		const there = await harness.env({ machine: this.#location.machine, folder: folder.value }, context);
		if (there === undefined) throw new NoMachine();
		return there;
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

/** The problem `error` is, over a transport of `kind` whose program wrote `stderr` (`""`: none, or no program). */
function fileProblemOf(error: unknown, kind: FileTransport["kind"], stderr: string): Problem {
	if (error instanceof NoMachine) return { message: messages.message("noMachine"), details: "" };
	return problemOf(error, kind, stderr, WORKER_ERRORS);
}

/** A transport opened for one attempt, and what its program wrote to its error output so far (`""`: none). */
type Opened = { readonly transport: PipeTransport | StreamableHttpTransport; readonly stderr: () => string };

/** No program's error output. */
const NO_OUTPUT = () => "";

/** `transport`'s program as the starter takes it, its output to `handlers`. */
function program(
	{ command, args, env }: Extract<FileTransport, { kind: "stdio" }>,
	handlers: { onStdout(bytes: Uint8Array): void; onStderr(bytes: Uint8Array): void },
) {
	return { argv: [command, ...args], env, onStdout: handlers.onStdout, onStderr: handlers.onStderr };
}

/**
 * A server by URL's auth provider over `auth`, for one attempt (`context`): each request's token asked of the server,
 * none while it answers that a person must sign in; after a 401 the server's answer, its refusal failing the request as
 * a sign-in asked for.
 */
function authProviderOf(auth: FileAuth, context: Context): McpAuthProvider {
	return {
		// No refresh runs here: the server refreshes.
		settled: async () => {},
		token: async () => tokenOf(await auth.token(context)),
		onUnauthorized: async ({ response, token }) => {
			const challenge = response.headers.get("www-authenticate") ?? "";
			const answer = await auth.unauthorized(token ?? "", challenge, context);
			if (tokenOf(answer) === undefined) throw new McpOAuthAuthorizationRequiredError();
		},
	};
}

/** The token of `answer`, none when a person must sign in. */
function tokenOf(answer: FileToken): string | undefined {
	return answer.kind === "token" ? answer.token : undefined;
}

/** Whether `error` says the server asks for a sign-in: HTTP 401 without a token, or one no refresh renews. */
function asksSignIn(error: unknown): boolean {
	return error instanceof McpAuthRequiredError || error instanceof McpOAuthAuthorizationRequiredError;
}

/** `error`'s own words. */
function wordsOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
