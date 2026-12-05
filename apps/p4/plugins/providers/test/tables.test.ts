// The model providers' store tables (`model-provider-store.ts`) across their versions: an old store's rows read by the
// new definitions, the renamed columns carrying their values (data.md, "The test every change needs"). Version 1 of
// `providers.model-providers` called the model provider's id `thing` and its pi-ai provider's `provider`, version 1 of
// `providers.pending-credentials` the model provider's id `thing`, version 1 of `providers.device` the row's key
// `device` and the device id `id`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	local,
	ModelProviderV1,
	method,
	NO_TIME,
	obj,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
	unknown,
} from "@earendil-works/p4/v1";
import { openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import type { ProviderChange } from "../contract.server.ts";
import { Device, DeviceV1, PendingCredentials, PendingCredentialsV1, Rows, RowsV1 } from "../model-provider-store.ts";
import { own } from "./own-ids.ts";

/** The store's object as far as the old rows' write and the new read need it: of the store's own name, so the tables are the same ones. */
const StoreObject = local("providers.model-providers", {
	version: 1,
	params: {},
	members: { write: method(obj({})), read: method(obj({}), unknown()) },
});

/** A model provider, its pi-ai provider, a pending write's id and the device id, as the old code wrote them. */
const PROVIDER = ids.thing("p1", ModelProviderV1);
const PROVIDER_TYPE = own.providerType("anthropic");
const OPERATION = own.operation("op-1");
const DEVICE = own.device("device-1");
const CHANGE: ProviderChange = { method: "api_key" };

/** Version 1's rows, written through its tables. */
const oldFacet = defineFacet((host) => {
	host.serve(StoreObject, (_params, self) => {
		const rows = self.table(RowsV1);
		const pending = self.table(PendingCredentialsV1);
		const device = self.table(DeviceV1);
		return {
			write: (_args, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, {
						thing: PROVIDER,
						provider: PROVIDER_TYPE,
						method: "oauth",
						token: "token",
						revision: "r1",
						failedAt: NO_TIME,
						models: [own.model("small")],
						holder: "",
					});
					tx.put(pending, {
						thing: PROVIDER,
						operation: OPERATION,
						signIn: true,
						expectedRevision: "r1",
						change: CHANGE,
					});
					tx.put(device, { device: "pi", id: DEVICE });
					return null;
				}, ctx),
			read: async () => null,
		};
	});
});

/** The current tables, read by key. */
const newFacet = defineFacet((host) => {
	host.serve(StoreObject, (_params, self) => {
		const rows = self.table(Rows);
		const pending = self.table(PendingCredentials);
		const device = self.table(Device);
		return {
			write: async () => null,
			read: (_args, ctx) =>
				self.tx(
					async (tx) => ({
						row: await tx.get(rows, { provider: PROVIDER }),
						pending: await tx.get(pending, { provider: PROVIDER }),
						device: await tx.get(device, { slot: "pi" }),
					}),
					ctx,
				),
		};
	});
});

describe("an old store's model providers, pending writes and device", () => {
	it("read with the model provider as `provider`, its pi-ai provider as `providerType`, the device id as `device`", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-providers-tables-v1-"));
		const path = join(dir, "store.sqlite");
		try {
			await on(path, oldFacet, async (host) => {
				await (await host.get(StoreObject, {}, context)).write({}, context);
			});
			await on(path, newFacet, async (host) => {
				const read = await (await host.get(StoreObject, {}, context)).read({}, context);
				assert.deepEqual(read, {
					row: {
						provider: PROVIDER,
						providerType: PROVIDER_TYPE,
						method: "oauth",
						token: "token",
						revision: "r1",
						failedAt: 0,
						models: ["small"],
						holder: "",
					},
					pending: {
						provider: PROVIDER,
						operation: OPERATION,
						signIn: true,
						expectedRevision: "r1",
						change: CHANGE,
					},
					device: { slot: "pi", device: DEVICE },
				});
			});
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

/** A host on the store file at `path` with `facet` loaded as the providers plugin, for `work`; closed after it. */
async function on(path: string, facet: Facet<P4Principal>, work: (host: Host<P4Principal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const errors: unknown[] = [];
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		onError: (error) => errors.push(error),
	});
	try {
		await host.load([{ name: "@earendil-works/p4-providers", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
	assert.deepEqual(errors, []);
}
