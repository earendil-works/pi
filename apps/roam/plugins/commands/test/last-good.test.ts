// A store from before the config reader, which kept the last `keybindings.json` that read in the table
// `pi.commands.last-good` of the object `pi.commands.pi-keys-source` (version 1, one row), opened by the plugin that no
// longer declares it: the server starts, the keys served are the file's alone (a file that doesn't parse at the start
// applies nothing, the old row never stands in for it), and the old table is left as it was, its row and its catalog
// record untouched (Chord has no table removal: an undeclared table stays, unread, as a removed kind's rows do).

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	json,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../../../test/support.ts";
import { PiKeys, PiKeysFile, type StoredChanges, StoredChangesSchema } from "../own.ts";
import { commandsPlugin } from "../plugin.ts";

/** Version 1's table, as the plugin declared it before the config reader. */
const LastGoodV1 = commandsPlugin.table("last-good", {
	version: 1,
	columns: { file: str(), changes: json(StoredChangesSchema, { version: 1 }) },
	key: ["file"],
});

/** An object of the old one's name, so the table it writes is the one version 1 wrote. */
const OldSource = commandsPlugin.local("pi-keys-source", {
	version: 1,
	params: {},
	members: { put: method(obj({ file: str(), changes: StoredChangesSchema })) },
});

/** The SQL table of the old object's table. */
const TABLE = "pi.commands.pi-keys-source:pi.commands.last-good";

/** Writes version 1's row into the server store at `path`, as the plugin before the reader kept it. */
async function writeVersion1(path: string, changes: StoredChanges): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	const facet = defineFacet((h) => {
		h.serve(OldSource, (_params, self) => {
			const rows = self.table(LastGoodV1);
			return {
				put: (row, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, row);
						return null;
					}, ctx),
			};
		});
	});
	try {
		await host.load([{ name: "commands", facet }], context);
		await (await host.get(OldSource, {}, context)).put({ file: "keybindings.json", changes }, context);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

/** The old table's catalog record and rows, as the store at `path` holds them. */
function oldTable(path: string): { readonly record: string; readonly rows: unknown[] } {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		// The catalog's record and the table's rows, as the store wrote them (the test's own SQL).
		const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(TABLE) as {
			definition: string;
		};
		return { record: definition, rows: db.prepare(`SELECT * FROM "${TABLE}"`).all() };
	} finally {
		db.close();
	}
}

const OLD: StoredChanges = { "pi.terminals.new-terminal": { add: ["mod+t"] } };
const NOW: StoredChanges = { "pi.chrome.text-reset": { remove: ["mod+0"] } };

describe("a store with the keys' last-good table", () => {
	it("opens: the keys are the file's alone, and the old table stays as it was", async () => {
		const options = { leaveOut: onlyBuiltIns("commands", "preferences"), bases: "installed" } as const;
		const first = await testServer(options, context);
		let server: TestServer | undefined;
		try {
			await first.stop(context);
			const path = join(first.dataDir, "server", "store.sqlite");
			await writeVersion1(path, OLD);
			const before = oldTable(path);
			assert.equal(before.rows.length, 1, "version 1's row is there");
			await writeFile(join(first.dataDir, "keybindings.json"), "{ not json");
			server = await testServer({ ...options, dataDir: first.dataDir }, context);
			const anna = await owner(server, context);
			const client = await server.client(anna, context);
			const file = await client.get(PiKeysFile, {}, context);
			const pi = await until(
				file.layers,
				(layers) => layers.pi.kind === "unreadable",
				within("the Pi's layer unreadable", context),
			);
			assert.equal(pi.pi.kind === "unreadable" && pi.pi.held, false, "no last good keys at a start");
			const keys = await client.get(PiKeys, {}, context);
			assert.deepEqual(keys.keys.value, {}, "the old row never stands in for the file");
			await writeFile(join(first.dataDir, "keybindings.json"), JSON.stringify(NOW));
			await until(keys.keys, (now) => isDeepStrictEqual(now, NOW), within("the file's keys", context));
			await server.stop(context);
			assert.deepEqual(oldTable(path), before, "the old table is neither read into nor written");
			assert.deepEqual(server.errors, []);
		} finally {
			await server?.close(context);
			await first.close(context);
		}
	});
});
