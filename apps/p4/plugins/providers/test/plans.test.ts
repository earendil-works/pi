// The model provider store reads one provider by key, logins following a variable by `by_variable`, owners' key values
// by `by_key_from`, one configuration by key and those with an owner's header value by `by_values`, without sorting. Explain the statements the store prepares on a read-only connection.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { NO_CONFIG, type ProviderId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { envWorld } from "./env-world.ts";
import type { ProvidersServer } from "./server-world.ts";

const T = "pi.providers.model-providers:pi.providers.model-providers";
const C = "pi.providers.model-providers:pi.providers.configs";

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
	it("searches the key for one provider", async () => {
		const provider = await login("sk-a");
		const before = prepared.length;
		await store.rows.one.page({ provider }, 1, context);
		assertSearch(prepared.slice(before), "provider=?");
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

describe("the plans of the configuration reads", () => {
	it("search by_key_from for owners' key values, and never sort", async () => {
		for (const name of ["A_KEY", "B_KEY"]) {
			await store.setKeyValue({ provider: await login("sk"), keyValue: `$${name}`, revision: NO_CONFIG }, context);
		}
		await store.rows.keyValues.page({}, 1, context);
		// Prepared once, maybe before the case's own read (the variables follow it): every statement of it.
		assertSearch(
			prepared.filter((sql) => sql.includes('WHERE t."keyFrom" = ? ORDER BY')),
			`INDEX ${T}:by_key_from`,
		);
	});

	it("search the key for one configuration, by_values for owners' header values, and never sort", async () => {
		for (const name of ["A", "B"]) {
			const provider = await login("sk");
			await store.setHeaderValue({ provider, name: "X-Token", value: `$${name}`, revision: NO_CONFIG }, context);
		}
		const provider = await login("sk");
		await store.setHeader({ provider, owner: true, name: "X-Plain", value: "p" }, context);
		await store.configs.one.page({ provider }, 1, context);
		const first = await store.configs.withValues.page({}, 1, context);
		assert.ok(first.next !== undefined, "a second page");
		// Prepared once, maybe before the case's own read (the variables follow them): every statement of each.
		assertSearch(
			prepared.filter((sql) => sql.includes('WHERE t."provider" = ?')),
			"provider=?",
			C,
		);
		assertSearch(
			prepared.filter((sql) => sql.includes('WHERE t."hasValues" = ? ORDER BY')),
			`INDEX ${C}:by_values`,
			C,
		);
	});
});

/** Each read of table `table` in `statements` searches by `key` without a temporary sort. */
function assertSearch(statements: string[], key: string, table = T): void {
	const reads = [...new Set(statements)].filter((sql) => sql.includes(`"${table}"`));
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
