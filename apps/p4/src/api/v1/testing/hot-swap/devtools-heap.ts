// The page's heap as the hot-swap probe reads it (`hosts.ts`): garbage collection, an evaluation and a heap snapshot
// streamed to a file, through a DevTools session of its own beside the test driver's (`pageSession`). No
// `Runtime.enable` here: an enabled Runtime keeps the arguments of every console call alive, so what this session sees
// is what the page's own code holds.

import { createWriteStream } from "node:fs";
import { type Browser, type PageSession, pageSession } from "../browser.ts";

/** The page's heap, through its own DevTools session. */
export class DevToolsHeap {
	readonly #session: PageSession;
	#chunk: ((text: string) => void) | undefined;

	private constructor(session: PageSession) {
		this.#session = session;
		session.onEvent((message) => {
			if (message.method === "HeapProfiler.addHeapSnapshotChunk") this.#chunk?.(message.params?.chunk ?? "");
		});
	}

	/** Opens a session on `browser`'s page. */
	static async open(browser: Browser): Promise<DevToolsHeap> {
		return new DevToolsHeap(await pageSession(browser));
	}

	/** One command, its answer. */
	call(method: string, params: object = {}): Promise<unknown> {
		return this.#session.call(method, params);
	}

	/** Evaluates `expression` in the page's global scope; answers its value (by value). */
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
	 * Collects garbage `rounds` times, a turn of the page's event loop apart (a `WeakRef` read in a turn keeps its target
	 * to the turn's end, and finalizers run between turns).
	 */
	async collect(rounds = 4): Promise<void> {
		for (let round = 0; round < rounds; round++) {
			await this.call("HeapProfiler.collectGarbage");
			await this.evaluate("new Promise((resolve) => setTimeout(resolve, 0))");
		}
	}

	/** Writes a heap snapshot of the page to `path` (collected first, as DevTools takes one). */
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
		this.#session.close();
	}
}
