// A fresh build of an unchanged plugin must see a 1.11.0 document, not a new schema at the old version.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	method,
	nul,
	obj,
	oneOf,
	openStore,
	type PiRoamPrincipal,
	PluginName,
	sqliteBackend,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
import { Catalog, catalog } from "./plugins-by-release/1.11.0/catalog/contract.ts";

// The published schemas, independent of the snapshot generator and of the running Pi's imports.
const saved = catalog.document("saved", {
	version: 1,
	schema: obj({
		manifest: obj({
			name: PluginName,
			version: str(),
			title: str(),
			description: str(),
			icon: union([str(), nul()]),
			requires: arr(PluginName),
			default: oneOf("on", "off"),
		}),
		choice: obj({
			provider: str({ max: 200 }),
			model: str({ max: 200 }),
			thinking: oneOf("off", "minimal", "low", "medium", "high", "xhigh", "max"),
		}),
	}),
	initial: () => ({
		manifest: {
			name: ids.plugin("acme.catalog"),
			version: "1.0.0",
			title: "Catalog",
			description: "",
			icon: null,
			requires: [],
			default: "on" as const,
		},
		choice: { provider: "", model: "", thinking: "off" as const },
	}),
	persist: true,
	checkpointWhen: () => false,
});

const Seed = catalog.local("catalog", { version: 1, params: {}, members: { write: method() } });
const seed = defineFacet((host) =>
	host.serve(Seed, (_params, self) => {
		const doc = self.document(saved);
		return {
			write: async (ctx) => {
				await self.tx(async (tx) => {
					const draft = await tx.draft(doc);
					draft.manifest.title = "Remembered";
					draft.choice.model = "local";
				}, ctx);
				return null;
			},
		};
	}),
);

/** A host on the store in folder `dir`, as a Pi that started again opens it. */
async function open(dir: string) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(dir, "catalog.db"))), context);
	const host = createHost<PiRoamPrincipal>({
		store,
		readyTimeout: 1000,
		onError: (error) => assert.fail(String(error)),
	});
	return {
		host,
		close: async () => {
			await host.close(context);
			await store.close(context);
		},
	};
}

it("opens a saved PluginManifest and ModelChoice with an unchanged 1.11.0 plugin", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-released-store-"));
	try {
		const prior = await open(dir);
		try {
			await prior.host.load([{ name: "catalog", facet: seed }], context);
			await prior.host.root(async (ctx) => (await ctx.get(Seed, {})).write(ctx), context);
		} finally {
			await prior.close();
		}
		const now = await open(dir);
		try {
			const folder = fileURLToPath(new URL("./plugins-by-release/1.11.0/catalog", import.meta.url));
			await now.host.load([await pluginFacet(folder, "server", context)], context);
			assert.equal(
				await now.host.root(async (ctx) => (await ctx.get(Catalog, {})).read(ctx), context),
				"Remembered local",
			);
		} finally {
			await now.close();
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
