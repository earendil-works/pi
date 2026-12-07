// A session's worker uploads its store through the server's `SessionBackup`: a slot's body sent in chunks of at most
// `CHUNK_BYTES` (Chord carries bytes only as whole method arguments), streamed on to the target as they arrive (the
// relay, `uploads.ts`). A worker only uploads its own store, or its copy (`copyName`), which the server names from the
// worker's principal. Ported from p2's backup (`apps/p2/plugins/backup/chunked-remote.ts`), with copies.

import { type Context, type Ctx, invalid, type P4Principal, type Reference } from "@earendil-works/p4/v1";
import type { PutBatchResult, SessionSyncUploader, SyncBody } from "@earendil-works/p4/v1/worker";
import { CHUNK_BYTES, type CopyId, type SessionBackup } from "./contract.ts";

/** Runs `fn` with the server's `SessionBackup`, as the worker (a root of the worker's own under `context`). */
export type WithRemote = <T>(
	fn: (remote: Reference<typeof SessionBackup>, ctx: Ctx<P4Principal>) => Promise<T>,
	context: Context,
) => Promise<T>;

/** A worker's uploads of its own store, its session `name` (the uploader passes it as the session ID). */
export class ChunkedRemote implements SessionSyncUploader {
	readonly #name: string;
	readonly #with: WithRemote;

	constructor(name: string, withRemote: WithRemote) {
		this.#name = name;
		this.#with = withRemote;
	}

	// Async: a refused name rejects the returned promise, as every other failure does, instead of throwing at the call.
	async putBatch(
		sessionId: string,
		after: number,
		to: number,
		_device: string,
		body: SyncBody,
		context: Context,
		options: { readonly archive?: boolean } = {},
	): Promise<PutBatchResult> {
		const copy = this.#copyOf(sessionId);
		return this.#with(async (remote, ctx) => {
			const slot = { after, to, ...(options.archive === true ? { archive: true } : {}) };
			const begun = await remote.begin(copy === undefined ? slot : { ...slot, copy }, ctx);
			if (begun.kind === "result") return begun.result;
			const { upload } = begun;
			try {
				for await (const chunk of chunks(body)) await remote.append({ upload, bytes: chunk }, ctx);
			} catch (error) {
				// The body could not be read or sent: the server drops what it has; the upload is retried from the start.
				await remote.abort({ upload }, ctx);
				throw error;
			}
			return remote.finish({ upload }, ctx);
		}, context);
	}

	/** The copy `sessionId` names (`copyName`), `undefined` for the store itself; another session's name is refused. */
	#copyOf(sessionId: string): CopyId | undefined {
		if (sessionId === this.#name) return undefined;
		// The name's tail is a copy's id (`copyName`), read back as one; `begin` checks it against its schema.
		if (sessionId.startsWith(`${this.#name}.`)) return sessionId.slice(this.#name.length + 1) as CopyId;
		throw invalid("args", `backup: a worker uploads only its own store, not ${sessionId}`);
	}
}

/** `body` as chunks of at most `CHUNK_BYTES`, read as they are sent. */
async function* chunks(body: SyncBody): AsyncGenerator<Uint8Array> {
	let pending: Uint8Array[] = [];
	let size = 0;
	for await (const part of body) {
		let at = 0;
		while (at < part.length) {
			const take = Math.min(part.length - at, CHUNK_BYTES - size);
			pending.push(part.subarray(at, at + take));
			size += take;
			at += take;
			if (size === CHUNK_BYTES) {
				yield joined(pending, size);
				pending = [];
				size = 0;
			}
		}
	}
	if (size > 0) yield joined(pending, size);
}

function joined(parts: readonly Uint8Array[], size: number): Uint8Array {
	if (parts.length === 1 && parts[0]!.length === size) return parts[0]!;
	const out = new Uint8Array(size);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
