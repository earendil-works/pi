// One MCP server's connection on Pi's server (`McpConnection { server }`): a local object every holder of the server
// thing shares, so the server is connected while anyone holds it (Settings open, an agent's session working) and the
// connection (a program on This device with it) ends with the last holder. It follows the server's stored transport
// and sign-in: a new transport empties the tools and starts over, a new sign-in starts over. The connection (`Link`, a
// native) tries until it connects, then lists the tools and lists them again at each
// `notifications/tools/list_changed`; when the server ends the connection or a connect fails, it tries again after a
// pause (1 s, doubling to 60 s; from 1 s again after a connection that lasted a minute), keeping the tools listed
// meanwhile. With a sign-in, its requests carry the sign-in's access token, refreshed when it runs out (the rotated
// tokens written back to Secrets, `credential.ts`). A server answering HTTP 401 that no refresh satisfies waits for a
// sign-in (or `reconnect`). `reconnect` starts over at once. `call` calls a tool while it is connected. Status and tools
// live in memory: a restart lists them again.

import {
	arr,
	awaitWithContext,
	type Context,
	type Ctx,
	type FacetHost,
	invalid,
	type JsonValue,
	method,
	nul,
	type P4Principal,
	type Reference,
	sleep,
	unknown,
	untilAborted,
	type Writable,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	type McpTransport as ClientTransport,
	createMcpAuthProvider,
	McpAuthRequiredError,
	McpClient,
	McpOAuthAuthorizationRequiredError,
	Secrets,
	ServerRuntime,
	StdioTransport,
	StreamableHttpTransport,
} from "@earendil-works/p4/v1/server";
import { McpServerId, McpStatus, McpTool, statusProblem, ToolCall } from "./contract.ts";
import { PI_CLIENT, SecretOAuthStore } from "./credential.ts";
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";
import { closedProblem, problemOf } from "./problems.ts";
import { McpStore, type StoredServer } from "./store.ts";
import { sameTransport } from "./transport-draft.ts";

/** One MCP server's connection: see the file's head. Server code of this plugin only. */
export const McpConnection = mcpPlugin.local("connection", {
	version: 1,
	params: { server: McpServerId },
	members: {
		status: McpStatus,
		tools: arr(McpTool),
		/** Starts the connection over now. */
		reconnect: method(undefined, nul()),
		/** Calls a tool while connected (refused otherwise): the server's `CallToolResult`. */
		call: method(ToolCall, unknown()),
	},
});

/** Serves `McpConnection` on `host`. */
export function serveConnection(host: FacetHost<P4Principal>): void {
	host.serve(McpConnection, ({ server }, self) => {
		const store = self.get(McpStore, {});
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const status = self.writable<McpStatus>(FIRST_CONNECT);
		const tools = self.writable<ListedTool[]>(NO_TOOLS);
		const link = self.open(
			async () => new Link({ server, secrets, status, tools, home: () => runtime.value.home }),
			(opened) => opened.close(),
		);
		self.on(store.servers.at(server), ({ value }) => link.value.use(value));
		self.onLive((ctx) => link.value.run(ctx));
		return {
			// A native writable becomes state through a derive (state carries Chord's ops).
			status: self.derive([status], ([value]) => value),
			tools: self.derive([tools], ([value]) => value),
			reconnect: async () => {
				link.value.restart();
				return null;
			},
			call: ({ tool, arguments: args }, ctx) => link.value.call(tool, args, ctx),
		};
	});
}

/** The status before the first connect. */
const FIRST_CONNECT: McpStatus = { kind: "connecting", problem: null };

/** No tools listed. */
const NO_TOOLS: ListedTool[] = [];

/** How Pi's server names itself to MCP servers (`initialize`'s `clientInfo`): the API version it speaks as. */
const CLIENT = { name: "pi", title: "Pi", version: "1" };

/** The first pause before trying again; it doubles up to the last. */
const FIRST_PAUSE_MS = 1_000;
const LAST_PAUSE_MS = 60_000;

/** How long a connection lasts to start the pauses over at the first. */
const STEADY_MS = 60_000;

/** How much of a program's error output the details keep (its end). */
const STDERR_BYTES = 4_096;

/** A transport as stored (see `StoredServer`). */
type Stored = StoredServer["transport"];

/** A transport opened for one connect, with what its program wrote to its error output so far (`""`: none). */
type Opened = { readonly transport: ClientTransport; readonly stderr: () => string };

/** What a connection is made of: its server, the Secrets its sign-in is in, its state, and This device's home. */
type LinkParts = {
	readonly server: McpServerId;
	readonly secrets: Reference<typeof Secrets>;
	readonly status: Writable<McpStatus>;
	readonly tools: Writable<ListedTool[]>;
	readonly home: () => string;
};

/**
 * The connection's native: the transport and sign-in it follows, the client of the attempt under way, and the loop of
 * attempts (`run`, the object's routine). Writes the object's status and tools, from that routine and `use` only.
 */
class Link {
	readonly #parts: LinkParts;
	/** The transport followed; `undefined` until the store's first value. */
	#transport: Stored | undefined = undefined;
	/** The sign-in followed: its Secrets token (`""`: none). */
	#secret = "";
	/** The sign-in's store, made at the first attempt that uses it, kept while the sign-in stays (its refreshes' turns). */
	#credential: SecretOAuthStore | undefined = undefined;
	/** The attempt under way: cancelling it starts the next one. */
	#attempt: { readonly cancel: () => void } | undefined = undefined;
	/** The client while it is connected. */
	#client: McpClient | undefined = undefined;

	constructor(parts: LinkParts) {
		this.#parts = parts;
	}

	/**
	 * Follows the server's stored data: another transport empties the tools and starts over, another sign-in starts
	 * over (the transport compared field by field: a write of the sign-in alone leaves it the same).
	 */
	use({ transport, secret }: StoredServer): void {
		const first = this.#transport === undefined;
		const moved = first || !sameStored(this.#transport ?? null, transport);
		if (!moved && secret === this.#secret) return;
		this.#transport = transport;
		if (secret !== this.#secret) this.#credential = undefined;
		this.#secret = secret;
		// Another server's tools never show for this one.
		if (moved && !first) this.#parts.tools.set(NO_TOOLS);
		this.restart();
	}

	/** Ends the attempt under way: the loop starts the next at once. */
	restart(): void {
		this.#attempt?.cancel();
	}

	/** The native's close: the attempt under way ends, closing its client (the object's routine ends with it). */
	close(): void {
		this.restart();
	}

	/**
	 * Tries to connect until `ctx` ends, one attempt after another (see the file's head); a sign-in's store reads and
	 * writes Secrets under `ctx`, so a refresh an attempt's end interrupts still saves its tokens.
	 */
	async run(ctx: Ctx<P4Principal>): Promise<void> {
		let pause = FIRST_PAUSE_MS;
		while (ctx.abortSignal?.aborted !== true) {
			const attempt = withCancel(ctx);
			this.#attempt = attempt;
			try {
				pause = await this.#attemptOnce(attempt.context, pause, ctx);
			} finally {
				attempt.cancel();
			}
		}
	}

	/** Calls `tool` with `args` on the connected client, for `ctx`'s caller. */
	async call(tool: string, args: Record<string, unknown>, ctx: Ctx<P4Principal>): Promise<unknown> {
		const client = this.#client;
		if (client === undefined) {
			throw invalid("args", `mcp: server ${this.#parts.server} is not connected`, {
				message: messages.message("notConnected"),
			});
		}
		const signal = ctx.abortSignal;
		return client.callTool(tool, args, signal === undefined ? {} : { signal });
	}

	/**
	 * One attempt, until `context` ends it: connects, lists the tools while connected; after a failure or the server's
	 * end, the pause before the next. Answers the pause after the next failure.
	 */
	async #attemptOnce(context: Context, pause: number, ctx: Ctx<P4Principal>): Promise<number> {
		const transport = this.#transport;
		// Nothing to connect to yet (or any more): wait for a transport, or the end.
		if (transport === undefined || transport === null) {
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		const { status } = this.#parts;
		status.set({ kind: "connecting", problem: statusProblem(status.value) });
		const opened = this.#open(transport, ctx);
		const client = new McpClient(CLIENT);
		let outcome: Outcome;
		try {
			await awaitWithContext(owned(client.connect(opened.transport)), context);
			this.#client = client;
			const since = performance.now();
			await this.#connected(client, context);
			outcome = performance.now() - since >= STEADY_MS ? { kind: "ended", steady: true } : { kind: "ended" };
		} catch (error) {
			outcome = { kind: "failed", error };
		} finally {
			this.#client = undefined;
			await client.close();
		}
		if (context.abortSignal?.aborted === true) return FIRST_PAUSE_MS;
		if (outcome.kind === "failed" && asksSignIn(outcome.error)) {
			const key = this.#secret === "" ? "signInNeeded" : "signInAgainNeeded";
			status.set({ kind: "signIn", problem: { message: messages.message(key), details: detailsOf(outcome.error) } });
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		const problem =
			outcome.kind === "failed" ? problemOf(outcome.error, opened.stderr()) : closedProblem(opened.stderr());
		status.set({ kind: "failed", problem });
		const wait = outcome.kind === "ended" && outcome.steady === true ? FIRST_PAUSE_MS : pause;
		try {
			await sleep(wait, context);
		} catch {
			// Ended early (`reconnect`, a new transport, the object's end): the next attempt starts at once.
			return FIRST_PAUSE_MS;
		}
		return Math.min(wait * 2, LAST_PAUSE_MS);
	}

	/**
	 * A transport for one connect to `transport`: over HTTP, with the sign-in's tokens when there is one (its store
	 * under `ctx`); a program started in its folder, else in This device's home.
	 */
	#open(transport: NonNullable<Stored>, ctx: Ctx<P4Principal>): Opened {
		switch (transport.kind) {
			case "http": {
				const { url } = transport;
				if (this.#secret === "") return { transport: new StreamableHttpTransport({ url }), stderr: () => "" };
				this.#credential ??= new SecretOAuthStore(this.#parts.secrets, this.#parts.server, this.#secret, ctx);
				const authProvider = createMcpAuthProvider({
					serverUrl: url,
					store: this.#credential,
					settings: () => ({}),
					...PI_CLIENT,
					// A sign-in again discovers the server's metadata itself.
					onChallenge: () => undefined,
				});
				return { transport: new StreamableHttpTransport({ url, authProvider }), stderr: () => "" };
			}
			case "stdio": {
				const stdio = new StdioTransport({
					command: transport.command,
					args: transport.args,
					cwd: transport.folder ?? this.#parts.home(),
					maxStderrBytes: STDERR_BYTES,
				});
				return { transport: stdio, stderr: () => stdio.stderr };
			}
		}
	}

	/**
	 * While `client` is connected: lists the tools, and again at each change the server announces; resolves once the
	 * server ended the connection, rejects when a listing fails, and settles when `context` ends.
	 */
	async #connected(client: McpClient, context: Context): Promise<void> {
		const closed = new Promise<"closed">((resolve) => client.onClose(() => resolve("closed")));
		let changed = Promise.withResolvers<"changed">();
		client.onNotification("notifications/tools/list_changed", () => changed.resolve("changed"));
		const aborted = untilAborted(context).then(() => "aborted" as const);
		for (;;) {
			// A change announced while listing lists again after it.
			const listing = changed;
			const signal = context.abortSignal;
			const listed = await awaitWithContext(
				owned(client.listTools(signal === undefined ? {} : { signal })),
				context,
			);
			this.#parts.tools.set(listed.map(toolOf));
			this.#parts.status.set(CONNECTED);
			const next = await Promise.race([closed, listing.promise, aborted]);
			if (next !== "changed") return;
			changed = Promise.withResolvers<"changed">();
		}
	}
}

/** Whether `a` and `b` are the same stored transport (none, or the same one field by field). */
function sameStored(a: Stored, b: Stored): boolean {
	return a === null || b === null ? a === b : sameTransport(a, b);
}

/** Whether `error` says the server asks for a sign-in: HTTP 401 without one, or one no refresh renews. */
function asksSignIn(error: unknown): boolean {
	return error instanceof McpAuthRequiredError || error instanceof McpOAuthAuthorizationRequiredError;
}

/** What a sign-in problem's details say: the error's own words. */
function detailsOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * `promise`, which a wait may leave behind (`awaitWithContext` stops waiting at an abort, the work goes on): its
 * rejection then, the client closed under it, is expected and never reported unhandled.
 */
function owned<T>(promise: Promise<T>): Promise<T> {
	promise.catch(() => {});
	return promise;
}

/** How an attempt ended: the server ended the connection (after a minute or more: `steady`), or it failed. */
type Outcome =
	| { readonly kind: "ended"; readonly steady?: true }
	| { readonly kind: "failed"; readonly error: unknown };

/** The status while connected. */
const CONNECTED: McpStatus = { kind: "connected" };

/** A tool as the kind shows it (`McpTool`), its input schema the JSON the server sent. */
type ListedTool = Omit<McpTool, "inputSchema"> & { readonly inputSchema: JsonValue };

/** A listed tool as the kind shows it. */
function toolOf(tool: {
	readonly name: string;
	readonly title?: string;
	readonly description?: string;
	readonly inputSchema: Record<string, unknown>;
}): ListedTool {
	return {
		name: tool.name,
		title: tool.title ?? "",
		description: tool.description ?? "",
		// Parsed from the server's JSON-RPC message: JSON, typed loosely by pi-mcp.
		inputSchema: tool.inputSchema as JsonValue,
	};
}
