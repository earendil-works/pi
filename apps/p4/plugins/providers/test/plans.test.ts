// The model provider store reads one provider by key and one configuration by key, without sorting. Explain the
// statements the store prepares on a read-only connection.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import type { ProviderId } from "../contract.ts";
import { ModelProviderStore } from "../own.server.ts";
import { keyWorld } from "./key-world.ts";
import type { ProvidersServer } from "./server-world.ts";

const T = "pi.providers.model-providers:pi.providers.model-providers";
const C = "pi.providers.model-providers:pi.providers.configs";

let s: ProvidersServer;
let store: Reference<typeof ModelProviderStore>;
/** Every statement prepared since the case began. */
let prepared: string[];
let login: (key: string) => Promise<ProviderId>;

beforeEach(async () => {
	prepared = [];
	const prepare = DatabaseSync.prototype.prepare;
	mock.method(DatabaseSync.prototype, "prepare", function (this: DatabaseSync, sql: string) {
		prepared.push(sql);
		return prepare.call(this, sql);
	});
	const world = await keyWorld();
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
});

describe("the plans of the configuration reads", () => {
	it("search the key for one configuration, and never sort", async () => {
		const provider = await login("sk");
		await store.setHeader({ provider, owner: true, name: "X-Plain", value: "p" }, context);
		const before = prepared.length;
		await store.configs.one.page({ provider }, 1, context);
		assertSearch(prepared.slice(before), "provider=?", C);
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
