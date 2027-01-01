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
	evolveTable,
	json,
	method,
	nul,
	obj,
	oneOf,
	openStore,
	type PiRoamPrincipal,
	PluginManifest,
	PluginManifestV2,
	PluginName,
	type Static,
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

it("opens a saved PluginManifestV2 and ModelChoice with an unchanged 1.11.0 plugin", async () => {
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

/** The row both versions of the table below hold. */
const MANIFEST = {
	name: ids.plugin("acme.catalog"),
	version: "1.0.0",
	title: "Kept",
	description: "",
	icon: null,
	requires: [],
	default: "on" as const,
};

// As plugins.md §6 shows it: what the author's version 1 said as `PluginManifestV2` before he raised his Pi Roam.
const RowsV1 = catalog.table("rows", {
	version: 1,
	columns: { id: str(), manifest: json(PluginManifest, { version: 1 }) },
	key: ["id"],
});
const Rows = evolveTable(RowsV1, (t) =>
	t.json("manifest", json(PluginManifestV2, { version: 2, migrate: (old) => old as Static<typeof PluginManifestV2> })),
);

/** The store over `table`, either version of it. */
const Kept = catalog.local("kept", { version: 1, params: {}, members: { put: method(), title: method(nul(), str()) } });
const keeping = (table: typeof Rows) =>
	defineFacet((host) =>
		host.serve(Kept, (_params, self) => {
			const rows = self.table(table);
			return {
				put: async (ctx) => {
					await self.tx((tx) => tx.put(rows, { id: "a", manifest: MANIFEST }), ctx);
					return null;
				},
				title: async (ctx) => (await self.tx((tx) => tx.get(rows, { id: "a" }), ctx))?.manifest.title ?? "gone",
			};
		}),
	);

it("opens an author's table with a Pi schema that moved, its version 1 taking the older one by its name of now", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-released-table-"));
	try {
		// The two versions hold the same row; only the schema's definition differs.
		for (const table of [RowsV1 as unknown as typeof Rows, Rows]) {
			const at = await open(dir);
			try {
				await at.host.load([{ name: "catalog", facet: keeping(table) }], context);
				await at.host.root(async (ctx) => {
					const kept = await ctx.get(Kept, {});
					if (table !== Rows) await kept.put(ctx);
					assert.equal(await kept.title(ctx), "Kept");
				}, context);
			} finally {
				await at.close();
			}
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
