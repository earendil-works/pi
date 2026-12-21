// The page's heap and its client's failures as the hot-swap probe reads them (`hosts.ts`, `probe.ts`): garbage
// collection, an evaluation, a heap snapshot streamed to a file, and each failure the page's Chord client reports
// (`console.error("chord page:", error)`, Chord's page default, `packages/chord/src/web/page.ts`: the plugins a load or
// reload kept on their old code, by name, or a whole update that failed), through a DevTools session of its own beside
// the test driver's (`pageSession`). Its Runtime is enabled to hear those reports; what it keeps of the console is
// dropped before every collection.

import { createWriteStream } from "node:fs";
import { type Browser, type PageSession, pageSession } from "../browser.ts";

/**
 * A failure the page's client reported: the plugins it kept on their old code, each with its error, or its whole update
 * that failed.
 */
export type PageFailure =
	| { readonly kind: "plugins"; readonly failed: readonly { readonly plugin: string; readonly error: string }[] }
	| { readonly kind: "update"; readonly error: string };

/** The page's heap and its client's failures, through its own DevTools session. */
export class DevToolsHeap {
	readonly #session: PageSession;
	#chunk: ((text: string) => void) | undefined;
	/** The client's failures heard so far, in order, each read off the reported object. */
	readonly #failures: PageFailure[] = [];
	/** The reads of reported objects under way: `failures` waits for them. */
	readonly #reading = new Set<Promise<void>>();

	private constructor(session: PageSession) {
		this.#session = session;
		session.onEvent((message) => {
			if (message.method === "HeapProfiler.addHeapSnapshotChunk") this.#chunk?.(message.params?.chunk ?? "");
			const args = message.params?.args;
			if (message.method !== "Runtime.consoleAPICalled" || message.params?.type !== "error") return;
			if (args?.[0]?.value !== "chord page:" || args[1]?.objectId === undefined) return;
			const read = this.#read(args[1].objectId).finally(() => this.#reading.delete(read));
			this.#reading.add(read);
		});
	}

	/** Opens a session on `browser`'s page, hearing its client's failures from now on. */
	static async open(browser: Browser): Promise<DevToolsHeap> {
		const heap = new DevToolsHeap(await pageSession(browser));
		await heap.call("Runtime.enable");
		return heap;
	}

	/** The client's failures from the `from`-th on, once every report heard so far was read. */
	async failures(from: number): Promise<readonly PageFailure[]> {
		while (this.#reading.size > 0) await Promise.all(this.#reading);
		return this.#failures.slice(from);
	}

	/** How many failures were heard so far (where a later `failures` starts). */
	get heard(): number {
		return this.#failures.length;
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
	 * to the turn's end, and finalizers run between turns); this session's console entries dropped first.
	 */
	async collect(rounds = 4): Promise<void> {
		await this.call("Runtime.discardConsoleEntries");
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

	/** Reads the client's report (`ClientError`) behind `objectId`, a failure if it is one, then lets the object go. */
	async #read(objectId: string): Promise<void> {
		const answer = (await this.call("Runtime.callFunctionOn", {
			objectId,
			returnByValue: true,
			functionDeclaration: `function () {
				if (this.kind === "plugins") {
					return { kind: "plugins", failed: this.failed.map((each) => ({ plugin: each.plugin, error: String(each.error) })) };
				}
				return this.kind === "update_failed" ? { kind: "update", error: String(this.error) } : null;
			}`,
		})) as { readonly result: { readonly value: PageFailure | null } };
		// Another report of the client (its messages' reports, a host error) keeps no plugin from its new code.
		if (answer.result.value !== null) this.#failures.push(answer.result.value);
		await this.call("Runtime.releaseObject", { objectId });
	}
}
