// A store written with version 1 of the requests table (`pi.things.requests`), opened by the things layer: it migrates
// to the current version, every request told when it settles (`notice` true, as version 1 told them all), its rows
// read back as they were, and the closed requests' index is gone.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Question } from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Requests, RequestsV1 } from "../../src/things/request-tables.ts";
import { TestArea } from "./kinds.ts";
import { storedRows, world } from "./world.ts";

const REQUESTS = "pi.things.store:pi.things.requests";
const by = { kind: "plugin", plugin: ids.plugin("test.requests-old-store") } as const;

/** Rewrites the stopped store at `path` to version 1's requests table, its rows kept. */
function writeVersion1(path: string): void {
	const db = new DatabaseSync(path);
	try {
		db.exec(`ALTER TABLE "${REQUESTS}" DROP COLUMN "notice"`);
		db.exec(`CREATE INDEX "${REQUESTS}:by_closed" ON "${REQUESTS}" ("closedAt", "request")`);
		db.exec(`UPDATE "${REQUESTS}" SET "$v" = 1`);
		const record = {
			table: REQUESTS,
			version: RequestsV1.version,
			state: "ready",
			columns: RequestsV1.record,
			key: RequestsV1.key,
			fingerprint: RequestsV1.fingerprint,
			indexes: Object.fromEntries(RequestsV1.indexes),
		};
		db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`).run(
			REQUESTS,
			JSON.stringify(record),
		);
	} finally {
		db.close();
	}
}

/** The requests table's recorded version and its indexes' names, in the store at `path`. */
function catalog(path: string): { version: number; indexes: string[] } {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(REQUESTS) as {
			definition: string;
		};
		const indexes = db
			.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? ORDER BY name`)
			.all(REQUESTS) as { name: string }[];
		return {
			version: (JSON.parse(definition) as { version: number }).version,
			indexes: indexes.map(({ name }) => name),
		};
	} finally {
		db.close();
	}
}

describe("a store with version 1 of the requests table", () => {
	it("opens: every request told when it settles, its rows as they were, no closed requests' index", async () => {
		const first = await world(context, []);
		const store = await thingsStore(first.host, context);
		const workspace = await store.makeWorkspace(
			{ workspace: store.pi, kind: TestArea.name, name: "Release", input: {}, by },
			context,
		);
		const person = await store.createPerson({ name: "Ada", madeBy: by }, context);
		await store.setRole(
			{ workspace, party: { kind: "person", person }, role: "participant", source: by, by },
			context,
		);
		const things = await first.host.get(Things, {}, context);
		const { request } = await raiseAsServer(
			things,
			Question,
			{ workspace, by, input: { question: "Ship it?" }, why: "Ready" },
			context,
		);
		await first.stop(context);
		writeVersion1(first.path);
		assert.equal(catalog(first.path).version, 1);
		const w = await world(context, [], { at: first.path });
		try {
			await w.stop(context);
			const after = catalog(w.path);
			assert.equal(after.version, Requests.version);
			assert.ok(!after.indexes.includes(`${REQUESTS}:by_closed`), "the closed requests' index is gone");
			const [row] = storedRows(w.path, "requests");
			assert.partialDeepStrictEqual(row, { request, workspace, notice: 1 });
		} finally {
			await w.close(context);
			await first.close(context);
		}
	});
});
