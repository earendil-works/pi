// The canvas store over a store its version 1 wrote (data.md, "The test every change needs"): a board's row of
// `pi.canvas.boards` version 1 reads at version 2 with no characters and no snapshot bytes counted, and the board
// takes items, texts and snapshots from there.

import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	int,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { BoardId, BoardKind, type ItemId } from "../contract.ts";
import { canvasPlugin } from "../plugin.ts";
import { BoardsV1, CanvasStore, serveStore } from "../store.ts";

/** Version 1 writes through an object of the store's own name, so the table is the same one. */
const OldStore = canvasPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ board: BoardId, nextZ: int(), items: int(), points: int(), snapshots: int() })),
	},
});

/** The old store's server facet: writes a board's row as version 1 did. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const boards = self.table(BoardsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(boards, row);
					return null;
				}, ctx),
		};
	});
});

describe("a version 1 store", () => {
	it("reads a board's row at version 2 and goes on from it", async () => {
		const path = join(await mkdtemp(join(tmpdir(), "canvas-")), "store.db");
		const board = ids.thing("b", BoardKind);
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(
				{ board, nextZ: 7, items: 0, points: 0, snapshots: 0 },
				context,
			);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(CanvasStore, {}, context);
				const text = {
					// A test's id, as a page mints one.
					id: "t" as ItemId,
					x: 0,
					y: 0,
					w: 10,
					h: 10,
					rotation: 0,
					style: { color: "ink", stroke: "thin", fill: "none" },
					body: { kind: "text", text: "Hello", size: 20 },
				} as const;
				await store.add({ board, items: [text], author: { kind: "server" } }, context);
				const [added] = (await store.items.ofBoard.page({ board }, 10, context)).items;
				assert.equal(added?.z, 7, "the stacking order goes on from version 1's row");
				await store.takeSnapshot({ board, name: "kept", by: { kind: "server" } }, context);
			},
		);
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
		await host.load([{ name: "canvas", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
