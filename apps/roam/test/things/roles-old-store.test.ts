// A store with version 1 of the roles table (`pi.things.roles`, from before agents got no maker rows: target §11),
// opened: the table migrates to the current version, every maker row naming a session's agents is gone (an archived
// one too), and people's maker rows and the agents' other rows are kept as they were.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	partyKey,
	type Source,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Roles, RolesV1 } from "../../src/things/tables.ts";
import { TestArea } from "./kinds.ts";
import { world } from "./world.ts";

const ROLES = "pi.things.store:pi.things.roles";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const MAKER: Source = { kind: "system", as: "maker" };

/** The catalog's record of a table of `table`'s definition, as a store of its version recorded it. */
const recordOf = (table: typeof RolesV1) => ({
	table: ROLES,
	version: table.version,
	state: "ready",
	columns: table.record,
	key: table.key,
	fingerprint: table.fingerprint,
	indexes: Object.fromEntries(table.indexes),
});

/** Rewrites the stopped store at `path` to version 1's roles table, its rows kept: version 2's index back to v1's. */
function writeVersion1(path: string): void {
	const db = new DatabaseSync(path);
	try {
		db.exec(`DROP INDEX "${ROLES}:by_source_party"`);
		db.exec(`CREATE INDEX "${ROLES}:by_source" ON "${ROLES}" ("sourceKey", "at", "partyKey")`);
		db.exec(`UPDATE "${ROLES}" SET "$v" = 1`);
		db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`).run(
			ROLES,
			JSON.stringify(recordOf(RolesV1)),
		);
	} finally {
		db.close();
	}
}

/** The roles table's recorded version in the store at `path`. */
function versionOf(path: string): number {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(ROLES) as {
			definition: string;
		};
		return (JSON.parse(definition) as { version: number }).version;
	} finally {
		db.close();
	}
}

describe("a store with version 1 of the roles table", () => {
	it("opens: the agents' maker rows are gone, an archived one too; people's and the agents' others kept", async () => {
		const first = await world(context);
		const second = { w: undefined as Awaited<ReturnType<typeof world>> | undefined };
		try {
			const store = await thingsStore(first.host, context);
			const area = (name: string): Promise<WorkspaceId> =>
				store.makeWorkspace({ kind: TestArea.name, workspace: store.pi, name, input: {}, by: BY }, context);
			const [project, other, old, s1] = [await area("P"), await area("O"), await area("Old"), await area("S1")];
			const agents: Party = { kind: "agent", session: sessionOf(s1) };
			const ann: Party = { kind: "person", person: ids.person("ann") };
			const row = (workspace: WorkspaceId, party: Party, role: "admin" | "editor", source: Source) =>
				store.setRole({ workspace, party, role, source, by: source }, context);
			// As version 1 wrote them: the agents' maker rows (one at a place archived since), a person's, the agents' own.
			await row(project, agents, "admin", MAKER);
			await row(old, agents, "admin", MAKER);
			await row(project, ann, "admin", MAKER);
			await row(other, agents, "editor", BY);
			await store.setArchived({ workspace: old, parent: store.pi, archived: true }, context);
			await first.stop(context);
			writeVersion1(first.path);
			second.w = await world(context, [], { at: first.path });
			assert.equal(versionOf(first.path), Roles.version);
			const kept = second.w
				.rows("roles")
				.filter(({ at }) => at === project || at === other || at === old)
				.map(({ at, partyKey: key, role }) => [at, key, role])
				.sort();
			assert.deepEqual(
				kept,
				[
					[other, partyKey(agents), "editor"],
					[project, partyKey(ann), "admin"],
				].sort(),
				"the agents' maker rows gone, the rest kept",
			);
			assert.deepEqual(second.w.errors, []);
		} finally {
			await second.w?.close(context);
			await first.close(context);
		}
	});
});
