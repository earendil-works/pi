// Durable's documents in the store's documents engine (slice 6b §1.5, R1): a Durable address as an engine address
// under the storage's owner name (its scope as the namespace, its kind and key as they are), the normalization of
// addresses older versions JSON-encoded, a Durable record as an engine record and back (the Durable record in `meta`),
// and a document read at a point.

import {
	type ChordStore,
	type DocumentEntry,
	type DocumentHistory,
	type DocumentAddress as EngineAddress,
	type DocumentPoint as EnginePoint,
	type DocumentRecord as EngineRecord,
	loadContent,
	readDocumentEntry,
	type StagedWrite,
} from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { SqliteExecutor } from "@earendil-works/chord/sqlite";
import { seqFromNumber } from "../../ids.ts";
import type {
	DocumentAddress,
	DocumentCreate,
	DocumentId,
	DocumentPoint,
	DocumentRecord,
	JsonObject,
	StoredDocument,
} from "../../types.ts";

/** The namespaces a storage claims under its owner: Durable's scopes (Chord's namespaces never contain a `:`). */
export const SCOPE_NAMESPACES = ["session", "conversation:", "task:"] as const;

/** The engine namespace of a Durable scope: `session`, `conversation:<id>`, `task:<id>`. */
export function namespaceOf(scope: DocumentRecord["scope"]): string {
	switch (scope.kind) {
		case "session":
			return "session";
		case "conversation":
			return `conversation:${scope.conversationId}`;
		case "task":
			return `task:${scope.taskId}`;
	}
}

/** The engine address of a Durable address under `owner`. */
export function addressOf(address: DocumentAddress | DocumentCreate, owner: string): EngineAddress {
	const at = { owner, namespace: namespaceOf(address.scope), kind: address.kind };
	return address.key === undefined ? at : { ...at, key: address.key };
}

// Older versions stored a kind and a key as JSON string literals (a singleton's key as the engine's `""`); the Session
// never lets a kind or a key start with `"`, so a kind that does marks such a record. Both use the owner's prefix of the
// engine's address index.
const OWNED = `owner = ? AND (namespace = 'session' OR namespace GLOB 'conversation:*' OR namespace GLOB 'task:*')`;
const FIND_ENCODED = `SELECT id FROM chord_documents WHERE ${OWNED} AND kind GLOB '"*' LIMIT 1`;
const DECODE = `UPDATE chord_documents
	SET kind = json_extract(kind, '$'), key = CASE key WHEN '' THEN '' ELSE json_extract(key, '$') END
	WHERE ${OWNED} AND kind GLOB '"*'`;

/**
 * Rewrites the JSON-encoded addresses of `owner`'s documents as plain text, when it has any. A layout change like the
 * store's own schema migrations, it is not a recorded write: the outbox and archives never carry it. That is safe
 * because every copy fixes itself here when it is opened (a restored backup, an imported archive), so no marker says
 * whether it ran; one read finds nothing to do once it has.
 */
export async function decodeAddresses(store: ChordStore, owner: string, context: Context): Promise<void> {
	const found = await store.read((executor) => executor.get<{ readonly id: number }>(FIND_ENCODED, owner), context);
	if (found === undefined) return;
	const decode: StagedWrite = {
		order: "write",
		apply: async (step) => {
			await step.run(DECODE, owner);
			return [];
		},
	};
	await store.commit([decode], { admit: () => true, adopt: () => {} }, context);
}

/** What a record of `scope` keeps: session and task documents and latest conversation ones their latest state. */
export function historyOf(record: DocumentCreate | DocumentRecord): DocumentHistory {
	return record.scope.kind === "conversation" && record.history === "rewindable" ? "rewindable" : "latest";
}

/**
 * The engine record of a Durable creation at `seq` (retired at once for an empty lifetime): the Durable record itself,
 * its creation seq included, in `meta`, so a read of a live record parses one JSON text from one column, as
 * `SqliteStorage`'s does (a retirement later sets only the engine's `retired_at`).
 */
export function engineRecord(
	create: DocumentCreate,
	owner: string,
	version: number,
	seq: number,
	retired: boolean,
): EngineRecord {
	return {
		id: create.id,
		...addressOf(create, owner),
		history: historyOf(create),
		createdAt: seq,
		...(retired ? { retiredAt: seq } : {}),
		meta: JSON.stringify({ ...create, createdAt: seq }),
		revision: 1,
		version,
		fingerprint: "",
	};
}

/**
 * The Durable record of an engine record of this storage's owner and scopes, `undefined` for anyone else's (a Chord
 * document, another owner's): its id is unknown to this storage.
 */
export function durableRecord(record: EngineRecord, owner: string): DocumentRecord | undefined {
	const { meta } = record;
	if (meta === undefined || !ownedHere(record, owner)) return undefined;
	return recordOfEntry({ meta, retired_at: record.retiredAt ?? null });
}

/** The Durable record of an engine entry read at one of this storage's addresses or scopes (the record in `meta`). */
export function recordOfEntry(entry: DocumentEntry): DocumentRecord {
	// Written by `engineRecord`, parsed fresh: a retirement since is set on it in place.
	const record = JSON.parse(entry.meta!) as { -readonly [K in keyof DocumentRecord]: DocumentRecord[K] };
	if (entry.retired_at !== undefined && entry.retired_at !== null) record.retiredAt = seqFromNumber(entry.retired_at);
	return record as DocumentRecord;
}

/** Whether a record is this storage's: `owner`'s, in one of Durable's scopes (not a Chord document of the owner). */
function ownedHere(record: { readonly owner: string; readonly namespace: string }, owner: string): boolean {
	const { namespace } = record;
	if (record.owner !== owner) return false;
	return namespace === "session" || namespace.startsWith("conversation:") || namespace.startsWith("task:");
}

/** Whether a document is alive at `at` (the half-open lifetime). */
export function aliveAt(record: DocumentRecord, at: DocumentPoint): boolean {
	if (at === "current") return record.retiredAt === undefined;
	return record.createdAt <= at && (record.retiredAt === undefined || at < record.retiredAt);
}

/**
 * A document read at a point, as a tagged result: request errors are told after the guarded read (slice 6b §1.4),
 * never thrown inside it.
 */
export type DocumentRead =
	| { readonly kind: "found"; readonly document: StoredDocument | undefined }
	| { readonly kind: "current_only"; readonly id: DocumentId };

/**
 * Document `id` of `owner` at `at`: absent (unknown, someone else's, not alive at `at`), a record whose history does
 * not reach back to `at`, or its value from the base at or below `at` and the deltas up to it.
 */
export async function readAt(
	executor: Pick<SqliteExecutor, "get" | "all">,
	id: DocumentId,
	at: DocumentPoint,
	owner: string,
): Promise<DocumentRead> {
	const entry = await readDocumentEntry(executor, id);
	if (entry === undefined || entry.meta === null || !ownedHere(entry, owner)) {
		return { kind: "found", document: undefined };
	}
	const record = recordOfEntry(entry);
	if (at !== "current" && entry.history !== "rewindable") return { kind: "current_only", id };
	if (!aliveAt(record, at)) return { kind: "found", document: undefined };
	const point: EnginePoint = at;
	const loaded = await loadContent(executor, id, point);
	// The engine stores what Durable's commits gave it: JSON objects.
	const value = loaded.value as JsonObject;
	return {
		kind: "found",
		document: { record, version: loaded.version, value, deltasSinceBase: loaded.deltasSinceBase },
	};
}
