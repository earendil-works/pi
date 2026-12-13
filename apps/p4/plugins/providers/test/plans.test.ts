// The plans of the model providers' store's reads of the rows following a variable (testing.md rule 6), as SQLite runs
// them on the store's own file: `rows.following` searches `by_variable` (first page and the page after a bookmark) and
// never sorts in a temporary B-tree. The statements are caught as the store prepares them and explained on a second,
// read-only connection.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { ModelProviderStore } from "../own.server.ts";
import { envWorld } from "./env-world.ts";
import type { ProvidersServer } from "./server-world.ts";

const T = "pi.providers.model-providers:pi.providers.model-providers";

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
/** Every statement prepared since the case began. */
let prepared: string[];
let login: (key: string, variable?: string) => Promise<unknown>;

beforeEach(async () => {
	prepared = [];
	const prepare = DatabaseSync.prototype.prepare;
	mock.method(DatabaseSync.prototype, "prepare", function (this: DatabaseSync, sql: string) {
		prepared.push(sql);
		return prepare.call(this, sql);
	});
	const world = await envWorld();
	s = world.s;
	login = world.login;
	store = await s.host.get(ModelProviderStore, {}, context);
});

afterEach(async () => {
	mock.restoreAll();
	await s.close();
});

describe("the plans of the rows following a variable", () => {
	it("search by_variable, first page and the page after a bookmark, and never sort", async () => {
		await login("sk-a", "A_KEY");
		await login("sk-b", "B_KEY");
		const before = prepared.length;
		const first = await store.rows.following.page({}, 1, context);
		assert.ok(first.next !== undefined, "a second page");
		await store.rows.following.page({}, 1, context, { after: first.next });
		const reads = [...new Set(prepared.slice(before))].filter((sql) => sql.includes(`"${T}"`));
		assert.ok(reads.length > 0, "the reads were caught");
		using database = new DatabaseSync(s.w.path, { readOnly: true });
		for (const sql of reads) {
			const steps = (database.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map(
				({ detail }) => detail,
			);
			assert.ok(
				steps.some((step) => step.includes(`INDEX ${T}:by_variable`)) &&
					!steps.some((step) => step.includes("TEMP B-TREE")),
				steps.join(" | "),
			);
		}
	});
});
