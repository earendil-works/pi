// Stores written with older versions of the things table (`pi.things.things`), opened by the server: version 1 (before
// kept things) migrates, every row nobody's to keep (`keptBy` ""), its rows read back as they were, and a kept make on
// such a store writes its columns; version 2 (before what things run) migrates, every row unjudged with no value and
// no mark (`runsState` 0), its kept columns as they were.

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT, Things, ThingsV1, ThingsV2 } from "../../src/things/tables.ts";
import { FILE, KEEPER, KEPT_FACET, Kept, RUNTIME_WITH_CONFIG, resetKept } from "./kept-kinds.ts";
import { storedRows, world } from "./world.ts";

const THINGS = "pi.things.store:pi.things.things";

/** An older version's catalog record, as its table declares it (what a store of that version recorded). */
const recordOf = (table: typeof ThingsV1 | typeof ThingsV2) => ({
	table: THINGS,
	version: table.version,
	state: "ready",
	columns: table.record,
	key: table.key,
	fingerprint: table.fingerprint,
	indexes: Object.fromEntries(table.indexes),
});

/** What each version added over the one before: its indexes and columns, dropped to write the older version. */
const ADDED = {
	// A JSON column is stored with its value's version beside it (`runs$v`).
	3: { indexes: ["pending_runs", "by_kind"], columns: ["runsState", "runs", "runs$v", "runsMark"] },
	2: { indexes: ["by_keeper"], columns: ["keptBy", "keptLayer", "keptFile"] },
};

/** Rewrites the stopped store in the SQLite file at `path` to the things table of `table`'s version, its rows kept. */
function writeVersion(path: string, table: typeof ThingsV1 | typeof ThingsV2): void {
	const db = new DatabaseSync(path);
	try {
		for (const version of [3, 2] as const) {
			if (version <= table.version) continue;
			for (const index of ADDED[version].indexes) db.exec(`DROP INDEX "${THINGS}:${index}"`);
			for (const column of ADDED[version].columns) db.exec(`ALTER TABLE "${THINGS}" DROP COLUMN "${column}"`);
		}
		db.exec(`UPDATE "${THINGS}" SET "$v" = ${table.version}`);
		db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`).run(
			THINGS,
			JSON.stringify(recordOf(table)),
		);
	} finally {
		db.close();
	}
}

/** A thing row's id and kept columns, as SQLite reads them. */
type KeptColumnsRow = { thing: string; keptBy: string; keptLayer: string; keptFile: string };

/** Rewrites the stopped store at `path` to version 1's things table. */
const writeVersion1 = (path: string) => writeVersion(path, ThingsV1);

/** The things table's version and its rows' ids and kept columns, in the store at `dataDir`. */
function read(dataDir: string) {
	const db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	try {
		// The catalog's record and the table's rows, as the store wrote them (the test's own SQL).
		const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(THINGS) as {
			definition: string;
		};
		const rows = db
			.prepare(`SELECT "thing", "keptBy", "keptLayer", "keptFile" FROM "${THINGS}" ORDER BY "thing"`)
			.all() as KeptColumnsRow[];
		return { version: (JSON.parse(definition) as { version: number }).version, rows };
	} finally {
		db.close();
	}
}

/** The ids of the things in the store at `dataDir`, under version 1's columns. */
function thingIds(dataDir: string): string[] {
	const db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	try {
		return (db.prepare(`SELECT "thing" FROM "${THINGS}" ORDER BY "thing"`).all() as { thing: string }[]).map(
			({ thing }) => thing,
		);
	} finally {
		db.close();
	}
}

describe("a store with version 1 of the things table", () => {
	it("opens: the table migrates to the current version, every row kept by nobody", async () => {
		const first = await testServer({}, context);
		await first.stop(context);
		writeVersion1(join(first.dataDir, "server", "store.sqlite"));
		// The seeded things the first start made: what version 1's store holds.
		const before = thingIds(first.dataDir);
		assert.ok(before.length > 0, "the first start seeded things");
		const server = await testServer({ dataDir: first.dataDir }, context);
		try {
			await server.stop(context);
			const after = read(server.dataDir);
			assert.equal(after.version, Things.version);
			const old = after.rows.filter((row) => before.includes(row.thing));
			assert.deepEqual(
				old.map((row) => row.thing),
				before,
				"every version 1 row is still there",
			);
			for (const { keptBy, keptLayer, keptFile } of old)
				assert.deepEqual({ keptBy, keptLayer, keptFile }, { keptBy: "", keptLayer: "", keptFile: "" });
			assert.deepEqual(server.errors, []);
		} finally {
			await server.close(context);
			await first.close(context);
		}
	});
});

describe("a kept make on a store migrated from version 1", () => {
	it("writes the kept columns beside the old rows", async () => {
		resetKept();
		const first = await world(context, [RUNTIME_WITH_CONFIG, KEPT_FACET]);
		await first.stop(context);
		writeVersion1(first.path);
		const w = await world(context, [RUNTIME_WITH_CONFIG, KEPT_FACET], { at: first.path });
		try {
			const store = await w.host.get(ThingsStore, {}, context);
			const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const thing = await store.make(
				{
					kind: Kept.name,
					workspace: pi,
					name: "Linear",
					input: { n: 1 },
					by: { kind: "plugin", plugin: KEEPER },
					key: "linear",
					kept: { keeper: KEEPER, layer: "pi", file: FILE, generation: 1 },
				},
				context,
			);
			const row = storedRows(w.path, "things").find((stored) => stored.thing === thing);
			assert.deepEqual(
				{ keptBy: row?.keptBy, keptLayer: row?.keptLayer, keptFile: row?.keptFile },
				{ keptBy: KEEPER, keptLayer: "pi", keptFile: FILE },
			);
			assert.deepEqual(await store.keptOf({ thing }, context), { keeper: KEEPER, layer: "pi", file: FILE });
			assert.deepEqual(w.errors, []);
		} finally {
			await w.close(context);
			await first.close(context);
		}
	});
});

describe("a store with version 2 of the things table", () => {
	it("opens: the table migrates, every row unjudged with no value and no mark, its kept columns kept", async () => {
		const first = await testServer({}, context);
		await first.stop(context);
		const path = join(first.dataDir, "server", "store.sqlite");
		writeVersion(path, ThingsV2);
		const before = thingIds(first.dataDir);
		assert.ok(before.length > 0, "the first start seeded things");
		// One row kept from a file, as version 2 wrote kept things.
		const kept = before[0]!;
		const written = new DatabaseSync(path);
		try {
			written
				.prepare(`UPDATE "${THINGS}" SET "keptBy" = ?, "keptLayer" = ?, "keptFile" = ? WHERE "thing" = ?`)
				.run(KEEPER, "admin", FILE, kept);
		} finally {
			written.close();
		}
		const server = await testServer({ dataDir: first.dataDir }, context);
		try {
			await server.stop(context);
			const db = new DatabaseSync(join(server.dataDir, "server", "store.sqlite"), { readOnly: true });
			try {
				const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(THINGS) as {
					definition: string;
				};
				assert.equal((JSON.parse(definition) as { version: number }).version, Things.version);
				const rows = db
					.prepare(
						`SELECT "thing", "runsState", "runs", "runsMark", "keptBy", "keptLayer", "keptFile" FROM "${THINGS}" ORDER BY "thing"`,
					)
					.all() as { thing: string }[];
				const old = rows.filter(({ thing }) => before.includes(thing));
				assert.deepEqual(
					old.map(({ thing }) => thing),
					before,
					"every version 2 row is still there",
				);
				for (const row of old)
					assert.deepEqual(
						{ ...row },
						{
							thing: row.thing,
							runsState: 0,
							runs: null,
							runsMark: "",
							...(row.thing === kept
								? { keptBy: KEEPER, keptLayer: "admin", keptFile: FILE }
								: { keptBy: "", keptLayer: "", keptFile: "" }),
						},
						"an old row is unjudged, its kept columns as they were",
					);
			} finally {
				db.close();
			}
			assert.deepEqual(server.errors, []);
		} finally {
			await server.close(context);
			await first.close(context);
		}
	});
});
