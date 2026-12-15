// A DevTools session of its own on a host's heap (a page's, or a Node process's inspector): garbage collection, an
// evaluation, and a heap snapshot streamed to a file. A second session beside the test driver's: no `Runtime.enable`
// here (an enabled Runtime keeps the arguments of every console call alive, and DevTools' console would keep what it
// shows), so what this session sees is what the host's own code holds.

import { createWriteStream } from "node:fs";

/** One DevTools socket: commands by id; heap snapshot chunks to the open stream. */
export class DevToolsHeap {
	readonly #socket: WebSocket;
	readonly #pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
	#next = 0;
	#chunk: ((text: string) => void) | undefined;

	private constructor(socket: WebSocket) {
		this.#socket = socket;
		socket.addEventListener("message", (event) => this.#received(JSON.parse(String(event.data))));
		socket.addEventListener("close", () => {
			for (const waiting of this.#pending.values()) waiting.reject(new Error("DevToolsHeap: the socket closed"));
			this.#pending.clear();
		});
	}

	/** Opens a session on the DevTools socket at `url`. */
	static async open(url: string): Promise<DevToolsHeap> {
		const socket = new WebSocket(url);
		await new Promise<void>((resolve, reject) => {
			socket.addEventListener("open", () => resolve(), { once: true });
			socket.addEventListener("error", () => reject(new Error(`DevToolsHeap: ${url} did not open`)), { once: true });
		});
		return new DevToolsHeap(socket);
	}

	/** One command, its answer. */
	call(method: string, params: object = {}): Promise<unknown> {
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			this.#pending.set(id, { resolve, reject });
			this.#socket.send(JSON.stringify({ id, method, params }));
		});
	}

	/** Evaluates `expression` in the host's global scope; answers its value (by value). */
	async evaluate<T>(expression: string): Promise<T> {
		const answer = (await this.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as {
			readonly result: { readonly value?: unknown };
			readonly exceptionDetails?: { readonly text: string; readonly exception?: { readonly description?: string } };
		};
		if (answer.exceptionDetails !== undefined) {
			throw new Error(
				`DevToolsHeap: ${answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text}`,
			);
		}
		return answer.result.value as T;
	}

	/**
	 * Collects garbage `rounds` times, a turn of the host's event loop apart (a `WeakRef` read in a turn keeps its target
	 * to the turn's end, and finalizers run between turns).
	 */
	async collect(rounds = 4): Promise<void> {
		for (let round = 0; round < rounds; round++) {
			await this.call("HeapProfiler.collectGarbage");
			await this.evaluate("new Promise((resolve) => setTimeout(resolve, 0))");
		}
	}

	/** Writes a heap snapshot of the host to `path` (collected first, as DevTools takes one). */
	async snapshot(path: string): Promise<void> {
		const file = createWriteStream(path);
		this.#chunk = (text) => file.write(text);
		try {
			await this.call("HeapProfiler.takeHeapSnapshot", { reportProgress: false, captureNumericValue: false });
		} finally {
			this.#chunk = undefined;
			await new Promise<void>((resolve, reject) =>
				file.end((error?: Error | null) => (error ? reject(error) : resolve())),
			);
		}
	}

	/** Closes the session. */
	close(): void {
		this.#socket.close();
	}

	#received(message: {
		readonly id?: number;
		readonly method?: string;
		readonly params?: { readonly chunk?: string };
		readonly result?: unknown;
		readonly error?: { readonly message: string };
	}): void {
		if (message.method === "HeapProfiler.addHeapSnapshotChunk") {
			this.#chunk?.(message.params?.chunk ?? "");
			return;
		}
		if (message.id === undefined) return;
		const waiting = this.#pending.get(message.id);
		this.#pending.delete(message.id);
		if (message.error !== undefined) waiting?.reject(new Error(`DevToolsHeap: ${message.error.message}`));
		else waiting?.resolve(message.result);
	}
}

/**
 * Records the DevTools page sockets this process opens from now on (the test driver's, `Browser`): wraps the global
 * `WebSocket` so a later session can open beside the driver's on the same page. Answers the URLs seen, in order.
 */
export function recordPageSockets(): readonly string[] {
	const seen: string[] = [];
	const Original = globalThis.WebSocket;
	globalThis.WebSocket = class extends Original {
		constructor(url: string | URL, protocols?: string | string[]) {
			super(url, protocols);
			if (String(url).includes("/devtools/page/")) seen.push(String(url));
		}
	} as typeof WebSocket;
	return seen;
}
