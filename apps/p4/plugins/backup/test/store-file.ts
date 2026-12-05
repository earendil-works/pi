// A host on a store file of the test's own, for the tests that open a store an older version of the plugin wrote: the
// old tables written through an object of the store's own name, then the same file opened with the new definitions
// (data.md, "The test every change needs").

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Facet,
	type Host,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";

/** Runs `work` with a store file of its own (`path`), removed after. */
export async function withStoreFile(work: (path: string) => Promise<void>): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "p4-backup-store-"));
	try {
		await work(join(dir, "store.sqlite"));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
export async function onStoreFile(
	path: string,
	facet: Facet<P4Principal>,
	work: (host: Host<P4Principal>) => Promise<void>,
): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "@earendil-works/p4-backup", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
