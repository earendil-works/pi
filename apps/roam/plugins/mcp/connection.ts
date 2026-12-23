// One MCP server's connection on Pi's server (`McpConnection { server }`), shared by every holder of the server thing.
// It is connected while anyone holds it (Settings open, an agent's session working); the connection (a program on This
// device with it) ends with the last holder. Calls go out only once the first listing is in.
//
// A server that no longer answers `ping`, or ended the connection, starts over after a pause (1 s, doubling to 60 s;
// from 1 s again after a connection that lasted a minute), its tools kept meanwhile. Chord's routine backoff doesn't
// serve: a server that is down would report `routine_failed` at every try, and Reconnect or a new transport must skip
// the pause.
//
// With a sign-in source, requests carry its token, fresh at each one; signed out there, the server waits for that
// sign-in to change. A sign-in of its own refreshes its access token when it runs out (the rotated tokens written back
// to Secrets), as the same client that signed in: Pi, or the person's own with its secret as set now; a 401 that no
// refresh satisfies waits for a sign-in (or `reconnect`). An authorization server's words never leave this file: they
// may repeat what a refresh sent (`shownError`).
//
// An attempt that ends closes its client and waits for a connect still under way, so a program never outlives its
// attempt. Status and tools live in memory: a restart lists them again.
//
// Device policy gates every attempt (target §4, "Policy"): the connection holds the server's judgement
// (`ThingBlocks`) and lets an attempt run only while nothing blocks the server and its committed value is what the
// attempt captured (an attempt captured before a change of the address never reaches the new one). It is judged before
// opening, after each wait and before `connect`; a change of the judgement judges the running attempt again and ends a
// denied one (its client closed, calls refused).
import {
	arr,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	type FacetHost,
	invalid,
	map,
	method,
	type NativeWatchable,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	type Problem,
	type Reference,
	reportError,
	type Static,
	str,
	unknown,
	untilAborted,
	type Writable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	blockMessage,
	type McpTransport as ClientTransport,
	createMcpAuthProvider,
	type Judged,
	McpAuthRequiredError,
	McpClient,
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpOAuthAuthorizationRequiredError,
	McpSessionExpiredError,
	McpTimeoutError,
	type OAuthChallenge,
	OAuthError,
	parseWwwAuthenticate,
	policyRefusal,
	runBlock,
	ServerRuntime,
	STATELESS_PROTOCOL_VERSION,
	StdioTransport,
	StreamableHttpTransport,
	ThingBlocks,
	type ThingRuns,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type ClientSettings, clientSettings } from "./client-settings.ts";
import { type McpSignInSource, McpSignInSources } from "./contract.server.ts";
import { McpServerId, McpServerKind, McpStatus, McpTool, McpToolCall } from "./contract.ts";
import { PI_CLIENT, SecretOAuthStore } from "./credential.ts";
import { FIRST_PAUSE_MS, followTools, type ListedTool, type Listing, owned, pauseAfter } from "./mcp-session.ts";
import { messages } from "./messages.ts";
import { changed, clientIdOf, runsOfTransport, sameTransport, statusProblem } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";
import { closedProblem, type McpErrors, problemOf } from "./problems.ts";
import { serviceOf } from "./services.ts";
import { McpSignIns } from "./sign-ins.ts";
import { McpStore, type StoredServer } from "./store.ts";

/** A server's challenge: where its resource metadata is, the scope it asks for, and its error (each: none). */
const Challenge = obj({ resourceMetadataUrl: opt(str()), scope: opt(str()), error: opt(str()) });

/** A server's challenge (see `Challenge`). */
export type Challenge = Static<typeof Challenge>;

/** One MCP server's connection: see the file's head. Server code of this plugin only. */
export const McpConnection = mcpPlugin.local("connection", {
	version: 1,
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
export function serveConnection(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(McpConnection, ({ server }, self) => {
		const store = self.get(McpStore, {});
		const runtime = self.registry(ServerRuntime);
		const status = self.writable<McpStatus>(FIRST_CONNECT);
		const tools = self.writable<readonly ListedTool[]>(NO_TOOLS);
		const instructions = self.writable("");
		const secrets = self.get(Secrets, {});
		const sources = self.registry(McpSignInSources);
		const blocks = self.get(ThingBlocks, { thing: server, kind: McpServerKind.name });
		const signIns = self.get(McpSignIns, {});
		const parts = {
			server,
			secrets,
			sources,
			// Asked of `McpSignIns`, which follows the source under its own lifetime (a move marks this server, ending
			// this connection's holders: a follow of the connection's own would end with them).
			follow: (context: Context) => signIns.followSource({ server }, context),
			refusedMoves: signIns.refusedMoves,
			status,
			tools,
			instructions,
			home: () => runtime.value.home,
			judged: blocks.judged,
		};
		const attempts = new Attempts(parts);
		self.on(store.servers.at(server), ({ value }) => attempts.follow(value));
		// A source contributed or taken away (its plugin applied): a server using it starts over.
		self.on(sources, () => attempts.sourcesChanged());
		// The policy's judgement changed: the running attempt judged again.
		self.on(blocks.judged, () => attempts.judgedChanged());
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

/** pi-mcp's error classes, from the server's API, for the problems (`problems.ts`). */
const SERVER_ERRORS: McpErrors = {
	McpConnectionClosedError,
	McpError,
	McpHttpError,
	McpInitializeRejectedError,
	McpSessionExpiredError,
	McpTimeoutError,
};

/** How Pi's server names itself to MCP servers (`initialize`'s `clientInfo`): Pi Roam's API version, `/v1`. */
const CLIENT = { name: "pi", title: "Pi", version: "1" };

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
	/** The server's judgement by the policy now (`ThingBlocks`). */
	readonly judged: { readonly value: Judged };
	/** Asks the server to follow its sign-in source (answered once asked, not once moved). */
	readonly follow: (context: Context) => Promise<unknown>;
	/** The servers whose last move device policy refused, with why (`McpSignIns.refusedMoves`). */
	readonly refusedMoves: NativeWatchable<Readonly<Record<string, Problem>>>;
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
	/** The secret of the person's own client followed: its Secrets token (`""`: none). */
	#clientSecretToken = "";
	/** The sign-in source followed (`""`: none). */
	#source = "";
	/**
	 * The sign-in's store, made at the first attempt that uses it, kept while the sign-in stays (its refreshes' turns).
	 */
	#credential: SecretOAuthStore | undefined = undefined;
	/** The attempt under way: cancelling it starts the next one. */
	#attempt: { readonly cancel: () => void } | undefined = undefined;
	/** The connection while connected (its first listing in). */
	#live: Live | undefined = undefined;
	/** The server's last challenge at the transport followed (a 401's). */
	#challenge: OAuthChallenge = {};
	/** What the attempt under way runs, as it captured it (none between attempts). */
	#captured: ThingRuns | undefined = undefined;

	constructor(parts: Parts) {
		this.#parts = parts;
	}

	/**
	 * Follows the server's stored data: another transport empties the tools and starts over, another sign-in or client's
	 * secret starts over (the transport compared field by field: a write of the sign-in alone leaves it the same).
	 */
	follow({ transport, token, source, clientSecretToken }: StoredServer): void {
		const first = this.#transport === undefined;
		const moved = first || !sameStored(this.#transport ?? null, transport);
		if (!moved && token === this.#token && source === this.#source && clientSecretToken === this.#clientSecretToken)
			return;
		this.#source = source;
		this.#clientSecretToken = clientSecretToken;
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

	/**
	 * After the policy's judgement changed: an attempt it denies now ends, and one that captured nothing yet (held back,
	 * waiting for a move) starts over, judged again; a running attempt it still admits goes on.
	 */
	judgedChanged(): void {
		const captured = this.#captured;
		if (captured === undefined || runBlock(this.#parts.judged.value, captured) !== undefined) this.restart();
	}

	/** Throws (`forbidden`) unless the policy lets the attempt that captured `captured` run now. */
	#admit(captured: ThingRuns): void {
		const block = runBlock(this.#parts.judged.value, captured);
		if (block !== undefined) throw policyRefusal(McpServerKind.name, block);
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
	async call(tool: string, args: Record<string, unknown>, ctx: Ctx<PiRoamPrincipal>): Promise<unknown> {
		const live = this.#live;
		const captured = this.#captured;
		if (captured !== undefined) this.#admit(captured);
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
			throw shownError(error);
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
		const captured = runsOfTransport(transport);
		const denied = runBlock(this.#parts.judged.value, captured);
		if (denied !== undefined) {
			// Nothing runs while the policy denies it: the judgement's next change ends this wait.
			this.#parts.status.set({ kind: "failed", problem: { message: blockMessage(denied), details: denied.reason } });
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		this.#captured = captured;
		// The source's sign-in changing (out, in, another one) ends the attempt whenever it comes: the next asks it
		// again.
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
			const settings = await this.#client(transport, context);
			// Ended while the secret was read: what is followed now (another sign-in) never goes to this attempt's
			// address.
			context.abortSignal?.throwIfAborted();
			opened = this.#open(transport, settings, context);
			client = new McpClient(CLIENT);
			this.#admit(captured);
			connecting = owned(client.connect(opened.transport));
			await awaitWithContext(connecting, context);
			this.#admit(captured);
			const since = performance.now();
			const live = client;
			try {
				await followTools(live, STATELESS_PROTOCOL_VERSION, (listing) => this.#listed(live, listing), context);
			} finally {
				lasted = performance.now() - since;
			}
			outcome = { kind: "ended" };
		} catch (error) {
			outcome = { kind: "failed", error };
		} finally {
			this.#live = undefined;
			this.#captured = undefined;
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
		const refusal = outcome.kind === "failed" ? refusalOf(outcome.error, transport) : undefined;
		if (outcome.kind === "failed" && (refusal !== undefined || asksSignIn(outcome.error))) {
			if (await this.#moved(transport, context)) return FIRST_PAUSE_MS;
			// A client refused keeps its sign-in: the right secret connects again (its change ends this wait), no retry
			// would.
			const message =
				this.#source !== ""
					? (source?.signedOut ?? messages.message("sourceGoneProblem"))
					: messages.message(refusal ?? (this.#token === "" ? "signInNeeded" : "signInAgainNeeded"));
			status.set({ kind: "signIn", problem: { message, details: wordsOf(shownError(outcome.error)) } });
			// A source's sign-in changing ends the wait (its watch above); a sign-in of the server's own, a restart.
			await untilAborted(context);
			return FIRST_PAUSE_MS;
		}
		const stderr = opened?.stderr() ?? "";
		const problem =
			outcome.kind === "failed"
				? problemOf(shownError(outcome.error), transport.kind, stderr, SERVER_ERRORS)
				: closedProblem(stderr);
		status.set({ kind: "failed", problem });
		// Ended early (`reconnect`, a new transport, the object's end): the next attempt starts at once.
		return pauseAfter(lasted, pause, context);
	}

	/** Takes a listing of `client`, connected: its tools and instructions, and calls may go to it (while admitted). */
	#listed(client: McpClient, { tools, instructions, check }: Listing): void {
		const captured = this.#captured;
		if (captured === undefined || runBlock(this.#parts.judged.value, captured) !== undefined) return;
		this.#parts.tools.set(tools);
		this.#parts.instructions.set(instructions);
		this.#live = { client, check };
		this.#parts.status.set(CONNECTED);
	}

	/**
	 * Whether the sign-in source followed signs in at another address than `transport`'s now (a sign-in at another
	 * gateway): then the server is asked to move there (`McpSignIns` follows its source: a move skipped while it wasn't
	 * live, or refused by device policy, is asked again here), and this waits, saying so, until the store's change ends
	 * the attempt or the source changes again (back to this address, signed out): its token never goes to the old address.
	 */
	async #moved(transport: NonNullable<Stored>, context: Context): Promise<boolean> {
		const source = this.#sourceEntry();
		const url = source?.url();
		if (source === undefined || transport.kind !== "http" || url === undefined || url === transport.url) return false;
		const { refusedMoves } = this.#parts;
		const refusal = refusedMoves.value[this.#parts.server];
		// Its move refused by device policy: said so (it stays here until the policy or the source changes); else moving.
		this.#parts.status.set(
			refusal === undefined
				? { kind: "connecting", problem: { message: messages.message("movingToSource"), details: "" } }
				: { kind: "failed", problem: refusal },
		);
		void this.#parts.follow(context).catch((error: unknown) => {
			if (context.abortSignal?.aborted !== true)
				reportError(`mcp: ${this.#parts.server} couldn't follow its source`, error, context);
		});
		// Its source changing, or a refusal told or withdrawn: judged again.
		const { context: round, cancel } = withCancel(context);
		try {
			await Promise.race([changed(source.changes, round), changed(refusedMoves, round)]);
		} finally {
			cancel();
		}
		return true;
	}

	/** The sign-in source followed, while it is there. */
	#sourceEntry(): McpSignInSource | undefined {
		return this.#source === "" ? undefined : this.#parts.sources.value.get(this.#source);
	}

	/** The client a refresh of `transport`'s sign-in uses, the one that signed in (none to read without a sign-in). */
	async #client(transport: NonNullable<Stored>, context: Context): Promise<ClientSettings> {
		if (this.#token === "" || this.#source !== "") return {};
		const { secrets, server } = this.#parts;
		return clientSettings(secrets, server, { transport, clientSecretToken: this.#clientSecretToken }, context);
	}

	/**
	 * A transport for one connect to `transport`: over HTTP, with the sign-in's tokens when there is one, refreshed as
	 * `client` (its store writing Secrets under a context of its own: a refresh the attempt's end interrupts still
	 * saves, and the attempt waits for it); a program started in its folder, else in This device's home.
	 */
	#open(transport: NonNullable<Stored>, client: ClientSettings, context: Context): Opened {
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
					settings: () => client,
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
}

/** Whether `a` and `b` are the same stored transport (none, or the same one field by field). */
function sameStored(a: Stored, b: Stored): boolean {
	return a === null || b === null ? a === b : sameTransport(a, b);
}

/** Whether `error` says the server asks for a sign-in: HTTP 401 without one, or one no refresh renews. */
function asksSignIn(error: unknown): boolean {
	return error instanceof McpAuthRequiredError || error instanceof McpOAuthAuthorizationRequiredError;
}

/**
 * Why no retry helps after `error`, a refresh of the sign-in at `transport` refused: the message to say, the person's
 * own client being wrong (its ID or secret) or the sign-in being over; `undefined`: neither, a failure to try again. By
 * OAuth's codes and the service's own (`services.ts`).
 */
function refusalOf(error: unknown, transport: NonNullable<Stored>): "clientRefused" | "signInAgainNeeded" | undefined {
	if (!(error instanceof OAuthError) || transport.kind !== "http") return undefined;
	const { code } = error;
	const refusals: { readonly client: readonly string[]; readonly passing: readonly string[] } =
		serviceOf(transport.url)?.refusals ?? NO_REFUSALS;
	if (PASSING.has(code) || refusals.passing.includes(code)) return undefined;
	const client = CLIENT_REFUSED.has(code) || refusals.client.includes(code);
	return client && clientIdOf(transport) !== "" ? "clientRefused" : "signInAgainNeeded";
}

/** No codes beside OAuth's. */
const NO_REFUSALS = { client: [], passing: [] };

/** OAuth's codes for a client refused (RFC 6749 section 5.2). */
const CLIENT_REFUSED: ReadonlySet<string> = new Set(["invalid_client", "unauthorized_client"]);

/** Codes of a server that may answer otherwise the next time. */
const PASSING: ReadonlySet<string> = new Set(["server_error", "temporarily_unavailable", "slow_down"]);

/**
 * `error` as a problem's details and a failed call may show it (to every reader, the agents too): an authorization
 * server's refusal by its code only, as its words may echo what a refresh sent (the refresh token, the client's
 * secret).
 */
function shownError(error: unknown): unknown {
	return error instanceof OAuthError ? new Error(`the sign-in's refresh was refused (${error.code})`) : error;
}

/** `error`'s own words. */
function wordsOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
