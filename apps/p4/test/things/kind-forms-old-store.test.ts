// A store with version 1 of the kinds' recorded forms (`pi.things.kind-forms`, its ticks without `here`), opened by
// the things store: the table migrates to version 2, and a kind no plugin registers any more is answered by its
// version 1 record read as version 2 (each tick read where its rung lives, as every tick was before `here`).

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowObserver, type Source, type ThingId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { KindForms, KindFormsV1, NO_PARENT } from "../../src/things/tables.ts";
import { CHAINED_FACET, Chained } from "./kinds.ts";
import { world, worldWithEngine } from "./world.ts";

const FORMS = "pi.things.store:pi.things.kind-forms";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/**
 * Rewrites the stopped store in the SQLite file at `path` to version 1 of the forms table: each recorded tick without
 * `here`, each cell at its JSON version 1, the catalog's record version 1's.
 */
function writeVersion1(path: string): void {
	const db = new DatabaseSync(path);
	try {
		const rows = db.prepare(`SELECT "kind", "ticks" FROM "${FORMS}"`).all() as { kind: string; ticks: string }[];
		for (const { kind, ticks } of rows) {
			// The cell as version 2 wrote it (the test's own SQL: JSON text or null).
			const value = JSON.parse(ticks) as { ticks: Record<string, unknown>[] } | null;
			const old = value === null ? null : { ...value, ticks: value.ticks.map(({ here: _here, ...tick }) => tick) };
			db.prepare(`UPDATE "${FORMS}" SET "ticks" = ?, "ticks$v" = 1, "$v" = 1 WHERE "kind" = ?`).run(
				JSON.stringify(old),
				kind,
			);
		}
		db.prepare(`INSERT OR REPLACE INTO chord_tables (name, definition) VALUES (?, ?)`).run(
			FORMS,
			JSON.stringify({
				table: FORMS,
				version: KindFormsV1.version,
				state: "ready",
				columns: KindFormsV1.record,
				key: KindFormsV1.key,
				fingerprint: KindFormsV1.fingerprint,
				indexes: Object.fromEntries(KindFormsV1.indexes),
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

describe("a store with version 1 of the kinds' recorded forms", () => {
	it("opens: the table migrates, and a kind no plugin registers is answered by its version 1 record", async () => {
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
			await first.stop(context);
			writeVersion1(first.path);
			assert.equal(recordedVersion(first.path), 1);
			// The chained kind's plugin is gone: its thing is answered by what version 1 recorded.
			const { w, engine } = await worldWithEngine(context, [], { at: first.path });
			try {
				assert.equal(recordedVersion(w.path), KindForms.version);
				const attached = await engine.attach(pi, { kind: "person", person }, QUIET);
				try {
					const relic = attached?.value[thing];
					// Editor at Pi: Publish (Editor), not Moderate (Admin); at version 0, never leave to act.
					assert.deepEqual({ version: relic?.version, ticks: relic?.ticks }, { version: 0, ticks: ["publish"] });
				} finally {
					attached?.detach();
				}
				assert.deepEqual(w.errors, []);
			} finally {
				await w.close(context);
			}
		} finally {
			await first.close(context);
		}
	});
});
