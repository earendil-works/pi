// The Pi's own Radius credential (`credential.ts`) on the real server against the stand-in Radius: a start keeps only
// the selected credential's secret (a replacement a stop interrupted left another), and pi-ai's Radius provider is made
// once for the object, not for every bearer read (Radius's models make their own per run of their list). Sign-in,
// refresh, identity and sign-out: `server.test.ts`.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { RadiusAccount } from "../contract.ts";
import { RadiusModelsOffered } from "../radius-models.ts";
import { accessUntil, type RadiusWorld, radiusWorld } from "./radius-world.ts";

// Counts the Radius providers pi-ai's factory makes (the module itself, at the server's lazy import).
const made = globalThis as { radiusProvidersMade?: number };
registerHooks({
	resolve(specifier, hookContext, next) {
		if (specifier !== "@earendil-works/pi-ai/providers/radius" || hookContext.parentURL?.startsWith("data:"))
			return next(specifier, hookContext);
		const real = JSON.stringify(next(specifier, hookContext).url);
		const source = `import { radiusProvider as real } from ${real};
export function radiusProvider(options) {
	globalThis.radiusProvidersMade = (globalThis.radiusProvidersMade ?? 0) + 1;
	return real(options);
}`;
		return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
	},
});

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

/**
 * The Radius thing's secret records and encrypted values in the store at `dataDir`, by count, read from the things
 * store's and Secrets' tables by name: no `/v1` read lists a thing's encrypted values, and a leftover is in both.
 */
function secretsOf(dataDir: string, account: ThingId): readonly number[] {
	using db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	return ["pi.things.store:pi.things.records", "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values"].map(
		(table) => (db.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE thing = ?`).get(account) as { n: number }).n,
	);
}

describe("the Pi's Radius credential", () => {
	it("keeps only the selected secret at the next start after a replacement a stop interrupted", async () => {
		await w.signIn();
		const account = (await w.t.host.get(OneThing, { kind: RadiusAccount.name }, context)).thing.value;
		assert.deepEqual(secretsOf(w.t.dataDir, account), [1, 1]);
		// A replacement's new secret is in Secrets; the stop came before the credential's row selected it.
		await w.t.host.root(async (ctx) => {
			await (await ctx.get(Secrets, {})).put({ thing: account, value: new Uint8Array([42]) }, ctx);
		}, context);
		assert.deepEqual(secretsOf(w.t.dataDir, account), [2, 2]);
		next = await w.t.restart(context);
		await accessUntil(next, (access) => access !== undefined, "signed in after the restart");
		assert.deepEqual(secretsOf(next.dataDir, account), [1, 1], "only the selected one stays");
		await next.host.root(
			async (ctx) => {
				const ref = await ctx.get(RadiusAccount.contract, { workspace: w.pi, thing: account });
				await withTicks(ref, "manage")!.signOut({}, ctx);
			},
			context,
			{ principal: w.owner },
		);
		assert.deepEqual(secretsOf(next.dataDir, account), [0, 0], "none after sign-out");
	});

	it("makes pi-ai's Radius provider once, not for every bearer read", async () => {
		const access = await w.signIn();
		// The machines' sync reads bearers too.
		await w.managing((account, ctx) => account.setSync({ on: false }, ctx));
		// Radius's models make one per run of their list (`gateway-models.ts`): their sign-in's check ends first.
		const offered = await w.t.host.get(RadiusModelsOffered, {}, context);
		await until(offered.refreshedAt, ({ kind }) => kind === "refreshed", within("the models' first check", context));
		await access.token(context);
		const before = made.radiusProvidersMade ?? 0;
		for (let read = 0; read < 5; read++) await access.token(context);
		assert.equal((made.radiusProvidersMade ?? 0) - before, 0, "no provider made for five reads");
	});
});
