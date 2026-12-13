// Chord's session-sync remote over Radius's HTTP API (`RadiusSyncRemote`, ported from p2's `radius-remote.ts`): every
// route under `/v1/servers/{server}/sync/sessions` (radius `packages/gateway/src/session-sync/api.ts`). Radius keeps a
// user's sessions in one Durable Object per (organization, user) and each slot's body in R2; it stamps every slot with
// the calling server's id, so the server id is this Pi's backup device (both a lowercase UUID: a UUIDv7, a UUIDv4 on a
// Pi set up before) and the `device` argument is not sent. Radius's answers are wire input: each is checked before use,
// never cast.

import type { Context, JsonObject } from "@earendil-works/p4/v1";
import {
	type PutBatchResult,
	type RemoteListing,
	type SessionSyncStore,
	SYNC_PROTOCOL,
	type SyncBody,
} from "@earendil-works/p4/v1/server";

/** What a Radius sync request needs: the gateway's origin, the server id slots are stamped with, and a bearer. */
export type RadiusSyncAccess = { readonly gateway: string; readonly serverId: string; readonly token: string };

/** A page of sessions changed after a cursor (Chord's `SessionChanges`). */
type SessionChanges = Awaited<ReturnType<SessionSyncStore["sessions"]>>;

/** One slot of a listing (Chord's `BatchInfo`). */
type BatchInfo = RemoteListing["batches"][number];

/** Sessions asked per page of `sessions`. */
const PAGE_SIZE = 100;

/** The header carrying the sync rules' version (`SYNC_PROTOCOL`) on every request; Radius reads it as 0 when absent. */
const PROTOCOL_HEADER = "pi-sync-protocol";

/** Radius's error answer, as far as it could be read. */
type RadiusError = { readonly message?: string; readonly code?: string; readonly details: Record<string, unknown> };

/** Chord's session-sync remote through Radius, its access (`access`) asked before each request. */
export class RadiusSyncRemote implements SessionSyncStore {
	readonly #access: (context: Context) => Promise<RadiusSyncAccess>;
	readonly #fetch: typeof fetch;

	constructor(access: (context: Context) => Promise<RadiusSyncAccess>, fetchImpl: typeof fetch = fetch) {
		this.#access = access;
		this.#fetch = fetchImpl;
	}

	/** Creates the slot after `after`; Radius's conflicts map to Chord's results. */
	async putBatch(
		sessionId: string,
		after: number,
		to: number,
		_device: string,
		body: SyncBody,
		context: Context,
		options: { readonly archive?: boolean } = {},
	): Promise<PutBatchResult> {
		const query = new URLSearchParams({ to: String(to) });
		if (options.archive === true) query.set("archive", "1");
		const init: StreamedInit = {
			method: "PUT",
			headers: { "content-type": "application/gzip" },
			body: streamOf(body),
			// A body sent as it is read (chunked, no length known up front): fetch needs to be told so.
			duplex: "half",
		};
		const response = await this.#request(
			`/${encodeURIComponent(sessionId)}/batches/${after}?${query}`,
			context,
			init,
		);
		if (response.status === 201) return { type: "created" };
		if (response.status === 409) {
			const error = errorOf(await response.json());
			const { details } = error;
			if (error.code === "slot_taken" && isSeq(details.to) && typeof details.device === "string")
				return { type: "exists", to: details.to, device: details.device };
			if (error.code === "not_head" && isSeq(details.head)) return { type: "not_head", head: details.head };
			// Chord needs one terminal divergence result, not a transport error its scheduler would retry forever.
			if (error.code === "slot_content_mismatch" && isSeq(details.to)) return { type: "not_head", head: details.to };
			if (error.code === "next_id_regression" && isSeq(details.head))
				return { type: "not_head", head: details.head };
			throw new RadiusSyncError(`Radius sync could not upload a batch: 409 ${error.message ?? ""}`, 409, error.code);
		}
		throw await failure(response, "upload a batch");
	}

	/** A batch's body; `undefined` when Radius has none there. */
	getBatch(sessionId: string, after: number, context: Context): Promise<SyncBody | undefined> {
		return this.#body(`/${encodeURIComponent(sessionId)}/batches/${after}`, context, "download a batch");
	}

	/** A snapshot's body; `undefined` when Radius has none there (it makes none yet). */
	getSnapshot(sessionId: string, to: number, context: Context): Promise<SyncBody | undefined> {
		return this.#body(`/${encodeURIComponent(sessionId)}/snapshots/${to}`, context, "download a snapshot");
	}

	/** A session's slots and snapshots; none for a session Radius does not have. */
	async list(sessionId: string, context: Context): Promise<RemoteListing> {
		const response = await this.#request(`/${encodeURIComponent(sessionId)}`, context);
		if (response.status === 404) return { batches: [], snapshots: [] };
		if (!response.ok) throw await failure(response, "list a session");
		return listingOf(await response.json());
	}

	/** The sessions changed after `cursor` (all of them without one), a page at a time. */
	async sessions(cursor: string | undefined, context: Context): Promise<SessionChanges> {
		const query = new URLSearchParams({ cursor: cursor ?? "0", limit: String(PAGE_SIZE) });
		const response = await this.#request(`?${query}`, context);
		if (!response.ok) throw await failure(response, "list sessions");
		return changesOf(await response.json());
	}

	/** Replaces a session's description. */
	async putMeta(sessionId: string, meta: JsonObject, context: Context): Promise<void> {
		const response = await this.#request(`/${encodeURIComponent(sessionId)}/meta`, context, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(meta),
		});
		if (!response.ok) throw await failure(response, "write a session description");
	}

	/** Deletes a session: its slots, their bodies and its description; done for a session Radius does not have. */
	async deleteSession(sessionId: string, context: Context): Promise<void> {
		const response = await this.#request(`/${encodeURIComponent(sessionId)}`, context, { method: "DELETE" });
		if (!response.ok) throw await failure(response, "delete a session");
	}

	/** A session's description; `undefined` when it has none. */
	async getMeta(sessionId: string, context: Context): Promise<JsonObject | undefined> {
		const response = await this.#request(`/${encodeURIComponent(sessionId)}/meta`, context);
		if (response.status === 404) return undefined;
		if (!response.ok) throw await failure(response, "read a session description");
		const meta: unknown = await response.json();
		if (!isObject(meta)) throw malformed("read a session description");
		// Parsed from JSON: a JSON object.
		return meta as JsonObject;
	}

	/** The body at `path`, streamed; `undefined` on 404. */
	async #body(path: string, context: Context, operation: string): Promise<SyncBody | undefined> {
		const response = await this.#request(path, context);
		if (response.status === 404) return undefined;
		if (!response.ok) throw await failure(response, operation);
		if (response.body === null) throw new Error(`Radius sync could not ${operation}: the response has no body`);
		// Node's fetch streams are async iterable; the DOM type omits that surface.
		return response.body as unknown as SyncBody;
	}

	/** Sends a request to the session-sync route `path` as this server, with the bearer and the protocol header. */
	async #request(path: string, context: Context, init: RequestInit = {}): Promise<Response> {
		const access = await this.#access(context);
		const url = new URL(`/v1/servers/${encodeURIComponent(access.serverId)}/sync/sessions${path}`, access.gateway);
		const headers = new Headers(init.headers);
		headers.set("authorization", `Bearer ${access.token}`);
		headers.set(PROTOCOL_HEADER, String(SYNC_PROTOCOL));
		return this.#fetch(url, {
			...init,
			headers,
			...(context.abortSignal === undefined ? {} : { signal: context.abortSignal }),
		});
	}
}

/** A request whose body streams; `duplex` is Node's fetch option, which the DOM type lacks. */
type StreamedInit = RequestInit & { readonly duplex: "half" };

/**
 * `body` as a request body that streams: each piece is taken from `body` only when the request reads the next one
 * (`highWaterMark` 0), so the server holds about one piece per upload, never the whole body, and a slow Radius slows the
 * worker that produces the pieces instead of filling memory.
 */
function streamOf(body: SyncBody): ReadableStream<Uint8Array> {
	const pieces = body[Symbol.asyncIterator]();
	return new ReadableStream<Uint8Array>(
		{
			async pull(controller) {
				const next = await pieces.next();
				if (next.done) controller.close();
				else controller.enqueue(next.value);
			},
			// The request stopped reading (aborted, failed): the producer stops too.
			async cancel(reason) {
				await pieces.return?.(reason);
			},
		},
		{ highWaterMark: 0 },
	);
}

/** Whether `value` is a sequence: a non-negative safe integer. */
function isSeq(value: unknown): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A request Radius answered with an error: its HTTP status and Radius's error code. */
export class RadiusSyncError extends Error {
	readonly status: number;
	readonly code: string | undefined;

	constructor(message: string, status: number, code?: string) {
		super(message);
		this.name = "RadiusSyncError";
		this.status = status;
		this.code = code;
	}
}

/** The error Radius answered `operation` with. */
async function failure(response: Response, operation: string): Promise<RadiusSyncError> {
	let error: RadiusError = { details: {} };
	try {
		error = errorOf(await response.json());
	} catch {
		// The response was not JSON: its status says enough.
	}
	const message = error.message === undefined ? "" : ` ${error.message}`;
	return new RadiusSyncError(
		`Radius sync could not ${operation}: ${response.status}${message}`,
		response.status,
		error.code,
	);
}

/** Radius's error answer (`{ error: { message, code, details } }`), each field kept only when it has its type. */
function errorOf(body: unknown): RadiusError {
	const error = isObject(body) && isObject(body.error) ? body.error : {};
	return {
		...(typeof error.message === "string" ? { message: error.message } : {}),
		...(typeof error.code === "string" ? { code: error.code } : {}),
		details: isObject(error.details) ? error.details : {},
	};
}

/** A session's slots and snapshots; a malformed answer fails the request. */
function listingOf(body: unknown): RemoteListing {
	if (!isObject(body) || !Array.isArray(body.batches) || !Array.isArray(body.snapshots))
		throw malformed("list a session");
	const batches = body.batches.map((slot: unknown): BatchInfo => {
		if (!isObject(slot) || !isSeq(slot.after) || !isSeq(slot.to) || typeof slot.device !== "string")
			throw malformed("list a session");
		return {
			after: slot.after,
			to: slot.to,
			device: slot.device,
			...(slot.folded === true ? { folded: true as const } : {}),
			...(slot.archive === true ? { archive: true as const } : {}),
		};
	});
	const snapshots = body.snapshots.map((at: unknown) => {
		if (!isSeq(at)) throw malformed("list a session");
		return at;
	});
	return { batches, snapshots };
}

/** A page of sessions changed after a cursor; a malformed answer fails the request. */
function changesOf(body: unknown): SessionChanges {
	if (!isObject(body) || !Array.isArray(body.sessions) || !isSeq(body.cursor) || typeof body.more !== "boolean")
		throw malformed("list sessions");
	const sessions = body.sessions.map((session: unknown) => {
		if (!isObject(session) || typeof session.id !== "string" || !isSeq(session.head))
			throw malformed("list sessions");
		// A session without a description has `meta: null`.
		if (session.meta !== null && session.meta !== undefined && !isObject(session.meta))
			throw malformed("list sessions");
		// Parsed from JSON: a JSON object.
		const meta = isObject(session.meta) ? (session.meta as JsonObject) : undefined;
		// The server and time of the slot ending its history: absent with none, or from a Radius from before it gave
		// them. The time's range is checked where it is used (`backupsAt`), for every target alike.
		const { headDevice, headAt } = session;
		if (headDevice !== undefined && typeof headDevice !== "string") throw malformed("list sessions");
		if (headAt !== undefined && typeof headAt !== "number") throw malformed("list sessions");
		return {
			id: session.id,
			head: session.head,
			meta,
			...(headDevice === undefined ? {} : { headDevice }),
			...(headAt === undefined ? {} : { headAt }),
		};
	});
	return { sessions, cursor: String(body.cursor), more: body.more };
}

/** Whether `value` is a plain JSON object. */
function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The error of an answer to `operation` that is not Radius's shape. */
function malformed(operation: string): Error {
	return new Error(`Radius sync could not ${operation}: a malformed answer`);
}
