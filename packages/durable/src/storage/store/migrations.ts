// Durable's rows in Chord's internal tables brought to the layout this version writes, when its storage opens. Durable's
// declared tables migrate through their definitions instead (`evolveTable` in tables.ts): those migrations are recorded
// commits. What Chord keeps for Durable outside them is the address columns of its documents in `chord_documents`.
//
// Why at every open, without a version marker and without a seq: a copy gets rows of an older layout from an imported
// archive, a restored backup or a replayed batch of an older writer, so only the rows say which layout they are in, and
// a rewrite that took a seq would move this copy's sequence away from every other copy's (a replayed commit carries no
// rewrite, so each copy rewrites itself). Nothing can bring old rows while the storage is open: its claims refuse a
// batch. A future change of a document address adds its old layout to `OLDER_LAYOUTS`; the rewrite stays the same.

import type { ChordStore } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import { type Identity, identityProblem } from "../../ids.ts";
import type { DocumentRecord } from "../../types.ts";
import { addressOf } from "./documents.ts";

/** A row of `owner`'s documents that may still be in an older layout. */
type Candidate = {
	readonly id: number;
	readonly namespace: string;
	readonly kind: string;
	readonly key: string;
	readonly meta: string;
};

/**
 * Rewrites the address columns of `owner`'s documents that an older version laid out differently, from the Durable
 * record each keeps in `meta` (`addressOf`, what a write gives the engine): one indexed read when none is left, and no
 * commit. Rejects, rewriting nothing, when an older version kept an identity this one refuses (`identityProblem`).
 */
export async function applyStoreMigrations(store: ChordStore, owner: string, context: Context): Promise<void> {
	const candidates = await store.read((executor) => executor.all<Candidate>(CANDIDATES, owner), context);
	const rewrites: [namespace: string, kind: string, key: string, id: number][] = [];
	for (const row of candidates) {
		const record = JSON.parse(row.meta) as DocumentRecord;
		checkLegacyIdentity("Document kind", record.kind, row.id);
		if (record.key !== undefined) checkLegacyIdentity("Document key", record.key, row.id);
		const address = addressOf(record, owner);
		const key = address.key ?? "";
		if (address.namespace === row.namespace && address.kind === row.kind && key === row.key) continue;
		rewrites.push([address.namespace, address.kind, key, row.id]);
	}
	if (rewrites.length === 0) return;
	// Outside the commit queue: no seq, no outbox commit.
	await store.maintain(async (executor) => {
		for (const rewrite of rewrites) await executor.run(REWRITE, ...rewrite);
	});
}

// The layouts of older versions, each a condition on the address columns (the engine's address index answers it). Before
// plain addresses a kind and a key were JSON string literals (a singleton's key the engine's `""`), so such a kind starts
// with `"`. A plain kind may start with `"` too: the record in `meta` tells them apart.
const OLDER_LAYOUTS = [`kind GLOB '"*'`];

// The owner's rows in Durable's scopes in an older layout: found in the engine's address index alone (an open with
// nothing left reads only it), then read by id.
const CANDIDATES = `SELECT id, namespace, kind, key, meta FROM chord_documents WHERE id IN (
	SELECT id FROM chord_documents
	WHERE owner = ? AND (namespace = 'session' OR namespace GLOB 'conversation:*' OR namespace GLOB 'task:*')
	AND (${OLDER_LAYOUTS.join(" OR ")}))`;

const REWRITE = "UPDATE chord_documents SET namespace = ?, kind = ?, key = ? WHERE id = ?";

/** Refuses an identity an older version kept that no backend can keep now: it would name another document. */
function checkLegacyIdentity(what: Identity, value: string, id: number): void {
	const problem = identityProblem(what, value);
	if (problem !== undefined) throw new Error(`StoreStorage: document ${id} cannot be migrated: ${problem}`);
}
