// The base's stored definitions (`src/things/stored.ts`): every table the things store records, and every persisted
// document and job its writes store (a make with `making` and `made`, a thing's delete, a workspace's removal, a
// person's removal), is in `BASE_STORED` (a table at the version the store records), so the repo check compares each
// one with `src/things/stored.json`: one the things layer adds and leaves out of the list would go unchecked.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { BASE_STORED } from "../../src/things/stored.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { MADE, Seeded, TestArea } from "./kinds.ts";
import { personsRemovedStub, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The things store's rows in `table` of the store file at `path` (`chord_tables`, `chord_documents`). */
function storeRows(path: string, sql: string): Record<string, unknown>[] {
	const database = new DatabaseSync(path, { readOnly: true });
	try {
		return database.prepare(sql).all();
	} finally {
		database.close();
	}
}

describe("the base's stored definitions", () => {
	it("hold every table, persisted document and job the things store records, a table at its version", async () => {
		const making = Promise.withResolvers<void>();
		const made = Promise.withResolvers<void>();
		MADE.gate = making.promise;
		MADE.madeGate = made.promise;
		MADE.madeFails = 1;
		MADE.calls = 0;
		MADE.made.length = 0;
		const w = await world(context, [personsRemovedStub().plugin]);
		try {
			/** The documents the things store keeps now, by namespace and kind (a settled job's run goes). */
			const kinds = new Map<string, { readonly namespace: string; readonly kind: string }>();
			const look = () => {
				const rows = storeRows(
					w.path,
					"SELECT DISTINCT namespace, kind FROM chord_documents WHERE owner = 'pi.things.store'",
				);
				for (const { namespace, kind } of rows)
					kinds.set(`${namespace} ${kind}`, { namespace: String(namespace), kind: String(kind) });
			};
			const store = await w.host.get(ThingsStore, {}, context);
			const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const area = await store.makeWorkspace(
				{ kind: ids.kind(TestArea.name), workspace: pi, name: "Area", input: {}, by: BY },
				context,
			);
			// The seeded kind's `making` (held), then its `made` (held, then failing once: its retry state is stored).
			const seeded = store.make({ kind: Seeded.name, name: "s", workspace: area, input: {}, by: BY }, context);
			await eventually(
				() => MADE.making.length,
				(count) => count > 0,
			);
			look();
			making.resolve();
			await eventually(
				() => MADE.calls,
				(calls) => calls > 0,
			);
			look();
			made.resolve();
			await eventually(
				() => MADE.calls,
				(calls) => calls > 1,
			);
			look();
			await eventually(
				() => MADE.made.length,
				(count) => count > 0,
			);
			await store.remove({ workspace: area, thing: await seeded }, context);
			look();
			await store.removeWorkspace({ workspace: area }, context);
			look();
			const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
			await store.removePerson({ person: ada }, context);
			look();
			const tables = storeRows(w.path, "SELECT name, definition FROM chord_tables")
				.map(({ name, definition }) => ({ name: String(name), version: JSON.parse(String(definition)).version }))
				.filter(({ name }) => name.startsWith("pi.things.store:"));
			const listed = new Map(BASE_STORED.tables.map((table) => [`pi.things.store:${table.name}`, table.version]));
			assert.ok(tables.length > 0);
			for (const { name, version } of tables) assert.equal(listed.get(name), version, `${name} in BASE_STORED`);
			const jobs = new Set(BASE_STORED.jobs.map(({ name }) => name));
			const documents = new Set(BASE_STORED.documents.map(({ name }) => name));
			const recordedJobs = [...kinds.values()]
				.filter(({ namespace }) => namespace === "chord.jobs")
				.map(({ kind }) => kind);
			assert.deepEqual(
				[...new Set(recordedJobs)].sort(),
				[
					"pi.things.gone",
					"pi.things.made",
					"pi.things.making",
					"pi.things.remove",
					"pi.things.retire",
					"pi.things.sign-out",
				],
				"every persisted job ran",
			);
			for (const job of recordedJobs) assert.ok(jobs.has(job), `job ${job} in BASE_STORED`);
			const recordedDocuments = [...kinds.values()]
				.filter(({ kind }) => kind.startsWith("pi.things."))
				.map(({ kind }) => kind);
			for (const document of recordedDocuments.filter((kind) => !jobs.has(kind)))
				assert.ok(documents.has(document), `document ${document} in BASE_STORED`);
		} finally {
			MADE.madeFails = 0;
			MADE.gate = undefined;
			MADE.madeGate = undefined;
			await w.close(context);
		}
	});
});
