// A store written with version 1 of the things store's secret tables (before ERNDL-1521 kept reservations in
// `secrets`): `secrets` without `committed`, the uncommitted writes in `pending-secrets`. The server opens it: the table
// migrates to version 2 (a version 1 row a committed one) and the uncommitted write moves into `secrets`, where the
// secrets plugin's startup recovery finds and clears it, as version 1's did from `pending-secrets`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { testServer } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";

const SECRETS = "pi.things.store:pi.things.secrets";
const PENDING = "pi.things.store:pi.things.pending-secrets";

/** Version 1's catalog records and SQL, as the store wrote them before ERNDL-1521. */
const V1 = {
	secrets: {
		table: SECRETS,
		version: 1,
		state: "ready",
		columns: { token: { type: "str" }, thing: { type: "str" } },
		key: ["token"],
		fingerprint: "2d7408877aab2648",
		indexes: { by_thing: ["thing", "token"] },
	},
	pending: {
		table: PENDING,
		version: 1,
		state: "ready",
		columns: { token: { type: "str" }, thing: { type: "str" } },
		key: ["token"],
		fingerprint: "719b5952eceeb435",
		indexes: {},
	},
};

/** Rewrites the stopped server's store at `dataDir` to version 1's secret tables, with one committed and one pending. */
function writeVersion1(dataDir: string): void {
	const db = new DatabaseSync(join(dataDir, "server", "store.sqlite"));
	try {
		for (const { name } of db
			.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?`)
			.all(SECRETS) as { name: string }[])
			if (!name.startsWith("sqlite_")) db.exec(`DROP INDEX "${name}"`);
		db.exec(`DROP TABLE "${SECRETS}"`);
		db.exec(
			`CREATE TABLE "${SECRETS}" ("token" TEXT NOT NULL, "thing" TEXT NOT NULL, "$v" INTEGER NOT NULL, PRIMARY KEY ("token")) STRICT, WITHOUT ROWID`,
		);
		db.exec(`CREATE INDEX "${SECRETS}:by_thing" ON "${SECRETS}" ("thing", "token")`);
		db.exec(
			`CREATE TABLE IF NOT EXISTS "${PENDING}" ("token" TEXT NOT NULL, "thing" TEXT NOT NULL, "$v" INTEGER NOT NULL, PRIMARY KEY ("token")) STRICT, WITHOUT ROWID`,
		);
		const record = db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`);
		record.run(SECRETS, JSON.stringify(V1.secrets));
		record.run(PENDING, JSON.stringify(V1.pending));
		db.prepare(`INSERT INTO "${SECRETS}" ("token", "thing", "$v") VALUES (?, ?, 1)`).run("committed-1", "t1");
		db.prepare(`INSERT INTO "${PENDING}" ("token", "thing", "$v") VALUES (?, ?, 1)`).run("pending-1", "t2");
	} finally {
		db.close();
	}
}

/** The rows of `table` in the store at `dataDir` (a reader beside a running server's writer), and its version. */
function read(dataDir: string, table: string): { readonly version: number; readonly rows: readonly unknown[] } {
	const db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	try {
		const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(table) as {
			definition: string;
		};
		const rows = db.prepare(`SELECT * FROM "${table}" ORDER BY "token"`).all();
		return { version: (JSON.parse(definition) as { version: number }).version, rows };
	} finally {
		db.close();
	}
}

describe("a store with version 1 of the secret tables", () => {
	it("opens: the committed row stays committed, the pending write moves into `secrets` and is recovered", async () => {
		const first = await testServer({}, context);
		await first.stop(context);
		writeVersion1(first.dataDir);
		const server = await testServer({ dataDir: first.dataDir }, context);
		try {
			// The secrets plugin's startup recovery clears the moved write once the store is live.
			await eventually(() => {
				const tokens = read(server.dataDir, SECRETS).rows.map((row) => (row as { token: string }).token);
				assert.deepEqual(tokens, ["committed-1"]);
				assert.deepEqual(read(server.dataDir, PENDING).rows, []);
			});
			await server.stop(context);
			const secrets = read(server.dataDir, SECRETS);
			assert.equal(secrets.version, 2);
			assert.deepEqual(
				secrets.rows.map((row) => {
					const { token, thing, committed } = row as { token: string; thing: string; committed: number };
					return { token, thing, committed };
				}),
				[{ token: "committed-1", thing: "t1", committed: 1 }],
			);
			assert.deepEqual(read(server.dataDir, PENDING).rows, [], "nothing left in version 1's pending table");
			assert.deepEqual(server.errors, []);
		} finally {
			await server.close(context);
			await first.close(context);
		}
	});
});
