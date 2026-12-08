// One slot's body streamed through the server to the target (`StreamedUpload`), as its chunks arrive from the session's
// worker: the target reads each chunk before the next is sent, so the server holds at most one; an upload the worker
// stops sending to is dropped, failing the target's read so nothing is written. Ported from p2's backup
// (`apps/p2/plugins/backup/uploads.ts`), unchanged in behaviour.

import type { SessionId } from "@earendil-works/p4/v1";
import type { PutBatchResult, SyncBody } from "@earendil-works/p4/v1/server";

/** An upload whose worker sends nothing for this long is dropped (its body was abandoned). */
const UPLOAD_IDLE_MS = 60_000;

/**
 * A slot's body handed to the remote as its chunks arrive. `begin` starts the remote's `putBatch` on `#body()` and
 * waits for `ready`: the remote asked for the body's first chunk, or answered without it (`answered`). `push` hands
 * over one chunk and resolves once the remote asks for the next one (it took this one) or answered; `end` closes the
 * body and resolves with the result; `abort` fails the body, so the remote drops what it read.
 */
export class StreamedUpload {
	/** The session whose store the slot is of. */
	readonly session: SessionId;
	readonly result: Promise<PutBatchResult>;
	/** Resolves when the remote asks for the next chunk, or once it answered. */
	#asked = Promise.withResolvers<void>();
	/** The chunk the remote waits for, while it waits. */
	#waiting: PromiseWithResolvers<IteratorResult<Uint8Array>> | undefined;
	#answered = false;
	#aborted: Error | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#onIdle: (() => void) | undefined;
	#idleMs = UPLOAD_IDLE_MS;

	constructor(session: SessionId, put: (body: SyncBody) => Promise<PutBatchResult>) {
		this.session = session;
		this.result = put(this.#body());
		const settled = (): void => {
			this.#answered = true;
			this.#stopIdle();
			this.#asked.resolve();
		};
		this.result.then(settled, settled);
	}

	/** The remote asked for the body, or answered without it. */
	get ready(): Promise<void> {
		return this.#asked.promise;
	}

	/** The remote answered (`result` settled), before or while reading the body. */
	get answered(): boolean {
		return this.#answered;
	}

	/** `onIdle` runs when no chunk arrives for `idleMs` (its worker is gone); each `push` restarts the wait. */
	watch(onIdle: () => void, idleMs = UPLOAD_IDLE_MS): void {
		this.#idleMs = idleMs;
		this.#onIdle = onIdle;
		this.#restartIdle();
	}

	async push(bytes: Uint8Array): Promise<void> {
		this.#restartIdle();
		await this.#asked.promise;
		const waiting = this.#waiting;
		if (this.#answered || waiting === undefined) return;
		this.#waiting = undefined;
		this.#asked = Promise.withResolvers<void>();
		waiting.resolve({ value: bytes, done: false });
		await this.#asked.promise;
	}

	async end(): Promise<PutBatchResult> {
		this.#stopIdle();
		await this.#asked.promise;
		const waiting = this.#waiting;
		this.#waiting = undefined;
		waiting?.resolve({ value: undefined, done: true });
		return this.result;
	}

	abort(): void {
		this.#stopIdle();
		this.#aborted = new Error("The upload was aborted");
		const waiting = this.#waiting;
		this.#waiting = undefined;
		waiting?.reject(this.#aborted);
	}

	async *#body(): SyncBody {
		for (;;) {
			if (this.#aborted !== undefined) throw this.#aborted;
			this.#waiting = Promise.withResolvers<IteratorResult<Uint8Array>>();
			const item = this.#waiting.promise;
			this.#asked.resolve();
			const next = await item;
			if (next.done) return;
			yield next.value;
		}
	}

	#restartIdle(): void {
		if (this.#onIdle === undefined || this.#answered) return;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(this.#onIdle, this.#idleMs);
		this.#timer.unref();
	}

	#stopIdle(): void {
		clearTimeout(this.#timer);
		this.#timer = undefined;
	}
}
