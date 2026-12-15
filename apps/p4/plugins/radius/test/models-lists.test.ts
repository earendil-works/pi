// Radius's model lists per sign-in (`models-lists.ts`) on the real server against the stand-in Radius: a sign-in's list
// is saved under its id as the gateway gave it; signing out deletes it; a list of a sign-in no longer current goes,
// whether another sign-in takes its place or the Pi starts signed out; a saved list that can't be read says the models
// can't be listed (`modelsUnlisted`).

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { TEST_PLACES, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccountSignIn } from "../account-sign-in.ts";
import { gatewayModel } from "./radius.ts";
import { type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;
let next: TestServer | undefined;

beforeEach(async () => {
	w = await radiusWorld();
});

afterEach(async () => {
	await next?.close(context);
	next = undefined;
	await w?.close();
});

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
	it("is saved under the sign-in, and goes with its sign-out", async () => {
		w.radius.models = [gatewayModel("org-alpha")];
		await w.signIn();
		const signIn = await signInOf(w.t);
		await holdingListed(w.t, async () => {
			assert.deepEqual(savedIn(w.t.dataDir), [{ signIn, models: ["org-alpha"] }]);
			await w.managing((account, ctx) => account.signOut({}, ctx));
			await eventually(
				async () => savedIn(w.t.dataDir),
				(rows) => rows.length === 0,
			);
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
