// The notes store (`NotesStore`) on its own: a note's `writtenAt` is unique in its notebook and the last written is the
// newest, also for writes within one millisecond and with the clock gone back (the list's order is `writtenAt`: the
// last written stays first); an edit makes a note the last written, by its editor; `setOrder` stores one row per
// notebook; `clear` removes one notebook's notes and order only, and is safe to repeat. An old store's notes (version
// 1 of `notes.rows`: the note's id `id`, its time `at`) read by the new code as `note` and `writtenAt`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	local,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { kindServer } from "../../things/test/kind-server.ts";
import { type NoteId, NotesKind } from "../contract.ts";
import notesServer from "../server.ts";
import { NotesStore, RowsV1, serveStore } from "../store.ts";

/** A person as an author. */
const ANN = { kind: "person", person: ids.person("ann") } as const;

/** Two notebooks. */
const A = ids.thing("a", NotesKind);
const B = ids.thing("b", NotesKind);

describe("the notes store", () => {
	it("gives each note a unique `writtenAt`, the last written newest, in one millisecond or the clock back", async (t) => {
		const root = fileURLToPath(new URL("../", import.meta.url));
		const n = await kindServer({ name: "@earendil-works/p4-notes", root, server: notesServer }, NotesKind, context);
		try {
			const now = Date.now();
			const clock = t.mock.method(Date, "now", () => now);
			const store = await n.host.get(NotesStore, {}, context);
			const first = await store.add({ notebook: A, text: "1", author: ANN }, context);
			await store.add({ notebook: A, text: "2", author: ANN }, context);
			clock.mock.mockImplementation(() => now - 1000);
			await store.add({ notebook: A, text: "3", author: ANN }, context);
			await store.edit(
				{ notebook: A, note: first, text: "1 edited", author: { kind: "agent", session: ids.session("s1") } },
				context,
			);
			await store.add({ notebook: B, text: "other", author: ANN }, context);
			const { items } = await store.notes.ofNotebook.page({ notebook: A, order: "newest" }, 10, context);
			assert.deepEqual(
				items.map(({ text, writtenAt }) => [text, writtenAt - now]),
				[
					["1 edited", 3],
					["3", 2],
					["2", 1],
				],
			);
			assert.deepEqual(items[0]?.author, { kind: "agent", session: "s1" });
			await store.setOrder({ notebook: A, order: "oldest" }, context);
			await store.setOrder({ notebook: A, order: "newest" }, context);
			assert.deepEqual((await store.orders.ofNotebook.page({ notebook: A }, 10, context)).items, [
				{ order: "newest" },
			]);
			await store.clear({ notebook: A }, context);
			await store.clear({ notebook: A }, context);
			assert.deepEqual((await store.notes.ofNotebook.page({ notebook: A, order: "newest" }, 10, context)).items, []);
			assert.deepEqual((await store.orders.ofNotebook.page({ notebook: A }, 1, context)).items, []);
			assert.equal(
				(await store.notes.ofNotebook.page({ notebook: B, order: "newest" }, 10, context)).items.length,
				1,
			);
		} finally {
			await n.close();
		}
	});
});

/** Version 1 writes through an object of the store's own name, so the table is the same one. */
const OldStore = local("notes.store", {
	version: 1,
	params: {},
	members: { put: method(obj({})) },
});

/** A note as version 1 wrote it: its id `id`, its time `at`. The note's id is the plugin's own brand, made here. */
const OLD_NOTE = { notebook: A, id: "n1" as NoteId, text: "hi", at: ids.epochMs(1_700_000_000_000), author: ANN };

describe("an old store's notes", () => {
	it("read with the note's id as `note` and its time as `writtenAt`", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-notes-v1-"));
		const path = join(dir, "store.sqlite");
		try {
			const oldFacet = defineFacet((host) =>
				host.serve(OldStore, (_params, self) => {
					const rows = self.table(RowsV1);
					return {
						put: (_args, ctx) =>
							self.tx(async (tx) => {
								tx.put(rows, OLD_NOTE);
								return null;
							}, ctx),
					};
				}),
			);
			await on(path, oldFacet, async (host) => {
				await (await host.get(OldStore, {}, context)).put({}, context);
			});
			await on(
				path,
				defineFacet((host) => serveStore(host)),
				async (host) => {
					const store = await host.get(NotesStore, {}, context);
					const page = await store.notes.ofNotebook.page({ notebook: A, order: "newest" }, 10, context);
					assert.deepEqual(page.items, [{ note: OLD_NOTE.id, text: "hi", writtenAt: OLD_NOTE.at, author: ANN }]);
				},
			);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "notes", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
