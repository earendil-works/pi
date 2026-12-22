import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { stripVTControlCharacters } from "node:util";

/** Frame types (docs/protocol.md). */
const REQUEST = 1;
const RESULT = 2;
const ERROR = 3;
const EVENT = 4;
const CANCEL = 5;
const PING = 6;

const MAX_FRAME = 16 * 1024 * 1024;
const PING_INTERVAL_MS = 5000;
/**
 * The daemon pings every five seconds; this much silence after its `hello` means the connection is gone. Before `hello`,
 * only `START_TIMEOUT_MS` applies: a daemon may take longer than this to start (a VM booting without KVM, say).
 */
const SILENCE_LIMIT_MS = 30_000;
/** How long starting the daemon and its `hello` may take. */
const START_TIMEOUT_MS = 60_000;
/**
 * How long a closed connection's daemon has on Windows to end what its commands started and exit before it is
 * terminated. Elsewhere `kill` sends `SIGTERM`, on which the daemon does the same; Windows has no such signal.
 */
const STOP_GRACE_MS = 2000;
/**
 * How long an aborted request waits for the daemon's answer to its cancel before it settles as aborted on its own. A live
 * daemon answers within a round trip, with its own result (an `exec`'s spill file); a connection that died unnoticed (a
 * rebooting host) would otherwise hold the request until the keepalive gives up.
 */
const ABORT_GRACE_MS = 1000;
/** How much stderr a startup error shows: short, because a tool error can reach the model. */
const STDERR_TAIL_CHARS = 2000;
const STDERR_TAIL_LINES = 20;

export type Json = Record<string, unknown>;

/** A failure reported by the daemon, with its Node-style code. */
export class RemoteError extends Error {
	readonly code: string;
	readonly path?: string;
	readonly fields: Json;

	constructor(fields: Json) {
		super(typeof fields.message === "string" ? fields.message : "Remote operation failed");
		this.name = "RemoteError";
		this.code = typeof fields.code === "string" ? fields.code : "unknown";
		if (typeof fields.path === "string") this.path = fields.path;
		this.fields = fields;
	}
}

/** What `hello` reports about the remote machine. */
export interface RemoteInfo {
	protocol: number;
	version: string;
	os: string;
	arch: string;
	home: string;
	/**
	 * Windows: the folder the user's local data is in (`LOCALAPPDATA`), as the daemon's environment says; absent on other
	 * systems and from older daemons (`remoteUploadsDir` then takes the default).
	 */
	dataHome?: string;
	tmpdir: string;
	/** Path separator: `/`, or `\\` on Windows. */
	separator: string;
	/** The daemon's working directory, where Node's `path.resolve` would fall back to `process.cwd()`. */
	cwd: string;
	/** Windows: per-drive working directories (`C:` → `C:\\work`) of the `=C:` variables. */
	driveCwds: Record<string, string>;
	pid: number;
	/** The daemon binary's full path, which starts its other modes (`openHttp`); absent from older daemons. */
	exe?: string;
	/** Operations added to protocol 1 that this daemon supports, such as `listFiles`; absent from older daemons. */
	features?: string[];
}

/**
 * Node's names for the daemon's system and architecture, which `hello` reports in Rust's spelling: `windows` is
 * `win32`, `macos` is `darwin`, `x86_64` is `x64`, `aarch64` is `arm64`, so they compare with `process.platform` and
 * `process.arch`. Other names are kept.
 */
export function nodePlatform(info: Pick<RemoteInfo, "os" | "arch">): { platform: string; arch: string } {
	const platforms: Record<string, string> = { windows: "win32", macos: "darwin" };
	const archs: Record<string, string> = { x86_64: "x64", aarch64: "arm64", x86: "ia32" };
	return { platform: platforms[info.os] ?? info.os, arch: archs[info.arch] ?? info.arch };
}

/** What a transport tells its connection; nothing after `end`. */
export interface TransportEvents {
	/**
	 * Bytes from the daemon as `pi-env serve` writes them to stdout: its sync line `PI-ENV <token>\n` (anything before it
	 * is logged as noise), then frames. Chunk boundaries carry no meaning.
	 */
	data(chunk: Uint8Array): void;
	/** Diagnostic text (the daemon's stderr); the end of what arrives before `hello` is part of a failed start's error. */
	log(text: string): void;
	/** The stream ended: a message (the connection counts as lost) or the error to fail with. */
	end(reason: string | RemoteError): void;
}

/** A byte stream to one daemon, as its stdin and stdout are for `pi-env serve --token <token>`. */
export interface Transport {
	/** Bytes to the daemon: frames, as on its stdin. */
	write(data: Uint8Array): void;
	/**
	 * Ends the stream, as on stdin EOF. Kept terminals detach; other programs stop. A promise resolves once the stream
	 * is gone (a daemon's process exited, say): `Connection.close` waits for it.
	 */
	close(): void | Promise<void>;
}

export type ConnectionOptions = (
	| {
			/**
			 * Command that starts the daemon, before its `serve --token <hex>` arguments, e.g. `["ssh", "-T", "--", "host",
			 * "~/.local/share/pi/tools/pi-env"]`. A function computes it at each start (detecting and deploying first, for
			 * example); its failure fails that start, and the next request tries again. Its `signal` aborts when the
			 * connection closes: what it runs then stops, and it settles once that is gone.
			 */
			command: readonly string[] | ((signal: AbortSignal) => Promise<readonly string[]>);
			transport?: undefined;
	  }
	| {
			/**
			 * Opens the byte stream to a daemon serving `token` (a relayed channel, say) instead of starting a command; its
			 * events may begin once it resolved. A rejection fails that start, and the next request tries again. Its
			 * `signal` aborts when the connection closes, as for `command`.
			 */
			transport: (token: string, events: TransportEvents, signal: AbortSignal) => Promise<Transport>;
			command?: undefined;
	  }
) & {
	/** Receives the daemon's and the transport's diagnostic output. */
	onLog?: (text: string) => void;
};

export interface Reply {
	json: Json;
	payload: Uint8Array;
	/** The daemon session that answered; handles from it are only valid while it lives. */
	session: number;
}

type Pending = {
	resolve: (value: Reply) => void;
	reject: (error: Error) => void;
	onEvent?: (json: Json, payload: Uint8Array) => void;
};

export interface RequestOptions {
	payload?: Uint8Array;
	/**
	 * Aborting while the connection starts rejects at once with code `aborted` (the start goes on for other requests);
	 * after the request was sent, it sends `cancel`, and the request settles with the daemon's result or error, or with
	 * code `aborted` if the daemon does not answer within a second.
	 */
	signal?: AbortSignal;
	/** Progress events of the request, such as `exec` output. */
	onEvent?: (json: Json, payload: Uint8Array) => void;
	/** The request's id and session, for `kill`. */
	onStart?: (id: number, session: number) => void;
	/**
	 * Only run in this daemon session, for requests on handles it opened. After the connection was lost and started
	 * again, such requests fail instead of reaching a daemon that never opened the handle.
	 */
	session?: number;
}

/** Lone surrogates become U+FFFD, as Node encodes strings for system calls. */
function wellFormed(_key: string, value: unknown): unknown {
	return typeof value === "string" ? value.toWellFormed() : value;
}

function frame(type: number, id: number, json: Json, payload: Uint8Array = new Uint8Array(0)): Buffer {
	const body = Buffer.from(JSON.stringify(json, wellFormed), "utf8");
	const header = Buffer.alloc(13);
	header.writeUInt32BE(9 + body.length + payload.length, 0);
	header.writeUInt8(type, 4);
	header.writeUInt32BE(id, 5);
	header.writeUInt32BE(body.length, 9);
	return Buffer.concat([header, body, payload]);
}

/** The connection failed or ended; a request may succeed once it is started again. */
function lost(message: string): RemoteError {
	return new RemoteError({ code: "unknown", message, lost: true });
}

/** Whether an error means the connection was lost, not that the daemon refused the request. */
export function isConnectionLost(error: unknown): boolean {
	return error instanceof RemoteError && error.fields.lost === true;
}

function closed(): RemoteError {
	return new RemoteError({ code: "unknown", message: "Connection closed" });
}

function aborted(): RemoteError {
	return new RemoteError({ code: "aborted", message: "aborted" });
}

/** `promise`, or a rejection with code `aborted` as soon as `signal` aborts; `promise` itself goes on. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === undefined) return promise;
	if (signal.aborted) return Promise.reject(aborted());
	return new Promise((resolve, reject) => {
		const onAbort = () => reject(aborted());
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
	});
}

/**
 * `message` plus the last lines of `stderr`. The remote machine wrote that text, so terminal escapes and control
 * characters are removed.
 */
function withStderr(message: string, stderr: string): string {
	let text = "";
	for (const char of stripVTControlCharacters(stderr.replace(/\r\n?/g, "\n"))) {
		const code = char.charCodeAt(0);
		if (char === "\n" || char === "\t" || (code >= 0x20 && (code < 0x7f || code > 0x9f))) text += char;
	}
	const lines = text
		.split("\n")
		.map((line) => line.trimEnd())
		.filter((line) => line !== "");
	if (lines.length === 0) return message;
	return `${message}\nremote stderr:\n${lines.slice(-STDERR_TAIL_LINES).join("\n")}`;
}

/** One running daemon. */
class Session {
	readonly id: number;
	/** Set once the transport is open, before anything is written. */
	transport: Transport | undefined;
	readonly token: string;
	readonly pending = new Map<number, Pending>();
	/** Received bytes not yet parsed, without concatenating on every chunk. */
	chunks: Buffer[] = [];
	buffered = 0;
	synced = false;
	lastSeen = Date.now();
	timer: ReturnType<typeof setInterval> | undefined;
	live = true;
	stderrTail = "";

	constructor(id: number, token: string) {
		this.id = id;
		this.token = token;
	}

	/** The first `length` buffered bytes as one buffer, without consuming them. */
	peek(length: number): Buffer {
		if (this.chunks[0]!.length < length) {
			this.chunks = [Buffer.concat(this.chunks)];
		}
		return this.chunks[0]!.subarray(0, length);
	}

	consume(length: number): void {
		this.buffered -= length;
		while (length > 0) {
			const first = this.chunks[0]!;
			if (first.length <= length) {
				this.chunks.shift();
				length -= first.length;
			} else {
				this.chunks[0] = first.subarray(length);
				length = 0;
			}
		}
	}
}

/**
 * One connection to a pi-env daemon: started lazily on the first request and started again after it is lost. Requests
 * in flight when it is lost fail with code `unknown`; for mutations their outcome is then unknown.
 */
export class Connection {
	readonly #options: ConnectionOptions;
	#session: Session | undefined;
	#ready: Promise<{ info: RemoteInfo; session: Session }> | undefined;
	#sessions = 0;
	#nextId = 1;
	#closed = false;
	/** Aborted by `close`: a start in flight stops. */
	readonly #life = new AbortController();
	/** The transports closed and not gone yet, as far as they tell (`Transport.close`). */
	readonly #closing = new Set<Promise<void>>();

	constructor(options: ConnectionOptions) {
		this.#options = options;
	}

	/**
	 * Connect if needed and return what the daemon reported about its machine. Aborting `signal` stops waiting for the
	 * start (code `aborted`), not the start itself.
	 */
	async info(signal?: AbortSignal): Promise<RemoteInfo> {
		return (await untilAborted(this.#connect(), signal)).info;
	}

	/** Connect if needed and return the live session's id. */
	async session(): Promise<number> {
		return (await this.#connect()).session.id;
	}

	async request(op: string, json: Json, options: RequestOptions = {}): Promise<Reply> {
		if (options.session !== undefined) {
			const current = this.#session;
			if (current === undefined || current.id !== options.session || !current.live) {
				throw lost("pi-env connection lost");
			}
			return this.#send(current, op, json, options);
		}
		const { session } = await untilAborted(this.#connect(), options.signal);
		return this.#send(session, op, json, options);
	}

	/**
	 * Stop the daemon. Kept terminals detach; use `closeTerminal` to end them. Resolves once a start in flight stopped
	 * (`command`'s and `transport`'s signal) and every transport is gone, as far as it tells (`Transport.close`).
	 */
	async close(): Promise<void> {
		this.#closed = true;
		this.#life.abort();
		if (this.#session) this.#teardown(this.#session, closed());
		await this.#ready?.catch(() => {});
		await Promise.all(this.#closing);
	}

	/** Kill one `exec` without aborting it. */
	kill(id: number, session: number): void {
		const current = this.#session;
		if (current?.id === session && current.live) this.#write(current, frame(CANCEL, id, { mode: "kill" }));
	}

	#connect(): Promise<{ info: RemoteInfo; session: Session }> {
		if (this.#closed) return Promise.reject(closed());
		if (this.#ready === undefined) {
			const ready = this.#start();
			this.#ready = ready;
			// A failed start is not remembered: the next request tries again.
			ready.catch(() => {
				if (this.#ready === ready) this.#ready = undefined;
			});
		}
		return this.#ready;
	}

	#send(session: Session, op: string, json: Json, options: RequestOptions): Promise<Reply> {
		if (!session.live) return Promise.reject(lost("pi-env connection lost"));
		const id = this.#nextId++;
		return new Promise((resolve, reject) => {
			let grace: ReturnType<typeof setTimeout> | undefined;
			const onAbort = () => {
				this.#write(session, frame(CANCEL, id, {}));
				grace = setTimeout(() => {
					// Unanswered: a late answer finds no pending request and is dropped.
					if (session.pending.get(id) !== pending) return;
					session.pending.delete(id);
					pending.reject(aborted());
				}, ABORT_GRACE_MS);
			};
			const done = () => {
				clearTimeout(grace);
				options.signal?.removeEventListener("abort", onAbort);
			};
			const pending: Pending = {
				resolve: (value) => {
					done();
					resolve(value);
				},
				reject: (error) => {
					done();
					reject(error);
				},
				...(options.onEvent ? { onEvent: options.onEvent } : {}),
			};
			session.pending.set(id, pending);
			options.signal?.addEventListener("abort", onAbort, { once: true });
			options.onStart?.(id, session.id);
			this.#write(session, frame(REQUEST, id, { ...json, op }, options.payload));
			if (options.signal?.aborted) onAbort();
		});
	}

	#write(session: Session, data: Buffer): void {
		if (session.live) session.transport?.write(data);
	}

	async #start(): Promise<{ info: RemoteInfo; session: Session }> {
		const token = randomBytes(16).toString("hex");
		const session = new Session(++this.#sessions, token);
		let ready = false;
		let fail: (error: Error) => void = () => {};
		const failed = new Promise<never>((_resolve, reject) => {
			fail = reject;
		});
		failed.catch(() => {});
		const events: TransportEvents = {
			data: (chunk) => this.#onData(session, Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)),
			log: (text) => {
				if (!ready) session.stderrTail = (session.stderrTail + text).slice(-STDERR_TAIL_CHARS);
				this.#options.onLog?.(text);
			},
			end: (reason) => {
				const error = typeof reason === "string" ? lost(reason) : reason;
				if (ready) this.#teardown(session, error);
				else fail(error);
			},
		};
		const option = this.#options;
		try {
			if (option.transport !== undefined)
				session.transport = await option.transport(token, events, this.#life.signal);
			else {
				const command =
					typeof option.command === "function" ? await option.command(this.#life.signal) : option.command;
				if (this.#closed) throw closed();
				session.transport = spawnTransport(command, token, events, () => ready);
			}
		} catch (error) {
			if (this.#closed) throw closed();
			// A transport's own errors stand; anything else failing the start is a spawn error the next request retries.
			if (error instanceof RemoteError && (option.transport !== undefined || error.code === "spawn_error"))
				throw error;
			const message = error instanceof Error ? error.message : String(error);
			throw new RemoteError({ code: "spawn_error", message, lost: true });
		}
		if (this.#closed) {
			this.#closeTransport(session.transport);
			throw closed();
		}
		this.#session = session;
		const startTimer = setTimeout(
			() => fail(lost(`pi-env did not answer within ${START_TIMEOUT_MS / 1000} s`)),
			START_TIMEOUT_MS,
		);
		session.timer = setInterval(() => {
			this.#write(session, frame(PING, 0, {}));
			if (ready && Date.now() - session.lastSeen > SILENCE_LIMIT_MS) {
				this.#teardown(session, lost("pi-env connection timed out"));
			}
		}, PING_INTERVAL_MS);
		session.timer.unref();
		try {
			const { json } = await Promise.race([this.#send(session, "hello", { protocol: 1 }, {}), failed]);
			if (json.protocol !== 1) throw lost(`Unsupported protocol ${json.protocol}`);
			ready = true;
			session.stderrTail = "";
			return { info: json as unknown as RemoteInfo, session };
		} catch (error) {
			// Add the captured stderr to whatever ended the start; only a pre-ready exit waits for it to drain.
			const failure =
				error instanceof RemoteError
					? new RemoteError({ ...error.fields, message: withStderr(error.message, session.stderrTail) })
					: error instanceof Error
						? error
						: lost(String(error));
			this.#teardown(session, failure);
			throw failure;
		} finally {
			clearTimeout(startTimer);
		}
	}

	#teardown(session: Session, error: Error): void {
		if (!session.live) return;
		session.live = false;
		clearInterval(session.timer);
		if (this.#session === session) {
			this.#session = undefined;
			this.#ready = undefined;
		}
		if (session.transport !== undefined) this.#closeTransport(session.transport);
		const pending = [...session.pending.values()];
		session.pending.clear();
		for (const request of pending) request.reject(error);
	}

	/** Closes `transport`, keeping its end for `close` until it is gone. */
	#closeTransport(transport: Transport): void {
		const gone = Promise.resolve(transport.close()).catch(() => {});
		this.#closing.add(gone);
		void gone.then(() => this.#closing.delete(gone));
	}

	#onData(session: Session, chunk: Buffer): void {
		if (!session.live) return;
		session.lastSeen = Date.now();
		session.chunks.push(chunk);
		session.buffered += chunk.length;
		if (!session.synced) {
			// Shell startup files may print before the daemon runs; skip everything before its sync line.
			const marker = Buffer.from(`PI-ENV ${session.token}\n`, "utf8");
			const all = session.peek(session.buffered);
			const index = all.indexOf(marker);
			if (index === -1) {
				if (session.buffered > 1024 * 1024) {
					session.consume(session.buffered - marker.length);
				}
				return;
			}
			const noise = all.subarray(0, index).toString("utf8").trim();
			if (noise !== "") this.#options.onLog?.(noise);
			session.consume(index + marker.length);
			session.synced = true;
		}
		while (session.live && session.buffered >= 4) {
			const length = session.peek(4).readUInt32BE(0);
			if (length < 9 || length > MAX_FRAME) {
				this.#teardown(session, lost("Corrupt frame from pi-env"));
				return;
			}
			if (session.buffered < 4 + length) return;
			const body = session.peek(4 + length).subarray(4);
			const type = body.readUInt8(0);
			const id = body.readUInt32BE(1);
			const jsonLength = body.readUInt32BE(5);
			let json: Json;
			try {
				if (9 + jsonLength > length) throw new Error("JSON length out of range");
				const parsed: unknown = JSON.parse(body.subarray(9, 9 + jsonLength).toString("utf8"));
				if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
					throw new Error("not an object");
				json = parsed as Json;
			} catch {
				this.#teardown(session, lost("Corrupt frame from pi-env"));
				return;
			}
			// A plain Uint8Array copy, like `NodeExecutionEnv`'s reader results, not a view of the receive buffer.
			const payload = new Uint8Array(body.subarray(9 + jsonLength));
			session.consume(4 + length);
			this.#dispatch(session, type, id, json, payload);
		}
	}

	#dispatch(session: Session, type: number, id: number, json: Json, payload: Uint8Array): void {
		const pending = session.pending.get(id);
		if (type === EVENT) {
			pending?.onEvent?.(json, payload);
			return;
		}
		if (type !== RESULT && type !== ERROR) return;
		if (pending === undefined) return;
		session.pending.delete(id);
		if (type === RESULT) pending.resolve({ json, payload, session: session.id });
		else pending.reject(new RemoteError(json));
	}
}

/**
 * The default transport: `command` with `serve --token <token>`, over its stdin and stdout. Before the daemon is ready
 * (`ready()`), its end waits for the pipes to close, so the error carries all of its stderr; after, the daemon's exit
 * ends it at once, even while a process it started keeps a pipe open.
 */
function spawnTransport(
	command: readonly string[],
	token: string,
	events: TransportEvents,
	ready: () => boolean,
): Transport {
	const [program, ...args] = command;
	if (program === undefined) throw new RemoteError({ code: "spawn_error", message: "No daemon command" });
	// Without `windowsHide` a daemon started by a process without a console (Pi's detached worker) gets a console of its
	// own, which Windows shows as a new window; with it and every stdio a pipe, libuv starts it with `CREATE_NO_WINDOW`.
	const child = spawn(program, [...args, "serve", "--token", token], {
		stdio: ["pipe", "pipe", "pipe"],
		windowsHide: true,
	});
	child.once("error", (error) =>
		events.end(
			ready()
				? lost("pi-env connection lost")
				: new RemoteError({ code: "spawn_error", message: error.message, lost: true }),
		),
	);
	child.stdout.on("data", (chunk: Buffer) => events.data(chunk));
	child.stderr.setEncoding("utf8").on("data", (text: string) => events.log(text));
	child.on("exit", () => {
		if (ready()) events.end("pi-env connection lost");
	});
	child.once("close", (code) =>
		events.end(ready() ? "pi-env connection lost" : `pi-env exited with code ${code} before it was ready`),
	);
	child.stdin.on("error", () => {});
	// Gone once the process exited; one that never started is gone already.
	const exited = new Promise<void>((resolve) => {
		child.once("exit", () => resolve());
		child.once("error", () => {
			if (child.pid === undefined) resolve();
		});
	});
	return {
		write: (data) => child.stdin.write(data),
		close: () => {
			// The end of its input stops the daemon as `SIGTERM` does.
			child.stdin.end();
			if (process.platform === "win32") {
				const stop = setTimeout(() => child.kill(), STOP_GRACE_MS);
				void exited.then(() => clearTimeout(stop));
			} else {
				child.kill();
			}
			return exited;
		},
	};
}
