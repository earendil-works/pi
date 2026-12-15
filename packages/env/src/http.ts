import { Connection, isConnectionLost, type Json, RemoteError } from "./connection.ts";
import { openProcess, type RemoteProcess } from "./process.ts";

/** Redirects `fetch` follows before it fails, as Node's `fetch`. */
const MAX_REDIRECTS = 20;
/** A request body comes whole in one frame (16 MiB) beside its JSON. */
const MAX_BODY = 16 * 1024 * 1024 - 64 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/** Statuses whose responses have no body, which `Response` refuses one for. */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);
/** Request headers that describe the body, dropped when a redirect turns the request into a `GET`. */
const BODY_HEADERS = ["content-type", "content-length", "content-encoding", "content-language", "content-location"];
/** Request headers dropped on a redirect to another origin, as Node's `fetch` drops them. */
const CREDENTIAL_HEADERS = ["authorization", "proxy-authorization", "cookie", "host"];
/** Request headers the program writes itself: the body comes whole, with its length. */
const FRAMING_HEADERS = new Set(["content-length", "transfer-encoding"]);

export interface OpenHttpOptions {
	/** Added to the mode's environment (it inherits the machine's). */
	env?: Record<string, string>;
}

export interface MachineHttp {
	/** A standard fetch whose requests leave from the machine; init.signal cancels; init.redirect follow (default) / manual / error handled here. */
	fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
	/** Ends the program; requests in flight fail. */
	close(): void;
	/** Settles once the program has ended (closed, or the connection lost). */
	readonly ended: Promise<void>;
}

export interface ConnectionFetch {
	/** A standard fetch whose requests leave from the connection's machine, as `MachineHttp.fetch`. */
	fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
	/** Ends the program; requests in flight fail, later ones too. */
	close(): void;
}

/**
 * A `fetch` from the connection's machine, as a client normally uses it: it opens `pi-env http` (`openHttp`) at the
 * first request, and opens it again for the next request after the program ended or a request failed as lost (the
 * connection itself starts its daemon again as it does for every request). A request that failed is never sent again:
 * its outcome is the caller's to judge. `close()` ends the program.
 */
export function connectionFetch(connection: Connection, options: OpenHttpOptions = {}): ConnectionFetch {
	let current: Promise<MachineHttp> | undefined;
	let closed = false;
	// A program forgotten after it ended or failed a request as lost is closed too, which releases its connection
	// (and ends it, should it still run).
	const forget = (opening: Promise<MachineHttp>) => {
		if (current === opening) current = undefined;
		void opening.then(
			(http) => http.close(),
			() => {},
		);
	};
	const program = (): Promise<MachineHttp> => {
		if (current !== undefined) return current;
		const opening = openHttp(connection, options);
		current = opening;
		opening.then(
			(http) => http.ended.then(() => forget(opening)),
			() => forget(opening),
		);
		return opening;
	};
	return {
		fetch: async (input, init) => {
			if (closed) throw new RemoteError({ code: "unknown", message: "Closed" });
			const request = new Request(input, init);
			const opening = program();
			const http = await untilAborted(opening, request.signal);
			try {
				return await http.fetch(request);
			} catch (error) {
				if (isConnectionLost(error)) forget(opening);
				throw error;
			}
		},
		close: () => {
			closed = true;
			void current?.then(
				(http) => http.close(),
				() => {},
			);
			current = undefined;
		},
	};
}

/** `promise`, or a rejection with `signal`'s reason as soon as it aborts; `promise` itself goes on. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise((resolve, reject) => {
		const onAbort = () => reject(signal.reason);
		signal.addEventListener("abort", onAbort, { once: true });
		promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
	});
}

/**
 * Starts `pi-env http` on the connection's machine (the binary `hello` names as `exe`) through `openProcess`, as a
 * nested Connection over its stdio.
 *
 * Requests leave from that machine (docs/http.md), so servers only it reaches (its `localhost`, a VPN it is in) answer.
 * Once the program ended, requests fail as on a lost connection (`isConnectionLost`): open it again, as
 * `connectionFetch` does. A daemon without
 * `exe` in `hello`, or without the `process` feature, fails with code `not_supported`.
 */
export async function openHttp(connection: Connection, options: OpenHttpOptions = {}): Promise<MachineHttp> {
	const info = await connection.info();
	const exe = info.exe;
	if (exe === undefined || !info.features?.includes("process")) {
		throw new RemoteError({
			code: "not_supported",
			message: "The pi-env daemon cannot start pi-env http; update it",
		});
	}
	const ended = Promise.withResolvers<void>();
	let over = false;
	let program: RemoteProcess | undefined;
	const http = new Connection({
		transport: async (token, events) => {
			// One program per `openHttp`: after it ended, the caller opens another.
			if (program !== undefined || over) throw programEnded();
			const decoder = new TextDecoder();
			const started = await openProcess(connection, {
				cwd: info.cwd,
				argv: [exe, "http", "--token", token],
				...(options.env === undefined ? {} : { env: options.env }),
				inheritEnv: true,
				onStdout: (bytes) => events.data(bytes),
				onStderr: (bytes) => events.log(decoder.decode(bytes, { stream: true })),
			});
			program = started;
			void started.exited
				.catch(() => {})
				.then(() => {
					over = true;
					events.end("pi-env http ended");
					ended.resolve();
				});
			return {
				write: (data) => started.write(data),
				close: () => {
					started.close();
					return started.exited.then(
						() => {},
						() => {},
					);
				},
			};
		},
	});
	const close = () => {
		over = true;
		void http.close();
	};
	try {
		await http.info();
	} catch (error) {
		close();
		throw error;
	}
	return {
		// Async, so an invalid input rejects as `fetch` does instead of throwing.
		fetch: async (input, init) => {
			if (over) throw programEnded();
			return fetchThrough(http, new Request(input, init));
		},
		close,
		ended: ended.promise,
	};
}

/** The error of a request after the program ended: like a lost connection, so callers open it again. */
function programEnded(): RemoteError {
	return new RemoteError({ code: "unknown", message: "pi-env http ended", lost: true });
}

/** `request` through the program, following redirects as `request.redirect` says. */
async function fetchThrough(http: Connection, request: Request): Promise<Response> {
	const signal = request.signal;
	let method = request.method;
	let url = new URL(request.url);
	const headers = new Headers(request.headers);
	// Reading a body that is a stream waits for its writer, which an abort must not.
	let body: Uint8Array | undefined =
		request.body === null ? undefined : new Uint8Array(await untilAborted(request.arrayBuffer(), signal));
	if (body !== undefined && body.length > MAX_BODY) {
		throw new RemoteError({ code: "EINVAL", message: `Request bodies are at most ${MAX_BODY} bytes` });
	}
	for (let redirects = 0; ; redirects++) {
		const response = await send(http, { method, url, headers, body, signal, redirected: redirects > 0 });
		const location = response.headers.get("location");
		if (!REDIRECT_STATUSES.has(response.status) || location === null || request.redirect === "manual") {
			return response;
		}
		await response.body?.cancel();
		const next = new URL(location, url);
		if (request.redirect === "error" || redirects >= MAX_REDIRECTS || !/^https?:$/.test(next.protocol)) {
			throw new TypeError("fetch failed", { cause: new Error(`Redirect to ${next.href} not followed`) });
		}
		const status = response.status;
		if (((status === 301 || status === 302) && method === "POST") || (status === 303 && method !== "HEAD")) {
			method = method === "HEAD" ? "HEAD" : "GET";
			body = undefined;
			for (const name of BODY_HEADERS) headers.delete(name);
		}
		if (next.origin !== url.origin) {
			for (const name of CREDENTIAL_HEADERS) headers.delete(name);
		}
		url = next;
	}
}

interface Exchange {
	method: string;
	url: URL;
	headers: Headers;
	body: Uint8Array | undefined;
	signal: AbortSignal;
	redirected: boolean;
}

/**
 * One `http` request: resolves with the response once its head arrived, its body a stream of the body events.
 * `signal` aborts it at any point: the fetch, or the body's reader, fails at once with the signal's reason. Cancelling
 * the body aborts the request too. The body flows within a window (docs/http.md): the program sends `WINDOW` bytes,
 * then only as much as this side granted with `httpCredit` as the reader took the body, so an unread body waits on the
 * machine instead of in this process's memory.
 */
function send(http: Connection, exchange: Exchange): Promise<Response> {
	const { signal } = exchange;
	if (signal.aborted) return Promise.reject(signal.reason);
	const headers: [string, string][] = [];
	for (const [name, value] of exchange.headers) {
		if (!FRAMING_HEADERS.has(name)) headers.push([name, value]);
	}
	const abort = new AbortController();
	const resolvers = Promise.withResolvers<Response>();
	// Let go of once settled: `onEvent` stays with the connection while the body flows, and through a resolving function
	// Node before 26 keeps the promise, and so the response, reachable, so a dropped response is never collected
	// (`dropped`).
	let settle: PromiseWithResolvers<Response> | undefined = resolvers;
	const resolve = (value: Response) => {
		const settling = settle;
		settle = undefined;
		settling?.resolve(value);
	};
	const reject = (reason: unknown) => {
		const settling = settle;
		settle = undefined;
		settling?.reject(reason);
	};
	let body: Body | undefined;
	let request: { id: number; session: number } | undefined;
	const onAbort = () => {
		abort.abort();
		reject(signal.reason);
		body?.fail(signal.reason);
	};
	signal.addEventListener("abort", onAbort, { once: true });
	const grant = (bytes: number) => {
		if (request === undefined) return;
		http
			.request("httpCredit", { target: request.id, bytes }, { session: request.session })
			// The request has finished meanwhile, or the connection is lost: its own result says so.
			.catch(() => {});
	};
	const onEvent = (json: Json, payload: Uint8Array) => {
		if (json.kind === "body") {
			body?.push(payload);
			return;
		}
		if (json.kind !== "head") return;
		const status = Number(json.status);
		if (status < 200 || status > 599) {
			abort.abort();
			reject(new RemoteError({ code: "EPROTO", message: `The server answered with status ${status}` }));
			return;
		}
		const empty = NULL_BODY_STATUSES.has(status) || exchange.method === "HEAD";
		body = empty ? undefined : new Body(grant, () => abort.abort());
		const result = response(body?.stream ?? null, status, json.headers, exchange);
		if (body !== undefined) dropped.register(result, { stream: body.stream, abort });
		resolve(result);
	};
	http
		.request(
			"http",
			{ method: exchange.method, url: exchange.url.href, headers },
			{
				...(exchange.body === undefined ? {} : { payload: exchange.body }),
				signal: abort.signal,
				onEvent,
				onStart: (id, session) => {
					request = { id, session };
				},
			},
		)
		.then(
			() => body?.end(),
			(error: unknown) => {
				const reason = signal.aborted ? signal.reason : error;
				reject(reason);
				body?.fail(reason);
			},
		)
		.finally(() => signal.removeEventListener("abort", onAbort));
	return resolvers.promise;
}

/**
 * Responses collected with their body untouched: their requests are cancelled, as Node's `fetch` does, or each would
 * hold one of the program's 64 places, its socket and its window until the program ends. A body someone took a reader
 * of is theirs to finish.
 */
const dropped = new FinalizationRegistry<{ stream: ReadableStream<Uint8Array>; abort: AbortController }>(
	({ stream, abort }) => {
		if (!stream.locked) abort.abort();
	},
);

/** Bytes the program may send at the start of a body, as its `credit.rs` says. */
const WINDOW = 1024 * 1024;
/** How many taken bytes this side gathers before it grants them back. */
const GRANT_STEP = WINDOW / 4;

/**
 * A response body: the body events in a queue that the reader drains. Taken bytes are granted back to the program in
 * steps, so at most `WINDOW` bytes wait here.
 */
class Body {
	readonly stream: ReadableStream<Uint8Array>;
	readonly #queue: Uint8Array[] = [];
	#controller: ReadableStreamDefaultController<Uint8Array> | undefined;
	#wake: (() => void) | undefined;
	#ended: { error?: unknown } | undefined;
	#owed = 0;

	constructor(grant: (bytes: number) => void, cancel: () => void) {
		this.stream = new ReadableStream<Uint8Array>(
			{
				start: (controller) => {
					this.#controller = controller;
				},
				pull: async (controller) => {
					while (this.#queue.length === 0 && this.#ended === undefined) {
						await new Promise<void>((wake) => {
							this.#wake = wake;
						});
					}
					const chunk = this.#queue.shift();
					if (chunk === undefined) {
						if (this.#ended?.error === undefined) controller.close();
						return;
					}
					controller.enqueue(chunk);
					this.#owed += chunk.length;
					if (this.#owed >= GRANT_STEP) {
						grant(this.#owed);
						this.#owed = 0;
					}
				},
				cancel,
			},
			// Pulled only when the reader asks: the queue above holds what arrived.
			{ highWaterMark: 0 },
		);
	}

	push(chunk: Uint8Array): void {
		this.#queue.push(chunk);
		this.#wakeReader();
	}

	end(): void {
		this.#ended ??= {};
		this.#wakeReader();
	}

	/** Fails the reader at once, also with bytes still queued. */
	fail(error: unknown): void {
		if (this.#ended !== undefined && this.#ended.error === undefined && this.#queue.length === 0) return;
		this.#ended = { error };
		this.#queue.length = 0;
		this.#controller?.error(error);
		this.#wakeReader();
	}

	#wakeReader(): void {
		const wake = this.#wake;
		this.#wake = undefined;
		wake?.();
	}
}

/** The `Response` for a head event; header lines `Headers` refuses (values outside Latin-1) are left out. */
function response(stream: ReadableStream<Uint8Array> | null, status: number, pairs: unknown, exchange: Exchange) {
	const headers = new Headers();
	for (const [name, value] of pairs as [string, string][]) {
		try {
			headers.append(name, value);
		} catch {
			// Not representable in `Headers`.
		}
	}
	const result = new Response(stream, { status, headers });
	// `Response` cannot be given these; Node's `fetch` sets them.
	Object.defineProperty(result, "url", { value: exchange.url.href });
	Object.defineProperty(result, "redirected", { value: exchange.redirected });
	return result;
}
