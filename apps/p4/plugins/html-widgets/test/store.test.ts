// The HTML widgets store (`store.ts`): the errors table's version 2 migrates version 1, its history's base (no store kept
// this table at version 1): a store version 1 wrote (each error `{ text, at }`, no reporter) opens with version 2, its
// errors read as none.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	EpochMs,
	type Facet,
	type Host,
	int,
	method,
	obj,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/p4/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { WidgetId, WidgetKind } from "../contract.ts";
import { htmlWidgetsPlugin } from "../plugin.ts";
import { ErrorsV1, serveStore, WidgetsStore } from "../store.ts";

/** Version 1's store: an object of the store's own name, so its table is the same one. */
const OldStore = htmlWidgetsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ widget: WidgetId, version: int(), errors: arr(obj({ text: str(), at: EpochMs })) })),
	},
});

/** Serves `OldStore`: puts a row of the errors table as version 1 declared it. */
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const errors = self.table(ErrorsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(errors, row);
					return null;
				}, ctx),
		};
	});
});

let path: string;

beforeEach(async () => {
	path = join(await mkdtemp(join(tmpdir(), "p4-html-widgets-store-")), "store.db");
});

afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));

describe("an old store", () => {
	it("version 1's errors open with version 2, read as none: they name no reporter", async () => {
		const widget = ids.thing("chart", WidgetKind);
		const row = {
			widget,
			version: 3,
			errors: [
				{ text: "TypeError: x is undefined", at: ids.epochMs(1_765_000_000_000) },
				{ text: "", at: ids.epochMs(1_765_000_000_001) },
			],
		};
		await on(oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(row, context);
		});
		await on(
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(WidgetsStore, {}, context);
				const read = await store.errors.ofWidget.page({ widget }, 10, context);
				assert.deepEqual(read.items, [{ version: 3, errors: [] }]);
			},
		);
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: htmlWidgetsPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
