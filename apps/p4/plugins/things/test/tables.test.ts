// The things store's tables (`tables.ts`) across their versions: an old store's rows read by the new code, the renamed
// columns carrying their values (data.md, "The test every change needs"). Version 1 of `things.links` called a link's
// kind `of`, version 1 of `things.archive-clock` called the last archive's value `last`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	local,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
} from "@earendil-works/p4/v1";
import { openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ArchiveClockV1, LinksV1 } from "../tables.ts";
import { THINGS, world } from "./world.ts";

/**
 * The things store as far as the old rows' write needs it: an object of the store's own name, so the tables are the
 * same ones, at version 1.
 */
const OldStore = local("things.store", {
	version: 1,
	params: {},
	members: { putOld: method(obj({})) },
});

/** An archived link (no live row the World loads) and the archive clock, as the old code wrote them. */
const LINK = {
	workspace: ids.workspace("w"),
	thing: ids.thing("t"),
	of: ids.kind("test.board"),
	archivedAt: ids.epochMs(7),
};
const LAST = ids.epochMs(1_700_000_000_000);

describe("an old store's links and archive clock", () => {
	it("read with the link's kind as `kind` and the last archive's value as `archivedAt`", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-tables-v1-"));
		const path = join(dir, "store.sqlite");
		try {
			const old = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
			const errors: unknown[] = [];
			const host = createHost<P4Principal>({
				address: Server(),
				principal: { kind: "server" },
				store: old,
				onError: (error) => errors.push(error),
			});
			const facet = defineFacet((h) =>
				h.serve(OldStore, (_params, self) => {
					const links = self.table(LinksV1);
					const clock = self.table(ArchiveClockV1);
					return {
						putOld: (_args, ctx) =>
							self.tx(async (tx) => {
								tx.put(links, LINK);
								tx.put(clock, { clock: "archive", last: LAST });
								return null;
							}, ctx),
					};
				}),
			);
			await host.load([{ name: THINGS.name, facet }], context);
			await (await host.get(OldStore, {}, context)).putOld({}, context);
			await host.close(context);
			await old.close(context);
			assert.deepEqual(errors, []);
			// The new code on that store: the tables migrate as the store opens.
			const now = await world(context, [], { at: path });
			try {
				const link = now.rows("links").find((row) => row.thing === LINK.thing);
				assert.deepEqual(
					[link?.workspace, link?.kind, link?.archivedAt, Object.hasOwn(link!, "of")],
					[LINK.workspace, LINK.of, LINK.archivedAt, false],
				);
				const [stamp] = now.rows("archive-clock");
				assert.deepEqual([stamp?.archivedAt, Object.hasOwn(stamp!, "last")], [LAST, false]);
			} finally {
				await now.close(context);
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
