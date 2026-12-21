// A store with an older version of the kinds' recorded forms (`pi.things.kind-forms`), opened by the things store:
// version 1 (its ticks without `here`) and version 2 (no `placeAtLeast`) migrate to the current one, and a kind no
// plugin registers any more is answered by its old record read as the current one (each tick of version 1 read where
// its rung lives, as every tick was before `here`; a record of version 2 asking no rung at a place, as none did).

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	type Source,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { KindForms, KindFormsV1, KindFormsV2, NO_PARENT } from "../../src/things/tables.ts";
import { CHAINED_FACET, Chained, TestArea } from "./kinds.ts";
import { world, worldWithEngine } from "./world.ts";

const FORMS = "pi.things.store:pi.things.kind-forms";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/**
 * Rewrites the stopped store in the SQLite file at `path` to version `version` (1 or 2) of the forms table: each record
 * without `placeAtLeast` (and at version 1 each tick without `here`), each cell at that JSON version, the catalog's
 * record that version's.
 */
function writeVersion(path: string, version: 1 | 2): void {
	const table = version === 1 ? KindFormsV1 : KindFormsV2;
	const db = new DatabaseSync(path);
	try {
		const rows = db.prepare(`SELECT "kind", "ticks" FROM "${FORMS}"`).all() as { kind: string; ticks: string }[];
		for (const { kind, ticks } of rows) {
			// The cell as version 2 wrote it (the test's own SQL: JSON text or null).
			const value = JSON.parse(ticks) as { ticks: Record<string, unknown>[]; placeAtLeast?: unknown } | null;
			const { placeAtLeast: _placeAtLeast, ...v2 } = value ?? { ticks: [] };
			const v1 = { ...v2, ticks: v2.ticks.map(({ here: _here, ...tick }) => tick) };
			const old = value === null ? null : version === 1 ? v1 : v2;
			db.prepare(`UPDATE "${FORMS}" SET "ticks" = ?, "ticks$v" = ?, "$v" = ? WHERE "kind" = ?`).run(
				JSON.stringify(old),
				version,
				version,
				kind,
			);
		}
		db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`).run(
			FORMS,
			JSON.stringify({
				table: FORMS,
				version: table.version,
				state: "ready",
				columns: table.record,
				key: table.key,
				fingerprint: table.fingerprint,
				indexes: Object.fromEntries(table.indexes),
			}),
		);
	} finally {
		db.close();
	}
}

/** The forms table's version as the store's catalog records it. */
function recordedVersion(path: string): number {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		const { definition } = db.prepare(`SELECT definition FROM chord_tables WHERE name = ?`).get(FORMS) as {
			definition: string;
		};
		return (JSON.parse(definition) as { version: number }).version;
	} finally {
		db.close();
	}
}

/** An observer that keeps nothing: the answers are read once, as attached. */
const QUIET: FollowObserver<unknown> = { advance: () => {}, end: () => {} };

describe("a store with an older version of the kinds' recorded forms", () => {
	for (const version of [1, 2] as const)
		it(`opens version ${version}: the table migrates, and a kind no plugin registers is answered by its old record`, async () => {
			const first = await world(context, [CHAINED_FACET]);
			let thing: ThingId;
			let person: ReturnType<typeof ids.person>;
			try {
				const store = await first.host.get(ThingsStore, {}, context);
				const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
				person = await store.createPerson({ name: "Ada", madeBy: BY }, context);
				await store.setRole(
					{ workspace: pi, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
					context,
				);
				thing = ids.thing(
					await store.make({ kind: Chained.name, workspace: pi, name: "Relic", input: {}, by: BY }, context),
				);
				const below = await store.makeWorkspace(
					{ kind: TestArea.name, workspace: pi, name: "Below", input: {}, by: BY },
					context,
				);
				await first.stop(context);
				writeVersion(first.path, version);
				assert.equal(recordedVersion(first.path), version);
				// The chained kind's plugin is gone: its thing is answered by its old record.
				const { w, engine } = await worldWithEngine(context, [], { at: first.path });
				try {
					assert.equal(recordedVersion(w.path), KindForms.version);
					const attached = await engine.attach(pi, { kind: "person", person }, QUIET);
					try {
						const relic = attached?.value[thing];
						// Editor at Pi: Publish (Editor), not Moderate (Admin); at version 0, never leave to act.
						assert.deepEqual(
							{ version: relic?.version, ticks: relic?.ticks },
							{ version: 0, ticks: ["publish"] },
						);
					} finally {
						attached?.detach();
					}
					// The old record migrated asks no rung at a place (`placeAtLeast` null): an Editor hides it below.
					const reopened = await w.host.get(ThingsStore, {}, context);
					await reopened.setSwitch(
						{
							workspace: below,
							item: { kind: "thing", thing },
							shown: false,
							caller: { kind: "person", person },
						},
						context,
					);
					assert.deepEqual(w.errors, []);
				} finally {
					await w.close(context);
				}
			} finally {
				await first.close(context);
			}
		});
});
