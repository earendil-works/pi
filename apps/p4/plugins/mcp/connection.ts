// One MCP server's connection on Pi's server (`McpConnection { server }`): a local object every holder of the server
// thing shares, so the server is connected while anyone holds it (Settings open, an agent's session working) and the
// connection (a program on This device with it) ends with the last holder. It follows the server's stored transport
// and sign-in: a new transport empties the tools and starts over, a new sign-in starts over. Its attempts (`Attempts`)
// connect, then list the tools (none for a server without the tools capability) and list them again at each change the
// server announces (on the 2026-07-28 revision, over a `subscriptions/listen` stream kept open); calls go out only
// once the first listing is in. An error the client reports, or a call failing outside JSON-RPC, checks that the
// server still answers (`ping`): one that doesn't, or a server that ended the connection, starts over after a pause
// (1 s, doubling to 60 s; from 1 s again after a connection that lasted a minute), the tools kept meanwhile. Chord's
// own routine backoff doesn't serve: a server that is down would report `routine_failed` at every try, and Reconnect
// or a new transport must skip the pause. With a sign-in source (`McpSignInSources`: the Pi's Radius sign-in for
// Radius's server), requests carry its token, fresh at each one; signed out there, the server waits for that sign-in
// to change. With a sign-in of its own, requests carry its access token, refreshed when it runs out (the rotated
// tokens written back to Secrets, `credential.ts`); a 401 that no refresh satisfies waits for a sign-in (or
// `reconnect`). An attempt that ends closes its client and waits for a connect still under way, so a program never
// outlives its attempt. Status and tools live in memory: a restart lists them again.
import {
	arr,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type FacetHost,
	invalid,
	type JsonValue,
	map,
	method,
	type NativeWatchable,
	nul,
	obj,
	opt,
	type P4Principal,
	type Reference,
	type Static,
	sleep,
	str,
	unknown,
	until,
	untilAborted,
	type Writable,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	type McpTransport as ClientTransport,
	createMcpAuthProvider,
	McpAuthRequiredError,
	McpClient,
	McpError,
	McpOAuthAuthorizationRequiredError,
	type OAuthChallenge,
	parseWwwAuthenticate,
	ServerRuntime,
	STATELESS_PROTOCOL_VERSION,
	StdioTransport,
	StreamableHttpTransport,
} from "@earendil-works/p4/v1/server";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import { type McpSignInSource, McpSignInSources } from "./contract.server.ts";
import { McpServerId, McpStatus, McpTool, McpToolCall } from "./contract.ts";
import { PI_CLIENT, SecretOAuthStore } from "./credential.ts";
import { messages } from "./messages.ts";
import { sameTransport, statusProblem } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";
import { closedProblem, problemOf } from "./problems.ts";
import { McpSignIns } from "./sign-ins.ts";
import { McpStore, type StoredServer } from "./store.ts";

/** A server's challenge: where its resource metadata is, the scope it asks for, and its error (each: none). */
const Challenge = obj({ resourceMetadataUrl: opt(str()), scope: opt(str()), error: opt(str()) });

/** A server's challenge (see `Challenge`). */
export type Challenge = Static<typeof Challenge>;

/** One MCP server's connection: see the file's head. Server code of this plugin only. */
export const McpConnection = mcpPlugin.local("connection", {
	// 2: `inputSchemas`, `outputSchemas`, `instructions`, `challenge`.
	version: 2,
	params: { server: McpServerId },
	members: {
		status: McpStatus,
		tools: arr(McpTool),
		inputSchemas: map(unknown()),
		/** The listed tools' output JSON Schemas by tool name, of those that declare one. */
		outputSchemas: map(unknown()),
		/** What the server says of itself and how to use its tools (`initialize`'s `instructions`; `""`: none). */
		instructions: str(),
		/** Starts the connection over now. */
		reconnect: method(undefined, nul()),
		/** Calls a tool while connected (refused otherwise): the server's `CallToolResult`. */
		call: method(McpToolCall, unknown()),
		/** The server's last challenge at its address now (a 401's), for a sign-in there: its metadata and scope. */
		challenge: method(undefined, Challenge),
	},
});

/** Serves `McpConnection` on `host`. */
export function serveConnection(host: FacetHost<P4Principal>): void {
	host.serve(McpConnection, ({ server }, self) => {
		const store = self.get(McpStore, {});
		const runtime = self.registry(ServerRuntime);
		const status = self.writable<McpStatus>(FIRST_CONNECT);
		const tools = self.writable<readonly ListedTool[]>(NO_TOOLS);
		const instructions = self.writable("");
		const secrets = self.get(Secrets, {});
		const sources = self.registry(McpSignInSources);
		const signIns = self.get(McpSignIns, {});
		const follow = (context: Context) => signIns.followSource({ server }, context);
		const parts = { server, secrets, sources, follow, status, tools, instructions, home: () => runtime.value.home };
		const attempts = new Attempts(parts);
		self.on(store.servers.at(server), ({ value }) => attempts.follow(value));
		// A source contributed or taken away (its plugin applied): a server using it starts over.
		self.on(sources, () => attempts.sourcesChanged());
		self.onLive((ctx) => attempts.run(ctx));
		return {
			// A native writable becomes state through a derive (state carries Chord's ops).
			status: self.derive([status], ([value]) => value),
			tools: self.derive([tools], ([value]) =>
				value.map(({ name, title, description }) => ({ name, title, description })),
			),
			instructions: self.derive([instructions], ([value]) => value),
			outputSchemas: self.derive([tools], ([value]) =>
				Object.fromEntries(
					value.flatMap(({ name, outputSchema }) => (outputSchema === undefined ? [] : [[name, outputSchema]])),
				),
			),
			inputSchemas: self.derive([tools], ([value]) =>
				Object.fromEntries(value.map(({ name, inputSchema }) => [name, inputSchema])),
			),
			reconnect: async () => {
				attempts.restart();
				return null;
			},
			call: ({ tool, arguments: args }, ctx) => attempts.call(tool, args, ctx),
			challenge: async () => attempts.challenge(),
		};
	});
}

/** The status before the first connect. */
const FIRST_CONNECT: McpStatus = { kind: "connecting", problem: null };

/** The status while connected. */
const CONNECTED: McpStatus = { kind: "connected" };

/** No tools listed. */
const NO_TOOLS: readonly ListedTool[] = [];

/** How Pi's server names itself to MCP servers (`initialize`'s `clientInfo`): p4's API version, `/v1`. */
const CLIENT = { name: "pi", title: "Pi", version: "1" };

/** The first pause before trying again; it doubles up to the last. */
const FIRST_PAUSE_MS = 1_000;
const LAST_PAUSE_MS = 60_000;

/** How long a connection lasts to start the pauses over at the first. */
const STEADY_MS = 60_000;

/** How long a check waits for the server's answer. */
const CHECK_MS = 10_000;

/** How long a tools subscription that ended waits before it opens again. */
const LISTEN_PAUSE_MS = 5_000;

/** How much of a program's error output the details keep (its end). */
const STDERR_BYTES = 4_096;

/** A transport as stored (see `StoredServer`). */
type Stored = StoredServer["transport"];

/**
 * A transport opened for one connect, with what its program wrote to its error output so far (`""`: none), and when the
 * refreshes of its sign-in have saved their tokens.
 */
type Opened = {
	readonly transport: ClientTransport;
	readonly stderr: () => string;
	readonly settled: () => Promise<void>;
};

/** No program's error output. */
const NO_OUTPUT = () => "";

/** No refresh to wait for. */
const NONE = () => Promise.resolve();

/** A tool as listed: what Read shows (`McpTool`), and its input and output schemas (if any), the JSON the server sent. */
type ListedTool = McpTool & { readonly inputSchema: JsonValue; readonly outputSchema?: JsonValue };

/** What the attempts are made of: their server, the Secrets its sign-in is in, its state, and This device's home. */
type Parts = {
	readonly server: McpServerId;
	readonly secrets: Reference<typeof Secrets>;
	readonly status: Writable<McpStatus>;
	readonly tools: Writable<readonly ListedTool[]>;
	readonly instructions: Writable<string>;
	readonly home: () => string;
	/** The sign-in sources, by name: a server's source gives its requests their token. */
	readonly sources: { readonly value: ReadonlyMap<string, McpSignInSource> };
	/** Moves a server using a sign-in source to the source's address now (its maker's sign-in moved: another gateway). */
	readonly follow: (context: Context) => Promise<unknown>;
};

/** A connection calls may use: its client, and the check a failed call asks for. */
type Live = { readonly client: McpClient; readonly check: () => void };

/** How an attempt ended: the server ended the connection, or it failed. */
type Outcome = { readonly kind: "ended" } | { readonly kind: "failed"; readonly error: unknown };

/**
 * The connection's attempts: the transport and sign-in they follow, the connection calls may use, and their loop
 * (`run`, the object's routine). Writes the object's status and tools, from that routine and `follow` only.
 */
class Attempts {
	readonly #parts: Parts;
	/** The transport followed; `undefined` until the store's first value. */
	#transport: Stored | undefined = undefined;
	/** The sign-in followed: its Secrets token (`""`: none). */
	#token = "";
	/** The sign-in source followed (`""`: none). */
	#source = "";
	/** The sign-in's store, made at the first attempt that uses it, kept while the sign-in stays (its refreshes' turns). */
	#credential: SecretOAuthStore | undefined = undefined;
	/** The attempt under way: cancelling it starts the next one. */
	#attempt: { readonly cancel: () => void } | undefined = undefined;
	/** The connection while connected (its first listing in). */
	#live: Live | undefined = undefined;
	/** The server's last challenge at the transport followed (a 401's). */
	#challenge: OAuthChallenge = {};

	constructor(parts: Parts) {
		this.#parts = parts;
	}

	/**
	 * Follows the server's stored data: another transport empties the tools and starts over, another sign-in starts
	 * over (the transport compared field by field: a write of the sign-in alone leaves it the same).
	 */
	follow({ transport, token, source }: StoredServer): void {
		const first = this.#transport === undefined;
		const moved = first || !sameStored(this.#transport ?? null, transport);
		if (!moved && token === this.#token && source === this.#source) return;
		this.#source = source;
		this.#transport = transport;
		if (token !== this.#token) this.#credential = undefined;
		this.#token = token;
		// Another server's tools never show for this one, nor its challenge.
		if (moved && !first) {
			this.#parts.tools.set(NO_TOOLS);
			this.#parts.instructions.set("");
		}
		if (moved) this.#challenge = {};
		this.restart();
	}

	/** The server's last challenge, as the contract carries it. */
	challenge(): Challenge {
		const { resourceMetadataUrl, scope, error } = this.#challenge;
		return {
			...(resourceMetadataUrl === undefined ? {} : { resourceMetadataUrl: resourceMetadataUrl.href }),
			...(scope === undefined ? {} : { scope }),
			...(error === undefined ? {} : { error }),
		};
	}

	/** After the sign-in sources changed: a server using one starts over with them. */
	sourcesChanged(): void {
		if (this.#source !== "") this.restart();
	}

	/** Ends the attempt under way (no call goes to it any more): the loop starts the next at once. */
	restart(): void {
		this.#live = undefined;
		this.#attempt?.cancel();
	}

	/** Tries to connect until `context` ends, one attempt after another (see the file's head). */
	async run(context: Context): Promise<void> {
		let pause = FIRST_PAUSE_MS;
		while (context.abortSignal?.aborted !== true) {
			const attempt = withCancel(context);
			this.#attempt = attempt;
			try {
				pause = await this.#attemptOnce(attempt.context, pause);
			} finally {
				attempt.cancel();
			}
		}
	}

	/** Calls `tool` with `args` while connected, for `ctx`'s caller; a failure outside JSON-RPC checks the server. */
	async call(tool: string, args: Record<string, unknown>, ctx: Ctx<P4Principal>): Promise<unknown> {
		const live = this.#live;
		if (live === undefined) {
			throw invalid("args", `mcp: server ${this.#parts.server} is not connected`, {
				message: messages.message("notConnected"),
			});
		}
		const signal = ctx.abortSignal;
		try {
			return await live.client.callTool(tool, args, signal === undefined ? {} : { signal });
		} catch (error) {
			// A JSON-RPC error is the call's own; anything else may be the connection's.
			if (!(error instanceof McpError)) live.check();
			throw error;
		}
	}

	/**
	 * One attempt, until `context` ends it: connects, lists the tools while connected; after a failure or the server's
	 * end, the pause before the next. Answers the pause after the next failure.
	 */
	async #attemptOnce(context: Context, pause: number): Promise<number> {
		const transport = this.#transport;
		// Nothing to connect to yet (or any more): wait for a transport, or the end.
		if (transport === undefined || transport === null) {
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		if (await this.#moved(transport, context)) return FIRST_PAUSE_MS;
		// The source's sign-in changing (out, in, another one) ends the attempt whenever it comes: the next asks it again.
		const source = this.#sourceEntry();
		if (source !== undefined) {
			void changed(source.changes, context).then(() => {
				if (context.abortSignal?.aborted !== true) this.restart();
			});
		}
		const { status } = this.#parts;
		status.set({ kind: "connecting", problem: statusProblem(status.value) });
		let opened: Opened | undefined;
		let client: McpClient | undefined;
		let connecting: Promise<unknown> = Promise.resolve();
		let lasted = 0;
		let outcome: Outcome;
		try {
			opened = this.#open(transport, context);
			client = new McpClient(CLIENT);
			connecting = owned(client.connect(opened.transport));
			await awaitWithContext(connecting, context);
			const since = performance.now();
			try {
				await this.#connected(client, context);
			} finally {
				lasted = performance.now() - since;
			}
			outcome = { kind: "ended" };
		} catch (error) {
			outcome = { kind: "failed", error };
		} finally {
			this.#live = undefined;
			// A connect the attempt's end left behind goes on: closed here and waited for, so its program is gone first.
			await client?.close();
			await connecting.catch(() => undefined);
			// A refresh the server answered spent its refresh token: the attempt (and with the last, the object) ends
			// only once the rotated tokens are saved.
			await opened?.settled();
		}
		if (context.abortSignal?.aborted === true) return FIRST_PAUSE_MS;
		if (outcome.kind === "failed" && outcome.error instanceof McpAuthRequiredError) {
			this.#challenge = parseWwwAuthenticate(outcome.error.wwwAuthenticate);
		}
		if (outcome.kind === "failed" && asksSignIn(outcome.error)) {
			if (await this.#moved(transport, context)) return FIRST_PAUSE_MS;
			const message =
				this.#source !== ""
					? (source?.signedOut ?? messages.message("sourceGoneProblem"))
					: messages.message(this.#token === "" ? "signInNeeded" : "signInAgainNeeded");
			status.set({ kind: "signIn", problem: { message, details: wordsOf(outcome.error) } });
			// A source's sign-in changing ends the wait (its watch above); a sign-in of the server's own, a restart.
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		const stderr = opened?.stderr() ?? "";
		const problem =
			outcome.kind === "failed" ? problemOf(outcome.error, transport.kind, stderr) : closedProblem(stderr);
		status.set({ kind: "failed", problem });
		const wait = lasted >= STEADY_MS ? FIRST_PAUSE_MS : pause;
		try {
			await sleep(wait, context);
		} catch {
			// Ended early (`reconnect`, a new transport, the object's end): the next attempt starts at once.
			return FIRST_PAUSE_MS;
		}
		return Math.min(wait * 2, LAST_PAUSE_MS);
	}

	/**
	 * Whether the sign-in source followed signs in at another address than `transport`'s now (a sign-in at another
	 * gateway): then the server moves there, and this waits until the store's change ends the attempt (its token is
	 * never sent to the old address).
	 */
	async #moved(transport: NonNullable<Stored>, context: Context): Promise<boolean> {
		const url = this.#sourceEntry()?.url();
		if (transport.kind !== "http" || url === undefined || url === transport.url) return false;
		await this.#parts.follow(context);
		await untilAborted(context);
		return true;
	}

	/** The sign-in source followed, while it is there. */
	#sourceEntry(): McpSignInSource | undefined {
		return this.#source === "" ? undefined : this.#parts.sources.value.get(this.#source);
	}

	/**
	 * A transport for one connect to `transport`: over HTTP, with the sign-in's tokens when there is one (its store
	 * writing Secrets under a context of its own: a refresh the attempt's end interrupts still saves, and the attempt
	 * waits for it); a program started in its folder, else in This device's home.
	 */
	#open(transport: NonNullable<Stored>, context: Context): Opened {
		switch (transport.kind) {
			case "http": {
				const { url } = transport;
				if (this.#source !== "") {
					// The source's token, fresh at each request, only while the source signs in at this very address; none
					// (signed out, moved, the source gone) is a 401's sign-in.
					const token = async () => {
						const source = this.#sourceEntry();
						return source?.url() === url ? source.token(context) : undefined;
					};
					const authProvider = { token };
					return {
						transport: new StreamableHttpTransport({ url, authProvider }),
						stderr: NO_OUTPUT,
						settled: NONE,
					};
				}
				if (this.#token === "")
					return { transport: new StreamableHttpTransport({ url }), stderr: NO_OUTPUT, settled: NONE };
				const { secrets, server } = this.#parts;
				this.#credential ??= new SecretOAuthStore(secrets, server, this.#token, BACKGROUND_CONTEXT);
				const authProvider = createMcpAuthProvider({
					serverUrl: url,
					store: this.#credential,
					settings: () => ({}),
					...PI_CLIENT,
					onChallenge: (challenge) => {
						this.#challenge = challenge;
					},
				});
				return {
					transport: new StreamableHttpTransport({ url, authProvider }),
					stderr: NO_OUTPUT,
					settled: () => authProvider.settled(),
				};
			}
			case "stdio": {
				const stdio = new StdioTransport({
					command: transport.command,
					args: transport.args,
					cwd: transport.folder ?? this.#parts.home(),
					maxStderrBytes: STDERR_BYTES,
				});
				return { transport: stdio, stderr: () => stdio.stderr, settled: NONE };
			}
		}
	}

	/**
	 * While `client` is connected: lists the tools, and again at each change the server announces; resolves once the
	 * server ended the connection or `context` ended, rejects when a listing or a check fails.
	 */
	async #connected(client: McpClient, context: Context): Promise<void> {
		let wake = Promise.withResolvers<void>();
		let changed = false;
		let end: Outcome | undefined;
		const stop = (outcome: Outcome) => {
			end ??= outcome;
			wake.resolve();
		};
		let checking = false;
		const check = () => {
			if (checking || end !== undefined) return;
			checking = true;
			client.ping({ timeoutMs: CHECK_MS }).then(
				() => {
					checking = false;
				},
				(error: unknown) => stop({ kind: "failed", error }),
			);
		};
		const ended = () => stop({ kind: "ended" });
		const offs = [
			client.onClose(ended),
			client.onError(check),
			client.onNotification("notifications/tools/list_changed", () => {
				changed = true;
				wake.resolve();
			}),
		];
		context.abortSignal?.addEventListener("abort", ended, { once: true });
		const capability = client.serverCapabilities?.tools;
		try {
			if (client.protocolVersion === STATELESS_PROTOCOL_VERSION && capability?.listChanged === true) {
				void this.#subscribe(client, context, () => {
					changed = true;
					wake.resolve();
				});
			}
			do {
				changed = false;
				// A server without the tools capability (prompts or resources only) doesn't answer `tools/list`.
				const signal = context.abortSignal;
				const listed =
					capability === undefined
						? []
						: await awaitWithContext(owned(client.listTools(signal === undefined ? {} : { signal })), context);
				this.#parts.tools.set(listed.map(toolOf));
				this.#parts.instructions.set(client.instructions?.trim() ?? "");
				this.#live = { client, check };
				this.#parts.status.set(CONNECTED);
				while (!changed && end === undefined) {
					await wake.promise;
					wake = Promise.withResolvers<void>();
				}
			} while (end === undefined);
			if (end.kind === "failed") throw end.error;
		} finally {
			for (const off of offs) off();
			context.abortSignal?.removeEventListener("abort", ended);
		}
	}

	/**
	 * Keeps a `subscriptions/listen` stream for tool changes open on `client` (a server on the 2026-07-28 revision sends
	 * them only there) until `context` ends, opening it again after it ended; `changed` after each reopening, as changes
	 * in between went unannounced.
	 */
	async #subscribe(client: McpClient, context: Context, changed: () => void): Promise<void> {
		const signal = context.abortSignal;
		for (let opened = 0; signal?.aborted !== true; opened++) {
			try {
				const subscription = await client.listen(
					{ toolsListChanged: true },
					signal === undefined ? {} : { signal },
				);
				if (subscription.notifications.toolsListChanged !== true) return subscription.close();
				if (opened > 0) changed();
				await subscription.closed;
			} catch {
				// A failed subscription opens again like one that ended; a server gone ends the attempt (its check).
			}
			try {
				await sleep(LISTEN_PAUSE_MS, context);
			} catch {
				return;
			}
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

/** `error`'s own words. */
function wordsOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Resolves once `watchable` holds another value than now, or once `context` ends. */
async function changed(watchable: NativeWatchable<unknown>, context: Context): Promise<void> {
	const now = watchable.value;
	try {
		await until(watchable, (value) => value !== now, context);
	} catch {
		// Ended: the attempt's end starts the next (or the object's end).
	}
}

/**
 * `promise`, which a wait may leave behind (`awaitWithContext` stops waiting at an abort, the work goes on): its
 * rejection then, the client closed under it, is expected and never reported unhandled.
 */
function owned<T>(promise: Promise<T>): Promise<T> {
	promise.catch(() => {});
	return promise;
}

/** A listed tool as the kind keeps it. */
function toolOf(tool: {
	readonly name: string;
	readonly title?: string;
	readonly description?: string;
	readonly inputSchema: Record<string, unknown>;
	readonly outputSchema?: Record<string, unknown>;
}): ListedTool {
	return {
		name: tool.name,
		title: tool.title ?? "",
		description: tool.description ?? "",
		// Parsed from the server's JSON-RPC message: JSON, typed loosely by pi-mcp.
		inputSchema: tool.inputSchema as JsonValue,
		...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema as JsonValue }),
	};
}
