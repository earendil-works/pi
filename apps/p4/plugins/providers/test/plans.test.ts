// The model provider store reads one provider by key, the Pi's sign-in by `by_sign_in` and logins following a
// variable by `by_variable`, without sorting. Explain the statements the store prepares on a read-only connection.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import type { ProviderId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { envWorld } from "./env-world.ts";
import type { ProvidersServer } from "./server-world.ts";

const T = "pi.providers.model-providers:pi.providers.model-providers";

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
/** Every statement prepared since the case began. */
let prepared: string[];
let login: (key: string, variable?: string) => Promise<ProviderId>;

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

describe("the plans of the provider store's reads", () => {
	it("searches the key for one provider and by_sign_in for the Pi's own sign-in", async () => {
		const provider = await login("sk-a");
		const before = prepared.length;
		await store.rows.one.page({ provider }, 1, context);
		assertSearch(prepared.slice(before), "provider=?");
		// The live queries already prepared their first page during activation.
		await store.rows.radius.page({}, 1, context);
		assertSearch(
			prepared.filter((sql) => sql.includes('WHERE t."signIn" > ? ORDER BY')),
			`INDEX ${T}:by_sign_in`,
		);
	});

	it("search by_variable, first page and the page after a bookmark, and never sort", async () => {
		await login("sk-a", "A_KEY");
		await login("sk-b", "B_KEY");
		const first = await store.rows.following.page({}, 1, context);
		assert.ok(first.next !== undefined, "a second page");
		assertSearch(
			prepared.filter((sql) => sql.includes('WHERE t."variable" > ? ORDER BY')),
			`INDEX ${T}:by_variable`,
		);
		const before = prepared.length;
		await store.rows.following.page({}, 1, context, { after: first.next });
		assertSearch(prepared.slice(before), `INDEX ${T}:by_variable`);
	});
});

/** Each provider read in `statements` searches by `key` without a temporary sort. */
function assertSearch(statements: string[], key: string): void {
	const reads = [...new Set(statements)].filter((sql) => sql.includes(`"${T}"`));
	assert.ok(reads.length > 0, "the reads were caught");
	using database = new DatabaseSync(s.w.path, { readOnly: true });
	for (const sql of reads) {
		const steps = (database.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map(
			({ detail }) => detail,
		);
		assert.ok(
			steps.some((step) => step.includes("SEARCH") && step.includes(key)) &&
				!steps.some((step) => step.includes("TEMP B-TREE")),
			steps.join(" | "),
		);
	}
}
