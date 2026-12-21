// Radius's model lists per sign-in (`models-lists.ts`) on the real server against the stand-in Radius: a sign-in's list
// is saved under its id as the gateway gave it, less the models Pi Roam can't use, at Pi Roam's own time of the save;
// signing out deletes it; a list of a sign-in no longer current goes, whether another sign-in takes its place or the Pi
// starts signed out; a saved list that can't be read says the models can't be listed (`modelsUnlisted`). And on a store
// alone: a list version 1 saved (pi-ai's entry) reads as version 2's `AccountCatalog`, its models, check time (none: 0)
// and origin kept; a save stores Pi Roam's time of it, never pi-ai's check time.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	nul,
	num,
	obj,
	openStore,
	opt,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
	union,
	unknown,
	until,
} from "@earendil-works/pi-roam/v1";
import { type AnyModel, callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { AccountCatalog } from "@earendil-works/pi-roam/v1/server/providers";
import { TEST_PLACES, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccountSignIn } from "../account-sign-in.ts";
import { ListsV1, modelsLists, SignInList } from "../models-lists.ts";
import { radiusPlugin } from "../plugin.ts";
import { type GatewayModel, gatewayModel } from "./radius.ts";
import { type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;
let next: TestServer | undefined;

/** A server against the stand-in for each case of the `describe` it is called in. */
function eachWithServer(): void {
	beforeEach(async () => {
		w = await radiusWorld();
	});
	afterEach(async () => {
		await next?.close(context);
		next = undefined;
		await w?.close();
	});
}

/** A saved list as its row holds it: the sign-in's id and the ids of its models. */
type Saved = { readonly signIn: string; readonly models: readonly string[] };

/** The lists' table as the store names it. */
const LISTS = `"pi.radius.models-offered:pi.radius.models-lists"`;

/** The lists saved in the store at `dataDir`, read from the table by name (no `/v1` read lists them). */
function savedIn(dataDir: string): readonly Saved[] {
	using db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	const rows = db.prepare(`SELECT signIn, entry FROM ${LISTS} ORDER BY signIn`).all() as {
		signIn: string;
		entry: string;
	}[];
	return rows.map(({ signIn, entry }) => ({
		signIn,
		models: (JSON.parse(entry) as { models: { id: string }[] }).models.map(({ id }) => id),
	}));
}

/** The current sign-in's id on `t`. */
async function signInOf(t: TestServer): Promise<string | undefined> {
	return (await t.host.get(RadiusAccountSignIn, {}, context)).access.value?.signIn;
}

/** Runs `fn` with Radius's models held on `t`, once their list was fetched. */
function holdingListed(t: TestServer, fn: () => Promise<void>): Promise<void> {
	return w.holdingModels(async (ref, ctx) => {
		await until(ref.modelsRefreshedAt, ({ kind }) => kind === "refreshed", within("the list fetched", ctx));
		await fn();
	}, t);
}

/** Stops the world's server, changes its store by `sql` (statements and their arguments), and starts it again. */
async function changedStore(sql: readonly (readonly [string, ...string[]])[]): Promise<TestServer> {
	await w.t.stop(context);
	{
		using db = new DatabaseSync(join(w.t.dataDir, "server", "store.sqlite"));
		for (const [statement, ...args] of sql) db.prepare(statement).run(...args);
	}
	return testServer({ plugins: [TEST_PLACES], dataDir: w.t.dataDir }, context);
}

describe("a sign-in's list", () => {
	eachWithServer();

	it("is saved under the sign-in at Pi Roam's time of the save, and goes with its sign-out", async () => {
		w.radius.models = [gatewayModel("org-alpha")];
		const before = Date.now();
		await w.signIn();
		const signIn = await signInOf(w.t);
		await holdingListed(w.t, async () => {
			assert.deepEqual(savedIn(w.t.dataDir), [{ signIn, models: ["org-alpha"] }]);
			const { checkedAt } = JSON.parse(rawEntry(w.t.dataDir)) as { checkedAt: number };
			assert.ok(checkedAt >= before && checkedAt <= Date.now(), "Pi Roam's clock");
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await eventually(
				async () => savedIn(w.t.dataDir),
				(rows) => rows.length === 0,
			);
		});
	});

	it("holds only the models Pi Roam can use", async () => {
		// Wire input a gateway may send, its cost incomplete: not a `GatewayModel` the stand-in's type knows.
		const cheap = { ...gatewayModel("org-cheap"), cost: { input: 1 } } as unknown as GatewayModel;
		w.radius.models = [gatewayModel("org-alpha"), cheap];
		await w.signIn();
		const signIn = await signInOf(w.t);
		await holdingListed(w.t, async () => {
			assert.deepEqual(savedIn(w.t.dataDir), [{ signIn, models: ["org-alpha"] }]);
		});
	});

	it("goes when another sign-in takes its place, also after a restart", async () => {
		w.radius.models = [gatewayModel("org-old")];
		await w.signIn();
		const old = await signInOf(w.t);
		await holdingListed(w.t, async () => {});
		next = await w.t.restart(context);
		w.radius.models = [gatewayModel("org-new")];
		await signInRadius(next.host, context);
		const login = await next.host.get(RadiusAccountSignIn, {}, context);
		const now = await until(
			login.access,
			(access) => access !== null && access.signIn !== old,
			within("signed in again", context),
		);
		await holdingListed(next, async () => {
			assert.deepEqual(savedIn(next!.dataDir), [{ signIn: now!.signIn, models: ["org-new"] }]);
		});
	});

	it("goes as the object opens on a Pi that starts signed out", async () => {
		await w.signIn();
		await holdingListed(w.t, async () => {});
		const raw = rawEntry(w.t.dataDir);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		await eventually(
			async () => savedIn(w.t.dataDir),
			(rows) => rows.length === 0,
		);
		// A list a stop left behind: its sign-in no longer current.
		next = await changedStore([
			[`INSERT INTO ${LISTS} (signIn, entry, "entry$v", "$v") VALUES (?, ?, 1, 1)`, "stale", raw],
		]);
		await w.holdingModels(async (ref) => {
			assert.deepEqual(ref.modelsRefreshedAt.value, { kind: "none" });
			await eventually(
				async () => savedIn(next!.dataDir),
				(rows) => rows.length === 0,
			);
		}, next);
	});
});

describe("a saved list that can't be read", () => {
	eachWithServer();

	it("says the models can't be listed", async () => {
		await w.signIn();
		await holdingListed(w.t, async () => {});
		next = await changedStore([[`UPDATE ${LISTS} SET entry = ?`, JSON.stringify({ models: 5 })]]);
		await w.holdingModels(async (ref, ctx) => {
			const catalog = await until(
				ref.info,
				(info) => info.catalog.kind === "failed",
				within("the models unlisted", ctx),
			);
			assert.equal(catalog.catalog.kind === "failed" ? catalog.catalog.message.key : "", "modelsUnlisted");
		}, next);
	});
});

/** The entry of the one saved list in the store at `dataDir`, as stored. */
function rawEntry(dataDir: string): string {
	using db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	return (db.prepare(`SELECT entry FROM ${LISTS}`).get() as { entry: string }).entry;
}

/** The store file of the case running (`eachWithStoreFile`). */
let path: string;

/** A store file of its own for each case of the `describe` it is called in, at `path`. */
function eachWithStoreFile(): void {
	beforeEach(async () => {
		path = join(await mkdtemp(join(tmpdir(), "pi-roam-radius-models-lists-")), "store.db");
	});
	afterEach(() => rm(join(path, ".."), { recursive: true, force: true }));
}

/** Version 1's owner of the lists: an object of `RadiusModelsOffered`'s name, so its table is the same one. */
const OldLists = radiusPlugin.local("models-offered", {
	version: 3,
	params: {},
	members: {
		put: method(
			obj({
				signIn: str(),
				entry: obj({
					models: arr(unknown()),
					lastModified: opt(num()),
					checkedAt: opt(num()),
					etag: opt(str()),
					source: opt(str()),
				}),
			}),
		),
	},
});

/** Serves `OldLists`: puts a row of the lists as version 1 declared them. */
const oldFacet = defineFacet((host) => {
	host.serve(OldLists, (_params, self) => {
		const lists = self.table(ListsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(lists, row);
					return null;
				}, ctx),
		};
	});
});

/** The current owner of the lists: a read, and a save of a pi-ai entry checked at `checkedAt` (`SignInList.write`). */
const NewLists = radiusPlugin.local("models-offered", {
	version: 3,
	params: {},
	members: {
		read: method(obj({ signIn: str() }), union([AccountCatalog, nul()])),
		save: method(obj({ signIn: str(), checkedAt: num() })),
	},
});

/** Serves `NewLists` over the current table (`modelsLists`). */
const newFacet = defineFacet((host) => {
	host.serve(NewLists, (_params, self) => {
		const lists = modelsLists(self);
		return {
			read: async ({ signIn }, ctx) => (await lists.read(signIn, ctx)) ?? null,
			save: async ({ signIn, checkedAt }, ctx) => {
				const entry = {
					models: [gatewayModel("org-alpha")] as unknown as AnyModel[],
					checkedAt,
					source: "https://gw",
				};
				await new SignInList(lists, signIn, ctx).write("radius", entry);
				return null;
			},
		};
	});
});

describe("a save", () => {
	eachWithStoreFile();

	it("stores Pi Roam's time of the save, never pi-ai's check time", async () => {
		await on(path, newFacet, async (host) => {
			const lists = await host.get(NewLists, {}, context);
			const before = Date.now();
			await lists.save({ signIn: "s1", checkedAt: 1 }, context);
			const after = Date.now();
			const saved = await lists.read({ signIn: "s1" }, context);
			assert.ok(saved !== null && saved.checkedAt !== 1, "not pi-ai's");
			assert.ok(saved.checkedAt >= before && saved.checkedAt <= after, "Pi Roam's clock at the save");
		});
	});
});

describe("an old store", () => {
	eachWithStoreFile();

	it("reads version 1's lists as `AccountCatalog`s: models, check time (none: 0) and origin kept", async () => {
		const model = gatewayModel("org-alpha");
		await on(path, oldFacet, async (host) => {
			const lists = await host.get(OldLists, {}, context);
			const entry = { models: [model], lastModified: 5, checkedAt: 1_000, etag: '"e1"', source: "https://gw" };
			await lists.put({ signIn: "checked", entry }, context);
			await lists.put({ signIn: "unchecked", entry: { models: [model] } }, context);
		});
		await on(path, newFacet, async (host) => {
			const lists = await host.get(NewLists, {}, context);
			const checked = await lists.read({ signIn: "checked" }, context);
			assert.deepEqual(
				{ models: checked?.models, checkedAt: checked?.checkedAt, source: checked?.source },
				{ models: [model], checkedAt: 1_000, source: "https://gw" },
			);
			assert.deepEqual(
				Object.keys(checked ?? {}).sort(),
				["checkedAt", "models", "source"],
				"pi.dev's validators gone",
			);
			const unchecked = await lists.read({ signIn: "unchecked" }, context);
			assert.deepEqual(
				{ models: unchecked?.models, checkedAt: unchecked?.checkedAt, source: unchecked?.source },
				{ models: [model], checkedAt: 0, source: undefined },
				"due at once",
			);
		});
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: radiusPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
