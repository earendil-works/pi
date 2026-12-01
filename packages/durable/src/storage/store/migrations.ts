// Durable's rows in Chord's internal tables brought to the layout this version writes, when its storage opens. Durable's
// declared tables migrate through their definitions instead (`evolveTable` in tables.ts): those migrations are recorded
// commits. What Chord keeps for Durable outside them is the address columns of its documents in `chord_documents`.
//
// Why at every open, without a version marker and without a seq: a copy gets rows of an older layout from an imported
// archive, a restored backup or a replayed batch of an older writer, so only the rows say which layout they are in, and
// a rewrite that took a seq would move this copy's sequence away from every other copy's (a replayed commit carries no
// rewrite, so each copy rewrites itself). Nothing can bring old rows while the storage is open: its claims refuse a
// batch. A future change of a document address widens `CANDIDATES` to its old layout; the rewrite stays the same.

import type { ChordStore } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import { identityProblem } from "../../ids.ts";
import type { DocumentRecord } from "../../types.ts";
import { addressOf } from "./documents.ts";

/** A row of `owner`'s documents that may still be in an older layout. */
type Candidate = { readonly id: number; readonly kind: string; readonly key: string; readonly meta: string };

/**
 * Rewrites the address columns of `owner`'s documents that an older version laid out differently, from the Durable
 * record each keeps in `meta` (`addressOf`, what a write gives the engine): one indexed read when none is left, and no
 * commit. Rejects, rewriting nothing, when an older version kept an identity this one refuses (`identityProblem`): it
 * would name another document.
 */
export async function applyStoreMigrations(store: ChordStore, owner: string, context: Context): Promise<void> {
	const candidates = await store.read((executor) => executor.all<Candidate>(CANDIDATES, owner), context);
	const rewrites: [kind: string, key: string, id: number][] = [];
	for (const row of candidates) {
		const record = JSON.parse(row.meta) as DocumentRecord;
		const problem =
			identityProblem("Document kind", record.kind) ??
			(record.key === undefined ? undefined : identityProblem("Document key", record.key));
		if (problem !== undefined) throw new Error(`StoreStorage: document ${row.id} cannot be migrated: ${problem}`);
		const address = addressOf(record, owner);
		const key = address.key ?? "";
		if (address.kind !== row.kind || key !== row.key) rewrites.push([address.kind, key, row.id]);
	}
	if (rewrites.length === 0) return;
	// Outside the commit queue: no seq, no outbox commit.
	await store.maintain(async (executor) => {
		for (const rewrite of rewrites) await executor.run(REWRITE, ...rewrite);
	});
}

// The owner's rows in Durable's scopes in an older layout, found in the engine's address index alone (an open with
// nothing left reads only it), then read by id. Before plain addresses a kind and a key were JSON string literals (a
// singleton's key the engine's `""`), so such a kind starts with `"`; a plain kind may too, and the record in `meta`
// tells them apart.
const CANDIDATES = `SELECT id, kind, key, meta FROM chord_documents WHERE id IN (
	SELECT id FROM chord_documents
	WHERE owner = ? AND (namespace = 'session' OR namespace GLOB 'conversation:*' OR namespace GLOB 'task:*')
	AND kind GLOB '"*')`;

const REWRITE = "UPDATE chord_documents SET kind = ?, key = ? WHERE id = ?";
